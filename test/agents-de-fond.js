// Test (19/11) : un agent ou une commande de fond qui travaille APRES la fin du tour => la liste porte `bg`, la barre
// laterale montre l'anneau BLEU pointille (pas le point vert), pas de bouton Fermer ; a sa fin, tout revient.
// Usage : node test/agents-de-fond.js  (SHOT=<prefixe> : captures)  -- cout : fractions de centime (Haiku).
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js'); // groupe Chromium arrete a toute sortie du test (06/12)
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ devRoot: path.resolve(ROOT, '..', '..') }));
const PORT = 45000 + Math.floor(Math.random() * 900), CDP = 9400 + Math.floor(Math.random() * 400);
const GAP = Number(process.env.RELANCE_GAP || 5000);
let TOKEN = '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };
function req(method, p, body) {
  return new Promise((ok, ko) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN } }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => d += c); res.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (e) { /* texte */ } ok({ code: res.statusCode, body: j }); });
    });
    r.on('error', ko); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
async function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1' }), windowsHide: true });
  srv.stderr.on('data', d => process.stderr.write('[serveur] ' + d));
  for (let i = 0; i < 80; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { TOKEN = st.token; return srv; } } catch (e) { /* pas encore */ } }
  throw new Error('serveur non demarre');
}
// --- Chromium sans ecran, pilote par le protocole DevTools (WebSocket integre de Node) ---
async function browser() {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-'));
  process.on('exit', () => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* deja parti */ } }); // 2e passe : les processus enfants de Chromium recreent quelques fichiers apres le SIGKILL
  const ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, 'about:blank']);
  let tgt;
  for (let i = 0; i < 60 && !tgt; i++) { await sleep(250); try { tgt = (await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json()).find(t => t.type === 'page'); } catch (e) { /* pas encore */ } }
  assert(tgt, 'Chromium sans ecran non demarre');
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
  let n = 0; const wait = new Map();
  ws.onmessage = m => { const o = JSON.parse(m.data); if (o.id && wait.has(o.id)) { wait.get(o.id)(o); wait.delete(o.id); } };
  const send = (method, params) => new Promise((ok, ko) => { const id = ++n; wait.set(id, ok); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (wait.delete(id)) ko(new Error('CDP sans reponse : ' + method + ' ' + JSON.stringify(params).slice(0, 80))); }, 30000); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error('page : ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result && r.result.result ? r.result.result.value : undefined; };
  return { send, ev, close: () => { try { ws.close(); } catch (e) { /* ferme */ } ch.kill('SIGKILL'); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) { /* profil deja parti */ } } }; // le profil Chromium (~150 Mo) etait laisse dans /tmp = RAM sur serveur (35 dossiers le 22/11)
}
async function until(fn, ms, label) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('delai : ' + label); await sleep(300); } }



const listNow = () => new Promise(ok => { const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/list?t=' + TOKEN }, res => { let b = ''; res.setEncoding('utf8'); res.on('data', c => { b += c; const i = b.indexOf('\n\n'); if (i >= 0) { r.destroy(); ok(JSON.parse(b.slice(6, i))); } }); }); });
const dotOf = (br, id) => br.ev('(() => { const it = document.querySelector("#open .item[data-id=\'' + id + '\']"); if (!it) return "absente"; const d = it.querySelector(".dot"); return d.className + " | " + ((it.querySelector(".stx") || {}).textContent || ""); })()');
async function phase(br, id, prompt, wantAgent) {
  await br.ev('input.value = ' + JSON.stringify(prompt) + '; sendMsg()');
  // 1) le tour se termine alors que la tache tourne encore : bg dans la liste + anneau bleu pointille dans la barre laterale
  const seen = await until(async () => { const me = (await listNow()).find(s => s.id === id); return me && me.bg && me.status !== 'working' && me.status !== 'starting' ? me : null; }, 120000, 'bg apres la fin du tour');
  console.log('  serveur : status=' + seen.status + ' bg=' + JSON.stringify(seen.bg));
  if (wantAgent) assert(seen.bg.agents >= 1, 'agent attendu dans bg'); else assert(seen.bg.n >= 1, 'tache attendue dans bg');
  const d = await until(async () => { const v = await dotOf(br, id); return /bgwork/.test(v) ? v : null; }, 10000, 'anneau bleu dans la barre laterale');
  console.log('  page : ' + d);
  if (process.env.SHOT) { const sh = await br.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.SHOT + (wantAgent ? '-agent' : '-bash') + '.png', Buffer.from(sh.result.data, 'base64')); }
  const bad = await br.ev('$("#sendbtn").classList.contains("closing")'); assert(!bad, 'bouton Fermer pendant que la tache tourne');
  // 2) fin de la tache : bg disparait
  await until(async () => { const me = (await listNow()).find(s => s.id === id); return me && !me.bg; }, 180000, 'fin de la tache (bg vide)');
  const d2 = await until(async () => { const v = await dotOf(br, id); return /bgwork/.test(v) ? null : v; }, 10000, 'anneau bleu retire');
  console.log('  fin : ' + d2);
  await until(() => br.ev('!document.body.classList.contains("working")'), 120000, 'tour de reprise fini');
}
(async () => {
  let srv, br, id, ok = false;
  try {
    srv = await startServer();
    id = (await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'bypassPermissions', title: 'agents-de-fond' })).body.id;
    br = await browser();
    await br.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false });
    await br.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN });
    await until(() => br.ev('typeof cur !== "undefined" && cur === ' + JSON.stringify(id)), 20000, 'page ouverte sur la session');
    console.log('1 : commande de fond (Bash run_in_background)');
    await phase(br, id, 'Lance avec l outil Bash, avec run_in_background: true, la commande : sleep 25 ; puis termine ton tour tout de suite en disant juste LANCE (ne l attends pas, ne verifie rien).', false);
    console.log('2 : agent de fond (Agent run_in_background)');
    await phase(br, id, 'Lance avec l outil Agent (subagent_type general-purpose, run_in_background: true) un agent dont la consigne est : « Lance la commande Bash sleep 20, puis reponds OK. » Puis termine ton tour tout de suite en disant juste AGENT LANCE (ne l attends pas).', true);
    console.log('OK   agents-de-fond : tache et agent de fond vus (anneau bleu), puis retires a leur fin');
    ok = true;
  } catch (e) { console.log('ECHEC agents-de-fond : ' + e.message); }
  if (br) br.close();
  try { if (id) await req('POST', '/api/close', { id }); } catch (e) { /* deja arrete */ }
  await sleep(2000);
  try { await req('POST', '/api/quit', {}); } catch (e) { /* deja arrete */ }
  await sleep(2000);
  if (srv && srv.exitCode === null) srv.kill();
  process.exit(ok ? 0 : 1);
})();
