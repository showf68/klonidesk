#!/usr/bin/env node
'use strict';
// Transcrire un FICHIER audio par le service de dictee de Claude (voice_stream, le meme que le micro de KloniDesk / Claude Code).
// Usage : node tools/transcrire.js <fichier audio|video|.alaw> [--langue he|fr|en|...] [--vitesse 20] [--tranche 300] [--temps] [--sortie f.txt]
// Mesures du 06/12/2026 (DOCS/kb/klonidesk.md § Transcrire un fichier par Claude) :
//  - 10 min d'hebreu en UN flux a x20 = complet (10/10) en 43 s ; 30 min en un flux = des morceaux PERDUS (26/30 a x20, 18/30 a x40)
//    => tranches de 5 min, coupees au silence le plus proche, plusieurs flux en parallele.
//  - « yi » (yiddish) est refuse par le service (fermeture 1003).
// Compte : le compte ACTIF de KloniDesk ; jamais un compte de askFirstAccounts (personal.json) sans permission.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');

const HOME = os.homedir();
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = n => args.includes('--' + n);
const WITH_VALUE = ['--langue', '--vitesse', '--tranche', '--sortie', '--parallele'];
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && WITH_VALUE.includes(args[i - 1])));
if (!file || !fs.existsSync(file)) { console.error('Usage : transcrire.js <fichier audio> [--langue he] [--vitesse 20] [--tranche 300] [--temps] [--sortie f.txt]'); process.exit(2); }
const LANG = opt('langue', 'he'), SPEED = Math.max(1, Number(opt('vitesse', 20))), SEG = Math.max(30, Number(opt('tranche', 300)));
const PAR = Math.max(1, Number(opt('parallele', 3)));
const RATE = 16000, BPS = RATE * 2; // linear16 mono

// ---------- jeton du compte actif ----------
function token() {
  const dataDir = process.env.KLONIDESK_DATA || (process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'KloniDesk') : path.join(HOME, '.local', 'share', 'klonidesk'));
  let acc = { active: 'principal', list: [{ alias: 'principal', kind: 'main' }] };
  try { acc = JSON.parse(fs.readFileSync(path.join(dataDir, 'accounts.json'), 'utf8')); } catch (e) { /* defaut : compte principal */ }
  let askFirst = [];
  try { askFirst = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'personal.json'), 'utf8')).askFirstAccounts || []; } catch (e) { /* aucun */ }
  const a = (acc.list || []).find(x => x.alias === acc.active) || { kind: 'main' };
  if (askFirst.includes(a.alias)) throw new Error('Compte actif « ' + a.alias + ' » = compte prete (askFirstAccounts) : pas sans permission');
  if (a.kind === 'routerlab') throw new Error('Compte actif RouterLab : pas de dictee Claude');
  if (a.kind === 'token') return fs.readFileSync(path.join(dataDir, 'accounts', a.id + '.token'), 'utf8').trim();
  const dir = a.kind === 'login' ? path.join(dataDir, 'accounts', a.id) : path.join(HOME, '.claude');
  const c = JSON.parse(fs.readFileSync(path.join(dir, '.credentials.json'), 'utf8')).claudeAiOauth;
  if (c.expiresAt && c.expiresAt < Date.now() + 30000) throw new Error('Jeton du compte « ' + (a.alias || 'principal') + ' » expire : une session Claude le renouvelle');
  return c.accessToken;
}

// ---------- decoupe au silence ----------
function cuts(pcm) {
  const n = pcm.length / 2, frame = 320, win = 15; // 20 ms, fenetre 300 ms
  const nf = Math.floor(n / frame), e = new Float64Array(nf);
  for (let f = 0; f < nf; f++) { let s = 0; for (let i = f * frame; i < (f + 1) * frame; i++) { const v = pcm.readInt16LE(i * 2); s += v * v; } e[f] = s; }
  const out = [0], fps = RATE / frame;
  for (let target = SEG * fps; target < nf - 30 * fps; target += SEG * fps) {
    let best = target, bestE = Infinity;
    for (let f = Math.max(out[out.length - 1] + 60 * fps, target - 20 * fps); f < Math.min(nf - win, target + 20 * fps); f++) {
      let s = 0; for (let k = 0; k < win; k++) s += e[f + k];
      if (s < bestE) { bestE = s; best = f + (win >> 1); }
    }
    out.push(best); target = best;
  }
  return out.map(f => f * frame * 2).concat(pcm.length);
}

