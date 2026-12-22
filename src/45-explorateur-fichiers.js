'use strict';
// ---------- Explorateur de fichiers du panneau de droite (30/11) : liste d'un dossier + perimetre commun avec /api/file ----------
// Source unique de verite pour /api/dir et /api/file (08/12) : depots, uploads, dossier temporaire, .git-safe, memoire Claude,
// artefacts/scratch Antigravity (google-homes/*/.gemini/antigravity-cli/brain) et dossiers utilisateur non-caches sous HOME
// ou google-homes/*/. AUCUN dotfile/dotdir (.ssh, .gnupg, .claude, .local, .bank-mcp...), AUCUN dossier de secrets, liens
// symboliques resolus des deux cotes (realpathSync).
function memoryRoots() {
  const out = [];
  const sub = (d, f) => { try { for (const n of fs.readdirSync(d)) { const x = path.join(d, n); if (fs.statSync(x).isDirectory()) f(x); } } catch (e) { /* absent */ } };
  sub(path.join(HOME, '.claude', 'projects'), x => out.push(path.join(x, 'memory')));
  sub(path.join(DATA_DIR, 'accounts'), a => sub(path.join(a, 'projects'), x => out.push(path.join(x, 'memory'))));
  return out.filter(d => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } });
}
function brainRoots() {
  const raw = [path.join(HOME, '.gemini', 'antigravity-cli', 'brain')];
  try {
    const gh = path.join(DATA_DIR, 'google-homes');
    for (const n of fs.readdirSync(gh)) raw.push(path.join(gh, n, '.gemini', 'antigravity-cli', 'brain'));
  } catch (e) { /* absent */ }
  const out = [];
  for (const d of raw) {
    try {
      if (!fs.statSync(d).isDirectory()) continue;
      out.push(d);
      const r = fsRealOf(d);
      if (r !== d) out.push(r); // ex. agy-ram-sync.py : brain/ -> /dev/shm/.../brain
    } catch (e) { /* absent */ }
  }
  return out;
}
// Fichiers de travail des conversations Google effacees apres 7 jours, ranges par mois : google-fichiers/AAAA-MM/<conversation>/ (22/12).
function keptRoot() { const d = path.join(DATA_DIR, 'google-fichiers'); try { return fs.statSync(d).isDirectory() ? [d] : []; } catch (e) { return []; } }
// Ancien lien brain/<conversation>/... dont le fichier a ete range : son nouvel emplacement, sinon le chemin recu.
function keptPath(full) {
  const m = /[\\/]antigravity-cli[\\/]brain[\\/]([0-9a-f-]{36})(?:[\\/](.*))?$/.exec(full);
  if (!m || fs.existsSync(full)) return full;
  for (const root of keptRoot()) {
    let months = []; try { months = fs.readdirSync(root); } catch (e) { /* absent */ }
    for (const mo of months) { const x = path.join(root, mo, m[1], (m[2] || '').replace(/^\.user_uploaded/, 'user_uploaded')); if (fs.existsSync(x)) return x; }
  }
  return full;
}
function homeSafeBases() {
  const out = [path.resolve(HOME)];
  try {
    const gh = path.join(DATA_DIR, 'google-homes');
    for (const n of fs.readdirSync(gh)) {
      const d = path.join(gh, n);
      try { if (fs.statSync(d).isDirectory()) out.push(path.resolve(d)); } catch (e2) { /* ignore */ }
    }
  } catch (e) { /* absent */ }
  return out;
}
const FS_SECRET_RE = /[\\/](\.git|\.ssh|\.gnupg|\.aws|\.kube|\.docker|\.bank-mcp|conf|var-conf[^\\/]*|secrets?|\.env(?:\.[^\\/]*)?|credentials?|oauth|antigravity-oauth-token|\.claude\.json|server\.json|pin\.token|app-devices\.json|google-accounts\.json)([\\/]|$)/i;
const FS_DIR_HIDE_RE = /[\\/](\.git|\.ssh|\.gnupg|\.aws|\.kube|\.docker|\.bank-mcp|conf|var-conf[^\\/]*|secrets?|\.env(?:\.[^\\/]*)?|credentials?|oauth|antigravity-oauth-token|\.claude\.json|server\.json|pin\.token|app-devices\.json|google-accounts\.json|node_modules)([\\/]|$)/i;
const FS_HOME_BLOCK_TOP = /^(appdata|application data|library|ntuser\.dat.*)$/i;
function fsRealOf(x) { try { return fs.realpathSync(x); } catch (e) { return x; } }
function fsUnderSafeHome(target, bases) {
  const low = s => s.toLowerCase(), t = low(target);
  for (const b of bases) {
    const bl = low(b);
    if (!t.startsWith(bl + path.sep)) continue;
    const rel = target.slice(b.length + 1);
    const top = rel.split(/[\\/]/)[0] || '';
    if (!top || top.startsWith('.') || FS_HOME_BLOCK_TOP.test(top)) continue;
    return true;
  }
  return false;
}
// chemin permis (dossier ou fichier) -> chemin complet, sinon null
function fsAllowed(p) {
  if (!p) return null;
  let raw = String(p);
  if (raw.startsWith('~/') || raw === '~') raw = path.join(HOME, raw.slice(2));
  if (IS_WIN && /^\/[a-z]:[\\/]/i.test(raw)) raw = raw.slice(1); // file:///C:/... -> C:/...
  if (IS_WIN && /^\/[a-z]\//i.test(raw)) raw = raw[1] + ':' + raw.slice(2);
  if (!path.isAbsolute(raw)) return null;
  const full = keptPath(path.resolve(raw)), real = fsRealOf(full);
  if (FS_SECRET_RE.test(full) || FS_SECRET_RE.test(real)) return null;
  const roots = [path.resolve(DEV_ROOT), path.resolve(DATA_DIR, 'uploads'), path.resolve(os.tmpdir()), path.join(HOME, '.git-safe')]
    .concat(IS_WIN ? [] : ['/tmp'], memoryRoots(), brainRoots(), keptRoot());
  const bases = homeSafeBases();
  const realRoots = roots.map(fsRealOf), realBases = bases.map(fsRealOf);
  const low = s => s.toLowerCase();
  const inside = (x, r) => low(x) === low(r) || low(x).startsWith(low(r) + path.sep);
  const dataRoots = [path.resolve(DATA_DIR, 'uploads')].concat(memoryRoots(), brainRoots(), keptRoot());
  const dataRealRoots = dataRoots.map(fsRealOf);
  const gBases = bases.slice(1), gRealBases = realBases.slice(1);
  const dataFull = path.resolve(DATA_DIR), dataReal = fsRealOf(dataFull);
  // Si le chemin est dans DATA_DIR (meme si DATA_DIR est sous /tmp en test), seuls uploads, memory, brain, google-fichiers et sous-dossiers non-caches de google-homes/* sont permis.
  const dataGate = (t, dr, allowR, allowB) => !inside(t, dr) || allowR.some(r => inside(t, r)) || fsUnderSafeHome(t, allowB);
  if (!dataGate(full, dataFull, dataRoots, gBases) || !dataGate(real, dataReal, dataRealRoots, gRealBases)) return null;
  const okFull = roots.some(r => inside(full, r)) || fsUnderSafeHome(full, bases);
  const okReal = realRoots.some(r => inside(real, r)) || fsUnderSafeHome(real, realBases);
  if (!okFull || !okReal) return null;
  return full;
}
function fsDirRoute(u, res) {
  const p = String(u.searchParams.get('p') || ''), full = fsAllowed(p);
  if (!full) return json(res, 404, { error: 'dossier non accessible' });
  fs.readdir(full, { withFileTypes: true }, (e, ents) => {
    if (e) return json(res, 404, { error: 'dossier introuvable' });
    const list = [];
    for (const en of ents) {
      if (FS_DIR_HIDE_RE.test(path.join(full, en.name))) continue; // .git, secrets, node_modules : jamais listes
      let st = null; try { st = fs.statSync(path.join(full, en.name)); } catch (e2) { continue; } // lien casse
      list.push({ n: en.name, d: st.isDirectory(), s: st.isDirectory() ? 0 : st.size, m: Math.round(st.mtimeMs) });
      if (list.length >= 800) break;
    }
    list.sort((a, b) => (a.d === b.d ? a.n.localeCompare(b.n, 'fr', { numeric: true }) : a.d ? -1 : 1));
    const up = path.dirname(full), upOk = up !== full && fsAllowed(up);
    return json(res, 200, { p: full, up: upOk ? up : '', list, more: ents.length > list.length });
  });
}
