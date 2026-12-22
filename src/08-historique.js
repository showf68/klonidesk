'use strict';
// ---------- Historique (fichiers .jsonl de Claude Code) ----------
function cleanText(t) {
  return String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
}
const titleCache = new Map();
function readChunk(fd, pos, len) { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return b.slice(0, n).toString('utf8'); }
function sessionTitle(file, size) {
  const k = file + ':' + size;
  if (titleCache.has(k)) return titleCache.get(k);
  { const c2 = typeof titleCache2 !== 'undefined' && titleCache2.get(file); if (c2 && Date.now() - c2.at < 300000) return c2.title; } // 05/12 : session active qui grandit = pas de relecture de 512 Ko a chaque liste
  let title = '';
  try {
    const fd = fs.openSync(file, 'r');
    const head = readChunk(fd, 0, Math.min(size, 256 * 1024));
    const tail = size > 256 * 1024 ? readChunk(fd, Math.max(0, size - 256 * 1024), 256 * 1024) : '';
    fs.closeSync(fd);
    // Titre donne par l'utilisateur, puis titre automatique de Claude Code (dernier connu).
    for (const re of [/"customTitle":"((?:[^"\\]|\\.)*)"/g, /"aiTitle":"((?:[^"\\]|\\.)*)"/g]) {
      const all = [...(head + '\n' + tail).matchAll(re)];
      if (all.length) { try { title = JSON.parse('"' + all[all.length - 1][1] + '"'); } catch (e) { /* ignore */ } }
      if (title) break;
    }
    if (!title) {
      for (const l of head.split('\n')) {
        if (!l.includes('"type":"user"')) continue;
        let o; try { o = JSON.parse(l); } catch (e) { continue; }
        if (o.isMeta || !o.message) continue;
        const c = o.message.content;
        let t = typeof c === 'string' ? c : (Array.isArray(c) ? (c.find(x => x.type === 'text') || {}).text : '');
        t = cleanText(t);
        const cmd = t && t.match(/<command-name>([^<]+)<\/command-name>/);
        if (cmd) { const a = t.match(/<command-args>([^<]*)<\/command-args>/); t = cmd[1] + (a && a[1] ? ' ' + a[1] : ''); }
        if (!t || t.startsWith('<') || t.startsWith('Caveat:')) continue;
        title = t; break;
      }
    }
  } catch (e) { /* illisible */ }
  title = (title || '(sans titre)').replace(/\s+/g, ' ').slice(0, 90);
  titleCache.set(k, title); if (typeof titleCache2 !== 'undefined') titleCache2.set(file, { size, at: Date.now(), title });
  return title;
}
function listHistory(cwd, limit) {
  const dir = path.join(PROJECTS_DIR, slugOf(cwd));
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')); } catch (e) { return []; }
  return files.map(f => { const p = path.join(dir, f); const st = fs.statSync(p); return { id: f.slice(0, -6), mtime: st.mtimeMs, size: st.size, p }; })
    .filter(x => x.size > 2000)
    .sort((a, b) => b.mtime - a.mtime).slice(0, Math.max(1, Math.min(300, Number(limit) || 40)))
    .map(x => ({ id: x.id, mtime: x.mtime, size: x.size, title: sessionTitle(x.p, x.size) }));
}
// 05/12 : liste « Recentes » SANS bloquer : 1357 journaux dans le dossier PROJET, statSync de chacun + relecture de 512 Ko par session
// active (sa taille change a chaque message => cache titre manque) = /api/history de 1 a 3,7 s, serveur fige pendant ce temps.
// Maintenant : readdir/stat/lecture en fs.promises (par paquets), titre garde 5 min meme si le fichier grandit.
const titleCache2 = new Map(); // fichier -> { size, at, title }
// garde sur disque : apres une relance, la liste « Recentes » ne relit pas 300 x 512 Ko (58 s mesures le 05/12 avec la SD chargee)
const TITLES_FILE = path.join(typeof DATA_DIR !== 'undefined' ? DATA_DIR : os.tmpdir(), 'titles-cache.json');
try { for (const [f, v] of Object.entries(JSON.parse(fs.readFileSync(TITLES_FILE, 'utf8')))) titleCache2.set(f, { size: v.size, at: 0, title: v.title }); } catch (e) { /* pas encore */ }
let titlesSaveT = 0;
function titlesSave() { if (titlesSaveT) return; titlesSaveT = setTimeout(() => { titlesSaveT = 0; const o = {}; for (const [f, v] of titleCache2) o[f] = { size: v.size, title: v.title }; fs.writeFile(TITLES_FILE + '.tmp', JSON.stringify(o), e => { if (!e) fs.rename(TITLES_FILE + '.tmp', TITLES_FILE, () => {}); }); }, 5000); }
async function readChunkAsync(fh, pos, len) { const b = Buffer.alloc(len); const { bytesRead } = await fh.read(b, 0, len, pos); return b.slice(0, bytesRead).toString('utf8'); }
async function sessionTitleAsync(file, size) {
  const c = titleCache2.get(file);
  if (c && (c.size === size || Date.now() - c.at < 300000)) return c.title;
  if (titleCache.has(file + ':' + size)) return titleCache.get(file + ':' + size);
  let head = '', tail = '';
  try {
    const fh = await fs.promises.open(file, 'r');
    try { head = await readChunkAsync(fh, 0, Math.min(size, 256 * 1024)); if (size > 256 * 1024) tail = await readChunkAsync(fh, Math.max(0, size - 256 * 1024), 256 * 1024); } finally { await fh.close(); }
  } catch (e) { /* illisible */ }
  const title = titleFromText(head, tail);
  titleCache2.set(file, { size, at: Date.now(), title }); titlesSave();
  return title;
}
function titleFromText(head, tail) {
  let title = '';
  for (const re of [/"customTitle":"((?:[^"\\]|\\.)*)"/g, /"aiTitle":"((?:[^"\\]|\\.)*)"/g]) {
    const all = [...(head + '\n' + tail).matchAll(re)];
    if (all.length) { try { title = JSON.parse('"' + all[all.length - 1][1] + '"'); } catch (e) { /* ignore */ } }
    if (title) break;
  }
  if (!title) {
    for (const l of head.split('\n')) {
      if (!l.includes('"type":"user"')) continue;
      let o; try { o = JSON.parse(l); } catch (e) { continue; }
      if (o.isMeta || !o.message) continue;
      const c = o.message.content;
      let t = typeof c === 'string' ? c : (Array.isArray(c) ? (c.find(x => x.type === 'text') || {}).text : '');
      t = cleanText(t);
      const cmd = t && t.match(/<command-name>([^<]+)<\/command-name>/);
      if (cmd) { const a = t.match(/<command-args>([^<]*)<\/command-args>/); t = cmd[1] + (a && a[1] ? ' ' + a[1] : ''); }
      if (!t || t.startsWith('<') || t.startsWith('Caveat:')) continue;
      title = t; break;
    }
  }
  return (title || '(sans titre)').replace(/\s+/g, ' ').slice(0, 90);
}
const statCache = new Map(); // fichier -> { mtime, size, at } : un journal inchange depuis longtemps n'est pas re-stat a chaque liste
async function listHistoryAsync(cwd, limit) {
  const dir = path.join(PROJECTS_DIR, slugOf(cwd));
  let names = [];
  try { names = (await fs.promises.readdir(dir)).filter(f => f.endsWith('.jsonl')); } catch (e) { names = []; }
  const now = Date.now(), rows = [];
  for (let i = 0; i < names.length; i += 64) { // par paquets : jamais 1357 stat en vol d'un coup
    await Promise.all(names.slice(i, i + 64).map(async f => {
      const p = path.join(dir, f), c = statCache.get(p);
      // vieux journal (> 1 jour sans changement) vu il y a moins de 10 min : on garde sa mesure
      if (c && now - c.mtime > 86400000 && now - c.at < 600000) { rows.push({ id: f.slice(0, -6), mtime: c.mtime, size: c.size, p }); return; }
      try { const st = await fs.promises.stat(p); statCache.set(p, { mtime: st.mtimeMs, size: st.size, at: now }); rows.push({ id: f.slice(0, -6), mtime: st.mtimeMs, size: st.size, p }); } catch (e) { /* disparu */ }
    }));
  }
  // 12/12 : une session fermee tres vite (alerte collee, 1 echange court) pesait < 2000 octets et disparaissait de « Recentes ».
  // On garde maintenant tout journal > 300 octets qui a un VRAI titre (= au moins un message de l'utilisateur) ; les vides (« sans titre ») restent masques.
  const top = rows.filter(x => x.size > 300).sort((a, b) => b.mtime - a.mtime).slice(0, Math.max(1, Math.min(300, Number(limit) || 40)) + 30);
  const out = [];
  for (const x of top) { const title = await sessionTitleAsync(x.p, x.size); if (x.size <= 2000 && /^\(sans titre\)$/.test(title)) continue; out.push({ id: x.id, mtime: x.mtime, size: x.size, title }); }
  if (typeof closedEngRows === 'function') return out.concat(closedEngRows()).sort((a, b) => b.mtime - a.mtime).slice(0, Math.max(1, Math.min(300, Number(limit) || 40)));
  return out;
}
function transcriptLine(l, out) {
  if (!l || !l.trim()) return;
  let o; try { o = JSON.parse(l); } catch (e) { return; }
  if (o.type === 'system' && o.subtype === 'compact_boundary') { out.push({ type: 'kloni', subtype: 'notice', text: 'Conversation compactee.' }); return; }
  // message d'une autre session (mis en file / lu) : carte dans la conversation (src/33-messages-sessions.js)
  if (l.includes('cross-session-message') && typeof peerEventOf === 'function') { const pe = peerEventOf(o); if (pe) { out.push(pe); return; } }
  // Fin d'un sous-agent en arriere-plan : le journal la garde en « attachment » queued_command (pas en message) ;
  // la page en a besoin pour passer la carte de l'agent a ✓ / ✕ (sinon : « lance en arriere-plan », fin inconnue).
  if (o.type === 'attachment' && o.attachment && o.attachment.type === 'queued_command' && /^\s*<task-notification>/.test(String(o.attachment.prompt || ''))) {
    out.push({ type: 'kloni', subtype: 'user', text: String(o.attachment.prompt).slice(0, 4000) }); return;
  }
  // 29/11 (l’auteur : « j'envoie un message et puis il disparait », Goldman et plein d'autres fois) : un message ecrit PENDANT
  // que Claude travaille est LU en cours de route ; le journal le garde en « attachment » queued_command (pas en ligne « user »).
  // La relecture (rechargement, relance du serveur, retour sur la session) le sautait => la bulle disparaissait alors que Claude
  // l'avait bien recu. Il redevient une bulle normale, a sa place.
  if (o.type === 'attachment' && o.attachment && o.attachment.type === 'queued_command' && !o.isSidechain) {
    const p = o.attachment.prompt, t = cleanText(typeof p === 'string' ? p : Array.isArray(p) ? p.filter(x => x && x.type === 'text').map(x => x.text).join('\n') : '');
    const nImg = Array.isArray(p) ? p.filter(x => x && x.type === 'image').length : 0;
    if (t || nImg) out.push({ type: 'kloni', subtype: 'user', text: t || '(image)', uuid: o.uuid, ts: o.timestamp, midTurn: true });
    return;
  }
  if (o.isMeta || o.isSidechain || o.isCompactSummary || !o.message) return;
  if (o.type === 'user') {
    const c = o.message.content;
    if (typeof c === 'string') {
      let t = cleanText(c);
      const cmd = t.match(/<command-name>([^<]+)<\/command-name>/);
      if (cmd) { const a = t.match(/<command-args>([^<]*)<\/command-args>/); t = cmd[1].trim() + (a && a[1] ? ' ' + a[1].trim() : ''); }
      if (/^\[Request interrupted/.test(t)) out.push({ type: 'kloni', subtype: 'notice', text: 'Interrompu.' });
      else if (t.includes('<local-command-stdout>')) { const v = t.replace(/<\/?local-command-stdout>/g, '').trim(); if (v) out.push({ type: 'kloni', subtype: 'notice', text: v }); }
      else if (t && !t.startsWith('<local-command') && !t.startsWith('Caveat:') && !t.startsWith('This session is being continued')) out.push({ type: 'kloni', subtype: 'user', text: t, uuid: o.uuid, ts: o.timestamp });
    }
    else if (Array.isArray(c)) {
      const texts = c.filter(x => x.type === 'text').map(x => cleanText(x.text)).filter(Boolean);
      const nImg = c.filter(x => x.type === 'image').length;
      // 12/12 : les images du journal (base64) reviennent en apercu apres un redemarrage (les trop lourdes restent « [n image(s)] »)
      const imgs = c.filter(x => x.type === 'image' && x.source && x.source.type === 'base64' && /^image\/(png|jpeg|gif|webp)$/.test(x.source.media_type || '') && typeof x.source.data === 'string' && x.source.data.length < 600000)
        .slice(0, 4).map(x => 'data:' + x.source.media_type + ';base64,' + x.source.data);
      const results = c.filter(x => x.type === 'tool_result');
      if (results.length) out.push(trimEvent({ type: 'user', message: { role: 'user', content: results } }));
      if (texts.length && texts.every(x => /^\[Request interrupted/.test(x))) out.push({ type: 'kloni', subtype: 'notice', text: 'Interrompu.' });
      else if (texts.length || nImg) out.push(Object.assign({ type: 'kloni', subtype: 'user', text: texts.join('\n'), uuid: o.uuid, ts: o.timestamp }, nImg ? { images: imgs, nimg: nImg } : {}));
    }
  } else if (o.type === 'assistant') {
    out.push(trimEvent({ type: 'assistant', message: o.message, parent_tool_use_id: null, uuid: o.uuid })); // 29/11 : sans signature de reflexion ni usage complet (02-sessions.js trimEvent)
  }
}
// 06/12/2026 : « repartir d'ici » sur une LONGUE conversation. La fenetre lue = les N derniers Ko AVANT endPos ; avec un point
// d'arret ancien, il tombait HORS de la fenetre : la boucle ne le voyait jamais et la copie montrait des messages d'APRES le point
// choisi (e2e dans C:/dev/projet, journal de 630 Ko > 512 Ko : « messages relus dans la copie : 0 »). La fenetre finit donc a la
// ligne du point d'arret, cherchee par morceaux de 1 Mo (chevauchement = longueur du motif). -1 : absent (comportement d'avant).
const STOP_CHUNK = 1024 * 1024;
function stopEndSync(fd, end, needle) {
  const n = Buffer.from(needle), b = Buffer.alloc(STOP_CHUNK + n.length);
  for (let pos = 0; pos < end; pos += STOP_CHUNK) {
    const len = fs.readSync(fd, b, 0, Math.min(b.length, end - pos), pos), i = b.subarray(0, len).indexOf(n);
    if (i < 0) continue;
    for (let q = pos + i; q < end; q += STOP_CHUNK) { const l2 = fs.readSync(fd, b, 0, Math.min(b.length, end - q), q), nl = b.subarray(0, l2).indexOf(10); if (nl >= 0) return q + nl + 1; }
    return end;
  }
  return -1;
}
async function stopEndAsync(fh, end, needle) {
  const n = Buffer.from(needle), b = Buffer.alloc(STOP_CHUNK + n.length);
  for (let pos = 0; pos < end; pos += STOP_CHUNK) {
    const { bytesRead: len } = await fh.read(b, 0, Math.min(b.length, end - pos), pos), i = b.subarray(0, len).indexOf(n);
    if (i < 0) continue;
    for (let q = pos + i; q < end; q += STOP_CHUNK) { const { bytesRead: l2 } = await fh.read(b, 0, Math.min(b.length, end - q), q), nl = b.subarray(0, l2).indexOf(10); if (nl >= 0) return q + nl + 1; }
    return end;
  }
  return -1;
}
function readTranscript(cwd, id, endPos, maxBytes, stopUuid) {
  const file = path.join(PROJECTS_DIR, slugOf(cwd), id + '.jsonl');
  const out = [];
  let txt = '';
  try {
    const st = fs.statSync(file);
    let end = endPos ? Math.min(endPos, st.size) : st.size;
    const max = maxBytes || 4 * 1024 * 1024;
    const fd = fs.openSync(file, 'r');
    if (stopUuid) { const at = stopEndSync(fd, end, '"uuid":"' + stopUuid + '"'); if (at > 0) end = Math.min(end, at); }
    const start = Math.max(0, end - max);
    const b = Buffer.alloc(end - start);
    fs.readSync(fd, b, 0, b.length, start);
    fs.closeSync(fd);
    txt = b.toString('utf8');
    if (start > 0) { txt = txt.slice(txt.indexOf('\n') + 1); out.push({ type: 'kloni', subtype: 'more' }); }
  } catch (e) { return out; }
  for (const l of txt.split('\n')) { transcriptLine(l, out); if (stopUuid && l.includes('"uuid":"' + stopUuid + '"')) break; }
  return out;
}
// 05/12 : meme lecture, mais NON BLOQUANTE (fs.promises) : ouvrir une session pendant que la SD sature ne gele plus le serveur.
async function readTranscriptAsync(cwd, id, endPos, maxBytes, stopUuid) {
  const file = path.join(PROJECTS_DIR, slugOf(cwd), id + '.jsonl');
  const out = [];
  let txt = '';
  try {
    const fh = await fs.promises.open(file, 'r');
    try {
      const st = await fh.stat();
      let end = endPos ? Math.min(endPos, st.size) : st.size;
      if (stopUuid) { const at = await stopEndAsync(fh, end, '"uuid":"' + stopUuid + '"'); if (at > 0) end = Math.min(end, at); } // 06/12 : voir stopEndSync
      const max = maxBytes || 4 * 1024 * 1024;
      const start = Math.max(0, end - max);
      const b = Buffer.alloc(end - start);
      await fh.read(b, 0, b.length, start);
      txt = b.toString('utf8');
      if (start > 0) { txt = txt.slice(txt.indexOf('\n') + 1); out.push({ type: 'kloni', subtype: 'more' }); }
    } finally { await fh.close(); }
  } catch (e) { return out; }
  for (const l of txt.split('\n')) { transcriptLine(l, out); if (stopUuid && l.includes('"uuid":"' + stopUuid + '"')) break; }
  return out;
}
const modelCache = new Map();
function lastModel(file, size) {
  const k = file + ':' + size;
  if (modelCache.has(k)) return modelCache.get(k);
  let m = '';
  try {
    const fd = fs.openSync(file, 'r');
    const len = Math.min(size, 64 * 1024);
    const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, size - len); fs.closeSync(fd);
    const all = [...b.toString('utf8').matchAll(/"model":"(claude-[a-z0-9-]+)"/g)];
    if (all.length) m = all[all.length - 1][1];
  } catch (e) { /* illisible */ }
  modelCache.set(k, m);
  return m;
}

// ---------- Recherche dans toutes les conversations (17/11/2026) ----------
// Les fichiers de conversation des 90 derniers jours (les plus recents d'abord), texte des messages de l'utilisateur et de
// Claude seulement. Bornes : 30 resultats, 6 s, 40 Mo par fichier. Rend de quoi rouvrir la conversation (dossier + id).
let searchGen = 0;
// 22/12 : les conversations de plus de 7 jours sont effacees la nuit (ICALL SCRIPTS/MEMORY/mem_purge_conversations.py) ; il en reste un RESUME
// (titre, ce que l'utilisateur a ecrit, derniere reponse), garde 180 jours. La recherche les lit aussi, sinon elle s'arretait a 7 jours.
const ARCHIVE_DIR = path.join(DATA_DIR, 'conversations-resumes');
function archTitle(o) { return String(o.titre || (o.yossef || []).map(t => String(t).replace(/<command-message>[^<]*<\/command-message>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).find(t => t.length > 3) || '(sans titre)').slice(0, 90); }
async function archiveLines(fn) { // du mois le plus recent au plus ancien ; fn rend true pour arreter
  let names = []; try { names = (await fs.promises.readdir(ARCHIVE_DIR)).filter(f => /^\d{4}-\d\d\.jsonl$/.test(f)).sort().reverse(); } catch (e) { return; }
  for (const f of names) {
    let txt; try { txt = await fs.promises.readFile(path.join(ARCHIVE_DIR, f), 'utf8'); } catch (e) { continue; }
    if (fn(txt.split('\n').reverse())) return;
  }
}
// Tri prealable par ripgrep (22/12) : chaque recherche lisait ~3 200 journaux un par un et s'arretait a la limite de 6 s, donc sans avoir tout lu.
// Rend l'ensemble des fichiers qui contiennent le texte, ou null (rg absent ou en echec) : lecture un par un comme avant.
function searchPrefilter(needle, dirs) {
  const have = dirs.filter(d => fs.existsSync(d)); if (!have.length) return Promise.resolve(null);
  return new Promise(resolve => {
    require('child_process').execFile('rg', ['-l', '-i', '-F', '-j2', '--no-messages', '--no-ignore', '--hidden', '--no-config', '--max-depth', '2', '-g', '*.jsonl', '--', needle].concat(have), { timeout: 5000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (e, so) => resolve(e && e.code !== 1 ? null : new Set(String(so).split(/\r?\n/).filter(Boolean).map(p => path.resolve(p))))); // code 1 = aucun fichier
  });
}
async function searchArchive(needle, max) {
  const hits = [], seen = new Set();
  await archiveLines(lines => {
    for (const l of lines) {
      if (!l || !l.toLowerCase().includes(needle)) continue;
      let o; try { o = JSON.parse(l); } catch (e) { continue; }
      const mine = (o.yossef || []).map(String), i = [archTitle(o), ...mine, String(o.fin || '')].findIndex(t => t.toLowerCase().includes(needle));
      if (i < 0) continue;
      const key = mine.length ? mine[0].slice(0, 200) : o.id; if (seen.has(key)) continue; seen.add(key); // Google : le journal et la base donnent le meme texte
      const text = [archTitle(o), ...mine, String(o.fin || '')][i], at = text.toLowerCase().indexOf(needle);
      hits.push({ id: o.id, archive: true, cwd: DEFAULT_CWD, mtime: Date.parse(o.date) || 0, title: archTitle(o), who: i > mine.length ? 'IA' : 'toi',
        snippet: (at > 60 ? '\u2026' : '') + text.slice(Math.max(0, at - 60), at + needle.length + 100).replace(/\s+/g, ' ') + '\u2026' });
    }
    return false;
  });
  return hits.sort((a, b) => b.mtime - a.mtime).slice(0, max);
}
async function archiveGet(id) {
  let r = null;
  if (/^[0-9a-f-]{12,36}$/.test(String(id || ''))) await archiveLines(lines => {
    for (const l of lines) if (l.includes('"' + id + '"')) { try { const o = JSON.parse(l); if (o.id === id) { r = { id, date: o.date, title: archTitle(o), mine: o.yossef || [], last: o.fin || '' }; return true; } } catch (e) { /* ligne coupee */ } }
    return false;
  });
  return r;
}
// 03/12 : ASYNCHRONE. Avant, la boucle lisait des centaines de journaux en lecture synchrone : tout le serveur (page, envois, flux) gelait ~6 s a chaque recherche
// (mesure : /api/ping repondait en 5,6 s pendant une recherche). On rend la main a chaque fichier, et une recherche plus recente annule la precedente.
async function searchAll(q) {
  const gen = ++searchGen;
  const needle = String(q || '').trim().toLowerCase();
  if (needle.length < 2) return [];
  const t0 = Date.now(), out = [], cutoff = Date.now() - 90 * 86400000;
  let files = [];
  try {
    for (const d of fs.readdirSync(PROJECTS_DIR)) {
      if (/^-tmp-kloni-/.test(d)) continue; // titres et relectures automatiques : pas des discussions
      let names = []; try { names = fs.readdirSync(path.join(PROJECTS_DIR, d)).filter(f => f.endsWith('.jsonl')); } catch (e) { continue; }
      for (const f of names) { const p = path.join(PROJECTS_DIR, d, f); try { const st = fs.statSync(p); if (st.mtimeMs > cutoff && st.size > 2000 && st.size < 40e6) files.push({ p, f, mtime: st.mtimeMs, size: st.size }); } catch (e) { /* parti */ } }
    }
  } catch (e) { /* PROJECTS_DIR absent */ }
  // Sessions Google / Codex / OpenCode fermees : leurs journaux sont dans codex-transcripts/<sid>.jsonl
  if (Array.isArray(closedEng)) {
    const cxDir = typeof CX_LOG !== 'undefined' ? CX_LOG : path.join(DATA_DIR, 'codex-transcripts');
    for (const eng of closedEng) {
      if (!eng || !eng.sid || !eng.thread || (eng.mtime && eng.mtime <= cutoff)) continue;
      const p = path.join(cxDir, eng.sid + '.jsonl');
      try { const st = fs.statSync(p); if (st.size > 50 && st.size < 40e6) files.push({ p, f: eng.thread, mtime: eng.mtime || st.mtimeMs, size: st.size, eng }); } catch (e) { /* absent */ }
    }
  }
  const only = await searchPrefilter(needle, [PROJECTS_DIR, typeof CX_LOG !== 'undefined' ? CX_LOG : path.join(DATA_DIR, 'codex-transcripts')]);
  if (gen !== searchGen) return out;
  if (only) files = files.filter(x => only.has(path.resolve(x.p)));
  files.sort((a, b) => b.mtime - a.mtime);
  for (const x of files) {
    if (out.length >= 30 || Date.now() - t0 > 6000) break;
    await new Promise(r => setImmediate(r)); if (gen !== searchGen) return out; // une recherche plus recente est partie
    let txt; try { txt = await fs.promises.readFile(x.p, 'utf8'); } catch (e) { continue; }
    if (!txt.toLowerCase().includes(needle)) continue;
    let cwd = x.eng ? (x.eng.cwd || DEFAULT_CWD) : '', hit = null;
    for (const l of txt.split('\n')) {
      let o;
      if (x.eng) {
        if (!l || l.length > 2 * 1024 * 1024) continue;
        try { o = JSON.parse(l); } catch (e) { continue; }
        let who = '', text = '';
        if (o.type === 'kloni' && o.subtype === 'user' && o.text) { who = 'toi'; text = String(o.text); }
        else if (o.type === 'assistant' && o.message) {
          const c = o.message.content;
          who = x.eng.opencode ? 'OpenCode' : x.eng.agy ? 'Google' : 'Codex';
          text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '';
        } else continue;
        const i = text.toLowerCase().indexOf(needle);
        if (i >= 0) { hit = { who, snippet: (i > 60 ? '\u2026' : '') + text.slice(Math.max(0, i - 60), i + needle.length + 100).replace(/\s+/g, ' ') + '\u2026' }; break; }
      } else {
        if (!l.includes('"message"')) continue;
        try { o = JSON.parse(l); } catch (e) { continue; }
        if (!cwd && o.cwd) cwd = o.cwd;
        if ((o.type !== 'user' && o.type !== 'assistant') || o.isMeta || o.isSidechain || !o.message) continue;
        const c = o.message.content;
        const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
        const i = text.toLowerCase().indexOf(needle);
        if (i >= 0) { hit = { who: o.type === 'user' ? 'toi' : 'Claude', snippet: (i > 60 ? '\u2026' : '') + text.slice(Math.max(0, i - 60), i + needle.length + 100).replace(/\s+/g, ' ') + '\u2026' }; if (!cwd && o.cwd) cwd = o.cwd; }
        if (hit && cwd) break;
      }
    }
    if (hit) out.push(x.eng
      ? { id: x.eng.thread, cwd: cwd || DEFAULT_CWD, mtime: x.mtime, title: x.eng.title || '(sans titre)', engine: x.eng.opencode ? 'opencode' : x.eng.agy ? 'agy' : 'codex', who: hit.who, snippet: hit.snippet }
      : { id: x.f.slice(0, -6), cwd: cwd || DEFAULT_CWD, mtime: x.mtime, title: sessionTitle(x.p, x.size), who: hit.who, snippet: hit.snippet });
  }
  if (gen !== searchGen) return out;
  const alive = new Set(out.map(x => x.id));
  return out.concat((await searchArchive(needle, 30)).filter(x => !alive.has(x.id)).slice(0, Math.max(10, 30 - out.length)));
}

// Texte d'une session Codex / Google (agy) : son journal (codex-transcripts/<id>.jsonl) a nos lignes « kloni/user » (ce que l’auteur a ecrit)
// et des messages « assistant » au format Claude. Sert a « Copier le texte » et au changement de fournisseur (04/12 : une discussion Claude par
// Google basculee vers Claude repartait SANS contexte, le texte etant cherche seulement dans le journal Claude).
async function codexConversationText(file) {
  const out = [];
  let rl;
  try { rl = require('readline').createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity }); } catch (e) { return ''; }
  try {
    for await (const line of rl) {
      if (!line || line.length > 2 * 1024 * 1024) continue;
      let o; try { o = JSON.parse(line); } catch (e) { continue; }
      if (o.type === 'kloni' && o.subtype === 'user' && o.text) { out.push('--- Moi :\n' + String(o.text).trim()); continue; }
      if (o.type !== 'assistant' || !o.message) continue;
      const c = o.message.content;
      const txt = (typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text || '') : []).map(x => String(x).trim()).filter(Boolean).join('\n\n');
      if (!txt) continue;
      const prev = out[out.length - 1];
      if (prev && prev.startsWith('--- Claude :\n')) out[out.length - 1] = prev + '\n\n' + txt; else out.push('--- Claude :\n' + txt);
    }
  } catch (e) { /* fichier disparu en cours de lecture */ }
  const r = out.join('\n\n'); return r.length > 2 * 1024 * 1024 ? r.slice(-2 * 1024 * 1024) : r;
}

