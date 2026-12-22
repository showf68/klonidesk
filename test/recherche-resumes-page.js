// Page : un resultat venu d un resume (conversation effacee) s ouvre dans une fenetre, puis se reprend dans une session neuve SANS rien envoyer (22/12/2026).
// Usage : node test/recherche-resumes-page.js [dossier des captures]
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-arch-'));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ relay: false }));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
const PORT = 45000 + Math.floor(Math.random() * 900);
const CDP = 9400 + Math.floor(Math.random() * 400);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '';
let ok = 0, ko = 0;
function check(cond, msg) { if (cond) { ok++; console.log('  OK   ', msg); } else { ko++; console.error('  ECHEC', msg); } }

async function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], {
    env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_ALERTS: '1' }),
    windowsHide: true, stdio: 'ignore'
  });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { TOKEN = st.token; return srv; } } catch (e) {}
  }
  srv.kill(); throw new Error('serveur non demarre');
}

async function browser(errors) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-'));
  const ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, 'about:blank']);
  let tgt;
  for (let i = 0; i < 80 && !tgt; i++) { await sleep(250); try { tgt = (await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json()).find(t => t.type === 'page'); } catch (e) {} }
  if (!tgt) { ch.kill('SIGKILL'); throw new Error('Chromium non demarre'); }
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let n = 0; const wait = new Map();
  ws.onmessage = m => {
    const o = JSON.parse(m.data);
    if (o.id && wait.has(o.id)) { wait.get(o.id)(o); wait.delete(o.id); return; }
    if (o.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(o.params.exceptionDetails).slice(0, 260));
  };
  const send = (method, params) => new Promise((res, rej) => { const id = ++n; wait.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); setTimeout(() => { if (wait.delete(id)) rej(new Error('CDP timeout ' + method)); }, 20000); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result && r.result.result ? r.result.result.value : undefined; };
  await send('Runtime.enable'); await send('Page.enable');
  return { send, ev, close: () => { try { ws.close(); } catch (e) {} ch.kill('SIGKILL'); setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {} }, 400); } };
}

(async () => {
  const errors = [], shots = process.argv[2]; let srv, br;
  const dir = path.join(DATA, 'conversations-resumes'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '2026-12.jsonl'), JSON.stringify({ id: '11111111-2222-4333-8444-555555555555', date: '2026-12-02', projet: 'x', titre: 'Billets de train pour Lyon', jetons: {},
    yossef: ['cherche un train pour Lyon jeudi, zqx77', '<command-message>goafond</command-message> <command-name>/goafond</command-name>', 'שלום, צריך גם כרטיס חזור ביום ראשון', '<img src=x onerror="window.pirate=1">'].concat(Array(14).fill('un message plus long pour remplir la fenetre et verifier le defilement au telephone')),
    fin: '**Deux trains** possibles :\n\n1. 8h04, 62 €\n2. 10h34, 48 €\n\nMon conseil : le 2.' }) + '\n');
  const shot = async n => { if (!shots) return; const r = await br.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, n + '.png'), Buffer.from(r.result.data, 'base64')); };
  const until = async e => { for (let i = 0; i < 50; i++) { if (await br.ev(e).catch(() => false)) return true; await sleep(150); } return false; };
  try {
    srv = await startServer(); br = await browser(errors);
    await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await br.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN });
    check(await until('typeof openArchive === "function" && Array.isArray(launchItems) && launchItems.length > 0'), 'page chargee');
    await br.ev(`setSideTab('hist', true); $('#qh').value = 'zqx77'; $('#qh').dispatchEvent(new Event('input')); 1`).catch(() => br.ev(`$('#qh').value = 'zqx77'; $('#qh').dispatchEvent(new Event('input')); 1`));
    check(await until(`!!document.querySelector('#hist .archived')`), 'le resume apparait dans la recherche des Fermees');
    await br.ev(`document.querySelector('#hist .archived').click(); 1`);
    check(await until(`document.querySelector('#archive.on .archlast strong, #archive.on .archlast b')`), 'un clic ouvre le resume, reponse mise en forme');
    check(await br.ev(`!/command-name|<img/.test(document.querySelector('#archive .archbody').innerHTML.replace(/&lt;img/g, '')) && !window.pirate`), 'texte colle neutralise, balises de commande retirees');
    await shot('ordinateur');
    await br.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 2, mobile: true }); await sleep(400);
    const g = await br.ev(`(() => { const c = document.querySelector('#archive .card').getBoundingClientRect(), b = document.querySelector('#archive .archgo').getBoundingClientRect(), y = document.querySelector('#archive .archbody'); return { ok: c.left >= 0 && c.right <= innerWidth && b.bottom <= innerHeight && b.height >= 40, defile: y.scrollHeight > y.clientHeight, large: y.scrollWidth <= y.clientWidth }; })()`);
    check(g.ok && g.defile && g.large, 'telephone : fenetre dans l\'ecran, boutons visibles, seul le texte defile ' + JSON.stringify(g));
    await shot('telephone');
    await br.ev(`dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`);
    check(await br.ev(`!document.querySelector('#archive').classList.contains('on')`), 'Echap ferme la fenetre');
    await br.ev(`openArchive('11111111-2222-4333-8444-555555555555').then(() => document.querySelector('#archive .archgo').click()); 1`);
    check(await until(`sessions.length === 1 && cur === sessions[0].id && /Je reprends une discussion/.test(input.value)`), 'reprise : session neuve, texte dans la saisie');
    check(await br.ev(`!document.querySelector('#conv .msg-user')`), 'rien n\'est envoye tout seul');
    check(!errors.length, 'aucune erreur dans la page ' + errors.join(' | '));
  } catch (e) { ko++; console.error('  ECHEC', e.message); }
  finally { if (br) br.close(); if (srv) srv.kill(); await sleep(600); fs.rmSync(DATA, { recursive: true, force: true }); console.log(ko ? ko + ' echec(s)' : 'TOUT OK (' + ok + ')'); process.exit(ko ? 1 : 0); }
})();
