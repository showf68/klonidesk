'use strict';
// ---------- Pont WebSocket multi-machines (Option A, 09/12/2026) ----------
// Zero serveur central chez nous, 100 % open source :
//  - Cote PC local : ouvre un WebSocket SORTANT vers son propre KloniDesk Cloud (/api/bridge/ws) avec un jeton X-Kloni-App (kind='bridge').
//  - Cote Cloud    : accepte le pont, liste toutes les machines (GET /api/machines) et relaie /api/m/<id>/... vers le PC local.
// L'appli Android et la page Web pilotent ainsi le Cloud + tous les PC locaux sans ouvrir aucun port chez l'utilisateur.
const https = require('https');
const BRIDGE_FILE = path.join(DATA_DIR, 'bridge.json');
const bridgedMachines = new Map(); // machineId -> { id, devId, name, os, host, since, lastSeen, summary, send, pending, close }

// ---------- Appairage QR code / jeton a usage unique (09/12, open source sans compte Google ni Cloudflare Access) ----------
const appPairCodes = new Map();
const appPairFails = new Map();
function appPairUrl(req) {
  if (PUBLIC_HOST) return 'https://' + PUBLIC_HOST;
  const h = req && req.headers && req.headers.host;
  if (h && !/^(127\.0\.0\.1|localhost)(:|$)/.test(h)) return 'http://' + h;
  if (CONFIG.lanBind) {
    const ifs = os.networkInterfaces();
    for (const list of Object.values(ifs)) for (const x of (list || [])) {
      if (x && x.family === 'IPv4' && !x.internal) return 'http://' + x.address + ':' + PORT;
    }
  }
  return 'http://127.0.0.1:' + PORT;
}
function appPairCreate(req, b) {
  const now = Date.now();
  for (const [k, v] of appPairCodes) if (v.exp <= now) appPairCodes.delete(k);
  const kind = b && b.kind === 'bridge' ? 'bridge' : 'app';
  const code = crypto.randomBytes(9).toString('base64url');
  const exp = now + 10 * 60000;
  appPairCodes.set(code, { exp, kind, createdAt: now });
  const url = appPairUrl(req);
  const qrText = 'klonidesk://pair?u=' + encodeURIComponent(url) + '&c=' + encodeURIComponent(code) + '&n=' + encodeURIComponent(SERVER_NAME) + '&k=' + kind;
  return { ok: true, code, kind, url, name: SERVER_NAME, expiresAt: exp, qrText };
}
async function appPairClaim(req, res) {
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?');
  const now = Date.now();
  const fail = appPairFails.get(ip);
  if (fail && now - fail.at < 60000 && fail.n >= 8) return json(res, 429, { error: 'trop de tentatives, reessaie dans 1 min' });
  let b = {}; try { b = await readBody(req); } catch (e) { return json(res, 400, { error: 'corps illisible' }); }
  const code = String(b.code || '').trim();
  const entry = appPairCodes.get(code);
  if (!entry || entry.exp <= now) {
    appPairFails.set(ip, { n: (fail && now - fail.at < 60000 ? fail.n : 0) + 1, at: now });
    return json(res, 401, { error: 'code d’appairage invalide ou expire' });
  }
  appPairCodes.delete(code);
  appPairFails.delete(ip);
  const tok = crypto.randomBytes(32).toString('base64url');
  const kind = b.kind === 'bridge' || entry.kind === 'bridge' ? 'bridge' : 'app';
  const name = String(b.device || b.name || (kind === 'bridge' ? 'PC' : 'Android')).replace(/[^\w .()+-]/g, '').slice(0, 60) || 'Appareil';
  const id = crypto.randomBytes(6).toString('hex');
  appDevices.push({ id, hash: sha256(tok), email: 'paired', name, kind, at: now, seen: now });
  saveAppDevices();
  log('appli appairee (code)', kind, name);
  return json(res, 200, { ok: true, id, token: tok, name, kind, server: SERVER_NAME });
}

