'use strict';
// ---------- Sessions vivantes dans un terminal ----------
const SESS_DIR = path.join(HOME, '.claude', 'sessions');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
function listLive() {
  const ours = new Set([...sessions.values()].filter(s => s.proc).map(s => s.proc.pid));
  let files = [];
  try { files = fs.readdirSync(SESS_DIR).filter(f => /^\d+\.json$/.test(f)); } catch (e) { return []; }
  const out = [];
  for (const f of files) {
    // Le nom du fichier EST le pid : session morte = on ne lit rien (04/12 : 961 fichiers dont ~940 morts relus a chaque
    // liste, lectures bloquantes qui figeaient le serveur 3 a 23 s quand la carte SD de serveur saturait).
    const fpid = parseInt(f, 10);
    if (ours.has(fpid) || !alive(fpid)) continue;
    let j; try { j = JSON.parse(fs.readFileSync(path.join(SESS_DIR, f), 'utf8')); } catch (e) { continue; }
    if (j.entrypoint !== 'cli' || ours.has(j.pid) || !UUID_RE.test(j.sessionId || '') || !alive(j.pid)) continue;
    const file = path.join(PROJECTS_DIR, slugOf(j.cwd), j.sessionId + '.jsonl');
    let size = 0, mtime = j.updatedAt || 0;
    try { const st = fs.statSync(file); size = st.size; mtime = st.mtimeMs; } catch (e) { /* pas encore de message */ }
    out.push({ pid: j.pid, sessionId: j.sessionId, cwd: j.cwd.replace(/\\/g, '/'), status: j.status || '', name: j.name || '', rc: !!j.bridgeSessionId, started: j.startedAt || 0,
      title: size ? sessionTitle(file, size) : '(nouvelle session)', mtime, size, model: size ? lastModel(file, size) : '' });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}
// 06/12 (profil du serveur en direct, « ca attend longtemps pour ouvrir une session ») : /api/live, interroge sans arret par la page,
// relisait le dossier (1 025 fichiers) en BLOQUANT : 1,6 s de serveur fige sur 2 min. Desormais : la page recoit la derniere liste
// (moins de 4 s), la relecture se fait en arriere-plan (readdir asynchrone, un seul tour a la fois). /api/move garde la lecture fraiche.
const liveCache = { at: 0, list: [], busy: false };
async function listLiveAsync() {
  if (Date.now() - liveCache.at < 4000) return liveCache.list;
  if (liveCache.busy) return liveCache.list;
  liveCache.busy = true;
  try {
    const files = (await fs.promises.readdir(SESS_DIR).catch(() => [])).filter(f => /^\d+\.json$/.test(f));
    const ours = new Set([...sessions.values()].filter(s => s.proc).map(s => s.proc.pid));
    const out = [];
    for (const f of files) {
      const fpid = parseInt(f, 10);
      if (ours.has(fpid) || !alive(fpid)) continue;
      let j; try { j = JSON.parse(await fs.promises.readFile(path.join(SESS_DIR, f), 'utf8')); } catch (e) { continue; }
      if (j.entrypoint !== 'cli' || ours.has(j.pid) || !UUID_RE.test(j.sessionId || '') || !alive(j.pid)) continue;
      const file = path.join(PROJECTS_DIR, slugOf(j.cwd), j.sessionId + '.jsonl');
      let size = 0, mtime = j.updatedAt || 0;
      try { const st = await fs.promises.stat(file); size = st.size; mtime = st.mtimeMs; } catch (e) { /* pas encore de message */ }
      out.push({ pid: j.pid, sessionId: j.sessionId, cwd: j.cwd.replace(/\\/g, '/'), status: j.status || '', name: j.name || '', rc: !!j.bridgeSessionId, started: j.startedAt || 0,
        title: size ? sessionTitle(file, size) : '(nouvelle session)', mtime, size, model: size ? lastModel(file, size) : '' });
    }
    liveCache.list = out.sort((a, b) => b.mtime - a.mtime); liveCache.at = Date.now();
  } finally { liveCache.busy = false; }
  return liveCache.list;
}
// Vue en direct : relit seulement les octets ajoutes (jamais tout le fichier), toutes les 1,5 s, tant qu'on regarde.
function liveFeed(req, res, cwd, sid) {
  const file = path.join(PROJECTS_DIR, slugOf(cwd), sid + '.jsonl');
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
  const sendEv = ev => res.write('data: ' + JSON.stringify(ev) + '\n\n');
  for (const ev of readTranscript(cwd, sid)) sendEv(ev);
  sendEv({ type: 'kloni', subtype: 'replay_end', status: 'idle' });
  let pos = 0; try { pos = fs.statSync(file).size; } catch (e) { /* vide */ }
  let rest = '';
  const timer = setInterval(() => {
    let size; try { size = fs.statSync(file).size; } catch (e) { return; }
    if (size < pos) pos = 0;
    if (size === pos) return;
    let b;
    try { const fd = fs.openSync(file, 'r'); b = Buffer.alloc(size - pos); fs.readSync(fd, b, 0, b.length, pos); fs.closeSync(fd); } catch (e) { return; }
    pos = size;
    const txt = rest + b.toString('utf8');
    const lines = txt.split('\n'); rest = lines.pop();
    const out = []; for (const l of lines) transcriptLine(l, out);
    for (const ev of out) sendEv(ev);
  }, 1500);
  req.on('close', () => clearInterval(timer));
}
// Fichiers du depot pour la completion @ (git ls-files, cache 60 s)
const filesCache = new Map();
async function listFiles(cwd) {
  const c = filesCache.get(cwd);
  if (c && Date.now() - c.t < 60000) return c.list;
  const out = await execFileP('git', ['-C', cwd, 'ls-files'], { maxBuffer: 64 * 1024 * 1024, timeout: 20000 }); // 05/12 : sans bloquer (depot PROJET = des milliers de fichiers)
  const list = out === null ? (c ? c.list : []) : out.split('\n').filter(Boolean);
  filesCache.set(cwd, { t: Date.now(), list });
  return list;
}

function listRepos() {
  try {
    return fs.readdirSync(DEV_ROOT, { withFileTypes: true })
      .filter(d => d.isDirectory() && !/^(\.|null$)/.test(d.name) && !/-reclone-|-gitfix-/.test(d.name))
      .map(d => DEV_ROOT + '/' + d.name);
  } catch (e) { return [DEFAULT_CWD]; }
}

// Dossier de depart d'une nouvelle session (25/11, l’auteur : « il faut pouvoir choisir dans quel dossier on le lance ») :
// la page parcourt les dossiers SOUS le dossier des projets (devRoot), jamais au-dessus (une session ne peut demarrer que la).
function dirList(p) {
  const root = path.resolve(DEV_ROOT), sl = x => x.split(path.sep).join('/');
  let d = p ? path.resolve(String(p)) : root;
  const inside = x => x.toLowerCase() === root.toLowerCase() || x.toLowerCase().startsWith(root.toLowerCase() + path.sep);
  if (!inside(d) || !fs.existsSync(d)) d = root;
  let ents = [];
  try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { /* illisible */ }
  const dirs = ents.filter(e => e.isDirectory() && !e.name.startsWith('.') && !/^(node_modules|vendor|__pycache__|build|dist|null)$/.test(e.name))
    .map(e => ({ name: e.name, path: sl(path.join(d, e.name)), git: fs.existsSync(path.join(d, e.name, '.git')) }))
    .sort((a, b) => (b.git - a.git) || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })).slice(0, 400);
  return { root: sl(root), dir: sl(d), parent: d.toLowerCase() === root.toLowerCase() ? '' : sl(path.dirname(d)), git: fs.existsSync(path.join(d, '.git')), dirs };
}

