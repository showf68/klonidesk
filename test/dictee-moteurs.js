// Dictee a deux moteurs (src/07-dictee.js, src/64-dictee-google.js) : serveur isole + faux service Claude + faux agy.
//   1. moteur choisi dans les reglages ; l'autre reprend TOUT le son quand le premier tombe, sans message d'erreur
//   2. Google : « pas connecte » au demarrage, un seul flux a la fois, flux ferme par Google en longue dictee (rien de perdu)
//   3. dictee enregistree (voice/file) par Google, puis par Claude si Google refuse ; agy s'arrete avec le serveur
// Usage : node test/dictee-moteurs.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-dm-')), F = n => path.join(DATA, n);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', ok = 0, ko = 0, claude = 'ok', claudeBytes = 0, claudeN = 0;
const check = (c, m, x) => { if (c) { ok++; console.log('  OK   ', m); } else { ko++; console.error('  ECHEC', m, x === undefined ? '' : JSON.stringify(x)); } };
const mode = m => fs.writeFileSync(F('mode'), m), gg = () => { try { return JSON.parse(fs.readFileSync(F('vu.json'), 'utf8')); } catch (e) { return { bytes: 0, flux: 0, max: 0, seq: true }; } };
const raz = () => { try { fs.unlinkSync(F('vu.json')); } catch (e) { /* rien */ } claudeBytes = 0; claudeN = 0; };

// faux agy : meme protocole que le vrai (trames Connect), ecrit son port dans --log-file, s'arrete quand son entree se ferme
fs.writeFileSync(F('agy'), `#!/usr/bin/env node
'use strict';
const fs = require('fs'), http = require('http'), D = ${JSON.stringify(DATA)}, t0 = Date.now(), V = { bytes: 0, flux: 0, max: 0, seq: true, pid: process.pid };
const lf = process.argv[process.argv.indexOf('--log-file') + 1], mode = () => { try { return fs.readFileSync(D + '/mode', 'utf8'); } catch (e) { return 'ok'; } };
const save = () => fs.writeFileSync(D + '/vu.json', JSON.stringify(V)); let live = null, n = 0;
const send = (res, o) => { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(5); h.writeUInt32BE(b.length, 1); res.write(Buffer.concat([h, b])); };
const srv = http.createServer((req, res) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => {
  const m = req.url.split('/').pop(), raw = Buffer.concat(c);
  if (!req.headers['x-codeium-csrf-token']) { res.writeHead(403); return res.end(); }
  if (m === 'StreamAudioTranscription') {
    res.writeHead(200, { 'Content-Type': 'application/connect+json' });
    const bad = (code, message) => { send(res, { error: { code, message } }); res.end(); };
    if (Date.now() - t0 < 700) return bad('unauthenticated', 'You are not logged into Antigravity.');
    if (mode() === 'refus' || live) return bad('resource_exhausted', 'Concurrent audio stream limit reached. Your limit will reset after 5m26s.');
    try { V.bytes = JSON.parse(fs.readFileSync(D + '/vu.json')).bytes; } catch (e) { V.bytes = 0; V.flux = 0; }
    live = { id: 's' + (++n), res, bytes: 0, seq: 0, lang: JSON.parse(raw.subarray(5)).languageCodes[0] }; V.flux++; V.lang = live.lang; save();
    const moi = live; res.on('close', () => { if (live === moi) live = null; }); return send(res, { ready: { sessionId: live.id } });
  }
  const b = JSON.parse(raw || '{}'); res.setHeader('Content-Type', 'application/json');
  if (!live || b.sessionId !== live.id) { res.writeHead(404); return res.end('{}'); }
  if (m === 'SendAudioChunk') { const k = Buffer.from(b.data, 'base64').length; if (b.sequenceNumber !== ++live.seq) V.seq = false; live.bytes += k; V.bytes += k; save();
    if (mode() === 'pauses') { const p = ['Une phrase', 'Une phrase finie.', 'Puis la', 'Puis la deuxieme.', 'Enfin'][live.seq - 1] || 'Enfin'; send(live.res, { transcription: live.seq === 2 || live.seq === 4 ? { text: p, isFinal: true } : { text: p } }); return res.end('{}'); }
    send(live.res, { transcription: { text: 'flux' + n + ' haiku' } }); if (mode() === 'court' && live.bytes >= 32000 && !live.bye) { live.bye = true; send(live.res, { goAway: { timeLeftMs: '5000' } }); }
    if (mode() === 'casse' && live.bytes >= 32000) { fs.writeFileSync(D + '/mode', 'ok'); send(live.res, { error: { code: 'unavailable', message: 'The service is currently unavailable.' } }); live.res.end(); live = null; } }
  if (m === 'EndAudioSession' && mode() === 'pauses') { const l = live; send(l.res, { transcription: { text: 'Enfin sur Clônidèsque.', isFinal: true } }); send(l.res, { complete: {} }); l.res.end(); live = null; return res.end('{}'); }
  if (m === 'EndAudioSession' && mode() === 'sansfin') return res.end('{}');
  if (m === 'EndAudioSession' && mode() === 'lent') { const l = live; setTimeout(() => { send(l.res, { transcription: { text: 'flux' + n + ' haiku fini?Oui', isFinal: true } }); send(l.res, { complete: {} }); l.res.end(); live = null; }, 1500); return res.end('{}'); }
  if (m === 'EndAudioSession') { const l = live, long = 'un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept dix-huit';
    if (mode() === 'rogne') { send(l.res, { transcription: { text: long } }); send(l.res, { transcription: { text: 'dix-sept dix-huit et la fin.', isFinal: true } }); } else send(l.res, { transcription: { text: 'flux' + n + ' haiku fini?Oui', isFinal: true } }); send(l.res, { complete: {} }); l.res.end(); live = null; }
  res.end('{}');
}); });
fs.writeFileSync(D + '/pid', String(process.pid)); srv.listen(0, '127.0.0.1', () => fs.writeFileSync(lf, 'Language server listening on random port at ' + srv.address().port + ' for HTTP'));
process.stdin.on('data', () => {}); process.stdin.on('end', () => process.exit(0));
`, { mode: 0o755 });