function wsMaskFrame(op, payload) {
  const pl = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = pl.length, mask = crypto.randomBytes(4);
  const head = len < 126 ? Buffer.from([0x80 | op, 0x80 | len])
    : len < 65536 ? Buffer.from([0x80 | op, 0x80 | 126, len >> 8, len & 255])
    : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 0x80 | 127; h.writeBigUInt64BE(BigInt(len), 2); return h; })();
  const out = Buffer.allocUnsafe(pl.length);
  for (let i = 0; i < pl.length; i++) out[i] = pl[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, out]);
}

function wsDecodeLoop(socket, expectMasked, onMsg, onClose) {
  let buf = Buffer.alloc(0), frag = [];
  socket.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = !!(buf[1] & 0x80);
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if ((expectMasked && !masked) || len > 16 * 1024 * 1024) { onClose(); return; }
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let pl;
      if (masked) {
        const m = buf.subarray(off, off + 4);
        pl = Buffer.from(buf.subarray(off + 4, need));
        for (let i = 0; i < pl.length; i++) pl[i] ^= m[i & 3];
      } else pl = Buffer.from(buf.subarray(off, need));
      buf = buf.subarray(need);
      if (op === 8) { try { socket.write(expectMasked ? wsFrame(8, Buffer.alloc(0)) : wsMaskFrame(8, Buffer.alloc(0))); } catch (e) {} onClose(); return; }
      if (op === 9) { try { socket.write(expectMasked ? wsFrame(10, pl) : wsMaskFrame(10, pl)); } catch (e) {} continue; }
      if (op === 10) continue;
      if (op === 1 || op === 0) {
        frag.push(pl);
        if (fin) { const raw = Buffer.concat(frag).toString('utf8'); frag = []; try { onMsg(JSON.parse(raw)); } catch (e) { /* JSON invalide */ } }
      }
    }
  });
  socket.on('close', onClose); socket.on('error', onClose); socket.on('end', onClose);
}

// ---------- COTE CLOUD : accueil des PC locaux sur /api/bridge/ws ----------
server.on('upgrade', async (req, socket) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname !== '/api/bridge/ws') return;
  if (String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !req.headers['sec-websocket-key']) { socket.destroy(); return; }
  const host = req.headers.host || '';
  if (!hostAllowed(host)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
  if (PUBLIC_HOST && host === PUBLIC_HOST && CF_ENABLED) {
    const jwt = await accessJwt(req).catch(() => null);
    if (!accessEmailOf(jwt) && !appServiceOk(jwt)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
  }
  const dev = appDevice(req);
  if (!dev) { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true); socket.setKeepAlive(true, 20000);
  const id = dev.id;
  const prev = bridgedMachines.get(id);
  if (prev) prev.close();
  const pending = new Map(), streams = new Map();
  let alive = true;
  const send = o => { if (!alive) return; try { socket.write(wsFrame(1, Buffer.from(JSON.stringify(o)))); } catch (e) { /* coupe */ } };
  const close = () => {
    if (!alive) return; alive = false;
    if (bridgedMachines.get(id) === entry) bridgedMachines.delete(id);
    for (const [, p] of pending) { clearTimeout(p.t); p.resolve({ status: 502, ct: 'application/json', body: JSON.stringify({ error: 'machine deconnectee' }) }); }
    pending.clear();
    for (const [, r] of streams) { try { r.end(); } catch (e) {} }
    streams.clear();
    try { socket.destroy(); } catch (e) {}
    log('pont : machine deconnectee', entry.name);
  };
  const entry = {
    id, devId: dev.id, name: dev.name, os: '', host: '', since: Date.now(), lastSeen: Date.now(),
    summary: { sessions: 0, working: 0, waiting: 0 }, send, pending, streams, close,
  };
  bridgedMachines.set(id, entry);
  log('pont : machine connectee', entry.name, '(' + id + ')');
  wsDecodeLoop(socket, true, m => {
    entry.lastSeen = Date.now();
    if (m.op === 'hello') {
      if (m.name) entry.name = String(m.name).slice(0, 60);
      entry.os = String(m.os || '').slice(0, 30);
      entry.host = String(m.host || '').slice(0, 60);
      if (m.summary && typeof m.summary === 'object') entry.summary = m.summary;
      send({ op: 'welcome', id, server: SERVER_NAME });
    } else if (m.op === 'hb') {
      if (m.summary && typeof m.summary === 'object') entry.summary = m.summary;
      send({ op: 'hb', t: m.t || Date.now() });
    } else if (m.op === 'res' && m.rid && pending.has(m.rid)) {
      const p = pending.get(m.rid); pending.delete(m.rid); clearTimeout(p.t); p.resolve(m);
    } else if (m.op === 'sse_chunk' && m.sid && streams.has(m.sid)) {
      try { streams.get(m.sid).write(String(m.data || '')); } catch (e) { /* ferme */ }
    } else if (m.op === 'sse_end' && m.sid && streams.has(m.sid)) {
      const r = streams.get(m.sid); streams.delete(m.sid); try { r.end(); } catch (e) {}
    }
  }, close);
});

