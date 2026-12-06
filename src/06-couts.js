'use strict';
// ---------- Couts (ccusage, au tarif API) : par jour / modele, et par session ----------
let costCache = null;
// Version FIGEE (audit 25/11) : `@latest` executait a chaque appel la derniere version publiee par un tiers, sur une machine
// qui porte tous les coffres. Monter la version = changer ce chiffre apres avoir lu ce qui change (les prix sont lus en ligne).
const CCUSAGE = 'ccusage@20.1.1';
// 06/12 : ccusage relit TOUS les journaux de Claude (4,2 Go dans le dossier PROJET) : 4 jeux de ccusage tournaient EN MEME TEMPS
// (chaque relance du serveur et chaque test e2e en laissait), la carte SD de serveur a 31 Mo/s en lecture, 41 processus bloques,
// une session mettait ~1 min a s'ouvrir. Maintenant : UN SEUL ccusage a la fois pour toute la machine (verrou /tmp, file d'attente
// locale), priorite la plus basse (nice 19 + ionice idle), tue a la sortie du serveur.
const CC_LOCK = path.join(os.tmpdir(), 'klonidesk-ccusage.lock');
let ccQueue = Promise.resolve(), ccChild = null;
process.on('exit', () => { if (ccChild) { try { process.kill(-ccChild.pid, 'SIGKILL'); } catch (e) { try { ccChild.kill('SIGKILL'); } catch (e2) { /* fini */ } } } });
function ccLockedByOther() {
  try { const [pid, at] = fs.readFileSync(CC_LOCK, 'utf8').split(' ').map(Number); return pid && pid !== process.pid && Date.now() - at < 180000 && alive(pid); } catch (e) { return false; }
}
function runCcusage(args) {
  const job = ccQueue.then(() => new Promise(resolve => {
    if (!IS_WIN && ccLockedByOther()) return resolve(null); // un autre KloniDesk (ou un test) calcule deja : on garde l'ancienne valeur
    try { fs.writeFileSync(CC_LOCK, process.pid + ' ' + Date.now()); } catch (e) { /* tant pis */ }
    // arguments internes (dates, options fixes) : une seule ligne de commande, sans donnee venue de la page
    const p = IS_WIN ? spawn('npx -y ' + CCUSAGE + ' ' + args.join(' '), { windowsHide: true, shell: true })
      : spawn('nice', ['-n', '19', 'ionice', '-c3', 'npx', '-y', CCUSAGE].concat(args), { windowsHide: true, detached: true });
    ccChild = p;
    let out = ''; p.stdout.on('data', d => out += d);
    const done = v => { clearTimeout(t); if (ccChild === p) ccChild = null; try { if (fs.readFileSync(CC_LOCK, 'utf8').startsWith(process.pid + ' ')) fs.unlinkSync(CC_LOCK); } catch (e) { /* deja */ } resolve(v); };
    const t = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch (e) { try { p.kill(); } catch (e2) { /* fini */ } } }, 150000); // 05/12 : 60 s ne suffisait pas quand serveur est charge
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
