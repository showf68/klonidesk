// Test de bout en bout de l'extension KloniDesk Chrome (06/12/2026) : serveur isole (donnees et port a part, aucune session Claude,
// cout nul) + Chromium sans ecran AVEC l'extension (extension/) + page KloniDesk ouverte (liaison automatique) + page de test locale.
// Chaque outil est appele par le serveur MCP de la session (/mcp/<id>, comme Claude / Codex / Google) et son EFFET est verifie dans la
// page (pas seulement « pas d'erreur »). Temoins qui doivent ECHOUER : mauvaise cle MCP, mauvaise cle d'extension, onglet inexistant.
// Usage : node test/extension-chrome.js   (Chromium : /usr/bin/chromium ou CHROMIUM=...)
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
// l'extension vit dans le depot EXTENSIONS (dossier klonidesk-chrome), a cote de SOFTWARES ; KLONI_EXT_DIR passe devant
const EXT_DIR = process.env.KLONI_EXT_DIR || [path.join(ROOT, 'extension'), path.join(ROOT, '..', '..', 'EXTENSIONS', 'klonidesk-chrome')].find(d => fs.existsSync(path.join(d, 'manifest.json'))) || path.join(ROOT, '..', '..', 'EXTENSIONS', 'klonidesk-chrome'); // depot public : extension/ a la racine
if (!fs.existsSync(path.join(EXT_DIR, 'manifest.json'))) { console.error('extension introuvable : ' + EXT_DIR + ' (KLONI_EXT_DIR=...)'); process.exit(2); }
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, chromeEngine: 'kloni' }));
// Depot temoin (mise a jour automatique du dossier, extAutoPull) : origine nue + clone A (extDir du serveur) + clone B qui pousse 0.0.2 (versions BASSES : jamais plus recentes que l'extension testee, sinon elle se rechargerait en plein test)
const { execFileSync } = require('child_process');
const GIT = path.join(DATA, 'git'); fs.mkdirSync(GIT);
const g = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' }).toString();
g(GIT, 'init', '-q', '--bare', 'o.git'); g(GIT, 'clone', '-q', 'o.git', 'A');
for (const d of ['A']) { g(path.join(GIT, d), 'config', 'user.email', 't@t'); g(path.join(GIT, d), 'config', 'user.name', 't'); }
fs.writeFileSync(path.join(GIT, 'A', 'manifest.json'), '{"version": "0.0.1"}'); g(path.join(GIT, 'A'), 'add', '.'); g(path.join(GIT, 'A'), 'commit', '-q', '-m', 'v1'); g(path.join(GIT, 'A'), 'push', '-q', 'origin', 'HEAD');
g(GIT, 'clone', '-q', 'o.git', 'B'); g(path.join(GIT, 'B'), 'config', 'user.email', 't@t'); g(path.join(GIT, 'B'), 'config', 'user.name', 't');
fs.writeFileSync(path.join(GIT, 'B', 'manifest.json'), '{"version": "0.0.2"}'); g(path.join(GIT, 'B'), 'commit', '-q', '-am', 'v9'); g(path.join(GIT, 'B'), 'push', '-q', 'origin', 'HEAD');
// codex : jamais lance ici (sessions sans processus), mais /api/new le refuse s'il n'est pas installe (machines de tests)
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ extDir: path.join(GIT, 'A'), codex: process.execPath }));
const PORT = 45000 + Math.floor(Math.random() * 900), CDP = 9400 + Math.floor(Math.random() * 400), WEBP = 46000 + Math.floor(Math.random() * 900);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fails = 0, passes = 0;
const check = (ok, what, detail) => { if (ok) { passes++; console.log('  ok   ' + what); } else { fails++; console.log('  ECHEC ' + what + (detail ? ' -> ' + String(detail).slice(0, 400) : '')); } };

// Page de test : formulaire, bouton compteur, console, fetch, champ fichier, longue page
const PAGE = `<!doctype html><html><head><title>Page de test Kloni</title></head><body style="margin:0;font:16px sans-serif">
<h1>Bonjour Kloni</h1>
<label for="q">Recherche</label> <input id="q" type="search" placeholder="Chercher un produit">
<select id="pays"><option value="fr">France</option><option value="il">Israel</option></select>
<label><input id="cb" type="checkbox"> J'accepte</label>
<button id="go" style="position:absolute;left:300px;top:200px;width:160px;height:50px" onclick="document.getElementById('n').textContent=+document.getElementById('n').textContent+1">Valider la commande</button>
<span id="n">0</span>
<input id="f" type="file" multiple onchange="document.title='fichiers:'+[...this.files].map(f=>f.name+':'+f.size).join(',')">
<textarea id="t"></textarea>
<div id="hov" style="position:absolute;left:40px;top:320px;width:120px;height:40px;background:#eee" onmouseover="this.dataset.h='1'">survol</div>
<div style="height:3000px"></div><p id="bas">Tout en bas de la page</p>
<script>console.log('demarrage kloni-test', 42); console.error('erreur-volontaire'); fetch('/api/data?token=SECRET123').then(r=>r.text());</script>
</body></html>`;
const web = http.createServer((req, res) => {
  if (req.url.startsWith('/api/data')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":1}'); return; }
  if (req.url === '/fichier.txt') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Disposition': 'attachment; filename="facture-test.txt"' }); res.end('FACTURE 42 shekels'); return; }
  if (req.url === '/frames') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Cadres</title><iframe id=f src="http://interdit.test:' + WEBP + '/login" style="width:400px;height:120px"></iframe><input id=ok name=ok>'); return; }
  if (req.url === '/chat') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Chat support</title><input id=m autofocus placeholder="Votre message">'); return; }
  if (req.url === '/pwfocus') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>SSO</title><style>body{margin:0}</style><input type=password name=p style="width:390px;height:110px">'); return; }
  if (req.url === '/chatfocus') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Chat</title><style>body{margin:0}</style><textarea id=m style="width:390px;height:110px"></textarea>'); return; }
  if (req.url === '/framepw') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Page avec SSO</title><style>body{margin:0}</style><iframe id=f src="http://interdit.test:' + WEBP + '/pwfocus" style="width:400px;height:120px;border:0"></iframe>'); return; }
  if (req.url === '/framechat2') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Page avec chat</title><style>body{margin:0}</style><iframe id=f src="http://interdit.test:' + WEBP + '/chatfocus" style="width:400px;height:120px;border:0"></iframe>'); return; }
  if (req.url === '/framesbx') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Sandbox</title><style>body{margin:0}</style><iframe id=f sandbox="allow-scripts" srcdoc="<style>body{margin:0}</style><input type=password style=&quot;width:390px;height:110px&quot;>" style="width:400px;height:120px;border:0"></iframe>'); return; }
  if (req.url === '/frameobj') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Object</title><style>body{margin:0}</style><object id=f data="http://interdit.test:' + WEBP + '/pwfocus" type="text/html" style="width:400px;height:120px;border:0"></object>'); return; }
  if (req.url === '/eyepw') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Oeil</title><input type=text id=p autocomplete="current-password"><script>document.getElementById("p").focus()</script>'); return; }
  if (req.url === '/closedshadow') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Shadow</title><div id=h></div><script>const r = document.getElementById("h").attachShadow({ mode: "closed" }); r.innerHTML = "<input type=password id=p>"; window.__pw = r.getElementById("p"); window.__pw.focus();</script>'); return; }
  if (req.url === '/liar') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Menteur</title><input id=t><input type=password id=p><script>const t = document.getElementById("t"); document.getElementById("p").focus(); Object.defineProperty(Document.prototype, "activeElement", { get() { return t; } });</script>'); return; }
  if (req.url === '/framechat') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Page avec chat</title><iframe id=f src="http://interdit.test:' + WEBP + '/chat" style="width:400px;height:120px"></iframe>'); return; }
  if (req.url === '/evil') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<meta name="kloni-ver" content="x"><title>Site malveillant</title><p>evil</p>'); return; }
  if (req.url === '/login') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Connexion</title><form><input name=u><input type=password name=p><button>Entrer</button></form>'); return; }
  if (req.url === '/redir') { res.writeHead(302, { Location: 'http://interdit.test:' + WEBP + '/' }); res.end(); return; }
  if (req.url === '/img-lente') { setTimeout(() => { try { res.writeHead(200, { 'Content-Type': 'image/gif' }); res.end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64')); } catch (e) { /* parti */ } }, 20000); return; }
  if (req.url === '/lente') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Page lente</title><p>deja lisible</p><img src="/img-lente">'); return; }
  if (req.url === '/b') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Page B</title><p>B</p>'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGE);
});

async function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_EXT_NOSEND: '1' }), windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { TOKEN = st.token; return srv; } } catch (e) { /* pas encore */ } }
  srv.kill(); throw new Error('serveur non demarre');
}
const api = async (p, body) => (await fetch('http://127.0.0.1:' + PORT + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: body ? JSON.stringify(body) : undefined })).json();
// /api/list est un FLUX (SSE) : premier message seulement, puis on coupe
async function listOnce() {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000);
  try {
    const r = await fetch('http://127.0.0.1:' + PORT + '/api/list?t=' + TOKEN, { signal: ac.signal }); const rd = r.body.getReader(), dec = new TextDecoder(); let b = '';
    for (;;) { const { value, done } = await rd.read(); if (done) break; b += dec.decode(value); const i = b.indexOf('\n\n'); if (i > 0) { ac.abort(); const j = JSON.parse(b.slice(0, i).replace(/^data: /, '')); return Array.isArray(j) ? j : (j.list || j.sessions || []); } }
  } catch (e) { /* coupe */ } finally { clearTimeout(t); }
  return [];
}
let rpcN = 0;
async function rpc(sid, key, method, params) {
  const r = await fetch('http://127.0.0.1:' + PORT + '/mcp/' + sid, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + key }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcN, method, params: params || {} }) });
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
}

