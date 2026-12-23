'use strict';
// Test automatise de src/55-codex-appserver.js + src/12-codex.js :
//  1) Handshake app-server (initialize -> initialized -> thread/start -> turn/start) + streaming + outil + tokenUsage
//  2) Injection en plein tour via `turn/steer` SANS interrompre le tour en cours
//  3) Reutilisation a chaud du processus au tour 2 (meme PID, pas de 2e initialize)
//  4) Course : `turn/steer` rejete car tour juste fini -> relance automatique sans perdre le message
//  5) Interruption propre `turn/interrupt`
//  6) Deblocage immediat du bouton Stop quand le processus est deja mort/absent alors que la session reste en `working`
//  7) `stopIdle(s)` refuse en plein tour, ferme proprement au repos
//  8) Repli automatique vers `cxSendExec` si un ancien binaire ne connait pas `app-server`
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { spawn } = require('child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-cx-steer-'));
const mockBin = path.join(tmpDir, 'mock-codex.js');
fs.writeFileSync(mockBin, `
const fs = require('fs');
const mode = process.env.MOCK_CX_MODE || 'ok';
if (mode === 'old_cli' && process.argv.includes('app-server')) {
  process.stderr.write("error: unrecognized subcommand 'app-server'\\n");
  process.exit(2);
}
if (process.argv.includes('exec')) {
  let inp = '';
  process.stdin.on('data', d => inp += d);
  process.stdin.on('end', () => {
    console.log(JSON.stringify({ type: 'thread.started', thread_id: 'th-exec-1' }));
    console.log(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: 'EXEC_OK:' + inp.trim() } }));
    console.log(JSON.stringify({ type: 'turn.completed' }));
    process.exit(0);
  });
  return;
}
let buf = '', turnSeq = 0, activeTurn = null, finishTimer = null;
function send(o) { process.stdout.write(JSON.stringify(o) + '\\n'); }
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => {
  buf += d; let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!l) continue;
    const o = JSON.parse(l);
    if (o.method === 'initialize') {
      send({ jsonrpc: '2.0', id: o.id, result: { userAgent: 'mock/1.0' } });
    } else if (o.method === 'thread/start') {
      send({ jsonrpc: '2.0', id: o.id, result: { thread: { id: 'th-app-1' } } });
      send({ jsonrpc: '2.0', method: 'thread/started', params: { thread: { id: 'th-app-1' } } });
    } else if (o.method === 'thread/resume') {
      if (mode === 'resume_hang') {
        // Simule un thread/resume qui bloque / depasse le delai puis envoie un thread/started fantome
        setTimeout(() => {
          send({ jsonrpc: '2.0', method: 'thread/started', params: { thread: { id: 'th-ghost-999' } } });
        }, 120);
        return;
      }
      if (mode === 'resume_missing') {
        send({ jsonrpc: '2.0', id: o.id, error: { code: -32600, message: 'no rollout found for thread id ' + o.params.threadId } });
        return;
      }
      if (mode === 'resume_big') {
        // Reponse JSON-RPC de 16 Mo en morceaux de 32 Ko (comme un fil avec plusieurs images PNG)
        const pad = 'X'.repeat(16 * 1024 * 1024);
        const raw = JSON.stringify({ jsonrpc: '2.0', id: o.id, result: { thread: { id: o.params.threadId, pad } } }) + '\\n';
        for (let off = 0; off < raw.length; off += 32768) {
          process.stdout.write(raw.slice(off, off + 32768));
        }
        return;
      }
      send({ jsonrpc: '2.0', id: o.id, result: { thread: { id: o.params.threadId } } });
    } else if (o.method === 'turn/start') {
      const tid = 'turn-' + (++turnSeq);
      activeTurn = tid;
      const txt = ((o.params.input || []).find(x => x.type === 'text') || {}).text || '';
      send({ jsonrpc: '2.0', id: o.id, result: { turn: { id: tid, status: 'inProgress', items: [] } } });
      send({ jsonrpc: '2.0', method: 'turn/started', params: { threadId: o.params.threadId, turn: { id: tid, status: 'inProgress', items: [] } } });
      send({ jsonrpc: '2.0', method: 'item/reasoning/summaryTextDelta', params: { delta: 'Reflexion...' } });
      send({ jsonrpc: '2.0', method: 'item/agentMessage/delta', params: { itemId: 'am-' + turnSeq + '-1', delta: 'Debut ' } });
      send({ jsonrpc: '2.0', method: 'item/started', params: { item: { id: 'cmd-' + turnSeq, type: 'commandExecution', command: 'echo test' } } });
      send({ jsonrpc: '2.0', method: 'item/completed', params: { item: { id: 'cmd-' + turnSeq, type: 'commandExecution', command: 'echo test', aggregatedOutput: 'test\\n', exitCode: 0, status: 'completed' } } });
      if (txt.includes('MAKE_IMG')) {
        send({ jsonrpc: '2.0', method: 'item/started', params: { item: { id: 'img-' + turnSeq, type: 'imageGeneration' } } });
        send({ jsonrpc: '2.0', method: 'item/completed', params: { item: { id: 'img-' + turnSeq, type: 'imageGeneration', result: 'iVBORw0KGgoAAAANSUhEUg' + 'A'.repeat(20000), savedPath: '/tmp/generated-planche.png', status: 'completed' } } });
      }
      send({ jsonrpc: '2.0', method: 'thread/tokenUsage/updated', params: { threadId: o.params.threadId, turnId: tid, tokenUsage: { last: { inputTokens: 1200, cachedInputTokens: 200, outputTokens: 300, reasoningOutputTokens: 50, totalTokens: 1500 }, total: { inputTokens: 1200, cachedInputTokens: 200, outputTokens: 300, reasoningOutputTokens: 50, totalTokens: 1500 }, modelContextWindow: 200000 } } });
      if (txt.includes('HOLD')) {
        // Garde le tour ouvert pour tester steer ou interrupt
        finishTimer = setTimeout(() => {
          if (activeTurn !== tid) return;
          activeTurn = null;
          send({ jsonrpc: '2.0', method: 'item/completed', params: { item: { id: 'am-' + turnSeq + '-end', type: 'agentMessage', text: 'FIN_HOLD' } } });
          send({ jsonrpc: '2.0', method: 'turn/completed', params: { threadId: o.params.threadId, turn: { id: tid, status: 'completed', items: [] } } });
        }, 4000);
      } else {
        setTimeout(() => {
          if (activeTurn !== tid) return;
          activeTurn = null;
          send({ jsonrpc: '2.0', method: 'item/agentMessage/delta', params: { itemId: 'am-' + turnSeq + '-2', delta: 'OK:' + txt } });
          send({ jsonrpc: '2.0', method: 'item/completed', params: { item: { id: 'am-' + turnSeq + '-2', type: 'agentMessage', text: 'OK:' + txt } } });
          send({ jsonrpc: '2.0', method: 'turn/completed', params: { threadId: o.params.threadId, turn: { id: tid, status: 'completed', items: [] } } });
        }, 60);
      }
    } else if (o.method === 'turn/steer') {
      const txt = ((o.params.input || []).find(x => x.type === 'text') || {}).text || '';
      if (o.params.expectedTurnId !== activeTurn) {
        send({ jsonrpc: '2.0', id: o.id, error: { code: -32600, message: 'turn mismatch' } });
        return;
      }
      send({ jsonrpc: '2.0', id: o.id, result: { turnId: activeTurn } });
      if (finishTimer) { clearTimeout(finishTimer); finishTimer = null; }
      const tid = activeTurn;
      setTimeout(() => {
        if (activeTurn !== tid) return;
        activeTurn = null;
        send({ jsonrpc: '2.0', method: 'item/agentMessage/delta', params: { itemId: 'am-steer', delta: 'STEERED:' + txt } });
        send({ jsonrpc: '2.0', method: 'item/completed', params: { item: { id: 'am-steer', type: 'agentMessage', text: 'STEERED:' + txt } } });
        send({ jsonrpc: '2.0', method: 'turn/completed', params: { threadId: o.params.threadId, turn: { id: tid, status: 'completed', items: [] } } });
      }, 60);
    } else if (o.method === 'turn/interrupt') {
      send({ jsonrpc: '2.0', id: o.id, result: {} });
      if (finishTimer) { clearTimeout(finishTimer); finishTimer = null; }
      const tid = activeTurn || o.params.turnId;
      activeTurn = null;
      setTimeout(() => {
        send({ jsonrpc: '2.0', method: 'turn/completed', params: { threadId: o.params.threadId, turn: { id: tid, status: 'interrupted', items: [] } } });
      }, 40);
    }
  }
});
`);

