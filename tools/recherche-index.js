'use strict';
// Index du TEXTE des discussions (24/12/2026) : un petit fichier par discussion, sans les actions ni leurs resultats.
// 1,65 Go de journaux = ~25 Mo de texte : la recherche lit l'index au lieu de relire tous les journaux (6 s et incomplete avant).
// Lance par src/63-recherche.js, dans un processus a part. Ne lit que ce qui a ete AJOUTE depuis la derniere fois.
//   node tools/recherche-index.js <dossier de donnees> <~/.claude/projects> <codex-transcripts>
// Ligne d'un fichier : U|A|S|T <tab> date <tab> texte (retours a la ligne = \v). U = toi, A = l'IA, S = autre session, T = titre.
// L'index est un MIROIR : un journal efface (purge de nuit) voit son texte efface aussi, seul son resume reste (conversations-resumes).
const fs = require('fs'), os = require('os'), path = require('path');
const [DATA, PROJECTS, CXLOG] = process.argv.slice(2);
if (!DATA || !PROJECTS || !CXLOG) { console.error('usage : recherche-index.js <donnees> <projects> <codex-transcripts>'); process.exit(2); }
const DIR = path.join(DATA, 'recherche'), MAN = path.join(DIR, 'index.json'), VERSION = 1, MAX_LINE = 2 * 1024 * 1024, MAX_TEXT = 40000, CHUNK = 4 * 1024 * 1024;
const t0 = Date.now();
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
let man = { v: VERSION, f: {} };
try { const m = JSON.parse(fs.readFileSync(MAN, 'utf8')); if (m.v === VERSION && m.f) man = m; } catch (e) { /* premiere fois */ }
const first = !Object.keys(man.f).length;
try { os.setPriority(first ? 19 : 5); } catch (e) { /* refuse */ }
if (first && process.platform === 'linux') try { require('child_process').execFileSync('ionice', ['-c3', '-p', String(process.pid)], { stdio: 'ignore' }); } catch (e) { /* absent */ }
const save = () => { const t = MAN + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(man), { mode: 0o600 }); fs.renameSync(t, MAN); };

const clean = t => String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').replace(/<command-message>[^<]*<\/command-message>/g, '').replace(/<\/?command-[a-z]+>/g, ' ').trim();
const texts = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text || '').join('\n') : '';
// Une ligne de journal -> [qui, date, texte] ou null
function lineOf(l, x) {
  if (l.length < 20 || l.length > MAX_LINE) return null;
  const cust = l.includes('"customTitle"') || l.includes('"aiTitle"');
  if (!cust && !/"(user|assistant|queued_command)"/.test(l.slice(0, 4000)) && !l.includes('"type":"assistant"') && !l.includes('"type":"user"')) return null;
  if (l.includes('"tool_result"') && !l.includes('"type":"text"')) return null; // resultat d'action pur
  let o; try { o = JSON.parse(l); } catch (e) { return null; }
  if (o.cwd && !x.cwd) x.cwd = o.cwd;
  if (o.customTitle || o.aiTitle) { const t = String(o.customTitle || o.aiTitle); if (t === x.t || (!o.customTitle && x.ct)) return null; x.t = t; if (o.customTitle) x.ct = 1; return ['T', '', t]; }
  const at = String(o.timestamp || o.ts || '').slice(0, 19);
  if (o.type === 'kloni') return o.subtype === 'user' && o.text ? ['U', at, clean(o.text)] : null; // journal KloniDesk (Google, Codex)
  if (o.type === 'attachment' && o.attachment && o.attachment.type === 'queued_command') { // ecrit pendant que Claude travaillait
    const q = texts(o.attachment.prompt).trim(), p = q.match(/^<cross-session-message[^>]*>([\s\S]*?)(<\/cross-session-message>|$)/);
    return p ? ['S', at, p[1].trim()] : q && !/^\s*<task-notification>/.test(q) ? ['U', at, clean(q)] : null;
  }
  if ((o.type !== 'user' && o.type !== 'assistant') || o.isMeta || o.isSidechain || o.isCompactSummary || o.parent_tool_use_id || !o.message) return null;
  const t = clean(texts(o.message.content));
  if (!t || /^<local-command-/.test(t) || /^\[Request interrupted/.test(t)) return null;
  return [o.type === 'user' ? 'U' : 'A', at, t];
}
function addTo(key, x, st) { // lit [x.o, fin[ du journal, ajoute le texte au fichier de l'index
  const out = path.join(DIR, key + '.txt');
  if (x.o > st.size || !fs.existsSync(out)) { x.o = 0; x.n = 0; x.t = ''; x.ct = 0; } // journal reecrit : on repart de zero
  const fd = fs.openSync(x.p, 'r'), w = fs.openSync(out, x.n ? 'r+' : 'w', 0o600);
  try {
    fs.ftruncateSync(w, x.n); // un passage coupe avant l'ecriture du registre ne laisse pas de double
    let carry = Buffer.alloc(0), pos = x.o;
    const buf = Buffer.alloc(Math.min(CHUNK, Math.max(1, st.size - x.o)));
    while (pos < st.size) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, st.size - pos), pos); if (!n) break;
      pos += n;
      const b = Buffer.concat([carry, buf.subarray(0, n)]), end = b.lastIndexOf(10);
      if (end < 0) { carry = b; continue; }
      const lines = [];
      for (const l of b.toString('utf8', 0, end).split('\n')) { const r = lineOf(l, x); if (r && r[2]) lines.push(r[0] + '\t' + r[1] + '\t' + r[2].slice(0, MAX_TEXT).replace(/\r?\n/g, '\v').replace(/[\0\r]/g, '')); }
      if (lines.length) { const t = Buffer.from(lines.join('\n') + '\n'); fs.writeSync(w, t, 0, t.length, x.n); x.n += t.length; }
      x.o = pos - (b.length - end - 1); carry = Buffer.from(b.subarray(end + 1)); // la derniere ligne incomplete sera relue
    }
  } finally { fs.closeSync(fd); fs.closeSync(w); }
}

