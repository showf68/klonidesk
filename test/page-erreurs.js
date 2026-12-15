// Test « la page s'ouvre sans AUCUNE erreur de script » (audit du 25/11) : une erreur a chaque chargement sur ordinateur
// (applyInfo -> renderInfo -> accRing declare dans un fichier suivant) a vecu des jours sans etre vue : tools/check-page.js ne
// voit que les appels DIRECTS au chargement. Ici : serveur isole (dossier de donnees et port a part, aucune session Claude,
// cout nul), Chromium sans ecran, page ouverte en largeur ordinateur puis telephone, clair puis sombre, menus et panneaux
// ouverts ; la moindre exception ou console.error = echec. ⛔ Jamais la touche Echap ici (Echap = « Stop Claude »).
// Usage : node test/page-erreurs.js   (Chromium : /usr/bin/chromium ou CHROMIUM=...)
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js'); // groupe Chromium arrete a toute sortie du test (06/12)
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
let PORT = 45000 + Math.floor(Math.random() * 900); const CDP = 9400 + Math.floor(Math.random() * 400);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '';

// gate : KLONIDESK_LOGIN_GATE (37-connexion-obligatoire.js) ; 'off' = interface normale meme sans compte (CI), 'on' = ecran de connexion
async function startServer(gate) {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: gate || 'off' }), windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { TOKEN = st.token; return srv; } } catch (e) { /* pas encore */ } }
  srv.kill(); throw new Error('serveur non demarre');
}
async function browser(errors) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-'));
  const ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, 'about:blank']);
  let tgt;
  for (let i = 0; i < 80 && !tgt; i++) { await sleep(250); try { tgt = (await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json()).find(t => t.type === 'page'); } catch (e) { /* pas encore */ } }
  if (!tgt) { ch.kill('SIGKILL'); throw new Error('Chromium sans ecran non demarre'); }
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
  let n = 0; const wait = new Map(); let where = '';
  ws.onmessage = m => {
    const o = JSON.parse(m.data);
    if (o.id && wait.has(o.id)) { wait.get(o.id)(o); wait.delete(o.id); return; }
    if (o.method === 'Runtime.exceptionThrown') { const d = o.params.exceptionDetails; errors.push(where + ' : ' + ((d.exception && d.exception.description) || d.text || '?').split('\n').slice(0, 3).join(' | ').slice(0, 300)); }
    // console.error de la page ; les echecs de chargement d'une ressource (404 d'un apercu d'image) n'en sont pas
    if (o.method === 'Runtime.consoleAPICalled' && o.params.type === 'error') errors.push(where + ' : console.error ' + o.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300));
  };
  const send = (method, params) => new Promise((ok, ko) => { const id = ++n; wait.set(id, ok); ws.send(JSON.stringify({ id, method, params: params || {} })); setTimeout(() => { if (wait.delete(id)) ko(new Error('CDP sans reponse : ' + method)); }, 20000); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error('page : ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result && r.result.result ? r.result.result.value : undefined; };
  await send('Runtime.enable'); await send('Page.enable');
  return { send, ev, at: w => { where = w; }, close: () => { try { ws.close(); } catch (e) { /* ferme */ } ch.kill('SIGKILL'); setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* deja parti */ } }, 500); } };
}

(async () => {
  const errors = []; let srv, br, steps = 0;
  try {
    srv = await startServer('off');
    br = await browser(errors);
    const url = 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN;
    for (const [name, w, h, mobile] of [['ordinateur', 1440, 900, false], ['telephone', 390, 844, true]]) {
      for (const theme of ['light', 'dark']) {
        const tag = name + ' ' + theme; br.at(tag + ' (chargement)');
        await br.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
        await br.send('Page.navigate', { url });
        await sleep(2500);
        const ready = await br.ev('typeof meta !== "undefined" && !!meta && !!document.querySelector("#launch").children.length');
        if (!ready) errors.push(tag + ' : la page ne finit pas de demarrer (barre de lancement vide)');
        await br.ev('(() => { try { localStorage.setItem("kloni.theme", ' + JSON.stringify(theme) + '); document.documentElement.dataset.theme = ' + JSON.stringify(theme) + '; } catch (e) {} })()');
        // chaque menu / panneau s'ouvre : c'est la que dort le code jamais execute au chargement. Fermeture = clic sur le meme bouton.
        for (const id of ['#morebtn', '#mdlbtn', '#accbtn', '#modebtn', '#tachbtn', '#kanbtn', '#gearbtn', '#infobtn', '#infobtn', '#sidebtn', '#sidebtn']) {
          br.at(tag + ' ' + id);
          const there = await br.ev('(() => { const b = document.querySelector(' + JSON.stringify(id) + '); if (!b) return false; b.click(); return true; })()');
          if (there) { steps++; await sleep(350); }
          await br.ev('(() => { for (const s of [".tkb .kbx", "#settings .x", "#settings [data-x]", ".kbx"]) { const x = document.querySelector(s); if (x) x.click(); } const st = document.querySelector("#settings"); if (st) st.classList.remove("on"); })()');
        }
        steps++;
      }
    }
    // Ecran de connexion (25/11) : aucun compte => SEUL cet ecran, et le serveur refuse d'ouvrir une session
    br.at('connexion obligatoire');
    await fetch('http://127.0.0.1:' + PORT + '/api/quit', { method: 'POST', headers: { 'X-Kloni-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
    await sleep(1200); try { fs.unlinkSync(path.join(DATA, 'server.json')); } catch (e) { /* deja parti */ }
    PORT += 1000; srv = await startServer('on'); // autre port : la page garde le jeton de l'onglet (sessionStorage) par origine
    await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await br.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN });
    await sleep(2500);
    const gate = await br.ev('(() => { const g = document.querySelector("#logingate"); if (!g) return "absent"; const r = g.getBoundingClientRect(); if (r.width < innerWidth || r.height < innerHeight) return "ne couvre pas la page"; const top = document.elementFromPoint(innerWidth - 20, 20); if (!g.contains(top)) return "un autre element passe au-dessus"; return ["claude","codex","google"].every(p => g.querySelector("#lg-cards .p-" + p + " .lg-cta")) && g.querySelector("#lg-start:disabled") ? "ok" : "choix des fournisseurs ou verrou absent"; })()');
    if (gate !== 'ok') errors.push('connexion obligatoire : ecran ' + gate);
    const nw = await fetch('http://127.0.0.1:' + PORT + '/api/new', { method: 'POST', headers: { 'X-Kloni-Token': TOKEN, 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:' + PORT }, body: '{}' });
    const nb = await nw.json().catch(() => ({}));
    if (nw.status !== 403 || !nb.needLogin) errors.push('connexion obligatoire : /api/new sans compte = ' + nw.status + ' (403 needLogin attendu)');
    steps += 2;
  } catch (e) { errors.push('banc : ' + e.message); }
  if (br) br.close();
  if (srv) { try { await fetch('http://127.0.0.1:' + PORT + '/api/quit', { method: 'POST', headers: { 'X-Kloni-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{}' }); } catch (e) { /* deja arrete */ } await sleep(800); try { srv.kill(); } catch (e) { /* parti */ } }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
  const uniq = [...new Set(errors)];
  if (uniq.length) { console.log('page-erreurs : ' + uniq.length + ' ERREUR(S)'); for (const e of uniq) console.log(' - ' + e); process.exit(1); }
  console.log('page-erreurs OK : 4 ouvertures (ordinateur, telephone, clair, sombre) + ecran de connexion, ' + steps + ' gestes, 0 erreur de script');
  process.exit(0);
})();
