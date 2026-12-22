// Test E2E reel (serveur isole + Chromium headless) pour le lot rapide inspire de T3 Code (#3, #4, #7) :
//   #3 : annoter une image collee (lazy module annotate, fleche + cadre + texte + gomme + annuler + appliquer)
//   #4 : multi-modeles Shift+clic (barre #multibar, lancement parallele de N sessions + meme prompt) + Ctrl+Entree (envoyer et passer a la suivante qui attend)
//   #7 : glisser-pour-fermer / glisser-pour-Plus-tard en rafale + Ctrl+Z annule (5 s) + /api/quota-action arm / snooze + reveil auto hors Plus tard
// Usage : node test/lot-rapide-t3.js
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-lot-'));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ relay: false }));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
const PORT = 45200 + Math.floor(Math.random() * 700);
const CDP = 9500 + Math.floor(Math.random() * 350);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '';
let ok = 0, ko = 0;
function check(cond, msg) { if (cond) { ok++; console.log('  OK   ', msg); } else { ko++; console.error('  ECHEC', msg); } }

async function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], {
    env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_ALERTS: '1', KLONIDESK_NO_HEALTH: '1', KLONIDESK_NO_CCU: '1' }),
    windowsHide: true, stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { TOKEN = st.token; return srv; } } catch (e) { /* boot */ }
  }
  srv.kill(); throw new Error('serveur non demarre');
}