function selfMachineSummary() {
  const all = [...sessions.values()].filter(s => !s.later);
  return {
    sessions: all.length,
    working: all.filter(s => s.status === 'working' || s.status === 'starting').length,
    waiting: all.filter(s => s.status === 'waiting').length,
  };
}
function bridgeMachinesView() {
  const list = [];
  for (const m of bridgedMachines.values()) {
    list.push({ id: m.id, name: m.name, os: m.os, host: m.host, online: true, since: m.since, lastSeen: m.lastSeen, summary: m.summary });
  }
  return {
    self: { id: 'self', name: SERVER_NAME, os: process.platform, host: HOST_NAME, online: true, cloud: !!PUBLIC_HOST, summary: selfMachineSummary() },
    machines: list,
    bridgeClient: bridgeClientView(),
  };
}
const BRIDGE_SSE_RE = /^\/api\/(list|events|app\/events|livefeed|pend)(\?|$)/;
async function bridgeProxyHttp(req, res, machineId, subPath) {
  const m = bridgedMachines.get(machineId);
  if (!m) return json(res, 503, { error: 'machine hors ligne ou inconnue' });
  if (!subPath.startsWith('/api/') || subPath.startsWith('/api/m/')) return json(res, 404, { error: 'route refusee' });
  // Flux SSE en direct (/api/list, /api/app/events, /api/events...) : relaie chunk par chunk en temps reel
  if (req.method === 'GET' && (BRIDGE_SSE_RE.test(subPath) || /text\/event-stream/i.test(String(req.headers.accept || '')))) {
    const sid = crypto.randomBytes(6).toString('hex');
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': bridge\n\n');
    m.streams.set(sid, res);
    m.send({ op: 'sse_open', sid, path: subPath });
    req.on('close', () => { if (m.streams.delete(sid)) m.send({ op: 'sse_close', sid }); });
    return;
  }
  let body = '';
  if (req.method === 'POST') {
    body = await new Promise((ok, ko) => { let d = ''; req.setEncoding('utf8'); req.on('data', c => { d += c; if (d.length > 10e6) { ko(new Error('trop gros')); req.destroy(); } }); req.on('end', () => ok(d)); req.on('error', ko); });
  }
  const rid = crypto.randomBytes(8).toString('hex');
  const reply = await new Promise(resolve => {
    const t = setTimeout(() => { m.pending.delete(rid); resolve({ status: 504, ct: 'application/json', body: JSON.stringify({ error: 'delai depasse sur la machine distante' }) }); }, 30000);
    m.pending.set(rid, { resolve, t });
    m.send({ op: 'req', rid, method: req.method, path: subPath, body });
  });
  const buf = reply.b64 ? Buffer.from(reply.b64, 'base64') : Buffer.from(String(reply.body || ''), 'utf8');
  sendRawComp(req, res, Number(reply.status) || 200, { 'Content-Type': reply.ct || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, buf, 2048);
}

