// Test du centre de mises a jour & outils CLI (src/48-mises-a-jour.js + web/js/69-mises-a-jour.js), 08/12/2026.
// Verifie sur un serveur KloniDesk isole (cout nul, aucune session lancee) :
//  1. GET /api/updates : etat git de KloniDesk + detection des 4 outils (claude, codex, agy, opencode)
//  2. TEMOIN ECHEC : POST /api/updates { target: 'inconnu' } -> HTTP 400 ok:false
//  3. UI reelle dans Chromium sans ecran : #updbtn present dans le menu ..., clic ouvre #updmodal avec KloniDesk + 3 cartes CLI, 0 erreur console.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), vm = require('vm'), crypto = require('crypto');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { spawnChromium } = require('./fixtures/chromium.js');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-upd-test-'));
const PORT = 46200 + Math.floor(Math.random() * 600);
const CDP = 9600 + Math.floor(Math.random() * 200);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ok = true;
const check = (name, cond, detail) => {
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : ' -> ' + JSON.stringify(detail)));
  if (!cond) ok = false;
};

async function startServer() {
  const env = Object.assign({}, process.env, {
    KLONIDESK_DATA: DATA,
    KLONIDESK_NO_RC: '1',
    KLONIDESK_NO_CCU: '1',
    KLONIDESK_NO_ALERTS: '1',
    KLONIDESK_NO_HEALTH: '1',
    KLONIDESK_LOGIN_GATE: 'off'
  });
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    try {
      const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8'));
      if (st.pid === srv.pid) return { srv, token: st.token };
    } catch (e) { /* demarrage */ }
  }
  srv.kill();
  throw new Error('serveur non demarre');
}