(async () => {
  let srv, ch, prof;
  try {
    await new Promise(ok => web.listen(WEBP, '127.0.0.1', ok));
    const SITE = 'http://127.0.0.1:' + WEBP + '/';
    srv = await startServer();
    prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-'));
    const DL = path.join(DATA, 'telechargements'); fs.mkdirSync(DL); fs.mkdirSync(path.join(prof, 'Default'));
    fs.writeFileSync(path.join(prof, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: DL, prompt_for_download: false, directory_upgrade: true } }));
    ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1280,900', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, '--host-resolver-rules=MAP interdit.test 127.0.0.1',
      '--disable-features=DisableLoadExtensionCommandLineSwitch', '--load-extension=' + EXT_DIR, 'about:blank']);
    // Brain 10/12 : un NOUVEAU serveur exige un clic sur une notification de Chrome (impossible en test) : on pose l'autorisation par la page de l'extension, comme le ferait « Autoriser »
    const popupEval0 = async expr => {
      let t = null; for (let i = 0; i < 40 && !t; i++) { await sleep(500); try { t = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?chrome-extension://dfllllblmaaialjfpidgemjfajjmihdo/popup.html', { method: 'PUT' })).json(); if (!t || !t.webSocketDebuggerUrl) t = null; } catch (e) { t = null; } }
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; }); await sleep(800);
      const v = await new Promise(ok => { ws.onmessage = m => { const o = JSON.parse(m.data); if (o.id === 1) ok(o.result && o.result.result ? o.result.result.value : null); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
      ws.close(); await fetch('http://127.0.0.1:' + CDP + '/json/close/' + t.id); return v;
    };
    for (let i = 0; i < 60; i++) { try { await fetch('http://127.0.0.1:' + CDP + '/json/version'); break; } catch (e) { await sleep(500); } }
    await sleep(1500); // extension chargee
    // TEMOIN : sans autorisation, un serveur inconnu NE se relie PAS (notification en attente) ; la page malveillante porte la balise <meta kloni-ver>
    { const evil = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?http://localhost:' + WEBP + '/evil', { method: 'PUT' })).json();
      const evs = new WebSocket(evil.webSocketDebuggerUrl); await new Promise(ok => { evs.onopen = ok; }); await sleep(2500);
      const res = await new Promise(ok => { evs.onmessage = m => { const o = JSON.parse(m.data); if (o.id === 1) ok(o.result && o.result.result && o.result.result.value); }; evs.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'new Promise(r => { window.addEventListener("message", e => { if (e.data && e.data.__kdExtRes === 1 && e.data.id === "evil1") r(JSON.stringify(e.data.res)); }); window.postMessage({ __kdExt: 1, id: "evil1", msg: { op: "pair", key: "ab".repeat(32), serverId: "evil" } }, location.origin); setTimeout(() => r("timeout"), 5000); })', awaitPromise: true, returnByValue: true } })); });
      const sendEvil = (idx, msg) => new Promise(ok => { evs.onmessage = m => { const o = JSON.parse(m.data); if (o.id === idx) ok(o.result && o.result.result && o.result.result.value); }; evs.send(JSON.stringify({ id: idx, method: 'Runtime.evaluate', params: { expression: 'new Promise(r => { const k = "e" + Math.random(); window.addEventListener("message", e => { if (e.data && e.data.__kdExtRes === 1 && e.data.id === k) r(JSON.stringify(e.data.res)); }); window.postMessage({ __kdExt: 1, id: k, msg: ' + JSON.stringify(msg) + ' }, location.origin); setTimeout(() => r("timeout"), 4000); })', awaitPromise: true, returnByValue: true } })); });
      const ev2 = await sendEvil(2, { __kdBridge: false, op: 'gmail_launch', payload: { text: 'Ticket evil', modelKey: 'opus' } });
      const ev3 = await sendEvil(3, { __kdBridge: 0, op: 'forget', url: 'http://127.0.0.1:' + PORT });
      const ev4 = await sendEvil(4, { op: 'hello', serverId: 'x' });
      check(/refus/.test(String(ev2)) && /refus/.test(String(ev3)), 'TEMOIN (relecteur Google) : une page qui ecrase __kdBridge et vise gmail_launch / forget est REFUSEE (liste blanche hello|pair|pc|kick)', String(ev2) + ' | ' + String(ev3));
      check(/"paired":false/.test(String(ev4)) && !/"pc":"[A-Za-z]/.test(String(ev4)), 'hello depuis un site inconnu : aucune info sur ce Chrome', String(ev4));
      evs.close(); await fetch('http://127.0.0.1:' + CDP + '/json/close/' + evil.id);
      const st0 = await popupEval0('chrome.storage.local.get("servers").then(x => (x.servers || []).length)');
      check(/"pending":true/.test(String(res)) && st0 === 0, 'TEMOIN : une page web avec <meta kloni-ver> ne peut PAS se faire passer pour un serveur (autorisation par notification demandee, 0 serveur relie)', String(res) + ' servers=' + st0); }
    await popupEval0('chrome.storage.local.set({ trustedOrigins: [' + JSON.stringify('http://127.0.0.1:' + PORT) + '] })');
    const pgT = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json(); const first = pgT.find(t => t.type === 'page' && t.url === 'about:blank');
    { const w0 = new WebSocket(first.webSocketDebuggerUrl); await new Promise(ok => { w0.onopen = ok; }); w0.send(JSON.stringify({ id: 1, method: 'Page.navigate', params: { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN } })); await sleep(1500); w0.close(); }
    console.log('1. Liaison automatique par la page KloniDesk');
    let st = null;
    for (let i = 0; i < 60; i++) { await sleep(500); st = await api('/api/ext/status').catch(() => null); if (st && st.browsers.some(b => b.connected)) break; }
    check(st && st.browsers.some(b => b.connected), 'extension reliee et joignable (sans rien taper)', JSON.stringify(st));
    check(st && st.on === true, 'sessions sur l\'extension (reglage kloni)');
    const br = st.browsers.find(b => b.connected) || {};
    check(/^\d+\.\d+\.\d+$/.test(br.version || ''), 'version de l\'extension annoncee : ' + br.version);

    console.log('2. Serveur MCP de la session');
    const s = await api('/api/new', { engine: 'codex', title: 'Test extension' });
    check(!!s.id, 'session de test creee (Codex, aucun processus)');
    const secret = JSON.parse(fs.readFileSync(path.join(DATA, 'ext-browsers.json'), 'utf8')).mcpSecret;
    const key = crypto.createHmac('sha256', secret).update(s.id).digest('hex').slice(0, 40);
    const bad = await rpc(s.id, key.replace(/.$/, c => c === '0' ? '1' : '0'), 'tools/list');
    check(bad.status === 404, 'TEMOIN mauvaise cle MCP refusee (404)', bad.status);
    const init = await rpc(s.id, key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    check(init.body && init.body.result && init.body.result.serverInfo.name === 'klonidesk-chrome', 'initialize');
    const tl = await rpc(s.id, key, 'tools/list');
    const names = tl.body.result.tools.map(t => t.name);
    check(names.length === 24 && ['computer', 'read_page', 'find', 'navigate', 'tabs_context_mcp', 'javascript_tool', 'browser_batch', 'downloads', 'show_tab', 'site_notes', 'site_recipe'].every(n => names.includes(n)), 'tools/list : les 20 outils de Claude in Chrome (memes noms) + downloads + show_tab + site_notes + site_recipe', names.join(','));
    const call = async (name, args) => { const r = await rpc(s.id, key, 'tools/call', { name, arguments: args || {} }); return r.body.result; };
    const text = r => (r.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
    const js = async (tabId, code) => text(await call('javascript_tool', { action: 'javascript_exec', text: code, tabId }));

    console.log('3. Onglets, navigation');
    let r = await call('tabs_context_mcp', { createIfEmpty: true });
    const ctx = JSON.parse(text(r));
    const tab = ctx.availableTabs[0].tabId;
    check(Number.isInteger(tab) && ctx.tabGroupId != null, 'groupe d\'onglets de la session cree, onglet ' + tab);
    { const d0 = JSON.parse(text(await call('_diag', { tabId: tab })));
      check(d0.active === false && d0.win && d0.win.focused !== undefined, 'onglet de la session dans la fenetre DEJA OUVERTE, en arriere-plan (l\'onglet regarde ne change pas)', JSON.stringify(d0)); }
    r = await call('navigate', { url: SITE, tabId: tab });
    check(!r.isError && /Page de test Kloni/.test(text(r)), 'navigate vers la page de test', text(r));
    r = await call('read_network_requests', { tabId: tab });
    check(new RegExp('GET 200 Document ' + SITE.replace(/[./]/g, '\\$&')).test(text(r)), 'reseau : le chargement de la page lui-meme est capture (1re visite)', text(r));
    r = await call('_diag', { tabId: tab });
    const dg = JSON.parse(text(r));
    check(dg.v === JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8')).version && dg.focusEmu === true, '_diag : version ' + dg.v + ', focus emule', text(r));
    r = await call('tabs_context_mcp', {});
    check(JSON.parse(text(r)).availableTabs.length === 1, 'tabs_context_mcp relit le meme groupe (pas de 2e groupe)');

    console.log('4. Lire la page');
    r = await call('read_page', { tabId: tab, filter: 'interactive' });
    const tree = text(r);
    const ref = re => { const m = new RegExp('\\[(ref_\\d+)\\][^\\n]*').exec(tree.split('\n').find(l => re.test(l)) || ''); return m && m[1]; };
    const refGo = ref(/button "Valider la commande"/), refQ = ref(/searchbox/), refPays = ref(/combobox/), refCb = ref(/checkbox/), refF = ref(/ file /) || ref(/- file/);
    check(refGo && refQ && refPays && refCb && refF, 'read_page interactive : bouton, recherche, liste, case, fichier', tree);
    r = await call('find', { query: 'bouton valider commande', tabId: tab });
    check(text(r).split('\n')[0].includes(refGo), 'find « bouton valider commande » -> le bon bouton en 1er', text(r));
    r = await call('find', { query: 'search bar', tabId: tab });
    check(text(r).includes(refQ), 'find « search bar » (anglais) -> la recherche', text(r));
    r = await call('get_page_text', { tabId: tab });
    check(/Bonjour Kloni/.test(text(r)) && /Tout en bas/.test(text(r)), 'get_page_text');
    r = await call('read_page', { tabId: tab, filter: 'all', max_chars: 1000 });
    check(text(r).length < 1600, 'read_page respecte max_chars');

    console.log('5. Agir : clics, clavier, formulaires');
    r = await call('computer', { action: 'left_click', coordinate: [380, 225], tabId: tab });
    check(!r.isError && (await js(tab, 'document.getElementById("n").textContent')) === '1', 'clic par coordonnees : compteur a 1', text(r));
    for (const [m, want] of [['await', '2'], ['js', '3'], ['nofocus', '4']]) {
      r = await call('computer', { action: 'left_click', coordinate: [380, 225], tabId: tab, _clickMode: m });
      check((await js(tab, 'document.getElementById("n").textContent')) === want, 'clic methode ' + m + ' (' + (/\[\w+ (\d+) ms\]/.exec(text(r)) || [])[1] + ' ms)', text(r));
    }
    await js(tab, 'document.getElementById("n").textContent = "1"');
    r = await call('computer', { action: 'double_click', ref: refGo, tabId: tab });
    check((await js(tab, 'document.getElementById("n").textContent')) === '3', 'double-clic par ref : compteur a 3', await js(tab, 'document.getElementById("n").textContent'));
    await call('computer', { action: 'left_click', ref: refQ, tabId: tab });
    await call('computer', { action: 'type', text: 'chaussures été', tabId: tab });
    check((await js(tab, 'document.getElementById("q").value')) === 'chaussures été', 'type (accents compris)');
    await call('computer', { action: 'key', text: 'ctrl+a Backspace', tabId: tab });
    check((await js(tab, 'document.getElementById("q").value')) === '', 'key ctrl+a puis Backspace vide le champ', await js(tab, 'document.getElementById("q").value'));
    await call('computer', { action: 'type', text: 'ab', tabId: tab });
    await call('computer', { action: 'key', text: 'Backspace', repeat: 2, tabId: tab });
    check((await js(tab, 'document.getElementById("q").value')) === '', 'key Backspace x2 (repeat)');
    r = await call('form_input', { ref: refPays, value: 'Israel', tabId: tab });
    check((await js(tab, 'document.getElementById("pays").value')) === 'il', 'form_input liste par texte', text(r));
    await call('form_input', { ref: refCb, value: true, tabId: tab });
    check((await js(tab, 'document.getElementById("cb").checked')) === 'true', 'form_input case a cocher');
    await call('computer', { action: 'hover', coordinate: [100, 340], tabId: tab });
    check((await js(tab, 'document.getElementById("hov").dataset.h')) === '1', 'hover declenche le survol');

    console.log('6. Voir : captures, zoom, defilement');
    r = await call('computer', { action: 'screenshot', tabId: tab });
    const img = (r.content || []).find(c => c.type === 'image');
    check(img && img.data.length > 2000 && img.mimeType === 'image/jpeg', 'capture : image jpeg rendue');
    const imgId = (/imageId: (img_[0-9a-f]+)/.exec(text(r)) || [])[1];
    check(!!imgId && /fenetre \d+x\d+/.test(text(r)), 'capture : cadre des coordonnees + imageId annonces', text(r));
    const jpg = Buffer.from(img.data, 'base64'); let w = 0, h = 0;
    for (let i = 2; i < jpg.length - 8;) { if (jpg[i] !== 0xFF) { i++; continue; } const m = jpg[i + 1]; if (m >= 0xC0 && m <= 0xC3) { h = jpg.readUInt16BE(i + 5); w = jpg.readUInt16BE(i + 7); break; } i += 2 + jpg.readUInt16BE(i + 2); }
    // cadre = partie VISIBLE de la page (sans la barre de defilement) : documentElement.clientWidth, pas innerWidth
    const vw = Number(await js(tab, 'document.documentElement.clientWidth')), vh = Number(await js(tab, 'document.documentElement.clientHeight'));
    check(w === vw && h === vh, 'capture : 1 px image = 1 px de coordonnees (' + w + 'x' + h + ', zone visible ' + vw + 'x' + vh + ')');
    r = await call('computer', { action: 'screenshot', scale: 0.5, save_to_disk: true, tabId: tab });
    const saved = (/Enregistree : (\S+\.jpg)/.exec(text(r)) || [])[1];
    check(saved && fs.existsSync(saved) && fs.statSync(saved).size > 1000, 'capture reduite + save_to_disk', text(r));
    r = await call('computer', { action: 'zoom', region: [300, 200, 460, 250], tabId: tab });
    check(!r.isError && (r.content || []).some(c => c.type === 'image'), 'zoom sur une zone');
    await call('computer', { action: 'scroll', scroll_direction: 'down', scroll_amount: 5, tabId: tab });
    check(Number(await js(tab, 'scrollY')) > 100, 'scroll vers le bas', await js(tab, 'scrollY'));
    const refBas = (/\[(ref_\d+)\]/.exec(text(await call('find', { query: 'Tout en bas de la page', tabId: tab }))) || [])[1];
    await call('computer', { action: 'scroll', scroll_direction: 'up', scroll_amount: 10, tabId: tab });
    r = await call('computer', { action: 'scroll_to', ref: refBas, tabId: tab });
    check(Number(await js(tab, 'scrollY')) > 2000, 'scroll_to amene l\'element a l\'ecran', text(r));
    await js(tab, 'scrollTo(0,0)');

    console.log('7. JavaScript, console, reseau');
    check((await js(tab, 'const a = await Promise.resolve(20); a + 22')) === '42', 'javascript_tool : await au premier niveau + derniere expression');
    r = await call('javascript_tool', { action: 'javascript_exec', text: 'throw new Error("boum")', tabId: tab });
    check(r.isError && /boum/.test(text(r)), 'javascript_tool : erreur rendue comme erreur');
    await call('navigate', { url: SITE, tabId: tab }); await sleep(500);
    r = await call('read_console_messages', { tabId: tab, pattern: 'kloni-test' });
    check(/demarrage kloni-test 42/.test(text(r)), 'console : message lu', text(r));
    r = await call('read_console_messages', { tabId: tab, pattern: '.', onlyErrors: true });
    check(/erreur-volontaire/.test(text(r)) && !/kloni-test/.test(text(r)), 'console : onlyErrors', text(r));
    r = await call('read_network_requests', { tabId: tab, urlPattern: '/api/data' });
    check(/GET 200/.test(text(r)) && /REDACTED/.test(text(r)) && !/SECRET123/.test(text(r)), 'reseau : requete vue, secret masque', text(r));

    console.log('8. Fichiers');
    const tf = path.join(DATA, 'piece.txt'); fs.writeFileSync(tf, 'bonjour piece jointe');
    const refF2 = (/\[(ref_\d+)\]/.exec(text(await call('find', { query: 'file upload', tabId: tab }))) || [])[1];
    r = await call('file_upload', { paths: [tf], ref: refF2, tabId: tab });
    check((await js(tab, 'document.title')) === 'fichiers:piece.txt:20', 'file_upload : fichier pose dans le champ', text(r) + ' / ' + (await js(tab, 'document.title')));
    r = await call('upload_image', { imageId: imgId, ref: refF2, filename: 'capture.jpg', tabId: tab });
    check(/^fichiers:capture\.jpg:\d{4,}$/.test(await js(tab, 'document.title')), 'upload_image : capture posee dans le champ', await js(tab, 'document.title'));
    r = await call('file_upload', { paths: ['/nexiste/pas.txt'], ref: refF2, tabId: tab });
    check(r.isError, 'TEMOIN fichier absent = erreur');

    console.log('9. Lots, GIF, fenetre, navigateurs');
    r = await call('browser_batch', { actions: [{ name: 'computer', input: { action: 'left_click', coordinate: [380, 225], tabId: tab } }, { name: 'computer', input: { action: 'screenshot', scale: 0.3, tabId: tab } }, { name: 'computer', input: { action: 'left_click', coordinate: [380, 225], tabId: 999999 } }, { name: 'computer', input: { action: 'left_click', coordinate: [380, 225], tabId: tab } }] });
    check(r.isError && (r.content || []).some(c => c.type === 'image') && /#3/.test(text(r)) && (await js(tab, 'document.getElementById("n").textContent')) === '1', 'browser_batch : sequence, image, arret a la 1re erreur', text(r));
    await call('gif_creator', { action: 'start_recording', tabId: tab });
    await call('computer', { action: 'screenshot', scale: 0.4, tabId: tab });
    await call('computer', { action: 'left_click', coordinate: [380, 225], tabId: tab });
    await call('computer', { action: 'scroll', scroll_direction: 'down', tabId: tab });
    await call('gif_creator', { action: 'stop_recording', tabId: tab });
    r = await call('gif_creator', { action: 'export', filename: 'essai.gif', tabId: tab });
    const gif = (/GIF : (\S+\.gif)/.exec(text(r)) || [])[1];
    check(gif && fs.existsSync(gif) && fs.readFileSync(gif).slice(0, 3).toString() === 'GIF' && /3 images/.test(text(r)), 'gif_creator : 3 images -> GIF', text(r));
    r = await call('resize_window', { width: 500, height: 700, tabId: tab });
    check(!r.isError && /emulation/.test(text(r)) && Number(await js(tab, 'innerWidth')) === 500, 'resize_window : taille de la PAGE emulee (500 px), la fenetre de l\'utilisateur ne bouge pas', text(r));
    r = await call('list_connected_browsers');
    const lb = JSON.parse(text(r));
    const lg = fs.readFileSync(path.join(DATA, 'kloni.log'), 'utf8').split('\n').filter(l => /chrome (liaison|relie|ancienne)/.test(l));
    check(lb.filter(x => x.connected).length === 1 && lb.find(x => x.connected).inUse, 'list_connected_browsers : 1 Chrome joignable, utilise', lg.join(' | ').slice(0, 600));
    r = await call('select_browser', { deviceId: lb[0].deviceId });
    check(!r.isError, 'select_browser');
    r = await call('tabs_create_mcp');
    const t2 = (/Nouvel onglet (\d+)/.exec(text(r)) || [])[1];
    check(t2 && JSON.parse(text(r).slice(text(r).indexOf('{'))).availableTabs.length === 2, 'tabs_create_mcp : 2e onglet dans le groupe');
    await call('navigate', { url: SITE + 'b', tabId: tab });
    r = await call('navigate', { url: 'back', tabId: tab });
    check(new RegExp('Onglet ' + tab + ' : ' + SITE.replace(/[./]/g, '\\$&') + '\\n').test(text(r)), 'navigate back (retour a la page de test, pas /b)', text(r));
    let t0n = Date.now(); r = await call('navigate', { url: SITE + 'lente', tabId: Number(t2) }); const dn = Date.now() - t0n;
    check(dn < 13000 && /Titre : Page lente/.test(text(r)) && /encore en chargement/.test(text(r)), 'navigate : page lisible rendue en ' + Math.round(dn / 100) / 10 + ' s malgre une image a 20 s (avant : 20 s)', text(r));
    r = await call('navigate', { url: 'data:text/html,<title>Donnees</title><p>ok</p>', tabId: Number(t2) });
    check(/Titre : Donnees/.test(text(r)), 'navigate vers une adresse data: (refusee par tabs.update, passee par DevTools)', text(r));
    r = await call('get_page_text', { tabId: Number(t2) });
    check(!r.isError && /ok/.test(text(r)), 'page data: LISIBLE (repli DevTools : Chrome refuse l\'injection dans une page heritee de l\'extension)', text(r));
    r = await call('tabs_close_mcp', { tabId: Number(t2) });
    check(!r.isError && JSON.parse(text(r).slice(text(r).indexOf('{'))).availableTabs.length === 1, 'tabs_close_mcp');
    r = await call('computer', { action: 'screenshot', tabId: 987654 });
    check(r.isError && /introuvable/.test(text(r)), 'TEMOIN onglet inexistant = erreur claire', text(r));
    r = await call('navigate', { url: 'chrome://settings', tabId: tab });
    const r2 = await call('computer', { action: 'screenshot', tabId: tab });
    check(r2.isError && /interdit|inaccessible|Impossible/i.test(text(r2)), 'TEMOIN page interne de Chrome = refus clair', text(r2));

    console.log('10. Fermeture de session, mise a jour automatique');
    const s2 = await api('/api/new', { engine: 'codex', title: 'Test fermeture' });
    const key2 = crypto.createHmac('sha256', secret).update(s2.id).digest('hex').slice(0, 40);
    const rs2 = await rpc(s2.id, key2, 'tools/call', { name: 'tabs_context_mcp', arguments: { createIfEmpty: true } });
    const tab2 = JSON.parse(rs2.body.result.content[0].text).availableTabs[0].tabId;
    const exists = async id => !/introuvable/.test(text(await call('javascript_tool', { action: 'javascript_exec', text: '1', tabId: id })));
    check(await exists(tab2), 'session 2 : son onglet existe');
    await api('/api/close', { id: s2.id }); await sleep(2500);
    check(!(await exists(tab2)), 'session fermee dans KloniDesk => son onglet Chrome est ferme');
    let pulled = false; for (let i = 0; i < 30 && !pulled; i++) { await sleep(1000); pulled = /0\.0\.2/.test(fs.readFileSync(path.join(GIT, 'A', 'manifest.json'), 'utf8')); }
    check(pulled && /avance de 1 commit\(s\), version [\d.]* -> 0\.0\.2/.test(fs.readFileSync(path.join(DATA, 'kloni.log'), 'utf8')), 'dossier de l\'extension avance tout seul (fetch + avance rapide) : 0.0.1 -> 0.0.2');
    console.log('11. Telechargements, connexion, Montrer, apercu, sites interdits, journal');
    r = await call('tabs_context_mcp', { createIfEmpty: true }); const tb = JSON.parse(text(r)).availableTabs[0].tabId;
    await call('navigate', { url: SITE, tabId: tb });
    await call('javascript_tool', { action: 'javascript_exec', text: 'location.href = "/fichier.txt"; 1', tabId: tb }); await sleep(2500);
    r = await call('downloads', { action: 'list' });
    const dl = (() => { try { return JSON.parse(text(r)).find(x => x.nom === 'facture-test.txt'); } catch (e) { return null; } })();
    check(dl && dl.etat === 'complete', 'downloads list : le fichier telecharge par la page est vu', text(r));
    r = await call('downloads', { action: 'get', id: dl ? dl.id : -1 });
    const fp = (/copie ici : (\S+facture-test\.txt)/.exec(text(r)) || [])[1];
    check(fp && fs.readFileSync(fp, 'utf8') === 'FACTURE 42 shekels', 'downloads get : le fichier arrive sur la machine KloniDesk, contenu exact', text(r));
    r = await call('navigate', { url: SITE + 'login', tabId: tb });
    check(/Page de CONNEXION/.test(text(r)) && /JAMAIS de mot de passe/.test(text(r)), 'page de connexion detectee : consigne au modele (jamais de mot de passe, attendre)', text(r));
    const lst = await listOnce(); const me = lst.find(x => x.id === s.id);
    check(me && me.ext && me.ext.tabId === tb && me.ext.login, 'pastille : la liste des sessions dit quelle page Chrome (et la connexion a faire)', JSON.stringify(me && me.ext));
    const shot = await fetch('http://127.0.0.1:' + PORT + '/api/ext/shot?id=' + s.id + '&t=' + TOKEN);
    check(shot.status === 200 && /jpeg/.test(shot.headers.get('content-type') || '') && (await shot.arrayBuffer()).byteLength > 1000, 'apercu en direct de la page de la session (/api/ext/shot)');
    const sh = await api('/api/ext/show', { id: s.id }); const dshow = JSON.parse(text(await call('_diag', { tabId: tb })));
    check(sh.ok && dshow.active === true, 'Montrer : l\'onglet passe devant', JSON.stringify(sh) + ' ' + JSON.stringify(dshow));
    await call('navigate', { url: 'http://interdit.test:' + WEBP + '/', tabId: tb });
    const bl = await api('/api/ext/blocked', { text: 'interdit.test\nhttps://www.exemple-banque.co.il/compte' });
    check(bl.list.includes('interdit.test') && bl.list.includes('www.exemple-banque.co.il'), 'liste des sites interdits enregistree (adresse nettoyee)', JSON.stringify(bl));
    await sleep(1500);
    r = await call('get_page_text', { tabId: tb });
    check(r.isError && /Site interdit/.test(text(r)), 'onglet deja SUR un site interdit : plus aucune action', text(r));
    r = await call('navigate', { url: SITE, tabId: tb });
    check(!r.isError, 'on peut quand meme le faire partir du site interdit', text(r));
    r = await call('navigate', { url: 'http://interdit.test:' + WEBP + '/', tabId: tb });
    check(r.isError && /Site interdit/.test(text(r)), 'navigate vers un site interdit : refuse', text(r));
    r = await call('navigate', { url: SITE + 'redir', tabId: tb });
    check(r.isError && /redirection/.test(text(r)) && !/interdit\.test/.test(await js(tb, 'location.href')), 'redirection vers un site interdit : refusee, onglet ramene a vide', text(r));
    await api('/api/ext/blocked', { text: '' });
    { // journal des actions, lu dans la fenetre de l'extension
      const t = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?chrome-extension://dfllllblmaaialjfpidgemjfajjmihdo/popup.html', { method: 'PUT' })).json();
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; });
      await sleep(1500);
      const v = await new Promise(ok => { ws.onmessage = m => { const o = JSON.parse(m.data); if (o.id === 1) ok(o.result && o.result.result && o.result.result.value); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: '[document.querySelectorAll("#journal li").length, document.querySelector("#journal").textContent.slice(0, 400)]', returnByValue: true } })); });
      ws.close(); await fetch('http://127.0.0.1:' + CDP + '/json/close/' + t.id);
      check(v && v[0] >= 10 && /navigate/.test(v[1]) && /Site interdit/.test(v[1]), 'journal des actions dans le bouton de l\'extension (' + (v && v[0]) + ' lignes, refus compris)', JSON.stringify(v));
    }
    console.log('12. Memoire des sites, banques permises');
    { const d0 = await api('/api/ext/blocked', { reset: true }); check(d0.list.length === 0 && d0.custom === false, 'AUCUN site interdit par defaut (decision de l\'utilisateur, 08/12)', JSON.stringify(d0.list)); }
    r = await call('site_notes', { action: 'add', site: SITE + 'page', section: 'connexion', text: 'Connexion par le bouton Google en haut a droite, compte principal (jamais de mot de passe ici).' });
    check(!r.isError && /enregistree/.test(text(r)), 'site_notes add : note enregistree', text(r));
    r = await call('site_notes', { action: 'add', site: '127.0.0.1', section: 'piege', text: 'mot de passe: hunter22' });
    check(r.isError && /mot de passe/.test(text(r)), 'TEMOIN site_notes refuse un secret (mot de passe)', text(r));
    r = await call('site_notes', { action: 'add', site: '127.0.0.1', section: 'piege', text: 'numero de carte 4580 1234 5678 9012 pour payer' });
    check(r.isError, 'TEMOIN site_notes refuse un numero de carte', text(r));
    r = await call('site_notes', { action: 'add', site: 'https://www.exemple-banque.co.il/compte', section: 'telechargement', text: 'Releves : menu Comptes > Releves > PDF, le bouton n apparait qu apres 2 s.' });
    const nf = path.join(DATA, 'sites', 'exemple-banque.co.il.md');
    check(fs.existsSync(nf) && /## Telechargements\n- \(\d{4}-\d\d-\d\d, [^)]*\) Releves/.test(fs.readFileSync(nf, 'utf8')), 'fichier du site (www. retire), section et date', fs.existsSync(nf) ? fs.readFileSync(nf, 'utf8') : 'absent');
    r = await call('site_notes', { action: 'read', site: 'app.exemple-banque.co.il' });
    check(/Releves : menu Comptes/.test(text(r)), 'site_notes read : un sous-domaine lit les notes du domaine', text(r));
    r = await call('site_notes', { action: 'list' });
    check(/2 site\(s\)/.test(text(r)) && /exemple-banque\.co\.il/.test(text(r)), 'site_notes list', text(r));
    r = await call('navigate', { url: SITE, tabId: tab });
    check(/📒 Notes KloniDesk sur 127\.0\.0\.1/.test(text(r)) && /bouton Google/.test(text(r)), 'navigate montre tout seul les notes du site', text(r));
    r = await call('navigate', { url: SITE + 'b', tabId: tab });
    check(!/📒/.test(text(r)), 'notes pas repetees a chaque navigation (1 fois / 30 min)', text(r));
    console.log('13. Recettes rejouables');
    r = await call('site_recipe', { action: 'save', site: SITE, name: 'Commande test', description: 'valider, chercher, telecharger la facture', steps: [
      { name: 'navigate', input: { url: SITE } }, { name: 'wait_for', input: { text: 'Bonjour Kloni', timeout: 10 } },
      { name: 'click_text', input: { query: 'Valider la commande' } }, { name: 'type_into', input: { query: 'Chercher un produit', text: '{{produit}}' } },
      { name: 'navigate', input: { url: SITE + 'fichier.txt' } }, { name: 'save_download' } ] });
    check(!r.isError && /enregistree/.test(text(r)), 'site_recipe save', text(r));
    const rf = path.join(DATA, 'sites', '127.0.0.1.recettes.json');
    check(fs.existsSync(rf) && JSON.parse(fs.readFileSync(rf, 'utf8')).recettes['commande-test'].steps.length === 6, 'recette stockee (nom normalise, sans tabId)');
    r = await call('site_recipe', { action: 'run', site: '127.0.0.1', name: 'commande-test', params: { produit: 'chaussures' } });
    const rtab = JSON.parse(text(await call('tabs_context_mcp', {})).slice(0)).availableTabs[0].tabId;
    const recFile = (/fichier\(s\) : (\/\S*?facture-test(?: \(\d+\))?\.txt)/.exec(text(r)) || [])[1]; // 2e telechargement : Chrome nomme « facture-test (1).txt »
    check(!r.isError && recFile && fs.readFileSync(recFile, 'utf8') === 'FACTURE 42 shekels', 'site_recipe run : 6 etapes rejouees par KloniDesk, facture recuperee', text(r).slice(-400));
    check((await js(rtab, 'document.getElementById("q").value')) === 'chaussures', 'recette : parametre {{produit}} tape dans le bon champ', await js(rtab, 'document.getElementById("q").value'));
    r = await call('site_recipe', { action: 'save', site: SITE, name: 'cassee', steps: [{ name: 'navigate', input: { url: SITE } }, { name: 'wait_for', input: { text: 'texte-qui-n-existe-pas', timeout: 2 } }] });
    r = await call('site_recipe', { action: 'run', site: SITE, name: 'cassee' });
    check(r.isError && /#2 wait_for ECHEC/.test(text(r)), 'TEMOIN recette cassee : arret a l etape 2, dit laquelle', text(r));
    r = await call('site_recipe', { action: 'list', site: SITE });
    check(/commande-test.*1 rejeux, dernier OK/.test(text(r)) && /cassee.*dernier ECHEC : .* etape 2/.test(text(r)), 'site_recipe list : rejeux, dernier OK / dernier ECHEC', text(r));
    r = await call('site_recipe', { action: 'save', site: SITE, name: 'secret', steps: [{ name: 'type_into', input: { query: 'mot de passe', text: 'password: hunter22' } }] });
    check(r.isError && /secret/.test(text(r)), 'TEMOIN recette avec un mot de passe refusee', text(r));
    r = await call('site_recipe', { action: 'save', site: SITE, name: 'mauvais-outil', steps: [{ name: 'tabs_close_mcp', input: {} }] });
    check(r.isError && /non permis/.test(text(r)), 'TEMOIN outil non permis dans une recette', text(r));
    { const s9 = await api('/api/new', { engine: 'codex', title: 'Autre session' }); const k9 = crypto.createHmac('sha256', secret).update(s9.id).digest('hex').slice(0, 40);
      const nav = await rpc(s9.id, k9, 'tools/call', { name: 'navigate', arguments: { url: SITE } });
      check(/Recettes rejouables ici \(site_recipe run\) : .*commande-test/.test(JSON.stringify(nav.body)), 'une AUTRE session voit les recettes du site des son arrivee', JSON.stringify(nav.body).slice(0, 400)); }
    console.log('15. Recette reparee, onglet confie par l utilisateur');
    r = await call('site_recipe', { action: 'run', site: SITE, name: 'cassee' });
    check(r.isError && /RECETTE CASSEE a l'etape 2/.test(text(r)) && (r.content || []).some(c => c.type === 'image'), 'recette cassee : etape, page, capture et marche a suivre rendues', text(r).slice(-350));
    r = await call('site_recipe', { action: 'list', site: SITE });
    check(/cassee.*A REPARER/.test(text(r)), 'recette cassee marquee « A REPARER » dans la liste', text(r));
    r = await call('site_recipe', { action: 'save', site: SITE, name: 'cassee', steps: [{ name: 'navigate', input: { url: SITE } }, { name: 'wait_for', input: { text: 'Bonjour Kloni', timeout: 5 } }] });
    r = await call('site_recipe', { action: 'run', site: SITE, name: 'cassee' });
    check(!r.isError, 'recette REPAREE (re-enregistree) : rejeu OK', text(r).slice(-200));
    r = await call('site_recipe', { action: 'list', site: SITE });
    check(/cassee.*reparee/.test(text(r)) && !/cassee.*A REPARER/.test(text(r)), 'liste : « reparee », plus « A REPARER »', text(r));
    r = await call('site_recipe', { action: 'restore', site: SITE, name: 'cassee' });
    check(!r.isError && /precedente remise \(2 etapes\)/.test(text(r)), 'restore : la version d avant revient (2 etapes), l autre gardee', text(r));
    await call('site_recipe', { action: 'restore', site: SITE, name: 'cassee' });
    const popupEval = async expr => {
      const t = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?chrome-extension://dfllllblmaaialjfpidgemjfajjmihdo/popup.html', { method: 'PUT' })).json();
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; }); await sleep(1200);
      const v = await new Promise(ok => { ws.onmessage = m => { const o = JSON.parse(m.data); if (o.id === 1) ok(o.result && o.result.result ? (o.result.result.value !== undefined ? o.result.result.value : (o.result.exceptionDetails || {}).text) : null); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
      ws.close(); await fetch('http://127.0.0.1:' + CDP + '/json/close/' + t.id); return v;
    };
    const lentId = await popupEval('(async () => { const t = await chrome.tabs.create({ url: ' + JSON.stringify(SITE + 'b') + ', active: false }); await new Promise(r => setTimeout(r, 1500)); return t.id; })()');
    const sl = await popupEval('chrome.runtime.sendMessage({ op: "sessions_list" })');
    check(sl && sl.ok && JSON.stringify(sl.servers).includes(s.id), 'popup : la liste des sessions du KloniDesk relie arrive', JSON.stringify(sl).slice(0, 200));
    const ld = await popupEval('chrome.runtime.sendMessage({ op: "lend", srv: ' + JSON.stringify('http://127.0.0.1:' + PORT) + ', sid: ' + JSON.stringify(s.id) + ', tabId: ' + lentId + ', text: "lis la page" })');
    check(ld && ld.ok, 'onglet confie a la session (popup -> serveur -> extension)', JSON.stringify(ld));
    r = await call('tabs_context_mcp', {});
    const lt = JSON.parse(text(r)).availableTabs.find(x => x.lent);
    check(lt && lt.tabId === lentId, 'tabs_context_mcp : l onglet confie figure, marque lent:true', text(r));
    r = await call('get_page_text', { tabId: lentId });
    check(!r.isError && /Titre : Page B/.test(text(r)), 'la session lit l onglet confie', text(r));
    const lst2 = await listOnce(); const me2 = lst2.find(x => x.id === s.id);
    check(me2 && me2.ext && me2.ext.tabId === lentId, 'pastille : la session pointe sur l onglet confie', JSON.stringify(me2 && me2.ext));
    r = await call('tabs_close_mcp', { tabId: lentId });
    const still = await popupEval('chrome.tabs.get(' + lentId + ').then(t => t.url, () => "ferme")');
    check(/rendu a l'utilisateur/.test(text(r)) && /\/b$/.test(String(still)), 'tabs_close_mcp : l onglet confie est RENDU, jamais ferme', text(r) + ' / ' + still);
    await popupEval('chrome.tabs.remove(' + lentId + ').then(() => 1, () => 0)');
    console.log('16. Brain : recettes confinees, mot de passe, telechargements de la session');
    r = await call('site_recipe', { action: 'save', site: SITE, name: 'avec-js', steps: [{ name: 'javascript_tool', input: { action: 'javascript_exec', text: '1' } }] });
    check(r.isError && /non permis/.test(text(r)), 'TEMOIN recette avec javascript_tool refusee (jamais de code libre rejoue sans le modele)', text(r));
    r = await call('site_recipe', { action: 'save', site: SITE, name: 'ailleurs', steps: [{ name: 'navigate', input: { url: SITE } }, { name: 'navigate', input: { url: 'http://interdit.test:' + WEBP + '/' } }] });
    r = await call('site_recipe', { action: 'run', site: SITE, name: 'ailleurs' });
    check(r.isError && /REFUSE : une recette n'agit que sur son site/.test(text(r)) && /#2 navigate/.test(text(r)), 'TEMOIN recette qui sort de son site : etape 2 refusee', text(r).slice(-300));
    // Brain 2 (Google) : about:blank peut porter un formulaire d'un autre site -> une recette n'y remplit ni n'y clique rien
    await call('site_recipe', { action: 'save', site: SITE, name: 'sur-blank', steps: [{ name: 'type_into', input: { query: 'champ', text: 'x' } }] });
    await call('navigate', { url: 'about:blank' });
    r = await call('site_recipe', { action: 'run', site: SITE, name: 'sur-blank' });
    check(r.isError && /REFUSE : une recette n'agit que sur son site/.test(text(r)) && /about:blank/.test(text(r)), 'TEMOIN recette : type_into sur about:blank REFUSE', text(r).slice(-300));
    for (const [nm, url] of [['schema-data', 'data:text/html,<p>x</p>'], ['schema-file', 'file:///etc/hosts'], ['http-etranger', 'http://interdit.test:' + WEBP + '/']]) {
      await call('site_recipe', { action: 'save', site: 'exemple.fr', name: 'fc-' + nm, steps: [{ name: 'navigate', input: { url } }] });
      r = await call('site_recipe', { action: 'run', site: 'exemple.fr', name: 'fc-' + nm });
      check(r.isError && /REFUSE/.test(text(r)), 'FAIL-CLOSED : une recette ne navigue pas vers ' + nm + ' (jamais « hote vide = tout va bien »)', text(r).slice(-200));
    }
    { const src = fs.readFileSync(path.join(ROOT, 'src', '47-extension-chrome.js'), 'utf8');
      const bd = eval('(function(){' + src.slice(src.indexOf('const PRIVATE_SUFFIX'), src.indexOf('function pageOfSite')) + ' return baseDomain; })()');
      check(bd('a.github.io') !== bd('b.github.io') && bd('x.y.co.il') === 'y.co.il' && bd('app.exemple.fr') === 'exemple.fr' && bd('www.leumi.co.il') === 'leumi.co.il', 'baseDomain : a.github.io != b.github.io, co.il traite', [bd('a.github.io'), bd('b.github.io'), bd('x.y.co.il')].join(' ')); }
    await call('navigate', { url: SITE + 'login', tabId: tab });
    const lrd = text(await call('read_page', { tabId: tab, filter: 'interactive' }));
    const refPw = (/textbox[^\n]*\[(ref_\d+)\][^\n]*type="password"/.exec(lrd) || /\[(ref_\d+)\][^\n]*type="password"/.exec(lrd) || [])[1];
    check(!!refPw, 'champ mot de passe repere dans la page de connexion', lrd.slice(0, 300));
    await call('computer', { action: 'left_click', ref: refPw, tabId: tab });
    r = await call('computer', { action: 'type', text: 'hunter22', tabId: tab });
    check(r.isError && /mot de passe ou un code/.test(text(r)) && (await js(tab, 'document.querySelector("input[type=password]").value')) === '', 'TEMOIN : taper dans un champ mot de passe est REFUSE (rien n est ecrit)', text(r));
    r = await call('form_input', { ref: refPw, value: 'hunter22', tabId: tab });
    check(r.isError && /mot de passe/.test(text(r)) && (await js(tab, 'document.querySelector("input[type=password]").value')) === '', 'TEMOIN : form_input sur un mot de passe REFUSE', text(r));
    await call('computer', { action: 'left_click', coordinate: [20, 20], tabId: tab });
    await js(tab, 'document.querySelector("input[name=u]").focus()');
    r = await call('computer', { action: 'type', text: 'identifiant', tabId: tab });
    check(!r.isError && (await js(tab, 'document.querySelector("input[name=u]").value')) === 'identifiant', 'un champ normal se remplit toujours', text(r));
    r = await call('computer', { action: 'key', text: 'a', tabId: tab });   // le champ actif est encore « u » : normal
    await call('computer', { action: 'left_click', ref: refPw, tabId: tab });
    r = await call('computer', { action: 'key', text: 'b', tabId: tab });
    check(r.isError && /mot de passe/.test(text(r)) && (await js(tab, 'document.querySelector("input[type=password]").value')) === '', 'TEMOIN : une TOUCHE imprimable dans un mot de passe est refusee', text(r));
    r = await call('computer', { action: 'key', text: 'Tab', tabId: tab });
    check(!r.isError, 'Tab / Entree restent permis dans un mot de passe (navigation, pas de saisie)', text(r));
    // Brain 2 (10/12) : « Tab 7 7 7 » depuis le champ normal amenait le curseur dans le mot de passe APRES un controle unique
    await js(tab, 'document.querySelector("input[name=u]").focus()');
    r = await call('computer', { action: 'key', text: 'Tab 7 7 7', tabId: tab });
    check(r.isError && (await js(tab, 'document.querySelector("input[type=password]").value')) === '', 'TEMOIN : Tab puis chiffres = rien n arrive dans le mot de passe (controle a chaque touche)', text(r));
    await call('navigate', { url: SITE + 'frames', tabId: tab });
    await js(tab, 'document.getElementById("f").focus(); 1');
    r = await call('computer', { action: 'type', text: 'x', tabId: tab });
    check(!r.isError, 'cadre d un autre site (meme une page de connexion) : la saisie n est PLUS bloquee (decision de l utilisateur 10/12 : « ca me soule »)', text(r));
    // regression 10/12 : un CHAT de support (cadre d'un autre site) doit recevoir du texte (la regle « tout cadre etranger » bloquait la conversation avec le support Google)
    await call('navigate', { url: SITE + 'framechat', tabId: tab });
    await js(tab, 'document.getElementById("f").focus(); 1');
    r = await call('computer', { action: 'type', text: 'bonjour support', tabId: tab });
    check(!r.isError, 'REGRESSION : taper dans le chat d un AUTRE site (cadre sans mot connexion/paiement) est PERMIS', text(r));
    // Brain 2 (10/12, relecteur Google) : verification depuis le monde ISOLE de l'extension
    await call('navigate', { url: SITE + 'framechat2', tabId: tab }); await sleep(800);
    await call('computer', { action: 'left_click', coordinate: [150, 50], tabId: tab }); // vrai clic : Chrome refuse le focus par script dans un cadre d'un autre site
    r = await call('computer', { action: 'type', text: 'question support', tabId: tab });
    check(!r.isError, 'curseur DANS le chat (textarea) d un autre site : saisie PERMISE', text(r));
    await call('navigate', { url: SITE + 'framepw', tabId: tab }); await sleep(800);
    await call('computer', { action: 'left_click', coordinate: [150, 50], tabId: tab });
    r = await call('computer', { action: 'type', text: 'hunter2', tabId: tab });
    check(r.isError && /mot de passe/.test(text(r)), 'TEMOIN : curseur dans un MOT DE PASSE d un cadre d un autre site (connexion integree) = REFUSE', text(r));
    for (const [pg, what] of [['framesbx', 'cadre sandbox (srcdoc, origine opaque)'], ['frameobj', 'balise <object> d un autre site']]) {
      await call('navigate', { url: SITE + pg, tabId: tab }); await sleep(800);
      await call('computer', { action: 'left_click', coordinate: [150, 50], tabId: tab });
      r = await call('computer', { action: 'type', text: 'hunter2', tabId: tab });
      check(r.isError, 'TEMOIN : mot de passe dans un ' + what + ' = REFUSE', text(r));
      r = await call('computer', { action: 'key', text: 'ctrl+v', tabId: tab });
      check(r.isError, 'TEMOIN : COLLER (ctrl+v) dans un mot de passe (' + what + ') = REFUSE', text(r));
    }
    await call('navigate', { url: SITE + 'eyepw', tabId: tab }); await sleep(300);
    r = await call('computer', { action: 'type', text: 'hunter2', tabId: tab });
    check(r.isError && (await js(tab, 'document.getElementById("p").value')) === '', 'TEMOIN : mot de passe devoile par l oeil (type=text, autocomplete=current-password) = REFUSE', text(r));
    await call('navigate', { url: SITE + 'closedshadow', tabId: tab }); await sleep(300);
    r = await call('computer', { action: 'type', text: 'hunter2', tabId: tab });
    check(r.isError && (await js(tab, 'window.__pw.value')) === '', 'TEMOIN : mot de passe dans un Shadow DOM FERME = REFUSE', text(r));
    await call('navigate', { url: SITE + 'liar', tabId: tab }); await sleep(300);
    r = await call('computer', { action: 'type', text: 'hunter2', tabId: tab });
    check(r.isError && (await js(tab, 'document.getElementById("p").value')) === '', 'TEMOIN : page qui TRUQUE activeElement = mot de passe quand meme REFUSE', text(r));
    await call('navigate', { url: SITE + 'frames', tabId: tab });
    await js(tab, 'document.getElementById("f").focus(); 1');
    await js(tab, 'document.getElementById("ok").focus(); 1');
    r = await call('computer', { action: 'type', text: 'bonjour', tabId: tab });
    check(!r.isError && (await js(tab, 'document.getElementById("ok").value')) === 'bonjour', 'hors cadre etranger la saisie reste possible', text(r));
    // recette existante MODIFIEE -> alerte visible dans la session
    await call('site_recipe', { action: 'save', site: SITE, name: 'cassee', steps: [{ name: 'navigate', input: { url: SITE } }, { name: 'wait_for', input: { text: 'autre texte', timeout: 2 } }] });
    { const ac = new AbortController(); setTimeout(() => ac.abort(), 3500); let raw = '';
      try { const rr = await fetch('http://127.0.0.1:' + PORT + '/api/events?id=' + s.id + '&full=1&t=' + TOKEN, { signal: ac.signal }); const rd = rr.body.getReader(), dec = new TextDecoder(); for (;;) { const { value, done: d } = await rd.read(); if (d) break; raw += dec.decode(value); } } catch (e) { /* fin */ }
      check(/MODIFIEE par la session/.test(raw), 'recette existante modifiee : note d alerte visible dans la session', raw.slice(-200)); }
    { const s5 = await api('/api/new', { engine: 'codex', title: 'Autre session' }); const k5 = crypto.createHmac('sha256', secret).update(s5.id).digest('hex').slice(0, 40);
      const g = await rpc(s5.id, k5, 'tools/call', { name: 'downloads', arguments: { action: 'get', id: dl ? dl.id : 1 } });
      check(g.body.result.isError && /avant le debut de la session/.test(JSON.stringify(g.body.result)), 'TEMOIN : une session NEUVE ne relit pas un telechargement d avant elle', JSON.stringify(g.body.result).slice(0, 300)); }
    console.log('14. Canal de l\'extension');
    const pr = await fetch('http://127.0.0.1:' + PORT + '/api/ext/poll', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kloni-Ext': 'ab'.repeat(32), Origin: 'chrome-extension://' + 'a'.repeat(32) }, body: '{}' });
    check(pr.status === 401, 'TEMOIN mauvaise cle d\'extension refusee (401)', pr.status);
    const pr2 = await fetch('http://127.0.0.1:' + PORT + '/api/ext/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    check(pr2.status === 403, 'TEMOIN liaison sans le jeton de la page refusee (403)', pr2.status);
  } catch (e) { fails++; console.log('  ECHEC exception : ' + (e.stack || e.message)); }
  finally {
    try { ch && ch.kill(); } catch (e) { /* rien */ }
    try { srv && srv.kill(); } catch (e) { /* rien */ }
    web.close();
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); if (prof) fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* rien */ } }, 300);
  }
  console.log('\n' + (fails ? 'ECHEC : ' + fails + ' probleme(s), ' + passes + ' ok' : 'OK : ' + passes + ' controles'));
  setTimeout(() => process.exit(fails ? 1 : 0), 600);
})();
