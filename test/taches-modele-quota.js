// Banc de test : chaine de modeles et repli automatique quota des taches planifiees (09/12/2026)
// Usage : node test/taches-modele-quota.js
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), crypto = require('crypto');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-taches-'));
let ok = true, nTests = 0;
const check = (name, cond, detail) => {
  nTests++;
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : ' -> ' + JSON.stringify(detail)));
  if (!cond) ok = false;
};
const SRC = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

function makeEnv(opts) {
  opts = opts || {};
  const dataDir = fs.mkdtempSync(path.join(tmp, 'data-'));
  if (opts.initialTasks) fs.writeFileSync(path.join(dataDir, 'taches.json'), JSON.stringify(opts.initialTasks));
  const sessions = new Map(), sent = [], notices = [], logs = [];
  let seq = 0;
  const rates = Object.assign({}, opts.rates || {});
  const ggRates = new Map(Object.entries(opts.ggRates || {}));
  const cxRates = new Map(Object.entries(opts.cxRates || {}));
  const ACC = { active: opts.accActive || 'persoA', list: opts.accList || [
    { alias: 'persoA', kind: 'main' },
    { alias: 'persoB', kind: 'login', id: 'b1' },
    { alias: 'proche', kind: 'token', id: 'p1' },
    { alias: 'secours', kind: 'routerlab', id: 'r1' },
  ] };
  const GG = { active: opts.ggActive || 'g1', list: opts.ggList || [{ alias: 'g1', id: 'gid1' }] };
  const CX = { active: 'cx1', list: opts.cxList || [{ alias: 'cx1', id: 'main' }] };
  const ASK_FIRST = new Set(opts.askFirst || ['proche']);
  const SETTINGS = Object.assign({}, opts.settings || {});
  const ctx = {
    require, process: Object.assign(Object.create(process), { env: Object.assign({}, process.env, { KLONIDESK_NO_TASKS: '1' }) }),
    Buffer, console, JSON, Object, Array, String, Date, Math, Set, Map, RegExp, Number, Error,
    fs, path, os, crypto, setTimeout, clearTimeout, setInterval: () => ({ unref() {} }),
    HOME: tmp, DATA_DIR: dataDir, DEFAULT_CWD: tmp, IS_WIN: false, USER_NAME: 'TestUser',
    CONFIG: {}, SETTINGS, ASK_FIRST, ACC, GG, CX, CODEX: opts.codex ? ['codex'] : null,
    sessions, ggRates, cxRates,
    saveSettings: () => {},
    log: (...a) => logs.push(a.join(' ')),
    broadcastList: () => {},
    saveOpen: () => {},
    bgBusy: () => false,
    wtPresets: () => [{ id: 'sonnet', name: 'Sonnet', model: 'claude-sonnet-5-5', mode: 'bypassPermissions', cwd: tmp }],
    wtModels: () => [{ key: 'sonnet', name: 'Sonnet', id: 'claude-sonnet-5-5', effort: '' }],
    modelFor: k => k === 'sonnet' ? 'claude-sonnet-5-5' : k,
    lockBypass: () => true,
    accGet: al => ACC.list.find(a => a.alias === al),
    accActive: () => ACC.list.find(a => a.alias === ACC.active) || ACC.list[0],
    accHasCreds: a => a.kind !== 'missing',
    rateOf: al => rates[al] || null,
    ggReady: () => opts.ggReady !== false && GG.list.some(a => !a.pending),
    ggConnected: a => !a.disconnected,
    ggCan: (a, slug) => !a.noModels || a.noModels.every(x => !slug.includes(x)),
    ggFresh: f => {
      if (!f) return null;
      const fr = w => w ? (w.resetsAt && w.resetsAt * 1000 < Date.now() ? Object.assign({}, w, { pct: 0 }) : w) : null;
      return { h5: fr(f.h5), d7: fr(f.d7) };
    },
    agyModelParts: m => ({ slug: m, effort: 'high', canEffort: true }),
    cxAuth: a => !a.disconnected,
    cxFresh: w => w ? (w.resetsAt && w.resetsAt * 1000 < Date.now() ? Object.assign({}, w, { pct: 0 }) : w) : null,
    createSession: o => {
      const s = {
        id: 's-' + (++seq), cwd: o.cwd || tmp, model: o.model || '', mode: o.mode || 'bypassPermissions',
        engine: o.engine || 'claude', agy: !!o.agy, cxAccount: o.cxAccount || null,
        account: o.cxAccount || (o.engine === 'codex' ? 'cx1' : ACC.active),
        title: o.title || '', status: 'idle', pending: false, done: false, buffer: [], perms: new Map(),
      };
      sessions.set(s.id, s);
      return s;
    },
    send: (s, text) => {
      if (s.forceAccount) s.account = s.forceAccount;
      s.status = 'working'; s.pending = true;
      sent.push({ sid: s.id, engine: s.engine, agy: s.agy, model: s.model, account: s.account, text });
    },
    emit: (s, ev) => { if (ev.subtype === 'notice') notices.push({ sid: s.id, text: ev.text }); },
    stopIdle: () => {},
    handoffText: (s, from) => 'HANDOFF_DEPUIS_' + from + '_' + s.id,
    QUOTA_RE: /usage limit|rate.?limit|limit reached|hit your (weekly |usage |session |5.hour )?limit|weekly limit|quota|resource_exhausted|too many requests|\b429\b|exceeded.*limit|capacity.*exhausted/i,
    appDevices: [], adbAllowedIds: () => [], wake: () => {}, forceBypass: () => {}, EFFORTS: ['low', 'medium', 'high', 'xhigh', 'max'], QUICK_DEFAULT: [], keepAlive: () => true,
  };
  vm.createContext(ctx);
  vm.runInContext(SRC('35-taches-planifiees.js') + '\n;this._tasks = tasks; this.taskChain = taskChain; this.taskPickCandidate = taskPickCandidate; this.taskRun = taskRun; this.taskOnQuota = taskOnQuota; this.taskOp = taskOp; this.taskView = taskView; this.tasksTick = tasksTick; this.taskCooldown = taskCooldown; this.TASK_MODEL_KEYS = TASK_MODEL_KEYS;', ctx);
  // Charge settingsView/settingsApply depuis 10-superchrome.js
  const s10 = SRC('10-superchrome.js');
  const i0 = s10.indexOf('function settingsView()'), i1 = s10.indexOf('function modelFor(');
  vm.runInContext(s10.slice(i0, i1) + '\n;this.settingsView = settingsView; this.settingsApply = settingsApply;', ctx);
  return { ctx, sessions, sent, notices, logs, rates, ggRates, cxRates, dataDir };
}

