// Test E2E reel (serveur isole + faux claude CLI streaming + Chromium headless) pour Side Chat (/side) :
//   1. /api/slash expose /side
//   2. /api/side/ask (JSON + SSE streaming) recoit contexte lecture seule + historique Side Chat, zero pollution du fil principal
//   3. Garde 409 si 2e question concurrente + /api/side/stop coupe proprement en gardant le debut
//   4. /api/side/clear + /api/close nettoient le fichier persiste DATA/side/<id>.json
//   5. Navigateur : module lazy side-chat non charge au boot, /side <question> ouvre et streame sans toucher #conv,
//      bouton « ↳ Saisie » colle dans #input sans envoyer, Echap ferme #sidechat, Alt+Q rouvre, bascule Haiku/Sonnet
// Usage : node test/side-chat.js
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-side-'));
const FAKE_CLAUDE = path.join(DATA, 'fake-claude.js');
const FAKE_AGY = path.join(DATA, 'fake-agy.js');
const FAKE_CODEX = path.join(DATA, 'fake-codex.js');

fs.writeFileSync(FAKE_AGY, `#!/usr/bin/env node
'use strict';
const args = process.argv.slice(2);
const pIdx = args.indexOf('-p');
const prompt = pIdx >= 0 ? args[pIdx + 1] : '';
const hasCtx = prompt.includes('SESSION PRINCIPALE :');
const text = 'Reponse[gemini] ctx=' + (hasCtx ? 1 : 0);
if (!/"command\\(\\*\\)"/.test(args[args.indexOf('--settings') + 1] || '')) { console.error('outils non coupes'); process.exit(1); }
const step = (state, d) => process.stdout.write(JSON.stringify({ event: 'step_update', step_update: { step_index: 1, state, step_type: 'agent_response', text_delta: d } }) + '\\n');
step('ACTIVE', text.slice(0, 10));
setTimeout(() => {
  step('DONE', text.slice(10));
  process.stdout.write(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: text } }) + '\\n');
  process.exit(0);
}, 40);
`, { mode: 0o755 });

fs.writeFileSync(FAKE_CODEX, `#!/usr/bin/env node
'use strict';
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', () => {
  const hasCtx = input.includes('SESSION PRINCIPALE :');
  const text = 'Reponse[codex] ctx=' + (hasCtx ? 1 : 0);
  process.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text } }) + '\\n');
  process.stdout.write(JSON.stringify({ type: 'turn.completed' }) + '\\n');
  process.exit(0);
});
`, { mode: 0o755 });

fs.writeFileSync(FAKE_CLAUDE, `#!/usr/bin/env node
'use strict';
const args = process.argv.slice(2);
const mIdx = args.indexOf('--model');
const model = mIdx >= 0 ? args[mIdx + 1] : 'haiku';
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', () => {
  const send = o => process.stdout.write(JSON.stringify(o) + '\\n');
  const hasCtx = input.includes('SESSION PRINCIPALE :');
  const hasHist = input.includes('HISTORIQUE DE CE SIDE CHAT :');
  const hasQuote = input.includes('EXTRAIT CIT');
  const hasDisk = input.includes('PORT_DISQUE_47999');
  const qTail = input.split('QUESTION ACTUELLE').pop() || input;
  const slow = qTail.includes('SLOW_SIDE_TEST');
  if (qTail.includes('SIM_QUOTA_ERR')) {
    send({ type: 'result', is_error: true, result: 'rate_limit reached (429)' });
    process.exit(1);
    return;
  }
  const reply = 'Reponse[' + model + '] ctx=' + (hasCtx ? 1 : 0) + ' hist=' + (hasHist ? 1 : 0) + ' quote=' + (hasQuote ? 1 : 0) + (hasDisk ? ' disk=1' : '');
  const mid = Math.max(4, Math.floor(reply.length / 2));
  const part1 = reply.slice(0, mid);
  const part2 = reply.slice(mid);
  send({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: part1 } } });
  if (slow) {
    setTimeout(() => {
      send({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: ' FIN_LENTE' } } });
      send({ type: 'result', result: part1 + ' FIN_LENTE', total_cost_usd: 0.0004 });
      process.exit(0);
    }, 8000);
    return;
  }
  setTimeout(() => {
    send({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: part2 } } });
    send({ type: 'result', result: reply, total_cost_usd: 0.0002 });
    process.exit(0);
  }, 60);
});
`, { mode: 0o755 });

fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ relay: false, claude: FAKE_CLAUDE, agy: FAKE_AGY, codex: FAKE_CODEX }));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
const PORT = 45900 + Math.floor(Math.random() * 500);
const CDP = 9860 + Math.floor(Math.random() * 120);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '';
let ok = 0, ko = 0;
function check(cond, msg) { if (cond) { ok++; console.log('  OK   ', msg); } else { ko++; console.error('  ECHEC', msg); } }

async function api(p, body) {
  const r = await fetch('http://127.0.0.1:' + PORT + p, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: await r.json().catch(() => null) };
}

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
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-side-'));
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

    // --- 1. Tests API serveur ---
    const created = await api('/api/new', { title: 'Test Side', cwd: ROOT });
    const sid = created.json && created.json.id;
    check(created.status === 200 && !!sid, 'session de test creee (' + sid + ')');

    const slash = await api('/api/slash?id=' + encodeURIComponent(sid));
    check(Array.isArray(slash.json) && slash.json.some(x => x.n === 'side'), '/api/slash inclut la commande /side');

    const empty = await api('/api/side?id=' + encodeURIComponent(sid));
    const mIds = (empty.json && empty.json.models || []).map(x => x.id).join(',');
    check(empty.status === 200 && empty.json.ok && empty.json.msgs.length === 0 && empty.json.model === 'haiku' && mIds === 'haiku,sonnet,gemini,codex', 'GET /api/side expose les 4 modeles (haiku,sonnet,gemini,codex)');

    // Session reprise (s.buffer vide mais journal disque codex-transcripts/<sid>.jsonl present)
    fs.mkdirSync(path.join(DATA, 'codex-transcripts'), { recursive: true });
    fs.writeFileSync(path.join(DATA, 'codex-transcripts', sid + '.jsonl'), JSON.stringify({ type: 'kloni', subtype: 'user', text: 'On utilise PORT_DISQUE_47999 ici' }) + '\n');

    // Tour 1 (JSON non-streaming) + quote + contexte disque
    const r1 = await api('/api/side/ask', { id: sid, text: 'Explique ce point', quote: 'const x = 42;', model: 'haiku' });
    check(r1.status === 200 && r1.json.ok && r1.json.msg && r1.json.msg.text === 'Reponse[haiku] ctx=1 hist=0 quote=1 disk=1', 'POST /api/side/ask JSON recoit contexte disque + extrait cite');

    // Verifier 0 pollution dans /api/session-text
    const stxt = await api('/api/session-text?id=' + encodeURIComponent(sid));
    check(!stxt.json || !stxt.json.text || !stxt.json.text.includes('Explique ce point'), 'zero pollution du fil principal');

    // Tour 2 (SSE streaming + historique + modele sonnet)
    const sseResp = await fetch('http://127.0.0.1:' + PORT + '/api/side/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN, Accept: 'text/event-stream' },
      body: JSON.stringify({ id: sid, text: 'Suite du side chat', model: 'sonnet', stream: true }),
    });
    const sseRaw = await sseResp.text();
    const events = sseRaw.split('\n\n').map(f => f.split('\n').find(l => l.startsWith('data: '))).filter(Boolean).map(l => JSON.parse(l.slice(6)));
    const deltas = events.filter(e => e.delta).map(e => e.delta).join('');
    const doneEv = events.find(e => e.done);
    check(sseResp.status === 200 && deltas === 'Reponse[sonnet] ctx=1 hist=1 quote=0 disk=1' && doneEv && doneEv.msgs.length === 4, 'POST /api/side/ask stream SSE recoit deltas + historique + Sonnet');

    // Multi-fournisseur : Gemini (agy) + Codex (codex exec) + indice de secours si quota Claude
    const rGem = await api('/api/side/ask', { id: sid, text: 'Question Gemini', model: 'gemini' });
    check(rGem.status === 200 && rGem.json.ok && rGem.json.msg && rGem.json.msg.model === 'gemini' && rGem.json.msg.text === 'Reponse[gemini] ctx=1', 'Side Chat Gemini (agy) repond avec contexte');

    const rCdx = await api('/api/side/ask', { id: sid, text: 'Question Codex', model: 'codex' });
    check(rCdx.status === 200 && rCdx.json.ok && rCdx.json.msg && rCdx.json.msg.model === 'codex' && rCdx.json.msg.text === 'Reponse[codex] ctx=1', 'Side Chat Codex (exec read-only) repond avec contexte');

    const rQuota = await api('/api/side/ask', { id: sid, text: 'SIM_QUOTA_ERR', model: 'haiku' });
    check(rQuota.status === 500 && rQuota.json && /Gemini ou Codex/.test(rQuota.json.error || ''), 'quota Claude indique la bascule vers Gemini ou Codex');

    // Concurrence 409 + /api/side/stop
    const slowP = fetch('http://127.0.0.1:' + PORT + '/api/side/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN },
      body: JSON.stringify({ id: sid, text: 'SLOW_SIDE_TEST', model: 'haiku' }),
    });
    await sleep(180);
    const conflict = await api('/api/side/ask', { id: sid, text: 'Deuxieme question pendant slow' });
    check(conflict.status === 409, '2e question concurrente refusee en 409');
    const stp = await api('/api/side/stop', { id: sid });
    const slowJson = await (await slowP).json();
    check(stp.status === 200 && stp.json.stopped === true && slowJson.ok && slowJson.stopped === true && slowJson.msg && slowJson.msg.text.includes('Reponse[haiku]'), '/api/side/stop coupe proprement et garde le debut');

    // Garde /api/send refuse /side
    const leak = await api('/api/send', { id: sid, text: '/side ne doit pas fuiter' });
    check(leak.status === 400, '/api/send refuse /side en 400 (isolation garantie)');

    // Clear pendant une generation en cours : debloque aussitot la requete en cours et vide l'historique
    const slowClrP = fetch('http://127.0.0.1:' + PORT + '/api/side/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN },
      body: JSON.stringify({ id: sid, text: 'SLOW_SIDE_TEST', model: 'haiku' }),
    });
    await sleep(160);
    const clr = await api('/api/side/clear', { id: sid });
    const slowClrJson = await (await slowClrP).json();
    const afterClr = await api('/api/side?id=' + encodeURIComponent(sid));
    check(clr.status === 200 && slowClrJson.ok && slowClrJson.stopped === true && afterClr.json.busy === false && afterClr.json.msgs.length === 0, '/api/side/clear en plein vol debloque la requete et remet a zero');

    // --- 2. Tests navigateur Chromium ---
    br = await browser(errors);
    await br.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await br.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN });
    await sleep(1400);

    // Ouvrir notre session de test et verifier que side-chat n'est PAS encore charge (lazy)
    const bootLazy = await br.ev(`(async () => {
      openSession(${JSON.stringify(sid)});
      await new Promise(r => setTimeout(r, 300));
      return { loaded: typeof window._openSideChat === 'function', hasBtn: !!document.getElementById('sidechatbtn'), uniq: document.querySelectorAll('#sidebtn').length === 1 && document.querySelectorAll('#sidechatbtn').length === 1 };
    })()`);
    check(bootLazy.loaded === false && bootLazy.hasBtn === true && bootLazy.uniq === true, 'module lazy side-chat non charge au boot + bouton #sidechatbtn unique');

    // Ouvrir Side Chat vide via #sidechatbtn : 3 puces de demarrage presentes, puis /side <question>
    const uiChips = await br.ev(`(async () => {
      document.getElementById('sidechatbtn').click();
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 80));
        if (document.querySelectorAll('#sidechat .scchip').length === 3) break;
      }
      const nChips = document.querySelectorAll('#sidechat .scchip').length;
      const nModels = document.querySelectorAll('#sidechat .scmdl button').length;
      const dbg = { nChips, nModels, open: !!(document.getElementById('sidechat') && document.getElementById('sidechat').classList.contains('on')), html: (document.querySelector('#sidechat .sclist') || {}).innerHTML || 'NONE' };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return dbg;
    })()`);
    if (uiChips.nChips !== 3 || uiChips.nModels !== 4) console.error('  DEBUG uiChips:', JSON.stringify(uiChips));
    check(uiChips.nChips === 3 && uiChips.nModels === 4, 'etat vide Side Chat affiche 3 puces rapides + 4 boutons modeles');

    // Taper /side <question> + Entree : ouvre Side Chat, streame, ne touche pas #conv
    const uiAsk = await br.ev(`(async () => {
      const inp = document.getElementById('input');
      inp.value = '/side Pourquoi ce drapeau ?';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 100));
        const sc = document.getElementById('sidechat');
        const ai = sc && sc.querySelector('.scmsg.a:not(.live) .scbub');
        if (ai && ai.textContent.includes('Reponse[')) break;
      }
      const sc = document.getElementById('sidechat');
      const ai = sc && sc.querySelector('.scmsg.a:not(.live) .scbub');
      // Fleche Haut sur saisie Side Chat vide rappelle la derniere question
      const ta = sc.querySelector('textarea');
      ta.value = '';
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      const recalled = ta.value;
      ta.value = '';
      return {
        open: !!(sc && sc.classList.contains('on')),
        mainInputEmpty: inp.value === '',
        mainConvUserCount: document.querySelectorAll('#conv .msg-user').length,
        aiText: ai ? ai.textContent.trim() : '',
        badgeN: document.getElementById('sidechatbtn').dataset.n || '',
        recalled,
      };
    })()`);
    check(uiAsk.open && uiAsk.mainInputEmpty && uiAsk.mainConvUserCount === 0 && uiAsk.aiText.includes('Reponse[haiku] ctx=1') && uiAsk.badgeN === '2' && uiAsk.recalled === 'Pourquoi ce drapeau ?', '/side <question> ouvre, streame, pastille #sidechatbtn=2, Fleche Haut rappelle, 0 pollution #conv');

    // Clic sur « ↳ Saisie » colle la reponse dans #input sans envoyer + Echap ferme + Alt+Q rouvre
    const uiActs = await br.ev(`(async () => {
      const ins = [...document.querySelectorAll('#sidechat .scact')].find(b => b.textContent.includes('Saisie'));
      if (ins) ins.click();
      const inserted = document.getElementById('input').value;
      // Echap ferme Side Chat
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const closedAfterEsc = !document.getElementById('sidechat').classList.contains('on');
      // Alt+Q rouvre Side Chat
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', altKey: true, bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 250));
      const reopened = document.getElementById('sidechat').classList.contains('on');
      const msgCount = document.querySelectorAll('#sidechat .scmsg').length;
      return { inserted, closedAfterEsc, reopened, msgCount };
    })()`);
    check(uiActs.inserted.includes('Reponse[haiku]') && uiActs.closedAfterEsc && uiActs.reopened && uiActs.msgCount === 2, '↳ Saisie + Echap ferme + Alt+Q rouvre avec historique garde');

    // Fermeture de session supprime le fichier side persiste
    const sideFile = path.join(DATA, 'side', sid + '.json');
    await sleep(300);
    await api('/api/close', { id: sid, force: true });
    check(!fs.existsSync(sideFile), 'fermeture de session supprime le fichier side persiste');

    check(errors.length === 0, '0 exception JS navigateur (' + errors.length + ')');
    if (errors.length) console.error('  erreurs JS:', errors);

    console.log('\nRESULTAT side-chat : ' + ok + ' OK, ' + ko + ' ECHEC');
    if (ko > 0) process.exitCode = 1;
  } finally {
    if (br) br.close();
    if (srv) try { srv.kill(); } catch (e) {}
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) {} }, 600);
  }
})();