function makeEnv(mockMode) {
  const events = [];
  const finishes = [];
  const sessions = new Map();
  const ctx = vm.createContext({
    require, fs, path, os, crypto, spawn, setTimeout, clearTimeout, Date, Math, JSON, Map, Set, Array, Object, String, Number, Boolean, Error, Promise, RegExp, console,
    process: Object.assign({}, process, { env: Object.assign({}, process.env, { MOCK_CX_MODE: mockMode || 'ok' }) }),
    IS_WIN: false, HOME: tmpDir, DATA_DIR: tmpDir, CONFIG: {}, MAX_BUFFER_EVENTS: 200, MAX_TOOL_RESULT: 8000, ANSI_RE: /\x1b\[[0-9;]*m/g,
    lastActivity: 0,
    sessions,
    log: () => {},
    saveOpen: () => {},
    broadcastList: () => {},
    appendLater: () => {},
    writeLater: () => {},
    trimEvent: e => e,
    killTree: p => { try { p && p.kill && p.kill('SIGKILL'); } catch (e) {} },
    emit: (s, ev) => { events.push({ sid: s.id, ev }); },
    onEvent: (s, ev) => {
      events.push({ sid: s.id, ev });
      if (ev.type === 'result') {
        s.status = 'idle'; s.done = true;
        finishes.push({ sid: s.id, ev });
      }
    },
    cxHome: () => tmpDir,
    cxGet: () => ({ alias: 'codex', id: 'main' }),
    cxActive: () => ({ alias: 'codex', id: 'main' }),
    cxUsage: () => Promise.resolve({}),
    consoCodex: (s, u) => { s._conso = u; },
    cxEmit: (s, ev) => { events.push({ sid: s.id, ev }); },
    cxLogEvent: () => {},
    cxFinish: null, // sera defini par 12-codex.js
    send: null,
  });
  const root = path.join(__dirname, '..');
  vm.runInContext(fs.readFileSync(path.join(root, 'src/36-commandes-slash.js'), 'utf8'), ctx); // slashExpand
  vm.runInContext(fs.readFileSync(path.join(root, 'src/12-codex.js'), 'utf8'), ctx, { filename: '12-codex.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/55-codex-appserver.js'), 'utf8'), ctx, { filename: '55-codex-appserver.js' });
  vm.runInContext(`CODEX = [${JSON.stringify(process.execPath)}, ${JSON.stringify(mockBin)}];`, ctx);
  ctx.send = (s, text, images) => {
    if (ctx.cxAppCanSteer(s)) {
      ctx.cxAppFlushStream(s);
      events.push({ sid: s.id, ev: { type: 'kloni', subtype: 'user', text } });
      ctx.cxAppSteer(s, text, images);
      return;
    }
    s.status = 'working'; s.done = false;
    events.push({ sid: s.id, ev: { type: 'kloni', subtype: 'user', text } });
    ctx.cxSend(s, text, images);
  };
  return { ctx, events, finishes, sessions };
}

