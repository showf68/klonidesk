// Test PAYANT (petit : Haiku + 1 tour Codex + 1 tour Google, ~0,01 $) : les 3 moteurs lances PAR KLONIDESK pilotent Chrome par
// l'extension KloniDesk Chrome (06/12/2026). Serveur isole + Chromium sans ecran avec l'extension + page au mot secret.
// Verifie le CHEMIN REEL de lancement (02-sessions.js, 12-codex.js, 44-comptes-google.js) : arguments, et reponse = mot secret
// (impossible a deviner : il n'existe que dans la page). Comptes : ceux de cette machine (Claude, Codex) ; Google copie dans le
// dossier isole puis efface.
// Usage : node test/extension-moteurs.js [claude] [codex] [agy]   (defaut : les trois)
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
// l'extension vit dans le depot EXTENSIONS (dossier klonidesk-chrome), a cote de SOFTWARES ; KLONI_EXT_DIR passe devant
const EXT_DIR = process.env.KLONI_EXT_DIR || [path.join(ROOT, 'extension'), path.join(ROOT, '..', '..', 'EXTENSIONS', 'klonidesk-chrome')].find(d => fs.existsSync(path.join(d, 'manifest.json'))) || path.join(ROOT, '..', '..', 'EXTENSIONS', 'klonidesk-chrome'); // depot public : extension/ a la racine
if (!fs.existsSync(path.join(EXT_DIR, 'manifest.json'))) { console.error('extension introuvable : ' + EXT_DIR + ' (KLONI_EXT_DIR=...)'); process.exit(2); }
const REAL = process.env.KLONIDESK_DATA_REAL || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'KloniDesk') : path.join(os.homedir(), '.local', 'share', 'klonidesk'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: true, chromeEngine: 'kloni', recap: false }));
const want = process.argv.slice(2).length ? process.argv.slice(2) : ['claude', 'codex', 'agy'];
if (want.includes('agy')) { // comptes Google : copie (jetons) dans le dossier isole, effacee a la fin
  try { fs.copyFileSync(path.join(REAL, 'google-accounts.json'), path.join(DATA, 'google-accounts.json')); for (const h of fs.readdirSync(path.join(REAL, 'google-homes'))) for (const sub of [['.gemini', 'antigravity-cli'], ['.gemini', 'config']]) { // jetons + config seulement (pas l'historique : ~350 Mo)
    const from = path.join(REAL, 'google-homes', h, ...sub), to = path.join(DATA, 'google-homes', h, ...sub);
    if (!fs.existsSync(from)) continue; fs.mkdirSync(to, { recursive: true, mode: 0o700 });
    for (const f of fs.readdirSync(from)) { const ff = path.join(from, f); try { if (fs.lstatSync(ff).isFile() && /oauth-token|\.json$/.test(f)) fs.copyFileSync(ff, path.join(to, f)); } catch (e) { /* lien casse, journal */ } }
  } } catch (e) { console.log('pas de compte Google : ' + e.message); }
}
const PORT = 45000 + Math.floor(Math.random() * 900), WEBP = 46000 + Math.floor(Math.random() * 900);
const WORD = 'prune-' + Math.random().toString(36).slice(2, 8);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fails = 0;
const check = (ok, what, detail) => { if (!ok) fails++; console.log((ok ? '  ok   ' : '  ECHEC ') + what + (!ok && detail ? ' -> ' + String(detail).slice(0, 500) : '')); };
const web = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end('<title>Banc</title><h1>Mot secret : ' + WORD + '</h1>'); });
// /api/list est un FLUX (SSE) : premier message seulement, puis on coupe
async function listOnce() {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000);
  try {
    const r = await fetch('http://127.0.0.1:' + PORT + '/api/list?t=' + TOKEN, { signal: ac.signal }); const rd = r.body.getReader(), dec = new TextDecoder(); let b = '';
    for (;;) { const { value, done } = await rd.read(); if (done) break; b += dec.decode(value); const i = b.indexOf('\n\n'); if (i > 0) { ac.abort(); const l = b.slice(0, i).replace(/^data: /, ''); const j = JSON.parse(l); return Array.isArray(j) ? j : (j.list || j.sessions || []); } }
  } catch (e) { /* coupe */ } finally { clearTimeout(t); }
  return [];
}
const api = async (p, b) => (await fetch('http://127.0.0.1:' + PORT + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: b ? JSON.stringify(b) : undefined })).json();

