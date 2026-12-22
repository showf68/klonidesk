// Appli hors ligne (src/61-hors-ligne.js) : serveur isole + faux CLI + faux service de dictee.
//   1. meme `_idem` = une seule execution (message, session), y compris deux envois SIMULTANES et apres une RELANCE du serveur
//   2. un refus (4xx) n'est pas retenu ; un geste sans `_idem` garde son comportement d'avant
//   3. dictee enregistree : texte rendu, fichier efface apres succes, garde si le service refuse, chemin hors uploads refuse
//   4. flux de l'appli : gz decode = meme contenu que le flux clair ; peek se ferme tout seul et laisse la session « non lue »
// Usage : node test/hors-ligne.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), zlib = require('zlib');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-hl-'));
const FAKE = path.join(DATA, 'fake-claude.js'), SEEN = path.join(DATA, 'recus.txt');
fs.writeFileSync(FAKE, `#!/usr/bin/env node
'use strict';
const fs = require('fs'); let buf = '';
process.stdin.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let o; try { o = JSON.parse(l); } catch (e) { continue; }
  if (o.type === 'user') { const t = typeof o.message.content === 'string' ? o.message.content : JSON.stringify(o.message.content); fs.appendFileSync(${JSON.stringify(SEEN)}, t + '\\n');
    console.log(JSON.stringify({ type: 'assistant', message: { id: 'm' + Date.now(), role: 'assistant', content: [{ type: 'text', text: 'Bien recu' }] } })); console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Bien recu' })); } } });
process.stdin.on('end', () => process.exit(0));
`, { mode: 0o755 });
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ relay: false, claude: FAKE, claudeToken: true }));
const PORT = 46500 + Math.floor(Math.random() * 400), sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', ok = 0, ko = 0, sttMode = 'ok', sttBytes = 0;
const check = (c, m) => { if (c) { ok++; console.log('  OK   ', m); } else { ko++; console.error('  ECHEC', m); } };

// faux voice_stream : compte l'audio recu, rend un texte a la fermeture
const stt = http.createServer();
stt.on('upgrade', (req, sock) => {
  sock.on('error', () => {});
  if (sttMode === 'refus') { sock.end('HTTP/1.1 503 Service Unavailable\r\n\r\n'); return; }
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
  const send = o => { const p = Buffer.from(JSON.stringify(o)); sock.write(Buffer.concat([Buffer.from([0x81, p.length]), p])); };
  let buf = Buffer.alloc(0);
  sock.on('data', d => { buf = Buffer.concat([buf, d]);
    for (;;) { if (buf.length < 6) return; let n = buf[1] & 127, o = 2; if (n === 126) { n = buf.readUInt16BE(2); o = 4; } if (buf.length < o + 4 + n) return;
      const op = buf[0] & 15, mask = buf.subarray(o, o + 4), pl = Buffer.from(buf.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) pl[i] ^= mask[i & 3]; buf = buf.subarray(o + 4 + n);
      if (op === 2) sttBytes += n; else if (op === 1 && pl.includes('CloseStream')) { send({ type: 'TranscriptText', data: 'regarde haiku ce matin' }); send({ type: 'TranscriptEndpoint' }); send({ type: 'TranscriptStreamEnd' }); } } });
});

const post = async (p, b) => { const r = await fetch('http://127.0.0.1:' + PORT + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: JSON.stringify(b) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { console.log('non JSON', p, r.status, t.slice(0, 80)); } if (process.env.V) console.log(p, r.status, t.slice(0, 160)); return { s: r.status, j }; };
const start = async () => {
  try { fs.unlinkSync(path.join(DATA, 'server.json')); } catch (e) { /* premier */ }
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, HOME: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_ALERTS: '1', KLONIDESK_NO_HEALTH: '1', KLONIDESK_NO_CCU: '1', CLAUDE_CODE_OAUTH_TOKEN: 'essai', KLONIDESK_STT_URL: 'ws://127.0.0.1:' + stt.address().port + '/v' }), stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { TOKEN = st.token; return srv; } } catch (e) { /* demarre */ } }
  srv.kill(); throw new Error('serveur non demarre');
};
const stream = (q, ms) => new Promise((resolve, reject) => { const c = []; const r = http.get({ port: PORT, path: '/api/app/events?' + q, headers: { 'X-Kloni-Token': TOKEN } }, res => { let ended = false; res.on('data', d => c.push(d)); res.on('end', () => { ended = true; resolve({ b: Buffer.concat(c), h: res.headers, ended }); }); setTimeout(() => { if (!ended) { resolve({ b: Buffer.concat(c), h: res.headers, ended }); r.destroy(); } }, ms); }); r.on('error', reject); });
const recus = t => { try { return fs.readFileSync(SEEN, 'utf8').split('\n').filter(l => l === t).length; } catch (e) { return 0; } };
const upload = async name => (await post('/api/upload-chunk', { up: 'a' + crypto.randomBytes(8).toString('hex'), off: 0, total: 64000, name, data: Buffer.alloc(64000, 1).toString('base64'), last: true })).j.path;