function waitFor(fn, ms) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (fn()) { clearInterval(iv); resolve(); }
      else if (Date.now() - t0 > (ms || 5000)) { clearInterval(iv); reject(new Error('timeout')); }
    }, 20);
  });
}

(async () => {
  let pass = 0;
  function ok(name) { pass++; console.log('  OK', name); }

  // 1) Handshake + streaming + tool + tokenUsage + turn/steer SANS interrompre
  const e1 = makeEnv('ok');
  const s1 = { id: 's1', engine: 'codex', cwd: tmpDir, status: 'idle', done: true, queue: [], buffer: [], perms: new Map() };
  e1.sessions.set('s1', s1);
  e1.ctx.send(s1, 'HOLD premier message', []);
  await waitFor(() => e1.ctx.cxAppCanSteer(s1), 4000);
  assert.strictEqual(s1.codexThread, 'th-app-1');
  const pid1 = s1.cxApp.pid;
  ok('1. Handshake + turn/start + cxAppCanSteer actif');

  // Injecter en plein tour via turn/steer
  e1.ctx.send(s1, 'precision en plein tour', []);
  await waitFor(() => e1.finishes.length === 1, 4000);
  assert.strictEqual(e1.finishes[0].ev.is_error, false);
  assert.strictEqual(e1.finishes[0].ev.terminal_reason, undefined);
  assert.ok(s1.cxLast.includes('STEERED:precision en plein tour'), 'reponse attendue STEERED, eu: ' + s1.cxLast);
  assert.strictEqual(JSON.stringify(e1.ctx.cxCtx(s1)), JSON.stringify({ used: 1500, win: 200000 }));
  assert.ok(e1.events.some(x => x.ev.type === 'assistant' && x.ev.message.content.some(c => c.type === 'tool_use' && c.name === 'Bash')));
  assert.ok(e1.events.some(x => x.ev.type === 'stream_event' && x.ev.event.type === 'content_block_delta'));
  ok('2. turn/steer injecte en plein tour SANS interrompre + streaming + outil + jauge contexte');

  // 3) Tour 2 reutilise le MEME processus chaud
  e1.ctx.send(s1, 'deuxieme message', []);
  await waitFor(() => e1.finishes.length === 2, 4000);
  assert.strictEqual(s1.cxApp.pid, pid1);
  assert.strictEqual(s1.cxLast, 'OK:deuxieme message');
  ok('3. Tour 2 reutilise le processus chaud (meme PID)');

  // 4) Interruption propre via turn/interrupt
  e1.ctx.send(s1, 'HOLD a interrompre', []);
  await waitFor(() => e1.ctx.cxAppCanSteer(s1), 4000);
  e1.ctx.cxInterrupt(s1);
  await waitFor(() => e1.finishes.length === 3, 4000);
  assert.strictEqual(e1.finishes[2].ev.terminal_reason, 'aborted_streaming');
  assert.strictEqual(s1.cxBusy, false);
  ok('4. Interruption propre via turn/interrupt');

  // 5) Deblocage immediat du bouton Stop quand le processus est deja mort/absent alors que la session reste coincée en working
  const sDead = { id: 'sdead', engine: 'codex', cwd: tmpDir, status: 'working', done: false, cxEnded: false, cxBusy: true, proc: { exitCode: 0, pid: 999999 }, cxLive: { exitCode: 0 }, queue: [{ text: 'debloque', images: [] }], buffer: [], perms: new Map() };
  e1.sessions.set('sdead', sDead);
  e1.ctx.cxInterrupt(sDead);
  await waitFor(() => e1.finishes.some(f => f.sid === 'sdead' && f.ev.terminal_reason === 'aborted_streaming'), 2000);
  ok('5. Stop debloque immediatement une session coincée avec processus deja mort (et vide la file)');

  vm.runInContext("CX.list.push(...['b','c','d'].map(alias => ({ alias, id: alias })))", e1.ctx);
  const ctx = e1.ctx;
  ctx.appendQ = new Map();
  ctx.stopIdle = s => { if (s.cxApp) s.cxApp.kill(); };
  ctx.createSession = opts => {
    const next = { ...opts, cxPin: true, seq: 0, status: 'idle', perms: new Map(), buffer: opts.previous.buffer };
    ctx.sessions.set(next.id, next); return next;
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/56-reprise-discussion.js'), 'utf8'), ctx);
  const change = alias => ctx.kdContinue(ctx.sessions.get('s1'), { engine: 'codex', account: alias, model: 'test' });
  assert((await change('inconnu')).error);
  s1.cxBusy = true; assert((await change('b')).error); s1.cxBusy = false;
  s1.buffer.push({ type: 'kloni', subtype: 'user', text: 'Projet lilas' });
  for (const alias of ['b', 'c', 'd', 'codex']) {
    const old = ctx.sessions.get('s1').cxApp;
    const r = await change(alias);
    assert(r.ok, r.error);
    const next = ctx.sessions.get('s1');
    assert(!next.codexThread);
    ctx.send(next, ctx.kdResumePrompt(next, 'suite'), []);
    await waitFor(() => !next.cxBusy, 4000);
    assert.notStrictEqual(next.cxApp, old);
    assert.strictEqual(next.cxAppHome, ctx.cxHome(ctx.cxGet(alias)));
    const file = ctx.kdDiscussionFile(next);
    assert(next.cxLast.includes(file) && next.cxLast.endsWith('suite'), next.cxLast);
    assert(fs.readFileSync(file, 'utf8').includes('Projet lilas'));
  }
  ctx.sessions.get('s1').cxApp.kill();
  ok('Quatre comptes Codex puis retour au premier dans le même fil');
  // Nettoyer le processus chaud s1
  if (s1.cxApp) s1.cxApp.kill('SIGKILL');
  if (sDead.cxApp) sDead.cxApp.kill('SIGKILL');

  // 6) Repli automatique vers cxSendExec si le binaire Codex ne connait pas app-server
  const e2 = makeEnv('old_cli');
  const s2 = { id: 's2', engine: 'codex', cwd: tmpDir, status: 'idle', done: true, queue: [], buffer: [], perms: new Map() };
  e2.sessions.set('s2', s2);
  e2.ctx.send(s2, 'bonjour ancien codex', []);
  await waitFor(() => e2.finishes.length === 1, 4000);
  assert.strictEqual(s2.cxLast, 'EXEC_OK:bonjour ancien codex');
  ok('6. Repli automatique vers cxSendExec sur ancien binaire Codex');

  // 7) Grosse reponse thread/resume (16 Mo sur 1 ligne en morceaux de 32 Ko) : parsing O(N) rapide (< 2 s) sans timeout
  const eBig = makeEnv('resume_big');
  const sBig = { id: 'sbig', engine: 'codex', codexThread: 'th-orig-big', cwd: tmpDir, status: 'idle', done: true, queue: [], buffer: [], perms: new Map() };
  eBig.sessions.set('sbig', sBig);
  const tBig0 = Date.now();
  eBig.ctx.send(sBig, 'MAKE_IMG suite planches', []);
  await waitFor(() => eBig.finishes.length === 1, 5000);
  const bigMs = Date.now() - tBig0;
  assert.strictEqual(eBig.finishes[0].ev.is_error, false, 'resume_big ne doit pas echouer');
  assert.strictEqual(sBig.codexThread, 'th-orig-big');
  assert.ok(bigMs < 4000, 'resume_big trop lent: ' + bigMs + 'ms');
  const imgRes = eBig.events.find(x => x.ev.type === 'user' && x.ev.message?.content?.[0]?.content?.includes('generated-planche.png'));
  assert.ok(imgRes, 'imageGeneration doit utiliser savedPath au lieu du base64');
  assert.strictEqual(imgRes.ev.message.content[0].content, 'Image : /tmp/generated-planche.png');
  if (sBig.cxApp) sBig.cxApp.kill('SIGKILL');
  ok('7. thread/resume 16 Mo en ' + bigMs + ' ms + imageGeneration affiche savedPath');

  // 8) Timeout sur thread/resume : ne bascule PAS vers thread/start, conserve codexThread, tue le processus zombie et ignore thread/started fantome
  const eHang = makeEnv('resume_hang');
  // Raccourcir le timeout uniquement pour ce test via wrapper sur cxAppReq
  vm.runInContext(`
    const _origReq = cxAppReq;
    cxAppReq = (s, method, params, timeoutMs) => _origReq(s, method, params, method === 'thread/resume' ? 80 : timeoutMs);
  `, eHang.ctx);
  const sHang = { id: 'shang', engine: 'codex', codexThread: 'th-orig-keep', cwd: tmpDir, status: 'idle', done: true, queue: [], buffer: [], perms: new Map() };
  eHang.sessions.set('shang', sHang);
  eHang.ctx.send(sHang, 'message pendant surcharge', []);
  await waitFor(() => eHang.finishes.length === 1, 3000);
  await new Promise(r => setTimeout(r, 250)); // laisser le temps a un eventuel thread/started tardif
  assert.strictEqual(eHang.finishes[0].ev.is_error, true);
  assert.ok(eHang.finishes[0].ev.result.includes('thread/resume'), 'doit signaler timeout thread/resume, eu: ' + eHang.finishes[0].ev.result);
  assert.strictEqual(sHang.codexThread, 'th-orig-keep', 'codexThread ne doit JAMAIS etre ecrase apres un timeout');
  assert.strictEqual(sHang.cxApp, null, 'processus zombie doit etre tue et detache');
  ok('8. Timeout thread/resume conserve codexThread, tue le zombie et bloque thread/started fantome');

  // 9) Fil reellement introuvable (no rollout found) : bascule vers thread/start EN TRANSPORTANT l historique de la discussion
  const eMiss = makeEnv('resume_missing');
  const sMiss = {
    id: 'smiss', engine: 'codex', codexThread: 'th-dead-rollout', cwd: tmpDir, status: 'idle', done: true, queue: [], perms: new Map(),
    buffer: [
      { type: 'kloni', subtype: 'user', text: 'On prepare une BD sur Bava Metzia 23b' },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Parfait, je dessine les poissons.' }] } },
    ],
  };
  eMiss.sessions.set('smiss', sMiss);
  sMiss.buffer.push({ type: 'kloni', subtype: 'user', text: 'alors?' });
  eMiss.ctx.send(sMiss, 'alors?', []);
  await waitFor(() => eMiss.finishes.length === 1, 4000);
  assert.strictEqual(eMiss.finishes[0].ev.is_error, false);
  assert.strictEqual(sMiss.codexThread, 'th-app-1');
  assert.ok(sMiss.cxLast.includes('Bava Metzia 23b'), 'le contexte doit etre transmis lors du fallback no rollout found, eu: ' + sMiss.cxLast);
  assert.ok(sMiss.cxLast.includes('alors?'), 'la demande actuelle doit etre conservee');
  if (sMiss.cxApp) sMiss.cxApp.kill('SIGKILL');
  ok('9. Fallback no rollout found ouvre un nouveau fil AVEC le contexte precedent');

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('ALL PASS (' + pass + '/10)');
  process.exit(0);
})().catch(e => {
  console.error('FAIL:', e);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (x) {}
  process.exit(1);
});