(async () => {
  let srv, ch, prof;
  try {
    await new Promise(ok => web.listen(WEBP, '127.0.0.1', ok));
    srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off' }), stdio: 'ignore' });
    for (let i = 0; i < 80 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* pas encore */ } }
    prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-'));
    const CDPM = 9400 + Math.floor(Math.random() * 400);
    ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDPM, '--user-data-dir=' + prof, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--load-extension=' + EXT_DIR, 'about:blank']);
    // Brain 10/12 : un NOUVEAU serveur exige l'accord (notification) : on pose l'autorisation par la page de l'extension, puis on ouvre KloniDesk
    for (let i = 0; i < 60; i++) { try { await fetch('http://127.0.0.1:' + CDPM + '/json/version'); break; } catch (e) { await sleep(500); } }
    await sleep(1500);
    { let t = null; for (let i = 0; i < 40 && !t; i++) { await sleep(500); try { t = await (await fetch('http://127.0.0.1:' + CDPM + '/json/new?chrome-extension://dfllllblmaaialjfpidgemjfajjmihdo/popup.html', { method: 'PUT' })).json(); if (!t || !t.webSocketDebuggerUrl) t = null; } catch (e) { t = null; } }
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; }); await sleep(800);
      await new Promise(ok => { ws.onmessage = m => { if (JSON.parse(m.data).id === 1) ok(); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'chrome.storage.local.set({ trustedOrigins: [' + JSON.stringify('http://127.0.0.1:' + PORT) + '] })', awaitPromise: true, returnByValue: true } })); });
      ws.close(); await fetch('http://127.0.0.1:' + CDPM + '/json/close/' + t.id);
      const pg = (await (await fetch('http://127.0.0.1:' + CDPM + '/json/list')).json()).find(x => x.type === 'page' && x.url === 'about:blank');
      const w0 = new WebSocket(pg.webSocketDebuggerUrl); await new Promise(ok => { w0.onopen = ok; }); w0.send(JSON.stringify({ id: 1, method: 'Page.navigate', params: { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN } })); await sleep(1500); w0.close(); }
    let ok = false; for (let i = 0; i < 90 && !ok; i++) { await sleep(1000); const st = await api('/api/ext/status').catch(() => null); ok = !!(st && st.browsers.some(b => b.connected)); }
    check(ok, 'extension reliee');
    const prompt = 'Test automatique. Avec les outils navigateur mcp__chrome__ (serveur MCP « chrome ») : tabs_context_mcp avec createIfEmpty true, puis navigate vers http://127.0.0.1:' + WEBP + '/ dans cet onglet, puis get_page_text, puis tabs_close_mcp. Reponds UNIQUEMENT le mot secret affiche sur la page.';
    const sess = {};
    for (const e of want) {
      const body = e === 'claude' ? { model: 'claude-haiku-5-5', title: 'Banc claude' } : e === 'codex' ? { engine: 'codex', title: 'Banc codex' } : { engine: 'agy', model: 'gemini-4-neon-high', title: 'Banc agy' };
      const s = await api('/api/new', body);
      if (!s.id) { check(false, e + ' : session non creee', JSON.stringify(s)); continue; }
      sess[e] = s.id;
      const r = await api('/api/send', { id: s.id, text: prompt });
      check(!r.error, e + ' : message envoye', JSON.stringify(r));
    }
    // fin des tours (7 min max : un demarrage Codex a deja pris 4 min 30 quand OpenAI ramait, 06/12), puis reponse = texte final de la session
    const t0 = Date.now();
    const done = new Set();
    while (done.size < Object.keys(sess).length && Date.now() - t0 < 420000) {
      await sleep(3000);
      const list = await listOnce();
      for (const [e, id] of Object.entries(sess)) { const x = list.find(y => y.id === id); if (x && x.status === 'idle' && Date.now() - t0 > 8000) done.add(e); }
    }
    const logTxt = fs.readFileSync(path.join(DATA, 'kloni.log'), 'utf8');
    for (const [e, id] of Object.entries(sess)) {
      // evenements de la session (flux SSE rejoue : historique + tampon), 4 s ; on garde les TEXTES du modele et les outils appeles
      let raw = ''; const ac = new AbortController(); setTimeout(() => ac.abort(), 4000);
      try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/events?id=' + id + '&full=1&t=' + TOKEN, { signal: ac.signal }); const rd = r.body.getReader(); const dec = new TextDecoder(); for (;;) { const { value, done: d } = await rd.read(); if (d) break; raw += dec.decode(value); } } catch (er) { /* fin des 4 s */ }
      const said = [], tools = [];
      for (const l of raw.split('\n')) { if (!l.startsWith('data: ')) continue; let o; try { o = JSON.parse(l.slice(6)); } catch (er) { continue; }
        if (o.type === 'assistant' && o.message) for (const c of o.message.content || []) { if (c.type === 'text') said.push(c.text); if (c.type === 'tool_use') tools.push(c.name); }
        if (o.type === 'result' && typeof o.result === 'string') said.push(o.result); }
      const txt = said.join('\n');
      // noms selon le moteur : Claude mcp__chrome__navigate, Codex mcp__chrome__navigate (12-codex.js), agy call_mcp_tool
      check(tools.some(n => /chrome__(navigate|get_page_text)|^(navigate|get_page_text|call_mcp_tool)$/.test(n)), e + ' : outils navigateur appeles (' + [...new Set(tools)].join(', ') + ')', raw.slice(0, 300));
      check(done.has(e), e + ' : tour termine');
      check(txt.includes(WORD), e + ' : reponse = mot secret de la page (' + WORD + ')', txt.slice(-400));
    }
    // la ligne « spawn » s'etend sur plusieurs lignes (la consigne ajoutee contient des retours a la ligne) : bloc jusqu'a la ligne datee suivante
    const sp = sess.claude ? logTxt.indexOf(' spawn ' + sess.claude) : -1;
    const spawnLine = sp < 0 ? '' : logTxt.slice(sp, (logTxt.slice(sp + 1).search(/\n\d{4}-\d\d-\d\dT/) + sp + 1) || undefined);
    if (sess.claude) check(spawnLine && /--mcp-config \S*mcp-chrome\S*\.json/.test(spawnLine) && !/ --chrome /.test(spawnLine), 'claude : lance avec NOS outils (--mcp-config mcp-chrome) et SANS --chrome', spawnLine);
    check(!/Bearer [0-9a-f]{40}/.test(logTxt), 'aucune cle de session dans le journal');
  } catch (e) { fails++; console.log('  ECHEC exception : ' + (e.stack || e.message)); }
  finally {
    try { ch && ch.kill(); } catch (e) { /* rien */ }
    try { srv && srv.kill(); } catch (e) { /* rien */ }
    web.close();
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); if (prof) fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* rien */ } }, 300);
  }
  console.log('\n' + (fails ? 'ECHEC : ' + fails + ' probleme(s)' : 'OK'));
  setTimeout(() => process.exit(fails ? 1 : 0), 600);
})();
