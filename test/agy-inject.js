'use strict';
// Test (11/12/2026) : injection en plein tour sur Google (agy acp).
// Couvre les 2 bugs prouves en production + sondes :
//  1) Post-relance (relayReattach) + agyInject : l'ancien prompt clos en 19 ms ne doit PAS terminer le tour.
//  2) Rafale hors-ordre (id=13 resolu avant id=12) : le tour ne finit que quand PLUS AUCUN session/prompt n'est en vol.
//  3) Temoin positif post-relance sans injection, injection simple, erreur sur injection concurrente, recover permission.
// Usage : node test/agy-inject.js
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const ROOT = path.join(__dirname, '..');

function loadAgy() {
  const finishes = [], sent = [], emitted = [], logs = [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-agyinj-'));
  const ctx = {
    console, require, process: Object.assign({}, process, { env: Object.assign({}, process.env, { KLONIDESK_NO_ALERTS: '1' }) }),
    Buffer, setTimeout, clearTimeout, setInterval, clearInterval,
    path, fs, os, crypto: require('crypto'), URL,
    __dirname: ROOT,
    DATA_DIR: tmpDir, HOME: tmpDir, IS_WIN: process.platform === 'win32',
    CONFIG: {}, SETTINGS: {}, MAX_TOOL_RESULT: 8000, USER_NAME: 'Test',
    ALIAS_RE: /^[\w ._-]{1,24}$/, ANSI_RE: /\x1b\[[0-9;]*m/g,
    lastActivity: 0,
    sessions: new Map(),
    log: (...a) => logs.push(a.join(' ')),
    emit: (s, ev) => emitted.push(ev),
    cxEmit: (s, ev) => emitted.push(ev),
    trimEvent: o => o,
    broadcastList: () => {},
    saveOpen: () => {},
    killTree: () => {},
    cxFinish: (s, err, msg, aborted) => {
      s.status = 'idle'; s.done = !err;
      finishes.push({ err: !!err, msg: msg || '', aborted: !!aborted, last: s.cxLast || '' });
    },
    send: (s, text, images) => sent.push({ text, images }),
    freeAlias: p => p + '1',
    spawn: () => { throw new Error('spawn interdit dans ce test'); },
    execFile: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '36-commandes-slash.js'), 'utf8'), ctx); // slashExpand
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '44-comptes-google.js'), 'utf8')
    + '\n;this.agyOnAcp=agyOnAcp;this.agySend=agySend;this.agyInject=agyInject;this.agyPromptsInFlight=agyPromptsInFlight;this.agyRecoverBlockedPrompt=agyRecoverBlockedPrompt;this.GG=GG;this.AGY=AGY;', ctx, { filename: '44-comptes-google.js' });
  // Fake compte Google connecte + binaire AGY
  const acc = { alias: 'g1', id: 'g1' };
  const h = path.join(tmpDir, 'google-homes', 'g1', '.gemini', 'antigravity-cli');
  fs.mkdirSync(h, { recursive: true });
  fs.writeFileSync(path.join(h, 'antigravity-oauth-token'), '{"access_token":"fake_token_123456"}');
  ctx.GG.list = [acc]; ctx.GG.active = 'g1';
  vm.runInContext('AGY = "agy-fake";', ctx);
  return { ctx, finishes, sent, emitted, logs, cleanup: () => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {} } };
}

function makeSess(ctx) {
  const written = [];
  const proc = { stdin: { writable: true, write: d => { written.push(JSON.parse(String(d).trim())); return true; } } };
  const s = {
    id: 's1', cwd: os.tmpdir(), agy: true, engine: 'codex', model: 'gemini-4-hydrogen-low', effort: 'low', mode: 'bypassPermissions',
    status: 'working', codexThread: 'thr-1', cxAccount: 'g1', account: 'g1',
    acpProc: proc, proc, cxLive: proc, acpReady: true, acpSeq: 1000, acpWait: new Map(),
    acpAppliedModel: 'gemini-4-hydrogen', acpAppliedEffort: 'low', acpAppliedMode: 'accept-edits', acpSkip: true, // processus deja lance dans le bon mode
    acpBusy: true, cxEnded: false, cxAborted: false, cxLast: '', cxTurn: 1,
    perms: new Map(), queue: [],
  };
  ctx.sessions.set(s.id, s);
  return { s, written };
}