// ---------- COTE PC LOCAL : WebSocket sortant vers son KloniDesk Cloud ----------
let bridgeCfg = null, bridgeSock = null, bridgeRetryT = 0, bridgeHbT = 0, bridgeUp = false, bridgeErr = '', bridgeBackoff = 2000;
try { bridgeCfg = JSON.parse(fs.readFileSync(BRIDGE_FILE, 'utf8')); } catch (e) { bridgeCfg = null; }
function bridgeSaveCfg() {
  try {
    if (bridgeCfg) fs.writeFileSync(BRIDGE_FILE, JSON.stringify(bridgeCfg, null, 1), { mode: 0o600 });
    else if (fs.existsSync(BRIDGE_FILE)) fs.unlinkSync(BRIDGE_FILE);
  } catch (e) { log('pont config', e.message); }
}
function bridgeClientView() {
  if (!bridgeCfg || !bridgeCfg.url) return { configured: false, connected: false };
  return { configured: true, enabled: bridgeCfg.enabled !== false, url: bridgeCfg.url, name: bridgeCfg.name || SERVER_NAME, connected: bridgeUp, error: bridgeErr };
}
function bridgeClientStop() {
  clearTimeout(bridgeRetryT); bridgeRetryT = 0;
  clearInterval(bridgeHbT); bridgeHbT = 0;
  bridgeUp = false;
  if (bridgeSock) { try { bridgeSock.destroy(); } catch (e) {} bridgeSock = null; }
}
function bridgeClientConnect() {
  bridgeClientStop();
  if (!bridgeCfg || bridgeCfg.enabled === false || !bridgeCfg.url || !bridgeCfg.token) return;
  let u; try { u = new URL('/api/bridge/ws', bridgeCfg.url); } catch (e) { bridgeErr = 'URL invalide'; return; }
  const isTls = u.protocol === 'https:' || u.protocol === 'wss:';
  const mod = isTls ? https : http;
  const key = crypto.randomBytes(16).toString('base64');
  const headers = {
    Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key,
    'X-Kloni-App': bridgeCfg.token,
  };
  if (bridgeCfg.cfClientId && bridgeCfg.cfClientSecret) {
    headers['CF-Access-Client-Id'] = bridgeCfg.cfClientId;
    headers['CF-Access-Client-Secret'] = bridgeCfg.cfClientSecret;
  }
  const req = mod.request({
    hostname: u.hostname, port: u.port || (isTls ? 443 : 80), path: u.pathname + u.search, method: 'GET', headers, timeout: 15000,
  });
  const sched = msg => {
    bridgeUp = false; if (msg) bridgeErr = msg;
    clearInterval(bridgeHbT); bridgeHbT = 0;
    if (bridgeCfg && bridgeCfg.enabled !== false) {
      bridgeRetryT = setTimeout(bridgeClientConnect, bridgeBackoff);
      bridgeRetryT.unref();
      bridgeBackoff = Math.min(30000, bridgeBackoff * 2);
    }
  };
  req.on('upgrade', (res, socket) => {
    bridgeSock = socket; bridgeUp = true; bridgeErr = ''; bridgeBackoff = 2000;
    socket.setNoDelay(true); socket.setKeepAlive(true, 20000);
    const send = o => { if (bridgeUp && bridgeSock === socket) try { socket.write(wsMaskFrame(1, JSON.stringify(o))); } catch (e) {} };
    send({ op: 'hello', name: bridgeCfg.name || SERVER_NAME, os: process.platform, host: HOST_NAME, summary: selfMachineSummary() });
    bridgeHbT = setInterval(() => send({ op: 'hb', t: Date.now(), summary: selfMachineSummary() }), 15000);
    bridgeHbT.unref();
    log('pont client : connecte a', bridgeCfg.url);
    const localStreams = new Map();
    const closeAllLocal = () => { for (const [, lr] of localStreams) { try { lr.destroy(); } catch (e) {} } localStreams.clear(); };
    wsDecodeLoop(socket, false, m => {
      if (m.op === 'sse_open' && m.sid && typeof m.path === 'string' && m.path.startsWith('/api/')) {
        const lreq = http.get({
          host: '127.0.0.1', port: PORT, path: m.path,
          headers: { 'X-Kloni-Token': TOKEN, Accept: 'text/event-stream' },
        }, lres => {
          lres.on('data', chunk => send({ op: 'sse_chunk', sid: m.sid, data: chunk.toString('utf8') }));
          lres.on('end', () => { localStreams.delete(m.sid); send({ op: 'sse_end', sid: m.sid }); });
          lres.on('error', () => { localStreams.delete(m.sid); send({ op: 'sse_end', sid: m.sid }); });
        });
        lreq.on('error', () => { localStreams.delete(m.sid); send({ op: 'sse_end', sid: m.sid }); });
        localStreams.set(m.sid, lreq);
        return;
      }
      if (m.op === 'sse_close' && m.sid) {
        const lr = localStreams.get(m.sid); if (lr) { localStreams.delete(m.sid); try { lr.destroy(); } catch (e) {} }
        return;
      }
      if (m.op === 'req' && m.rid && typeof m.path === 'string' && m.path.startsWith('/api/')) {
        const lreq = http.request({
          host: '127.0.0.1', port: PORT, path: m.path, method: m.method === 'POST' ? 'POST' : 'GET',
          headers: { 'X-Kloni-Token': TOKEN, 'Content-Type': 'application/json' }, timeout: 25000,
        }, lres => {
          const chunks = [];
          lres.on('data', c => chunks.push(c));
          lres.on('end', () => {
            const buf = Buffer.concat(chunks), ct = String(lres.headers['content-type'] || 'application/json');
            if (/^text\/|json|javascript|xml/i.test(ct)) send({ op: 'res', rid: m.rid, status: lres.statusCode, ct, body: buf.toString('utf8') });
            else send({ op: 'res', rid: m.rid, status: lres.statusCode, ct, b64: buf.toString('base64') });
          });
        });
        lreq.on('error', e => send({ op: 'res', rid: m.rid, status: 502, ct: 'application/json', body: JSON.stringify({ error: e.message }) }));
        if (m.method === 'POST' && m.body) lreq.write(String(m.body));
        lreq.end();
      }
    }, () => { closeAllLocal(); if (bridgeSock === socket) { bridgeSock = null; sched('connexion coupee'); } });
  });
  req.on('response', res => { res.resume(); sched('refuse (HTTP ' + res.statusCode + ')'); });
  req.on('error', e => sched(e.message));
  req.on('timeout', () => { req.destroy(); sched('delai depasse'); });
  req.end();
}
async function bridgeClientPair(cloudUrl, code, name, cfId, cfSecret) {
  const base = String(cloudUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/.+/.test(base)) throw new Error('URL Cloud invalide');
  const headers = { 'Content-Type': 'application/json' };
  if (cfId && cfSecret) { headers['CF-Access-Client-Id'] = cfId; headers['CF-Access-Client-Secret'] = cfSecret; }
  const r = await fetch(base + '/api/app/pair-claim', {
    method: 'POST', headers, body: JSON.stringify({ code: String(code || '').trim(), device: name || SERVER_NAME, kind: 'bridge' }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw new Error(j.error || ('HTTP ' + r.status));
  bridgeCfg = { url: base, token: j.token, id: j.id, name: name || SERVER_NAME, enabled: true, cfClientId: cfId || '', cfClientSecret: cfSecret || '' };
  bridgeSaveCfg();
  bridgeClientConnect();
  return bridgeClientView();
}
setTimeout(() => { if (bridgeCfg && bridgeCfg.enabled !== false && bridgeCfg.url && bridgeCfg.token && PORT) bridgeClientConnect(); }, 2500).unref();
