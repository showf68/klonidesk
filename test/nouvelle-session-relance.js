// Test « nouvelle session vide survit a une relance serveur + filet de recuperation de brouillon » (21/12/2026)
// Reproduit l'incident : l'utilisateur ouvre une nouvelle session, commence a ecrire son 1er message, le serveur relance.
// Avant fix : saveOpen() filtrait les sessions sans claudeSession/codexThread -> session supprimee -> retour Accueil + texte perdu.
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-new-'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-new-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ devRoot: path.resolve(ROOT, '..', '..'), autoUpdate: false }));

const PORT = 45200 + Math.floor(Math.random() * 700);
const CDP = 9450 + Math.floor(Math.random() * 350);
let TOKEN = '', pass = 0, fail = 0;

const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(cond, msg) {
  if (cond) { pass++; console.log('OK  ', msg); }
  else { fail++; console.error('FAIL', msg); }
}

function req(method, p, body) {
  return new Promise((ok, ko) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN } }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => d += c);
      res.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (e) { /* texte */ } ok({ code: res.statusCode, body: j, raw: d }); });
    });
    r.on('error', ko);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

async function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], {
    env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', ANTHROPIC_API_KEY: 'test' }),
    windowsHide: true,
  });
  srv.stderr.on('data', d => process.stderr.write('[srv] ' + d));
  for (let i = 0; i < 80; i++) {
    await sleep(200);
    try {
      const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8'));
      if (st.pid === srv.pid) { TOKEN = st.token; return srv; }
    } catch (e) { /* pas encore */ }
  }
  throw new Error('serveur non demarre');
}

async function browser() {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-new-'));
  process.on('exit', () => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* deja parti */ } });
  const ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof, 'about:blank']);
  let tgt;
  for (let i = 0; i < 60 && !tgt; i++) {
    await sleep(250);
    try { tgt = (await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json()).find(t => t.type === 'page'); } catch (e) { /* attente */ }
  }
  if (!tgt) throw new Error('Chromium non demarre');
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
  let n = 0; const wait = new Map();
  ws.onmessage = m => { const o = JSON.parse(m.data); if (o.id && wait.has(o.id)) { wait.get(o.id)(o); wait.delete(o.id); } };
  const send = (method, params) => new Promise((ok, ko) => {
    const id = ++n; wait.set(id, ok);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (wait.delete(id)) ko(new Error('CDP timeout: ' + method)); }, 20000);
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error('page: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  return {
    send, ev,
    close: () => {
      try { ws.close(); } catch (e) { /* ferme */ }
      ch.kill('SIGKILL');
      try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) { /* parti */ }
    },
  };
}

async function until(fn, ms, label) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('delai depasse: ' + label);
    await sleep(200);
  }
}

