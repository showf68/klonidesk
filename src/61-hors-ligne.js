'use strict';
// ---------- Appli hors ligne (22/12) : une action partie d'un telephone au reseau instable ne s'execute JAMAIS deux fois ----------
// L'appli ecrit chaque geste sur le telephone AVANT de l'envoyer, puis le renvoie tant qu'elle n'a pas de reponse. Sans memoire ici, une
// reponse perdue en route = le meme message envoye deux fois, deux sessions creees, deux mails partis.
// `_idem` voyage DANS LE CORPS (pas dans un en-tete) : le pont multi-machines (49) relit et retransmet le corps, pas les en-tetes.
const IDEM_FILE = path.join(DATA_DIR, 'idem.jsonl');
const IDEM_TTL = 7 * 86400e3, IDEM_RUN_TTL = 15 * 60e3, IDEM_RE = /^[A-Za-z0-9_-]{8,64}$/;
// Actions qui touchent un tiers : si le serveur s'arrete PENDANT, on ne sait pas si c'est parti -> on le dit, on ne refait pas tout seul.
const IDEM_FRAGILE = new Set(['/api/mail/reply']);
const idemDone = new Map(), idemRun = new Map(), idemStarted = new Map();
let idemLoaded = false;
function idemLoad() {
  if (idemLoaded) return; idemLoaded = true;
  let lines = [];
  try { lines = fs.readFileSync(IDEM_FILE, 'utf8').split('\n').filter(Boolean); } catch (e) { return; /* premier demarrage */ }
  const lim = Date.now() - IDEM_TTL;
  for (const l of lines) {
    let o; try { o = JSON.parse(l); } catch (e) { continue; }
    if (!o || !o.k || !(o.at > lim)) continue;
    if (o.end) idemStarted.delete(o.k); else if (o.start) idemStarted.set(o.k, o.at); else { idemDone.set(o.k, o); idemStarted.delete(o.k); }
  }
  const out = [...idemDone.values()].concat([...idemStarted].map(([k, at]) => ({ k, at, start: true })));
  if (out.length < lines.length) { try { const tmp = IDEM_FILE + '.tmp'; fs.writeFileSync(tmp, out.map(o => JSON.stringify(o) + '\n').join(''), { mode: 0o600 }); fs.renameSync(tmp, IDEM_FILE); } catch (e) { log('hors ligne : menage impossible', e.message); } }
}
function idemWrite(o) { try { fs.appendFileSync(IDEM_FILE, JSON.stringify(o) + '\n', { mode: 0o600 }); } catch (e) { log('hors ligne : memoire non ecrite', e.message); } }
// true = la reponse est (ou sera) donnee ici, la route ne doit rien faire
function idemBegin(res, pathname, b) {
  const id = b._idem; if (id === undefined) return false;
  delete b._idem;
  if (typeof id !== 'string' || !IDEM_RE.test(id)) return false;
  idemLoad();
  const k = pathname + ' ' + id, now = Date.now(), d = idemDone.get(k);
  if (d && now - d.at < IDEM_TTL) { json(res, d.code, Object.assign({}, d.r, { dedup: true })); return true; }
  const run = idemRun.get(k);
  if (run && now - run.at < IDEM_RUN_TTL) { run.wait.push(res); return true; } // la 1re tentative travaille encore : meme reponse pour les deux
  if (IDEM_FRAGILE.has(pathname)) {
    if (idemStarted.has(k) && b.confirm !== true) { json(res, 409, { error: 'Le serveur s’est arrêté pendant l’envoi : ce mail est peut-être déjà parti. Vérifie dans Gmail avant de réessayer.', unsure: true }); return true; }
    idemStarted.set(k, now); idemWrite({ k, at: now, start: true });
  }
  idemRun.set(k, { at: now, wait: [] });
  res._idem = k;
  return false;
}
// appele par json() (12-page-et-versions.js) pour toute reponse d'une route marquee
function idemEnd(res, code, o) {
  const k = res._idem; res._idem = '';
  const run = idemRun.get(k); idemRun.delete(k);
  if (code < 400) {
    let r = o && typeof o === 'object' && !Array.isArray(o) ? o : { ok: true };
    try { if (JSON.stringify(r).length > 60000) r = { ok: true }; } catch (e) { r = { ok: true }; }
    const rec = { k, at: Date.now(), code, r };
    idemDone.set(k, rec); idemStarted.delete(k); idemWrite(rec);
    if (idemDone.size > 6000) for (const x of [...idemDone.keys()].slice(0, 1000)) idemDone.delete(x);
  } else if (idemStarted.delete(k)) idemWrite({ k, at: Date.now(), end: true }); // refus net : un nouvel essai est permis
  for (const w of (run && run.wait) || []) { try { json(w, code, o); } catch (e) { /* parti */ } }
}

