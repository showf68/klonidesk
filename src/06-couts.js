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
// 13/12 : durcissement apres nouvel empilement (6 orphelins PPID=1 sur serveur charge) + audit :
//  - binaire natif en cache ~/.npm/_npx verifie sur la version FIGEE (evite 2 min de demarrage npm exec + 3 processus intermediaires)
//  - filtrage async CLAUDE_CONFIG_DIR par hardlinks (mtime >= --since - 48 h) : evite de relire 5+ Go d'anciens journaux
//  - timeout OS (-k 10 150) + stdio stderr ignore (evite blocage 64 Ko) + backoff 5 min apres timeout
//  - verrou atomique (wx, 0o600 dans ~/.cache) avec PID enfant valide (> 1 + controle /proc) + scan /proc strict sur exe/argv.
const CC_CACHE_DIR = (() => { const d = path.join(os.homedir(), '.cache'); try { fs.mkdirSync(d, { recursive: true }); return d; } catch (e) { return os.tmpdir(); } })();
const CC_LOCK = path.join(CC_CACHE_DIR, 'klonidesk-ccusage.lock');
const CC_TIMEOUT_S = 150;
let ccQueue = Promise.resolve(), ccChild = null, ccChildDirect = false, ccChildTmp = null, ccBinCache = null, ccBackoffUntil = 0;
function ccKillProc(p, force) {
  if (!p || !p.pid || p.pid <= 1) return;
  try { process.kill(-p.pid, force ? 'SIGKILL' : 'SIGTERM'); } catch (e) { try { p.kill(force ? 'SIGKILL' : 'SIGTERM'); } catch (e2) { /* fini */ } }
}
function ccCleanTmp(dir) { if (!dir) return; try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* deja */ } }
function ccKillChild() { ccKillProc(ccChild, ccChildDirect); ccCleanTmp(ccChildTmp); ccChildTmp = null; }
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
function ccIsCcusageArgv(argv, exe) {
  if (exe && /@ccusage\/ccusage-[^/]+\/bin\/ccusage$/.test(exe)) return true;
  if (!argv || !argv.length) return false;
  const a0 = argv[0] || '', a1 = argv[1] || '';
  if (a0.startsWith('npm exec ccusage@')) return true;
  if (/(?:^|\/)node$/.test(a0) && /\/node_modules\/\.bin\/ccusage$/.test(a1)) return true;
  if (/(?:^|\/)timeout$/.test(a0) && argv.some(x => x && !x.startsWith('-') && (/(?:@ccusage\/ccusage-|\/bin\/ccusage$)/.test(x) || x.startsWith('ccusage@')))) return true;
  return false;
}
function ccIsCcusagePid(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  let raw = ''; try { raw = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8'); } catch (e) { return false; }
  const argv = raw.split('\0').filter(Boolean);
  let exe = ''; try { exe = fs.readlinkSync('/proc/' + pid + '/exe'); } catch (e) { /* optionnel */ }
  return ccIsCcusageArgv(argv, exe);
}
function ccScanLinux(maxOrphanSec) {
  if (IS_WIN || process.platform !== 'linux') return false;
  const limit = maxOrphanSec != null ? maxOrphanSec : 180;
  let up = 0; try { up = parseFloat(fs.readFileSync('/proc/uptime', 'utf8')); } catch (e) { return false; }
  const myPid = ccChild && ccChild.pid || 0;
  let ents; try { ents = fs.readdirSync('/proc'); } catch (e) { return false; }
  // Presque toujours aucun ccusage en cours : une seule lecture par processus suffit a le savoir (24/12 : 3 lectures x 440 processus = 0,24 s de gel)
  if (!ents.some(e => { if (!/^\d+$/.test(e)) return false; try { return fs.readFileSync('/proc/' + e + '/cmdline', 'latin1').includes('ccusage'); } catch (x) { return false; } })) return false;
  const found = [], pgMembers = new Map();
  for (const e of ents) {
    if (!/^\d+$/.test(e)) continue;
    const pid = Number(e);
    if (pid <= 1 || pid === process.pid || pid === myPid) continue;
    let st = ''; try { st = fs.readFileSync('/proc/' + e + '/stat', 'utf8'); } catch (x) { continue; }
    const idx = st.lastIndexOf(')'); if (idx < 0) continue;
    const f = st.slice(idx + 2).split(' ');
    const ppid = Number(f[1]), pgid = Number(f[2]), start = Number(f[19]);
    let raw = ''; try { raw = fs.readFileSync('/proc/' + e + '/cmdline', 'utf8'); } catch (x) { continue; }
    const argv = raw.split('\0').filter(Boolean);
    let exe = ''; try { exe = fs.readlinkSync('/proc/' + e + '/exe'); } catch (x) { /* optionnel */ }
    const isCc = ccIsCcusageArgv(argv, exe);
    const isWrap = isCc || /(?:^|\/)(?:sh|node|npm|npx|timeout|nice|ionice)$/.test(argv[0] || '') || (argv[0] || '').startsWith('npm exec ');
    if (pgid > 1) { const m = pgMembers.get(pgid) || { ok: true }; if (!isWrap) m.ok = false; pgMembers.set(pgid, m); }
    if (!isCc) continue;
    if (myPid && (ppid === myPid || pgid === myPid)) continue;
    found.push({ pid, ppid, pgid, age: up - start / 100 });
  }
  const killedPg = new Set(), killedPid = new Set();
  for (const r of found) {
    if (r.ppid === 1 && r.age > limit) {
      const canGroup = r.pgid > 1 && r.pgid === r.pid && (pgMembers.get(r.pgid) || {}).ok === true;
      try {
        process.kill(canGroup ? -r.pgid : r.pid, 'SIGKILL');
        if (canGroup) killedPg.add(r.pgid); else killedPid.add(r.pid);
        if (typeof log === 'function') log('couts', 'ccusage orphelin tue', r.pid, Math.round(r.age) + 's');
      } catch (x) { /* EPERM ou deja parti */ }
    }
  }
  return found.some(r => !killedPid.has(r.pid) && !killedPg.has(r.pgid));
}
function ccLockedByOther() {
  try {
    const [pid, at, cpid] = fs.readFileSync(CC_LOCK, 'utf8').trim().split(/\s+/).map(Number);
    const fresh = at && Date.now() - at < 180000;
    if (Number.isInteger(cpid) && cpid > 1 && cpid !== process.pid && alive(cpid)) {
      if (fresh) return true;
      if (process.platform !== 'linux' || ccIsCcusagePid(cpid)) {
        try { process.kill(-cpid, 'SIGKILL'); } catch (e) { try { process.kill(cpid, 'SIGKILL'); } catch (e2) { /* fini */ } }
      }
    }
    if (Number.isInteger(pid) && pid > 1 && pid !== process.pid && fresh && alive(pid)) return true;
  } catch (e) { /* pas de verrou */ }
  return ccScanLinux();
}
function ccAcquireLock(now) {
  const body = process.pid + ' ' + now + ' 0';
  for (let i = 0; i < 2; i++) {
    try { const fd = fs.openSync(CC_LOCK, 'wx', 0o600); fs.writeSync(fd, body); fs.closeSync(fd); return true; } catch (e) {
      if (e.code !== 'EEXIST') return true;
      if (ccLockedByOther()) return false;
      try { fs.unlinkSync(CC_LOCK); } catch (e2) { /* course */ }
    }
  }
  return false;
}
async function ccPrepareFilteredDir(args) {
  if (IS_WIN || process.platform !== 'linux' || typeof PROJECTS_DIR !== 'string') return null;
  const idx = args.indexOf('--since');
  if (idx < 0 || !/^\d{8}$/.test(args[idx + 1] || '')) return null;
  const s = args[idx + 1];
  const sinceMs = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
  if (!Number.isFinite(sinceMs)) return null;
  const cutoff = sinceMs - 48 * 3600 * 1000; // marge 48 h (fuseaux horaires)
  let tmp = null;
  try {
    tmp = await fs.promises.mkdtemp(path.join(CC_CACHE_DIR, 'kloni-cc-'));
    const dstProj = path.join(tmp, 'projects');
    await fs.promises.mkdir(dstProj, { recursive: true });
    const queue = [''];
    while (queue.length) {
      const rel = queue.pop();
      const dir = rel ? path.join(PROJECTS_DIR, rel) : PROJECTS_DIR;
      let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
      const files = [];
      for (const ent of ents) {
        const r = rel ? path.join(rel, ent.name) : ent.name;
        if (ent.isDirectory()) queue.push(r);
        else if (ent.isFile() && ent.name.endsWith('.jsonl')) files.push(r);
      }
      for (let i = 0; i < files.length; i += 64) {
        await Promise.all(files.slice(i, i + 64).map(async r => {
          const full = path.join(PROJECTS_DIR, r);
          let st; try { st = await fs.promises.stat(full); } catch (e) { return; }
          if (st.mtimeMs < cutoff) return;
          const dst = path.join(dstProj, r);
          await fs.promises.mkdir(path.dirname(dst), { recursive: true });
          await fs.promises.link(full, dst);
        }));
      }
    }
    return tmp;
  } catch (e) { ccCleanTmp(tmp); return null; } // ex. EXDEV (autre systeme de fichiers) -> repli sans filtre
}
function runCcusage(args) {
  const job = ccQueue.then(async () => {
    if (!IS_WIN && Date.now() < ccBackoffUntil) return null; // backoff 5 min apres un timeout
    if (!IS_WIN && ccLockedByOther()) return null;
    const now = Date.now();
    if (!IS_WIN && !ccAcquireLock(now)) return null;
    const filterDir = await ccPrepareFilteredDir(args);
    return new Promise(resolve => {
      // arguments internes (dates, options fixes) : une seule ligne de commande, sans donnee venue de la page
      let p, direct = false;
      const env = filterDir ? Object.assign({}, process.env, { CLAUDE_CONFIG_DIR: filterDir }) : process.env;
      if (IS_WIN) {
        p = spawn('npx -y ' + CCUSAGE + ' ' + args.join(' '), { windowsHide: true, shell: true, stdio: ['ignore', 'pipe', 'ignore'] });
      } else {
        const bin = ccFindCachedBin();
        direct = !!bin;
        const hasTo = fs.existsSync('/usr/bin/timeout');
        const cmd = bin
          ? (hasTo ? ['timeout', '--foreground', '-k', '10', String(CC_TIMEOUT_S), bin] : [bin]).concat(args)
          : (hasTo ? ['timeout', '-k', '10', String(CC_TIMEOUT_S), 'npx', '-y', CCUSAGE] : ['npx', '-y', CCUSAGE]).concat(args);
        p = spawn('nice', ['-n', '19', 'ionice', '-c3'].concat(cmd), { windowsHide: true, detached: true, stdio: ['ignore', 'pipe', 'ignore'], env });
        if (p.pid) try { fs.writeFileSync(CC_LOCK, process.pid + ' ' + now + ' ' + p.pid, { mode: 0o600 }); } catch (e) { /* tant pis */ }
      }
      ccChild = p; ccChildDirect = direct; ccChildTmp = filterDir;
      let out = '', tk = null, timedOut = false, finished = false;
      p.stdout.on('data', d => out += d);
      const done = v => {
        if (finished) return;
        finished = true;
        clearTimeout(t); clearTimeout(tk);
        if (ccChild === p) { ccChild = null; ccChildDirect = false; ccChildTmp = null; }
        ccCleanTmp(filterDir);
        if (timedOut) ccBackoffUntil = Date.now() + 5 * 60 * 1000;
        try { if (fs.readFileSync(CC_LOCK, 'utf8').startsWith(process.pid + ' ')) fs.unlinkSync(CC_LOCK); } catch (e) { /* deja */ }
        resolve(v);
      };
      const t = setTimeout(() => { timedOut = true; ccKillProc(p, false); tk = setTimeout(() => ccKillProc(p, true), 3000); }, CC_TIMEOUT_S * 1000); // 05/12 : 60 s ne suffisait pas quand serveur est charge
      p.on('close', code => { if (code === 124 || code === 137) timedOut = true; try { done(JSON.parse(out)); } catch (e) { done(null); } });
      p.on('error', () => done(null));
    });
  });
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
// 22/12/2026 : les conversations de plus de 7 jours sont purgees (ICALL mem_purge_conversations.py), ccusage ne les voit donc plus.
// Le cout de chaque jour est garde ici : pour un jour, on montre le plus grand des deux (la purge ne fait que baisser le calcul).
const COST_DAYS_FILE = path.join(DATA_DIR, 'couts-jours.json');
function costKeepDays(daily, since) {
  let kept = {}; try { kept = JSON.parse(fs.readFileSync(COST_DAYS_FILE, 'utf8')) || {}; } catch (e) { /* premier calcul */ }
  let changed = false;
  for (const d of daily) if (d.date && !(kept[d.date] && kept[d.date].cost >= d.cost)) { kept[d.date] = d; changed = true; }
  const days = Object.keys(kept).sort(); for (const k of days.slice(0, -400)) { delete kept[k]; changed = true; }
  if (changed) try { writeSafe(COST_DAYS_FILE, JSON.stringify(kept)); } catch (e) { log('couts par jour', e.message); }
  return Object.keys(kept).sort().filter(k => k.replace(/-/g, '') >= since).map(k => kept[k]);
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
    daily: costKeepDays(((daily && daily.daily) || []).map(d => ({ date: d.date || d.period, cost: d.totalCost || 0, models: (d.modelBreakdowns || []).map(m => ({ model: m.modelName, cost: m.cost })) })), since30),
    sessions: ((sess && sess.session) || []).filter(x => UUID_RE.test(x.period || '')).sort((a, b) => b.totalCost - a.totalCost).slice(0, 25)
      .map(x => Object.assign({ id: x.period, cost: x.totalCost, last: (x.metadata || {}).lastActivity, models: x.modelsUsed || [] }, titleOf(x.period))),
    ok: !!(daily && sess), at: Date.now(),
  };
  if (!v.ok) return costCache && costCache.v && costCache.v.ok ? costCache.v : Object.assign(v, { pending: true }); // un calcul rate ne remplace pas la derniere bonne reponse et n'est jamais garde (on retente)
  costCache = { t: Date.now(), v };
  return v;
}
