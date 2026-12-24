// Test de bout en bout du bouton Gmail -> KloniDesk (08/12/2026) :
// 1. Routes serveur /api/ext/models et /api/ext/mail-launch (temoins 401/400, creation reelle de sessions, garde askFirst).
// 2. Vrai Chromium headless avec maquette Gmail + boutons Vmail Plus + script gmail-kd.js :
//    placement sans conflit avec orderedSib / placeExpandButton, clic normal, Ctrl+clic panneau, Shift+clic memoriser seul, retour liste.
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const GMAIL_JS_PATH = [path.join(ROOT, 'extension', 'gmail-kd.js')].find(p => fs.existsSync(p)); // 22/12 : exemplaire UNIQUE = extension/ de ce depot
const SW_JS_PATH = [path.join(ROOT, 'extension', 'sw.js')].find(p => fs.existsSync(p));
if (!GMAIL_JS_PATH || !SW_JS_PATH) { console.error('gmail-kd.js ou sw.js introuvable'); process.exit(2); }
const GMAIL_JS = fs.readFileSync(GMAIL_JS_PATH, 'utf8');
const SW_JS = fs.readFileSync(SW_JS_PATH, 'utf8');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-gmail-test-'));
// Faux binaire claude pour eviter tout appel externe tout en laissant createSession + send tourner proprement
const FAKE_BIN = path.join(DATA, 'fake-claude.sh');
fs.writeFileSync(FAKE_BIN, '#!/bin/sh\nsleep 30\n', { mode: 0o755 });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, chromeEngine: 'kloni' }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ claude: FAKE_BIN, askFirstAccounts: ['CousinInterdit'] }));

const PORT = 45200 + Math.floor(Math.random() * 700);
const CDP = 9500 + Math.floor(Math.random() * 300);
const WEBP = 46300 + Math.floor(Math.random() * 600);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', EXT_KEY = '', fails = 0, passes = 0;
const check = (ok, what, detail) => {
  if (ok) { passes++; console.log('  ok   ' + what); }
  else { fails++; console.log('  ECHEC ' + what + (detail ? ' -> ' + String(detail).slice(0, 300) : '')); }
};

async function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], {
    env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_ALERTS: '1', KLONIDESK_NO_PROBE: '1' }),
    windowsHide: true, stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    try {
      const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8'));
      if (st.pid === srv.pid) { TOKEN = st.token; return srv; }
    } catch (e) { /* pas pret */ }
  }
  srv.kill(); throw new Error('serveur non demarre');
}

