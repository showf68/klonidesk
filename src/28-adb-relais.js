'use strict';
// ---------- ADB a distance : relais d'octets entre serveur et le telephone (20/11/2026) ----------
// Le telephone (appli KloniDesk, AdbBridge.kt) ouvre un WebSocket SORTANT vers /api/adb-tunnel (memes verrous que les routes de
// l'appli : jeton de service Cloudflare + jeton d'appareil). serveur ecoute en TCP sur 127.0.0.1:15555 (JAMAIS une autre adresse) :
// `adb connect 127.0.0.1:15555` sur serveur = adb parle au debogage du telephone a travers le tunnel. Le serveur ne parle PAS ADB,
// il relaie des octets (l'authentification ADB, cle RSA de serveur « toujours autoriser », reste entre serveur et adbd).
// Trames BINAIRES : [type:1][canal:2 (grand-boutiste)][donnees]
//   1 OPEN  (serveur -> tel : ouvre 127.0.0.1:<port adbd>)   2 DATA (deux sens)   3 CLOSE (deux sens)
//   4 PAUSE (serveur -> tel : cesse de lire ce canal)         5 RESUME (serveur -> tel)
// Trame TEXTE JSON (tel -> serveur) : { hello: { app, model, port, adb, until, detail } } = etat du telephone (until = fin du debogage demande, ms).
// Trame TEXTE JSON (serveur -> tel) : { debug: { on, minutes } } = allumer/eteindre le debogage (POST /api/adb/debug).
// 05/12 (l’auteur : « meme si j'installe l'appli sur trois telephones ») : PLUSIEURS telephones peuvent avoir leur tunnel EN MEME TEMPS.
// Reglage adbPhones = liste des telephones autorises (adbPhone = le principal, port 15555) ; chacun a son propre port 15556+ (selon l'ordre
// d'enregistrement) : `PHONE=m5s phone shot`. Eteint par defaut (un telephone non autorise recoit 403), comme le 29/11.
const ADB_PORT = Number(CONFIG.adbRelayPort || 15555);
const ADB_CH = { OPEN: 1, DATA: 2, CLOSE: 3, PAUSE: 4, RESUME: 5 };
const adbTs = new Map(); // id d'appareil -> tunnel
function adbNewT(id) { return { id, dev: null, socket: null, since: 0, hello: null, chans: new Map(), next: 1, bytesIn: 0, bytesOut: 0, lastSeen: 0, ping: null, closedAt: 0, lastError: '', askAt: 0 }; }
function adbTun(id) { let t = adbTs.get(id); if (!t) { t = adbNewT(id); adbTs.set(id, t); } return t; }
function adbAllowedIds() { const a = Array.isArray(SETTINGS.adbPhones) ? SETTINGS.adbPhones.filter(Boolean) : []; if (SETTINGS.adbPhone && !a.includes(SETTINGS.adbPhone)) a.unshift(SETTINGS.adbPhone); return a; }
function adbAllowed(id) { return !!id && adbAllowedIds().includes(id); }
function adbPrimary() { return SETTINGS.adbPhone || adbAllowedIds()[0] || ''; }
function adbCur() { return adbTs.get(adbPrimary()) || adbNewT(''); } // tunnel du telephone principal (port 15555)
function adbUp(t) { return !!(t && t.socket && !t.socket.destroyed); }
function adbPortFor(id) { const i = appDevices.findIndex(d => d.id === id); return i < 0 ? 0 : ADB_PORT + 1 + Math.min(i, 30); }

function adbSend(t, op, payload) { const s = t.socket; if (!s || s.destroyed) return false; try { return s.write(wsFrame(op, payload)); } catch (e) { return false; } }
function adbFrame(type, ch, data) { const h = Buffer.alloc(3); h[0] = type; h.writeUInt16BE(ch, 1); return data && data.length ? Buffer.concat([h, data]) : h; }
function adbCloseChan(t, ch, tell) {
  const c = t.chans.get(ch); if (!c) return;
  t.chans.delete(ch);
  if (tell) adbSend(t, 2, adbFrame(ADB_CH.CLOSE, ch));
  try { c.destroy(); } catch (e) { /* deja ferme */ }
}
function adbTunnelDown(t, socket) {
  if (t.socket !== socket) return;
  t.socket = null; t.dev = null; t.hello = null; t.closedAt = Date.now();
  if (t.ping) { clearInterval(t.ping); t.ping = null; }
  for (const ch of [...t.chans.keys()]) adbCloseChan(t, ch, false);
  log('adb', 'tunnel ferme', t.id);
}
function adbOnFrame(t, bin) {
  if (bin.length < 3) return;
  const type = bin[0], ch = bin.readUInt16BE(1), c = t.chans.get(ch);
  if (!c) return; // canal deja ferme chez nous : on ignore
  if (type === ADB_CH.DATA) { t.bytesIn += bin.length - 3; if (!c.write(bin.subarray(3))) { /* contre-pression : le tel s'arrete sur PAUSE */ if (!c.kloniPaused) { c.kloniPaused = true; adbSend(t, 2, adbFrame(ADB_CH.PAUSE, ch)); c.once('drain', () => { c.kloniPaused = false; adbSend(t, 2, adbFrame(ADB_CH.RESUME, ch)); }); } } }
  else if (type === ADB_CH.CLOSE) adbCloseChan(t, ch, false);
}