const fut = sec => Math.round(Date.now() / 1000) + sec;
const past = sec => Math.round(Date.now() / 1000) - sec;

// 1. Option 1 par defaut : Neon -> Sonnet G -> Sonnet Anthropic
{
  const e = makeEnv({
    ggRates: { g1: { gem: { h5: { pct: 18, resetsAt: fut(3600) }, d7: { pct: 17, resetsAt: fut(86400) } }, cl: { h5: { pct: 3, resetsAt: fut(3600) }, d7: { pct: 27, resetsAt: fut(86400) } } } },
    rates: { persoA: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } }, persoB: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } } },
  });
  check('chaine par defaut = neon -> sonnet-g -> sonnet', e.ctx.taskChain().join(',') === 'neon,sonnet-g,sonnet', e.ctx.taskChain());
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 1', when: Date.now() + 60000, prompt: 'Verifie' });
  e.ctx.taskOp({ op: 'run', id: t.id });
  check('1. choisit Gemini 4 Neon (agy) quand Google Gemini a de la marge', e.sent[0] && e.sent[0].agy === true && e.sent[0].model === 'gemini-4-neon-high' && e.sent[0].account === 'g1', e.sent[0]);
}

// 2. Gemini plein (95%) mais Claude via Google libre (27%) -> bascule sur Sonnet (Google) meme compte
{
  const e = makeEnv({
    ggRates: { g1: { gem: { h5: { pct: 95, resetsAt: fut(3600) }, d7: { pct: 40, resetsAt: fut(86400) } }, cl: { h5: { pct: 10, resetsAt: fut(3600) }, d7: { pct: 27, resetsAt: fut(86400) } } } },
    rates: { persoA: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } } },
  });
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 2', when: Date.now() + 60000, prompt: 'Verifie' });
  e.ctx.taskOp({ op: 'run', id: t.id });
  check('2. Gemini plein -> bascule sur Sonnet (Google) bucket cl separe', e.sent[0] && e.sent[0].agy === true && e.sent[0].model === 'claude-sonnet-5-5-medium' && e.sent[0].account === 'g1', e.sent[0]);
}