async function browser(errors) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-lot-'));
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
      ready = await br.ev('typeof openSession === "function" && Array.isArray(launchItems) && launchItems.length >= 2').catch(() => false);
      if (ready) break;
      await sleep(200);
    }
    check(ready, 'page KloniDesk chargee');

    // Cree 3 sessions Codex reelles (sans appeler d'API IA) et intercepte /api/send
    const setup = await br.ev(`(async () => {
      window._sent = [];
      const origApi = window.api;
      window.api = async function(p, b) {
        if (p === '/api/send') { window._sent.push(b); return { ok: true }; }
        return origApi.apply(this, arguments);
      };
      const s1 = await api('/api/new', { engine: 'codex', cwd: '/tmp', title: 'Session Alpha' });
      const s2 = await api('/api/new', { engine: 'codex', cwd: '/tmp', title: 'Session Beta' });
      const s3 = await api('/api/new', { engine: 'codex', cwd: '/tmp', title: 'Session Gamma' });
      return [s1.id, s2.id, s3.id];
    })()`);
    check(setup.every(Boolean), '3 sessions reelles creees (' + setup.join(', ') + ')');
    await sleep(600);

    // ---- TEST #3 : Annotation d'image collee (module lazy annotate) ----
    const t3 = await br.ev(`(async () => {
      openSession(${JSON.stringify(setup[0])});
      await new Promise(r => setTimeout(r, 300));
      // Fabrique une vraie image PNG 200x120 blanche en base64
      const c = document.createElement('canvas'); c.width = 200; c.height = 120;
      const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 200, 120);
      const origB64 = c.toDataURL('image/png').split(',')[1];
      atts.push({ type: 'image/png', data: origB64, thumb: c.toDataURL('image/jpeg', 0.7) });
      renderAtts();
      const thumbImg = document.querySelector('#atts .att img');
      const edBtn = document.querySelector('#atts .att .att-ed');
      if (!thumbImg || !edBtn) return { ok: false, why: 'vignette ou bouton ed absent' };
      thumbImg.click();
      for (let i = 0; i < 40; i++) {
        if (document.querySelector('#annmod canvas') && document.querySelector('#annmod canvas').width === 200) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const cv = document.querySelector('#annmod canvas');
      if (!cv || cv.width !== 200) return { ok: false, why: 'modale annotate non chargee' };
      const r = cv.getBoundingClientRect();
      // Dessine une fleche diagonale
      cv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerId: 1, clientX: r.left + 20, clientY: r.top + 20 }));
      cv.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, buttons: 1, pointerId: 1, clientX: r.left + 160, clientY: r.top + 90 }));
      cv.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, buttons: 0, pointerId: 1, clientX: r.left + 160, clientY: r.top + 90 }));
      document.querySelector('#annmod .ann-btn.prim').click();
      await new Promise(r => setTimeout(r, 150));
      return {
        ok: !document.querySelector('#annmod'),
        changed: atts[0].data !== origB64,
        annotated: !!atts[0].annotated,
        hasOrig: atts[0].origData === origB64,
        hasEditedClass: !!document.querySelector('#atts .att.edited'),
      };
    })()`);
    check(t3.ok && t3.changed && t3.annotated && t3.hasOrig && t3.hasEditedClass, '#3 annotation image : lazy load + fleche + aplatissement + conservation original + badge .edited');

    // ---- TEST #4A : Multi-modeles Shift+clic ----
    const t4a = await br.ev(`(async () => {
      atts = []; renderAtts();
      window._sent = [];
      const btns = [...document.querySelectorAll('#launch .lbtn')];
      if (btns.length < 2) return { ok: false, why: 'moins de 2 boutons modele' };
      btns[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      btns[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      await new Promise(r => setTimeout(r, 150));
      const bar = document.querySelector('#multibar');
      const mpickCount = document.querySelectorAll('#launch .lbtn.mpick').length;
      if (!bar || mpickCount !== 2) return { ok: false, why: 'multibar ou mpick KO: ' + mpickCount };
      const ta = bar.querySelector('#multiinp');
      ta.value = 'Prompt comparatif PARALLELE-99';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      const beforeN = sessions.length;
      bar.querySelector('.mb-go').click();
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 150));
        if (window._sent.length >= 2 && sessions.length >= beforeN + 2) break;
      }
      return {
        ok: true,
        barClosed: !document.querySelector('#multibar'),
        sentCount: window._sent.length,
        samePrompt: window._sent.every(x => x.text === 'Prompt comparatif PARALLELE-99'),
        distinctIds: new Set(window._sent.map(x => x.id)).size === 2,
        keptOld: sessions.length >= beforeN + 2,
        beforeN, afterN: sessions.length,
      };
    })()`);
    check(t4a.ok && t4a.barClosed && t4a.sentCount === 2 && t4a.samePrompt && t4a.distinctIds && t4a.keptOld, '#4A Shift+clic multi-modeles : 2 sessions creees en parallele avec le meme prompt sans fermer les anciennes' + (t4a.ok && t4a.sentCount === 2 && t4a.keptOld ? '' : ' ' + JSON.stringify(t4a)));

    // ---- TEST #4B : Ctrl+Entree (envoyer et passer a la session suivante qui attend) ----
    const t4b = await br.ev(`(async () => {
      window._sent = [];
      const targetId = ${JSON.stringify(setup[1])};
      openSession(${JSON.stringify(setup[0])});
      await new Promise(r => setTimeout(r, 250));
      const targetS = sessions.find(x => x.id === targetId);
      if (targetS) targetS.unread = true;
      input.value = 'Envoi rapide Ctrl+Entree';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 300));
      return {
        sentOk: window._sent.length === 1 && window._sent[0].id === ${JSON.stringify(setup[0])} && window._sent[0].text === 'Envoi rapide Ctrl+Entree',
        jumped: cur !== ${JSON.stringify(setup[0])},
        jumpedToUnread: cur === targetId,
      };
    })()`);
    check(t4b.sentOk && t4b.jumped && t4b.jumpedToUnread, '#4B Ctrl+Entree : message envoye sur la session d origine + bascule immediate sur la session non lue');

    // ---- TEST #7A : Balayage glisser-pour-fermer + Ctrl+Z annule ----
    const t7a = await br.ev(`(async () => {
      sigOpen = ''; renderLive();
      await new Promise(r => setTimeout(r, 200));
      const rows = [...document.querySelectorAll('#open .item[data-id]')];
      if (rows.length < 3) return { ok: false, why: 'pas assez de lignes: ' + rows.length };
      const r0 = rows[0], r1 = rows[1];
      const b0 = r0.querySelector('button.x') || r0.querySelector('button.fclose');
      const rect0 = r0.getBoundingClientRect(), rect1 = r1.getBoundingClientRect();
      const id0 = r0.dataset.id, id1 = r1.dataset.id;
      b0.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, clientX: rect0.right - 10, clientY: rect0.top + 8 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, buttons: 1, clientX: rect1.right - 10, clientY: rect1.top + rect1.height / 2 }));
      const hitsDuring = document.querySelectorAll('#open .item.sweep-hit').length;
      const badgeTxt = (document.querySelector('#sweepbadge') || {}).textContent || '';
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, buttons: 0, clientX: rect1.right - 10, clientY: rect1.top + rect1.height / 2 }));
      await new Promise(r => setTimeout(r, 150));
      const hiddenBoth = closing.has(id0) && closing.has(id1);
      const undoVisible = document.querySelector('#undo').classList.contains('on');
      // Ctrl+Z annule le lot
      if (document.activeElement) document.activeElement.blur();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 150));
      const restoredBoth = !closing.has(id0) && !closing.has(id1) && !document.querySelector('#undo').classList.contains('on');
      return { ok: true, hitsDuring, badgeTxt, hiddenBoth, undoVisible, restoredBoth };
    })()`);
    check(t7a.ok && t7a.hitsDuring === 2 && /2 sessions/.test(t7a.badgeTxt) && t7a.hiddenBoth && t7a.undoVisible && t7a.restoredBoth, '#7A drag-to-settle (2 lignes) + toast Annuler + Ctrl+Z restaure les 2 sessions');

    // ---- TEST #7B : /api/quota-action arm + snooze + carte quota UI ----
    const t7b = await br.ev(`(async () => {
      const sid = ${JSON.stringify(setup[2])};
      openSession(sid);
      await new Promise(r => setTimeout(r, 250));
      // 0. Temoin negatif P0 : sans quota atteint, arm/snooze doit etre refuse (409)
      const rReject = await api('/api/quota-action', { id: sid, action: 'snooze' });
      // 1. Armer la reprise auto (carte quota recuperee)
      const rArm = await api('/api/quota-action', { id: sid, action: 'arm', recovered: true });
      // 2. Mettre en veille jusqu'au reset (passe en Plus tard en gardant quotaAt)
      const rSnooze = await api('/api/quota-action', { id: sid, action: 'snooze' });
      for (let i = 0; i < 20; i++) {
        const s0 = sessions.find(x => x.id === sid);
        if (s0 && s0.later && s0.quotaAt > Date.now()) break;
        await new Promise(r => setTimeout(r, 150));
      }
      const sObj = sessions.find(x => x.id === sid);
      // 3. Rendu UI d'une carte quota recuperee (manual) -> doit montrer bouton .qc-arm, puis apres arm -> montrer .qc-snooze et .qc-cancel
      renderQuotaCard({ at: 0, engine: 'codex', account: 'test', msg: 'usage limit', recovered: true });
      const cards = document.querySelectorAll('#conv .qcard');
      const card = cards[cards.length - 1];
      const armBtnVisible = card && card.querySelector('.qc-arm') && card.querySelector('.qc-arm').style.display !== 'none';
      updateQuotaCards({ armed: true, at: Date.now() + 600000 });
      const snoozeBtnVisible = card && card.querySelector('.qc-snooze') && card.querySelector('.qc-snooze').style.display !== 'none';
      // Nettoyage : annuler le timer serveur
      await api('/api/quota-action', { id: sid, action: 'cancel' });
      return {
        rejectOk: !!(rReject && rReject.error),
        armOk: !!(rArm && rArm.ok && rArm.at > Date.now()),
        snoozeOk: !!(rSnooze && rSnooze.ok && rSnooze.snoozed && rSnooze.at > Date.now()),
        inLaterWithQuota: !!(sObj && sObj.later && sObj.quotaAt > Date.now()),
        armBtnVisible,
        snoozeBtnVisible,
      };
    })()`);
    check(t7b.rejectOk && t7b.armOk && t7b.snoozeOk && t7b.inLaterWithQuota && t7b.armBtnVisible && t7b.snoozeBtnVisible, '#7B quota-action : garde 409 sans quota + arm/snooze -> Plus tard avec quotaAt + boutons UI Reprendre/Veille');

    check(errors.length === 0, '0 exception JS pendant tout le test' + (errors.length ? ' (' + errors[0] + ')' : ''));
    console.log('\nTotal : ' + ok + ' OK, ' + ko + ' ECHEC');
    process.exitCode = ko ? 1 : 0;
  } finally {
    if (br) br.close();
    if (srv) try { srv.kill(); } catch (e) {}
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} }, 400);
  }
})().catch(e => { console.error('FATAL :', e); process.exit(1); });
