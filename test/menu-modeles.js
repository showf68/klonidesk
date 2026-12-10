// Test « menu Modele » (10/12/2026) : le point devant le nom du modele est retire ; le crayon permet de choisir les modeles affiches
// (en edition tous sont montres avec coche / plus, un clic bascule ; hors edition seuls les affiches restent ; le modele en cours reste
// toujours visible ; jamais zero modele ; le choix survit a un rechargement de la page). Serveur isole + Chromium sans ecran, session Codex
// (aucun processus, cout nul). Usage : node test/menu-modeles.js
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
const PORT = 45000 + Math.floor(Math.random() * 900), CDP = 9400 + Math.floor(Math.random() * 400);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fails = 0;
const check = (ok, what, detail) => { if (!ok) fails++; console.log((ok ? '  ok   ' : '  ECHEC ') + what + (!ok && detail !== undefined ? ' -> ' + String(detail).slice(0, 300) : '')); };

(async () => {
  let srv, ch, prof, ws;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off' }), stdio: 'ignore' });
    for (let i = 0; i < 80 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* pas encore */ } }
    const api = async (p, b) => (await fetch('http://127.0.0.1:' + PORT + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: b ? JSON.stringify(b) : undefined })).json();
    const s = await api('/api/new', { model: 'claude-opus-5-5', title: 'Test menu modeles' });
    prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-'));
    ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, 'about:blank']);
    let tgt; for (let i = 0; i < 80 && !tgt; i++) { await sleep(250); try { tgt = (await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json()).find(t => t.type === 'page'); } catch (e) { /* pas encore */ } }
    ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; });
    let n = 0; const wait = new Map(); ws.onmessage = m => { const o = JSON.parse(m.data); if (o.id && wait.has(o.id)) { wait.get(o.id)(o); wait.delete(o.id); } };
    const send = (method, params) => new Promise(ok => { const id = ++n; wait.set(id, ok); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
    await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const load = async () => { await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN }); await sleep(2500); await ev('openSession(' + JSON.stringify(s.id) + ')'); await sleep(1500); };
    await load();
    const segInfo = () => ev(`[...document.querySelectorAll('#seg button')].map(b => ({ id: b.dataset.id, shown: getComputedStyle(b).display !== 'none', on: b.classList.contains('on'), off: b.classList.contains('kx-off') }))`);
    const visibleIds = async () => (await segInfo()).filter(b => b.shown).map(b => b.id);

    console.log('1. Le point est retire');
    check(await ev(`getComputedStyle(document.querySelector('#mdlbtn'), '::before').content`) === 'none', 'plus de point devant le nom du modele (#mdlbtn::before)', await ev(`getComputedStyle(document.querySelector('#mdlbtn'), '::before').content`));

    console.log('2. Crayon : choisir les modeles affiches');
    await ev(`document.querySelector('#mdlbtn').click()`); await sleep(300);
    const all0 = await segInfo();
    check(all0.length >= 3, 'le menu liste plusieurs modeles (' + all0.length + ')', JSON.stringify(all0));
    check(await ev(`!!document.querySelector('#mdlpop .segpen')`), 'crayon present dans le menu');
    check((await visibleIds()).length === all0.length, 'par defaut tous les modeles sont affiches');
    const cur = all0.find(b => b.on); check(!!cur, 'un modele est en cours (' + (cur && cur.id) + ')');
    await ev(`document.querySelector('#mdlpop .segpen').click()`); await sleep(200);
    check(await ev(`document.querySelector('#seg').classList.contains('editing') && !document.querySelector('.segnote').hidden`), 'edition : consigne affichee');
    const other = all0.filter(b => !b.on).slice(0, 2);
    await ev(`document.querySelector('#seg button[data-id=${JSON.stringify(other[0].id)}]').click()`); await sleep(200);
    const e1 = await segInfo();
    check(e1.find(b => b.id === other[0].id).off && e1.every(b => b.shown), 'edition : un clic MASQUE le modele (grise, toujours montre pour pouvoir le remettre)', JSON.stringify(e1));
    const afterClick = await ev(`document.querySelector('#seg button.on') && document.querySelector('#seg button.on').dataset.id`);
    check(afterClick === cur.id, 'le clic en edition ne change PAS le modele de la session', afterClick);
    await ev(`document.querySelector('#mdlpop .segpen').click()`); await sleep(200);
    const v1 = await visibleIds();
    check(!v1.includes(other[0].id) && v1.length === all0.length - 1, 'hors edition : le modele masque a disparu du menu', JSON.stringify(v1));

    console.log('3. Plusieurs, jamais zero, modele en cours toujours visible');
    await ev(`document.querySelector('#mdlpop .segpen').click()`); await sleep(150);
    await ev(`document.querySelector('#seg button[data-id=${JSON.stringify(other[1].id)}]').click()`); await sleep(150);
    for (const b of all0.filter(x => !x.on && x.id !== other[0].id && x.id !== other[1].id)) { await ev(`document.querySelector('#seg button[data-id=${JSON.stringify(b.id)}]').click()`); await sleep(100); }
    // il ne reste affiche que le modele en cours : masquer celui-la doit etre REFUSE
    await ev(`document.querySelector('#seg button[data-id=${JSON.stringify(cur.id)}]').click()`); await sleep(200);
    const e3 = await segInfo();
    check(e3.filter(b => !b.off).length === 1 && e3.find(b => b.id === cur.id) && !e3.find(b => b.id === cur.id).off, 'impossible de tout masquer : le dernier modele affiche reste', JSON.stringify(e3));
    await ev(`document.querySelector('#mdlpop .segpen').click()`); await sleep(200);
    const v3 = await visibleIds();
    check(v3.length === 1 && v3[0] === cur.id, 'hors edition : seul le modele en cours reste', JSON.stringify(v3));

    console.log('4. Le choix survit au rechargement ; remettre un modele');
    await load(); await ev(`document.querySelector('#mdlbtn').click()`); await sleep(300);
    const v4 = await visibleIds();
    check(v4.length === 1 && v4[0] === cur.id, 'apres rechargement de la page : meme choix', JSON.stringify(v4));
    await ev(`document.querySelector('#mdlpop .segpen').click()`); await sleep(150);
    await ev(`document.querySelector('#seg button[data-id=${JSON.stringify(other[0].id)}]').click()`); await sleep(150);
    await ev(`document.querySelector('#mdlpop .segpen').click()`); await sleep(200);
    const v5 = await visibleIds();
    check(v5.includes(other[0].id) && v5.includes(cur.id) && v5.length === 2, 'on remet un modele : 2 modeles affiches', JSON.stringify(v5));
    await ev(`document.querySelector('#seg button[data-id=${JSON.stringify(other[0].id)}]').click()`); await sleep(600);
    check(await ev(`document.querySelector('#seg button.on').dataset.id`) === other[0].id, 'hors edition, un clic CHOISIT bien le modele (comportement normal intact)', await ev(`document.querySelector('#seg button.on').dataset.id`));
    await ev(`document.querySelector('#mdlbtn').click()`); await sleep(200);
    await ev(`document.querySelector('#mdlbtn').click()`); await sleep(300);
    check(!await ev(`document.querySelector('#seg').classList.contains('editing')`), 'fermer le menu quitte l edition');
  } catch (e) { fails++; console.log('  ECHEC exception : ' + (e.stack || e.message)); }
  finally {
    try { ws && ws.close(); } catch (e) { /* ferme */ }
    try { ch && ch.kill(); } catch (e) { /* rien */ }
    try { srv && srv.kill(); } catch (e) { /* rien */ }
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); if (prof) fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* rien */ } }, 300);
  }
  console.log('\n' + (fails ? 'ECHEC : ' + fails + ' probleme(s)' : 'OK'));
  setTimeout(() => process.exit(fails ? 1 : 0), 600);
})();
