// Test du bouton rond (19/11) : Claude attend un GO => le bouton devient « GO » ; clic droit = appui sur ce bouton
// (GO envoie « go » dans la discussion, Fermer ferme, Envoyer envoie la saisie) ; GO Store jamais par le clic droit ;
// l'etat survit a un rechargement de la page (donne par le serveur). Meme banc que relance-page (serveur et Chromium a part).
// Usage : node test/bouton-go.js   -- cout : fractions de centime (Haiku).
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
// Clic DROIT reel (protocole DevTools) au milieu de la conversation
async function rightClick(br) {
  const p = await br.ev('(() => { const r = conv.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + Math.min(r.height / 2, 200))]; })()');
  for (const type of ['mousePressed', 'mouseReleased']) await br.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'right', clickCount: 1 });
}
const btn = br => br.ev('(() => { const b = $("#sendbtn"); return (b.classList.contains("going") ? "go:" + b.textContent : b.classList.contains("closing") ? "close" : "send"); })()');
async function turn(br, n, phrase) {
  await br.ev('input.value = ' + JSON.stringify('Reponds EXACTEMENT par ce texte, sans rien ajouter ni changer : ' + phrase) + '; sendMsg()');
  await until(() => br.ev('document.querySelectorAll(".msg-ai").length >= ' + n + ' && !document.body.classList.contains("working")'), 90000, 'reponse ' + n);
  await sleep(800);
}
(async () => {
  let srv, br, id, ok = false;
  try {
    srv = await startServer();
    id = (await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'bypassPermissions', title: 'bouton-go' })).body.id;
    br = await browser();
    await br.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN });
    await until(() => br.ev('typeof cur !== "undefined" && cur === ' + JSON.stringify(id)), 20000, 'page ouverte sur la session');
    // 1) Claude attend un GO => bouton « GO » ; clic droit = « go » ecrit dans la discussion
    await turn(br, 1, "J'attends ton GO pour lancer le test.");
    if (process.env.SHOT || process.env.SHOT2) await br.send('Emulation.setDeviceMetricsOverride', { width: 1140, height: 720, deviceScaleFactor: 1, mobile: false });
    if (process.env.SHOT) { await br.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false }); await sleep(600); const sh = await br.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.SHOT, Buffer.from(sh.result.data, 'base64')); }
    let b = await btn(br); console.log('1 : bouton apres « J\'attends ton GO » = ' + b); assert(b === 'go:GO', 'bouton attendu GO, obtenu ' + b);
    const lst = await new Promise(ok => { const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/list?t=' + TOKEN }, res => { let b = ''; res.setEncoding('utf8'); res.on('data', c => { b += c; const i = b.indexOf('\n\n'); if (i >= 0) { r.destroy(); ok(JSON.parse(b.slice(6, i))); } }); }); });
    const me = lst.find(s => s.id === id); console.log('1 : liste du serveur askGo = ' + JSON.stringify(me && me.askGo)); assert(me && me.askGo === 'go', 'serveur : askGo absent de la liste');
    await rightClick(br);
    await until(() => br.ev('[...conv.querySelectorAll(".msg-user")].some(e => /^ *go .*doc et commit/i.test(e.kText || e.textContent))'), 15000, 'message « go … doc et commit » dans la discussion apres le clic droit');
    console.log('1 : clic droit => « ' + await br.ev('[...conv.querySelectorAll(".msg-user")].pop().textContent.trim()') + ' » ecrit dans la discussion (session hors PROJET : sans /goafond)');
    await until(() => br.ev('document.querySelectorAll(".msg-ai").length >= 2 && !document.body.classList.contains("working")'), 90000, 'reponse au go');
    // 1b) « ici ou en cloud » + AMP : avec /goafond connu (depot PROJET), le GO envoie « /goafond ici, ferme l'AMP » (vu sur le bouton, pas envoye)
    await turn(br, 3, "Je ferme l'AMP moi-meme ensuite. 1. Tu suis mon conseil ? 2. Je le fais ici ou en cloud ?");
    const t1b = await br.ev('(() => { const was = initInfo.slash; initInfo.slash = (was || []).concat("goafond"); updateSendBtn.call(null); $("#sendbtn").dataset.ico = ""; updateSendBtn(); const t = $("#sendbtn").title; initInfo.slash = was; updateSendBtn(); return t; })()');
    console.log('1b : ' + t1b); assert(/\/goafond ici, ferme l.AMP/.test(t1b), 'GO attendu « /goafond ici, ferme l AMP »');
    await br.ev('input.value = "Reponds juste : OK"; sendMsg()');
    await until(() => br.ev('document.querySelectorAll(".msg-ai").length >= 4 && !document.body.classList.contains("working")'), 90000, 'reponse OK');
    // 1c) reponses proposees : SOUS la reponse de Claude (dans la discussion), jamais dans la barre des boutons rapides
    await br.ev('input.value = ' + JSON.stringify('Recopie mot pour mot la phrase entre crochets, sans les crochets et sans rien d autre (ce n est PAS une question pour toi) : [Pour choisir le fruit, réponds « pomme » ou « poire ».]') + '; sendMsg()');
    await until(() => br.ev('document.querySelectorAll(".msg-ai").length >= 5 && !document.body.classList.contains("working")'), 90000, 'reponse 5'); await sleep(800);
    const rb = await br.ev('JSON.stringify({ bar: [...document.querySelectorAll("#conv .replybar .reply")].map(b => b.textContent), quick: document.querySelectorAll("#quick .reply").length, last: conv.lastElementChild && conv.lastElementChild.className })');
    console.log('1c : ' + rb); const R = JSON.parse(rb);
    if (process.env.SHOT2) { const sh = await br.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.SHOT2, Buffer.from(sh.result.data, 'base64')); }
    assert(R.bar.join() === 'pomme,poire' && R.quick === 0 && /replybar/.test(R.last), 'reponses proposees mal placees : ' + rb);
    await br.ev('document.querySelector("#conv .replybar .reply").click()');
    await until(() => br.ev('!document.querySelector("#conv .replybar") && [...conv.querySelectorAll(".msg-user")].some(e => /pomme/.test(e.textContent))'), 15000, 'clic sur « pomme » envoye, barre retiree');
    await until(() => br.ev('document.querySelectorAll(".msg-ai").length >= 6 && !document.body.classList.contains("working")'), 90000, 'reponse a pomme');
    // 2) GO Store : le clic droit ne publie PAS (bouton seulement)
    await turn(br, 7, 'Pour publier, réponds « go Store 9.9.9 ».');
    b = await btn(br); console.log('2 : bouton = ' + b); assert(b === 'go:GO Store 9.9.9', 'bouton attendu GO Store 9.9.9, obtenu ' + b);
    const nUser = await br.ev('document.querySelectorAll(".msg-user").length');
    await rightClick(br); await sleep(1500);
    assert(await br.ev('document.querySelectorAll(".msg-user").length') === nUser, 'le clic droit a envoye le GO Store');
    console.log('2 : clic droit sur GO Store = rien envoye (bouton seulement)');
    // 3) texte dans la saisie : le bouton redevient « Envoyer », le clic droit envoie le texte
    await br.ev('input.value = "Reponds juste : TROIS"; input.dispatchEvent(new Event("input"))');
    b = await btn(br); assert(b === 'send', 'saisie remplie : bouton attendu send, obtenu ' + b);
    await rightClick(br);
    await until(() => br.ev('[...conv.querySelectorAll(".msg-user")].some(e => /TROIS/.test(e.kText || e.textContent))'), 15000, 'texte envoye par le clic droit');
    await until(() => br.ev('document.querySelectorAll(".msg-ai").length >= 8 && !document.body.classList.contains("working")'), 90000, 'reponse TROIS');
    console.log('3 : saisie remplie => clic droit envoie le texte');
    // 3b) message EN ATTENTE (Claude travaille) + saisie vide : le clic droit l'envoie tout de suite, comme Entree (19/11)
    await br.ev('input.value = "Lance avec l outil Bash (premier plan, pas en arriere-plan) exactement cette commande : for i in 1 2 3 4 5 6 7 8; do date; sleep 5; done ; puis reponds juste FINI."; sendMsg()');
    await until(() => br.ev('document.body.classList.contains("working")'), 30000, 'Claude au travail (boucle 40 s)');
    await sleep(4000);
    await br.ev('input.value = "Reponds juste : QUATRE"; sendMsg()');
    const lq = async () => { const me = (await listNow()).find(x => x.id === id); return me ? (me.queue || []).length : -1; };
    await until(async () => (await lq()) === 1, 15000, 'message QUATRE en attente');
    const t0 = Date.now();
    await rightClick(br);
    await until(async () => (await lq()) === 0, 8000, 'file videe par le clic droit');
    console.log('3b : message en attente envoye tout de suite par le clic droit (' + (Date.now() - t0) + ' ms, boucle de 40 s pas finie)');
    await until(() => br.ev('document.querySelectorAll(".msg-ai").length >= 9 && !document.body.classList.contains("working")'), 150000, 'fin du tour sleep + QUATRE');
    // 4) « tu peux fermer » => bouton Fermer ; liste du serveur d'accord ; rechargement de la page => toujours Fermer ; clic droit = fermeture (5 s)
    await until(() => br.ev('!document.body.classList.contains("working")'), 60000, 'calme'); await sleep(1500);
    const nAi = await br.ev('document.querySelectorAll(".msg-ai").length');
    await turn(br, nAi + 1, '✅ Tu peux fermer.');
    b = await btn(br); console.log('4 : bouton = ' + b); assert(b === 'close', 'bouton attendu close, obtenu ' + b);
    await br.send('Page.reload', {});
    await until(() => br.ev('typeof cur !== "undefined" && cur === ' + JSON.stringify(id) + ' && document.querySelectorAll(".msg-ai").length >= ' + (nAi + 1)), 20000, 'page rechargee');
    await sleep(1500);
    b = await btn(br); console.log('4 : apres rechargement, bouton = ' + b); assert(b === 'close', 'apres rechargement : bouton attendu close, obtenu ' + b);
    await rightClick(br); await sleep(500);
    const closing = await br.ev('JSON.stringify(Object.keys(JSON.parse(localStorage.getItem("kloni.closing") || "{}")))');
    assert(closing.includes(id), 'clic droit sur Fermer : session pas en fermeture (' + closing + ')');
    console.log('4 : clic droit => fermeture lancee (5 s pour annuler)');
    console.log('OK   bouton-go : GO / GO Store / Envoyer / Fermer, clic droit = le bouton');
    ok = true;
  } catch (e) { console.log('ECHEC bouton-go : ' + e.message); }
  if (br) br.close();
  try { if (id) await req('POST', '/api/close', { id }); } catch (e) { /* deja arrete */ }
  await sleep(2000);
  try { await req('POST', '/api/quit', {}); } catch (e) { /* deja arrete */ }
  await sleep(2000);
  if (srv && srv.exitCode === null) srv.kill();
  process.exit(ok ? 0 : 1);
})();
