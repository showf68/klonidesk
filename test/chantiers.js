'use strict';
// Onglet « Chantiers » : sessions rangees a part, jamais dans En cours, aucune notification. Vraie page, aucun appel fournisseur.
// CAPTURES=/dossier : garde des captures d'ecran (clair, sombre, telephone).
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), vm = require('vm');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-chantiers-'));
Object.assign(process.env, { HOME: tmp, KLONIDESK_DATA: tmp, KLONIDESK_NO_ALERTS: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_RC: '1' });
process.argv.push('--no-open', '--port=0');
require('../kloni.js');
const g = code => vm.runInThisContext(code), sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 80; i++) { try { const v = await f(); if (v) return v; } catch (e) { /* pas encore */ } await sleep(150); } throw new Error('delai : ' + what); };
let fini = code => { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(code); };
(async () => {
  const srv = await until(() => JSON.parse(fs.readFileSync(path.join(tmp, 'server.json'), 'utf8')), 'serveur');
  // --- serveur : drapeau, sauvegarde, notifications
  g(`startProcess = () => {}; var T = { envois: [] }; fcmAccount = () => { T.envois.push('fcm'); return null; };
    appDevices.push({ id: 'd', name: 'faux', fcm: 'x'.repeat(30) });
    T.mk = (title, o) => Object.assign(createSession({ cwd: ${JSON.stringify(tmp)}, title, model: 'claude-opus-5-6', autoTitle: false, created: Date.now() - (o.age || 0) * 60000, chantier: o.chantier }), { napped: true, status: 'idle', lastTurnAt: Date.now() - 6e5 }, o.set);`);
  const S = [['GA01 GPU hebreu : la voix (TTS)', { age: 192, set: { status: 'working' } }], ['GA09 Facturation de Virtual Mail', { age: 192, set: { status: 'working' } }],
    ['GA10 Tous les serveurs', { age: 188, set: { quotaAt: Date.now() + 9e6 } }], ['GA04 KloniDesk : le site et le serveur', { age: 90, set: { status: 'working' } }],
    ['GA08 Les manuscrits : Likta et Virtual Mail', { age: 185, set: { canClose: true, done: true, unread: true } }], ['GA06 Memoire de l\'IA et contexte des sessions', { age: 40, set: {} }],
    ['Audit sans numero', { chantier: true, age: 12, set: { status: 'waiting' } }], ['Mail de Yitzhak sur le fax', { age: 5, set: {} }], ['GA est un mot du titre', { age: 9, set: { canClose: true } }], ['GA07 Likta : l\'audio', { age: 9, set: { later: true, laterAt: Date.now() } }]];
  T.ids = S.map(([t, o]) => T.mk(t, o).id);
  const [a, , , , , , flag, mail, faux] = T.ids.map(i => sessions.get(i));
  assert.equal(a.chantier, '01'); assert.equal(flag.chantier, true); assert(!mail.chantier && !faux.chantier);
  saveOpen(true); const disk = JSON.parse(fs.readFileSync(path.join(tmp, 'sessions.json'), 'utf8'));
  assert.equal(disk.find(x => x.id === flag.id).chantier, true);
  assert.equal(g('createSession')(Object.assign({}, disk.find(x => x.id === a.id), { id: 'relu', title: 'Titre genere' })).chantier, '01'); sessions.delete('relu');
  pushOnWaiting(a); pushOnDone(a, 1, true); assert.equal(T.envois.length, 0, 'un chantier ne notifie pas');
  pushOnWaiting(mail); assert.equal(T.envois.length, 1, 'une session normale notifie toujours (temoin)');
  // bouton GO d'une notification = ce qu'envoie le bouton GO de l'ecran (session Google qui connait /goafond), « go » sinon
  fs.mkdirSync(path.join(tmp, '.claude', 'commands'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.claude', 'commands', 'goafond.md'), 'a fond');
  g('T.f0 = fcmSend; T.recu = []; fcmSend = async m => { T.recu.push(m); return 0; };');
  const go = T.mk('Une demande de GO', { set: { engine: 'codex', agy: true, askGo: 'go' } }); pushOnDone(go, 0, false, 'go'); pushOnDone(go, 0, true, '');
  assert.equal(T.recu[0].go, '/goafond'); assert(T.recu[0].goLabel && T.recu[1].go === undefined, 'sans demande de GO : rien de plus');
  g('fcmSend = T.f0;'); sessions.delete(go.id); fs.rmSync(path.join(tmp, '.claude'), { recursive: true });
  console.log('OK serveur : drapeau, sauvegarde, notifications');
  // --- page
  const cdp = 9400 + Math.floor(Math.random() * 400), ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1280,800', '--remote-debugging-port=' + cdp, '--user-data-dir=' + path.join(tmp, 'chr'), 'about:blank']);
  const f0 = fini; fini = c => { ch.kill('SIGKILL'); f0(c); };
  const tgt = await until(async () => (await (await fetch('http://127.0.0.1:' + cdp + '/json/list')).json()).find(t => t.type === 'page'), 'chromium');
  const ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
  let n = 0; const w = new Map(); ws.onmessage = m => { const o = JSON.parse(m.data); if (w.has(o.id)) w.get(o.id)(o); };
  const send = (method, params) => new Promise(ok => { w.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async x => { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
  const shot = async name => { if (process.env.CAPTURES) fs.writeFileSync(path.join(process.env.CAPTURES, name + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  await send('Page.enable', {}); await send('Page.addScriptToEvaluateOnNewDocument', { source: "try{localStorage.setItem('kloni.uilang','fr')}catch(e){}" });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + srv.port + '/?t=' + srv.token });
  await until(() => ev("document.querySelectorAll('#chantier .item').length === 7"), '7 chantiers affiches');
  const ouverts = await ev("[...document.querySelectorAll('#open .item .tt')].map(x => x.textContent).sort()");
  assert.deepEqual(ouverts, ['GA est un mot du titre', 'Mail de Yitzhak sur le fax']); assert.equal(await ev("$('#cOpen').textContent"), '(2)'); assert.equal(await ev("$('#cChantier').textContent"), '(7)');
  assert.deepEqual(await ev("[...document.querySelectorAll('#chantier .gnum')].map(x => x.textContent)"), ['01', '04', '09', '•', '10', '06', '08']);
  assert(!/GA\d/.test(await ev("$('#chantier').textContent"))); assert.equal(await ev('openOrder.length'), 2);
  assert.equal(await ev("document.querySelectorAll('#later .item').length"), 1, 'chantier mis plus tard : dans Plus tard');
  await ev("$('#tabChantier').style.display = ''; document.body.dataset.x = 1; $('#tabClok').style.display = ''; setSideTab('chantier', false)");
  assert.deepEqual(await ev("[...document.querySelectorAll('#sidetabs .stl')].filter(x => x.scrollWidth > x.clientWidth).map(x => x.textContent)"), [], '5 onglets sans texte coupe');
  await shot('clair');
  await ev("openSession(" + JSON.stringify(a.id) + ")"); await sleep(400); assert.equal(await ev('sideTab'), 'chantier', 'ouvrir un chantier garde son onglet'); assert.equal(await ev('curChantier()'), true);
  await ev("openSession(" + JSON.stringify(mail.id) + ")"); await sleep(300); assert.equal(await ev('sideTab'), 'open');
  await ev("$('#tabClok').style.display = ''; setSideTab('chantier', false); document.documentElement.dataset.theme = 'dark'"); await sleep(300); await shot('sombre');
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true }); await sleep(400);
  await ev("if ($('#side').getBoundingClientRect().right < 50) $('#sidebtn').click()"); await sleep(500); await shot('telephone');
  for (const i of T.ids) if (sessions.get(i).chantier) sessions.delete(i); broadcastList();
  await until(() => ev("$('#tabChantier').style.display === 'none' && sideTab === 'open'"), 'onglet cache sans chantier');
  console.log('OK page : onglet, tri, compteurs, largeur, retour a En cours');
})().then(() => fini(0), e => { console.error(e); fini(1); });
