'use strict';
// ---------- Explorateur de fichiers du panneau de droite (30/11) : liste d'un dossier + dossiers de memoire de Claude ----------
// Meme perimetre que /api/file (depots, dossier temporaire, fichiers deposes, journaux de publication), AUCUN dossier de secrets,
// liens symboliques resolus des deux cotes. S'y ajoutent les dossiers de MEMOIRE de Claude (…/.claude/projects/*/memory et
// …/accounts/*/projects/*/memory), jamais le reste de ~/.claude (jetons).
function memoryRoots() {
  const out = [];
  const sub = (d, f) => { try { for (const n of fs.readdirSync(d)) { const x = path.join(d, n); if (fs.statSync(x).isDirectory()) f(x); } } catch (e) { /* absent */ } };
  sub(path.join(HOME, '.claude', 'projects'), x => out.push(path.join(x, 'memory')));
  sub(path.join(HOME, '.local', 'share', 'klonidesk', 'accounts'), a => sub(path.join(a, 'projects'), x => out.push(path.join(x, 'memory'))));
  return out.filter(d => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } });
}
const FS_SECRET_RE = /[\\/](\.git|\.ssh|conf|secrets?|\.env|node_modules)([\\/]|$)/i;
function fsRealOf(x) { try { return fs.realpathSync(x); } catch (e) { return x; } }
// chemin permis (dossier ou fichier) -> chemin complet, sinon null
function fsAllowed(p) {
  if (!p || !path.isAbsolute(p)) return null;
  const full = path.resolve(p), real = fsRealOf(full);
  const roots = [path.resolve(DEV_ROOT), path.resolve(DATA_DIR, 'uploads'), path.resolve(os.tmpdir()), path.join(HOME, '.git-safe')].concat(IS_WIN ? [] : ['/tmp'], memoryRoots());
  const low = s => s.toLowerCase();
  const inside = (x, r) => low(x) === low(r) || low(x).startsWith(low(r) + path.sep);
  if (!roots.some(r => inside(full, r)) || !roots.some(r => inside(real, fsRealOf(r)))) return null;
  if (FS_SECRET_RE.test(full) || FS_SECRET_RE.test(real)) return null;
  return full;
}
function fsDirRoute(u, res) {
  const p = String(u.searchParams.get('p') || ''), full = fsAllowed(p);
  if (!full) return json(res, 404, { error: 'dossier non accessible' });
  fs.readdir(full, { withFileTypes: true }, (e, ents) => {
    if (e) return json(res, 404, { error: 'dossier introuvable' });
    const list = [];
    for (const en of ents) {
      if (FS_SECRET_RE.test(path.join(full, en.name))) continue; // .git, secrets, node_modules : jamais listes
      let st = null; try { st = fs.statSync(path.join(full, en.name)); } catch (e2) { continue; } // lien casse
      list.push({ n: en.name, d: st.isDirectory(), s: st.isDirectory() ? 0 : st.size, m: Math.round(st.mtimeMs) });
      if (list.length >= 800) break;
    }
    list.sort((a, b) => (a.d === b.d ? a.n.localeCompare(b.n, 'fr', { numeric: true }) : a.d ? -1 : 1));
    const up = path.dirname(full), upOk = up !== full && fsAllowed(up);
    return json(res, 200, { p: full, up: upOk ? up : '', list, more: ents.length > list.length });
  });
}
