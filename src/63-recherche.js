'use strict';
// ---------- Recherche dans toutes les discussions (24/12/2026) ----------
// Avant : rg relisait 2 Go de journaux a chaque recherche, depassait sa limite de 5 s, puis le serveur lisait les journaux un par un jusqu'a
// 6 s : resultat coupe sans le dire. Maintenant : index du texte seul (tools/recherche-index.js, ~25 Mo), rafraichi a la demande et chaque heure.
// Plusieurs mots = tous presents dans la discussion, dans n'importe quel ordre ; accents et majuscules ignores ; sessions OUVERTES comprises (`open`).
const FIND_DIR = path.join(DATA_DIR, 'recherche');
const FIND_FOLD = { a: 'a\u00e0\u00e2\u00e4\u00e1\u00e3', c: 'c\u00e7', e: 'e\u00e9\u00e8\u00ea\u00eb', i: 'i\u00ee\u00ef\u00ed', n: 'n\u00f1', o: 'o\u00f4\u00f6\u00f3', u: 'u\u00f9\u00fb\u00fc\u00fa', '\'': '\'\u2019' };
const FIND_MAP = new Map(); for (const k of Object.keys(FIND_FOLD)) for (const c of FIND_FOLD[k]) FIND_MAP.set(c, k);
function findFold(t) { return String(t).toLowerCase().replace(/[\u00e0-\u00ff\u2019]/g, c => FIND_MAP.get(c) || c); } // meme longueur que le texte d'origine
function findRe(w) { return [...w].map(c => c === ' ' ? '\\s+' : FIND_FOLD[c] ? '[' + FIND_FOLD[c] + ']' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(''); }

let findRun = null, findAt = 0, findGen = 0, findMan = { at: 0, f: {} };
function findIndex() { // un seul passage a la fois ; toutes les recherches attendent le meme
  if (findRun) return findRun;
  findRun = new Promise(resolve => {
    require('child_process').execFile(process.execPath, ['--max-old-space-size=300', path.join(__dirname, 'tools', 'recherche-index.js'), DATA_DIR, PROJECTS_DIR, CX_LOG], { timeout: 15 * 60000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (e, so, se) => {
      findRun = null; findAt = Date.now();
      let r = {}; try { r = JSON.parse(so); } catch (e2) { /* coupe */ }
      if (e || r.ms > 3000) log('index de recherche : ' + (e ? 'echec ' + String(se || e.message).slice(0, 200) : r.discussions + ' discussions, ' + r.lues + ' lues en ' + r.ms + ' ms'));
      resolve();
    });
  });
  return findRun;
}
async function findManifest() {
  const file = path.join(FIND_DIR, 'index.json');
  try { const st = await fs.promises.stat(file); if (st.mtimeMs !== findMan.at) findMan = { at: st.mtimeMs, f: JSON.parse(await fs.promises.readFile(file, 'utf8')).f || {} }; } catch (e) { /* pas encore d'index */ }
  return findMan.f;
}
function findRg(re) { // discussions de l'index qui contiennent ce motif ; null = rg absent
  return new Promise(resolve => require('child_process').execFile('rg', ['-l', '-i', '-j2', '--no-messages', '--no-ignore', '--no-config', '-g', '*.txt', '-e', re, '--', FIND_DIR], { timeout: 8000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
    (e, so) => resolve(e && e.code !== 1 ? null : new Set(String(so).split(/\r?\n/).filter(Boolean).map(p => path.basename(p, '.txt'))))));
}
async function findText(key) { try { return await fs.promises.readFile(path.join(FIND_DIR, key + '.txt'), 'utf8'); } catch (e) { return ''; } }
// Meilleure ligne d'une discussion : la phrase exacte (3), tous les mots dans un meme message (2), mots disperses (1), 0 = rien
function findBest(txt, words, phrase) {
  let best = null; const left = new Set(words);
  for (const l of txt.split('\n')) {
    const a = l.indexOf('\t'), b = l.indexOf('\t', a + 1); if (b < 0) continue;
    const text = l.slice(b + 1), low = findFold(text).replace(/\s/g, ' ');
    let n = 0; for (const w of words) if (low.includes(w)) { n++; left.delete(w); }
    if (!n) continue;
    let at = low.indexOf(phrase); const score = at >= 0 ? 3 : n === words.length ? 2 : 1;
    if (at < 0) at = low.indexOf(words.find(w => low.includes(w)));
    const v = score * 100 + n * 10 + (l[0] === 'U' ? 1 : 0);
    if (!best || v > best.v) best = { v, score, at, who: l[0], text };
    if (score === 3 && l[0] === 'U' && !left.size) break;
  }
  return best && !left.size ? best : null;
}
async function searchAll(q) {
  const gen = ++findGen, words = [...new Set(findFold(q).trim().split(/\s+/).filter(Boolean))].slice(0, 8), phrase = findFold(q).trim().replace(/\s+/g, ' ');
  if (phrase.length < 2) return [];
  if (Date.now() - findAt > 15000) await Promise.race([findIndex(), new Promise(r => setTimeout(r, 2500))]); // premier passage plus long : on cherche dans ce qui est pret
  const man = await findManifest();
  let keys = null;
  const sets = await Promise.all(words.map(w => findRg(findRe(w)))); if (gen !== findGen) return [];
  if (sets.every(Boolean)) keys = Object.keys(man).filter(k => sets.every(s => s.has(k)));
  else keys = Object.keys(man); // sans rg : tout l'index est lu (~25 Mo)
  const exact = words.length > 1 && sets.every(Boolean) ? await findRg(findRe(phrase)) : null;
  const eng = new Map(); for (const c of closedEng) if (c && c.sid && c.thread) eng.set(c.sid, c);
  const live = new Map(); for (const s of sessions.values()) { live.set(s.id, s); if (s.claudeSession) live.set(s.claudeSession, s); }
  for (const c of eng.values()) if (man[c.sid] && !keys.includes(c.sid) && words.every(w => findFold(c.title || '').includes(w))) keys.push(c.sid); // titre seul
  keys.sort((a, b) => (exact ? exact.has(b) - exact.has(a) : 0) || man[b].m - man[a].m);
  const out = [], dup = new Set(), t0 = Date.now();
  for (let i = 0; i < keys.length && out.length < 40 && Date.now() - t0 < 4000; i += 16) {
    const lot = keys.slice(i, i + 16), txts = await Promise.all(lot.map(findText)); if (gen !== findGen) return [];
    for (let j = 0; j < lot.length; j++) {
      const k = lot[j], x = man[k], s = live.get(k), c = eng.get(k); let h = findBest(txts[j], words, phrase);
      if (!h && c && words.every(w => findFold(c.title || '').includes(w))) h = { score: 3, at: 0, who: 'T', text: c.title };
      if (!h) continue;
      const firstMine = (txts[j].match(/^U\t[^\t]*\t(.*)$/m) || [])[1] || '';
      const same = s ? 'o:' + s.id : firstMine.slice(0, 300) + '|' + h.text.slice(0, 300); // reprise = copie du fil : une seule ligne, la plus recente
      if (dup.has(same)) continue; dup.add(same);
      const at = Math.min(h.at, h.text.length), snippet = ((at > 60 ? '\u2026' : '') + h.text.slice(Math.max(0, at - 60), at + phrase.length + 100)).replace(/\s+/g, ' ') + '\u2026';
      const ia = x.cx ? (s || c || {}).opencode ? 'OpenCode' : (s || c || {}).agy ? 'Google' : 'Codex' : 'Claude';
      const r = { id: k, cwd: x.cwd || DEFAULT_CWD, mtime: x.m, title: '', who: h.who === 'U' ? 'toi' : h.who === 'S' ? 'autre session' : h.who === 'T' ? 'titre' : ia, snippet, score: h.score };
      if (s) { r.open = s.id; r.title = s.title || ''; if (s.engine === 'codex') { r.id = s.codexThread || s.id; r.engine = s.opencode ? 'opencode' : s.agy ? 'agy' : 'codex'; } } else if (x.cx && c) Object.assign(r, { id: c.thread, cwd: c.cwd || DEFAULT_CWD, title: c.title || '', engine: c.opencode ? 'opencode' : c.agy ? 'agy' : 'codex' });
      else if (x.cx) r.archive = true; // plus de fil a reprendre : le texte se lit
      if (!r.title) r.title = x.t || (x.cx ? '' : await sessionTitleAsync(x.p, x.s)) || firstMine.replace(/\s+/g, ' ').slice(0, 90) || '(sans titre)';
      out.push(r);
    }
  }
  if (words.length > 1) out.sort((a, b) => b.score - a.score || b.mtime - a.mtime);
  const alive = new Set(out.map(x => x.id));
  return out.concat((await searchArchive(words, 30)).filter(x => !alive.has(x.id)).slice(0, Math.max(10, 30 - out.length)));
}
// Texte d'une discussion qu'on ne peut plus reprendre, dans la forme d'un resume (/api/archive)
async function findArchive(id) {
  const txt = await findText(id); if (!txt) return null;
  const L = txt.split('\n').map(l => l.split('\t')).filter(p => p.length > 2), un = t => t.replace(/\v/g, '\n'), mine = L.filter(p => p[0] === 'U').map(p => un(p.slice(2).join('\t')));
  const last = L.filter(p => p[0] === 'A').pop(), d = L.map(p => p[1]).filter(Boolean).pop() || '';
  return { id, date: d.slice(0, 10) || new Date().toISOString().slice(0, 10), title: archTitle({ yossef: mine }), mine, last: last ? un(last.slice(2).join('\t')) : '' };
}
if (!process.env.KLONIDESK_NO_ALERTS) { setTimeout(findIndex, 90000).unref(); setInterval(findIndex, 3600000).unref(); }