(async () => {
  let srv;
  try {
    await new Promise(r => stt.listen(0, '127.0.0.1', r));
    srv = await start();
    const [n1, n2] = await Promise.all([post('/api/new', { cwd: ROOT, _idem: 'session-aaaa' }), post('/api/new', { cwd: ROOT, _idem: 'session-aaaa' })]);
    check(n1.s === 200 && n1.j.id && n1.j.id === n2.j.id, 'deux creations simultanees, meme numero : UNE session');
    const id = n1.j.id;
    await post('/api/send', { id, text: 'bonjour', _idem: 'message-0001' });
    const again = await post('/api/send', { id, text: 'bonjour', _idem: 'message-0001' });
    await sleep(900);
    check(again.s === 200 && again.j.dedup === true && recus('bonjour') === 1, 'message renvoye : recu une seule fois');
    await post('/api/send', { id, text: 'sans numero' }); await sleep(300); await post('/api/send', { id, text: 'sans numero' }); await sleep(900);
    check(recus('sans numero') === 2, 'temoin : sans numero, deux envois = deux messages');
    const bad = await post('/api/rename', { id, title: '', _idem: 'renomme-0001' }), good = await post('/api/rename', { id, title: 'Bon titre', _idem: 'renomme-0001' });
    check(bad.s === 400 && good.s === 200 && !good.j.dedup, 'un refus n’est pas retenu');
    await new Promise(r => { srv.on('exit', r); srv.kill(); }); srv = await start();
    const after = await post('/api/new', { cwd: ROOT, _idem: 'session-aaaa' });
    if (!after.j) console.log('reponse', after.s, TOKEN.length);
    check(after.j.id === id && after.j.dedup === true, 'apres relance du serveur : toujours la meme session');

    const f1 = await upload('dictee-un.pcm'); sttBytes = 0;
    const v1 = await post('/api/voice/file', { path: f1, lang: 'fr', _idem: 'dictee-0001' });
    check(v1.s === 200 && v1.j.text === 'regarde ICALL ce matin' && sttBytes === 64000, 'dictee transcrite, vocabulaire corrige, audio complet (' + sttBytes + ')');
    await sleep(200); check(!fs.existsSync(f1), 'audio efface du serveur apres succes');
    check((await post('/api/voice/file', { path: f1, _idem: 'dictee-0001' })).j.text === 'regarde ICALL ce matin', 'reponse perdue : le texte est rendu a nouveau');
    sttMode = 'refus'; const f2 = await upload('dictee-deux.pcm'), v2 = await post('/api/voice/file', { path: f2, _idem: 'dictee-0002' });
    check(v2.s === 503 && fs.existsSync(f2), 'service indisponible : erreur, audio garde');
    sttMode = 'ok'; check((await post('/api/voice/file', { path: f2, _idem: 'dictee-0002' })).j.text === 'regarde ICALL ce matin', 'nouvel essai : transcrit');
    check((await post('/api/voice/file', { path: f2, _idem: 'dictee-0003' })).s === 410, 'audio absent : 410 (l’appli le renvoie)');
    check((await post('/api/voice/file', { path: '/etc/passwd' })).s === 400 && (await post('/api/voice/file', { path: path.join(DATA, 'uploads', '..', 'config.json') })).s === 400, 'chemin etranger refuse');

    const clair = await stream('id=' + id, 900), gz = await stream('id=' + id + '&gz=2', 900), vieux = await stream('id=' + id + '&gz=1', 900), peek = await stream('id=' + id + '&gz=1&peek=1', 4000);
    const txt = zlib.unzipSync(gz.b, { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString();
    check(gz.h['x-kloni-gz'] === '1' && !gz.ended && txt.includes('replay_end') && txt.replace(/"uptime":\d+/g, '').length === clair.b.toString().length, 'flux compresse = meme contenu, reste ouvert (' + clair.b.length + ' -> ' + gz.b.length + ' octets)');
    check(!vieux.h['x-kloni-gz'] && vieux.b.toString().includes('replay_end'), 'applis 1.57.0 / 1.57.1 (gz=1) : direct jamais compresse');
    check(peek.ended && zlib.gunzipSync(peek.b).toString().includes('replay_end'), 'peek : complet puis ferme');
    // journal d'erreurs (src/62-journal-erreurs.js)
    const inc = await post('/api/errlog', { ver: '1.57.0', dev: 'essai', items: [{ at: Date.now(), where: 'Mails', msg: 'label refuse pour jean@exemple.fr token=abc123secret', n: 2 }] });
    await sleep(400); const J = fs.readFileSync(path.join(DATA, 'erreurs.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    check(J.some(x => x.src === 'serveur' && x.where === 'POST /api/rename' && x.code === 400) && J.some(x => x.where === 'POST /api/voice/file' && x.code === 503), 'reponses d’erreur du serveur au journal');
    const a = J.find(x => x.src === 'appli'); check(inc.j.n === 1 && a && a.where === 'Mails' && a.n === 2 && a.ver === '1.57.0' && !/jean@|abc123/.test(JSON.stringify(a)), 'erreur de l’appli au journal, sans adresse ni jeton');
  } catch (e) { ko++; console.error('ERREUR', e); }
  if (srv) srv.kill(); stt.close();
  setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tant pis */ } console.log(ok + ' OK, ' + ko + ' echec(s)'); process.exit(ko ? 1 : 0); }, 500);
})();