const tick = () => new Promise(r => setTimeout(r, 10));
let fail = 0;
const ok = (name, cond, detail) => { console.log((cond ? 'OK    ' : 'ECHEC ') + name + (cond ? '' : ' -> ' + detail)); if (!cond) fail++; };

(async () => {
  // 1) Post-relance (relayReattach) + injection : l'ancien prompt clos en 19 ms ne termine PAS le tour
  {
    const env = loadAgy();
    const { s, written } = makeSess(env.ctx);
    s.acpOrphanPrompt = true; // etat pose par relayReattach
    const pInj = env.ctx.agyInject(s, 'nouvelle consigne', []);
    await tick();
    const injId = written.find(w => w.method === 'session/prompt').id;
    // L'ancien prompt (id=50 d'avant la relance, absent de s.acpWait) repond end_turn 19 ms apres
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: 50, result: { stopReason: 'end_turn' } });
    await tick();
    ok('1a. post-relance + inject : ancien prompt (id=50) ne clôt PAS le tour', env.finishes.length === 0 && s.acpBusy === true && s.cxEnded === false, JSON.stringify({ fin: env.finishes, busy: s.acpBusy, ended: s.cxEnded }));
    // Le vrai resultat arrive sur injId
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'FINAL_POST_RELANCE' } } } });
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: injId, result: { stopReason: 'end_turn' } });
    await pInj;
    ok('1b. post-relance + inject : le tour clôt a la fin du vrai prompt', env.finishes.length === 1 && env.finishes[0].last === 'FINAL_POST_RELANCE' && s.acpBusy === false, JSON.stringify(env.finishes));
    env.cleanup();
  }

  // 2) Temoin positif : post-relance SANS injection -> l'ancien prompt clôt bien le tour
  {
    const env = loadAgy();
    const { s } = makeSess(env.ctx);
    s.acpOrphanPrompt = true;
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'FIN_SANS_INJECT' } } } });
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: 50, result: { stopReason: 'end_turn' } });
    await tick();
    ok('2. post-relance sans injection : ancien prompt (id=50) conclut bien le tour', env.finishes.length === 1 && env.finishes[0].last === 'FIN_SANS_INJECT' && s.acpBusy === false && s.acpOrphanPrompt === false, JSON.stringify(env.finishes));
    env.cleanup();
  }

  // 3) Rafale hors-ordre (sonde task-173) : id=10, 11, 12, 13 ; resolution 10 -> 11 -> 13 -> 12
  {
    const env = loadAgy();
    const { s, written } = makeSess(env.ctx);
    s.acpBusy = false;
    const p0 = env.ctx.agySend(s, 'tour 1', []);
    await tick();
    const p1 = env.ctx.agyInject(s, 'msg 1', []);
    const p2 = env.ctx.agyInject(s, 'msg 2', []);
    const p3 = env.ctx.agyInject(s, 'msg 3', []);
    await tick();
    const ids = written.filter(w => w.method === 'session/prompt').map(w => w.id);
    ok('3a. 4 session/prompt envoyes', ids.length === 4, JSON.stringify(ids));
    // agy acp resout 0, puis 1, puis 3 (le DERNIER envoye !) AVANT 2
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[0], result: { stopReason: 'end_turn' } });
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[1], result: { stopReason: 'end_turn' } });
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[3], result: { stopReason: 'end_turn' } });
    await Promise.all([p0, p1, p3]);
    ok('3b. rafale hors-ordre : resolution du dernier envoye (ids[3]) ne clôt PAS tant que ids[2] tourne', env.finishes.length === 0 && s.acpBusy === true && s.cxEnded === false, JSON.stringify({ fin: env.finishes, busy: s.acpBusy, inFlight: env.ctx.agyPromptsInFlight(s) }));
    // Maintenant ids[2] termine avec la vraie reponse
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'TOUT_FAIT_HORS_ORDRE' } } } });
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[2], result: { stopReason: 'end_turn' } });
    await p2;
    ok('3c. rafale hors-ordre : tour conclu quand le dernier prompt en vol (ids[2]) finit', env.finishes.length === 1 && env.finishes[0].last === 'TOUT_FAIT_HORS_ORDRE' && s.acpBusy === false, JSON.stringify(env.finishes));
    env.cleanup();
  }

  // 4) Injection simple normale (ids[0] puis ids[1])
  {
    const env = loadAgy();
    const { s, written } = makeSess(env.ctx);
    s.acpBusy = false;
    const p0 = env.ctx.agySend(s, 'tour 1', []);
    await tick();
    const p1 = env.ctx.agyInject(s, 'precision', []);
    await tick();
    const ids = written.filter(w => w.method === 'session/prompt').map(w => w.id);
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[0], result: { stopReason: 'end_turn' } });
    await p0;
    ok('4a. injection simple : fin de ids[0] laisse le tour actif', env.finishes.length === 0 && s.acpBusy === true, JSON.stringify(env.finishes));
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'OK_SIMPLE' } } } });
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[1], result: { stopReason: 'end_turn' } });
    await p1;
    ok('4b. injection simple : fin de ids[1] conclut le tour', env.finishes.length === 1 && env.finishes[0].last === 'OK_SIMPLE' && s.acpBusy === false, JSON.stringify(env.finishes));
    env.cleanup();
  }

  // 5) Erreur JSON-RPC sur une injection alors que ids[0] tourne encore : ne coupe PAS ids[0]
  {
    const env = loadAgy();
    const { s, written } = makeSess(env.ctx);
    s.acpBusy = false;
    const p0 = env.ctx.agySend(s, 'tour 1', []);
    await tick();
    const p1 = env.ctx.agyInject(s, 'inject rejetee', []);
    await tick();
    const ids = written.filter(w => w.method === 'session/prompt').map(w => w.id);
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[1], error: { code: -32000, message: 'busy' } });
    await p1;
    ok('5a. erreur sur injection concurrente : ne termine PAS le tour actif', env.finishes.length === 0 && s.acpBusy === true, JSON.stringify(env.finishes));
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'TOUR1_SURVIVANT' } } } });
    env.ctx.agyOnAcp(s, { jsonrpc: '2.0', id: ids[0], result: { stopReason: 'end_turn' } });
    await p0;
    ok('5b. erreur sur injection concurrente : tour 1 conclut proprement sans erreur', env.finishes.length === 1 && !env.finishes[0].err && env.finishes[0].last === 'TOUR1_SURVIVANT', JSON.stringify(env.finishes));
    env.cleanup();
  }

  // 6) agyRecoverBlockedPrompt : ne reveille PAS l'ancien agySend en faux cxFinish
  {
    const env = loadAgy();
    const { s } = makeSess(env.ctx);
    s.acpBusy = false;
    const p0 = env.ctx.agySend(s, 'tour bloque', []);
    await tick();
    const rec = env.ctx.agyRecoverBlockedPrompt(s, 'nouveau', []);
    await p0;
    ok('6. agyRecoverBlockedPrompt : 0 faux cxFinish, message remis en file', rec === true && env.finishes.length === 0 && s.acpBusy === true && s.queue.length === 1 && s.queue[0].text === 'nouveau', JSON.stringify({ rec, fin: env.finishes, q: s.queue }));
    if (s.acpCancelTimer) clearTimeout(s.acpCancelTimer);
    env.cleanup();
  }

  console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK (agy-inject)');
  process.exit(fail ? 1 : 0);
})();