server.on('upgrade', async (req, socket) => {
  let u; try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { return; }
  if (u.pathname !== '/api/adb-tunnel') return; // les autres chemins : 25-websocket.js
  try {
    const host = req.headers.host || '';
    const okHost = host === '127.0.0.1:' + PORT || host === 'localhost:' + PORT || (PUBLIC_HOST && host === PUBLIC_HOST);
    if (!okHost || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !req.headers['sec-websocket-key']) { socket.destroy(); return; }
    if (PUBLIC_HOST && host === PUBLIC_HOST) { const jwt = await accessJwt(req); if (!appServiceOk(jwt)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; } }
    const dev = appDevice(req); // verrou 2 : jeton d'appareil (comme /api/app/*)
    if (!dev) { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
    // 29/11 (l’auteur) : ETEINT par defaut. Seuls les telephones choisis dans le menu (reglages adbPhone / adbPhones) peuvent ouvrir un tunnel ;
    // les autres recoivent 403 (l'appli espace alors ses essais jusqu'a 30 s).
    if (!adbAllowed(dev.id)) { socket.end('HTTP/1.1 403 Depannage a distance eteint\r\nConnection: close\r\n\r\n'); return; }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + WS_GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    socket.setNoDelay(true); socket.setKeepAlive(true, 20000);
    // un seul tunnel PAR TELEPHONE : le nouveau remplace l'ancien du meme telephone (les autres telephones ne sont pas touches)
    const t = adbTun(dev.id);
    const old = t.socket; if (old) { adbTunnelDown(t, old); try { old.destroy(); } catch (e) { /* deja */ } }
    Object.assign(t, { socket, dev: { id: dev.id, name: dev.name }, since: Date.now(), hello: null, lastSeen: Date.now() });
    const port = adbPortFor(dev.id); if (port) adbEnsureListener(port, () => adbTs.get(dev.id));
    t.ping = setInterval(() => {
      if (Date.now() - t.lastSeen > 70000) { log('adb', 'tunnel muet 70 s', dev.name); try { socket.destroy(); } catch (e) { /* deja */ } return; }
      adbSend(t, 9, Buffer.alloc(0));
    }, 20000);
    log('adb', 'tunnel ouvert', dev.name, port ? '(port ' + port + ')' : ''); if (typeof healthAdbOpen === 'function') healthAdbOpen();
    let buf = Buffer.alloc(0), frag = [], fragOp = 0;
    socket.on('data', d => {
      t.lastSeen = Date.now();
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (!masked || len > 4 * 1024 * 1024) { socket.destroy(); return; }
        if (buf.length < off + 4 + len) return;
        const mask = buf.subarray(off, off + 4), pl = Buffer.from(buf.subarray(off + 4, off + 4 + len));
        for (let k = 0; k < pl.length; k++) pl[k] ^= mask[k & 3];
        buf = buf.subarray(off + 4 + len);
        if (op === 8) { try { socket.write(wsFrame(8, Buffer.alloc(0))); } catch (e) { /* parti */ } socket.destroy(); return; }
        if (op === 9) { try { socket.write(wsFrame(10, pl)); } catch (e) { /* parti */ } continue; }
        if (op === 10) continue;
        if (op === 1 || op === 2) { fragOp = op; frag = [pl]; } else if (op === 0) frag.push(pl); else continue;
        if (!fin) continue;
        const all = Buffer.concat(frag); frag = [];
        if (fragOp === 2) adbOnFrame(t, all);
        else { try { const m = JSON.parse(all.toString('utf8')); if (m && m.hello && typeof m.hello === 'object') t.hello = m.hello; } catch (e) { /* texte illisible */ } }
      }
    });
    const down = () => adbTunnelDown(t, socket);
    socket.on('close', down); socket.on('error', down); socket.on('end', down);
  } catch (e) { log('adb upgrade', e.message); try { socket.destroy(); } catch (e2) { /* deja */ } }
});

