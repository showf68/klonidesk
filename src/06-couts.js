'use strict';
// ---------- Couts (ccusage, au tarif API) : par jour / modele, et par session ----------
let costCache = null;
// Version FIGEE (audit 25/11) : `@latest` executait a chaque appel la derniere version publiee par un tiers, sur une machine
// qui porte tous les coffres. Monter la version = changer ce chiffre apres avoir lu ce qui change (les prix sont lus en ligne).
const CCUSAGE = 'ccusage@20.1.1';
const CCUSAGE_VER = CCUSAGE.split('@')[1] || '';
// 06/12 : ccusage relit TOUS les journaux de Claude (4,2 Go dans le dossier PROJET) : 4 jeux de ccusage tournaient EN MEME TEMPS
// (chaque relance du serveur et chaque test e2e en laissait), la carte SD de serveur a 31 Mo/s en lecture, 41 processus bloques,
// une session mettait ~1 min a s'ouvrir. Maintenant : UN SEUL ccusage a la fois pour toute la machine (verrou /tmp, file d'attente
// locale), priorite la plus basse (nice 19 + ionice idle), tue a la sortie du serveur.
// 13/12 : durcissement apres nouvel empilement (6 orphelins PPID=1 sur serveur charge) :
//  - binaire natif en cache ~/.npm/_npx verifie sur la version FIGEE (evite 2 min de demarrage npm exec + 3 processus intermediaires)
//  - timeout OS (-k 10 150) : garantit la fin meme si le serveur meurt par SIGKILL
//  - verrou enrichi avec le PID enfant + scan /proc Linux avant lancement (bloque tout doublon reel et fauche les orphelins > 3 min).
const CC_LOCK = path.join(os.tmpdir(), 'klonidesk-ccusage.lock');
const CC_TIMEOUT_S = 150;
let ccQueue = Promise.resolve(), ccChild = null, ccChildDirect = false, ccBinCache = null;
function ccKillProc(p, force) {
  if (!p || !p.pid) return;
  try { process.kill(-p.pid, force ? 'SIGKILL' : 'SIGTERM'); } catch (e) { try { p.kill(force ? 'SIGKILL' : 'SIGTERM'); } catch (e2) { /* fini */ } }
}
function ccKillChild() { ccKillProc(ccChild, ccChildDirect); }
process.on('exit', ccKillChild);
function ccFindCachedBin(npxDir) {
  if (IS_WIN || process.platform !== 'linux') return null;
  if (!npxDir && ccBinCache) { try { fs.accessSync(ccBinCache, fs.constants.X_OK); return ccBinCache; } catch (e) { ccBinCache = null; } }
  const root = npxDir || path.join(os.homedir(), '.npm', '_npx');
  try {
    for (const d of fs.readdirSync(root)) {
      const nm = path.join(root, d, 'node_modules');
      let pkg; try { pkg = JSON.parse(fs.readFileSync(path.join(nm, 'ccusage', 'package.json'), 'utf8')); } catch (e) { continue; }
      if (!pkg || pkg.name !== 'ccusage' || (CCUSAGE_VER && pkg.version !== CCUSAGE_VER)) continue;
      const bin = path.join(nm, '@ccusage', 'ccusage-' + process.platform + '-' + process.arch, 'bin', 'ccusage');
      try { fs.accessSync(bin, fs.constants.X_OK); if (!npxDir) ccBinCache = bin; return bin; } catch (e) { /* autre entree */ }
    }
  } catch (e) { /* pas de cache npx */ }
  return null;
}
function ccScanLinux(maxOrphanSec) {
  if (IS_WIN || process.platform !== 'linux') return false;
  const limit = maxOrphanSec != null ? maxOrphanSec : 180;
  let up = 0; try { up = parseFloat(fs.readFileSync('/proc/uptime', 'utf8')); } catch (e) { return false; }
  const myPid = ccChild && ccChild.pid || 0;
  let ents; try { ents = fs.readdirSync('/proc'); } catch (e) { return false; }
  const found = [];
  for (const e of ents) {
    if (!/^\d+$/.test(e)) continue;
    const pid = Number(e);
    if (pid === process.pid || pid === myPid) continue;
    let cmd = ''; try { cmd = fs.readFileSync('/proc/' + e + '/cmdline', 'utf8').replace(/\0/g, ' ').trim(); } catch (x) { continue; }
    if (!/(?:npm exec ccusage@|@ccusage\/ccusage-|node_modules\/\.bin\/ccusage\b)/.test(cmd)) continue;
    let st = ''; try { st = fs.readFileSync('/proc/' + e + '/stat', 'utf8'); } catch (x) { continue; }
    const idx = st.lastIndexOf(')'); if (idx < 0) continue;
    const f = st.slice(idx + 2).split(' ');
    const ppid = Number(f[1]), pgid = Number(f[2]), start = Number(f[19]);
    if (myPid && (ppid === myPid || pgid === myPid)) continue;
    found.push({ pid, ppid, pgid, age: up - start / 100 });
  }
  const killedPg = new Set(), killedPid = new Set();
  for (const r of found) {
    if (r.ppid === 1 && r.age > limit) {
      try { process.kill(r.pgid === r.pid ? -r.pgid : r.pid, 'SIGKILL'); } catch (x) { /* deja parti */ }
      if (r.pgid === r.pid) killedPg.add(r.pgid); else killedPid.add(r.pid);
      if (typeof log === 'function') log('couts', 'ccusage orphelin tue', r.pid, Math.round(r.age) + 's');
    }
  }
  return found.some(r => !killedPid.has(r.pid) && !killedPg.has(r.pgid));
}
function ccLockedByOther() {
  try {
    const [pid, at, cpid] = fs.readFileSync(CC_LOCK, 'utf8').trim().split(/\s+/).map(Number);
    const fresh = at && Date.now() - at < 180000;
    if (cpid && alive(cpid)) {
      if (fresh) return true;
      try { process.kill(-cpid, 'SIGKILL'); } catch (e) { try { process.kill(cpid, 'SIGKILL'); } catch (e2) { /* fini */ } }
    }
    if (pid && pid !== process.pid && fresh && alive(pid)) return true;
  } catch (e) { /* pas de verrou */ }
  return ccScanLinux();
}
function runCcusage(args) {
  const job = ccQueue.then(() => new Promise(resolve => {
    if (!IS_WIN && ccLockedByOther()) return resolve(null); // un autre KloniDesk (ou un ccusage encore vivant) calcule deja : on garde l'ancienne valeur
    const now = Date.now();
    try { fs.writeFileSync(CC_LOCK, process.pid + ' ' + now + ' 0'); } catch (e) { /* tant pis */ }
    // arguments internes (dates, options fixes) : une seule ligne de commande, sans donnee venue de la page
    let p, direct = false;
    if (IS_WIN) {
      p = spawn('npx -y ' + CCUSAGE + ' ' + args.join(' '), { windowsHide: true, shell: true });
    } else {
      const bin = ccFindCachedBin();
      direct = !!bin;
      const hasTo = fs.existsSync('/usr/bin/timeout');
      const cmd = bin
        ? (hasTo ? ['timeout', '--foreground', '-k', '10', String(CC_TIMEOUT_S), bin] : [bin]).concat(args)
        : (hasTo ? ['timeout', '-k', '10', String(CC_TIMEOUT_S), 'npx', '-y', CCUSAGE] : ['npx', '-y', CCUSAGE]).concat(args);
      p = spawn('nice', ['-n', '19', 'ionice', '-c3'].concat(cmd), { windowsHide: true, detached: true });
      if (p.pid) try { fs.writeFileSync(CC_LOCK, process.pid + ' ' + now + ' ' + p.pid); } catch (e) { /* tant pis */ }
    }
    ccChild = p; ccChildDirect = direct;
    let out = '', tk = null; p.stdout.on('data', d => out += d);
    const done = v => { clearTimeout(t); clearTimeout(tk); if (ccChild === p) { ccChild = null; ccChildDirect = false; } try { if (fs.readFileSync(CC_LOCK, 'utf8').startsWith(process.pid + ' ')) fs.unlinkSync(CC_LOCK); } catch (e) { /* deja */ } resolve(v); };
    const t = setTimeout(() => { ccKillProc(p, false); tk = setTimeout(() => ccKillProc(p, true), 3000); }, CC_TIMEOUT_S * 1000); // 05/12 : 60 s ne suffisait pas quand serveur est charge
    p.on('close', () => { try { done(JSON.parse(out)); } catch (e) { done(null); } });
    p.on('error', () => done(null));
  }));
  ccQueue = job.then(() => {}, () => {});
  return job;
}
// 04/12 : serveur sature (charge 30) => ccusage depasse 60 s. Le rapport ne bloque plus la page : donnees (meme anciennes) tout de suite,
// recalcul en arriere-plan ; premiere fois sans rien en cache = « pending » apres 8 s (la page et l'appli reinterrogent).
let costJob = null;
function costReport(force) {
  const fresh = costCache && Date.now() - costCache.t < 15 * 60 * 1000; // 06/12 : 5 -> 15 min (chaque calcul relit 4 Go)
  if (!force && fresh) return Promise.resolve(costCache.v);
  if (!costJob) costJob = costCompute().then(v => v, () => null).then(v => { costJob = null; return v; });
  if (costCache) return Promise.resolve(Object.assign({}, costCache.v, { stale: true }));
  return Promise.race([costJob, new Promise(r => setTimeout(() => r({ ok: false, pending: true, daily: [], sessions: [] }), 8000))]).then(v => v || { ok: false, pending: true, daily: [], sessions: [] });
}
async function costCompute() {
  const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');
  const since30 = ymd(new Date(Date.now() - 29 * 86400000)), since7 = ymd(new Date(Date.now() - 6 * 86400000));
  const [daily, sess] = await Promise.all([runCcusage(['daily', '--since', since30, '--breakdown', '--json']), runCcusage(['session', '--since', since7, '--json'])]);
  const titleOf = id => {
    try { for (const d of fs.readdirSync(PROJECTS_DIR)) { const f = path.join(PROJECTS_DIR, d, id + '.jsonl'); if (fs.existsSync(f)) return { title: sessionTitle(f, fs.statSync(f).size), repo: d.replace(/^C--dev-/, '') }; } } catch (e) { /* rien */ }
    return { title: id.slice(0, 8), repo: '' };
  };
  const v = {
    daily: ((daily && daily.daily) || []).map(d => ({ date: d.date || d.period, cost: d.totalCost || 0, models: (d.modelBreakdowns || []).map(m => ({ model: m.modelName, cost: m.cost })) })),
    sessions: ((sess && sess.session) || []).filter(x => UUID_RE.test(x.period || '')).sort((a, b) => b.totalCost - a.totalCost).slice(0, 25)
      .map(x => Object.assign({ id: x.period, cost: x.totalCost, last: (x.metadata || {}).lastActivity, models: x.modelsUsed || [] }, titleOf(x.period))),
    ok: !!(daily && sess), at: Date.now(),
  };
  if (!v.ok) return costCache && costCache.v && costCache.v.ok ? costCache.v : Object.assign(v, { pending: true }); // un calcul rate ne remplace pas la derniere bonne reponse et n'est jamais garde (on retente)
  costCache = { t: Date.now(), v };
  return v;
}
