// Test « la page apres une relance du serveur » (19/11) : symptome de l’auteur = apres la mise a jour (bouton rouge,
// relance au calme), un message envoye ne s'affiche pas tant qu'on ne change pas de session, la liste ne bouge plus.
// 1) serveur A (dossier de donnees et port a part), session Haiku, page ouverte dans Chromium sans ecran (CDP)
// 2) relance pour mise a jour (/api/quit keep) puis serveur B apres RELANCE_GAP ms (systemd : RestartSec=5)
// 3) la page envoie un message (sendMsg, comme l’auteur) : sa bulle doit apparaitre, la reponse aussi, et la liste doit suivre.
// ATTENTE=1 : verifie aussi la reprise SANS envoi (evenement ping du serveur).
// MUET=1 : simule un flux mort SANS fermeture (proxy qui ne transmet pas la coupure) en gelant les flux SSE de la page.
// Usage : node test/relance-page.js   -- cout : fractions de centime (Haiku). Chromium : /usr/bin/chromium (ou CHROMIUM=...).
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

(async () => {
  let srvA, srvB, br, id, ok = false;
  try {
    srvA = await startServer();
    id = (await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'bypassPermissions', title: 'relance-page' })).body.id;
    br = await browser();
    // MUET : la page passe par un relais TCP qui, quand le serveur coupe, NE coupe PAS le cote navigateur (flux vivant mais muet),
    // comme un intermediaire (proxy, antivirus) entre Chrome et Cloudflare. Les nouvelles connexions passent normalement
    // (Host/Origin reecrits vers le port du serveur, sinon il refuse).
    let viaPort = PORT;
    if (process.env.MUET) {
      const relay = require('net').createServer(c => { const b = require('net').connect(PORT, '127.0.0.1'); c.on('data', d => b.write(Buffer.from(d.toString('latin1').split('127.0.0.1:' + viaPort).join('127.0.0.1:' + PORT), 'latin1'))); let sse = false; b.on('data', d => { if (/content-type: text\/event-stream/i.test(d.toString('latin1'))) sse = true; c.write(d); }); b.on('close', () => { if (!sse) c.end(); }); /* flux SSE : jamais ferme cote navigateur */ b.on('error', () => {}); c.on('error', () => {}); c.on('close', () => b.destroy()); });
      await new Promise(r => relay.listen(0, '127.0.0.1', r)); viaPort = relay.address().port;
    }
    await br.send('Page.navigate', { url: 'http://127.0.0.1:' + viaPort + '/?t=' + TOKEN });
    await until(() => br.ev('typeof cur !== "undefined" && cur === ' + JSON.stringify(id)), 20000, 'page ouverte sur la session');
    await br.ev('input.value = "Reponds juste : UN"; sendMsg()');
    await until(() => br.ev('[...conv.querySelectorAll(".msg-ai")].some(e => /UN/.test(e.textContent))'), 90000, 'reponse UN avant la relance');
    console.log('A : page ouverte, 1er echange affiche');
    // 19/11 « go WebSocket » : les flux doivent passer par UN WebSocket (kHub), pas par des EventSource (SSE_OK=1 : accepte le repli)
    const tr = await br.ev('typeof kHub === "undefined" ? "sans kHub" : kHub.broken ? "repli EventSource" : kHub.up ? "WebSocket (" + kHub.subs.size + " flux)" : "WebSocket pas ouvert"');
    console.log('A : transport des flux = ' + tr);
    assert(process.env.SSE_OK || /^WebSocket \(/.test(tr), 'flux pas en WebSocket : ' + tr);
    // clic sur la session DEJA affichee dans la liste : l'ecran ne doit pas etre vide puis redessine (19/11)
    const same = await br.ev('(() => { const m = conv.firstElementChild; m.__mark = 1; const it = document.querySelector("#open .item.sel"); if (!it) return "pas de ligne active"; it.click(); return new Promise(r => setTimeout(() => r(conv.firstElementChild && conv.firstElementChild.__mark === 1 ? "garde" : "redessine"), 1500)); })()');
    assert(same === 'garde', 'clic sur la session active : ' + same);
    console.log('A : clic sur la session active = rien de redessine');
    if (process.env.ATTENTE) { await until(() => br.ev('typeof esArmed !== "undefined" && esArmed'), 30000, 'premier ping recu (A)'); console.log('A : ping recu, surveillance armee'); }
    await req('POST', '/api/quit', { keep: 1 });
    await new Promise(r => { if (srvA.exitCode !== null) r(); else srvA.on('exit', r); });
    await sleep(GAP);
    srvB = await startServer();
    console.log('B demarre (' + GAP + ' ms apres l arret de A)' + (process.env.MUET ? ' - flux de la page MUETS (proxy)' : ''));
    await sleep(4000); // le temps qu'une page saine se rebranche
    if (process.env.ATTENTE) { // sans envoyer de message : seul le « ping » (20 s) peut reveler un flux muet (relance sous 50-60 s)
      await req('POST', '/api/rename', { id, title: 'renommee-sans-envoi' });
      await until(() => br.ev('sessions.some(s => s.title === "renommee-sans-envoi")'), 90000, 'liste suivie sans envoi (ping)');
      console.log('B : liste suivie sans aucun envoi (reprise par le ping)');
    }
    await br.ev('input.value = "Reponds juste : DEUX"; sendMsg()');
    await until(() => br.ev('[...conv.querySelectorAll(".msg-user")].some(e => /DEUX/.test(e.kText || e.textContent))'), 40000, 'bulle du message envoye APRES la relance');
    console.log('B : bulle du message affichee');
    const tr2 = await br.ev('typeof kHub === "undefined" ? "sans kHub" : kHub.broken ? "repli EventSource" : kHub.up ? "WebSocket (" + kHub.subs.size + " flux)" : "WebSocket pas ouvert"');
    console.log('B : transport des flux = ' + tr2);
    assert(process.env.SSE_OK || /^WebSocket \(/.test(tr2), 'flux pas en WebSocket apres la relance : ' + tr2);
    await until(() => br.ev('[...conv.querySelectorAll(".msg-ai")].some(e => /DEUX/.test(e.textContent))'), 90000, 'reponse DEUX apres la relance');
    const dup = await br.ev('[...conv.querySelectorAll(".msg-user")].filter(e => /Reponds juste : UN/.test(e.kText || e.textContent)).length');
    assert(dup === 1, 'message UN affiche ' + dup + ' fois (doublon apres reconnexion)');
    await req('POST', '/api/rename', { id, title: 'renommee-apres-relance' });
    await until(() => br.ev('sessions.some(s => s.title === "renommee-apres-relance")'), 40000, 'liste des sessions suivie apres la relance');
    // « go leger » (19/11) : la page ne recoit plus que des DIFFERENCES ; la liste qu'elle reconstruit doit egaler la liste complete du serveur
    const id2 = (await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'default' })).body.id;
    await req('POST', '/api/rename', { id: id2, title: 'deuxieme-session' });
    await sleep(1500);
    await req('POST', '/api/close', { id: id2 });
    await sleep(1500);
    const full = await new Promise(ok => { const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/list?t=' + TOKEN }, res => { let b = ''; res.setEncoding('utf8'); res.on('data', c => { b += c; const i = b.indexOf('\n\n'); if (i >= 0) { r.destroy(); ok(JSON.parse(b.slice(6, i))); } }); }); });
    const key = L => JSON.stringify(L.map(s => [s.id, s.title, !!s.later]));
    const pageL = await br.ev('JSON.stringify(sessions.map(s => [s.id, s.title, !!s.later]))');
    console.log('B : liste de la page (differences) = ' + pageL + ' | serveur = ' + key(full));
    assert(pageL === key(full), 'liste reconstruite par differences differente de la liste du serveur');
    const viaDelta = await br.ev('typeof kHub !== "undefined" && [...kHub.subs.values()].length >= 1');
    assert(viaDelta, 'pas d abonnement WebSocket actif');
    console.log('OK   relance-page : message, reponse et liste suivis apres la relance, sans doublon');
    ok = true;
  } catch (e) { console.log('ECHEC relance-page : ' + e.message); }
  if (br) br.close();
  try { if (id) await req('POST', '/api/close', { id }); } catch (e) { /* deja arrete */ }
  await sleep(3500);
  try { await req('POST', '/api/quit', {}); } catch (e) { /* deja arrete */ }
  await sleep(3000);
  for (const s of [srvA, srvB]) if (s && s.exitCode === null) s.kill();
  process.exit(ok ? 0 : 1);
})();