// faux voice_stream de Claude
const stt = http.createServer();
stt.on('upgrade', (req, sock) => {
  sock.on('error', () => {}); claudeN++;
  if (claude === 'refus') { sock.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
  const send = o => { const p = Buffer.from(JSON.stringify(o)); sock.write(Buffer.concat([Buffer.from([0x81, p.length]), p])); };
  let buf = Buffer.alloc(0);
  sock.on('data', d => { buf = Buffer.concat([buf, d]);
    for (;;) { if (buf.length < 6) return; let n = buf[1] & 127, o = 2; if (n === 126) { n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { n = Number(buf.readBigUInt64BE(2)); o = 10; } if (buf.length < o + 4 + n) return;
      const op = buf[0] & 15, mask = buf.subarray(o, o + 4), pl = Buffer.from(buf.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) pl[i] ^= mask[i & 3]; buf = buf.subarray(o + 4 + n);
      if (op === 8) { sock.end(Buffer.from([0x88, 0])); return; }
      if (op === 2) claudeBytes += n; else if (op === 1 && pl.includes('CloseStream')) { if (claude === 'vide') { send({ type: 'TranscriptEndpoint' }); send({ type: 'TranscriptStreamEnd' }); continue; } send({ type: 'TranscriptText', data: 'texte direct haiku' }); send({ type: 'TranscriptEndpoint' }); send({ type: 'TranscriptStreamEnd' }); } } });
});

const PORT = 46900 + Math.floor(Math.random() * 90);
const post = async (p, b) => { const r = await fetch('http://127.0.0.1:' + PORT + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const events = vid => { const E = { list: [], end: null }; E.end = new Promise(done => http.get({ port: PORT, path: '/api/voice/events?vid=' + vid, headers: { 'X-Kloni-Token': TOKEN } }, res => { let t = ''; res.on('data', d => { t += d; let i; while ((i = t.indexOf('\n\n')) >= 0) { const l = t.slice(0, i); t = t.slice(i + 2); if (l.startsWith('data: ')) { const o = JSON.parse(l.slice(6)); E.list.push(o); if (o.type === 'end') { res.destroy(); done(o.text); } } } }); res.on('close', () => done(null)); })); return E; };
// parle `n` morceaux de 0,2 s puis coupe le micro ; rend tout ce que la page aurait recu
const parle = async (n, lang, fort) => {
  const st = await post('/api/voice/start', { lang }); if (!st.j.vid) return { start: st, list: [], text: null };
  const E = events(st.j.vid);
  for (let i = 0; i < n; i++) { await post('/api/voice/chunk', { vid: st.j.vid, data: Buffer.alloc(6400, fort ? 32 : 1).toString('base64') }); await sleep(20); }
  await post('/api/voice/stop', { vid: st.j.vid }); const t0 = Date.now(), text = await Promise.race([E.end, sleep(16000)]);
  return { list: E.list, text, ms: Date.now() - t0, eng: E.list.filter(x => x.type === 'engine').map(x => x.engine).join('>'), err: E.list.filter(x => x.type === 'error').map(x => x.text) };
};
const pidAgy = () => { try { return Number(fs.readFileSync(F('pid'), 'utf8')); } catch (e) { return 0; } };
const vivant = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };

(async () => {
  let srv;
  try {
    await new Promise(r => stt.listen(0, '127.0.0.1', r));
    fs.mkdirSync(F('google-homes/abc/.gemini/antigravity-cli'), { recursive: true }); fs.writeFileSync(F('google-homes/abc/.gemini/antigravity-cli/antigravity-oauth-token'), JSON.stringify({ token: 'x'.repeat(40) }));
    fs.writeFileSync(F('google-accounts.json'), JSON.stringify({ active: 'essai', list: [{ alias: 'essai', id: 'abc' }] }));
    fs.writeFileSync(F('config.json'), JSON.stringify({ relay: false, claude: process.execPath, claudeToken: true, agy: F('agy') }));
    srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, HOME: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_ALERTS: '1', CLAUDE_CODE_OAUTH_TOKEN: 'essai', KLONIDESK_STT_URL: 'ws://127.0.0.1:' + stt.address().port + '/' }), stdio: 'ignore' });
    for (let i = 0; i < 80 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(F('server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* demarre */ } }

    const s0 = (await (await fetch('http://127.0.0.1:' + PORT + '/api/settings', { headers: { 'X-Kloni-Token': TOKEN } })).json());
    check(s0.dictEngine === 'claude' && s0.dict.claude === true && s0.dict.google === 'essai', 'reglage par defaut : Claude, les deux disponibles', s0.dict);
    let r = await parle(5, 'fr');
    check(r.ms < 1500 && r.text === 'texte direct ICALL' && r.eng === 'claude' && claudeBytes === 32000 && gg().flux === 0, 'Claude marche : lui seul ecrit, comme avant', r);

    raz(); claude = 'vide'; r = await parle(10, 'fr', true);
    check(r.eng === 'claude>google' && /fini\? Oui$/.test(r.text) && gg().bytes === 64000 && !r.err.length, 'Claude se tait alors qu’on a parle : Google reprend le son', r);
    raz(); r = await parle(10, 'fr'); check(r.eng === 'claude' && r.text === '' && gg().flux === 0, 'temoin : un vrai silence ne reveille pas l’autre moteur', r);

    raz(); claude = 'refus'; r = await parle(10, 'he');
    check(r.eng === 'claude>google' && /^flux\d+ ICALL fini\? Oui$/.test(r.text) && !r.err.length, 'Claude refuse : Google ecrit, sans message d’erreur', r);
    check(gg().bytes === 64000 && gg().seq && gg().lang === 'he', 'reprise : tout le son depuis le debut, dans l’ordre, meme langue', gg());
    raz(); r = await parle(3, 'fr');
    check(r.eng === 'google' && claudeN === 0 && r.ms < 2500, 'dictee suivante : droit sur Google, sans repasser par la panne', r);

    claude = 'ok'; check((await post('/api/settings', { dictEngine: 'autre' })).s === 400, 'moteur inconnu refuse');
    const st = await post('/api/settings', { dictEngine: 'google' }); check(st.j.dictEngine === 'google', 'reglage Google enregistre');
    raz(); mode('court'); r = await parle(18, 'fr');
    check(gg().flux >= 2 && gg().bytes === 18 * 6400 && gg().seq, 'longue dictee : Google ferme, un autre flux s’ouvre, aucun son perdu', gg());
    check(r.eng === 'google' && !r.err.length && (r.text.match(/fini\? Oui/g) || []).length === gg().flux && claudeN === 0, 'longue dictee : textes mis bout a bout', r.text);

    raz(); mode('casse'); r = await parle(12, 'fr');
    check(gg().flux === 2 && !r.err.length && /^flux\d+ ICALL flux\d+ ICALL fini\? Oui$/.test(r.text), 'Google coupe net : le texte deja ecrit reste, un autre flux continue', [gg(), r.text, r.err]);

    raz(); mode('rogne'); r = await parle(3, 'fr');
    check(/^un deux trois .* dix-sept dix-huit et la fin\.$/.test(r.text), 'texte final ampute par Google : rien de ce qui etait ecrit ne disparait', r.text);

    raz(); mode('pauses'); r = await parle(6, 'fr'); const vus = r.list.filter(x => typeof x.text === 'string').map(x => x.text);
    check(r.text === 'Une phrase finie. Puis la deuxieme. Enfin sur KloniDesk.', 'pauses : Google repart de zero a chaque phrase, les phrases deja dites restent', r.text);
    check(vus.length > 4 && vus.every((x, i) => !i || x.length >= vus[i - 1].length), 'pauses : le texte a l’ecran ne recule jamais', vus);

    mode('ok'); raz(); const a = await post('/api/voice/start', { lang: 'fr' }), Ea = events(a.j.vid); let on = true;
    const souffle = (async () => { while (on) { await post('/api/voice/chunk', { vid: a.j.vid, data: Buffer.alloc(3200, 1).toString('base64') }); await sleep(100); } })();
    await sleep(600); r = await parle(4, 'fr'); on = false; await souffle; await post('/api/voice/stop', { vid: a.j.vid }); const ta = await Ea.end;
    check(r.eng === 'google>claude' && r.text === 'texte direct ICALL' && /fini\? Oui$/.test(ta), 'deux dictees a la fois : la 2e passe par Claude, la 1re continue', [r.eng, r.text, ta]);

    r = await parle(3, 'fr'); check(r.eng === 'google', 'Google occupe n’est pas Google en panne : la dictee d’apres y retourne', r);

    raz(); const z = await post('/api/voice/start', { lang: 'fr' });
    await post('/api/voice/chunk', { vid: z.j.vid, data: Buffer.alloc(6400, 1).toString('base64') }); await sleep(4600); r = await parle(4, 'fr');
    check(r.eng === 'google' && /fini\? Oui$/.test(r.text) && !r.err.length, 'onglet ferme en pleine dictee : la suivante prend la place chez Google', r);

    raz(); mode('lent'); const c1 = await post('/api/voice/start', { lang: 'fr' }), Ec = events(c1.j.vid);
    for (let i = 0; i < 4; i++) await post('/api/voice/chunk', { vid: c1.j.vid, data: Buffer.alloc(6400, 1).toString('base64') });
    await sleep(300); await post('/api/voice/stop', { vid: c1.j.vid }); r = await parle(4, 'fr'); const tc = await Ec.end; mode('ok');
    check(r.eng === 'google' && claudeN === 0 && !r.err.length && /fini\? Oui$/.test(r.text) && /fini\? Oui$/.test(tc) && gg().bytes === 51200, 'arret puis nouvelle dictee aussitot : Google ecrit les deux, rien n’est perdu', [r, tc, gg()]);

    await post('/api/settings', { dictEngine: 'google' }); mode('refus'); raz(); r = await parle(5, 'fr');
    check(r.eng === 'google>claude' && r.text === 'texte direct ICALL' && claudeBytes === 32000 && !r.err.length, 'Google refuse : Claude ecrit tout le son', r);
    const p1 = pidAgy(); claude = 'refus'; await post('/api/settings', { dictEngine: 'google' }); r = await parle(3, 'fr');
    check(r.text === '' && r.err.length === 1, 'les deux en panne : un seul message, et la dictee se termine', r);

    const up = async name => (await post('/api/upload-chunk', { up: 'a' + crypto.randomBytes(8).toString('hex'), off: 0, total: 64000, name, data: Buffer.alloc(64000, 1).toString('base64'), last: true })).j.path;
    const f = await up('dictee-un.pcm'); let v = await post('/api/voice/file', { path: f });
    check(v.s === 503 && fs.existsSync(f), 'enregistrement, les deux en panne : erreur, audio garde', v);
    mode('ok'); await post('/api/settings', { dictEngine: 'google' }); v = await post('/api/voice/file', { path: f });
    check(p1 && pidAgy() !== p1 && !vivant(p1), 'agy qui n’ouvre pas : remplace par un neuf, l’ancien est arrete', [p1, pidAgy()]);
    check(v.j.text === 'flux' + (v.j.text.match(/\d+/) || [])[0] + ' ICALL fini? Oui' && !fs.existsSync(f), 'enregistrement transcrit par Google, puis efface', v);
    claude = 'ok'; mode('refus'); v = await post('/api/voice/file', { path: await up('dictee-deux.pcm') });
    check(v.j.text === 'texte direct ICALL', 'enregistrement : Google refuse, Claude transcrit', v);
    mode('sansfin'); await post('/api/settings', { dictEngine: 'google' }); v = await post('/api/voice/file', { path: await up('dictee-trois.pcm') });
    check(v.j.text === 'texte direct ICALL', 'enregistrement : fin non confirmee par Google = panne, Claude refait tout', v);
    mode('ok'); await parle(3, 'fr'); await post('/api/settings', { dictEngine: 'google' }); await parle(3, 'fr'); const pid = pidAgy(); check(vivant(pid), 'temoin : agy reste pret entre deux dictees');
    await new Promise(x => { srv.on('exit', x); srv.kill('SIGKILL'); }); srv = null; await sleep(1200); check(!vivant(pid), 'serveur coupe net : agy s’arrete aussi');
  } catch (e) { ko++; console.error('ERREUR', e); }
  if (srv) srv.kill(); stt.close();
  setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tant pis */ } console.log(ok + ' OK, ' + ko + ' echec(s)'); process.exit(ko ? 1 : 0); }, 400);
})();
