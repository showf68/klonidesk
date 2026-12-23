'use strict';
// Test dedie : (1) Panneau Ressources Mix V2 (bandeau PC RAM/IO/CPU + fournisseur gauche / compte droite + 2 blocs Quota | Contexte)
// (2) Insertion d'un message envoye en cours de streaming : jamais de coupure en plein mot (Google, Codex, Claude).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
let pass = 0;
function ok(label, cond, detail) {
  if (!cond) { console.error('FAIL  ' + label + (detail ? ' : ' + detail : '')); process.exit(1); }
  console.log('OK    ' + label);
  pass++;
}

// =========================================================================
// PARTIE 1 : Report de la bulle utilisateur a la fin du bloc courant (serveur)
// =========================================================================
function buildServerSandbox() {
  const ctx = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, Buffer, Date, Math, JSON, Map, Set, RegExp, Promise, Object, Array, String, Number, Error,
    fs, path, os: require('os'), crypto: require('crypto'),
    IS_WIN: false, SETTINGS: {}, MAX_TOOL_RESULT: 8000,
    sessions: new Map(),
    lastActivity: 0,
    emitted: [],
    logged: [],
    injected: [],
    steered: [],
    written: [],
    log: () => {},
    saveOpen: () => {},
    broadcastList: () => {},
    effortOnceBegin: () => {},
    effortOnceEnd: () => {},
    trimEvent: o => o,
    bgTask: () => {},
    usageLedger: () => {},
    browserSeen: () => {},
    browserLearn: () => {},
    sentKeep: () => {},
    saveRate: () => {},
    lockBypass: () => true,
    forceBypass: () => {},
    pushOnWaiting: () => {},
    pushOnDone: () => {},
    recapTurn: () => {},
    setFin: () => {},
    quotaGuard: () => {},
    applyPendingAccount: () => {},
    stopIdle: () => {},
    control: () => {},
    memDefer: () => {},
    startProcess: () => {},
    kdResumePrompt: (s, t) => t,
    cxSend: () => {},
    cxUsage: () => Promise.resolve(),
    cxGet: () => null,
    cxActive: () => null,
    ggGet: () => null,
    ggToolName: n => n,
    ggToolInput: (n, i) => i || {},
    ggToolOutput: () => '',
    cxLogEvent: (s, ev) => { ctx.logged.push(ev); },
    emit: (s, ev, save = true) => {
      ctx.emitted.push(ev);
      if (save) s.buffer.push(ev);
    },
    cxEmit: (s, ev) => {
      ctx.emitted.push(ev);
      s.buffer.push(ev);
    },
    writeLine: (s, obj) => { ctx.written.push(obj); },
  };
  vm.createContext(ctx);
  // Charger les fonctions concernees (07-dictee, 44-comptes-google, 55-codex-appserver, 12-codex, 02-sessions)
  const loadSlice = (rel, reStart, reEnd) => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const i = reStart ? src.search(reStart) : 0;
    const j = reEnd ? src.indexOf(reEnd, Math.max(0, i)) : src.length;
    assert(i >= 0, 'Introuvable ' + reStart + ' dans ' + rel);
    vm.runInContext(src.slice(i, j >= 0 ? j : src.length), ctx, { filename: rel });
  };
  loadSlice('src/07-dictee.js', /function imgPreview\(/, '\nfunction answerPerm(');
  loadSlice('src/44-comptes-google.js', /function agyFlushStream\(/, '\n// Applique modele');
  loadSlice('src/55-codex-appserver.js', /function cxAppEnsureStream\(/, '\nfunction cxAppToolName(');
  // Extraire cxAppIsToolItem + cxAppToolName + cxAppToolInput + cxAppOnMsg? On teste directement EnsureStream + FlushStream + send
  // Extraire onEvent de 02-sessions.js
  loadSlice('src/02-sessions.js', /function onEvent\(/, '\nfunction createSession(');
  loadSlice('src/12-codex.js', /function cxFinish\(/, '\n// Compatibilit');
  // Stubs agyInject / cxAppCanSteer / cxAppSteer
  ctx.agyInject = (s, text, images) => { ctx.injected.push({ id: s.id, text, images }); };
  ctx.cxAppCanSteer = s => !!(s && s.cxApp && s.cxBusy);
  ctx.cxAppSteer = (s, text, images) => { ctx.steered.push({ id: s.id, text, images }); };
  return ctx;
}

// Test 1 : Google (agyInject) en plein milieu d'un mot ("tele" + "chargement")
{
  const ctx = buildServerSandbox();
  const s = { id: 'g1', engine: 'codex', agy: true, acpBusy: true, acpReady: true, acpProc: {}, codexThread: 'th1', cxTurn: 1, buffer: [], perms: new Map() };
  const st1 = ctx.agyEnsureStream(s, 'text');
  st1.text += '1. Likta release : télé';
  ctx.emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st1.openIdx, delta: { type: 'text_delta', text: '1. Likta release : télé' } } }, false);
  // L'utilisateur envoie un message en plein milieu du mot !
  ctx.send(s, 'regarde les apps en arriere plan', []);
  ok('1a. Google : agyInject appele tout de suite', ctx.injected.length === 1 && ctx.injected[0].text === 'regarde les apps en arriere plan');
  ok('1b. Google : bulle utilisateur NON emise avant fin du bloc', !s.buffer.some(e => e.type === 'kloni' && e.subtype === 'user'));
  ok('1c. Google : bloc stream reste ouvert (meme mid)', s.acpStream && s.acpStream.mid === st1.mid && s.acpStream.openKind === 'text');
  // Suite du mot arrive dans le MEME bloc
  const st2 = ctx.agyEnsureStream(s, 'text');
  st2.text += "chargement de l'artefact CI";
  ctx.emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st2.openIdx, delta: { type: 'text_delta', text: "chargement de l'artefact CI" } } }, false);
  // Fin naturelle du bloc (ex. appel d'outil ou fin de tour)
  ctx.agyFlushStream(s);
  const asstIdx = s.buffer.findIndex(e => e.type === 'assistant');
  const userIdx = s.buffer.findIndex(e => e.type === 'kloni' && e.subtype === 'user');
  ok('1d. Google : un seul bloc assistant intact', s.buffer.filter(e => e.type === 'assistant').length === 1 && s.buffer[asstIdx].message.content[0].text === "1. Likta release : téléchargement de l'artefact CI");
  ok('1e. Google : bulle utilisateur inseree APRES le bloc complet', asstIdx >= 0 && userIdx === asstIdx + 1);
  ok('1f. Google : ordre journal disque identique (assistant puis user)', ctx.logged.length === 1 && ctx.logged[0].text === 'regarde les apps en arriere plan');
}