// 3. Google gem + cl pleins -> bascule sur Sonnet Anthropic compte perso le moins entame (persoB 20% < persoA 80%)
{
  const e = makeEnv({
    ggRates: { g1: { gem: { h5: { pct: 100, resetsAt: fut(3600) } }, cl: { d7: { pct: 98, resetsAt: fut(86400) } } } },
    rates: {
      persoA: { unifiedWindows: { five_hour: { utilization: 0.8, resetsAt: fut(3600) }, seven_day: { utilization: 0.7, resetsAt: fut(86400) } } },
      persoB: { unifiedWindows: { five_hour: { utilization: 0.2, resetsAt: fut(3600) }, seven_day: { utilization: 0.15, resetsAt: fut(86400) } } },
      proche: { unifiedWindows: { five_hour: { utilization: 0.01, resetsAt: fut(3600) }, seven_day: { utilization: 0.01, resetsAt: fut(86400) } } },
    },
  });
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 3', when: Date.now() + 60000, prompt: 'Verifie' });
  e.ctx.taskOp({ op: 'run', id: t.id });
  check('3. Google plein -> choisit Anthropic persoB (moins entame, jamais proche/askFirst)', e.sent[0] && e.sent[0].engine === 'claude' && !e.sent[0].agy && e.sent[0].account === 'persoB', e.sent[0]);
}

// 4. Securite stricte : ASK_FIRST (proche) et routerlab JAMAIS choisis meme si tout le reste est a 100 %
{
  const e = makeEnv({
    ggRates: { g1: { gem: { d7: { pct: 100, resetsAt: fut(7200) } }, cl: { d7: { pct: 100, resetsAt: fut(5400) } } } },
    rates: {
      persoA: { status: 'rejected', resetsAt: fut(86400), unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } },
      persoB: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(3600) } } },
      proche: { unifiedWindows: { five_hour: { utilization: 0.02, resetsAt: fut(3600) }, seven_day: { utilization: 0.05, resetsAt: fut(86400) } } },
    },
  });
  const cand = e.ctx.taskPickCandidate({ model: 'auto' }, new Set(), false);
  check('4a. ASK_FIRST et routerlab JAMAIS choisis quand tout est plein', cand === null, cand);
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 4', when: Date.now() - 1000, prompt: 'Verifie' });
  e.ctx.tasksTick();
  const tv = e.ctx.taskView(e.ctx._tasks.find(x => x.id === t.id));
  check('4b. tout plein en tick auto -> report en etat quota (pas finie, pas lance sur proche)', tv.live === 'quota' && tv.quotaAt > Date.now() && e.sent.length === 0, { tv, sent: e.sent.length });
  // Verifie que le plus proche reset (persoB 3600s) est choisi et pas 86400s
  check('4c. reprise armee au plus proche reset (~1h, pas 24h)', tv.quotaAt < Date.now() + 4500 * 1000, tv.quotaAt - Date.now());
}

// 5. Fenetre expiree (resetsAt dans le passe) -> traitee comme 0 % (disponible)
{
  const e = makeEnv({
    ggRates: { g1: { gem: { h5: { pct: 100, resetsAt: past(120) }, d7: { pct: 20, resetsAt: fut(86400) } } } },
  });
  const cand = e.ctx.taskPickCandidate({ model: 'auto' }, new Set(), false);
  check('5. resetsAt expire -> 0 %, Neon immediatement disponible', cand && cand.key === 'neon' && cand.room === true, cand);
}