// ---------- Dictee enregistree sans reseau : transcription d'un FICHIER par le meme service que le micro (methode : tools/transcrire.js) ----------
const STT_URL = /^ws:\/\/127\.0\.0\.1:\d+\//.test(process.env.KLONIDESK_STT_URL || '') ? process.env.KLONIDESK_STT_URL : 'wss://api.anthropic.com/api/ws/speech_to_text/voice_stream';
const STT_BPS = 32000; // linear16 mono 16 kHz
function sttDecode(file) {
  if (/\.pcm$/i.test(file)) return fs.promises.readFile(file);
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const out = []; let err = '';
    p.stdout.on('data', c => out.push(c)); p.stderr.on('data', c => { if (err.length < 400) err += c; });
    p.on('error', e => reject(new Error('audio illisible : ' + e.message)));
    p.on('close', c => { const buf = Buffer.concat(out); if (c || !buf.length) reject(new Error('audio illisible : ' + (err.trim() || 'vide'))); else resolve(buf); });
  });
}
// tranches de 5 min coupees au silence le plus proche (au-dela, le service perd des morceaux : mesure du 06/12)
function sttCuts(pcm) {
  const seg = 300 * STT_BPS, cuts = [0], step = 640, win = 15;
  const energy = at => { let e = 0; for (let i = at; i < at + step * win && i + 1 < pcm.length; i += 8) { const v = pcm.readInt16LE(i); e += v * v; } return e; };
  while (pcm.length - cuts[cuts.length - 1] > seg + 30 * STT_BPS) {
    const t = cuts[cuts.length - 1] + seg; let best = t, bestE = Infinity;
    for (let at = t - 20 * STT_BPS; at < Math.min(t + 20 * STT_BPS, pcm.length - step * win); at += step) { const e = energy(at); if (e < bestE) { bestE = e; best = at + step * (win >> 1); } }
    cuts.push(best - best % 2);
  }
  return cuts.concat(pcm.length - pcm.length % 2);
}
function sttStream(buf, speed, lang, vocab) {
  return new Promise(resolve => {
    const tok = oauthToken(); if (!tok) return resolve({ text: '', code: 0, err: 'Pas de connexion Claude sur ce serveur' });
    const q = new URLSearchParams({ encoding: 'linear16', sample_rate: '16000', channels: '1', endpointing_ms: '300', utterance_end_ms: '1000', language: lang, use_conversation_engine: 'true' });
    for (const t of vocab.keyterms) q.append('keyterms', t);
    const ws = new WebSocket(STT_URL + '?' + q, { headers: { Authorization: 'Bearer ' + tok, 'User-Agent': 'claude-cli/KloniDesk (external, cli)', 'x-app': 'cli' } });
    const done = []; let cur = '', err = '', iv = null, end = false;
    const finish = code => { if (end) return; end = true; clearInterval(iv); clearTimeout(guard); if (cur) done.push(cur); try { ws.close(); } catch (e) { /* ferme */ } resolve({ text: done.join(' ').replace(/\s+/g, ' ').trim(), code, err }); };
    const guard = setTimeout(() => finish(0), (buf.length / STT_BPS / speed + 45) * 1000);
    ws.onopen = () => {
      let i = 0; const CH = STT_BPS / 10;
      iv = setInterval(() => {
        if (i >= buf.length) { clearInterval(iv); setTimeout(() => { try { ws.send(JSON.stringify({ type: 'CloseStream' })); } catch (e) { /* ferme */ } }, 600); return; }
        try { ws.send(buf.subarray(i, i + CH)); } catch (e) { /* ferme : onclose tranche */ } i += CH;
      }, 100 / speed);
    };
    ws.onmessage = m => {
      let o; try { o = JSON.parse(String(m.data)); } catch (e) { return; }
      if (o.type === 'TranscriptText' || o.type === 'TranscriptInterim') { let t = o.data || ''; const prev = done.join(' '); if (prev && t.startsWith(prev)) t = t.slice(prev.length).trim(); cur = t; }
      else if (o.type === 'TranscriptEndpoint') { if (cur) done.push(cur); cur = ''; }
      else if (o.type === 'TranscriptStreamEnd') finish(1000);
      else if (o.type === 'TranscriptError' || o.type === 'error') err = o.description || o.message || o.error_code || 'erreur';
    };
    ws.onerror = e => { err = err || (e && (e.message || (e.error && e.error.message))) || 'erreur ws'; };
    ws.onclose = e => finish(e && e.code);
  });
}
// moteur choisi d'abord, l'autre s'il ne rend rien de fiable (64)
async function sttPiece(buf, lang, vocab) {
  let r = { text: '', code: 0, err: 'Aucun moteur de dictée : connectez un compte Google ou Claude' }, vide = null;
  for (const eng of dictPlan()) {
    if (eng === 'google') r = await gdFile(buf, lang);
    else {
      r = await sttStream(buf, 20, lang, vocab);
      if (r.code !== 1000 || (!r.text && buf.length > STT_BPS * 2)) { const r2 = await sttStream(buf, 5, lang, vocab); if (r2.code === 1000 || r2.text.length > r.text.length) r = r2; }
    }
    if (r.code === 1000 && (r.text || buf.length < STT_BPS * 2 || gdQuiet(buf))) return r;
    if (r.code === 1000) vide = r; // du son mais aucun mot : l'autre moteur verifie
    log('dictee fichier', eng, r.code === 1000 ? 'rien ecrit' : 'en panne : ' + (r.err || 'code ' + r.code));
  }
  return vide || r;
}
async function voiceFile(b) {
  const root = path.join(DATA_DIR, 'uploads') + path.sep, file = path.resolve(String(b.path || ''));
  if (!file.startsWith(root) || !/^dictee-[\w.-]+\.(aac|pcm)$/.test(path.basename(file))) throw Object.assign(new Error('fichier de dictée invalide'), { code: 400 });
  if (!fs.existsSync(file)) throw Object.assign(new Error('fichier de dictée absent du serveur'), { code: 410 }); // l'appli le renvoie
  const lang = /^[a-z]{2}$/.test(String(b.lang || '')) ? b.lang : 'fr', vocab = dictVocab(), t0 = Date.now();
  const pcm = await sttDecode(file), cuts = sttCuts(pcm), parts = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const buf = pcm.subarray(cuts[i], cuts[i + 1]);
    const r = await sttPiece(buf, lang, vocab);
    // une tranche en echec = TOUT en echec : l'appli garde l'audio et reessaie, jamais un texte troue
    if (r.code !== 1000) throw Object.assign(new Error('transcription impossible : ' + (r.err || 'code ' + r.code)), { code: 503 });
    if (r.text) parts.push(r.text);
  }
  const text = dictFix(parts.join(' ').trim(), vocab.fixes), sec = Math.round(pcm.length / STT_BPS);
  log('dictee fichier', sec + ' s', cuts.length - 1, 'tranche(s)', text.length, 'car. en', Date.now() - t0, 'ms');
  if (text) fs.promises.unlink(file).catch(() => { /* deja parti */ });
  return { ok: true, text, sec };
}