// Test 2 : Google transition thinking -> text avec message utilisateur en attente
{
  const ctx = buildServerSandbox();
  const s = { id: 'g2', engine: 'codex', agy: true, acpBusy: true, acpReady: true, acpProc: {}, codexThread: 'th2', cxTurn: 1, buffer: [], perms: new Map() };
  const st1 = ctx.agyEnsureStream(s, 'thinking');
  st1.think += 'Je reflechis aux 3 axes';
  ctx.send(s, 'ajoute aussi les apps inutiles', []);
  ok('2a. Google thinking : bulle differee pendant la reflexion', s.buffer.length === 0);
  // La reflexion finit et le texte commence -> frontiere naturelle de bloc
  const st2 = ctx.agyEnsureStream(s, 'text');
  st2.text += 'Voici ma reponse complete.';
  ctx.agyFlushStream(s);
  const types = s.buffer.map(e => e.type === 'kloni' ? 'user' : (e.message.content[0].type));
  ok('2b. Google thinking->text : ordre propre [thinking, user, text]', JSON.stringify(types) === JSON.stringify(['thinking', 'user', 'text']), JSON.stringify(types));
}

// Test 3 : Codex (cxAppSteer) en plein milieu d'un mot
{
  const ctx = buildServerSandbox();
  const s = { id: 'x1', engine: 'codex', cxApp: true, cxBusy: true, cxTurn: 1, buffer: [], perms: new Map() };
  const st1 = ctx.cxAppEnsureStream(s, 'text', 'item_1');
  st1.text += '1. Likta release : télé';
  ctx.send(s, 'pense aussi a nettoyer le tel', []);
  ok('3a. Codex : cxAppSteer appele tout de suite', ctx.steered.length === 1);
  ok('3b. Codex : bulle utilisateur NON emise mid-word', !s.buffer.some(e => e.type === 'kloni' && e.subtype === 'user'));
  const st2 = ctx.cxAppEnsureStream(s, 'text', 'item_1');
  st2.text += 'chargement OK';
  ctx.cxAppFlushStream(s, '1. Likta release : téléchargement OK');
  const asstIdx = s.buffer.findIndex(e => e.type === 'assistant');
  const userIdx = s.buffer.findIndex(e => e.type === 'kloni' && e.subtype === 'user');
  ok('3c. Codex : mot intact dans un seul bloc assistant', s.buffer[asstIdx].message.content[0].text === '1. Likta release : téléchargement OK');
  ok('3d. Codex : bulle utilisateur strictement apres le bloc', asstIdx === 0 && userIdx === 1);
}