// 6. Repli auto EN DIRECT au 1er tour (jauge en retard / 429) : Neon casse -> bascule auto sur Sonnet G, cooldown 15 min pose
{
  const e = makeEnv({
    ggRates: { g1: { gem: { h5: { pct: 10, resetsAt: fut(3600) } }, cl: { h5: { pct: 10, resetsAt: fut(3600) } } } },
    rates: { persoA: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } }, persoB: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } } },
  });
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 6', when: Date.now() + 60000, prompt: 'Mission Alpha' });
  e.ctx.taskOp({ op: 'run', id: t.id });
  const s1 = e.sessions.get(e.sent[0].sid);
  s1.status = 'idle'; s1.pending = false; s1.done = false; s1.lastError = 'RESOURCE_EXHAUSTED quota';
  const handled = e.ctx.taskOnQuota(s1, { is_error: true, result: 'RESOURCE_EXHAUSTED quota' });
  check('6a. taskOnQuota prend en charge le quota Google (RESOURCE_EXHAUSTED)', handled === true);
  check('6b. 2e session lancee auto sur Sonnet (Google) avec consigne d origine', e.sent.length === 2 && e.sent[1].model === 'claude-sonnet-5-5-medium' && e.sent[1].text.includes('Mission Alpha') && !e.sent[1].text.includes('HANDOFF_DEPUIS'), e.sent[1]);
  check('6c. ancienne session NON fermee + notice posee', e.sessions.has(s1.id) && e.notices.some(n => n.sid === s1.id && /basculee automatiquement/.test(n.text)), e.notices);
  // Une 2e tache qui demarre juste apres saute directement le bassin agy:g1:gem en cooldown
  const t2 = e.ctx.taskOp({ op: 'add', title: 'Test 6bis', when: Date.now() + 60000, prompt: 'Mission Beta' });
  e.ctx.taskOp({ op: 'run', id: t2.id });
  check('6d. 2e tache saute directement le bassin en cooldown (part direct sur Sonnet G)', e.sent[2] && e.sent[2].model === 'claude-sonnet-5-5-medium', e.sent[2]);
}

// 7. Repli auto EN PLEIN MILIEU (apres outil execute) -> relais handoffText vers le maillon suivant
{
  const e = makeEnv({
    ggRates: { g1: { gem: { h5: { pct: 10, resetsAt: fut(3600) } }, cl: { h5: { pct: 10, resetsAt: fut(3600) } } } },
  });
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 7', when: Date.now() + 60000, prompt: 'Mission Longue' });
  e.ctx.taskOp({ op: 'run', id: t.id });
  const s1 = e.sessions.get(e.sent[0].sid);
  s1.buffer.push({ type: 'assistant', message: { model: 'gemini-4-neon-high', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } });
  s1.status = 'idle'; s1.pending = false; s1.done = false;
  e.ctx.taskOnQuota(s1, { is_error: true, result: 'HTTP 429 too many requests' });
  check('7. quota apres travail entame -> passe par handoffText sur le maillon suivant', e.sent.length === 2 && e.sent[1].text.includes('HANDOFF_DEPUIS_Google_') && e.sent[1].text.includes('Mission Longue'), e.sent[1]);
}

// 8. Repli en cascade jusqu'a epuisement complet -> etat quota + anti-boucle (pas de 3e tentative infinie)
{
  const e = makeEnv({
    ggRates: { g1: { gem: { h5: { pct: 10, resetsAt: fut(1800) } }, cl: { h5: { pct: 10, resetsAt: fut(3600) } } } },
    rates: { persoA: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } }, persoB: { unifiedWindows: { seven_day: { utilization: 1, resetsAt: fut(86400) } } } },
  });
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 8', when: Date.now() + 60000, prompt: 'Cascade' });
  e.ctx.taskOp({ op: 'run', id: t.id });
  const s1 = e.sessions.get(e.sent[0].sid);
  e.ctx.taskOnQuota(s1, { is_error: true, result: 'quota exceeded' }); // -> sonnet-g
  const s2 = e.sessions.get(e.sent[1].sid);
  s2.status = 'idle'; s2.pending = false; s2.done = false;
  e.ctx.taskOnQuota(s2, { is_error: true, result: 'quota exceeded' }); // plus rien de libre -> etat quota
  const tv = e.ctx.taskView(e.ctx._tasks.find(x => x.id === t.id));
  check('8. cascade complete epuisee -> 2 essais max (anti-boucle), etat = quota (jamais finie)', e.sent.length === 2 && tv.live === 'quota' && tv.quotaAt > Date.now(), { n: e.sent.length, tv });
}

// 9. Erreur non-quota -> taskView rend 'echec' et jamais 'finie'
{
  const e = makeEnv({ ggRates: { g1: { gem: { h5: { pct: 10, resetsAt: fut(3600) } } } } });
  const t = e.ctx.taskOp({ op: 'add', title: 'Test 9', when: Date.now() + 60000, prompt: 'Err' });
  e.ctx.taskOp({ op: 'run', id: t.id });
  const s1 = e.sessions.get(e.sent[0].sid);
  s1.status = 'idle'; s1.pending = false; s1.done = false; s1.lastError = 'Lancement impossible';
  const tv = e.ctx.taskView(e.ctx._tasks.find(x => x.id === t.id));
  check('9. erreur simple -> live = echec (plus de faux finie)', tv.live === 'echec' && tv.doneAt === 0, tv);
}