const todo = [], seen = new Set();
const look = (dir, cx) => {
  let names = []; try { names = fs.readdirSync(dir); } catch (e) { return false; }
  for (const f of names) {
    if (!f.endsWith('.jsonl')) continue;
    const key = f.slice(0, -6), p = path.join(dir, f); if (!/^[\w-]{8,64}$/.test(key)) continue;
    let st; try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.size < 50) continue;
    const old = man.f[key];
    if (seen.has(key) && old && old.m >= st.mtimeMs) continue; // meme discussion dans deux dossiers : la plus recente
    seen.add(key);
    if (old && old.p === p && old.s === st.size && old.m === st.mtimeMs) continue;
    todo.push({ key, p, st, cx });
  }
  return true;
};
let sure = true;
try { for (const d of fs.readdirSync(PROJECTS)) if (!/^-tmp-kloni-|-recap-cwd$/.test(d)) look(path.join(PROJECTS, d), false); } catch (e) { sure = false; } // titres et resumes automatiques : pas des discussions (3 468 sur 4 278 le 24/12)
look(CXLOG, true);
todo.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs); // les plus recentes d'abord : deja utile pendant le tout premier passage
let done = 0, lastSave = Date.now();
for (const j of todo) {
  const old = man.f[j.key], x = old && old.p === j.p ? old : { p: j.p, o: 0, n: 0, cwd: '' };
  try { addTo(j.key, x, j.st); x.s = j.st.size; x.m = j.st.mtimeMs; if (j.cx) x.cx = 1; man.f[j.key] = x; done++; } catch (e) { console.error(j.key + ' : ' + e.message); }
  if (Date.now() - lastSave > 3000) { save(); lastSave = Date.now(); }
}
let gone = 0;
if (sure) for (const k of Object.keys(man.f)) if (!seen.has(k)) { try { fs.unlinkSync(path.join(DIR, k + '.txt')); } catch (e) { /* deja parti */ } delete man.f[k]; gone++; }
if (done || gone || first) save();
console.log(JSON.stringify({ discussions: Object.keys(man.f).length, lues: done, retirees: gone, ms: Date.now() - t0 }));
