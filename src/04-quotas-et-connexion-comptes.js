'use strict';
// ---------- Quota (dernier connu PAR COMPTE, garde sur disque) ----------
// Deux sources : l'evenement rate_limit_event des sessions (temps reel) et l'API d'usage du compte
// (api.anthropic.com/api/oauth/usage, la meme que /usage) pour un compte qui ne tourne pas en ce moment.
const RATE_FILE = path.join(DATA_DIR, 'rate.json');
let rates = {};
try { const r = JSON.parse(fs.readFileSync(RATE_FILE, 'utf8')); rates = r && r.unifiedWindows ? { principal: r } : (r || {}); } catch (e) { /* aucun */ }
function rateOf(alias) { return rates[alias || ACC.active] || null; }
// Journal des jauges (03/12/2026) : quota-history.jsonl = une ligne par changement de pourcentage (ou toutes les 10 min au plus),
// avec la SOURCE (api / session / sonde) et les sessions qui travaillaient sur ce compte a cet instant => « qui a mange le quota ? ».
const QH_FILE = path.join(DATA_DIR, 'quota-history.jsonl');
try { if (fs.statSync(QH_FILE).size > 8 * 1024 * 1024) fs.renameSync(QH_FILE, QH_FILE + '.1'); } catch (e) { /* pas encore de journal */ }
const qhLast = new Map(), qeLogged = new Map();
function quotaJournalErr(alias, err) { // l'API d'usage refuse (429...) : la jauge reste figee, on le consigne (1 ligne / 10 min max)
  try { const k = 'e:' + alias, l = qhLast.get(k); if (l && Date.now() - l.at < 10 * 60000) return; qhLast.set(k, { at: Date.now() }); appendLater(QH_FILE, JSON.stringify({ at: new Date().toISOString(), acc: alias, src: 'api-erreur', err: String(err) }) + '\n'); } catch (e) { /* best effort */ }
}
function quotaJournal(alias, r, src) {
  try {
    const uw = (r && r.unifiedWindows) || {}, pc = x => x && typeof x.utilization === 'number' ? Math.round(x.utilization * 100) : null;
    const h5 = pc(uw.five_hour), d7 = pc(uw.seven_day), key = h5 + '/' + d7, last = qhLast.get(alias);
    if (last && last.key === key && Date.now() - last.at < 10 * 60000) return;
    qhLast.set(alias, { key, at: Date.now() });
    const live = [...sessions.values()].filter(s => s.proc && s.account === alias && (s.status === 'working' || s.status === 'waiting' || s.status === 'starting'))
      .map(s => ({ id: s.id, t: String(s.title || '').slice(0, 40), m: s.lastModelId || s.model || '', st: s.status }));
    appendLater(QH_FILE, JSON.stringify({ at: new Date().toISOString(), acc: alias, src: src || 'session', h5, d7, r5: uw.five_hour && uw.five_hour.resetsAt || null, r7: uw.seven_day && uw.seven_day.resetsAt || null, live }) + '\n');
  } catch (e) { /* journal best effort */ }
}
function saveRate(r, alias, src) { rates[alias || ACC.active] = Object.assign({}, r, { at: Date.now() }); quotaJournal(alias || ACC.active, r, src || (r && r.src) || 'session'); writeLater(RATE_FILE, JSON.stringify(rates)); }