// Texte d'une conversation, sans les actions (23/11, « copier toute la session pour la passer a une autre ») :
// seulement ce que l'utilisateur a ecrit et ce que Claude a repondu (blocs texte) ; ni outils, ni resultats, ni rappels systeme.
// Audit 23/11 : lecture EN FLUX (readline, la boucle du serveur n'est pas gelee sur un journal de 100 Mo), lignes d'outils ecartees
// sans JSON.parse, lignes > 2 Mo (images) sautees, resultat borne a 2 Mo (on garde la FIN, la plus utile pour reprendre).
async function conversationText(file) {
  const out = [];
  const MAX_OUT = 2 * 1024 * 1024;
  let total = 0;
  const push = t => { out.push(t); total += t.length; while (total > MAX_OUT && out.length > 1) total -= out.shift().length; };
  let rl;
  try { rl = require('readline').createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity }); } catch (e) { return ''; }
  try {
    for await (const line of rl) {
      if (!line || line.length > 2 * 1024 * 1024) continue;
      const kind = line.includes('"queued_command"') ? 'q' : line.includes('"type":"assistant"') ? 'a' : line.includes('"type":"user"') ? 'u' : '';
      if (!kind) continue;
      if (kind !== 'q' && line.includes('"tool_result"') && !line.includes('"type":"text"')) continue; // resultat d'outil pur
      let o; try { o = JSON.parse(line); } catch (e) { continue; }
      // message ecrit PENDANT que Claude travaillait : ligne « attachment » queued_command (sinon il manquerait au texte copie)
      if (o.type === 'attachment' && o.attachment && o.attachment.type === 'queued_command') {
        const p = o.attachment.prompt, q = (typeof p === 'string' ? p : Array.isArray(p) ? p.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '').trim();
        const peer = q.match(/^<cross-session-message[^>]*from-name="([^"]*)"[^>]*>([\s\S]*?)(<\/cross-session-message>|$)/);
        if (peer) push('--- Message de la session ' + peer[1] + ' :\n' + peer[2].trim());
        else if (q && !/^\s*<task-notification>/.test(q)) push('--- Moi (pendant le travail) :\n' + q);
        continue;
      }
      if (o.isMeta || o.isCompactSummary || !o.message) continue;
      const c = o.message.content;
      const parts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text || '') : [];
      const txt = parts.map(t => String(t).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim())
        .filter(t => t && !/^<(command-|local-command-)/.test(t) && !/^\[Request interrupted/.test(t)).join('\n\n');
      if (!txt) continue;
      if (o.type === 'user') push('--- Moi :\n' + txt);
      else if (o.type === 'assistant') {
        const prev = out[out.length - 1];
        if (prev && prev.startsWith('--- Claude :\n')) { const j = prev + '\n\n' + txt; total += j.length - prev.length; out[out.length - 1] = j; } // une reponse en plusieurs messages = un seul bloc
        else push('--- Claude :\n' + txt);
      }
    }
  } catch (e) { /* fichier disparu en cours de lecture : on rend ce qu'on a */ }
  return out.join('\n\n');
}

