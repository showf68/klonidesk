// Test du relais ADB (20/11) : un FAUX telephone (client WebSocket ecrit a la main, comme AdbBridge.kt) se branche sur
// /api/adb-tunnel ; un client TCP joue le role d'adb sur 127.0.0.1:<port relais>. Verifie : refus sans jeton d'appareil,
// OPEN/DATA/CLOSE dans les deux sens, hello dans /api/adb, refus TCP sans telephone, remplacement du tunnel, ecoute 127.0.0.1 seulement.
// Usage : node test/adb-relais.js  -- aucun cout, aucun telephone. ADB_RELAIS_OFF=1 (temoin) : le faux telephone ne repond pas -> doit ECHOUER.
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-adb-'));
const PORT = 46000 + Math.floor(Math.random() * 900), RELAY = 47000 + Math.floor(Math.random() * 900);
const DEVTOK = crypto.randomBytes(32).toString('base64url'), TOK_M5 = crypto.randomBytes(32).toString('base64url'), TOK_F21 = crypto.randomBytes(32).toString('base64url');
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ devRoot: path.resolve(ROOT, '..', '..'), adbRelayPort: RELAY }));
fs.writeFileSync(path.join(DATA, 'app-devices.json'), JSON.stringify([{ id: 'test01', hash: crypto.createHash('sha256').update(DEVTOK).digest('hex'), email: 'test@example.com', name: 'Faux telephone', at: Date.now(), seen: Date.now() }, { id: 'm5', hash: crypto.createHash('sha256').update(TOK_M5).digest('hex'), email: 'test@example.com', name: 'M5S M5S', at: Date.now(), seen: Date.now() }, { id: 'tel1', hash: crypto.createHash('sha256').update(TOK_F21).digest('hex'), email: 'test@example.com', name: 'telephone', at: Date.now(), seen: Date.now() }]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
const get = (p, hdr) => new Promise((ok, ko) => { http.get({ host: '127.0.0.1', port: PORT, path: p, headers: hdr || {} }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => ok({ code: res.statusCode, body: d })); }).on('error', ko); });

// ---- faux telephone : WebSocket client minimal (trames masquees) ----
function fakePhone(token, hello) {
  return new Promise((ok, ko) => {
    const key = crypto.randomBytes(16).toString('base64');
    const s = net.connect(PORT, '127.0.0.1');
    let buf = Buffer.alloc(0), up = false; const chans = new Map(); const ph = { s, closed: false, events: [], texts: [], sock: s };
    const frame = (op, p) => { const m = crypto.randomBytes(4); const h = p.length < 126 ? Buffer.from([0x80 | op, 0x80 | p.length]) : Buffer.from([0x80 | op, 0x80 | 126, p.length >> 8, p.length & 255]); const q = Buffer.from(p); for (let i = 0; i < q.length; i++) q[i] ^= m[i & 3]; return Buffer.concat([h, m, q]); };
    const bin = (t, ch, d) => { const h = Buffer.alloc(3); h[0] = t; h.writeUInt16BE(ch, 1); return frame(2, d ? Buffer.concat([h, d]) : h); };
    ph.hello = () => s.write(frame(1, Buffer.from(JSON.stringify({ hello }))));
    s.write('GET /api/adb-tunnel HTTP/1.1\r\nHost: 127.0.0.1:' + PORT + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n' + (token ? 'X-Kloni-App: ' + token + '\r\n' : '') + '\r\n');
    s.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!up) {
        const i = buf.indexOf('\r\n\r\n'); if (i < 0) return;
        const head = buf.slice(0, i).toString(); buf = buf.slice(i + 4);
        if (!/^HTTP\/1.1 101/.test(head)) { ph.closed = true; return ok({ refused: head.split('\r\n')[0] }); }
        up = true; ph.hello(); ok(ph);
      }
      for (;;) {
        if (buf.length < 2) return;
        const op = buf[0] & 15; let len = buf[1] & 127, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        if (buf.length < off + len) return;
        const pl = buf.slice(off, off + len); buf = buf.slice(off + len);
        if (op === 9) { s.write(frame(10, pl)); continue; }
        if (op === 1) { try { ph.texts.push(JSON.parse(pl.toString('utf8'))); } catch (e) { /* illisible */ } continue; }
        if (op !== 2) continue;
        const t = pl[0], ch = pl.readUInt16BE(1), data = pl.slice(3); ph.events.push({ t, ch, n: data.length });
        if (process.env.ADB_RELAIS_OFF) continue; // temoin : le telephone ne repond jamais
        if (t === 1) chans.set(ch, true);
        else if (t === 2) s.write(bin(2, ch, Buffer.concat([Buffer.from('ECHO:'), data])));       // « adbd » repond ECHO:<octets>
        else if (t === 3) chans.delete(ch);
      }
    });
    s.on('close', () => { ph.closed = true; }); s.on('error', ko);
    ph.closeChan = ch => s.write(bin(3, ch));
  });
}
const post = (p, body) => new Promise((ok, ko) => { const d = JSON.stringify(body || {}); const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => ok({ status: res.statusCode, body: t })); }); r.on('error', ko); r.end(d); });
const tcp = (port) => new Promise((ok, ko) => { const c = net.connect(port || RELAY, '127.0.0.1', () => ok(c)); c.on('error', ko); });
const readFor = (c, ms) => new Promise(ok => { let d = Buffer.alloc(0); const f = x => { d = Buffer.concat([d, x]); }; c.on('data', f); setTimeout(() => { c.off('data', f); ok(d); }, ms); });