// 10. Tache recurrente : repli quota ne duplique PAS l'occurrence suivante
{
  const e = makeEnv({ ggRates: { g1: { gem: { h5: { pct: 10, resetsAt: fut(3600) } }, cl: { h5: { pct: 10, resetsAt: fut(3600) } } } } });
  const t = e.ctx.taskOp({ op: 'add', title: 'Quotidienne', when: Date.now() - 1000, prompt: 'Check', repeat: 'jour' });
  e.ctx.tasksTick();
  const s1 = e.sessions.get(e.sent[0].sid);
  e.ctx.taskOnQuota(s1, { is_error: true, result: 'quota' });
  const waiting = e.ctx._tasks.filter(x => x.title === 'Quotidienne' && x.state === 'attente');
  check('10. tache recurrente + repli quota -> 1 seule occurrence suivante (pas de doublon)', waiting.length === 1, waiting.length);
}

// 11. Migration anciennes taches 'sonnet' -> 'auto' + modelPinned explicite + protection opus/fable
{
  const e = makeEnv({
    initialTasks: [
      { id: 'old1', title: 'Ancienne en attente', when: Date.now() + 60000, prompt: 'P', model: 'sonnet', state: 'attente', created: Date.now() },
      { id: 'old2', title: 'Ancienne ratee ce matin', when: Date.now() - 3600000, prompt: 'P2', model: 'sonnet', state: 'lancee', live: 'finie', created: Date.now() },
    ],
    ggRates: { g1: { gem: { h5: { pct: 10, resetsAt: fut(3600) } } } },
    rates: { persoA: { unifiedWindows: { seven_day: { utilization: 0.2, resetsAt: fut(86400) } } } },
  });
  check('11a. ancienne tache en attente migree sonnet -> auto', e.ctx._tasks.find(x => x.id === 'old1').model === 'auto');
  // Relance d'une ancienne tache ratee (non epinglee) -> suit la nouvelle chaine (Neon)
  e.ctx.taskOp({ op: 'run', id: 'old2' });
  check('11b. relance ancienne tache ratee (sans modelPinned) -> part en Neon', e.sent[0] && e.sent[0].model === 'gemini-4-neon-high', e.sent[0]);
  // Tache explicite --modele sonnet -> epinglee, part en Sonnet si dispo
  const tp = e.ctx.taskOp({ op: 'add', title: 'Epinglee Sonnet', when: Date.now() + 60000, prompt: 'P3', model: 'sonnet' });
  e.ctx.taskOp({ op: 'run', id: tp.id });
  check('11c. tache explicite model=sonnet -> part bien sur Sonnet Anthropic', e.sent[1] && e.sent[1].engine === 'claude' && !e.sent[1].agy, e.sent[1]);
  // Protection opus/fable -> ramene en auto
  const to = e.ctx.taskOp({ op: 'add', title: 'Anti Opus', when: Date.now() + 60000, prompt: 'P4', model: 'opus' });
  check('11d. opus/fable normalise en auto (jamais Opus)', to.model === 'auto' && !to.modelPinned, to);
}

// 12. Reglage Parametres : settingsView + settingsApply (valide et invalide)
{
  const e = makeEnv({});
  e.ctx.dictEngine = () => 'claude'; e.ctx.dictView = () => ({}); // settingsView les lit (64-dictee-google.js)
  check('12a. settingsView expose taskChain par defaut', e.ctx.settingsView().taskChain.join(',') === 'neon,sonnet-g,sonnet');
  const errOk = e.ctx.settingsApply({ taskChain: ['sonnet-g', 'neon', 'sonnet', 'neon'] });
  check('12b. settingsApply accepte et dedoublonne taskChain', errOk === null && e.ctx.settingsView().taskChain.join(',') === 'sonnet-g,neon,sonnet', { errOk, v: e.ctx.settingsView().taskChain });
  const errBad = e.ctx.settingsApply({ taskChain: ['inconnu'] });
  check('12c. TEMOIN negatif : settingsApply refuse un modele inconnu', typeof errBad === 'string' && /inconnu/.test(errBad), errBad);
  const errEmpty = e.ctx.settingsApply({ taskChain: [] });
  check('12d. TEMOIN negatif : settingsApply refuse une chaine vide', typeof errEmpty === 'string', errEmpty);
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
console.log((ok ? 'TOUT OK' : 'ECHECS') + ' (' + nTests + ' verifications)');
process.exit(ok ? 0 : 1);
