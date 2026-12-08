// Test E2E : Ctrl+clic gauche sur un modele (haut gauche, panneau « ... », ou menu Modele)
// reprend la session en cours dans le nouveau modele/fournisseur (meme cwd, meme titre, contexte repris),
// ferme l'ancienne session uniquement apres succes, et ouvre la nouvelle conversation.
// Usage : node test/ctrl-click-handoff.js
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-ctrl-'));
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
  const errors = []; let srv, br;
  try {
    srv = await startServer();
    br = await browser(errors);
    const url = 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN;
    await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await br.send('Page.navigate', { url });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      ready = await br.ev('typeof engHandoff === "function" && Array.isArray(launchItems) && launchItems.length > 0').catch(() => false);
      if (ready) break;
      await sleep(200);
    }
    check(ready, 'page KloniDesk chargee avec engHandoff et launchItems');

    // On cree une vraie session initiale (engine=codex) + un faux transcript pour tester la reprise reelle du texte sans appeler d'API IA
    const seed = await br.ev(`(async () => {
      const r = await api('/api/new', { engine: 'codex', cwd: '/tmp', title: 'Sujet Test CtrlClic' });
      return r;
    })()`);
    check(!!seed.id, 'session initiale creee (' + (seed.id || '?') + ')');
    const trDir = path.join(DATA, 'codex-transcripts');
    fs.mkdirSync(trDir, { recursive: true });
    fs.writeFileSync(path.join(trDir, seed.id + '.jsonl'),
      JSON.stringify({ type: 'kloni', subtype: 'user', text: 'Bonjour, verifie le dossier ALPHA-42.' }) + '\n' +
      JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Dossier ALPHA-42 verifie, tout est pret.' }] } }) + '\n');
    await sleep(600);

    // Ouvrir la session initiale et intercepter uniquement /api/send (pour ne pas lancer de vrai processus IA tout en gardant /api/session-text, /api/new et /api/close 100% REELS)
    await br.ev(`(() => {
      window._sent = [];
      const origApi = window.api;
      window.api = async function(p, b) {
        if (p === '/api/send') { window._sent.push(b); return { ok: true }; }
        return origApi.apply(this, arguments);
      };
      const origApiNew = window.apiNew;
      window.apiNew = async function(b) {
        if (window._failNextNew) { window._failNextNew = false; return { error: 'simule echec creation' }; }
        return origApiNew.apply(this, arguments);
      };
      openSession(${JSON.stringify(seed.id)});
    })()`);
    await sleep(800);

    // 1) Ctrl+clic sur un bouton de lancement en haut a gauche (.lbtn) -> doit creer la nouvelle session, reprendre ALPHA-42 + titre + cwd, fermer l'ancienne et ouvrir la nouvelle
    const r1 = await br.ev(`(async () => {
      const btn = document.querySelector('#launch .lbtn');
      const targetKey = btn.dataset.key;
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 150));
        if (cur && cur !== ${JSON.stringify(seed.id)} && sessions.some(s => s.id === cur)) break;
      }
      const curS = sessions.find(s => s.id === cur);
      return { targetKey, cur, oldStillThere: sessions.some(s => s.id === ${JSON.stringify(seed.id)}), sent: window._sent.slice(), curS };
    })()`);
    check(r1.cur && r1.cur !== seed.id, '1) Ctrl+clic .lbtn haut gauche a ouvert une nouvelle session (' + r1.cur + ')');
    check(r1.oldStillThere, '1) ancienne session CONSERVEE ouverte (jamais fermee automatiquement)');
    check(r1.curS && r1.curS.cwd === '/tmp', '1) dossier cwd conserve (/tmp)');
    check(r1.curS && r1.curS.title === 'Sujet Test CtrlClic', '1) titre conserve (Sujet Test CtrlClic)');
    check(r1.sent.length === 1 && r1.sent[0].id === r1.cur && /ALPHA-42/.test(r1.sent[0].text), '1) contexte de la conversation (ALPHA-42) envoye a la nouvelle session');

    // Attendre la fin de la garde anti-double-clic (1,2 s)
    await sleep(1400);

    // 2) Ctrl+clic dans le menu Modele (#mdlbtn -> autre onglet fournisseur -> #seg button)
    const r2 = await br.ev(`(async () => {
      const prevId = cur;
      $('#mdlbtn').click();
      await new Promise(r => setTimeout(r, 250));
      const otherTab = [...document.querySelectorAll('#provtabs .ptab')].find(t => !t.classList.contains('cur'));
      if (!otherTab) return { skip: 'aucun autre onglet' };
      otherTab.click();
      await new Promise(r => setTimeout(r, 250));
      const btn = document.querySelector('#seg button');
      if (!btn) return { skip: 'aucun modele dans ' + otherTab.dataset.g };
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 150));
        if (cur && cur !== prevId) break;
      }
      return { prevId, cur, oldStillThere: sessions.some(s => s.id === prevId), tab: otherTab.dataset.g };
    })()`);
    check(!r2.skip && r2.cur && r2.cur !== r2.prevId, '2) Ctrl+clic dans la liste des modeles (' + (r2.tab || r2.skip) + ') a cree et ouvert la nouvelle session');
    check(r2.oldStillThere, '2) ancienne session CONSERVEE ouverte apres Ctrl+clic dans le menu Modele');

    // 2b) Ctrl+clic dans le panneau « ... » (#lpanel .lpr)
    await sleep(1400);
    const r2b = await br.ev(`(async () => {
      const prevId = cur;
      document.querySelector('#launch .lmore').click();
      await new Promise(r => setTimeout(r, 250));
      const btn = document.querySelector('#lpanel .lpr');
      if (!btn) return { skip: 'panneau vide' };
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 150));
        if (cur && cur !== prevId) break;
      }
      return { prevId, cur, oldStillThere: sessions.some(s => s.id === prevId) };
    })()`);
    check(!r2b.skip && r2b.cur && r2b.cur !== r2b.prevId && r2b.oldStillThere, '2b) Ctrl+clic dans le panneau « ... » reprend SANS fermer l ancienne session');

    await sleep(1400);

    // 3) Securite : si /api/new echoue lors d'un Ctrl+clic, l'ancienne session NE DOIT PAS etre fermee
    const r3 = await br.ev(`(async () => {
      const prevId = cur;
      window._failNextNew = true;
      const btn = document.querySelector('#launch .lbtn');
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      await new Promise(r => setTimeout(r, 800));
      return { prevId, cur, stillThere: sessions.some(s => s.id === prevId) };
    })()`);
    check(r3.stillThere && r3.cur === r3.prevId, '3) securite : si /api/new echoue, la session en cours est conservee intacte');

    await sleep(1400);

    // 4) Clic normal (SANS Ctrl) sur .lbtn : l'ancienne session reste ouverte (aucune regression)
    const r4 = await br.ev(`(async () => {
      const prevId = cur;
      const btn = document.querySelector('#launch .lbtn');
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: false }));
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 150));
        if (cur && cur !== prevId) break;
      }
      return { prevId, cur, oldStillThere: sessions.some(s => s.id === prevId) };
    })()`);
    check(r4.cur && r4.cur !== r4.prevId && r4.oldStillThere, '4) clic normal sans Ctrl cree une nouvelle session SANS fermer la precedente');

    await sleep(1400);

    // 5) GARDE : Clic droit (contextmenu) sur #launch .lbtn ou #lpanel .lpr NE DOIT PAS couper ni fermer la session en cours
    const r5 = await br.ev(`(async () => {
      const prevId = cur;
      const btn = document.querySelector('#launch .lbtn');
      btn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
      await new Promise(r => setTimeout(r, 400));
      document.querySelector('#launch .lmore').click();
      await new Promise(r => setTimeout(r, 200));
      const pbtn = document.querySelector('#lpanel .lpr');
      if (pbtn) pbtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
      await new Promise(r => setTimeout(r, 400));
      const x = document.querySelector('#lpanel .lpx'); if (x) x.click();
      return { prevId, cur, oldStillThere: sessions.some(s => s.id === prevId) };
    })()`);
    check(r5.cur === r5.prevId && r5.oldStillThere, '5) GARDE clic droit sur boutons modeles ne coupe ni ne ferme la session en cours');

    await sleep(400);

    // 6) GARDE : Clic milieu (mousedown + auxclick button=1) sur #launch .lbtn NE DOIT PAS fermer la session en cours (ouvre nouvelle session + presse-papiers via 39-raccourcis-souris.js)
    await sleep(1400);
    const r6 = await br.ev(`(async () => {
      const prevId = cur;
      const origClip = navigator.clipboard && navigator.clipboard.readText;
      try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => 'texte presse-papiers test' } }); } catch (e) {}
      const btn = document.querySelector('#launch .lbtn');
      btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 }));
      btn.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 150));
        if (cur && cur !== prevId) break;
      }
      return { prevId, cur, oldStillThere: sessions.some(s => s.id === prevId) };
    })()`);
    check(r6.cur && r6.cur !== r6.prevId && r6.oldStillThere, '6) clic milieu en haut a gauche ouvre une nouvelle session SANS fermer la precedente');

    // 7) Mode edition de la barre d'acces rapide : bouton Modifier, croix × pour retirer, clic/depot pour ajouter, pas de remplacement auto par les 3 derniers
    const r7 = await br.ev(`(async () => {
      document.querySelector('#launch .lmore').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#lpanel .lpedit').click();
      await new Promise(r => setTimeout(r, 150));
      const before = [...document.querySelectorAll('#launch .lbtn')].map(b => b.dataset.key);
      const hasX = document.querySelectorAll('#launch .lbtn .lrm').length === before.length && before.length > 0;
      const removedKey = before[0];
      document.querySelector('#launch .lbtn .lrm').click();
      await new Promise(r => setTimeout(r, 150));
      const afterRm = [...document.querySelectorAll('#launch .lbtn')].map(b => b.dataset.key);
      // Ajouter un modele non epingle depuis le panneau (clic en mode edition)
      const pickBtn = [...document.querySelectorAll('#lpanel .lpr')].find(b => !afterRm.includes(b.dataset.key));
      const addedKey = pickBtn ? pickBtn.dataset.key : null;
      if (pickBtn) pickBtn.click();
      await new Promise(r => setTimeout(r, 150));
      const afterAdd = [...document.querySelectorAll('#launch .lbtn')].map(b => b.dataset.key);
      // Quitter le mode edition + verifier que noteRecent ne change PAS la barre
      document.querySelector('#lpanel .lpx').click();
      await new Promise(r => setTimeout(r, 150));
      noteRecent('cx:terra');
      const afterRecent = [...document.querySelectorAll('#launch .lbtn')].map(b => b.dataset.key);
      return { hasX, removedKey, afterRm, addedKey, afterAdd, afterRecent };
    })()`);
    check(r7.hasX, '7) mode edition affiche les croix × sur la barre d acces rapide');
    check(!r7.afterRm.includes(r7.removedKey), '7) clic sur × retire le modele de l acces rapide');
    check(r7.addedKey && r7.afterAdd.includes(r7.addedKey), '7) ajout d un modele depuis le panneau « ... » vers l acces rapide');
    check(JSON.stringify(r7.afterAdd) === JSON.stringify(r7.afterRecent), '7) la barre reste fixe (plus de remplacement auto par les 3 derniers)');

    // 8) Echo local instantane (0 ms) sur un bouton rapide (#quick button) + bouton Copier sur la bulle utilisateur + bouton Copier a cote de Citer
    const r8 = await br.ev(`(async () => {
      const origApi2 = window.api;
      window.api = async function(p, b) {
        if (p === '/api/send') { await new Promise(r => setTimeout(r, 400)); return { ok: true }; }
        return origApi2.apply(this, arguments);
      };
      const qb = document.querySelector('#quick button');
      const beforeN = conv.querySelectorAll('.msg-user.localecho').length;
      if (qb) qb.click();
      const instantN = conv.querySelectorAll('.msg-user.localecho').length;
      const hasUserCopy = !!conv.querySelector('.msg-user .ucopy');
      const hasQuoteAndCopy = !!document.querySelector('#quotebtn .qb-quote') && !!document.querySelector('#quotebtn .qb-copy');
      window.api = origApi2;
      return { skip: !qb, beforeN, instantN, hasUserCopy, hasQuoteAndCopy };
    })()`);
    check(r8.skip || r8.instantN > r8.beforeN, '8) bouton rapide affiche la bulle instantanement (0 ms) avant retour serveur');
    check(r8.skip || r8.hasUserCopy, '8) bouton Copier present a cote du message envoye (.msg-user .ucopy)');
    check(r8.hasQuoteAndCopy, '8) barre de selection contient a la fois Citer et Copier (#quotebtn)');

    check(errors.length === 0, '0 exception JS pendant tous les gestes' + (errors.length ? ' : ' + errors[0] : ''));
  } catch (e) {
    ko++; console.error('  CRASH', e.stack || e.message);
  } finally {
    if (br) br.close();
    if (srv) try { srv.kill('SIGKILL'); } catch (e) {}
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} }, 400);
    console.log('\nTotal :', ok, 'OK,', ko, 'ECHEC');
    process.exit(ko ? 1 : 0);
  }
})();