// Test 4 : Claude Code en plein content_block_start (text)
{
  const ctx = buildServerSandbox();
  const s = { id: 'c1', engine: 'claude', proc: { stdin: { writable: true } }, status: 'working', buffer: [], perms: new Map() };
  ctx.onEvent(s, { type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } });
  ctx.onEvent(s, { type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
  ctx.send(s, 'rajoute ce detail', []);
  ok('4a. Claude : writeLine envoye tout de suite au processus', ctx.written.length === 1 && ctx.written[0].type === 'user');
  ok('4b. Claude : bulle utilisateur differee tant que le bloc est ouvert', !s.buffer.some(e => e.type === 'kloni' && e.subtype === 'user'));
  ctx.onEvent(s, { type: 'stream_event', event: { type: 'content_block_stop', index: 0 } });
  ctx.onEvent(s, { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Phrase complete sans coupure.' }] } });
  const asstIdx = s.buffer.findIndex(e => e.type === 'assistant');
  const userIdx = s.buffer.findIndex(e => e.type === 'kloni' && e.subtype === 'user');
  ok('4c. Claude : ordre dans s.buffer = [assistant complet, user]', asstIdx === 0 && userIdx === 1);
}

// Test 5 : Filet de securite (erreur/interruption draine la bulle en attente)
{
  const ctx = buildServerSandbox();
  const s = { id: 'g3', engine: 'codex', agy: true, acpBusy: true, acpReady: true, acpProc: {}, codexThread: 'th3', cxTurn: 1, buffer: [], perms: new Map() };
  ctx.agyEnsureStream(s, 'text');
  ctx.send(s, 'message avant erreur', []);
  ok('5a. Erreur : bulle en attente presente avant cxFinish', s._pendingUserEvs && s._pendingUserEvs.length === 1);
  ctx.cxFinish(s, true, 'erreur reseau', false);
  const userIdx = s.buffer.findIndex(e => e.type === 'kloni' && e.subtype === 'user');
  const resIdx = s.buffer.findIndex(e => e.type === 'result');
  ok('5b. Erreur : bulle utilisateur jamais perdue et placee avant result', userIdx >= 0 && resIdx > userIdx);
}

// =========================================================================
// PARTIE 2 : Serveur memProcs + memKill (protection + vrai kill d'un sleep)
// =========================================================================
async function testServerProcs() {
  const ctx = {
    console, setTimeout, clearTimeout, fs, path, os: require('os'), process,
    IS_WIN: false, SETTINGS: {}, sessions: new Map(), log: () => {},
    execFileP: (cmd, args, opts) => new Promise(res => {
      try { res(execFileSync(cmd, args, { encoding: 'utf8', timeout: (opts && opts.timeout) || 5000 })); }
      catch (e) { res(null); }
    }),
    memLast: null,
    memRead: () => ({ pct: 32, availMB: 11000, totalMB: 16384, swapPct: 0, ioPct: 4, ioD: 0, load1: 0.7, cpuPct: 18, cpus: 4 }),
    memView: () => ({ pct: 32, availMB: 11000, totalMB: 16384, swapPct: 0, ioPct: 4, ioD: 0, load1: 0.7, cpuPct: 18, cpus: 4, host: 'PLUTO', warn: 70, hold: 85 })
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/50-gros-processus.js'), 'utf8'), ctx, { filename: 'src/50-gros-processus.js' });

  const p1 = await ctx.memProcs();
  ok('6a. memProcs : retourne ram, io, cpu et mem', !!(p1 && p1.ok && Array.isArray(p1.ram) && Array.isArray(p1.io) && Array.isArray(p1.cpu) && p1.mem && p1.mem.host === 'PLUTO'));
  ok('6b. memProcs : RAM triee par decroissant', p1.ram.length >= 1 && p1.ram.every((r, i) => i === 0 || p1.ram[i - 1].mb >= r.mb));
  const pFast = await ctx.memProcs();
  ok('6b2. memProcs : cache 600ms empeche la destruction du delta sur appels rapproches', pFast === p1 && pFast.ts === p1.ts);

  // Protection : notre propre PID doit etre protege et refuse au kill
  const selfStart = ctx.procStart(process.pid);
  const kSelf = await ctx.memKill(process.pid, selfStart);
  ok('6c. memKill : refuse de tuer le processus courant (protege)', !kSelf.ok && /protege/i.test(kSelf.error || ''), JSON.stringify(kSelf));

  // Vrai processus jetable : sleep 60 -> tue proprement avec bon start, refuse avec mauvais start
  const sleeper = spawn('sleep', ['60'], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 150));
  const slStart = ctx.procStart(sleeper.pid);
  const kWrong = await ctx.memKill(sleeper.pid, slStart + 999);
  ok('6d. memKill : refuse un mauvais start (anti-reutilisation PID)', !kWrong.ok && /reutilise/i.test(kWrong.error || ''), JSON.stringify(kWrong));
  const kOk = await ctx.memKill(sleeper.pid, slStart);
  ok('6e. memKill : tue proprement un petit processus (<100 Mo) non protege', !!kOk.ok && kOk.pid === sleeper.pid, JSON.stringify(kOk));
  await new Promise(r => { sleeper.once('exit', r); setTimeout(r, 1500); });
  ok('6f. memKill : le processus sleep est bien termine', sleeper.exitCode !== null || sleeper.signalCode !== null);
}

// =========================================================================
// PARTIE 3 : Rendu reel du panneau Ressources Mix V2 + Modal 3 onglets dans Chromium
// =========================================================================
const cssBase = fs.readFileSync(path.join(ROOT, 'web/css/01-base.css'), 'utf8');
const cssInfo = fs.readFileSync(path.join(ROOT, 'web/css/03-panneau-dinformations-a-droite.css'), 'utf8');
const cssV3 = fs.readFileSync(path.join(ROOT, 'web/css/15-panneau-droite-v3.css'), 'utf8');
const jsInfo = fs.readFileSync(path.join(ROOT, 'web/js/13-panneau-dinformations-a-droite.js'), 'utf8');
const jsHogs = fs.readFileSync(path.join(ROOT, 'web/js/39-gros-processus.js'), 'utf8');
const jsAcc = fs.readFileSync(path.join(ROOT, 'web/js/30-comptes-claude-bouton-a.js'), 'utf8');

// Extraire accWhen et PROVIDER_LOGOS de 30-comptes
const mLogos = jsAcc.match(/const PROVIDER_LOGOS = \{[\s\S]*?\n\};/);
const mWhen = jsAcc.match(/function accWhen\(sec\) \{[\s\S]*?\n\}/);
assert(mLogos && mWhen, 'PROVIDER_LOGOS ou accWhen introuvable');

const tmpDir = '/tmp/kloni-test-res-v2';
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.mkdirSync(tmpDir, { recursive: true });

const htmlTest = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>
${cssBase}
${cssInfo}
${cssV3}
body { display: block !important; overflow: auto !important; padding: 16px; background: var(--side); }
#info { display: block !important; border: 0 !important; background: transparent !important; overflow: visible !important; }
#info.done-test { display: none !important; }
.grid-shot { display: flex; gap: 18px; align-items: flex-start; flex-wrap: nowrap; }
.pane-box { background: var(--side); padding: 10px 0 12px; border-radius: 14px; }
.pane-box.dark { background: #181715; color: #eceae4; --bg: #1c1b19; --panel: #23221f; --side: #181715; --line: #34322d; --text: #eceae4; --muted: #9e998e; --code-bg: #2c2a26; --ok: #34c77b; --warn: #f59e0b; --err: #f87171; }
.pane-box #info-shot { width: 340px; }
.pane-lbl { font: 700 10.5px var(--sans); color: var(--muted); text-transform: uppercase; letter-spacing: .08em; margin: 0 12px 6px; }
</style></head><body>
<div id="conv" style="display:none"></div>
<button id="infobtn" style="display:none"></button>
<button id="gearbtn" style="display:none"></button>
<button id="accbtn" style="display:none"></button>
<div id="info"></div>
<div id="shots" class="grid-shot"></div>
<pre id="out"></pre>
<script>
const $ = s => document.querySelector(s);
const conv = $('#conv');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const prefGet = () => 'on';
const prefSet = () => {};
const toast = m => { window._toasts = (window._toasts || []).concat([m]); };
window._killed = [];
window._napped = [];
const api = (p, b) => {
  if (p === '/api/mem/procs') return Promise.resolve(window._mockProcs);
  if (p === '/api/mem/kill') { window._killed.push(b); return Promise.resolve({ ok: true, pid: b.pid, mb: 710, name: 'chromium' }); }
  if (p === '/api/nap') { window._napped.push(b); return Promise.resolve({ ok: true }); }
  return Promise.resolve({ ok: true, dirs: [], freedMB: 0 });
};
const memSig = d => d ? d.pct + ':' + d.ioPct + ':' + d.ioD + ':' + d.load1 + ':' + d.cpuPct : '';
const memPoll = () => {};
const memFree = () => Promise.resolve();
const famOf = () => 'sonnet';
const bgText = () => '';
const goLabel = () => 'GO';
const pins = new Set();
const LATER_ICO = '';
let cur = 's1', liveSid = null, sessions = [], memInfo = null, accData = null;
${mWhen[0]}
${mLogos[0]}
function accRing() { return ''; }
${jsInfo}
${jsHogs}

window._mockProcs = {
  ok: true, hasDelta: true,
  mem: { pct: 32, availMB: 11100, totalMB: 16384, swapPct: 0, ioPct: 8, ioD: 1, load1: 1.8, load5: 2.1, load15: 1.5, cpuPct: 34, cpus: 4, host: 'PLUTO', warn: 70, hold: 85 },
  ram: [
    { pid: 32812, name: 'chromium', mb: 710, cpu: 23.6, cpuNow: 18.2, age: 607, stat: 'Sl', isD: false, ioKBps: 120, ioRKBps: 80, ioWKBps: 40, ioTotalMB: 95, session: '', args: '/usr/lib/chromium/chromium --type=renderer --user-data-dir=/home/klonidesk/.local/share/superchrome', start: 111, protect: false },
    { pid: 32625, name: 'agy', mb: 360, cpu: 1.4, cpuNow: 2.1, age: 1715, stat: 'Ssl', isD: false, ioKBps: 12, ioRKBps: 10, ioWKBps: 2, ioTotalMB: 24, session: 'Refonte panneau KloniDesk', sessionId: 's1', sessionBusy: false, args: '/home/klonidesk/.local/bin/agy acp', start: 222, protect: false },
    { pid: 1002, name: 'node', mb: 185, cpu: 0.9, cpuNow: 0.6, age: 42000, stat: 'Ssl', isD: false, ioKBps: 0, ioRKBps: 0, ioWKBps: 0, ioTotalMB: 14, session: '', args: '/usr/local/bin/node /home/klonidesk/dev/KLONIDESK/kloni.js', start: 333, protect: true }
  ],
  io: [
    { pid: 44001, name: 'rsync', mb: 42, cpu: 14.0, cpuNow: 16.5, age: 95, stat: 'D', isD: true, ioKBps: 18400, ioRKBps: 12000, ioWKBps: 6400, ioTotalMB: 1420, session: 'Backup R2', args: 'rsync -a /home/klonidesk/models/ vast:/workspace/', start: 444, protect: false },
    { pid: 32812, name: 'chromium', mb: 710, cpu: 23.6, cpuNow: 18.2, age: 607, stat: 'Sl', isD: false, ioKBps: 120, ioRKBps: 80, ioWKBps: 40, ioTotalMB: 95, session: '', args: '/usr/lib/chromium/chromium --type=renderer', start: 111, protect: false }
  ],
  cpu: [
    { pid: 44102, name: 'ffmpeg', mb: 480, cpu: 88.2, cpuNow: 142.5, age: 190, stat: 'Rl', isD: false, ioKBps: 410, ioRKBps: 300, ioWKBps: 110, ioTotalMB: 280, session: 'Clip album photo', args: 'ffmpeg -i input.mp4 -c:v libx264 out.mp4', start: 555, protect: false },
    { pid: 33054, name: 'php', mb: 36, cpu: 12.1, cpuNow: 14.0, age: 40, stat: 'Rl', isD: false, ioKBps: 0, ioRKBps: 0, ioWKBps: 0, ioTotalMB: 1, session: '', args: 'php /mnt/remoteAsterisk/SCRIPTS/CRON/clok_mailbox_queue.php', start: 666, protect: true, protWhy: 'user' },
    { pid: 32812, name: 'chromium', mb: 710, cpu: 23.6, cpuNow: 18.2, age: 607, stat: 'Sl', isD: false, ioKBps: 120, ioRKBps: 80, ioWKBps: 40, ioTotalMB: 95, session: '', args: '/usr/lib/chromium/chromium --type=renderer --user-data-dir=/home/klonidesk/.local/share/superchrome', start: 111, protect: false }
  ]
};

const now = Math.floor(Date.now() / 1000);
const cases = [
  {
    name: 'gemini',
    mem: { pct: 18, availMB: 13400, totalMB: 16384, ioPct: 3, ioD: 2, load1: 0.4, cpuPct: 12, cpus: 4, host: 'pi6', server: true, warn: 70, hold: 85 },
    session: { id: 's1', title: 'Session Gemini', engine: 'codex', agy: true, status: 'idle', model: 'gemini-4-neon' },
    status: { agy: true, gmodel: 'gemini-4-neon', account: 'ravyhelg', ctx: null },
    acc: { google: { active: 'ravyhelg', list: [{ alias: 'ravyhelg', gem: { h5: { pct: 1, resetsAt: now + 14340 }, d7: { pct: 6, resetsAt: now + 540000 } } }] } }
  },
  {
    name: 'claude',
    mem: { pct: 54, availMB: 7500, totalMB: 16384, ioPct: 11, ioD: 3, load1: 1.8, cpuPct: 38, cpus: 4, host: 'pi6', server: true, warn: 70, hold: 85 },
    session: { id: 's2', title: 'Session Claude', engine: 'claude', status: 'idle', account: 'Yossef Haim', model: 'claude-opus-5-5' },
    status: { account: 'Yossef Haim', ctx: { used: 84000, win: 200000 }, d7: { pct: 68, resetsAt: now + 340000 } },
    acc: { list: [] }
  },
  {
    name: 'codex',
    mem: { pct: 25, availMB: 12288, totalMB: 16384, ioPct: 0, ioD: 0, load1: 0.2, cpuPct: 6, cpus: 4, host: 'pi6', server: true, warn: 70, hold: 85 },
    session: { id: 's3', title: 'Session Codex', engine: 'codex', status: 'idle', model: 'gpt-5-codex' },
    status: { account: 'Pro 1', ctx: { used: 40000, win: 200000 } },
    acc: { codex: { active: 'Pro 1', list: [{ alias: 'Pro 1', h5: { pct: 22, resetsAt: now + 9000 }, d7: { pct: 41, resetsAt: now + 400000 } }] } }
  }
];

const results = {};
const info = $('#info');
const shots = $('#shots');
document.body.classList.add('info-on');

for (const c of cases) {
  sessions = [c.session]; cur = c.session.id; lastStatus = c.status; memInfo = c.mem; accData = c.acc;
  for (const w of [260, 300, 340, 420]) {
    info.style.width = w + 'px';
    renderInfo();
    const sec = info.querySelector('section.res-v2');
    const prov = sec.querySelector('.res-prov');
    const acc = sec.querySelector('#infoacc');
    const qblk = sec.querySelector('.res-qblk');
    const cblk = sec.querySelector('.res-cblk');
    const sr = sec.getBoundingClientRect();
    const pr = prov.getBoundingClientRect();
    const ar = acc.getBoundingClientRect();
    const qr = qblk.getBoundingClientRect();
    const cr = cblk.getBoundingClientRect();
    const pccs = [...sec.querySelectorAll('.res-pcc')].map(x => x.querySelector('.res-pclbl').textContent);
    const qDials = sec.querySelectorAll('.res-qblk .res-dial').length;
    const cDials = sec.querySelectorAll('.res-cblk .res-dial').length;
    results[c.name + '_' + w] = {
      height: Math.round(sr.height),
      overflow: sec.scrollWidth > sec.clientWidth + 1,
      pcCols: pccs,
      provLeftOfAcc: pr.right <= ar.left + 2,
      sameRowQC: Math.abs(qr.top - cr.top) < 4 && qr.right <= cr.left + 2,
      qDials, cDials
    };
    if (w === 340 && (c.name === 'gemini' || c.name === 'claude')) {
      const wrap = document.createElement('div');
      wrap.className = 'pane-box';
      wrap.style.width = '340px';
      wrap.innerHTML = '<div class="pane-lbl">' + c.name.toUpperCase() + ' · 340 px · CLAIR</div><div id="info" style="display:block;width:340px">' + sec.outerHTML + '</div>';
      shots.appendChild(wrap);
      if (c.name === 'gemini') {
        const dwrap = document.createElement('div');
        dwrap.className = 'pane-box dark';
        dwrap.style.width = '340px';
        dwrap.innerHTML = '<div class="pane-lbl">GEMINI · 340 px · SOMBRE</div><div id="info" style="display:block;width:340px">' + sec.outerHTML + '</div>';
        shots.appendChild(dwrap);
      }
    }
  }
}
info.classList.add('done-test');
// Test clic sur I/O -> ouvre le modal sur l'onglet I/O, bascule vers CPU puis RAM, 2 clics sur Tuer
(async () => {
  info.classList.remove('done-test');
  sessions = [cases[0].session]; cur = cases[0].session.id; lastStatus = cases[0].status; memInfo = cases[0].mem; accData = cases[0].acc;
  renderInfo();
  info.querySelector('.res-pcc[data-restab="io"]').click();
  await new Promise(r => setTimeout(r, 40));
  const mOn = $('#resmodal').classList.contains('on');
  const ioTabActive = $('#rm-tabs .rm-tab.on').dataset.tab === 'io';
  const hasBlocked = !!$('#rm-list .rm-dbadge');
  $('#rm-tabs .rm-tab[data-tab="cpu"]').click();
  const cpuTabActive = $('#rm-tabs .rm-tab.on').dataset.tab === 'cpu';
  const cpuFirst = $('#rm-list .rm-name').textContent;
  const hasOtherBadge = !!$('#rm-list .rm-prot.other');
  const hasPhpScript = [...document.querySelectorAll('#rm-list .rm-name')].some(n => n.textContent === 'php · clok_mailbox_queue.php');
  // Fleche droite : CPU -> RAM
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  const arrowToRam = $('#rm-tabs .rm-tab.on').dataset.tab === 'ram';
  const ramFirst = $('#rm-list .rm-name').textContent;
  const hasProt = !!$('#rm-list .rm-prot');
  const hasPauseBtn = !!$('#rm-list .rm-pause[data-sid="s1"]');
  $('#rm-list .rm-pause[data-sid="s1"]').click();
  await new Promise(r => setTimeout(r, 20));
  const napCalled = window._napped.length === 1 && window._napped[0].id === 's1' && window._napped[0].manual === true;
  rmState.killing.clear(); rmRender();
  // 1er clic = Confirmer ? (0 appel kill) + auto-refresh gele pendant confirmation
  $('#rm-list .rm-kill').click();
  const armedTxt = $('#rm-list .rm-kill.armed') ? $('#rm-list .rm-kill.armed').textContent : '';
  const killsAfter1 = window._killed.length;
  rmState.busy = false;
  await rmFetch(false);
  const stillArmed = $('#rm-list .rm-kill.armed') && $('#rm-list .rm-kill.armed').textContent === 'Confirmer ?';
  $('#rm-list .rm-kill.armed').click();
  await new Promise(r => setTimeout(r, 20));
  const killsAfter2 = window._killed.length;
  const killPid = window._killed[0] && window._killed[0].pid;
  // Basculer en mode sombre sur onglet CPU pour capture visuelle
  rmState.killing.clear(); rmState.armPid = null; rmState.tab = 'cpu';
  document.documentElement.dataset.theme = 'dark';
  rmRender();
  results._modal = { mOn, ioTabActive, hasBlocked, cpuTabActive, cpuFirst, hasOtherBadge, hasPhpScript, arrowToRam, ramFirst, hasProt, hasPauseBtn, napCalled, armedTxt, killsAfter1, stillArmed, killsAfter2, killPid };
  info.classList.add('done-test');
  $('#out').style.display = 'none';
  $('#out').textContent = JSON.stringify(results, null, 2);
})();
</script></body></html>`;

(async () => {
  await testServerProcs();
  const htmlFile = path.join(tmpDir, 'test.html');
  fs.writeFileSync(htmlFile, htmlTest, 'utf8');
  const profDir = path.join(tmpDir, 'prof');
  fs.mkdirSync(profDir, { recursive: true });
  const domDump = execFileSync('/usr/bin/chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--user-data-dir=' + profDir, '--virtual-time-budget=1000', '--dump-dom', 'file://' + htmlFile
  ], { encoding: 'utf8', timeout: 20000 });

  const mOut = domDump.match(/<pre id="out"[^>]*>([\s\S]*?)<\/pre>/);
  assert(mOut, 'Sortie DOM introuvable');
  const R = JSON.parse(mOut[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));

  for (const [k, v] of Object.entries(R)) {
    if (k === '_modal') continue;
    const isClaude = k.startsWith('claude_');
    ok('UI ' + k + ' : 3 colonnes PC (RAM/I/O/CPU)', JSON.stringify(v.pcCols) === JSON.stringify(['RAM', 'I/O', 'CPU']), JSON.stringify(v));
    ok('UI ' + k + ' : fournisseur a gauche, compte a droite', v.provLeftOfAcc, JSON.stringify(v));
    ok('UI ' + k + ' : Quota et Contexte distincts sur la meme ligne', v.sameRowQC, JSON.stringify(v));
    ok('UI ' + k + ' : nombre de cadrans exact', v.qDials === (isClaude ? 1 : 2) && v.cDials === 1, JSON.stringify(v));
    ok('UI ' + k + ' : 0 debordement horizontal', !v.overflow, JSON.stringify(v));
    if (k.endsWith('_340')) ok('UI ' + k + ' : hauteur compacte (' + v.height + ' px <= 240)', v.height <= 240, JSON.stringify(v));
  }
  const M = R._modal || {};
  ok('Modal 7a : clic sur I/O ouvre le modal sur onglet I/O', M.mOn && M.ioTabActive && M.hasBlocked, JSON.stringify(M));
  ok('Modal 7b : bascule onglet CPU affiche ffmpeg + script php + badge Autre', M.cpuTabActive && M.cpuFirst === 'ffmpeg' && M.hasPhpScript && M.hasOtherBadge, JSON.stringify(M));
  ok('Modal 7c : Fleche droite -> RAM affiche SuperChrome (onglet) + Pause session + Protege', M.arrowToRam && M.ramFirst === 'SuperChrome (onglet)' && M.hasProt && M.hasPauseBtn && M.napCalled, JSON.stringify(M));
  ok('Modal 7d : 1er clic Tuer = Confirmer ? (auto-refresh gele, 0 kill), 2e clic = kill', M.armedTxt === 'Confirmer ?' && M.stillArmed && M.killsAfter1 === 0 && M.killsAfter2 === 1 && M.killPid === 32812, JSON.stringify(M));

  // Screenshot reel du modal si demande
  const shotOut = process.env.KLONI_MODAL_SHOT || '';
  if (shotOut) {
    execFileSync('/usr/bin/chromium', [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--user-data-dir=' + profDir, '--virtual-time-budget=1000', '--hide-scrollbars', '--force-device-scale-factor=2',
      '--window-size=860,600', '--screenshot=' + shotOut, 'file://' + htmlFile
    ], { timeout: 20000 });
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('\nTOUT EST VERT (' + pass + '/' + pass + ')');
})().catch(e => { console.error(e); process.exit(1); });