async function run() {
  const { srv, token } = await startServer();
  let ch = null, ws = null, prof = '';
  try {
    const hdrs = { 'X-Kloni-Token': token, 'Content-Type': 'application/json' };
    // 1. GET /api/updates
    const r1 = await fetch('http://127.0.0.1:' + PORT + '/api/updates', { headers: hdrs });
    const d1 = await r1.json();
    check('GET /api/updates HTTP 200', r1.status === 200, r1.status);
    check('klonidesk git detecte (head + branch)', !!(d1.klonidesk && d1.klonidesk.isGit && /^[0-9a-f]{7,}$/.test(d1.klonidesk.head) && d1.klonidesk.branch), d1.klonidesk);
    const ids = (d1.tools || []).map(t => t.id).sort().join(',');
    check('4 outils CLI detectes (agy, claude, codex, opencode)', ids === 'agy,claude,codex,opencode', ids);
    const cl = (d1.tools || []).find(t => t.id === 'claude');
    const ag = (d1.tools || []).find(t => t.id === 'agy');
    const cx = (d1.tools || []).find(t => t.id === 'codex');
    check('chaque outil a installed (bool) et canInstall/canUpdate', [cl, ag, cx].every(t => typeof t.installed === 'boolean' && typeof t.canInstall === 'boolean'), d1.tools);

    // 2. Temoin d'echec : cible inconnue -> 400 (sync et async) + job inconnu
    const rBad = await fetch('http://127.0.0.1:' + PORT + '/api/updates', { method: 'POST', headers: hdrs, body: JSON.stringify({ target: 'inconnu_temoin' }) });
    const dBad = await rBad.json();
    check('TEMOIN ECHEC : cible inconnue refusee (400)', rBad.status === 400 && dBad.ok === false, { status: rBad.status, dBad });
    const rBadAsync = await fetch('http://127.0.0.1:' + PORT + '/api/updates', { method: 'POST', headers: hdrs, body: JSON.stringify({ target: 'inconnu_temoin', async: true }) });
    const dBadAsync = await rBadAsync.json();
    check('TEMOIN ECHEC async : cible inconnue refusee (400)', rBadAsync.status === 400 && dBadAsync.ok === false, { status: rBadAsync.status, dBadAsync });
    const rBadJob = await fetch('http://127.0.0.1:' + PORT + '/api/updates?job=inexistant', { headers: hdrs });
    const dBadJob = await rBadJob.json();
    check('TEMOIN ECHEC job : tache inconnue refusee', rBadJob.status === 200 && dBadJob.ok === false, dBadJob);

    // 2b. Vrai WebSocket wsReq POST (prouve PassThrough sans course sur le corps)
    const wsRes = await new Promise((resolve, reject) => {
      const w = new WebSocket('ws://127.0.0.1:' + PORT + '/api/ws?t=' + token, { headers: { Origin: 'http://127.0.0.1:' + PORT } });
      const tm = setTimeout(() => { try { w.close(); } catch (e) { /* fin */ } reject(new Error('timeout wsReq')); }, 8000);
      w.onopen = () => w.send(JSON.stringify({ op: 'req', r: 7, method: 'POST', path: '/api/updates', body: JSON.stringify({ target: 'inconnu_temoin', async: true }) }));
      w.onmessage = ev => {
        const m = JSON.parse(String(ev.data));
        if (m.ev === 'res' && m.r === 7) { clearTimeout(tm); w.close(); resolve(m); }
      };
      w.onerror = e => { clearTimeout(tm); reject(e); };
    });
    let wsBody = null; try { wsBody = JSON.parse(wsRes.body); } catch (e) { /* brut */ }
    check('WS wsReq POST /api/updates (PassThrough) -> 400 JSON', wsRes.code === 400 && wsBody && wsBody.ok === false, wsRes);

    // 3. UI reelle dans Chromium
    prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-upd-chr-'));
    ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, 'about:blank']);
    let tgt = null;
    for (let i = 0; i < 80 && !tgt; i++) {
      await sleep(250);
      try { tgt = (await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json()).find(t => t.type === 'page'); } catch (e) { /* attente */ }
    }
    if (!tgt) throw new Error('Chromium non demarre');
    ws = new WebSocket(tgt.webSocketDebuggerUrl);
    await new Promise(res => { ws.onopen = res; });
    let mid = 0; const pend = new Map(), errs = [];
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); p(m); }
      if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push(m.params.args.map(a => a.value || a.description).join(' '));
    };
    const send = (method, params) => new Promise(res => { const id = ++mid; pend.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + token });
    for (let i = 0; i < 40; i++) { if (await ev('!!document.getElementById("updbtn")')) break; await sleep(200); }
    check('bouton #updbtn present dans le menu ...', await ev('!!document.querySelector("#morepop #updbtn")'));
    check('raccourci #openupd present dans Parametres', await ev('!!document.querySelector("#settings #openupd")'));
    await ev('openUpdatesPanel()');
    for (let i = 0; i < 40; i++) { if (await ev('document.querySelectorAll("#updmodal .uname b").length >= 5')) break; await sleep(250); }
    if (process.env.UPD_SHOT) { await send('Emulation.setDeviceMetricsOverride', { width: 1150, height: 880, deviceScaleFactor: 1, mobile: false }); await sleep(1500); if (process.env.UPD_BUSY) { await ev("updRunning.add('codex'); updRunning.add('klonidesk'); updStarted.codex = Date.now() - 65000; updStarted.klonidesk = Date.now() - 4000; updRenderModal(); updTickStart()"); await sleep(1300); } const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.UPD_SHOT, Buffer.from(r.result.data, 'base64')); }
    const modalInfo = await ev('({ on: document.getElementById("updmodal").classList.contains("on"), items: document.querySelectorAll("#updmodal .uitem").length, titles: [...document.querySelectorAll("#updmodal .uname b")].map(x => x.textContent) })');
    // vrai clic sur « Rechercher » (KloniDesk a jour) : doit VERIFIER, pas lancer une mise a jour
    const clk = await ev('(async () => { const b = document.querySelector("#updmodal .ukloni .uact"); if (!b || b.dataset.a !== "check") return { a: b && b.dataset.a }; b.click(); await new Promise(r => setTimeout(r, 150)); const spin = !!document.querySelector("#updmodal .uhead .ubspin"); for (let i = 0; i < 80 && document.querySelector("#updmodal .uhead .ubspin"); i++) await new Promise(r => setTimeout(r, 150)); return { a: "check", spin, running: updRunning.size, done: !document.querySelector("#updmodal .uhead .ubspin") }; })()');
    check('clic « Rechercher » = verification (spinner puis fin, aucune mise a jour lancee)', clk && clk.a === 'check' && clk.running === 0 && clk.done, clk);
    check('modale ouverte avec KloniDesk + 4 CLI (claude, codex, agy, opencode)', modalInfo && modalInfo.on && ['KloniDesk', 'Claude Code', 'Codex CLI', 'OpenCode'].every(n => modalInfo.titles.includes(n)) && modalInfo.titles.some(n => /Antigravity/.test(n)), modalInfo);
    // 4. Temoin reauth WS vs vrai 403 inconnu sur POST
    const reauthTest = await ev(`(async () => {
      const orig = apiWs;
      let err403 = '', okReauth = null;
      apiWs = () => Promise.resolve({ code: 403, body: 'refuse' });
      try { await api('/api/updates', { target: 'inconnu_temoin' }); } catch (e) { err403 = e.message; }
      apiWs = () => Promise.resolve({ code: 403, reauth: true, body: '' });
      okReauth = await api('/api/updates', { target: 'inconnu_temoin', async: true });
      apiWs = orig;
      return { err403, okReauth };
    })()`);
    check('TEMOIN 403 sans reauth -> refuse sans rejouer le POST', reauthTest && /403/.test(reauthTest.err403), reauthTest);
    check('reauth WS -> repli HTTP transparent (JSON recu, pas 403 illisible)', reauthTest && reauthTest.okReauth && reauthTest.okReauth.ok === false && reauthTest.okReauth.error === 'cible inconnue', reauthTest);
    check('0 erreur console/JS dans Chromium', errs.length === 0, errs);

    // 5. Vrai test serveur de src/25-websocket.js : JWT valide puis expire -> wsReauth (reauth:true + ev:reauth + fermeture WS)
    await (async () => {
      const wsPort = PORT + 50;
      const wsTok = 'a'.repeat(48);
      const srv2 = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, url: req.url }));
      });
      const expAt = Math.floor(Date.now() / 1000) + 1; // expire dans ~1 s
      let accessJwtCalls = 0;
      const ctx = vm.createContext({
        require, Buffer, setTimeout, clearTimeout, setImmediate, Date, Math, Number, String, Array, Map, Set, URL, Promise, JSON, BigInt, Object,
        crypto, EventEmitter, server: srv2, PORT: wsPort, PUBLIC_HOST: 'desk.test.local', TOKEN: wsTok,
        tokEq: (a, b) => a === b,
        accessJwt: async () => { accessJwtCalls++; return { exp: expAt, email: 'u@example.com' }; },
        accessEmailOf: j => j && j.email,
        appServiceOk: () => false,
        log: () => {},
        pageVer: () => 'v1',
      });
      vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '25-websocket.js'), 'utf8'), ctx, { filename: 'src/25-websocket.js' });
      await new Promise(r => srv2.listen(wsPort, '127.0.0.1', r));
      const maskFrame = str => {
        const pl = Buffer.from(str, 'utf8'), mask = crypto.randomBytes(4);
        const head = pl.length < 126 ? Buffer.from([0x81, 0x80 | pl.length]) : Buffer.from([0x81, 0xfe, pl.length >> 8, pl.length & 255]);
        const out = Buffer.from(pl); for (let i = 0; i < out.length; i++) out[i] ^= mask[i & 3];
        return Buffer.concat([head, mask, out]);
      };
      try {
        const sock = await new Promise((resolve, reject) => {
          const req = http.request({
            host: '127.0.0.1', port: wsPort, path: '/api/ws?t=' + wsTok,
            headers: { Host: 'desk.test.local', Origin: 'https://desk.test.local', Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), 'Sec-WebSocket-Version': '13' }
          });
          req.on('upgrade', (res, s) => resolve(s));
          req.on('response', res => reject(new Error('HTTP ' + res.statusCode)));
          req.on('error', reject);
          req.end();
        });
        const msgs = [];
        let closed = false, rx = Buffer.alloc(0);
        sock.on('data', d => {
          rx = Buffer.concat([rx, d]);
          while (rx.length >= 2) {
            let len = rx[1] & 0x7f, off = 2;
            if (len === 126) { if (rx.length < 4) break; len = rx.readUInt16BE(2); off = 4; }
            if (rx.length < off + len) break;
            const pl = rx.subarray(off, off + len).toString('utf8');
            rx = rx.subarray(off + len);
            try { msgs.push(JSON.parse(pl)); } catch (e) { /* controle */ }
          }
        });
        sock.on('close', () => { closed = true; });
        check('SERVEUR 25-ws Host PUBLIC_HOST a bien verifie accessJwt', accessJwtCalls === 1, accessJwtCalls);
        // Temoin AVANT expiration : wsReq passe en 200 OK
        sock.write(maskFrame(JSON.stringify({ op: 'req', r: 1, method: 'GET', path: '/api/ping', body: '' })));
        for (let i = 0; i < 20 && !msgs.some(m => m.r === 1); i++) await sleep(50);
        const mOk = msgs.find(m => m.r === 1);
        check('SERVEUR 25-ws AVANT expiration JWT -> 200 JSON (sans reauth)', mOk && mOk.code === 200 && !mOk.reauth, mOk);
        // Attendre expiration reelle du JWT
        while (Date.now() < expAt * 1000 + 80) await sleep(80);
        sock.write(maskFrame(JSON.stringify({ op: 'req', r: 2, method: 'POST', path: '/api/updates', body: '{"target":"all"}' })));
        for (let i = 0; i < 30 && !(closed && msgs.some(m => m.r === 2) && msgs.some(m => m.ev === 'reauth')); i++) await sleep(50);
        const mExp = msgs.find(m => m.r === 2);
        const hasReauthEv = msgs.some(m => m.ev === 'reauth');
        check('SERVEUR 25-ws APRES expiration JWT -> reauth:true + ev:reauth + WS ferme', !!(mExp && mExp.code === 403 && mExp.reauth === true && hasReauthEv && closed), { mExp, hasReauthEv, closed });
        try { sock.destroy(); } catch (e) { /* deja */ }
      } finally {
        await new Promise(r => srv2.close(r));
      }
    })();
  } finally {
    try { ws && ws.close(); } catch (e) { /* ferme */ }
    try { ch && ch.kill('SIGKILL'); } catch (e) { /* arrete */ }
    try { srv.kill(); } catch (e) { /* arrete */ }
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tmp */ }
    try { prof && fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  }
  console.log(ok ? 'TOUT OK' : 'ECHEC');
  process.exit(ok ? 0 : 1);
}

run().catch(e => { console.error(e); process.exit(1); });
