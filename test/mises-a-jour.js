// Test du centre de mises a jour & outils CLI (src/48-mises-a-jour.js + web/js/69-mises-a-jour.js), 08/12/2026.
// Verifie sur un serveur KloniDesk isole (cout nul, aucune session lancee) :
//  1. GET /api/updates : etat git de KloniDesk + detection des 3 outils (claude, codex, agy)
//  2. TEMOIN ECHEC : POST /api/updates { target: 'inconnu' } -> HTTP 400 ok:false
//  3. UI reelle dans Chromium sans ecran : #updbtn present dans le menu ..., clic ouvre #updmodal avec KloniDesk + 3 cartes CLI, 0 erreur console.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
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
    check('3 outils CLI detectes (agy, claude, codex)', ids === 'agy,claude,codex', ids);
    const cl = (d1.tools || []).find(t => t.id === 'claude');
    const ag = (d1.tools || []).find(t => t.id === 'agy');
    const cx = (d1.tools || []).find(t => t.id === 'codex');
    check('chaque outil a installed (bool) et canInstall/canUpdate', [cl, ag, cx].every(t => typeof t.installed === 'boolean' && typeof t.canInstall === 'boolean'), d1.tools);

    // 2. Temoin d'echec : cible inconnue -> 400
    const rBad = await fetch('http://127.0.0.1:' + PORT + '/api/updates', { method: 'POST', headers: hdrs, body: JSON.stringify({ target: 'inconnu_temoin' }) });
    const dBad = await rBad.json();
    check('TEMOIN ECHEC : cible inconnue refusee (400)', rBad.status === 400 && dBad.ok === false, { status: rBad.status, dBad });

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
    for (let i = 0; i < 40; i++) { if (await ev('document.querySelectorAll("#updmodal .uitem").length === 4')) break; await sleep(250); }
    const modalInfo = await ev('({ on: document.getElementById("updmodal").classList.contains("on"), items: document.querySelectorAll("#updmodal .uitem").length, titles: [...document.querySelectorAll("#updmodal .uname b")].map(x => x.textContent) })');
    check('modale ouverte avec 4 cartes (KloniDesk + 3 CLI)', modalInfo && modalInfo.on && modalInfo.items === 4, modalInfo);
    check('0 erreur console/JS dans Chromium', errs.length === 0, errs);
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
