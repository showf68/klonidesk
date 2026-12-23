// Page : un clic sur un resultat de recherche arrive SUR le passage trouve (24/12/2026, Grand Audit 04).
// Usage : node test/recherche-saut.js [dossier des captures]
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
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error('eval: ' + String((r.result.exceptionDetails.exception || {}).description).slice(0, 300)); return r.result && r.result.result ? r.result.result.value : undefined; };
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
    await br.ev(`api('/api/new', { engine: 'agy', title: 'essai saut' }).then(r => r.id ? r : api('/api/new', { title: 'essai saut' })).then(r => { window._sid = r.id; openSession(r.id); }); 1`);
    check(await until('window._sid && cur === window._sid'), 'session ouverte');
    await sleep(800);
    await br.ev(`(() => { for (let i = 0; i < 80; i++) { const d = document.createElement('div'); d.className = 'faux'; d.style.cssText = 'height:60px'; d.innerHTML = '<p>ligne ' + i + '</p><p>' + (i === 7 || i === 12 ? 'Le Remboursement Nédarim numéro ' + i : 'autre') + '</p>'; conv.appendChild(d); } return 1; })()`);
    const vu = () => br.ev(`(() => { const h = conv.querySelector('.foundhit'); if (!h) return null; const r = h.getBoundingClientRect(), z = scrollEl.getBoundingClientRect(); return { t: h.textContent, tag: h.tagName, dedans: r.top >= z.top && r.bottom <= z.bottom }; })()`);
    await br.ev(`scrollEl.scrollTop = scrollEl.scrollHeight; openFound({ open: cur, q: 'nedarim remboursement' }); 1`); await sleep(200);
    let v = await vu(); check(v && v.tag === 'P' && / 12$/.test(v.t) && v.dedans, 'discussion deja a l\'ecran : le DERNIER passage, a l\'ecran et surligne ' + JSON.stringify(v));
    await br.ev(`conv.querySelectorAll('.foundhit').forEach(x => x.classList.remove('foundhit')); foundAt = { q: 'nedarim', until: Date.now() + 9000, more: 1 }; onEv({ type: 'kloni', subtype: 'replay_end', status: 'idle' }); 1`); await sleep(900);
    v = await vu(); check(v && / 12$/.test(v.t) && v.dedans, 'discussion ouverte depuis la recherche : reste sur le passage, ne redescend pas ' + JSON.stringify(v));
    await br.ev(`conv.querySelectorAll('.foundhit').forEach(x => x.classList.remove('foundhit')); window._clic = 0; { const b = document.createElement('button'); b.className = 'more'; b.onclick = () => window._clic++; conv.prepend(b); } foundAt = { q: 'introuvable', until: Date.now() + 9000, more: 1 }; foundGo(); foundGo(); 1`);
    check(await br.ev('window._clic === 1 && foundAt === null'), 'passage dans le debut non charge : demande UNE fois');
    await br.ev(`conv.querySelectorAll('button.more').forEach(x => x.remove()); { const g = document.createElement('div'); g.className = 'tgroup'; g.innerHTML = '<div class="gh">1 action</div><div class="gb" style="display:none"><pre>nedarim remboursement</pre></div>'; conv.append(g); } openFound({ open: cur, q: 'nedarim remboursement' }); 1`); await sleep(200);
    v = await vu(); check(v && / 12$/.test(v.t) && v.dedans, 'mot aussi dans le detail replie d\'une commande : va au message ecrit ' + JSON.stringify(v));
    await br.ev(`followBottom = true; openFound({ open: cur, q: 'nedarim remboursement' }); { const d = document.createElement('div'); d.style.cssText = 'height:90px'; d.textContent = 'suite ecrite par l\\'IA'; conv.append(d); } 1`); await sleep(1300);
    v = await vu(); check(v && / 12$/.test(v.t) && v.dedans, 'l\'IA ecrit pendant ce temps : on reste sur le passage ' + JSON.stringify(v));
    await br.ev(`openFound({ archive: true, id: 'x', q: 'nedarim' }); 1`).catch(() => {});
    check(await br.ev('foundAt === null'), 'un resume garde s\'ouvre comme avant');
    await br.ev(`kloniLazy('palette').then(() => 1)`);
    const pal = await br.ev(`(() => { const so = sessions.find(x => x.id === cur), av = Object.assign({}, so), vu = {}; const lire = () => palCommands().filter(x => x.k === 'Modele').map(x => x.t).join(' | ') + ' / RC ' + palCommands().some(x => /^Remote Control/.test(x.t));
      Object.assign(so, { engine: 'codex', agy: true, model: 'gemini-4-neon-high' }); updateTop(); vu.google = lire(); Object.assign(so, { engine: '', agy: false, model: 'claude-opus-5-5' }); updateTop(); vu.claude = lire(); Object.assign(so, av); updateTop(); return vu; })()`);
    check(/neon/i.test(pal.google) && !/fable|haiku/i.test(pal.google) && / RC false$/.test(pal.google), 'Ctrl+K dans une session Google : les modeles de Google, pas ceux de Claude ' + pal.google.slice(0, 120));
    check(/opus/i.test(pal.claude) && / RC true$/.test(pal.claude), 'Ctrl+K dans une session Claude : inchange ' + pal.claude.slice(0, 120));
    await shot('saut');
    check(!errors.length, 'aucune erreur dans la page ' + errors.join(' | '));
  } catch (e) { ko++; console.error('  ECHEC', e.message); }
  finally { if (br) br.close(); if (srv) srv.kill(); await sleep(600); fs.rmSync(DATA, { recursive: true, force: true }); console.log(ko ? ko + ' echec(s)' : 'TOUT OK (' + ok + ')'); process.exit(ko ? 1 : 0); }
})();