(async () => {
  let srvA, srvB, br;
  try {
    srvA = await startServer();

    // 1) Creer une nouvelle session vide (0 message envoye)
    const r1 = await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'bypassPermissions' });
    check(r1.code === 200 && r1.body && r1.body.id, 'nouvelle session vide creee (' + (r1.body && r1.body.id) + ')');
    const id = r1.body.id;

    // Verifier qu'elle est ecrite immediatement dans sessions.json avec autoTitle:true
    await until(() => {
      try { return JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')).some(x => x.id === id); }
      catch (e) { return false; }
    }, 3000, 'session vide ecrite dans sessions.json');
    const savedA = JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')).find(x => x.id === id);
    check(!!savedA && savedA.autoTitle === true, 'session vide sauvee dans sessions.json avec autoTitle:true');

    // 2) Ouvrir la page Chromium sur cette nouvelle session et commencer a ecrire un message
    br = await browser();
    await br.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN });
    await until(() => br.ev('typeof cur !== "undefined" && cur === ' + JSON.stringify(id)), 15000, 'page ouverte sur la nouvelle session');

    const draftText = 'Mon long message important en cours de redaction avant le restart serveur';
    await br.ev('input.value = ' + JSON.stringify(draftText) + '; input.dispatchEvent(new Event("input"));');
    await sleep(450);
    const storedDraft = await br.ev('(JSON.parse(localStorage.getItem("kloni.drafts") || "{}"))[' + JSON.stringify(id) + '] || ""');
    check(storedDraft === draftText, 'brouillon enregistre dans localStorage avant la relance');

    // 3) Relance a chaud du serveur (exactement comme restart-when-idle / maj locale)
    await req('POST', '/api/quit', { keep: 1 });
    await new Promise(r => { if (srvA.exitCode !== null) r(); else srvA.on('exit', r); });
    await sleep(800);
    srvB = await startServer();

    // Attendre que la page se rebranche au nouveau serveur
    await until(() => br.ev('typeof kHub !== "undefined" && kHub.up && sessions.some(s => s.id === ' + JSON.stringify(id) + ')'), 15000, 'page rebranchee apres relance');
    await sleep(1000);

    // 4) Verifier : TOUJOURS sur la meme session, PAS sur l'Accueil, texte INTACT dans input
    const stAfter = await br.ev('({ cur, welcome: !!document.querySelector("#welcome"), composerHidden: document.querySelector("#composer").style.display === "none", val: input.value, empty: (sessions.find(s => s.id === cur) || {}).empty })');
    check(stAfter.cur === id, 'apres relance : meme session toujours ouverte (' + stAfter.cur + ')');
    check(!stAfter.welcome && !stAfter.composerHidden, 'apres relance : pas de retour a l ecran d accueil et saisie toujours visible');
    check(stAfter.val === draftText, 'apres relance : texte en cours 100% intact dans la zone de saisie');
    check(stAfter.empty === true, 'apres relance : session toujours marquee empty:true');

    // Verifier aussi que sessions.json conserve autoTitle:true apres la relance
    const savedB = JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')).find(x => x.id === id);
    check(!!savedB && savedB.autoTitle === true, 'apres relance : autoTitle:true toujours preserve');

    // 5) Test du filet de secours : suppression externe de la session pendant qu'un texte est ecrit
    const r2 = await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'bypassPermissions' });
    const id2 = r2.body.id;
    await req('POST', '/api/close', { id });
    await until(() => br.ev('cur === null && !!document.querySelector("#lostdraft.on")'), 10000, 'bandeau de recuperation affiche si la session disparait');
    const lostMsg = await br.ev('JSON.parse(localStorage.getItem("kloni.lostDraft") || "{}").text || ""');
    check(lostMsg === draftText, 'filet de secours : texte sauve dans kloni.lostDraft apres disparition externe');

    // Ouvrir la 2e session et cliquer « Coller ici » dans le bandeau de recuperation
    await br.ev('openSession(' + JSON.stringify(id2) + ')');
    await sleep(300);
    const pasted = await br.ev('(() => { const b = document.querySelector("#lostdraft .rlnow"); if (!b) return "no-btn"; b.click(); return input.value; })()');
    check(pasted === draftText, 'filet de secours : clic sur « Coller ici » restaure le texte intact');
    const cleared = await br.ev('!localStorage.getItem("kloni.lostDraft") && !document.querySelector("#lostdraft.on")');
    check(cleared, 'filet de secours : bandeau ferme et kloni.lostDraft nettoye apres collage');

    // 6) Verifier qu'une fermeture volontaire de session vide NE la laisse PAS revenir au restart suivant
    await req('POST', '/api/close', { id: id2 });
    await sleep(300);
    await req('POST', '/api/quit', { keep: 1 });
    await new Promise(r => { if (srvB.exitCode !== null) r(); else srvB.on('exit', r); });
    const savedEnd = JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8'));
    check(!savedEnd.some(x => x.id === id2), 'session vide fermee volontairement ne revient pas au restart');
  } catch (e) {
    fail++; console.error('ERREUR:', e.message);
  } finally {
    if (br) br.close();
    for (const s of [srvA, srvB]) if (s && s.exitCode === null) try { s.kill('SIGKILL'); } catch (e) { /* parti */ }
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* parti */ }
    try { fs.rmSync(WORK, { recursive: true, force: true }); } catch (e) { /* parti */ }
    console.log('\nRESULTAT nouvelle-session-relance : ' + pass + '/' + (pass + fail));
    process.exit(fail ? 1 : 0);
  }
})();
