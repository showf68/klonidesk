'use strict';
// Test dedie : (1) Panneau Ressources Mix V2 (bandeau PC RAM/IO/CPU + fournisseur gauche / compte droite + 2 blocs Quota | Contexte)
// (2) Insertion d'un message envoye en cours de streaming : jamais de coupure en plein mot (Google, Codex, Claude).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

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
// PARTIE 2 : Rendu reel du panneau Ressources Mix V2 dans Chromium (light + dark)
// =========================================================================
const cssBase = fs.readFileSync(path.join(ROOT, 'web/css/01-base.css'), 'utf8');
const cssInfo = fs.readFileSync(path.join(ROOT, 'web/css/03-panneau-dinformations-a-droite.css'), 'utf8');
const cssV3 = fs.readFileSync(path.join(ROOT, 'web/css/15-panneau-droite-v3.css'), 'utf8');
const jsInfo = fs.readFileSync(path.join(ROOT, 'web/js/13-panneau-dinformations-a-droite.js'), 'utf8');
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
const toast = () => {};
const api = () => Promise.resolve({});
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
$('#out').style.display = 'none';
$('#out').textContent = JSON.stringify(results, null, 2);
</script></body></html>`;

const htmlFile = path.join(tmpDir, 'test.html');
fs.writeFileSync(htmlFile, htmlTest, 'utf8');
const profDir = path.join(tmpDir, 'prof');
fs.mkdirSync(profDir, { recursive: true });
const domDump = execFileSync('/usr/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--user-data-dir=' + profDir, '--dump-dom', 'file://' + htmlFile
], { encoding: 'utf8', timeout: 20000 });

const mOut = domDump.match(/<pre id="out"[^>]*>([\s\S]*?)<\/pre>/);
assert(mOut, 'Sortie DOM introuvable');
const R = JSON.parse(mOut[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));

for (const [k, v] of Object.entries(R)) {
  const isClaude = k.startsWith('claude_');
  ok('UI ' + k + ' : 3 colonnes PC (RAM/I/O/CPU)', JSON.stringify(v.pcCols) === JSON.stringify(['RAM', 'I/O', 'CPU']), JSON.stringify(v));
  ok('UI ' + k + ' : fournisseur a gauche, compte a droite', v.provLeftOfAcc, JSON.stringify(v));
  ok('UI ' + k + ' : Quota et Contexte distincts sur la meme ligne', v.sameRowQC, JSON.stringify(v));
  ok('UI ' + k + ' : nombre de cadrans exact', v.qDials === (isClaude ? 1 : 2) && v.cDials === 1, JSON.stringify(v));
  ok('UI ' + k + ' : 0 debordement horizontal', !v.overflow, JSON.stringify(v));
  if (k.endsWith('_340')) ok('UI ' + k + ' : hauteur compacte (' + v.height + ' px <= 240)', v.height <= 240, JSON.stringify(v));
}

// Screenshot reel du rendu live Mix V2 pour controle visuel
const shotOut = process.env.KLONI_SHOT_OUT || '';
if (shotOut) {
  execFileSync('/usr/bin/chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--user-data-dir=' + profDir, '--hide-scrollbars', '--force-device-scale-factor=2',
    '--window-size=1090,305', '--screenshot=' + shotOut, 'file://' + htmlFile
  ], { timeout: 20000 });
}

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('\nTOUT EST VERT (' + pass + '/' + pass + ')');