// Registre de consommation PAR DISCUSSION (03/12/2026) : usage-ledger.jsonl = une ligne par reponse de Claude (jetons entree / sortie /
// ecriture cache / lecture cache), avec compte, session KloniDesk, session Claude, titre, modele, agent de fond ou non.
// `tools/quota-qui.py` en tire « cette discussion = X % du quota 7 j ». Dedoublonne par id de message (un message = plusieurs evenements).
const UL_FILE = path.join(DATA_DIR, 'usage-ledger.jsonl');
try { if (fs.statSync(UL_FILE).size > 30 * 1024 * 1024) fs.renameSync(UL_FILE, UL_FILE + '.1'); } catch (e) { /* pas encore de registre */ }
function usageLedger(s, o) {
  try {
    const m = o.message, u = m && m.usage; if (!u || m.model === '<synthetic>') return;
    if (m.id && s.ulLast === m.id) return; s.ulLast = m.id;
    appendLater(UL_FILE, JSON.stringify({ at: new Date().toISOString(), acc: s.account || ACC.active, sid: s.id, cs: s.claudeSession || '', t: String(s.title || '').slice(0, 50), m: m.model, i: u.input_tokens || 0, o: u.output_tokens || 0, cw: u.cache_creation_input_tokens || 0, c5: (u.cache_creation && u.cache_creation.ephemeral_5m_input_tokens) || 0, cr: u.cache_read_input_tokens || 0, sub: o.parent_tool_use_id ? 1 : 0, task: /^⏰/.test(s.title || '') ? 1 : 0 }) + '\n');
  } catch (e) { /* registre best effort */ }
}
const usageBusy = new Map(), usageBackoff = new Map(); // recul apres un 429 : Retry-After ou 15 min, double a chaque 429 d'affilee, 1 h max
// Reinitialisations « en reserve » (programme cedar_ember de Claude) : rendues par la meme API d'usage, mais seulement
// quand la demande vient du CLI (sinon ineligible_reason "surface"). On reprend donc l'identite du Claude Code installe ici.
let CLI_UA = 'claude-cli';
const CLI_UA_READY = execFileP(CLAUDE, ['--version'], { timeout: 15000 }).then(out => { if (out) CLI_UA = 'claude-cli/' + out.trim().split(' ')[0] + ' (external, cli)'; }); // 05/12 : sans bloquer le demarrage (jusqu'a 15 s avant)
// Gardees sur disque : apres un redemarrage, un 429 de l'API d'usage les faisait disparaitre de l'ecran (22/12).
const GRANTS_FILE = path.join(DATA_DIR, 'grants.json');
const grantsOf = new Map(), usageAt = new Map();
try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(GRANTS_FILE, 'utf8')))) grantsOf.set(k, v); } catch (e) { /* aucune */ }
const grantsVivantes = alias => (grantsOf.get(alias) || []).filter(g => !(Date.parse(g.endsAt) <= Date.now()));
function saveGrants(alias, list) {
  grantsOf.set(alias, list);
  try { fs.writeFileSync(GRANTS_FILE, JSON.stringify(Object.fromEntries(grantsOf))); } catch (e) { log('resets non sauves', e.message); }
}
function accOrg(a) {
  const f = a.kind === 'main' ? path.join(HOME, '.claude.json') : path.join(accCfgDir(a), '.claude.json');
  try { return (JSON.parse(fs.readFileSync(f, 'utf8')).oauthAccount || {}).organizationUuid || ''; } catch (e) { return ''; }
}
async function refreshUsage(a, force) {
  if (a.frozen || usageBusy.get(a.alias) || (!force && Date.now() - (usageAt.get(a.alias) || 0) < 60000) || Date.now() < (usageBackoff.get(a.alias) || { until: 0 }).until) return; // gele ou 429 = on s'arrete d'appeler
  const c = accCreds(a);
  if (!c || !c.accessToken || (c.expiresAt && c.expiresAt < Date.now() + 30000)) return; // jeton expire : la prochaine session le renouvelle
  usageBusy.set(a.alias, true);
  try {
    await CLI_UA_READY; // la bonne identite du CLI avant le premier appel (sinon refus « surface »)
    usageAt.set(a.alias, Date.now());
    const r = await fetch('https://api.anthropic.com/api/oauth/usage?cedar_ember=1&skip_spend=1', { headers: { Authorization: 'Bearer ' + c.accessToken, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': CLI_UA }, signal: AbortSignal.timeout(8000) });
    if (r.ok) {
      const j = await r.json();
      const ce = j.cedar_ember;
      if (ce) saveGrants(a.alias, (ce.grants || []).filter(g => g.resets_left > 0).map(g => ({ id: g.id, label: g.label, left: g.resets_left, endsAt: g.ends_at, usable: !!g.usable_now, clears: g.clears || [], why: g.unavailable_reason || '', fable: /fable/i.test(g.id + ' ' + g.label) })));
      const w = x => x && typeof x.utilization === 'number' ? { utilization: x.utilization / 100, resetsAt: Math.round(Date.parse(x.resets_at) / 1000) } : undefined;
      saveRate({ unifiedWindows: { five_hour: w(j.five_hour), seven_day: w(j.seven_day) }, src: 'api' }, a.alias);
          if (a.usageErr) { log('quota api retablie', a.alias, '(avant : ' + a.usageErr + ')'); delete a.usageErr; qeLogged.delete(a.alias); }
      usageBackoff.delete(a.alias);
    } else { if (qeLogged.get(a.alias) !== r.status) { qeLogged.set(a.alias, r.status); log('quota api ERREUR', a.alias, 'HTTP', r.status, '- jauge figee tant que ca dure'); } quotaJournalErr(a.alias, 'HTTP ' + r.status); a.usageErr = r.status;
      if (r.status === 429) { const prev = usageBackoff.get(a.alias) || { n: 0 }, ra = parseInt(r.headers.get('retry-after'), 10), ms = Math.min(3600e3, Math.max(Number.isFinite(ra) ? ra * 1000 : 0, 15 * 60e3 * Math.pow(2, prev.n))); usageBackoff.set(a.alias, { n: prev.n + 1, until: Date.now() + ms }); log('quota api recul', a.alias, Math.round(ms / 60000), 'min (Retry-After', r.headers.get('retry-after') || 'absent', ')'); } }
  } catch (e) { if (qeLogged.get(a.alias) !== e.message) { qeLogged.set(a.alias, e.message); log('quota api ERREUR', a.alias, e.message); } quotaJournalErr(a.alias, e.message); a.usageErr = e.message; }
  usageBusy.delete(a.alias);
}
async function accountsView() {
  const visible = ACC.list.filter(a => a.kind !== 'main' || a.pending || (typeof claudeLogged === 'function' ? claudeLogged(a) : accHasCreds(a)));
  await Promise.all([
    ...visible.map(a => refreshUsage(a)),
    typeof ocRefreshQuota === 'function' ? ocRefreshQuota(false).catch(() => {}) : Promise.resolve(),
  ]);
  return {
    codex: await cxView(), // comptes Codex (12-codex.js), memes jauges
    google: typeof ggView === 'function' ? ggView() : { available: false, list: [], discover: [] }, // comptes Google / Antigravity (44-comptes-google.js)
    opencode: typeof ocView === 'function' ? ocView() : { available: false, ultra: false, models: [] }, // OpenCode CLI / pilote Google AI Ultra (51-opencode.js)
    active: visible.some(a => a.alias === ACC.active) ? ACC.active : (visible[0] ? visible[0].alias : ''), canLogin: !IS_WIN, rlModels: RL_MODELS, // modeles du secours RouterLab (03-comptes.js)
    alerts: typeof accAlerts !== 'undefined' ? accAlerts : [], // 21-alertes-comptes.js
    list: visible.map(a => {
      // grants = remises a zero des limites en reserve : montrees seulement si allowLimitReset (version publique : non, 25/11)
      const r = rateOf(a.alias), uw = r && r.unifiedWindows;
      const win = x => x ? { pct: x.resetsAt && x.resetsAt * 1000 < Date.now() ? 0 : Math.round(x.utilization * 100), resetsAt: x.resetsAt } : null; // fenetre deja finie = repartie de zero (22/11)
      const stale = !!(r && r.at && (Date.now() - r.at > 12 * 3600e3));
      return { alias: a.alias, kind: a.kind, frozen: !!a.frozen || undefined, frozenAt: a.frozenAt || undefined, stale: stale || undefined, usageErr: a.usageErr || undefined, askFirst: ASK_FIRST.has(a.alias) || undefined, credit: a.kind === 'routerlab' ? rlCredit(a) : undefined, email: accEmail(a), pending: !!a.pending, h5: uw && !a.frozen ? win(uw.five_hour) : null, d7: uw && !a.frozen ? win(uw.seven_day) : null, at: r ? r.at || null : null, grants: CONFIG.allowLimitReset === true && !a.frozen ? grantsVivantes(a.alias) : [], sub: typeof subView === 'function' ? subView(a) : (typeof subInfo !== 'undefined' ? subInfo.get(a.alias) || null : null), sessions: [...sessions.values()].filter(s => s.proc && s.account === a.alias).length };
    }),
  };
}
// ---------- Mise a jour AUTOMATIQUE des jauges (22/11) ----------
// Avant : les jauges ne bougeaient que par un evenement de session ou l'API d'usage, et celle-ci saute un compte dont le jeton
// d'acces a expire (toutes les ~8 h pour un compte « connexion » non utilise) ou ne repond pas pour un compte « jeton » :
// un compte qu'on n'utilise pas restait fige des heures (mesure serveur : 52 h). Maintenant, toutes les 3 min, sans page ouverte :
// API d'usage ; et si elle ne peut pas (ou donnees de plus de 55 min), une SONDE = un mini message Haiku (« ok ») par le CLI du
// compte, qui renouvelle son jeton et rend les limites (rate_limit_event). Au plus une sonde par compte et par heure (~0,004 $ au tarif API chacune, mesure 22/11), jamais
// sur un compte qui a une session en cours (celle-ci rend deja les limites en direct).
const probeAt = new Map();
function probeAccount(a) {
  return new Promise(resolve => {
    probeAt.set(a.alias, Date.now());
    const env = Object.assign({}, process.env, accEnv(a)); for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
    let out = '', done = false;
    const p = spawn(CLAUDE, ['-p', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config', 'ok'], { cwd: os.tmpdir(), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const fin = () => { if (done) return; done = true; clearTimeout(tm); try { killTree(p); } catch (e) { /* fini */ } resolve(); };
    const tm = setTimeout(fin, 90000);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => { out += d; let i; while ((i = out.indexOf('\n')) >= 0) { const l = out.slice(0, i); out = out.slice(i + 1); if (!l.includes('rate_limit_event')) continue; try { const o = JSON.parse(l); if (o.type === 'rate_limit_event' && o.rate_limit_info) saveRate(o.rate_limit_info, a.alias, 'sonde'); } catch (e) { /* ligne abimee */ } } });
    p.on('error', fin); p.on('close', fin);
  });
}
let usageTickBusy = false;
async function usageTick() {
  if (usageTickBusy) return; usageTickBusy = true;
  try {
    for (const a of ACC.list.slice()) {
      if (a.pending || a.frozen) continue;
      await refreshUsage(a, true);
      const r = rateOf(a.alias), age = Date.now() - ((r && r.at) || 0);
      const live = [...sessions.values()].some(s => s.proc && s.account === a.alias && (s.status === 'working' || s.status === 'waiting'));
      if (age > 55 * 60000 && !live && Date.now() - (probeAt.get(a.alias) || 0) > 60 * 60000 && !process.env.KLONIDESK_NO_PROBE && accHasCreds(a)) { log('quota sonde', a.alias, 'donnees de', Math.round(age / 60000), 'min'); await probeAccount(a); }
    }
    for (const a of CX.list.slice()) if (!a.pending) await cxUsage(a, true);
    if (typeof ocRefreshQuota === 'function') await ocRefreshQuota(false);
    broadcastList();
  } catch (e) { log('usageTick', e.message); }
  usageTickBusy = false;
}
if (!process.env.KLONIDESK_NO_ALERTS) { setTimeout(usageTick, 20 * 1000); setInterval(usageTick, 3 * 60 * 1000); }
// Nom automatique d'un compte ajoute sans nom : « claude » / « google » / « codex 1 »... puis renomme d'apres l'e-mail une fois connecte
function freeAlias(base, taken) {
  if (!taken(base)) return base;
  for (let i = 1; i < 100; i++) { const n = base + ' ' + i; if (!taken(n)) return n; }
  return base + ' ' + Date.now() % 1000;
}
function autoRename(a) {
  try {
    if (!a || !a.auto || a.pending) return;
    const isCx = CX.list.includes(a), em = isCx ? (cxRates.get(a.alias) || {}).email : accEmail(a);
    const nv = String(em || '').split('@')[0].replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 24);
    if (!nv || !ALIAS_RE.test(nv) || (isCx ? cxGet(nv) : accGet(nv))) return;
    if (isCx) { if (CX.active === a.alias) CX.active = nv; const r = cxRates.get(a.alias); cxRates.delete(a.alias); if (r) cxRates.set(nv, r); a.alias = nv; delete a.auto; cxSave(); }
    else { if (rates[a.alias]) { rates[nv] = rates[a.alias]; delete rates[a.alias]; } for (const x of sessions.values()) if (x.account === a.alias) x.account = nv; if (ACC.active === a.alias) ACC.active = nv; a.alias = nv; delete a.auto; saveAcc(); }
    log('compte renomme d apres l e-mail', nv);
  } catch (e) { log('autoRename', e.message); }
}
// Bascule : les sessions au repos sont arretees (reprise transparente au prochain message, sur le nouveau compte) ;
// celles qui travaillent finissent leur tour sur l'ancien compte et basculent a l'arret suivant.
function accSwitch(alias) {
  ACC.active = alias; saveAcc();
  for (const s of sessions.values()) if (s.proc && s.account && s.account !== alias) { stopIdle(s); setTimeout(() => wake(s), 4000); }
}
// Connexion claude.ai d'un compte de plus : `claude auth login` dans un pseudo-terminal (script), lien rendu a la
// page, code colle par l’auteur dans la page puis ecrit sur l'entree du processus.
const logins = new Map();
const ANSI_RE = /\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]/g;
// Faux navigateur de `claude auth login` : ecrit le lien recu dans $KLONI_BROWSER_OUT (cree une fois dans le dossier de donnees)
function loginBrowserHelper() {
  const f = path.join(DATA_DIR, IS_WIN ? 'login-browser.cmd' : 'login-browser.sh');
  const body = IS_WIN ? '@echo off\r\n>>"%KLONI_BROWSER_OUT%" echo(%1\r\n' : '#!/bin/sh\nprintf "%s\\n" "$1" >> "$KLONI_BROWSER_OUT"\n';
  try { if (fs.readFileSync(f, 'utf8') !== body) throw 0; } catch (e) { fs.writeFileSync(f, body, { mode: 0o700 }); }
  return f;
}
function accLogin(a) {
  const old = logins.get(a.alias); if (old) { try { old.p.kill(); } catch (e) { /* fini */ } }
  const dir = accCfgDir(a); accLinkShared(dir);
  const env = Object.assign({}, process.env, { CLAUDE_CONFIG_DIR: dir }); delete env.CLAUDE_CODE_OAUTH_TOKEN;
  // Windows (22/11) : `claude auth login` marche sans pseudo-terminal (affiche le lien, lit le code sur l'entree standard)
  // 25/11 : « des qu'on fait Autoriser sur Claude, ca repart direct a KloniDesk ». Le CLI passe a son « navigateur » le lien
  // AUTOMATIQUE (redirect_uri = http://localhost:<port>/callback : apres Autoriser, claude.ai renvoie le code au CLI tout
  // seul, plus de code a copier). BROWSER = petit script qui ecrit ce lien dans un fichier ; c'est la page qui l'ouvre.
  // Le lien MANUEL (code a coller) reste lu sur la sortie : seul possible quand la page n'est pas sur la meme machine (Cloud).
  const autoF = path.join(DATA_DIR, 'login-' + a.id + '.url'); try { fs.unlinkSync(autoF); } catch (e) { /* absent */ }
  env.BROWSER = loginBrowserHelper(); env.KLONI_BROWSER_OUT = autoF;
  const p = IS_WIN ? spawn(CLAUDE, ['auth', 'login', '--claudeai'], { cwd: HOME, env, windowsHide: true }) : spawn('script', ['-qfc', CLAUDE + ' auth login --claudeai', '/dev/null'], { cwd: HOME, env });
  const L = { p, out: '', url: '', auto: '', done: false, ok: false };
  const autoT = setInterval(() => { if (L.done) return clearInterval(autoT); try { const m = fs.readFileSync(autoF, 'utf8').match(/https:\/\/\S+?\/oauth\/authorize\?[^\s"]+/); if (m) { L.auto = m[0]; clearInterval(autoT); fs.unlinkSync(autoF); } } catch (e) { /* pas encore */ } }, 150);
  logins.set(a.alias, L);
  const onData = d => { L.out = (L.out + d).slice(-20000); const m = L.out.match(/https:\/\/claude\.(?:com|ai)\/[^\s\x07\x1b]*oauth\/authorize\?[^\s\x07\x1b]+/); if (m && !L.url) L.url = m[0]; };
  p.stdout.on('data', onData); p.stderr.on('data', onData);
  p.on('exit', () => { L.done = true; L.ok = accHasCreds(a); if (L.ok) { delete a.pending; saveAcc(); log('compte connecte', a.alias); loginAdopt(a); refreshUsage(a, true).then(() => autoRename(a)); } });
  setTimeout(() => { if (!L.done) try { p.kill(); } catch (e) { /* fini */ } }, 15 * 60 * 1000);
  return L;
}

function tailUsage(file) {
  try {
    const size = fs.statSync(file).size, len = Math.min(size, 256 * 1024);
    const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, size - len); fs.closeSync(fd);
    const lines = b.toString('utf8').split('\n').reverse();
    for (const l of lines) { if (l.includes('"compact_boundary"')) return { compacted: true }; if (!l.includes('"usage"') || !l.includes('"assistant"')) continue; try { const o = JSON.parse(l); if (o.type === 'assistant' && o.message && o.message.usage && o.message.model !== '<synthetic>') return { usage: o.message.usage, model: o.message.model }; } catch (e) { /* ligne coupee */ } }
  } catch (e) { /* rien */ }
  return null;
}
function statusInput({ cwd, sessionId, model, usage, ctxWin, cost, account }) {
  const win = ctxWin || 1000000;
  const used = usage ? (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0) : 0;
  const lr = rateOf(account), rl = lr && lr.unifiedWindows;
  const fam = /opus/i.test(model) ? 'Opus' : /sonnet/i.test(model) ? 'Sonnet' : /haiku/i.test(model) ? 'Haiku' : 'Claude';
  const ver = ((model || '').match(/(\d+)-(\d+)$/) || []).slice(1).join('.');
  return {
    session_id: sessionId || '', cwd, workspace: { current_dir: cwd, project_dir: cwd },
    transcript_path: sessionId ? path.join(PROJECTS_DIR, slugOf(cwd), sessionId + '.jsonl') : '',
    model: { id: model || '', display_name: fam + (ver ? ' ' + ver : '') }, cost: { total_cost_usd: cost || 0 },
    context_window: { used_percentage: win ? used * 100 / win : 0, context_window_size: win, current_usage: usage || null },
    rate_limits: rl ? {
      five_hour: rl.five_hour ? { used_percentage: rl.five_hour.utilization * 100, resets_at: rl.five_hour.resetsAt } : undefined,
      seven_day: rl.seven_day ? { used_percentage: rl.seven_day.utilization * 100, resets_at: rl.seven_day.resetsAt } : undefined,
    } : undefined,
  };
}

const gitCache = new Map();
// Rendu immediat de la derniere valeur connue ; la mise a jour se fait en arriere-plan (jamais d'attente)
// ⛔ Plus de `git diff HEAD --shortstat` (retire le 16/11, regle du 29/10 : DOCS/kb/git-multisession.md « barre d'etat ») :
// lance en boucle sur un depot partage par ~10 sessions, il rafraichit l'index (prend .git/index.lock), coute ~3 s de CPU
// sous charge, et un timeout le TUE en pleine ecriture => index.lock orphelin => tous les git d'ecriture echouent.
// A la place, comme la barre du terminal : « a publier » = `git cherry origin/main HEAD` moins les commits atteste livres
// (.git/git-safe-attested). Refs et objets seulement, GIT_OPTIONAL_LOCKS=0, aucun verrou.
function gitInfo(cwd) {
  const c = gitCache.get(cwd) || { t: 0, v: { branch: '', pub: null }, busy: false };
  gitCache.set(cwd, c);
  if (!c.busy && Date.now() - c.t > 60000) {
    c.busy = true;
    const { execFile } = require('child_process');
    const opt = { encoding: 'utf8', timeout: 20000, windowsHide: true, env: Object.assign({}, process.env, { GIT_OPTIONAL_LOCKS: '0' }) };
    execFile('git', ['-C', cwd, 'branch', '--show-current'], opt, (e1, out1) => {
      execFile('git', ['-C', cwd, 'cherry', 'origin/main', 'HEAD'], opt, (e2, out2) => {
        execFile('git', ['-C', cwd, 'rev-parse', '--absolute-git-dir'], opt, (e3, out3) => {
          let pub = null;
          if (!e2) {
            let att = new Set();
            try { att = new Set(fs.readFileSync(path.join(String(out3).trim(), 'git-safe-attested'), 'utf8').split('\n').map(l => l.split(' ')[0]).filter(Boolean)); } catch (e) { /* aucun */ }
            pub = String(out2).split('\n').filter(l => l.startsWith('+ ')).map(l => l.slice(2).trim()).filter(h => !att.has(h)).length;
          }
          c.v = { branch: e1 ? '' : String(out1).trim(), pub, behind: c.v.behind, fetchAt: c.v.fetchAt };
          c.t = Date.now(); c.busy = false;
          // RETARD (23/11) : commits de GitHub pas encore sur ce PC = `git cherry HEAD origin/main` (+ = absent en local, meme rebase)
          // ~2 s sur un gros depot -> toutes les 5 min seulement ; « vu a » = heure du dernier fetch (FETCH_HEAD), jamais de fetch ici.
          if (!e3 && Date.now() - (c.tb || 0) > 300000) {
            c.tb = Date.now();
            execFile('git', ['-C', cwd, 'cherry', 'HEAD', 'origin/main'], Object.assign({}, opt, { maxBuffer: 16 * 1024 * 1024 }), (e4, out4) => {
              let at = null; try { at = fs.statSync(path.join(String(out3).trim(), 'FETCH_HEAD')).mtimeMs; } catch (e) { /* jamais recupere */ }
              c.v = Object.assign({}, c.v, { behind: e4 ? null : String(out4).split('\n').filter(l => l.startsWith('+ ')).length, fetchAt: at });
            });
          }
        });
      });
    });
  }
  return c.v;
}
// Cout du jour : le meme cache que la barre d'etat du terminal (~/.claude/daycost-cache), rafraichi avec le meme verrou partage.
function dayCost() {
  const cache = path.join(HOME, '.claude', 'daycost-cache'), lock = path.join(HOME, '.claude', 'daycost-lock');
  const age = f => { try { return (Date.now() - fs.statSync(f).mtimeMs) / 1000; } catch (e) { return Infinity; } };
  try {
    const script = path.join(HOME, '.claude', 'today-cost.sh');
    if (fs.existsSync(script) && age(cache) > 300 && age(lock) > 45) {
      fs.writeFileSync(lock, String(Date.now()));
      const bash = fs.existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
      spawn(bash, [script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    }
  } catch (e) { /* rien */ }
  let txt = ''; try { txt = fs.readFileSync(cache, 'utf8').trim(); } catch (e) { return dayCostFallback(); }
  const m = txt.match(/\$\s?([\d.,]+)/);
  return m ? { usd: Number(m[1].replace(',', '.')), stale: age(cache) > 600, text: txt } : null;
}
// Serveur sans le script du terminal (serveur, 19/11) : cout du jour calcule par ccusage, toutes les 5 min, en arriere-plan
let dayFb = { t: 0, v: null, busy: false };
function dayCostFallback() {
  if (!dayFb.busy && Date.now() - dayFb.t > 900000 && typeof runCcusage === 'function') { // 06/12 : 5 -> 15 min (ccusage relit tous les journaux)
    dayFb.busy = true;
    const d = new Date(), ymd = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    runCcusage(['daily', '--since', ymd, '--json']).then(j => {
      dayFb.busy = false; dayFb.t = Date.now();
      if (j && j.daily) { const usd = j.daily.reduce((n, x) => n + (x.totalCost || 0), 0); dayFb.v = { usd, stale: false, text: 'Aujourd hui : $' + usd.toFixed(2) + ' (ccusage)' }; }
    });
  }
  return dayFb.v ? Object.assign({}, dayFb.v, { stale: Date.now() - dayFb.t > 1800000 }) : null;
}
function statusData(inp, mcp, account) {
  const lr = rateOf(account), rl = lr && lr.unifiedWindows;
  const win = (w, span) => w ? { pct: w.resetsAt && w.resetsAt * 1000 < Date.now() ? 0 : Math.round(w.utilization * 100), resetsAt: w.resetsAt, elapsed: Math.max(0, Math.min(100, Math.round(100 * (span - (w.resetsAt - Date.now() / 1000)) / span))) } : null;
  const cw = inp.context_window || {};
  const used = cw.current_usage ? (cw.current_usage.input_tokens || 0) + (cw.current_usage.cache_read_input_tokens || 0) + (cw.current_usage.cache_creation_input_tokens || 0) : 0;
  return {
    model: inp.model.display_name, cwd: inp.cwd, git: gitInfo(inp.cwd), cost: inp.cost.total_cost_usd || 0, day: dayCost(),
    ctx: { used, win: cw.context_window_size || 0 },
    h5: rl ? win(rl.five_hour, 5 * 3600) : null, d7: rl ? win(rl.seven_day, 7 * 24 * 3600) : null,
    ram: Math.round(100 * (os.totalmem() - os.freemem()) / os.totalmem()),
    mcp: (mcp || []).map(x => ({ name: x.name, ok: x.status === 'connected', status: x.status })),
    account: account || ACC.active,
  };
}