(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1' }), stdio: 'ignore' });
  let phone = null, phone2 = null;
  const ok = [];
  const step = (n, v) => { ok.push(n); console.log('OK  ' + n + (v ? ' : ' + v : '')); };
  try {
    for (let i = 0; i < 60; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { global.TOKEN = st.token; break; } } catch (e) { /* pas encore */ } }
    assert(global.TOKEN, 'serveur non demarre');
    // 0) pas de telephone : l'ecoute TCP existe mais refuse net
    const c0 = await tcp(); const closed0 = await new Promise(r => { c0.on('close', () => r(true)); setTimeout(() => r(false), 1500); });
    assert(closed0, 'connexion TCP sans telephone non refusee'); step('sans telephone : TCP refuse');
    // 1) jeton d'appareil absent ou faux = refus
    const bad = await fakePhone(null, {}); assert(bad.refused && /401/.test(bad.refused), 'tunnel sans jeton non refuse : ' + JSON.stringify(bad.refused)); step('sans jeton d appareil : ' + bad.refused);
    const bad2 = await fakePhone('x'.repeat(43), {}); assert(bad2.refused && /401/.test(bad2.refused), 'faux jeton non refuse'); step('faux jeton : ' + bad2.refused);
    // 1bis) 29/11 : ETEINT par defaut -> meme le bon jeton est refuse (403) tant que l’auteur n'a pas choisi le telephone
    const off = await fakePhone(DEVTOK, { app: '1.7.0', model: 'telephone test', port: 5555, adb: true }); assert(off.refused && /403/.test(off.refused), 'tunnel accepte alors que le depannage est eteint : ' + (off.refused || 'accepte'));
    let rs = await post('/api/settings?t=' + global.TOKEN, { adbPhone: 'test01' }); assert(rs.status === 200, 'reglage adbPhone : ' + rs.status + ' ' + rs.body);
    rs = await post('/api/settings?t=' + global.TOKEN, { adbPhone: 'inconnu' }); assert(rs.status === 400, 'telephone inconnu accepte');
    step('eteint par defaut (403), puis allume pour le telephone choisi');
    // 2) bon jeton : tunnel + hello visible dans /api/adb
    phone = await fakePhone(DEVTOK, { app: '1.7.0', model: 'telephone test', port: 5555, adb: true, detail: 'test' });
    assert(!phone.refused, 'tunnel refuse avec le bon jeton : ' + phone.refused);
    await sleep(300);
    let st = JSON.parse((await get('/api/adb?t=' + global.TOKEN)).body);
    assert(st.connected && st.device === 'Faux telephone' && st.hello && st.hello.port === 5555, 'etat /api/adb faux : ' + JSON.stringify(st)); step('etat /api/adb', JSON.stringify({ connected: st.connected, device: st.device, listen: st.listen }));
    // 3) OPEN + DATA aller-retour + CLOSE
    const c1 = await tcp(); c1.write(Buffer.from('CNXN-test'));
    const echo = await readFor(c1, 800);
    if (process.env.ADB_RELAIS_OFF) assert(echo.length > 0, 'TEMOIN : aucune reponse du telephone (echec attendu)');
    assert(echo.toString() === 'ECHO:CNXN-test', 'echo faux : ' + echo.toString()); step('OPEN + DATA aller-retour', echo.toString());
    assert(phone.events[0].t === 1 && phone.events.some(e => e.t === 2 && e.n === 9), 'trames recues par le telephone fausses : ' + JSON.stringify(phone.events)); step('trames du telephone', JSON.stringify(phone.events));
    // gros transfert : 300 Ko decoupes en trames <= 16 Ko
    const big = crypto.randomBytes(300000); let got = 0; phone.events.length = 0; c1.write(big); await sleep(1200);
    got = phone.events.filter(e => e.t === 2).reduce((a, e) => a + e.n, 0); assert(got === 300000, 'gros transfert : ' + got + ' octets recus au lieu de 300000'); step('300 Ko relayes en ' + phone.events.length + ' trames');
    // fermeture cote serveur -> CLOSE vers le telephone
    phone.events.length = 0; c1.destroy(); await sleep(400); assert(phone.events.some(e => e.t === 3), 'CLOSE non transmis au telephone'); step('fermeture cote serveur -> CLOSE');
    // fermeture cote telephone -> la connexion TCP se ferme
    const c2 = await tcp(); await sleep(300); const ch2 = phone.events.filter(e => e.t === 1).pop().ch; const cl2 = new Promise(r => c2.on('close', () => r(true))); phone.closeChan(ch2);
    assert(await Promise.race([cl2, sleep(1500).then(() => false)]), 'CLOSE du telephone sans effet'); step('fermeture cote telephone -> TCP ferme');
    // 4) un nouveau tunnel remplace l'ancien
    phone2 = await fakePhone(DEVTOK, { app: '1.7.0', model: 'telephone bis', port: 5555, adb: true }); await sleep(400);
    assert(phone.closed && !phone2.refused, 'ancien tunnel non remplace'); step('un seul tunnel : le nouveau remplace l ancien');
    // 4bis) 29/11 : un telephone NON choisi est refuse (403) sans chasser le tunnel ; changer le reglage coupe l'ancien et laisse entrer le nouveau
    const m5 = await fakePhone(TOK_M5, { app: '1.7.0', model: 'M5S', port: 5555, adb: true }); await sleep(300);
    assert(m5.refused && /403/.test(m5.refused) && !phone2.closed, 'un telephone non choisi a pris/chasse le tunnel : ' + (m5.refused || 'accepte'));
    rs = await post('/api/settings?t=' + global.TOKEN, { adbPhone: 'tel1' }); await sleep(300);
    assert(rs.status === 200 && phone2.closed, 'changer de telephone n a pas coupe l ancien tunnel');
    const tel1 = await fakePhone(TOK_F21, { app: '1.7.0', model: 'telephone', port: 5555, adb: true }); await sleep(300);
    assert(!tel1.refused, 'le telephone choisi est refuse : ' + tel1.refused);
    const m5b = await fakePhone(TOK_M5, { app: '1.7.0', model: 'M5S', port: 5555, adb: true }); await sleep(300);
    assert(m5b.refused && !tel1.closed, 'M5S a chasse le telephone');
    phone2 = tel1; step('seul le telephone choisi passe ; changer de choix coupe l ancien');
    // 5) ecoute sur 127.0.0.1 seulement
    const lsn = require('child_process').execSync('ss -ltnH 2>/dev/null || netstat -ltn 2>/dev/null', { encoding: 'utf8' }).split('\n').filter(l => l.includes(':' + RELAY + ' ') || l.endsWith(':' + RELAY));
    assert(lsn.length > 0 && lsn.every(l => /127\.0\.0\.1:/.test(l)), 'ecoute hors 127.0.0.1 : ' + lsn.join('|')); step('ecoute', lsn.map(l => l.trim().replace(/\s+/g, ' ')).join(' | '));
    // 6) telephone parti : /api/adb le voit
    // 22/11) debogage a la demande : POST /api/adb/debug envoie { debug: { on, minutes } } au telephone ; sans telephone = 409
    let r = await post('/api/adb/debug?t=' + global.TOKEN, { on: true, minutes: 45 }); assert(r.status === 200, 'POST debug on : ' + r.status + ' ' + r.body);
    await sleep(300); assert(phone2.texts.length === 1 && phone2.texts[0].debug && phone2.texts[0].debug.on === true && phone2.texts[0].debug.minutes === 45, 'commande debug on non recue : ' + JSON.stringify(phone2.texts)); step('debogage : commande on/45 min recue par le telephone');
    r = await post('/api/adb/debug?t=' + global.TOKEN, { on: false }); await sleep(300);
    assert(r.status === 200 && phone2.texts[1] && phone2.texts[1].debug.on === false, 'commande debug off non recue : ' + JSON.stringify(phone2.texts)); step('debogage : commande off recue');
    r = await post('/api/adb/debug?t=' + global.TOKEN, { on: true, minutes: 99999 }); await sleep(300); assert(phone2.texts[2].debug.minutes === 240, 'minutes non bornees : ' + JSON.stringify(phone2.texts[2])); step('debogage : duree bornee a 240 min');
    phone2.sock.destroy(); await sleep(500);
    r = await post('/api/adb/debug?t=' + global.TOKEN, { on: true }); assert(r.status === 409, 'POST debug sans telephone doit rendre 409 : ' + r.status); step('debogage sans telephone : 409');
    st = JSON.parse((await get('/api/adb?t=' + global.TOKEN)).body); assert(!st.connected, 'toujours connecte apres coupure'); step('coupure vue dans /api/adb');
    // 05/12) PLUSIEURS telephones a la fois (« meme si j'installe l'appli sur trois telephones ») : adbPhones = liste, un tunnel et un port par telephone
    rs = await post('/api/settings?t=' + global.TOKEN, { adbPhones: ['tel1', 'm5'] }); assert(rs.status === 200, 'reglage adbPhones : ' + rs.status + ' ' + rs.body);
    const pf = await fakePhone(TOK_F21, { app: '1.17.2', model: 'telephone', port: 5555, adb: true }); const pm = await fakePhone(TOK_M5, { app: '1.17.2', model: 'M5S', port: 5555, adb: true });
    assert(!pf.refused && !pm.refused, 'deux telephones autorises : refus ' + (pf.refused || pm.refused)); await sleep(400);
    st = JSON.parse((await get('/api/adb?t=' + global.TOKEN)).body);
    assert(st.phones.length === 2 && st.phones.every(x => x.connected) && new Set(st.phones.map(x => x.port)).size === 2 && st.phones.every(x => x.port !== RELAY), 'etat multi faux : ' + JSON.stringify(st.phones));
    const pr = st.phones.find(x => x.primary); assert(pr && pr.id === 'tel1', 'principal faux : ' + JSON.stringify(st.phones));
    for (const x of st.phones) { const c = await tcp(x.port); c.write(Buffer.from('A-' + x.id)); const e = await readFor(c, 600); assert(e.toString() === 'ECHO:A-' + x.id, 'echo sur le port de ' + x.id + ' : ' + e.toString()); c.destroy(); }
    await sleep(400); const cp = await tcp(); pf.events.length = 0; pm.events.length = 0; cp.write(Buffer.from('P')); await readFor(cp, 500); cp.destroy();
    assert(pf.events.some(e => e.t === 1) && !pm.events.some(e => e.t === 1), 'le port principal ne vise pas le principal : tel1=' + pf.events.length + ' m5=' + pm.events.length);
    step('deux telephones a la fois : un port chacun (' + st.phones.map(x => x.id + ':' + x.port).join(', ') + '), principal = tel1');
    rs = await post('/api/settings?t=' + global.TOKEN, { adbPhones: ['tel1'] }); await sleep(400);
    assert(pm.closed && !pf.closed, 'retirer m5 : m5 ' + pm.closed + ' tel1 ferme ' + pf.closed); step('retirer un telephone ne coupe que lui');
    try { pf.sock.destroy(); pm.sock.destroy(); } catch (e) { /* deja */ }
    console.log('\nTOUT OK (' + ok.length + ' etapes)');
  } catch (e) { console.log('ECHEC : ' + e.message + '\netapes passees : ' + ok.join(' | ')); process.exitCode = 1; }
  finally { try { phone && phone.sock.destroy(); } catch (e) { /* deja */ } srv.kill(); await sleep(200); fs.rmSync(DATA, { recursive: true, force: true }); process.exit(process.exitCode || 0); }
})();
