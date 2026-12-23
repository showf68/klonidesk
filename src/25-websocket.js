'use strict';
// ---------- Un seul WebSocket par page pour tous les flux en direct (19/11, « go WebSocket ») ----------
// Pourquoi : le Chrome de l’auteur passe par UN FILTRE HTTPS (filtre casher, inspection HTTPS) qui ne parle que HTTP/1.1 au
// navigateur => 6 connexions par site pour TOUS les onglets, et chaque page en gardait 2 (liste + session) en SSE.
// Les WebSockets passent a travers un filtre HTTPS (mesure : 133 ms) et ont leur propre limite dans Chrome.
// Principe : /api/ws transporte des ABONNEMENTS ; chaque abonnement rejoue la VRAIE route SSE (/api/list, /api/events,
// /api/livefeed) avec une fausse reponse qui traduit « data: ... » en messages WebSocket. Memes controles (hote, origine,
// jeton Cloudflare Access, jeton KloniDesk), aucune logique de flux en double. Les routes SSE restent (appli Android, repli).
// Protocole (texte JSON) : page -> { op: 'sub', n, path } | { op: 'unsub', n } ; serveur -> { n, ev: 'msg'|'ping'|'end', data, code }.
const WS_PATHS = new Set(['/api/list', '/api/events', '/api/livefeed', '/api/pend', '/api/clok/feed']);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const { PassThrough } = require('stream');
// 29/11 : version de page de chaque onglet connecte (battement de coeur) -> /api/sante dit combien d'onglets tournent sur un ancien code
const wsPages = new Map();
function wsPagesView() { const now = Date.now(), cur = typeof pageVer === 'function' ? pageVer() : ''; const out = []; for (const [sk, p] of wsPages) { if (sk.destroyed || now - p.at > 60000) { wsPages.delete(sk); continue; } out.push({ ver: p.ver, current: p.ver === cur, ua: p.ua }); } return out; }
let wsCount = 0;

function wsFrame(op, payload) {
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | op, len]) : len < 65536 ? Buffer.from([0x80 | op, 126, len >> 8, len & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(len), 2); return h; })();
  return Buffer.concat([head, payload]);
}