// ---------- une tranche = un flux voice_stream ----------
function stream(tok, buf, speed) {
  return new Promise(resolve => {
    const q = new URLSearchParams({ encoding: 'linear16', sample_rate: String(RATE), channels: '1', endpointing_ms: '300', utterance_end_ms: '1000', language: LANG, use_conversation_engine: 'true' });
    const ws = new WebSocket('wss://api.anthropic.com/api/ws/speech_to_text/voice_stream?' + q, { headers: { Authorization: 'Bearer ' + tok, 'User-Agent': 'claude-cli/KloniDesk (external, cli)', 'x-app': 'cli' } });
    const done = []; let cur = '', err = '', iv = null, end = false;
    const finish = code => { if (end) return; end = true; clearInterval(iv); if (cur) done.push(cur); try { ws.close(); } catch (e) { /* ferme */ } resolve({ text: done.join(' ').replace(/\s+/g, ' ').trim(), code, err }); };
    const guard = setTimeout(() => finish('delai'), (buf.length / BPS / speed + 60) * 1000);
    ws.onopen = () => {
      let i = 0; const CH = BPS / 10; // 100 ms d'audio par envoi
      iv = setInterval(() => {
        if (i >= buf.length) { clearInterval(iv); setTimeout(() => { try { ws.send(JSON.stringify({ type: 'CloseStream' })); } catch (e) { /* ferme */ } }, 600); return; }
        ws.send(buf.subarray(i, i + CH)); i += CH;
      }, 100 / speed);
    };
    ws.onmessage = m => {
      let o; try { o = JSON.parse(String(m.data)); } catch (e) { return; }
      if (o.type === 'TranscriptText' || o.type === 'TranscriptInterim') {
        let t = o.data || ''; const prev = done.join(' ');
        if (prev && t.startsWith(prev)) t = t.slice(prev.length).trim(); // texte cumulatif apres une fin de phrase : ne pas doubler
        cur = t;
      } else if (o.type === 'TranscriptEndpoint') { if (cur) done.push(cur); cur = ''; }
      else if (o.type === 'TranscriptStreamEnd') { clearTimeout(guard); finish(1000); }
      else if (o.type === 'TranscriptError' || o.type === 'error') err = o.description || o.message || o.error_code || 'erreur';
    };
    ws.onerror = e => { err = err || (e && (e.message || (e.error && e.error.message))) || 'erreur ws'; };
    ws.onclose = e => { clearTimeout(guard); finish(e && e.code); };
  });
}

const hms = s => [s / 3600, (s % 3600) / 60, s % 60].map(x => String(Math.floor(x)).padStart(2, '0')).join(':');

(async () => {
  const tok = token();
  // .alaw / .ulaw = G.711 brut 8 kHz SANS en-tete (enregistrements telephone, /histoire) : ffmpeg ne peut pas le deviner
  const raw = { '.alaw': 'alaw', '.ulaw': 'mulaw', '.al': 'alaw', '.ul': 'mulaw' }[path.extname(file).toLowerCase()];
  const pcm = execFileSync('ffmpeg', ['-v', 'error'].concat(raw ? ['-f', raw, '-ar', '8000', '-ac', '1'] : [], ['-i', file, '-vn', '-f', 's16le', '-ac', '1', '-ar', String(RATE), '-']), { maxBuffer: 4 << 30 });
  const dur = pcm.length / BPS;
  const b = cuts(pcm), segs = [];
  for (let i = 0; i + 1 < b.length; i++) segs.push({ i, start: b[i] / BPS, buf: pcm.subarray(b[i], b[i + 1]) });
  console.error('audio ' + hms(dur) + ', ' + segs.length + ' tranche(s), langue ' + LANG + ', vitesse x' + SPEED);
  const t0 = Date.now(), res = new Array(segs.length);
  let next = 0;
  const worker = async () => {
    while (next < segs.length) {
      const s = segs[next++];
      let r = await stream(tok, s.buf, SPEED);
      if (r.code !== 1000 || (!r.text && s.buf.length > BPS * 5)) { // echec ou tranche muette suspecte : une 2e fois, plus lentement
        console.error('tranche ' + (s.i + 1) + ' : ' + (r.err || 'code ' + r.code) + ' -> nouvel essai a x5');
        const r2 = await stream(tok, s.buf, 5); if (r2.code === 1000 && r2.text.length >= r.text.length) r = r2;
      }
      res[s.i] = r;
      console.error('tranche ' + (s.i + 1) + '/' + segs.length + ' (' + hms(s.start) + ') : ' + r.text.length + ' car.' + (r.code !== 1000 ? ' ECHEC ' + (r.err || r.code) : ''));
    }
  };
  await Promise.all(Array.from({ length: Math.min(PAR, segs.length) }, worker));
  const txt = segs.map(s => (flag('temps') ? '[' + hms(s.start) + '] ' : '') + (res[s.i].text || (res[s.i].code !== 1000 ? '[TRANCHE NON TRANSCRITE]' : ''))).filter(Boolean).join(flag('temps') ? '\n\n' : '\n');
  const failed = res.filter(r => r.code !== 1000).length;
  console.error('fini en ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s' + (failed ? ', ' + failed + ' tranche(s) en ECHEC' : ''));
  if (opt('sortie')) fs.writeFileSync(opt('sortie'), txt + '\n'); else process.stdout.write(txt + '\n');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('ERREUR : ' + e.message); process.exit(1); });
