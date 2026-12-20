'use strict';
// ---------- Taches planifiees (24/11/2026, l’auteur ; chaine multi-modeles et repli auto quota 09/12/2026) ----------
// Une tache = { titre, quand, prompt, modele }. A l'heure dite, le serveur choisit le premier modele/compte disponible
// selon la chaine configuree (defaut : Gemini 4 Neon -> Sonnet via Google -> Sonnet Anthropic) et ouvre une VRAIE session.
// Si un quota casse en direct (jauge en retard ou 429 API), la tache bascule automatiquement sur le maillon suivant
// sans attendre un clic humain (relance propre au 1er tour, ou passage de relais si du travail a deja ete fait).
// Fichier : DATA_DIR/taches.json. Poser une tache : POST /api/taches {op:'add'} ou `node tools/tache.js add ...`.
const TASKS_FILE = path.join(DATA_DIR, 'taches.json');
const TASK_LATE_MS = 12 * 3600 * 1000; // serveur arrete a l'heure dite : lancee au retour si le retard est < 12 h, sinon « manquee »
const TASK_COOLDOWN_MS = 15 * 60 * 1000; // bassin en quota live : evite de retenter ce meme bassin pendant 15 min meme si la jauge est figee (429)
const TASK_DEFAULT_CHAIN = ['neon', 'sonnet-g', 'sonnet'];
const TASK_MODELS = {
  neon: { key: 'neon', engine: 'agy', model: 'gemini-4-neon-high', fam: 'gem', label: 'Gemini 4 Neon' },
  'sonnet-g': { key: 'sonnet-g', engine: 'agy', model: 'claude-sonnet-5-5-medium', fam: 'cl', label: 'Sonnet (Google)' },
  sonnet: { key: 'sonnet', engine: 'claude', model: 'sonnet', fam: '', label: 'Sonnet' },
  hydrogen: { key: 'hydrogen', engine: 'agy', model: 'gemini-4-hydrogen-medium', fam: 'gem', label: 'Gemini 4 Hydrogen' },
  carbon: { key: 'carbon', engine: 'agy', model: 'gemini-4-carbon-high', fam: 'gem', label: 'Gemini 4 Carbon' },
  helium: { key: 'helium', engine: 'agy', model: 'gemini-helium-medium', fam: 'gem', label: 'Gemini Helium' },
  'opus-g': { key: 'opus-g', engine: 'agy', model: 'claude-opus-5-5-medium', fam: 'cl', label: 'Opus (Google)' },
  codex: { key: 'codex', engine: 'codex', model: '', fam: '', label: 'Codex' },
};
const TASK_MODEL_KEYS = Object.keys(TASK_MODELS);
const taskCooldown = new Map(); // poolKey -> untilMs
const taskQuotaTimers = new Map(); // taskId -> Timeout
let tasks = [];
try { tasks = JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8')); if (!Array.isArray(tasks)) tasks = []; } catch (e) { tasks = []; }
// 09/12/2026 : les anciennes taches en attente forcees a « sonnet » (03/12) passent en « auto » (suivent la chaine des parametres).
let tasksMigrated = 0;
for (const t of tasks) {
  if (t.state === 'attente' && !t.modelPinned && t.model !== 'auto') { t.model = 'auto'; tasksMigrated++; }
}
function saveTasks() {
  try { fs.writeFileSync(TASKS_FILE + '.tmp', JSON.stringify(tasks, null, 1)); fs.renameSync(TASKS_FILE + '.tmp', TASKS_FILE); } catch (e) { log('taches : ecriture impossible ' + e.message); }
}
if (tasksMigrated) saveTasks();

function taskChain() {
  const raw = Array.isArray(SETTINGS.taskChain) ? SETTINGS.taskChain : TASK_DEFAULT_CHAIN;
  const out = [];
  for (const x of raw) {
    const k = String(x || '').trim().toLowerCase();
    if (TASK_MODELS[k] && !out.includes(k)) out.push(k);
  }
  return out.length ? out : TASK_DEFAULT_CHAIN.slice();
}
function taskChainFor(t) {
  const base = taskChain();
  const m = String((t && t.model) || 'auto').trim().toLowerCase();
  if (t && t.modelPinned && TASK_MODELS[m]) return [m].concat(base.filter(x => x !== m));
  if (m && m !== 'auto' && m !== 'sonnet' && TASK_MODELS[m]) return [m].concat(base.filter(x => x !== m));
  return base;
}
function taskPoolKey(engine, account, fam) {
  return engine + ':' + String(account || '') + (fam ? ':' + fam : '');
}
function taskIsCooled(poolKey) {
  const until = taskCooldown.get(poolKey) || 0;
  if (until > Date.now()) return true;
  if (until) taskCooldown.delete(poolKey);
  return false;
}
function taskMarkCooldown(poolKey, ms) {
  if (!poolKey) return;
  taskCooldown.set(poolKey, Date.now() + (ms || TASK_COOLDOWN_MS));
}
function taskWinPct(w) {
  if (!w) return null;
  if (w.resetsAt && w.resetsAt * 1000 < Date.now()) return 0;
  if (typeof w.pct === 'number') return w.pct;
  if (typeof w.utilization === 'number') return Math.round(w.utilization * 100);
  return null;
}
function taskWinReset(w, threshold) {
  if (!w || !w.resetsAt) return 0;
  const at = w.resetsAt * 1000;
  if (at <= Date.now()) return 0;
  const pct = taskWinPct(w);
  return pct !== null && pct >= threshold ? at : 0;
}
// Liste les comptes utilisables pour un maillon (jamais ASK_FIRST ni routerlab payant) avec leur etat quota.
function taskAccountsForSpec(spec) {
  const out = [];
  if (spec.engine === 'agy') {
    if (typeof ggReady !== 'function' || !ggReady() || typeof GG === 'undefined') return out;
    for (const a of GG.list) {
      if (a.pending || ASK_FIRST.has(a.alias)) continue;
      if (typeof ggConnected === 'function' && !ggConnected(a)) continue;
      if (typeof ggCan === 'function' && !ggCan(a, spec.model)) continue;
      const r = typeof ggRates !== 'undefined' ? (ggRates.get(a.alias) || {}) : {};
      if (/non éligible|connexion expirée/i.test(r.error || '')) continue;
      const rawF = r[spec.fam];
      const f = rawF && typeof ggFresh === 'function' ? ggFresh(rawF) : rawF;
      const p5 = taskWinPct(f && f.h5), p7 = taskWinPct(f && f.d7);
      const poolKey = taskPoolKey('agy', a.alias, spec.fam);
      const cooled = taskIsCooled(poolKey);
      const room = !cooled && (p5 === null || p5 < 90) && (p7 === null || p7 < 95);
      const resets = [taskWinReset(f && f.h5, 90), taskWinReset(f && f.d7, 95)].filter(Boolean);
      const resetAt = resets.length ? Math.max(...resets) : (cooled ? (taskCooldown.get(poolKey) || 0) : 0);
      out.push({ account: a.alias, room, load: Math.max(p5 !== null ? p5 : 50, p7 !== null ? p7 : 50), resetAt, poolKey });
    }
  } else if (spec.engine === 'claude') {
    if (typeof ACC === 'undefined' || !Array.isArray(ACC.list)) return out;
    for (const a of ACC.list) {
      if (a.pending || a.kind === 'routerlab' || ASK_FIRST.has(a.alias)) continue;
      if (typeof accHasCreds === 'function' && !accHasCreds(a)) continue;
      const r = typeof rateOf === 'function' ? rateOf(a.alias) : null;
      const uw = r && r.unifiedWindows;
      const p5 = taskWinPct(uw && uw.five_hour), p7 = taskWinPct(uw && uw.seven_day);
      const rejAt = r && r.status === 'rejected' && r.resetsAt ? r.resetsAt * 1000 : 0;
      const activeRej = !!(r && r.status === 'rejected' && (!r.resetsAt || rejAt > Date.now()));
      const poolKey = taskPoolKey('claude', a.alias, '');
      const cooled = taskIsCooled(poolKey);
      const room = !cooled && !activeRej && (p5 === null || p5 < 90) && (p7 === null || p7 < 95);
      const resets = [taskWinReset(uw && uw.five_hour, 90), taskWinReset(uw && uw.seven_day, 95), activeRej && rejAt > Date.now() ? rejAt : 0].filter(Boolean);
      const resetAt = resets.length ? Math.max(...resets) : (cooled ? (taskCooldown.get(poolKey) || 0) : 0);
      out.push({ account: a.alias, room, load: Math.max(p5 !== null ? p5 : 50, p7 !== null ? p7 : 50), resetAt, poolKey });
    }
  } else if (spec.engine === 'codex') {
    if (typeof CODEX === 'undefined' || !CODEX || typeof CX === 'undefined' || !Array.isArray(CX.list)) return out;
    for (const a of CX.list) {
      if (a.pending || ASK_FIRST.has(a.alias)) continue;
      if (typeof cxAuth === 'function' && !cxAuth(a)) continue;
      const r = typeof cxRates !== 'undefined' ? (cxRates.get(a.alias) || {}) : {};
      const h5 = typeof cxFresh === 'function' ? cxFresh(r.h5) : r.h5;
      const d7 = typeof cxFresh === 'function' ? cxFresh(r.d7) : r.d7;
      const p5 = taskWinPct(h5), p7 = taskWinPct(d7);
      const poolKey = taskPoolKey('codex', a.alias, '');
      const cooled = taskIsCooled(poolKey);
      const reached = !!(r.reached && ((p5 !== null && p5 >= 90) || (p7 !== null && p7 >= 95)));
      const room = !cooled && !reached && (p5 === null || p5 < 90) && (p7 === null || p7 < 95);
      const resets = [taskWinReset(h5, 90), taskWinReset(d7, 95)].filter(Boolean);
      const resetAt = resets.length ? Math.max(...resets) : (cooled ? (taskCooldown.get(poolKey) || 0) : 0);
      out.push({ account: a.alias, room, load: Math.max(p5 !== null ? p5 : 50, p7 !== null ? p7 : 50), resetAt, poolKey });
    }
  }
  return out.sort((x, y) => x.load - y.load);
}
function taskCandId(spec, account) {
  return spec.engine + ':' + spec.key + ':' + String(account || '');
}
function taskPickCandidate(t, triedSet, allowFull) {
  const tried = triedSet || new Set();
  const chain = taskChainFor(t);
  let fallback = null;
  for (const key of chain) {
    const spec = TASK_MODELS[key]; if (!spec) continue;
    const accs = taskAccountsForSpec(spec);
    for (const a of accs) {
      const cid = taskCandId(spec, a.account);
      if (tried.has(cid)) continue;
      const cand = { cid, key: spec.key, engine: spec.engine, model: spec.model, fam: spec.fam, label: spec.label, account: a.account, poolKey: a.poolKey, room: a.room, resetAt: a.resetAt };
      if (a.room) return cand;
      if (!fallback) fallback = cand;
    }
  }
  return allowFull ? fallback : null;
}
function taskEarliestReset(t, extraAt) {
  const times = [];
  if (extraAt && extraAt > Date.now()) times.push(extraAt);
  for (const key of taskChainFor(t)) {
    const spec = TASK_MODELS[key]; if (!spec) continue;
    for (const a of taskAccountsForSpec(spec)) {
      if (a.resetAt > Date.now()) times.push(a.resetAt);
    }
  }
  if (!times.length) return Date.now() + 30 * 60000;
  return Math.min(Math.min(...times) + 60000, Date.now() + 8 * 86400000);
}

// Derniere phrase de l'IA dans la session (texte hors sous-agents), pour « ou elle en est »
function taskLastText(s) {
  for (let i = s.buffer.length - 1; i >= 0; i--) {
    const o = s.buffer[i];
    if (o.type === 'assistant' && !o.parent_tool_use_id && o.message && Array.isArray(o.message.content)) {
      const t = o.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
      if (t) return t.slice(-600);
    }
  }
  return '';
}
function taskClearQuotaTimer(id) {
  const tm = taskQuotaTimers.get(id);
  if (tm) { clearTimeout(tm); taskQuotaTimers.delete(id); }
}
function taskArmQuotaRetry(t, at) {
  taskClearQuotaTimer(t.id);
  t.quotaAt = at;
  const delay = Math.max(1000, Math.min(at - Date.now(), 2147483647));
  const tm = setTimeout(() => {
    taskQuotaTimers.delete(t.id);
    if (t.state !== 'lancee' || t.live !== 'quota') return;
    if (t.quotaAt && t.quotaAt > Date.now() + 5000) { taskArmQuotaRetry(t, t.quotaAt); return; }
    t.quotaAt = 0; t.tried = [];
    taskRun(t, 'reprise automatique apres quota', { isRetry: true });
  }, delay);
  if (tm.unref) tm.unref();
  taskQuotaTimers.set(t.id, tm);
}

// Etat lisible, calcule depuis la session lancee (et garde dans la tache : il survit a la fermeture de la session)
function taskView(t) {
  const s = t.sessionId && sessions.get(t.sessionId);
  if (s && t.state === 'lancee') {
    const txt = taskLastText(s); if (txt) t.last = txt;
    const waitQ = (t.quotaAt && t.quotaAt > Date.now()) || (s.quotaAt && s.quotaAt > Date.now());
    if (waitQ) { t.live = 'quota'; t.doneAt = 0; }
    else if (s.status === 'waiting') t.live = 'attend';
    else if (s.status === 'working' || s.status === 'starting' || bgBusy(s)) t.live = 'en_cours';
    else if (s.pending) t.live = 'en_cours';
    else if (s.lastError || (typeof QUOTA_RE !== 'undefined' && t.last && QUOTA_RE.test(t.last) && !s.done)) { t.live = 'echec'; t.doneAt = 0; if (!t.error && s.lastError) t.error = s.lastError; }
    else { t.live = 'finie'; if (!t.doneAt) { t.doneAt = Date.now(); saveTasks(); } }
  } else if (t.state === 'lancee' && !s) {
    if (t.quotaAt && t.quotaAt > Date.now()) t.live = 'quota';
    else t.live = (t.live === 'finie' || t.live === 'echec' || t.live === 'quota') ? t.live : 'fermee';
  }
  return { id: t.id, title: t.title, when: t.when, model: t.model || 'auto', modelPinned: !!t.modelPinned, usedModel: t.usedModel || '', usedAccount: t.usedAccount || '', usedLabel: t.usedLabel || '', repeat: t.repeat || '', state: t.state, live: t.live || '', sessionId: s ? t.sessionId : '',
    launchedAt: t.launchedAt || 0, doneAt: t.doneAt || 0, quotaAt: t.quotaAt || 0, last: t.last || '', created: t.created, by: t.by || '', prompt: t.prompt, error: t.error || '' };
}
function tasksList() {
  return tasks.slice().sort((a, b) => (a.state === 'attente' ? 0 : 1) - (b.state === 'attente' ? 0 : 1) || (a.state === 'attente' ? a.when - b.when : (b.launchedAt || b.when) - (a.launchedAt || a.when))).map(taskView);
}

// Creation de la session selon le candidat choisi (Google ACP, Codex, ou Claude Anthropic)
function taskSession(t, cand) {
  const p0 = wtPresets()[0];
  const cwd = t.cwd && fs.existsSync(t.cwd) ? t.cwd : (p0 && p0.cwd && fs.existsSync(p0.cwd) ? p0.cwd : DEFAULT_CWD);
  let s;
  if (cand.engine === 'agy') {
    const parts = typeof agyModelParts === 'function' ? agyModelParts(cand.model) : { slug: cand.model, canEffort: false, effort: '' };
    const mode = (typeof lockBypass === 'function' && lockBypass()) ? 'bypassPermissions' : ((p0 && p0.mode) || 'bypassPermissions');
    s = createSession({ cwd, model: parts.slug, mode, engine: 'codex', agy: true, cxAccount: cand.account || null, title: '⏰ ' + t.title, autoTitle: false });
    s.permissionMode = mode;
    if (parts.canEffort) s.effort = parts.effort;
  } else if (cand.engine === 'codex') {
    s = createSession({ cwd, model: cand.model || '', engine: 'codex', cxAccount: cand.account || null, title: '⏰ ' + t.title, autoTitle: false });
  } else {
    const p = wtPresets().find(x => /sonnet/i.test((x.model || '') + x.name)) || p0;
    const pCwd = t.cwd && fs.existsSync(t.cwd) ? t.cwd : (p && p.cwd && fs.existsSync(p.cwd) ? p.cwd : DEFAULT_CWD);
    s = createSession({ cwd: pCwd, model: (p && (p.model || modelFor(p.id))) || modelFor('sonnet') || 'sonnet', mode: p && p.mode, env: p && p.env, title: '⏰ ' + t.title, autoTitle: false });
    if (cand.account) s.forceAccount = cand.account;
  }
  s.taskId = t.id;
  s.taskCand = cand;
  return s;
}
function taskPromptHead(t, why) {
  return '[Tache planifiee KloniDesk « ' + t.title + ' » - lancee ' + (why || 'a l’heure prevue') + ' le ' + new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) + ' (heure de Paris). '
    + 'Personne ne regarde en direct : travaille seul jusqu’au bout, puis termine par un court bilan (ce qui a change, ce qui attend une decision de ' + USER_NAME + ').]\n\n';
}
function taskScheduleRepeat(t) {
  if (t.repeatScheduled) return;
  if (t.repeat !== 'jour' && t.repeat !== 'semaine' && t.repeat !== 'mois') return;
  if (tasks.some(x => x !== t && x.state === 'attente' && x.title === t.title && x.repeat === t.repeat)) { t.repeatScheduled = true; return; }
  t.repeatScheduled = true;
  const step = (t.repeat === 'semaine' ? 7 : 1) * 24 * 3600 * 1000;
  let w = t.when;
  if (t.repeat === 'mois') {
    const d = new Date(w);
    while (d.getTime() <= Date.now()) { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    w = d.getTime();
  } else {
    while (w <= Date.now()) w += step;
  }
  tasks.push({ id: crypto.randomBytes(5).toString('hex'), title: t.title, when: w, prompt: t.prompt, model: t.model || 'auto', modelPinned: !!t.modelPinned, cwd: t.cwd, repeat: t.repeat, state: 'attente', created: Date.now(), by: t.by });
}
function taskRun(t, why, opts) {
  const manual = !!(opts && opts.manual);
  const isRetry = !!(opts && opts.isRetry);
  taskClearQuotaTimer(t.id);
  if (!isRetry) { t.tried = []; t.quotaAt = 0; }
  try {
    let cand = taskPickCandidate(t, new Set(t.tried || []), false);
    if (!cand) {
      const resetAt = taskEarliestReset(t);
      if (!manual && resetAt > Date.now()) {
        t.state = 'lancee'; t.live = 'quota'; t.launchedAt = t.launchedAt || Date.now(); t.doneAt = 0; t.last = '';
        t.error = 'Quota plein sur tous les modeles - reprise auto ' + new Date(resetAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit' });
        taskArmQuotaRetry(t, resetAt);
        taskScheduleRepeat(t);
        log('tache reportee (quota plein partout) : ' + t.title + ' -> ' + new Date(resetAt).toISOString());
        saveTasks(); broadcastList();
        return;
      }
      cand = taskPickCandidate(t, new Set(t.tried || []), true);
    }
    if (!cand) throw new Error('aucun compte ou modele disponible (verifie le panneau Comptes)');
    const s = taskSession(t, cand);
    t.tried = Array.isArray(t.tried) ? t.tried : [];
    if (!t.tried.includes(cand.cid)) t.tried.push(cand.cid);
    send(s, taskPromptHead(t, why) + t.prompt);
    t.sessionId = s.id; t.launchedAt = Date.now(); t.state = 'lancee'; t.live = 'en_cours'; t.doneAt = 0; t.quotaAt = 0; t.last = ''; t.error = '';
    t.usedModel = cand.key; t.usedAccount = cand.account; t.usedLabel = cand.label + (cand.account ? ' · ' + cand.account : '');
    log('tache lancee : ' + t.title + ' -> session ' + s.id + ' (' + t.usedLabel + ')');
    taskScheduleRepeat(t);
  } catch (e) { t.state = 'echec'; t.error = e.message; log('tache en echec : ' + t.title + ' : ' + e.message); }
  saveTasks(); broadcastList();
}

// Repli automatique en direct lorsqu'une session de tache planifiee frappe un quota (appele par quotaGuard dans 12-codex.js).
function taskOnQuota(s, o) {
  const t = tasks.find(x => x.id === s.taskId);
  if (!t || t.state !== 'lancee' || t.sessionId !== s.id) return false;
  const cur = s.taskCand || {
    cid: taskCandId({ engine: s.agy ? 'agy' : (s.engine === 'codex' ? 'codex' : 'claude'), key: t.usedModel || 'sonnet' }, s.account || ''),
    engine: s.agy ? 'agy' : (s.engine === 'codex' ? 'codex' : 'claude'),
    key: t.usedModel || 'sonnet',
    fam: s.agy ? (/claude|gpt/i.test(s.model || '') ? 'cl' : 'gem') : '',
    label: t.usedLabel || (s.agy ? 'Google' : s.engine === 'codex' ? 'Codex' : 'Sonnet'),
    account: s.account || '',
    poolKey: taskPoolKey(s.agy ? 'agy' : (s.engine === 'codex' ? 'codex' : 'claude'), s.account || '', s.agy ? (/claude|gpt/i.test(s.model || '') ? 'cl' : 'gem') : ''),
  };
  t.tried = Array.isArray(t.tried) ? t.tried : [];
  if (!t.tried.includes(cur.cid)) t.tried.push(cur.cid);
  taskMarkCooldown(cur.poolKey, TASK_COOLDOWN_MS);
  const hadWork = s.buffer.some(ev => ev.type === 'assistant' && !ev.parent_tool_use_id && ev.message && ev.message.model !== '<synthetic>'
    && Array.isArray(ev.message.content) && ev.message.content.some(c => c.type === 'tool_use' || (c.type === 'text' && c.text && !QUOTA_RE.test(c.text))));
  const next = taskPickCandidate(t, new Set(t.tried), false);
  if (next) {
    const curName = cur.label + (cur.account && !String(cur.label).includes(cur.account) ? ' (' + cur.account + ')' : '');
    const nextName = next.label + (next.account ? ' · ' + next.account : '');
    emit(s, { type: 'kloni', subtype: 'notice', text: 'Quota atteint sur ' + curName + ' : tache basculee automatiquement sur ' + nextName + '.' });
    try {
      const ns = taskSession(t, next);
      if (!t.tried.includes(next.cid)) t.tried.push(next.cid);
      const fromName = cur.engine === 'agy' ? 'Google' : cur.engine === 'codex' ? 'Codex' : 'Claude';
      const prompt = hadWork && typeof handoffText === 'function'
        ? '[Repli automatique apres quota atteint sur ' + curName + '.]\n\n' + handoffText(s, fromName) + '\n\nConsigne initiale de la tache :\n' + t.prompt
        : taskPromptHead(t, 'en repli auto apres quota sur ' + curName) + t.prompt;
      send(ns, prompt);
      t.sessionId = ns.id; t.usedModel = next.key; t.usedAccount = next.account; t.usedLabel = nextName;
      t.live = 'en_cours'; t.doneAt = 0; t.quotaAt = 0; t.error = '';
      log('tache repli quota : ' + t.title + ' : ' + curName + ' -> ' + nextName + ' (session ' + ns.id + (hadWork ? ', relais' : ', relance') + ')');
      saveTasks(); broadcastList();
      return true;
    } catch (e) {
      log('tache repli quota echec : ' + t.title + ' : ' + e.message);
    }
  }
  // Tous les modeles/comptes de la chaine sont pleins : reprise au plus proche reset parmi tous les comptes
  const m = String((o && o.result) || '').match(/\|(\d{10})\b/);
  const extraAt = m ? Number(m[1]) * 1000 : 0;
  const resetAt = taskEarliestReset(t, extraAt);
  s.quotaAt = resetAt;
  t.live = 'quota'; t.doneAt = 0; t.quotaAt = resetAt;
  const whenTxt = new Date(resetAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  t.error = 'Quota plein partout - reprise auto ' + whenTxt;
  taskArmQuotaRetry(t, resetAt);
  emit(s, { type: 'kloni', subtype: 'notice', text: 'Quota plein sur tous les modeles de la chaine : la tache reprendra automatiquement ' + whenTxt + '.' });
  log('tache quota plein partout : ' + t.title + ' -> reprise ' + new Date(resetAt).toISOString());
  saveTasks(); broadcastList();
  return true;
}

function tasksTick() {
  const now = Date.now();
  for (const t of tasks.slice()) {
    if (t.state === 'lancee' && t.live === 'quota' && t.quotaAt > 0 && !taskQuotaTimers.has(t.id)) {
      if (t.quotaAt <= now) {
        if (now - t.quotaAt > TASK_LATE_MS) { t.state = 'manquee'; t.live = 'echec'; t.quotaAt = 0; t.error = 'serveur arrete a la reprise quota'; saveTasks(); }
        else { t.quotaAt = 0; t.tried = []; taskRun(t, 'reprise automatique apres quota', { isRetry: true }); }
      } else {
        taskArmQuotaRetry(t, t.quotaAt);
      }
      continue;
    }
    if (t.state !== 'attente' || t.when > now) continue;
    if (now - t.when > TASK_LATE_MS) { t.state = 'manquee'; t.error = 'serveur arrete a l’heure prevue'; saveTasks(); continue; }
    taskRun(t, now - t.when > 120000 ? 'en retard (serveur arrete a l’heure prevue)' : '');
  }
}
if (!process.env.KLONIDESK_NO_TASKS) { setInterval(tasksTick, 30000); setTimeout(tasksTick, 5000); }

// Operations (page, appli, outil en ligne de commande)
function taskNormalizeModel(raw) {
  const m = String(raw || '').trim().toLowerCase();
  if (!m || m === 'auto' || m === 'opus' || m === 'fable') return { model: 'auto', pinned: false }; // jamais Opus/Fable (03/12)
  if (TASK_MODELS[m]) return { model: m, pinned: true };
  return { model: 'auto', pinned: false };
}
function taskOp(b) {
  const op = String(b.op || '');
  if (op === 'add') {
    const title = String(b.title || '').trim().slice(0, 120), prompt = String(b.prompt || '').trim();
    const when = typeof b.when === 'number' ? b.when : Date.parse(String(b.when || ''));
    if (!title || !prompt) throw new Error('titre et prompt obligatoires');
    if (!Number.isFinite(when)) throw new Error('heure illisible (ex. 2026-11-25T10:00:00+01:00)');
    if (prompt.length > 20000) throw new Error('prompt trop long (20 000 caracteres max)');
    const nm = taskNormalizeModel(b.model);
    const t = { id: crypto.randomBytes(5).toString('hex'), title, when, prompt, model: nm.model, modelPinned: nm.pinned,
      cwd: typeof b.cwd === 'string' ? b.cwd : '', repeat: b.repeat === 'jour' || b.repeat === 'semaine' || b.repeat === 'mois' ? b.repeat : '', state: 'attente', created: Date.now(), by: String(b.by || '').slice(0, 60) };
    tasks.push(t); saveTasks(); return taskView(t);
  }
  const t = tasks.find(x => x.id === String(b.id || '')); if (!t) throw new Error('tache introuvable');
  if (op === 'run') {
    taskView(t);
    if (t.state === 'lancee' && t.live === 'en_cours') throw new Error('deja en cours');
    taskRun(t, 'a la main depuis KloniDesk', { manual: true });
    return taskView(t);
  }
  if (op === 'cancel') {
    if (t.state !== 'attente' && !(t.state === 'lancee' && t.live === 'quota')) throw new Error('seule une tache en attente s’annule');
    taskClearQuotaTimer(t.id); t.quotaAt = 0; t.state = 'annulee'; saveTasks(); return taskView(t);
  }
  if (op === 'delete') {
    if (t.state === 'attente') throw new Error('annuler d’abord');
    taskClearQuotaTimer(t.id); tasks = tasks.filter(x => x !== t); saveTasks(); return { id: t.id, deleted: true };
  }
  if (op === 'move') {
    if (t.state !== 'attente') throw new Error('seule une tache en attente se deplace');
    const w = Date.parse(String(b.when || '')); if (!Number.isFinite(w)) throw new Error('heure illisible');
    t.when = w; saveTasks(); return taskView(t);
  }
  throw new Error('operation inconnue');
}