// ---------- Sessions Codex / Google FERMEES dans « Recentes » (10/12/2026, l’auteur : « recentes ne garde que Claude ») ----------
// « Recentes » lisait seulement les journaux .jsonl de Claude Code : une session Codex ou Google fermee disparaissait pour toujours.
// A la fermeture on note son fil (codexThread) ; la liste les fusionne ; un clic la rouvre sur le MEME fil, avec le meme identifiant
// de session (sa conversation affichee est relue de codex-transcripts/<id>.jsonl par cxRestore).
const CLOSED_ENG_FILE = path.join(DATA_DIR, 'closed-engines.json');
let closedEng = []; try { closedEng = JSON.parse(fs.readFileSync(CLOSED_ENG_FILE, 'utf8')); if (!Array.isArray(closedEng)) closedEng = []; } catch (e) { /* aucun encore */ }
function closedEngSave() { try { fs.writeFileSync(CLOSED_ENG_FILE + '.tmp', JSON.stringify(closedEng)); fs.renameSync(CLOSED_ENG_FILE + '.tmp', CLOSED_ENG_FILE); } catch (e) { console.error('[recentes] closed-engines.json non ecrit : ' + e.message); } } // synchrone : deux fermetures simultanees ne se croisent plus dans le meme .tmp (relecture /brain 10/12)
function closedEngRemember(s) {
  if (s.engine !== 'codex' || (!s.codexThread && !s.cxCarry && !s.kdCarry)) return;
  if (s.opencode && !s._ocHadTurn && !s.lastUserText && !s.hist) return; // pre-chauffee mais jamais utilisee
  const thread = s.codexThread || s.id; // changement de compte avant le premier envoi
  closedEng = closedEng.filter(x => x.thread !== thread);
  closedEng.unshift({ sid: s.id, thread, kdCarry: s.kdCarry || undefined, kdMixed: s.kdMixed || undefined, cxCarry: s.cxCarry || undefined, agy: !!s.agy, opencode: !!s.opencode, cwd: s.cwd, title: s.title || '', model: s.model || '', effort: s.effort || '', mode: s.permissionMode || s.mode || '', account: s.cxAccount || null, mtime: Date.now() });
  closedEng = closedEng.slice(0, 300); closedEngSave();
}
function closedEngPeek(thread) { return closedEng.find(x => x.thread === thread) || null; }
function closedEngTake(thread) { const i = closedEng.findIndex(x => x.thread === thread); if (i < 0) return null; const x = closedEng.splice(i, 1)[0]; closedEngSave(); return x; } // a appeler APRES la reouverture reussie
// journal efface (plus de 7 jours) = plus rien a rouvrir : son resume reste trouvable par la recherche
function closedEngRows() { return closedEng.filter(x => Date.now() - x.mtime < 7 * 86400000 || fs.existsSync(path.join(DATA_DIR, 'codex-transcripts', x.sid + '.jsonl'))).map(x => ({ id: x.thread, mtime: x.mtime, size: 0, title: x.title || '(sans titre)', engine: x.opencode ? 'opencode' : x.agy ? 'agy' : 'codex' })); }