async function wsAuth(req) {
  const host = req.headers.host || '';
  const okHost = hostAllowed(host);
  const origin = req.headers.origin;
  const okOrigin = origin === 'http://127.0.0.1:' + PORT || origin === 'http://localhost:' + PORT || (PUBLIC_HOST && origin === 'https://' + PUBLIC_HOST) || (CONFIG.lanBind && lanHostOk(String(origin || '').replace(/^https?:\/\//, '')));
  if (!okHost || !okOrigin) return { ok: false, exp: 0 }; // un navigateur envoie TOUJOURS Origin sur un WebSocket : absent = refuse
  let exp = 0;
  if (PUBLIC_HOST && host === PUBLIC_HOST && CF_ENABLED) {
    const jwt = await accessJwt(req);
    if (!accessEmailOf(jwt) && !appServiceOk(jwt)) return { ok: false, exp: 0 };
    if (jwt && jwt.exp) exp = Number(jwt.exp) * 1000;
  }
  const tok = new URL(req.url, 'http://127.0.0.1').searchParams.get('t') || '';
  return { ok: tokEq(tok, TOKEN), exp };
}

server.on('upgrade', async (req, socket) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/api/adb-tunnel' || u.pathname === '/api/bridge/ws') return; // 28-adb-relais.js / 49-pont-machines.js
  if (u.pathname !== '/api/ws' || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !req.headers['sec-websocket-key']) { socket.destroy(); return; }
  let auth = { ok: false, exp: 0 }; try { auth = await wsAuth(req); } catch (e) { auth = { ok: false, exp: 0 }; }
  if (!auth.ok) { try { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); } catch (e) { /* parti */ } return; }
  const wsExp = auth.exp || 0;
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + WS_GUID).digest('base64');
  // 29/11 : compression (permessage-deflate, sans contexte garde) : l'historique d'une longue session (~500 Ko de JSON) passait
  // en clair par un filtre HTTPS ; le JSON se compresse 4 a 8 fois. Negociee seulement si le navigateur la propose.
  const zOn = /permessage-deflate/i.test(String(req.headers['sec-websocket-extensions'] || ''));
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n' + (zOn ? 'Sec-WebSocket-Extensions: permessage-deflate; server_no_context_takeover; client_no_context_takeover\r\n' : '') + '\r\n');
  socket.setNoDelay(true); socket.setKeepAlive(true, 20000);
  wsCount++;
  const subs = new Map(); // n -> fausse requete (emet 'close' a la fin de l'abonnement)
  let open = true, buf = Buffer.alloc(0), frag = [], fragZ = false;
  const send = o => {
    if (!open) return;
    try {
      const pl = Buffer.from(typeof o === 'string' ? o : JSON.stringify(o));
      if (zOn && pl.length > 512) { const z = zlib.deflateRawSync(pl, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); const f = wsFrame(1, z.subarray(0, z.length - 4)); f[0] |= 0x40; socket.write(f); } // RSV1 = message compresse
      else socket.write(wsFrame(1, pl));
    } catch (e) { /* parti */ }
  };
  const handler = server.listeners('request')[0];
  const unsub = n => { const r = subs.get(n); if (!r) return; subs.delete(n); r.emit('close'); };
  const shut = () => { if (!open) return; open = false; wsCount--; for (const n of [...subs.keys()]) unsub(n); try { socket.destroy(); } catch (e) { /* deja */ } };
  // 08/12 : les en-tetes d'ouverture (JWT Cloudflare Access) sont figes sur le WebSocket ; une fois expires,
  // chaque sub/wsReq recevait 403 en boucle (6682ms/0 + « reponse illisible (403) ») meme si le cookie du navigateur
  // etait deja renouvele. On previent la page (ev: 'reauth') et on ferme le WS pour qu'elle en rouvre un neuf.
  const wsExpired = () => !!(wsExp && Date.now() >= wsExp);
  let reauthSent = false;
  const wsReauth = reqId => {
    if (reqId) send({ r: reqId, ev: 'res', code: 403, reauth: true, body: '' });
    if (!reauthSent) { reauthSent = true; send({ n: 0, ev: 'reauth' }); setTimeout(shut, 40); }
  };
  function sub(n, p) {
    if (wsExpired()) { wsReauth(0); return; }
    let pu; try { pu = new URL(p, 'http://127.0.0.1'); } catch (e) { return send({ n, ev: 'end', code: 400 }); }
    if (!WS_PATHS.has(pu.pathname)) return send({ n, ev: 'end', code: 404 });
    unsub(n);
    const freq = new EventEmitter();
    freq.url = pu.pathname + pu.search; freq.method = 'GET'; freq.headers = req.headers; freq.socket = req.socket;
    subs.set(n, freq);
    let pend = '', ended = false;
    // 23/12 : ouverture d'un long fil = 2 400 petits messages compresses un par un (1,7 Mo). Page a jour (`pk=1`) : les evenements d'une
    // meme ecriture partent par paquets de ~128 Ko de JSON brut (2 fois moins d'octets, 100 fois moins de messages) ; le direct ne change pas.
    const pk = pu.searchParams.get('pk') === '1';
    const res = {
      statusCode: 200, headersSent: false, writableEnded: false,
      writeHead(code) { this.statusCode = code; this.headersSent = true; return this; },
      setHeader() {}, getHeader() {}, on() { return this; }, once() { return this; }, flushHeaders() {},
      write(chunk) {
        if (ended || !open) return false;
        pend += String(chunk);
        let i, at = 0, pack = [], packN = 0;
        const flush = () => { if (!pack.length) return; send(pack.length === 1 ? { n, ev: 'msg', data: pack[0] } : '{"n":' + n + ',"ev":"msgs","d":[' + pack.join(',') + ']}'); pack = []; packN = 0; };
        while ((i = pend.indexOf('\n\n', at)) >= 0) {
          const block = pend.slice(at, i); at = i + 2;
          if (pk && block.startsWith('data: ') && !block.includes('\n')) { pack.push(block.slice(6)); if ((packN += block.length) > 131072) flush(); continue; }
          flush();
          let ev = 'msg', data = null;
          for (const line of block.split('\n')) {
            if (line.startsWith('event: ')) ev = line.slice(7).trim() === 'ping' ? 'ping' : 'msg';
            else if (line.startsWith('data: ')) data = data === null ? line.slice(6) : data + '\n' + line.slice(6);
          }
          if (data !== null || ev === 'ping') send({ n, ev, data });
        }
        flush();
        pend = pend.slice(at);
        return true;
      },
      end(chunk) {
        if (ended) return; if (chunk) this.write(chunk);
        ended = true; this.writableEnded = true;
        if (this.statusCode === 403 && PUBLIC_HOST && req.headers.host === PUBLIC_HOST) { wsReauth(0); return; }
        send({ n, ev: 'end', code: this.statusCode });
        if (subs.get(n) === freq) { subs.delete(n); freq.emit('close'); }
      },
    };
    Promise.resolve(handler(freq, res)).catch(e => { log('ws', e.message); res.end(); });
  }
  function onText(t) {
    let m; try { m = JSON.parse(t); } catch (e) { return; }
    if (m && m.op === 'sub' && Number.isInteger(m.n) && typeof m.path === 'string') sub(m.n, m.path);
    else if (m && m.op === 'unsub' && Number.isInteger(m.n)) unsub(m.n);
    // 22/11 : battement de coeur de la page (detecte en ~20 s un WebSocket « zombie » : Cloudflare garde le cote navigateur ouvert
    // quand le serveur redemarre, la page ne recevait plus rien jusqu'a F5)
    else if (m && m.op === 'hb') { if (wsExpired()) { wsReauth(0); return; } send({ n: 0, ev: 'hb', data: String(m.t || '') }); if (m.rtt && typeof healthRtt === 'function') healthRtt(m.rtt); wsPages.set(socket, { at: Date.now(), ver: typeof m.v === 'string' ? m.v : ('rtt' in m ? 'v29-11' : 'ancienne'), ua: String(req.headers['user-agent'] || '').slice(0, 60) }); } // rtt : aller-retour mesure par la page (gardien de sante)
    else if (m && m.op === 'req' && Number.isInteger(m.r) && typeof m.path === 'string') wsReq(m);
    else if (m && m.op === 'perf') { try { const sw = (Array.isArray(m.sw) ? m.sw : []).slice(0, 30).map(x => String(x.id).slice(0, 6) + ':' + (Number(x.ms) | 0) + 'ms' + (x.snap ? '(memo)' : '') + '/' + (Number(x.nodes) | 0)).join(' '); const nw = (Array.isArray(m.nw) ? m.nw : []).slice(0, 20).map(x => (Number(x.ms) | 0) + 'ms/' + String(x.via || '').replace(/[^a-z>]/g, '').slice(0, 8)).join(' '); // 06/12 : ouvertures de session (clic -> reponse)
        log('perf', String(req.headers['cf-connecting-ip'] || '?'), 'ouvertures', nw || '-', 'changements', sw || '-', 'blocages', (Number(m.lt) | 0) + ' (pire ' + (Number(m.ltMax) | 0) + ' ms, total ' + (Number(m.ltMs) | 0) + ' ms)', 'sessions', Number(m.sess) | 0, m.vis ? 'visible' : 'cachee'); } catch (e) { /* mesure illisible */ } } // 58-mesure-reelle.js
  }
  // 29/11 « go tout » : les petites demandes JSON de la page (api() : status, recap, settings...) passent AUSSI par ce WebSocket.
  // Par un filtre HTTPS (HTTP/1.1, 6 connexions) chacune attendait une connexion libre (~280 ms l'une). Meme chemin que les abonnements :
  // la VRAIE route HTTP est rejouee avec une fausse requete (memes controles d'hote, d'origine, de jeton Access ; le jeton
  // KloniDesk a deja ete verifie a l'ouverture de ce WebSocket). Reponse : { r, ev: 'res', code, body }. Flux (SSE) exclus.
  function wsReq(m) {
    if (wsExpired()) { wsReauth(m.r); return; }
    let pu; try { pu = new URL(m.path, 'http://127.0.0.1'); } catch (e) { return send({ r: m.r, ev: 'res', code: 400, body: '' }); }
    if (!pu.pathname.startsWith('/api/') || WS_PATHS.has(pu.pathname) || pu.pathname === '/api/ws') return send({ r: m.r, ev: 'res', code: 404, body: '' });
    const method = m.method === 'POST' ? 'POST' : 'GET', body = typeof m.body === 'string' ? m.body : '';
    const freq = new PassThrough();
    freq.url = pu.pathname + pu.search; freq.method = method; freq.socket = req.socket;
    freq.headers = Object.assign({}, req.headers, { 'x-kloni-token': TOKEN, 'content-type': 'application/json' });
    delete freq.headers.upgrade; delete freq.headers['sec-websocket-key'];
    freq.end(body || undefined); // flux mis en tampon jusqu'a readBody() meme si accessJwt() attend les certificats
    let code = 200, chunks = [], done = false;
    const fin = () => {
      if (done) return; done = true;
      const out = Buffer.concat(chunks).toString('utf8');
      if (code === 403 && out === 'Connexion Cloudflare Access requise') { wsReauth(m.r); return; }
      send({ r: m.r, ev: 'res', code, body: out });
    };
    const res = {
      statusCode: 200, headersSent: false, writableEnded: false,
      writeHead(c) { code = this.statusCode = c; this.headersSent = true; return this; },
      setHeader() {}, getHeader() {}, removeHeader() {}, on() { return this; }, once() { return this; }, flushHeaders() {},
      write(c) { if (c) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))); return true; },
      end(c) { if (c) this.write(c); this.writableEnded = true; if (this.statusCode !== code) code = this.statusCode; fin(); },
    };
    Promise.resolve(handler(freq, res)).catch(e => { log('ws req', e.message); code = 500; fin(); });
    setTimeout(() => { if (!done) { code = 504; fin(); } }, 30000);
  }
  socket.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80, rsv1 = buf[0] & 0x40;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (!masked || len > 8 * 1024 * 1024) { shut(); return; } // un navigateur masque toujours ; message de la page = petit
      if (buf.length < off + 4 + len) return;
      const mask = buf.slice(off, off + 4), pl = Buffer.from(buf.slice(off + 4, off + 4 + len));
      for (let k = 0; k < pl.length; k++) pl[k] ^= mask[k & 3];
      buf = buf.slice(off + 4 + len);
      if (op === 8) { try { socket.write(wsFrame(8, Buffer.alloc(0))); } catch (e) { /* parti */ } shut(); return; }
      if (op === 9) { try { socket.write(wsFrame(10, pl)); } catch (e) { /* parti */ } continue; }
      if (op === 10) continue;
      if (op === 1 || op === 2) fragZ = !!rsv1;
      if (op === 1 || op === 0) { frag.push(pl); if (fin) { let all = Buffer.concat(frag); frag = []; if (fragZ) { try { all = zlib.inflateRawSync(Buffer.concat([all, Buffer.from([0, 0, 0xff, 0xff])]), { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch (e) { shut(); return; } } onText(all.toString('utf8')); } }
    }
  });
  socket.on('close', shut); socket.on('error', shut); socket.on('end', shut);
  log('ws', 'ouvert', req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?', String(req.headers['user-agent'] || '').replace(/^Mozilla\/5\.0 /, '').slice(0, 40));
});