const pageApi = async (p, body) => {
  const r = await fetch('http://127.0.0.1:' + PORT + p, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};

const EXT_ORIGIN = 'chrome-extension://dfllllblmaaialjfpidgemjfajjmihdo';
const extApi = async (p, key, body, origin) => {
  const hdrs = Object.assign({ 'Content-Type': 'application/json', Origin: origin === undefined ? EXT_ORIGIN : origin }, key ? { 'X-Kloni-Ext': key } : {});
  if (!hdrs.Origin) delete hdrs.Origin;
  const r = await fetch('http://127.0.0.1:' + PORT + p, {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify(body || {}),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};

async function listOnce() {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000);
  try {
    const r = await fetch('http://127.0.0.1:' + PORT + '/api/list?t=' + TOKEN, { signal: ac.signal });
    const rd = r.body.getReader(), dec = new TextDecoder(); let b = '';
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      b += dec.decode(value);
      const i = b.indexOf('\n\n');
      if (i > 0) { ac.abort(); const j = JSON.parse(b.slice(0, i).replace(/^data: /, '')); return Array.isArray(j) ? j : (j.list || j.sessions || []); }
    }
  } catch (e) { /* coupe */ } finally { clearTimeout(t); }
  return [];
}

// Page Gmail + Vmail Plus simulee avec la vraie logique orderedSib / placeCopyButton / placeExpandButton / thBarApply
function makeGmailPage(modelsJson) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Ticket client@tiers.com #42 - user@example.com - Gmail</title>
<style>
  body { margin: 0; font: 14px sans-serif; background: #fff; color: #222; }
  .G-atb { position: relative; display: flex; padding: 8px 16px; border-bottom: 1px solid #ddd; }
  /* Reproduction du ::before absolu de Gmail (vmailplus/gmail.css L1711) qui avale les clics si z-index < 2 */
  .G-atb::before { content: ""; position: absolute; inset: 0; z-index: 1; }
  .G-tF { display: flex; align-items: center; gap: 6px; width: 100%; }
  .vmrr-copybtn, .vmrr-chatbtn, .vmrr-expbtn { position: relative; z-index: 2; width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid #ccc; border-radius: 50%; }
  .G-Ni { display: inline-flex; position: relative; z-index: 2; }
  html.vmrr-th .G-Ni:has(> [act="19"]) { position: absolute; left: 12px; }
  html.vmrr-th.vmrr-thord .G-tF > .G-Ni:not(:has(> [act="19"])) { display: contents; }
  h2.hP { margin: 16px; font-size: 18px; }
</style></head><body>
<div class="G-atb" gh="tm"><div class="G-tF" id="tb">
  <div class="G-Ni" id="g-back"><button act="19">Retour</button></div>
  <div class="G-Ni" id="g-trash"><button act="10" id="btn-trash">Supprimer</button></div>
  <button class="vmrr-copybtn vmrr-archbtn" id="vmp-arch">A</button>
  <button class="vmrr-copybtn vmrr-printbtn" id="vmp-print">P</button>
  <button class="vmrr-copybtn vmrr-pdfbtn" id="vmp-pdf">PDF</button>
  <button class="vmrr-copybtn vmrr-daybtn" id="vmp-day">J</button>
  <button class="vmrr-copybtn" id="vmp-copy">C</button>
  <button class="vmrr-chatbtn" id="vmp-chat">Chat</button>
  <div class="G-Ni"><span class="nf">More</span></div>
</div></div>
<div id="thread-box" data-legacy-thread-id="19a1b2c3d4e5f601">
  <h2 class="hP" data-legacy-thread-id="19a1b2c3d4e5f601">Ticket test 42</h2>
  <div class="adn" data-legacy-message-id="m1" data-message-id="msg-f:1">
    <span class="gD" email="client@example.com" name="Client Test">Client Test</span>
    <span class="g3" title="8 dec. 2026">19:00</span>
    <div class="a3s aiL">Bonjour, j ai besoin d aide sur ma facture 42.</div>
  </div>
</div>
<script>
  window.__testLog = { saved: [], launches: [], opens: [] };
  window.__modelsData = ${JSON.stringify(modelsJson)};
  const _listeners = [];
  window.chrome = {
    storage: { onChanged: { addListener: (fn) => _listeners.push(fn) }, local: { _d: {}, get(k) { return Promise.resolve(typeof k === 'string' ? { [k]: this._d[k] } : Object.assign({}, this._d)); }, set(o) { Object.assign(this._d, JSON.parse(JSON.stringify(o))); window.__testLog.pinned = this._d.gmailPinned; return Promise.resolve(); } } },
    runtime: {
      id: 'dfllllblmaaialjfpidgemjfajjmihdo',
      lastError: null,
      sendMessage: (msg, cb) => {
        if (msg.op === 'gmail_init') return setTimeout(() => cb({ ok: true, server: { url: 'https://desk.example.com', name: 'KDC', connected: true }, saved: { key: 'opus', label: 'Opus', tier: 2, engine: 'claude', model: 'opus' }, models: window.__modelsData }), 5);
        if (msg.op === 'gmail_models') return setTimeout(() => cb({ ok: true, url: 'https://desk.example.com', data: window.__modelsData }), 5);
        if (msg.op === 'gmail_save_model') { window.__testLog.saved.push(msg.model); return setTimeout(() => cb({ ok: true, saved: msg.model }), 5); }
        if (msg.op === 'gmail_launch') {
          window.__testLog.launches.push(Object.assign({}, msg.payload));
          fetch('/proxy-launch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msg.payload) })
            .then(r => r.json())
            .then(j => cb(j))
            .catch(e => cb({ ok: false, error: e.message }));
          return;
        }
        if (msg.op === 'gmail_open') { window.__testLog.opens.push(msg); return setTimeout(() => cb({ ok: true }), 5); }
        if (msg.op === 'gmail_servers') return setTimeout(() => cb({ ok: true, list: [{ url: 'https://desk.example.com', name: 'KDC', local: false, connected: true, cur: !window.__testLog.srvSet }, { url: 'http://127.0.0.1:47999', name: 'PC-A', local: true, connected: true, cur: !!window.__testLog.srvSet }] }), 5);
        if (msg.op === 'gmail_set_server') { window.__testLog.srvSet = msg.url; return setTimeout(() => cb({ ok: true, server: { url: msg.url, name: 'PC-A', connected: true } }), 5); }
        cb({ ok: false, error: 'unknown' });
      }
    }
  };
  // Reproduction fidele de orderedSib + placeCopyButton + placeExpandButton de Vmail Plus
  window.__vmpCheck = function(withExpandBeforeTrash) {
    const host = document.getElementById('tb');
    const trash = document.getElementById('g-trash');
    const arch = document.getElementById('vmp-arch');
    const prt = document.getElementById('vmp-print');
    const pdf = document.getElementById('vmp-pdf');
    const day = document.getElementById('vmp-day');
    const copy = document.getElementById('vmp-copy');
    const chat = document.getElementById('vmp-chat');
    const order = [arch, prt, pdf, day, copy];
    const orderedNext = (b) => { for (let i = order.indexOf(b) + 1; i < order.length; i++) if (order[i].parentElement === host) return order[i]; return null; };
    const orderedSib = (b) => { let n = b.nextElementSibling; while (n && !order.includes(n)) n = n.nextElementSibling; return n; };
    let moves = 0;
    let exp = document.getElementById('vmp-exp');
    if (withExpandBeforeTrash && !exp) {
      exp = document.createElement('button'); exp.id = 'vmp-exp'; exp.className = 'vmrr-expbtn'; exp.textContent = 'E';
      trash.before(exp);
    }
    for (let k = 0; k < 30; k++) {
      if (copy.nextElementSibling !== chat) { host.insertBefore(copy, chat); moves++; }
      for (const b of [day, pdf, prt, arch]) {
        const nx = orderedNext(b);
        if (b.parentElement !== host || orderedSib(b) !== nx) { host.insertBefore(b, nx); moves++; }
      }
      if (withExpandBeforeTrash && exp && exp.nextElementSibling !== trash) { trash.before(exp); moves++; }
    }
    return moves;
  };
</script>
<script>${GMAIL_JS}</script>
</body></html>`;
}

async function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
  let id = 0; const pend = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); if (m.error) p.ko(new Error(m.error.message)); else p.ok(m.result); }
  };
  const send = (method, params) => new Promise((ok, ko) => { const i = ++id; pend.set(i, { ok, ko }); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ': ' + JSON.stringify(r.exceptionDetails.exception));
    return r.result ? r.result.value : undefined;
  };
  return { send, evalJs, close: () => ws.close() };
}

(async () => {
  let srv, web, ch, prof;
  try {
    console.log('1. Serveur KloniDesk isole : /api/ext/models et /api/ext/mail-launch');
    srv = await startServer();
    const pair = await pageApi('/api/ext/pair', { pc: 'TESTPC' });
    check(pair.status === 200 && pair.body && /^[0-9a-f]{64}$/.test(pair.body.key), 'liaison extension (pair)');
    EXT_KEY = pair.body.key;

    // Temoins d'echec 401/403 (dont vraie origine chrome-extension vs origine tierce)
    const evilOrigin = await extApi('/api/ext/models', EXT_KEY, {}, 'https://evil.example');
    check(evilOrigin.status === 403, 'temoin echec : /api/ext/models origine tierce -> 403');
    const noKey = await extApi('/api/ext/models', '', {});
    check(noKey.status === 401 || noKey.status === 403, 'temoin echec : /api/ext/models sans cle -> ' + noKey.status);
    const badKey = await extApi('/api/ext/models', '0'.repeat(64), {});
    check(badKey.status === 401, 'temoin echec : /api/ext/models mauvaise cle -> 401');
    const badLaunch = await extApi('/api/ext/mail-launch', '0'.repeat(64), { text: 'test' });
    check(badLaunch.status === 401, 'temoin echec : /api/ext/mail-launch mauvaise cle -> 401');

    // Modele OK
    const mods = await extApi('/api/ext/models', EXT_KEY, {});
    check(mods.status === 200 && mods.body && mods.body.ok === true, '/api/ext/models -> 200 ok');
    const keys = (mods.body.models || []).map(m => m.key);
    check(keys.includes('opus') && keys.includes('sonnet'), 'modeles Opus et Sonnet presents : ' + keys.join(', '));
    check(mods.body.defaultModel === 'opus', 'modele par defaut = opus');
    check(!(mods.body.accounts && mods.body.accounts.Claude || []).some(a => a.alias === 'CousinInterdit'), 'compte askFirst exclu de la liste');

    // Temoin d'echec 400 (fil vide) + verification REELLE de sw.js call() sur HTTP 400 (ne doit pas avaler needText / error)
    const emptyL = await extApi('/api/ext/mail-launch', EXT_KEY, { modelKey: 'opus' });
    check(emptyL.status === 400 && /Impossible de lire/.test(emptyL.body && emptyL.body.error || '') && emptyL.body.needText === true, 'temoin echec : mail-launch vide -> 400 + needText:true');
    {
      const vm = require('vm');
      const mCall = SW_JS.match(/async function call\(srv, path, body, ms[^)]*\) \{[\s\S]*?\n\}/);
      check(!!mCall, 'extraction fonction call() depuis sw.js');
      const swCall = vm.runInNewContext('(' + mCall[0] + ')', { fetch, AbortController, setTimeout, clearTimeout });
      const swRes = await swCall({ url: 'http://127.0.0.1:' + PORT, key: EXT_KEY }, '/api/ext/mail-launch', { modelKey: 'opus' }, 5000);
      check(swRes.http === 400 && swRes.errJson && swRes.errJson.needText === true && /Impossible de lire/.test(swRes.errJson.error || '') && !swRes.json, 'sw.js call() lit errJson + needText sur HTTP 400 (sans confondre avec succes r.json)', JSON.stringify(swRes));
    }

    // Lancement reel Opus + consigne + mesure de latence (< 250 ms grace au traitement asynchrone)
    const tLaunch0 = Date.now();
    const l1 = await extApi('/api/ext/mail-launch', EXT_KEY, {
      threadId: '19a1b2c3d4e5f601',
      subject: 'Re: Ticket urgent #42',
      text: 'Ticket urgent #42\nThread-ID: 19a1b2c3d4e5f601\nFrom: Client <c@example.com>\n\nBonjour besoin aide.',
      modelKey: 'opus',
      note: 'Verifier la facture avant de repondre',
      account: 'CousinInterdit',
    });
    const launchMs = Date.now() - tLaunch0;
    check(l1.status === 200 && l1.body && l1.body.ok && l1.body.id, 'mail-launch Opus -> session creee (' + (l1.body && l1.body.id) + ', ' + launchMs + ' ms)');
    check(launchMs < 250, 'reponse /api/ext/mail-launch instantanee (' + launchMs + ' ms < 250 ms)');
    check(l1.body.title === 'Mail : Ticket urgent #42', 'titre nettoye de Re: -> ' + l1.body.title);
    check(l1.body.source === 'page' && l1.body.modelLabel === 'Opus', 'source=page, label=Opus');
    const ls1 = await listOnce();
    const s1 = ls1.find(x => x.id === l1.body.id);
    check(!!s1, 'session visible dans /api/list');
    check(s1 && /opus/i.test(s1.model || ''), 'modele Opus sur la session (' + (s1 && s1.model) + ')');
    check(s1 && s1.account !== 'CousinInterdit', 'garde askFirst respectee sur forceAccount');

    // 2. Chromium headless : UI Gmail + cohabitation Vmail Plus
    console.log('2. Chromium headless : bouton Gmail, panneau Ctrl+clic et 0 conflit Vmail Plus');
    web = http.createServer((req, res) => {
      if (req.url === '/proxy-launch' && req.method === 'POST') {
        let raw = ''; req.on('data', d => raw += d);
        req.on('end', async () => {
          const r = await extApi('/api/ext/mail-launch', EXT_KEY, JSON.parse(raw || '{}'));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(Object.assign({ serverUrl: 'https://desk.example.com' }, r.body || { ok: false })));
        });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (/[?&]view=pt/.test(req.url)) { // vue impression de Gmail : un tableau par message, le corps dans la derniere ligne
        const m = (n, a, b) => '<table class="message" width="100%"><tbody><tr><td><font size="-1"><b>' + n + ' </b>&lt;' + a + '&gt;</font></td><td align="right"><font size="-1">24 decembre 2026 a 09:12</font></td></tr><tr><td colspan="2"><font size="-1"><div>A : user@example.com</div></font></td></tr><tr><td colspan="2"><table><tbody><tr><td><div style="overflow:hidden"><font size="-1">' + b + '</font></div></td></tr></tbody></table></td></tr></tbody></table>';
        return res.end('<html><body>' + m('Client', 'c@example.com', '<style>.x{color:red}</style><div dir="ltr">Bonjour,<br>la facture 118 est fausse.<div>Merci<br></div><ul><li>ligne une</li><li>ligne deux</li></ul></div>')
          + m('Bureau', 'b@example.com', 'On regarde.<div class="gmail_quote"><div class="gmail_attr">Le 24/12, Client a ecrit :</div><blockquote>Bonjour cite</blockquote></div>') + '</body></html>');
      }
      res.end(makeGmailPage(mods.body));
    });
    await new Promise(ok => web.listen(WEBP, '127.0.0.1', ok));
    prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-gmail-chr-'));
    ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1280,900', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, 'http://127.0.0.1:' + WEBP + '/']);
    let targets = null;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      try { targets = await (await fetch('http://127.0.0.1:' + CDP + '/json')).json(); if (targets.some(t => t.type === 'page' && t.url.includes('127.0.0.1:' + WEBP))) break; } catch (e) { /* attend */ }
    }
    const tab = (targets || []).find(t => t.type === 'page' && t.url.includes('127.0.0.1:' + WEBP));
    check(!!tab, 'page Gmail chargee dans Chromium');
    const cdp = await cdpClient(tab.webSocketDebuggerUrl);
    for (let w = 0; w < 50; w++) { await sleep(100); if (await cdp.evalJs(`!!document.getElementById('kd-mail-host')`)) break; }   // bouton pose (au lieu d'un 400 ms fixe)
    await sleep(200);

    // Bouton present a gauche de la poubelle (et apres Retour hors vmrr-th) ET cliquable au-dessus du ::before absolu de .G-atb
    const placed = await cdp.evalJs(`(() => {
      const h = document.getElementById('kd-mail-host');
      const back = document.getElementById('g-back');
      const tr = document.getElementById('g-trash');
      const r = h ? h.getBoundingClientRect() : null;
      const rTr = tr ? tr.getBoundingClientRect() : null;
      const hit = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      const lbl = h && h.shadowRoot && h.shadowRoot.querySelector('.lbl') ? h.shadowRoot.querySelector('.lbl').textContent : '';
      return { exists: !!h, afterBack: !!(h && h.previousElementSibling === back), beforeTrash: !!(h && h.nextElementSibling === tr), visuallyLeftOfTrash: !!(r && rTr && r.right <= rTr.left + 1), clickableAboveBefore: !!(h && (hit === h || h.contains(hit))), hitTag: hit && hit.className, lbl, ord: h && h.style.order };
    })()`);
    check(placed.exists && placed.afterBack && placed.beforeTrash && placed.visuallyLeftOfTrash && placed.lbl === 'Opus' && placed.ord === '', 'bouton pose apres Retour et juste a gauche de la poubelle (mode classique)', JSON.stringify(placed));
    check(placed.clickableAboveBefore, 'elementFromPoint touche le bouton au-dessus de .G-atb::before', JSON.stringify(placed));

    // Mode Vmail Plus une ligne + ordre personnalise (html.vmrr-th.vmrr-thord) -> order:-1, visuellement tout a gauche de la poubelle
    const thOrdRes = await cdp.evalJs(`(async () => {
      document.documentElement.classList.add('vmrr-th', 'vmrr-thord');
      document.getElementById('btn-trash').style.order = '10';
      document.getElementById('vmp-copy').style.order = '50';
      document.getElementById('vmp-chat').style.order = '60';
      await new Promise(r => setTimeout(r, 200));
      const h = document.getElementById('kd-mail-host');
      const bTr = document.getElementById('btn-trash');
      const rH = h.getBoundingClientRect(), rTr = bTr.getBoundingClientRect();
      return { ord: h.style.order, visuallyLeftOfTrash: rH.right <= rTr.left + 1, hRight: Math.round(rH.right), trLeft: Math.round(rTr.left) };
    })()`);
    check(thOrdRes.ord === '-1' && thOrdRes.visuallyLeftOfTrash, 'mode vmrr-th + thBar -> order:-1, visuellement a gauche de la poubelle', JSON.stringify(thOrdRes));

    // 0 conflit avec Vmail Plus (mode normal + mode expandButton devant la poubelle)
    const moves1 = await cdp.evalJs('window.__vmpCheck(false)');
    check(moves1 === 0, '0 mouvement Vmail Plus (30 cycles, mode fil sur une ligne)', moves1);
    const moves2 = await cdp.evalJs(`(async () => {
      const m = window.__vmpCheck(true);
      await new Promise(r => setTimeout(r, 350));
      const m2 = window.__vmpCheck(true);
      const h = document.getElementById('kd-mail-host');
      const exp = document.getElementById('vmp-exp');
      const tr = document.getElementById('g-trash');
      return { m, m2, beforeExp: !!(h && h.nextElementSibling === exp), expBeforeTrash: !!(exp && exp.nextElementSibling === tr) };
    })()`);
    check(moves2.m2 === 0 && moves2.beforeExp && moves2.expBeforeTrash, '0 conflit avec vmrr-expbtn devant la poubelle', JSON.stringify(moves2));

    // Fleche cliquable sans Ctrl -> ouvre le panneau ; maintien Ctrl -> masque la fleche
    const arrowRes = await cdp.evalJs(`(async () => {
      const sr = document.getElementById('kd-mail-host').shadowRoot;
      const arrow = sr.querySelector('.kd-arrow');
      const visBefore = getComputedStyle(arrow).display !== 'none';
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', bubbles: true }));
      const hiddenCtrl = getComputedStyle(arrow).display === 'none';
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', bubbles: true }));
      const visAfter = getComputedStyle(arrow).display !== 'none';
      arrow.click();
      await new Promise(r => setTimeout(r, 200));
      const ov = document.getElementById('kd-mail-overlay').shadowRoot;
      const openedByArrow = !!ov.querySelector('.panel');
      if (openedByArrow) ov.querySelector('.p-x').click();
      await new Promise(r => setTimeout(r, 100));
      return { visBefore, hiddenCtrl, visAfter, openedByArrow, launches: window.__testLog.launches.length };
    })()`);
    check(arrowRes.visBefore && arrowRes.hiddenCtrl && arrowRes.visAfter, 'touche Ctrl masque puis re-affiche la fleche', JSON.stringify(arrowRes));
    check(arrowRes.openedByArrow && arrowRes.launches === 0, 'clic simple sur la fleche ouvre le panneau sans Ctrl', JSON.stringify(arrowRes));

    // Choix du KloniDesk (22/12) : 2 KloniDesk relies -> 2 etiquettes ; clic sur « Ce PC » = memorise + modeles recharges ; temoin : l'etiquette deja choisie ne renvoie rien
    const srvRes = await cdp.evalJs(`(async () => {
      const sr = document.getElementById('kd-mail-host').shadowRoot;
      sr.querySelector('.kd-arrow').click();
      await new Promise(r => setTimeout(r, 250));
      const ov = document.getElementById('kd-mail-overlay').shadowRoot;
      const btns = [...ov.querySelectorAll('.panel .srvsel button')];
      const names = btns.map(b => b.textContent);
      const curBefore = (btns.find(b => b.classList.contains('cur')) || {}).textContent || '';
      if (btns[0]) btns[0].click();   // deja choisie : rien
      await new Promise(r => setTimeout(r, 120));
      const afterSame = window.__testLog.srvSet || '';
      const pc = btns.find(b => /Ce PC/.test(b.textContent)); if (pc) pc.click();
      await new Promise(r => setTimeout(r, 300));
      const curAfter = (ov.querySelector('.panel .srvsel button.cur') || {}).textContent || '';
      const modelsBack = !!ov.querySelector('.panel .mbtn');
      const x = ov.querySelector('.p-x'); if (x) x.click();
      await new Promise(r => setTimeout(r, 100));
      const launches = window.__testLog.launches.length;
      window.__testLog.srvSet = '';
      return { names, curBefore, afterSame, set: window.__testLog.lastSet, curAfter, modelsBack, launches };
    })()`);
    check(srvRes.names.length === 2 && srvRes.curBefore === 'Cloud', 'menu Gmail : 2 KloniDesk relies affiches, Cloud choisi', JSON.stringify(srvRes));
    check(srvRes.afterSame === '', 'temoin : clic sur le KloniDesk deja choisi -> aucun changement', JSON.stringify(srvRes));
    check(srvRes.curAfter === 'Ce PC' && srvRes.names.join('|') === 'Cloud|Ce PC' && srvRes.modelsBack && srvRes.launches === 0, 'clic « Ce PC » : choisi, modeles recharges, aucun mail envoye', JSON.stringify(srvRes));

    // Ctrl+clic -> ouvre le panneau de modeles -> clic Sonnet -> memorise + lance
    const ctrlRes = await cdp.evalJs(`(async () => {
      const btn = document.getElementById('kd-mail-host').shadowRoot.querySelector('.kd-btn');
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      await new Promise(r => setTimeout(r, 250));
      const ov = document.getElementById('kd-mail-overlay').shadowRoot;
      const pan = ov.querySelector('.panel');
      const son = pan && pan.querySelector('.mbtn[data-key="sonnet"]');
      const note = pan && pan.querySelector('.note-in');
      if (note) note.value = 'Note depuis panneau';
      if (son) son.click();
      await new Promise(r => setTimeout(r, 400));
      const lblAfter = document.getElementById('kd-mail-host').shadowRoot.querySelector('.lbl').textContent;
      const toastTxt = ov.querySelector('.toast.show .t-msg') ? ov.querySelector('.toast.show .t-msg').textContent : '';
      const hasOpen = !!(ov.querySelector('.toast.show .t-act') && ov.querySelector('.toast.show .t-act').style.display !== 'none');
      return { opened: !!pan, hadSonnet: !!son, lblAfter, toastTxt, hasOpen, saved: window.__testLog.saved, launches: window.__testLog.launches };
    })()`);
    check(ctrlRes.opened && ctrlRes.hadSonnet, 'Ctrl+clic ouvre le panneau de modeles (Sonnet present)');
    check(ctrlRes.saved.length === 1 && ctrlRes.saved[0].key === 'sonnet', 'modele Sonnet memorise', JSON.stringify(ctrlRes.saved));
    // Sur serveur test sans MAIL_API : 1er envoi leger (text vide) -> needText -> 2e envoi avec extraction page
    const withText = ctrlRes.launches.filter(x => x.text);
    check(ctrlRes.launches[0] && ctrlRes.launches[0].accountEmail === 'user@example.com', 'activeAccountEmail ignore client@tiers.com dans l objet -> user@example.com', JSON.stringify(ctrlRes.launches[0]));
    check(ctrlRes.launches[0] && ctrlRes.launches[0].text === '' && withText.length === 1 && withText[0].modelKey === 'sonnet' && withText[0].note === 'Note depuis panneau', 'chemin rapide text="" puis repli needText avec note', JSON.stringify(ctrlRes.launches));
    const got = (withText[0] || {}).text || '';
    check(/Bonjour,\nla facture 118 est fausse\.\nMerci\nligne une\nligne deux/.test(got) && !/color:red|cite/.test(got) && /On regarde\./.test(got), 'fil repris de la vue impression : les lignes restent separees, ni style ni citation', JSON.stringify(got));
    check(/Envoyé à KDC \(Sonnet\)/.test(ctrlRes.toastTxt) && ctrlRes.hasOpen, 'toast succes + bouton Ouvrir affiches', ctrlRes.toastTxt);

    // Clic normal -> relance avec le nouveau modele memorise (Sonnet)
    const clickRes = await cdp.evalJs(`(async () => {
      const btn = document.getElementById('kd-mail-host').shadowRoot.querySelector('.kd-btn');
      btn.click();
      await new Promise(r => setTimeout(r, 400));
      const wt = window.__testLog.launches.filter(x => x.text);
      return { withTextCount: wt.length, lastKey: wt.slice(-1)[0].modelKey };
    })()`);
    check(clickRes.withTextCount === 2 && clickRes.lastKey === 'sonnet', 'clic normal reutilise le dernier modele memorise (Sonnet)', JSON.stringify(clickRes));

    // Shift+clic dans le panneau (ouvert par clic droit) -> memorise Opus SANS lancer
    const shiftRes = await cdp.evalJs(`(async () => {
      const btn = document.getElementById('kd-mail-host').shadowRoot.querySelector('.kd-btn');
      btn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 200));
      const ov = document.getElementById('kd-mail-overlay').shadowRoot;
      const op = ov.querySelector('.panel .mbtn[data-key="opus"]');
      if (op) op.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      await new Promise(r => setTimeout(r, 200));
      // 10/12 : un changement de modele redessine les pastilles (l'ancien bouton est remplace) : on relit le bouton COURANT
      return { withTextCount: window.__testLog.launches.filter(x => x.text).length, lastSaved: window.__testLog.saved.slice(-1)[0].key, lbl: document.getElementById('kd-mail-host').shadowRoot.querySelector('.kd-btn.cur .lbl').textContent };
    })()`);
    check(shiftRes.withTextCount === 2 && shiftRes.lastSaved === 'opus' && shiftRes.lbl === 'Opus', 'clic droit + Shift+clic memorise Opus sans envoyer', JSON.stringify(shiftRes));

    // 10/12 : plus de point ; crayon du panneau = plusieurs modeles dans la barre
    const pen = await cdp.evalJs(`(async () => {
      const sr = document.getElementById('kd-mail-host').shadowRoot, ov = () => document.getElementById('kd-mail-overlay').shadowRoot;
      const out = { dot: !!sr.querySelector('.dot'), pills0: sr.querySelectorAll('.kd-btn').length };
      sr.querySelector('.kd-arrow').click(); await new Promise(r => setTimeout(r, 250));
      out.hasPencil = !!ov().querySelector('.panel .p-edit');
      ov().querySelector('.p-edit').click(); await new Promise(r => setTimeout(r, 150));
      out.editing = ov().querySelector('.panel').classList.contains('editing');
      const launches0 = window.__testLog.launches.length;
      ov().querySelector('.mbtn[data-key="sonnet"]').click(); await new Promise(r => setTimeout(r, 150));   // ajoute Sonnet
      ov().querySelector('.mbtn[data-key="fable"]').click(); await new Promise(r => setTimeout(r, 150));    // ajoute Fable
      out.noLaunchInEdit = window.__testLog.launches.length === launches0;
      out.panelStillOpen = !!ov().querySelector('.panel');
      out.pinCount = ov().querySelectorAll('.mbtn.pin').length;
      ov().querySelector('.p-edit').click(); await new Promise(r => setTimeout(r, 150));
      sr.querySelector('.kd-arrow').click(); await new Promise(r => setTimeout(r, 100));   // ferme le panneau
      out.pills = [...sr.querySelectorAll('.kd-btn .lbl')].map(x => x.textContent);
      out.stored = (window.__testLog.pinned || []).map(m => m.key);
      return out;
    })()`);
    check(!pen.dot && pen.hasPencil && pen.editing, 'plus de point devant le nom ; crayon present, edition activee', JSON.stringify(pen));
    check(pen.noLaunchInEdit && pen.panelStillOpen && pen.pinCount === 3, 'en edition : un clic epingle (rien n est envoye, panneau reste ouvert) : 3 modeles coches', JSON.stringify(pen));
    check(pen.pills.length === 3 && pen.stored.length === 3 && ['opus', 'sonnet', 'fable'].every(k => pen.stored.includes(k)), 'la barre montre 3 boutons de modele (' + pen.pills.join(' / ') + '), choix memorise', JSON.stringify(pen));
    if (process.env.SHOT) { // capture facultative (revue visuelle) : barre a 3 boutons + panneau en edition
      await cdp.evalJs(`(async () => { document.getElementById('kd-mail-host').shadowRoot.querySelector('.kd-arrow').click(); await new Promise(r => setTimeout(r, 250)); document.getElementById('kd-mail-overlay').shadowRoot.querySelector('.p-edit').click(); await new Promise(r => setTimeout(r, 200)); })()`);
      const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(process.env.SHOT, Buffer.from(r.data, 'base64'));
      await cdp.evalJs(`document.getElementById('kd-mail-overlay').shadowRoot.querySelector('.p-x').click()`);
    }
    const pillClick = await cdp.evalJs(`(async () => {
      const sr = document.getElementById('kd-mail-host').shadowRoot, n0 = window.__testLog.launches.length;
      const fb = [...sr.querySelectorAll('.kd-btn')].find(b => b.dataset.key === 'fable'); fb.click();
      await new Promise(r => setTimeout(r, 300));
      const l = window.__testLog.launches.slice(n0).filter(x => x.text); // l'envoi passe par un 1er appel sans texte puis un avec
      return { n: l.length, key: l[0] && l[0].modelKey, cur: [...sr.querySelectorAll('.kd-btn.cur')].map(b => b.dataset.key) };
    })()`);
    check(pillClick.n === 1 && pillClick.key === 'fable' && pillClick.cur.join() === 'fable', 'un clic sur le bouton Fable envoie avec Fable, qui devient le modele courant', JSON.stringify(pillClick));
    // glisser-deposer : Fable passe devant Opus
    const dnd = await cdp.evalJs(`(async () => {
      const sr = document.getElementById('kd-mail-host').shadowRoot, ov = () => document.getElementById('kd-mail-overlay').shadowRoot;
      const pill = k => [...sr.querySelectorAll('.kd-btn')].find(b => b.dataset.key === k);
      const fire = (el, type, x) => { const ev = new DragEvent(type, { bubbles: true, cancelable: true, clientX: x }); el.dispatchEvent(ev); };
      const before = [...sr.querySelectorAll('.kd-btn')].map(b => b.dataset.key);
      const op = pill('opus'), r = op.getBoundingClientRect();
      fire(pill('fable'), 'dragstart', 0); fire(op, 'dragover', r.left + 2); fire(op, 'drop', r.left + 2); fire(pill('fable'), 'dragend', 0);
      await new Promise(x => setTimeout(x, 200));
      const after = [...sr.querySelectorAll('.kd-btn')].map(b => b.dataset.key);
      const stored = (window.__testLog.pinned || []).map(m => m.key);
      // meme chose dans le panneau (edition) : Sonnet passe avant Fable
      sr.querySelector('.kd-arrow').click(); await new Promise(x => setTimeout(x, 200));
      ov().querySelector('.p-edit').click(); await new Promise(x => setTimeout(x, 120));
      const cards = k => ov().querySelector('.mbtn[data-key="' + k + '"]'), c = cards('fable'), cr = c.getBoundingClientRect();
      fire(cards('sonnet'), 'dragstart', 0); fire(c, 'dragover', cr.left + 2); fire(c, 'drop', cr.left + 2); fire(cards('sonnet'), 'dragend', 0);
      await new Promise(x => setTimeout(x, 200));
      const after2 = [...sr.querySelectorAll('.kd-btn')].map(b => b.dataset.key);
      ov().querySelector('.p-x').click(); await new Promise(x => setTimeout(x, 100));
      return { before, after, stored, after2 };
    })()`);
    check(dnd.after.join() === 'fable,opus,sonnet' && dnd.stored.join() === 'fable,opus,sonnet', 'glisser Fable devant Opus : la barre change d ordre et le garde', JSON.stringify(dnd));
    check(dnd.after2.join() === 'sonnet,fable,opus', 'glisser dans le panneau (edition) : Sonnet passe devant Fable (devient le 1er)', JSON.stringify(dnd));
    // bug vu chez l utilisateur : barre = Opus seul alors que le modele memorise est un autre -> le bouton affichait le nom du memorise
    const bug = await cdp.evalJs(`(async () => {
      const sr = document.getElementById('kd-mail-host').shadowRoot, ov = () => document.getElementById('kd-mail-overlay').shadowRoot;
      [...sr.querySelectorAll('.kd-btn')].find(b => b.dataset.key === 'fable').click(); await new Promise(x => setTimeout(x, 300)); // memorise = Fable
      sr.querySelector('.kd-arrow').click(); await new Promise(x => setTimeout(x, 200));
      ov().querySelector('.p-edit').click(); await new Promise(x => setTimeout(x, 120));
      ov().querySelector('.mbtn[data-key="fable"]').click(); await new Promise(x => setTimeout(x, 150)); // retire Fable de la barre
      ov().querySelector('.p-x').click(); await new Promise(x => setTimeout(x, 100));
      const pills = [...sr.querySelectorAll('.kd-btn')].map(b => b.dataset.key + '=' + b.querySelector('.lbl').textContent);
      return { pills, cur: [...sr.querySelectorAll('.kd-btn.cur')].map(b => b.dataset.key), saved: window.__testLog.saved.slice(-1)[0].key };
    })()`);
    check(bug.pills.join() === 'sonnet=Sonnet,opus=Opus' && bug.cur.join() === 'sonnet' && bug.saved === 'sonnet', 'modele memorise retire de la barre : chaque bouton garde SON nom, le memorise devient le 1er bouton', JSON.stringify(bug));
    const unpin = await cdp.evalJs(`(async () => {
      const sr = document.getElementById('kd-mail-host').shadowRoot, ov = () => document.getElementById('kd-mail-overlay').shadowRoot;
      sr.querySelector('.kd-arrow').click(); await new Promise(r => setTimeout(r, 200));
      ov().querySelector('.p-edit').click(); await new Promise(r => setTimeout(r, 120));
      ov().querySelector('.mbtn[data-key="sonnet"]').click(); await new Promise(r => setTimeout(r, 120));
      const last = ov().querySelectorAll('.mbtn.pin').length;
      ov().querySelector('.mbtn[data-key="opus"]').click(); await new Promise(r => setTimeout(r, 120));   // dernier : refuse
      const after = ov().querySelectorAll('.mbtn.pin').length;
      ov().querySelector('.p-x').click(); await new Promise(r => setTimeout(r, 100));
      return { last, after, pills: [...sr.querySelectorAll('.kd-btn .lbl')].map(x => x.textContent) };
    })()`);
    check(unpin.last === 1 && unpin.after === 1 && unpin.pills.length === 1, 'retirer les autres : il reste toujours au moins un modele dans la barre', JSON.stringify(unpin));

    // Retour a la liste (fil ferme) -> bouton retire proprement
    const hiddenRes = await cdp.evalJs(`(async () => {
      document.getElementById('thread-box').style.display = 'none';
      window.dispatchEvent(new Event('hashchange'));
      await new Promise(r => setTimeout(r, 300));
      const h = document.getElementById('kd-mail-host');
      return { detached: !h || !h.parentElement };
    })()`);
    check(hiddenRes.detached, 'retour liste Gmail -> bouton retire proprement');

    // Verifie que les sessions lancees depuis le navigateur existent vraiment sur le serveur KloniDesk
    const ls2 = await listOnce();
    check(ls2.length >= 3, 'sessions reellement creees cote KloniDesk (' + ls2.length + ' sessions)');

    cdp.close();
  } catch (e) {
    fails++; console.error('ERREUR FATALE:', e);
  } finally {
    try { if (ch) ch.kill(); } catch (e) {}
    try { if (web) web.close(); } catch (e) {}
    try { if (srv) srv.kill(); } catch (e) {}
    await sleep(300);
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {}
    try { if (prof) fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {}
  }
  console.log('\nBilan : ' + passes + ' OK, ' + fails + ' echec(s)');
  process.exit(fails ? 1 : 0);
})();