// Cote serveur : 127.0.0.1 UNIQUEMENT (jamais 0.0.0.0 : un tunnel ADB ouvert au reseau = telephone pilotable par n'importe qui)
// Port principal (15555) = telephone principal ; un port par telephone (15556+) pour piloter chacun a sa guise.
const adbListeners = new Map(); let adbLastError = '';
function adbEnsureListener(port, resolve) {
  if (adbListeners.has(port)) return;
  const srv = net.createServer(c => {
    const t = resolve();
    if (!adbUp(t)) { c.destroy(); return; } // pas de telephone : refus net (adb connect echoue clairement)
    let ch = 0;
    for (let i = 0; i < 65535; i++) { const n = t.next; t.next = t.next >= 65535 ? 1 : t.next + 1; if (!t.chans.has(n)) { ch = n; break; } }
    if (!ch) { c.destroy(); return; }
    t.chans.set(ch, c); c.setNoDelay(true);
    adbSend(t, 2, adbFrame(ADB_CH.OPEN, ch));
    c.on('data', d => {
      t.bytesOut += d.length;
      for (let o = 0; o < d.length; o += 16384) {
        if (!adbSend(t, 2, adbFrame(ADB_CH.DATA, ch, d.subarray(o, Math.min(d.length, o + 16384))))) { // ecriture saturee : on suspend ce canal jusqu'a vidange du tunnel
          c.pause(); const s = t.socket; if (s) s.once('drain', () => c.resume()); else c.destroy(); break;
        }
      }
    });
    c.on('close', () => { if (t.chans.get(ch) === c) { t.chans.delete(ch); adbSend(t, 2, adbFrame(ADB_CH.CLOSE, ch)); } });
    c.on('error', () => { try { c.destroy(); } catch (e) { /* deja */ } });
  });
  srv.on('error', e => { adbLastError = e.message; log('adb ecoute', port, e.message); adbListeners.delete(port); });
  adbListeners.set(port, srv);
  srv.listen(port, '127.0.0.1');
}
adbEnsureListener(ADB_PORT, adbCur);

// Debogage a la demande (22/11) : le debogage du telephone est ETEINT par defaut (plus de notification permanente). Cette
// commande demande a l'appli de l'allumer `minutes` minutes (puis elle l'eteint seule) ou de l'eteindre tout de suite.
// Appli >= 1.14.1 : ALLUMER le debogage demande l'autorisation de l'utilisateur sur le telephone (notification + fenetre « Autoriser ? ») ; eteindre = direct.
function adbAppAtLeast(t, v) { const a = String((t.hello && t.hello.app) || '').split('.').map(Number), b = v.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; } return true; }
function adbDebug(on, minutes, id) {
  const t = id ? adbTs.get(String(id)) : adbCur(); if (!t) return false;
  const m = Math.max(1, Math.min(240, Math.round(Number(minutes) || 60)));
  if (on && adbAppAtLeast(t, '1.14.1')) {
    // une seule demande a la fois PAR TELEPHONE : une autre session qui relance `phone on` en boucle ne doit pas refaire surgir la fenetre sans arret (03/12)
    if (Date.now() - t.askAt < 120000) { log('adb', 'demande de debogage deja posee il y a < 2 min : pas de nouvelle fenetre'); return true; }
    t.askAt = Date.now();
    return adbSend(t, 1, Buffer.from(JSON.stringify({ ask: { kind: 'debug', minutes: m } }), 'utf8'));
  }
  return adbSend(t, 1, Buffer.from(JSON.stringify({ debug: { on: !!on, minutes: m } }), 'utf8'));
}

// reglage change (Parametres / menu) : le tunnel d'un telephone qui n'est plus autorise est coupe tout de suite
function adbPhoneChanged() {
  for (const t of adbTs.values()) { const s = t.socket; if (s && !adbAllowed(t.id)) { log('adb', 'tunnel coupe : telephone plus choisi', t.id); adbTunnelDown(t, s); try { s.destroy(); } catch (e) { /* deja */ } } }
}
function adbView() {
  const t = adbCur(), up = adbUp(t);
  const phones = adbAllowedIds().map(id => { const x = adbTs.get(id); const d = appDevices.find(y => y.id === id); return { id, name: d ? d.name : id, primary: id === adbPrimary(), connected: adbUp(x), since: adbUp(x) ? x.since : 0, port: adbPortFor(id), hello: x ? x.hello : null }; });
  return { phone: adbPrimary(), phones, connected: up, since: up ? t.since : 0, closedAt: t.closedAt, device: t.dev ? t.dev.name : '', hello: t.hello, listen: '127.0.0.1:' + ADB_PORT, bytesIn: t.bytesIn, bytesOut: t.bytesOut, channels: t.chans.size, error: t.lastError || adbLastError };
}
