'use strict';
// ---------- Codex (OpenAI) dans KloniDesk : comptes + sessions, au meme rang que Claude (17/11/2026) ----------
// Comptes : un dossier CODEX_HOME par compte (le principal = ~/.codex), connexion par `codex login --device-auth`
// (lien + code a taper sur le site d'OpenAI : marche depuis le telephone). Quotas lus comme le fait /status de Codex
// (chatgpt.com/backend-api/wham/usage, jeton du compte, lecture seule).
// Sessions : chaque message = un `codex exec --json` (reprise du fil par `exec resume <thread>`), tout autorise
// (comme le verrou « tout autoriser » de Claude). Les evenements de Codex sont traduits dans la forme de ceux de
// Claude : la page, l'appli Android, le fil Haiku et les notifications marchent sans rien savoir de Codex.
const CX_FILE = path.join(DATA_DIR, 'codex-accounts.json');
const CX_DIR = path.join(DATA_DIR, 'codex-homes');
const CX_LOG = path.join(DATA_DIR, 'codex-transcripts');
const CX_MAIN = process.env.CODEX_HOME || path.join(HOME, '.codex');
function findCodex() {
  if (CONFIG.codex) return [CONFIG.codex];
  if (IS_WIN) {
    const js = path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (fs.existsSync(js)) return [process.execPath, js]; // codex.cmd ne se lance pas sans shell
  }
  // ~/.local/bin en premier : permet une mise a jour npm utilisateur (--prefix ~/.local) sans droits root sur /usr/local
  for (const p of [path.join(HOME, '.local', 'bin', 'codex'), '/usr/local/bin/codex', '/usr/bin/codex']) if (fs.existsSync(p)) return [p];
  return null;
}
let CODEX = findCodex();
let CX = { active: 'codex', list: [{ alias: 'codex', id: 'main' }] };
try { const a = JSON.parse(fs.readFileSync(CX_FILE, 'utf8')); if (a && Array.isArray(a.list) && a.list.length) CX = a; } catch (e) { /* 1er lancement */ }
function cxSave() { try { writeSafe(CX_FILE, JSON.stringify(CX, null, 1)); } catch (e) { log('codex comptes', e.message); } }
function cxGet(alias) { return CX.list.find(a => a.alias === alias); }
function cxActive() { return cxGet(CX.active) || CX.list[0]; }
function cxHome(a) { return a.id === 'main' ? CX_MAIN : path.join(CX_DIR, a.id); }
function cxAuth(a) { try { return JSON.parse(fs.readFileSync(path.join(cxHome(a), 'auth.json'), 'utf8')); } catch (e) { return null; } }

// ---- quotas (fenetres de 5 h et de 7 j, comme la jauge Claude) ----
const cxRates = new Map(); // alias -> { at, h5, d7, plan, email, error }
// Les crédits supplémentaires et l’accès inclus au modèle sont deux signaux distincts.
function cxAvailability(j) {
  const limits = j.rate_limit || {}, credits = j.credits || {};
  const models = {};
  for (const [name, info] of Object.entries(j.model_usage || {}))
    if (typeof info?.available === 'boolean') models[name] = info.available;
  return { allowed: limits.allowed ?? null, blocked: limits.limit_reached === true || j.spend_control?.reached === true,
    credits: credits.unlimited === true || credits.has_credits === true ? true : credits.has_credits === false ? false : null, models };
}
const cxReading = new Map();
async function cxUsage(a, force) {
  if (cxReading.has(a.alias)) return cxReading.get(a.alias);
  const read = cxReadUsage(a, force);
  cxReading.set(a.alias, read);
  try { return await read; } finally { cxReading.delete(a.alias); }
}
async function cxReadUsage(a, force) {
  const old = cxRates.get(a.alias);
  if (!force && old && Date.now() - old.at < 60000) return old;
  const au = cxAuth(a), t = au && au.tokens;
  if (!t || !t.access_token) { const r = { at: Date.now(), error: 'pas connecte' }; cxRates.set(a.alias, r); return r; }
  try {
    const r = await fetch('https://chatgpt.com/backend-api/wham/usage', { headers: { Authorization: 'Bearer ' + t.access_token, 'ChatGPT-Account-Id': t.account_id || '', 'User-Agent': 'codex_cli_rs/KloniDesk' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) {
      // 22/12/2026 : `token_revoked` = OpenAI a coupe la connexion (jeton de renouvellement refuse aussi) : seule une reconnexion la retablit.
      const body = await r.text().catch(() => ''), revoked = r.status === 401 && /token_revoked|invalidated oauth token/i.test(body);
      const x = { at: Date.now(), revoked, error: revoked ? 'déconnecté par OpenAI : reconnecter ce compte' : r.status === 401 ? 'connexion expirée (une session Codex la rafraîchit)' : 'quota illisible (' + r.status + ')' };
      if (!old || old.error !== x.error) log('quota codex ERREUR', a.alias, 'HTTP', r.status, revoked ? 'token_revoked' : '');
      cxRates.set(a.alias, Object.assign({}, old || {}, x)); return cxRates.get(a.alias);
    }
    const j = await r.json(), rl = j.rate_limit || {};
    const out = { at: Date.now(), plan: j.plan_type || '', email: j.email || '', h5: null, d7: null, reached: !!rl.limit_reached, availability: cxAvailability(j) };
    for (const w of [rl.primary_window, rl.secondary_window]) {
      if (!w) continue;
      const v = { pct: Math.round(Number(w.used_percent) || 0), resetsAt: w.reset_at ? Number(w.reset_at) : 0 };
      if ((w.limit_window_seconds || 0) <= 6 * 3600) out.h5 = v; else out.d7 = v;
    }
    if (old && old.error) log('quota codex retabli', a.alias);
    cxRates.set(a.alias, out); if (typeof poolJournal === 'function') poolJournal('codex', a.alias, '', out.d7 || out.h5, out.d7 ? 604800 : 18000); return out;
  } catch (e) { const x = Object.assign({}, old || {}, { at: Date.now(), error: 'quota injoignable' }); cxRates.set(a.alias, x); return x; }
}
function cxFreeze(alias, on) {
  const a = cxGet(alias); if (!a) return { error: 'compte inconnu' };
  a.frozen = !!on;
  if (on) a.frozenAt = Date.now(); else delete a.frozenAt;
  let killed = 0;
  if (on) {
    for (const s of sessions.values()) {
      if (s.engine !== 'codex' || s.account !== alias) continue;
      if (s.proc || ['working', 'waiting', 'starting'].includes(s.status)) {
        try { if (typeof interrupt === 'function') interrupt(s); } catch (e) { /* ok */ }
        try { if (typeof stopIdle === 'function') stopIdle(s); } catch (e) { /* ok */ }
        s.status = 'stopped'; s.ramMB = 0; s.napped = true; killed++;
      }
    }
    if (CX.active === alias) {
      const nx = CX.list.find(x => x !== a && !x.pending && !x.frozen);
      if (nx) CX.active = nx.alias;
    }
    if (typeof saveOpen === 'function') saveOpen();
    if (typeof broadcastList === 'function') broadcastList();
  }
  cxSave();
  log('compte codex', on ? 'CONGELE' : 'degele', alias, killed ? '(' + killed + ' session(s) coupee(s))' : '');
  return { ok: true, frozen: a.frozen, killed, active: CX.active };
}
// fenetre deja finie (remise a zero passee) = repartie de zero, pas l'ancien % (22/11)
function cxFresh(w) { return w ? (w.resetsAt && w.resetsAt * 1000 < Date.now() ? Object.assign({}, w, { pct: 0 }) : w) : null; }
async function cxView(force = false) {
  const visible = CX.list.filter(a => {
    if (a.id !== 'main' || a.pending) return true;
    const au = cxAuth(a);
    return !!(au && ((au.tokens && au.tokens.access_token) || au.OPENAI_API_KEY));
  });
  await Promise.all(visible.filter(a => !a.frozen).map(a => cxUsage(a, force)));
  return { active: visible.some(a => a.alias === CX.active && !a.frozen) ? CX.active : (visible.find(a => !a.frozen)?.alias || ''), available: !!CODEX, list: visible.map(a => { const r = cxRates.get(a.alias) || {};
    return { alias: a.alias, kind: a.id === 'main' ? 'main' : 'login', frozen: !!a.frozen || undefined, frozenAt: a.frozenAt || undefined, pending: !!a.pending, email: r.email || '', plan: r.plan || '', availability: r.error || a.frozen ? null : r.availability, h5: a.frozen ? null : cxFresh(r.h5), d7: a.frozen ? null : cxFresh(r.d7), at: r.at || null, error: r.error || '', revoked: !!r.revoked, sub: typeof cxSubOf === 'function' ? cxSubOf(a) : null,
      sessions: [...sessions.values()].filter(s => s.engine === 'codex' && s.proc && s.account === a.alias).length }; }) };
}

// ---- connexion d'un compte de plus : codex login --device-auth (lien + code) ----
const cxLogins = new Map();
// RECONNEXION d'un compte coupe par OpenAI (22/12/2026) : la nouvelle connexion se fait dans un dossier a part (L.stage) et ne
// remplace l'ancienne que reussie ET du meme utilisateur ChatGPT : annuler ou se tromper de compte ne casse rien.
function cxHasAuth(au) { return !!(au && ((au.tokens && au.tokens.access_token) || au.OPENAI_API_KEY)); }
function cxReadAuth(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'auth.json'), 'utf8')); } catch (e) { return null; } }
function cxUserOf(au) { try { return JSON.parse(Buffer.from(au.tokens.access_token.split('.')[1], 'base64url').toString())['https://api.openai.com/auth'].chatgpt_user_id || ''; } catch (e) { return ''; } }
function cxLoginReady(a, L) { return cxHasAuth(L && L.stage ? cxReadAuth(L.stage) : cxAuth(a)); }
function cxFinishRelogin(a, L) {
  const neu = cxReadAuth(L.stage), was = cxUserOf(cxAuth(a)), now = cxUserOf(neu);
  let ok = cxHasAuth(neu);
  if (ok && was && now !== was) { ok = false; L.out += '\nCe n\u2019est pas le m\u00eame compte ChatGPT que \u00ab ' + a.alias + ' \u00bb.'; }
  if (ok) {
    const dst = path.join(cxHome(a), 'auth.json'), tmp = dst + '.kd-' + process.pid;
    try { fs.writeFileSync(tmp, JSON.stringify(neu, null, 2), { mode: 0o600, flush: true }); fs.renameSync(tmp, dst); }
    catch (e) { ok = false; L.out += '\n' + e.message; }
  }
  try { fs.rmSync(L.stage, { recursive: true, force: true }); } catch (e) { /* refait a la prochaine */ }
  L.done = true; L.ok = ok;
  if (ok) { cxRates.delete(a.alias); log('compte codex reconnecte', a.alias); cxUsage(a, true).catch(() => {}); }
  return ok;
}
function cxFinishLogin(a, L) {
  if (!a || (L && L._finished)) return !!cxAuth(a);
  if (L && L.stage) { L._finished = true; return cxFinishRelogin(a, L); }
  if (L) L._finished = true;
  const ok = !!(cxAuth(a) && ((cxAuth(a).tokens && cxAuth(a).tokens.access_token) || cxAuth(a).OPENAI_API_KEY));
  if (L) { L.done = true; L.ok = ok; }
  if (ok) {
    delete a.pending;
    cxSave();
    log('compte codex connecte', a.alias);
    if (typeof cxLoginAdopt === 'function') cxLoginAdopt(a);
    cxUsage(a, true).then(() => autoRename(a)).catch(() => {});
  }
  return ok;
}
function cxLogin(a, relogin) {
  const old = cxLogins.get(a.alias);
  if (old && !old.done) { try { killTree(old.p); } catch (e) { /* fini */ } }
  const stage = relogin ? path.join(cxHome(a), '.relogin') : '', home = stage || cxHome(a);
  if (stage) fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  if (a.pending) { try { fs.unlinkSync(path.join(home, 'auth.json')); } catch (e) { /* neuf */ } }
  // reglages du compte principal (modele, raisonnement...) : copies, jamais l'identite
  try { if (!fs.existsSync(path.join(home, 'config.toml'))) fs.copyFileSync(path.join(CX_MAIN, 'config.toml'), path.join(home, 'config.toml')); } catch (e) { /* pas de config */ }
  const p = spawn(CODEX[0], CODEX.slice(1).concat(['login', '--device-auth']), { cwd: HOME, env: Object.assign({}, process.env, { CODEX_HOME: home, NO_COLOR: '1' }), detached: !IS_WIN, windowsHide: true });
  const L = { p, stage, out: '', url: '', code: '', done: false, ok: false, _finished: false };
  cxLogins.set(a.alias, L);
  const onData = d => {
    L.out = (L.out + String(d).replace(ANSI_RE, '')).slice(-20000);
    const u = L.out.match(/https:\/\/[^\s]+/); if (u && !L.url) L.url = u[0];
    const c = L.out.match(/\b([A-Z0-9]{4,5}-[A-Z0-9]{4,6})\b/); if (c && !L.code) L.code = c[1];
  };
  p.stdout.on('data', onData); p.stderr.on('data', onData);
  const tmo = setTimeout(() => { if (!L.done) { try { killTree(p); } catch (e) { /* fini */ } } }, 15 * 60 * 1000); // code jamais tape
  p.on('error', err => { clearTimeout(tmo); L.out = (L.out + '\n' + (err && err.message || 'erreur spawn codex')).slice(-20000); if (cxLogins.get(a.alias) === L) { L.done = true; L.ok = false; } });
  p.on('exit', () => { clearTimeout(tmo); if (cxLogins.get(a.alias) !== L) return; cxFinishLogin(a, L); });
  return L;
}

// ---- sessions Codex ----
function cxLogEvent(s, ev) { if (s.kdReplaced) return; try { if (!cxLogEvent.dir) { fs.mkdirSync(CX_LOG, { recursive: true }); cxLogEvent.dir = true; } appendLater(path.join(CX_LOG, s.id + '.jsonl'), JSON.stringify(ev) + '\n'); } catch (e) { /* journal best effort */ } }
// Session Codex rouverte (serveur relance) : sa conversation telle qu'affichee, relue de notre journal
function cxRestore(s) {
  try {
    const lines = fs.readFileSync(path.join(CX_LOG, s.id + '.jsonl'), 'utf8').split('\n').filter(Boolean).slice(-MAX_BUFFER_EVENTS);
    for (const l of lines) { try { const ev = JSON.parse(l); ev._seq = ++s.seq; s.buffer.push(ev); } catch (e) { /* ligne abimee */ } }
  } catch (e) { /* pas de journal */ }
}
// emit + journal (les evenements gardes) : la conversation survit a une relance du serveur
function cxEmit(s, ev) { emit(s, ev); if (ev.type !== 'stream_event') cxLogEvent(s, ev); }
function cxToolName(it) {
  if (it.type === 'command_execution') return 'Bash';
  if (it.type === 'file_change') return 'Edit';
  if (it.type === 'web_search') return 'WebSearch';
  if (it.type === 'mcp_tool_call') return 'mcp__' + (it.server || 'mcp') + '__' + (it.tool || 'outil');
  return it.type;
}
function cxToolInput(it) {
  if (it.type === 'command_execution') return { command: String(it.command || '').replace(/^"[^"]*powershell\.exe" -Command /i, '').slice(0, 4000) };
  if (it.type === 'file_change') return { file_path: (it.changes || []).map(c => (c.kind ? c.kind + ' ' : '') + c.path).join(', ') };
  if (it.type === 'web_search') return { query: it.query || '' };
  if (it.type === 'mcp_tool_call') return it.arguments || {};
  return {};
}
function cxOnLine(s, o) {
  lastActivity = Date.now(); s.updated = Date.now();
  if (o.type === 'thread.started' && o.thread_id) { if (s.codexThread !== o.thread_id) { s.codexThread = o.thread_id; saveOpen(); } return; }
  if (o.type === 'turn.started') { s.status = 'working'; broadcastList(); return; }
  if ((o.type === 'item.started' || o.type === 'item.updated' || o.type === 'item.completed') && o.item) {
    const it = o.item, mid = 'cx-' + s.id + '-' + s.cxTurn + '-' + it.id;
    if (it.type === 'agent_message') { if (o.type === 'item.completed' && it.text) { s.cxLast = it.text; cxEmit(s, { type: 'assistant', message: { id: mid, role: 'assistant', model: 'codex', content: [{ type: 'text', text: it.text }] } }); } return; }
    if (it.type === 'reasoning' || it.type === 'todo_list' || it.type === 'error') {
      if (it.type === 'error' && it.message) {
        if (/is deprecated|multi_agent_v2/i.test(it.message)) log('codex notice filtree', it.message.slice(0, 160));
        else cxEmit(s, { type: 'kloni', subtype: 'notice', text: 'Codex : ' + it.message });
      }
      return;
    }
    // outil : carte « en cours » au debut, resultat a la fin (comme Claude)
    if (!s.cxTools.has(it.id)) { s.cxTools.add(it.id); cxEmit(s, { type: 'assistant', message: { id: mid + '-t', role: 'assistant', model: 'codex', content: [{ type: 'tool_use', id: mid, name: cxToolName(it), input: cxToolInput(it) }] } }); }
    if (o.type === 'item.completed') {
      const out = it.type === 'command_execution' ? String(it.aggregated_output || '') + (it.exit_code ? '\n[code de sortie ' + it.exit_code + ']' : '')
        : it.type === 'file_change' ? 'Fichiers modifies' : it.result ? JSON.stringify(it.result).slice(0, MAX_TOOL_RESULT) : 'fait';
      cxEmit(s, trimEvent({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: mid, content: out, is_error: it.status === 'failed' || (it.exit_code !== undefined && it.exit_code !== null && it.exit_code !== 0) }] } }));
    }
    return;
  }
  if (o.type === 'turn.completed' || o.type === 'turn.failed' || o.type === 'error') {
    if (s.cxEnded) return;
    s.cxEnded = true;
    const err = o.type !== 'turn.completed';
    const msg = err ? String((o.error && (o.error.message || o.error)) || o.message || 'erreur Codex') : '';
    if (o.usage) { s.cxUsage = o.usage; if (typeof consoCodex === 'function') consoCodex(s, o.usage); }
    cxFinish(s, err, msg);
  }
}
// Fin d'un tour : meme chemin que le « result » de Claude (fil Haiku, notification, file d'attente, « tu peux fermer »)
function cxFinish(s, err, msg, aborted) {
  if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s);
  if (!s.agy && !s.opencode && !s.cxApp) s.proc = null; // Codex exec : processus termine ; app-server / ACP (Google / OpenCode) : le processus reste chaud entre les tours (arrete par stopIdle)
  if (s.kdReplaced) return;
  if (s.cxCarry && !err && !aborted) { s.cxCarry = false; saveOpen(); }
  delete s.titleFrom; // le titre de Claude (generate_session_title) n'existe pas chez Codex : on garde le 1er message
  delete s.effortTurn; // reflexion relevee pour ce seul tour (/ameliore sur Google)
  const res = { type: 'result', subtype: err ? 'error' : 'success', is_error: !!err, result: err ? msg : (s.cxLast || ''), terminal_reason: aborted ? 'aborted_streaming' : undefined, total_cost_usd: 0 };
  onEvent(s, res);
  cxLogEvent(s, res);
  if (!s.agy && !s.opencode) cxUsage(cxGet(s.account) || cxActive(), true).then(() => broadcastList()).catch(() => {});
}
// Compatibilité avec les changements de compte en attente avant la migration.
function cxCarryText(s, text) {
  const a = cxGet(s.cxAccount);
  if (!a || a.pending) return null;
  const turns = [];
  // send() vient d'ajouter la demande courante au journal.
  for (const ev of s.buffer.slice(0, -1)) {
    if (ev.type === 'kloni' && ev.subtype === 'user' && ev.text) turns.push('Moi : ' + ev.text);
    if (ev.type === 'assistant' && !ev.parent_tool_use_id && Array.isArray(ev.message?.content)) {
      const t = ev.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
      if (t) turns.push('Assistant : ' + t);
    }
  }
  return turns.length ? 'Historique de la discussion (contexte uniquement) :\n' + turns.join('\n\n')
    + '\n\nDemande actuelle :\n' + slashExpand(s, text) : text;
}
function cxSend(s, text, images) {
  if (s.cxCarry) {
    text = cxCarryText(s, text);
    if (text === null) return cxFinish(s, true, 'Compte Codex indisponible. Choisis un autre compte.');
  }
  if (s.agy) return agySend(s, text, images); // modeles Google par agy (44-comptes-google.js)
  if (s.opencode && typeof ocSend === 'function') return ocSend(s, text, images); // OpenCode ACP (51-opencode.js)
  if (typeof cxAppSend === 'function' && (typeof cxAppSupported === 'undefined' || cxAppSupported)) return cxAppSend(s, text, images); // Codex app-server (55-codex-appserver.js : turn/steer + streaming)
  return cxSendExec(s, text, images);
}
function cxSendExec(s, text, images) {
  if (!CODEX) { cxFinish(s, true, 'Codex n’est pas installe sur cette machine'); return; }
  // Un fil Codex vit dans le CODEX_HOME qui l'a cree (sessions/*.jsonl) : on le reprend TOUJOURS avec ce compte-la,
  // meme si le compte actif a change depuis (sinon la reprise ne le trouve pas). Nouveau fil = compte actif.
  const acc = ((s.codexThread || s.cxPin) && s.cxAccount && cxGet(s.cxAccount)) || cxActive(); // cxPin : compte choisi a la creation (changement de fournisseur en cours de discussion)
  s.account = acc.alias; if (!s.codexThread) s.cxAccount = acc.alias;
  s.cxTurn = (s.cxTurn || 0) + 1; s.cxTools = new Set(); s.cxLast = ''; s.cxEnded = false; s.cxAborted = false;
  const args = ['exec'].concat(s.codexThread ? ['resume', s.codexThread] : [], ['--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox']);
  if (s.model && !/^codex$/i.test(s.model) && !/^(claude|gemini|gpt-oss)/i.test(s.model)) args.push('-m', s.model); // jamais un modele Google/Claude dans Codex (« not supported when using Codex »)
  // reflexion choisie dans le menu Modele (19/11) : low..max, ultra (Codex seulement) ; sinon defaut regle par famille ; auto/vide = defaut du modele
  { const eff = s.effort === 'auto' ? '' : (s.effort || (typeof cxEffortFor === 'function' ? cxEffortFor(s.model) : '')); if (eff) args.push('-c', 'model_reasoning_effort="' + eff + '"'); }
  const tmp = [];
  for (const im of images || []) {
    try { const f = path.join(os.tmpdir(), 'kloni-cx-' + crypto.randomBytes(5).toString('hex') + '.' + (im.type.split('/')[1] || 'png')); fs.writeFileSync(f, Buffer.from(im.data, 'base64')); tmp.push(f); args.push('-i', f); } catch (e) { /* image illisible */ }
  }
  const kloniChrome = typeof extOn === 'function' && extOn(); // 06/12 : outils navigateur de l'extension KloniDesk Chrome (47-extension-chrome.js)
  if (kloniChrome) args.push(...extCodexArgs(s));
  args.push('-'); // le message arrive par l'entree standard (longueur et guillemets sans risque)
  log('codex', s.id, s.cwd, (s.codexThread ? 'resume ' + s.codexThread : 'nouveau'), 'compte', acc.alias);
  const cxEnv = Object.assign({}, process.env, { CODEX_HOME: cxHome(acc), NO_COLOR: '1' });
  if (kloniChrome) extEnv(s, cxEnv);
  const p = spawn(CODEX[0], CODEX.slice(1).concat(args), { cwd: s.cwd, windowsHide: true, detached: !IS_WIN, env: cxEnv });
  s.proc = p; s.cxLive = p;
  const turn = s.cxTurn; // la fin d'un ancien `codex exec` ne doit jamais conclure le tour suivant
  p.stdin.on('error', () => { /* codex deja parti */ });
  p.stdin.end(text || 'Regarde les images jointes.');
  let parts = [], errTail = '';
  const feedLine = l => { if (!l.trim() || s.cxTurn !== turn) return; let o; try { o = JSON.parse(l); } catch (e) { return; } cxOnLine(s, o); };
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    let start = 0, i;
    while ((i = d.indexOf('\n', start)) >= 0) {
      parts.push(d.slice(start, i));
      const l = parts.length === 1 ? parts[0] : parts.join('');
      parts = [];
      feedLine(l);
      start = i + 1;
    }
    if (start < d.length) parts.push(d.slice(start));
  });
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', d => { errTail = (errTail + d).slice(-2000); });
  p.on('error', e => { if (s.proc === p) s.proc = null; if (s.cxTurn === turn && !s.cxEnded) { s.cxEnded = true; cxFinish(s, true, 'Lancement de Codex impossible : ' + e.message); } });
  // 'close' (et non 'exit') : la sortie standard est lue jusqu'au bout avant de conclure ; filet 'exit' 1,5 s si un sous-processus enfant garde un pipe ouvert sous Windows
  let closedDone = false, exitTmo = null;
  const onClosed = code => {
    if (closedDone) return;
    closedDone = true;
    if (exitTmo) { clearTimeout(exitTmo); exitTmo = null; }
    if (parts.length) { feedLine(parts.length === 1 ? parts[0] : parts.join('')); parts = []; }
    for (const f of tmp) { try { fs.unlinkSync(f); } catch (e) { /* deja parti */ } }
    if (s.proc === p) s.proc = null;
    if (s.cxLive === p) s.cxLive = null;
    if (s.cxTurn === turn && !s.cxEnded) { s.cxEnded = true; cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : 'Codex s’est arrete (code ' + code + ') ' + errTail.replace(/\s+/g, ' ').slice(-300), s.cxAborted); }
    if (s.cxTurn === turn) s.cxAborted = false;
    // message arrive pendant que ce processus finissait : il part maintenant (ordre de la file garde)
    if (!s.cxLive && !s.proc && s.status !== 'working' && s.done && s.queue && s.queue.length && sessions.get(s.id) === s) { const m = s.queue.shift(); send(s, m.text, m.images); }
    broadcastList();
  };
  p.on('close', onClosed);
  p.on('exit', code => {
    if (!closedDone && !exitTmo) exitTmo = setTimeout(() => {
      try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* deja ferme */ }
      onClosed(code);
    }, 1500);
  });
}
// ---- contexte d'une session Codex (22/11) : dernier evenement `token_count` du journal de Codex (sessions/AAAA/MM/JJ/rollout-*-<fil>.jsonl) ----
// used = tokens du DERNIER appel (= ce que le modele a lu), win = fenetre du modele : meme sens que la jauge Claude. null si inconnu.
function cxRolloutFind(dir, thread, depth) {
  let names; try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  names.sort((a, b) => (a.name < b.name ? 1 : -1)); // les plus recents d'abord
  for (const en of names) {
    if (en.isFile() && en.name.startsWith('rollout-') && en.name.endsWith('-' + thread + '.jsonl')) return path.join(dir, en.name);
    if (en.isDirectory() && depth < 3) { const r = cxRolloutFind(path.join(dir, en.name), thread, depth + 1); if (r) return r; }
  }
  return null;
}
function cxCtx(s) {
  if (s.cxApp && s.cxCtxLast) return s.cxCtxLast;
  if (!s.codexThread) return null;
  try {
    if (!s.cxRollout || !fs.existsSync(s.cxRollout)) {
      if (s.cxRolloutTry && Date.now() - s.cxRolloutTry < 15000) return s.cxCtxLast || null; // ne pas fouiller le disque a chaque liste
      s.cxRolloutTry = Date.now();
      const acc = (s.cxAccount && cxGet(s.cxAccount)) || cxActive();
      s.cxRollout = cxRolloutFind(path.join(cxHome(acc), 'sessions'), s.codexThread, 0);
      if (!s.cxRollout) return null;
    }
    const st = fs.statSync(s.cxRollout);
    if (s.cxCtxSize === st.size && s.cxCtxMt === st.mtimeMs) return s.cxCtxLast || null;
    const fd = fs.openSync(s.cxRollout, 'r');
    let txt = '';
    try { const len = Math.min(st.size, 262144), b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, st.size - len); txt = b.toString('utf8'); } finally { fs.closeSync(fd); }
    let ctx = null;
    const lines = txt.split('\n');
    for (let i = lines.length - 1; i >= 0 && !ctx; i--) {
      if (!lines[i].includes('"token_count"')) continue;
      try { const info = JSON.parse(lines[i]).payload.info; const u = info && info.last_token_usage; if (u && info.model_context_window) ctx = { used: (u.input_tokens || 0) + (u.output_tokens || 0), win: info.model_context_window }; } catch (e) { /* ligne coupee par la fenetre de lecture */ }
    }
    s.cxCtxSize = st.size; s.cxCtxMt = st.mtimeMs; s.cxCtxLast = ctx || s.cxCtxLast || null;
    return s.cxCtxLast;
  } catch (e) { return s.cxCtxLast || null; }
}
function cxInterrupt(s) {
  if (s.agy && typeof agyInterrupt === 'function') return agyInterrupt(s);
  if (s.opencode && typeof ocInterrupt === 'function') return ocInterrupt(s);
  if (s.cxApp && typeof cxAppInterrupt === 'function') return cxAppInterrupt(s);
  s.cxAborted = true;
  const p = s.proc || s.cxLive;
  const forceDone = () => {
    if (s.proc === p) s.proc = null;
    if (s.cxLive === p) s.cxLive = null;
    s.cxBusy = false; s.cxTurnId = null;
    if (!s.cxEnded || s.status === 'working' || s.status === 'starting') {
      s.cxEnded = true;
      cxFinish(s, false, 'Interrompu.', true);
    }
    s.cxAborted = false;
    if (!s.cxLive && !s.proc && s.status !== 'working' && s.done && s.queue && s.queue.length && sessions.get(s.id) === s) { const m = s.queue.shift(); send(s, m.text, m.images); }
    broadcastList();
  };
  if (p && p.exitCode === null) {
    killTree(p);
    try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* ferme */ }
    setTimeout(() => { if (s.status === 'working' || s.status === 'starting' || s.cxLive === p || s.proc === p) forceDone(); }, 1200);
    return;
  }
  // Processus deja mort ou absent (ex. enfant gardant stdout ouvert sous Windows) -> deblocage immediat
  if (p) { try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* ferme */ } }
  if (s.status === 'working' || s.status === 'starting' || s.cxLive || s.proc || s.cxBusy) forceDone();
}

// ---- modeles Codex proposes (cache de Codex du compte actif : ceux marques « list ») et modele par defaut ----
const CX_MODELS_FALLBACK = [
  { slug: 'gpt-6.3-astra', name: 'GPT-6.3-Astra' },
  { slug: 'gpt-6.2-sol', name: 'GPT-6.2-Sol' },
  { slug: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
  { slug: 'gpt-6-luna', name: 'GPT-6-Luna' },
];
let cxRemoteModels = null, cxCliVer = '';
async function cxRefreshModelsCache() {
  if (!CODEX) return null;
  if (!cxCliVer && typeof execFileP === 'function') {
    try {
      const v = await execFileP(CODEX[0], CODEX.slice(1).concat(['--version']), { timeout: 8000 });
      const m = String(v || '').match(/(\d+\.\d+\.\d+)/);
      if (m) cxCliVer = m[1];
    } catch (e) { /* repli */ }
  }
  const ver = cxCliVer || '0.177.4';
  const accs = [cxActive()].concat(CX.list).filter(Boolean);
  const seen = new Set();
  for (const a of accs) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const au = cxAuth(a), t = au && au.tokens;
    if (!t || !t.access_token) continue;
    try {
      const r = await fetch('https://chatgpt.com/backend-api/codex/models?client_version=' + encodeURIComponent(ver), {
        headers: { Authorization: 'Bearer ' + t.access_token, 'ChatGPT-Account-Id': t.account_id || '', 'User-Agent': 'codex_cli_rs/' + ver },
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) continue;
      const j = await r.json();
      if (!j || !Array.isArray(j.models) || !j.models.length) continue;
      const list = j.models.filter(m => m.visibility === 'list').map(m => ({ slug: m.slug, name: m.display_name || m.slug }));
      if (list.length) cxRemoteModels = list;
      try {
        const dst = path.join(cxHome(a), 'models_cache.json');
        fs.mkdirSync(cxHome(a), { recursive: true });
        writeLater(dst, JSON.stringify({ fetched_at: new Date().toISOString(), client_version: ver, models: j.models }, null, 2));
      } catch (e) { /* cache optionnel */ }
      if (typeof broadcastList === 'function') broadcastList();
      return cxRemoteModels;
    } catch (e) { /* compte suivant */ }
  }
  return null;
}
if (CODEX && !process.env.KLONIDESK_NO_ALERTS) setTimeout(() => { cxRefreshModelsCache().catch(() => {}); }, 15000).unref();

function cxModels() {
  const dirs = [cxHome(cxActive()), CX_MAIN].concat(CX.list.map(a => cxHome(a)));
  let best = cxRemoteModels && cxRemoteModels.length ? cxRemoteModels : null, bestScore = -1;
  const verScore = list => {
    let s = 0;
    for (const m of list) {
      const p = (String(m.slug || '').match(/(\d+(?:\.\d+)*)/) || ['', '0'])[1].split('.').map(Number);
      s = Math.max(s, (p[0] || 0) * 1000 + (p[1] || 0));
    }
    return s;
  };
  if (best) bestScore = verScore(best);
  for (const d of dirs) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(d, 'models_cache.json'), 'utf8'));
      const list = (j.models || []).filter(m => m.visibility === 'list').map(m => ({ slug: m.slug, name: m.display_name || m.slug }));
      if (list.length) {
        const sc = verScore(list);
        if (!best || sc > bestScore) { best = list; bestScore = sc; }
      }
    } catch (e) { /* compte vierge sans models_cache.json encore */ }
  }
  return best || (CODEX ? CX_MODELS_FALLBACK : []);
}
function cxDefaultModel() {
  try { const m = fs.readFileSync(path.join(cxHome(cxActive()), 'config.toml'), 'utf8').match(/^\s*model\s*=\s*"([^"]+)"/m); return m ? m[1] : ''; } catch (e) { return ''; }
}

// ---- passer le relais : la conversation continue avec l'autre moteur (Claude <-> Codex) ----
// Le nouveau moteur recoit : dossier, « ou on en est » (fil Haiku) et les derniers echanges (texte seul, coupe).
function handoffText(s, fromName) {
  const evs = [];
  if (s.hist) { try { for (const ev of readTranscript(s.hist.cwd, s.hist.id, s.hist.size, 1024 * 1024, s.hist.stop)) evs.push(ev); } catch (e) { /* historique illisible */ } }
  for (const ev of s.buffer) evs.push(ev);
  const turns = [];
  for (const ev of evs) {
    if (ev.type === 'kloni' && ev.subtype === 'user' && ev.text && !/^\s*<task-notification>/.test(ev.text)) turns.push('MOI : ' + ev.text);
    else if (ev.type === 'assistant' && !ev.parent_tool_use_id && ev.message && Array.isArray(ev.message.content)) {
      const t = ev.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim(); if (t) turns.push('IA : ' + t);
    }
  }
  const cut = t => t.length > 1500 ? t.slice(0, 1000) + ' [...] ' + t.slice(-400) : t;
  let hist = turns.slice(-14).map(cut).join('\n\n');
  if (hist.length > 16000) hist = hist.slice(-16000);
  const r = typeof recapGet === 'function' ? recapGet(s) : {};
  return 'Reprise d’une conversation menee jusqu’ici avec ' + fromName + ' dans le dossier ' + s.cwd + ' (titre : ' + s.title + ').\n'
    + (r && r.ou ? '\nOu on en est : ' + r.ou + '\n' : '')
    + '\nDerniers echanges :\n' + (hist || '(aucun)') + '\n\nContinue ce travail la ou il s’est arrete. Commence par me dire en deux lignes ce que tu as compris et ce que tu vas faire.';
}
function handoff(s, to) {
  const from = s.opencode ? 'OpenCode' : s.agy ? 'Google' : s.engine === 'codex' ? 'Codex' : 'Claude';
  const text = handoffText(s, from);
  let ns;
  if (to === 'codex') ns = createSession({ cwd: s.cwd, engine: 'codex', title: s.title + ' (Codex)', autoTitle: false });
  else {
    const p = wtPresets().find(x => (to === 'opus' ? /opus/i : /sonnet/i).test((x.model || '') + x.name));
    ns = createSession({ cwd: s.cwd, model: (p && (p.model || modelFor(p.id))) || to, mode: p && p.mode, env: p && p.env, title: s.title + ' (' + (to === 'opus' ? 'Opus' : 'Sonnet') + ')', autoTitle: false });
  }
  send(ns, text);
  return ns;
}

// ---- quota atteint : la session ne reste pas plantee (Claude ET Codex) ----
// Claude : un autre compte Claude a de la marge -> la session repart dessus tout de suite (« continue »).
// Sinon (ou Codex, dont le fil reste lie a son compte) : « continue » envoye tout seul a la remise a zero.
const QUOTA_RE = /usage limit|rate.?limit|limit reached|hit your (weekly |usage |session |5.hour )?limit|weekly limit|quota|resource_exhausted|too many requests|\b429\b|exceeded.*limit|capacity.*exhausted/i; // 03/12 : weekly limit ; 09/12 : erreurs quota Google/ACP
const QUOTA_TEXT_ONLY_RE = /^(?:⚠\uFE0F?\s*)?(?:individual quota reached|quota reached|you(?:'|’)ve hit your [^\n]{0,40}limit|usage limit|rate.?limit|limit reached|resource_exhausted|capacity.?exhausted)/i;
// Abonnement Claude fini ou coupe (403) : pas un quota, aucune remise a zero a attendre. Essai reel du 23/12 sur un compte fini :
// « can't use your Claude subscription » depuis Claude Code 2.1.341, « has disabled Claude subscription access » avant.
const SUB_CUT_RE = /use your Claude subscription|disabled Claude subscription access|OAuth authentication is currently not allowed/i;
// Dernier refus vu : pendant 6 h les petits appels internes (fil de la session, Side Chat) passent par Google, puis on reessaie Claude (reabonnement).
const CUT_FILE = path.join(DATA_DIR, 'claude-fini.json');
// Un refus par COMPTE : le secours RouterLab ou un 2e abonnement qui repond ne dit rien de celui qui est coupe (et inversement).
let claudeCuts = {}; try { claudeCuts = JSON.parse(fs.readFileSync(CUT_FILE, 'utf8')).comptes || {}; } catch (e) { /* jamais refuse */ }
const claudeCutAt = alias => Number(claudeCuts[alias || (accActive() || {}).alias || '']) || 0; // sans alias : le compte actif, celui des nouvelles sessions
const claudeCut = alias => Date.now() - claudeCutAt(alias) < 6 * 3600e3;
function claudeCutSet(at, alias) {
  if (claudeCutAt(alias) === at) return;
  const k = alias || (accActive() || {}).alias || ''; if (at) claudeCuts[k] = at; else delete claudeCuts[k];
  fs.promises.writeFile(CUT_FILE, JSON.stringify({ comptes: claudeCuts }), { mode: 0o600 }).catch(e => log('abonnement claude', e.message));
}
// Session ouverte SANS que quelqu'un ait choisi Claude (bouton d'action, reprise d'un resume, appli) : Google tant que Claude refuse. Une reponse
// Claude reussie remet tout comme avant ; un clic sur Opus ou Sonnet reste Opus ou Sonnet.
const claudeOver = () => Date.now() - claudeCutAt() < 7 * 86400e3 && sideHasGoogle();
function quotaParseTextTime(txt) {
  const s = String(txt || '');
  const mTs = s.match(/\|(\d{10})\b/);
  if (mTs) return Number(mTs[1]) * 1000;
  // ex: "Resets in 22h30m13s", "in 1h 15m", "dans 45m", "in 30s"
  const mHms = s.match(/\b(?:in|dans)\s+(?:(\d+)\s*d(?:ays?|j)?\s*)?(?:(\d+)\s*h(?:ours?|eures?)?\s*)?(?:(\d+)\s*m(?:in(?:utes?)?)?\s*)?(?:(\d+)\s*s(?:ec(?:onds?)?)?)?\b/i);
  if (mHms && (mHms[1] || mHms[2] || mHms[3] || mHms[4])) {
    const ms = ((Number(mHms[1]) || 0) * 86400 + (Number(mHms[2]) || 0) * 3600 + (Number(mHms[3]) || 0) * 60 + (Number(mHms[4]) || 0)) * 1000;
    if (ms > 0) return Date.now() + ms;
  }
  const mIn = s.match(/\b(?:in|dans)\s+(\d+)\s*(s|sec|seconds?|m|min|minutes?|h|hours?|heures?)\b/i);
  if (mIn) {
    const n = Number(mIn[1]) || 0, u = mIn[2][0].toLowerCase();
    return Date.now() + n * (u === 'h' ? 3600e3 : u === 'm' ? 60e3 : 1000);
  }
  // ex: "resets Dec 17, 9am (Europe/Paris)" ou "resets 11pm"
  const mDate = s.match(/resets?\s+(?:([A-Za-z]{3,9}\s+\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (mDate) {
    const now = new Date();
    let hr = Number(mDate[2]) || 0, mn = Number(mDate[3] || 0);
    const ap = (mDate[4] || '').toLowerCase();
    if (ap === 'pm' && hr < 12) hr += 12;
    if (ap === 'am' && hr === 12) hr = 0;
    let d;
    if (mDate[1]) {
      d = new Date(mDate[1] + ' ' + now.getFullYear() + ' ' + String(hr).padStart(2, '0') + ':' + String(mn).padStart(2, '0') + ':00');
      if (Number.isFinite(d.getTime()) && d.getTime() < Date.now() - 86400e3) {
        d.setFullYear(now.getFullYear() + 1);
      }
    } else {
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hr, mn, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    }
    if (Number.isFinite(d.getTime()) && d.getTime() > Date.now()) return d.getTime();
  }
  return 0;
}
function quotaNextResetAt(s, hintText) {
  let at = 0;
  if (s.opencode && typeof ocState !== 'undefined' && ocState.quota && ocState.quota.resetsAt) {
    at = ocState.quota.resetsAt * 1000;
  } else if (s.agy && typeof ggRates !== 'undefined') {
    const r = ggRates.get(s.account) || {}, fam = /claude|gpt/i.test(s.model || '') ? r.cl : r.gem;
    const w = fam ? [fam.h5, fam.d7].filter(x => x && x.pct >= 95 && x.resetsAt) : [];
    at = w.length ? Math.max(...w.map(x => x.resetsAt * 1000)) : 0;
  } else if (s.engine === 'codex') {
    const r = cxRates.get(s.account) || {};
    const w = [r.h5, r.d7].filter(x => x && x.pct >= 99 && x.resetsAt);
    at = w.length ? Math.max(...w.map(x => x.resetsAt * 1000)) : 0;
  } else {
    const r = rateOf(s.account), w = r && r.unifiedWindows;
    const c = [w && w.five_hour, w && w.seven_day].filter(x => x && x.utilization >= 0.99 && x.resetsAt);
    at = c.length ? Math.max(...c.map(x => x.resetsAt * 1000)) : 0;
  }
  const parsedAt = hintText ? quotaParseTextTime(hintText) : 0;
  if (parsedAt > Date.now()) at = parsedAt;
  if (!(at > Date.now())) at = Date.now() + 30 * 60000; // echeance inconnue : nouvel essai dans 30 min
  return Math.min(at + 60000, Date.now() + 8 * 86400000);
}
function quotaArm(s, at) {
  clearTimeout(s.quotaTimer);
  s.quotaAt = at;
  s.quotaTimer = setTimeout(() => {
    s.quotaTimer = null; s.quotaAt = 0;
    if (sessions.get(s.id) === s && s.status !== 'working' && s.status !== 'waiting' && s.status !== 'starting') {
      log('quota', s.id, 'reprise automatique');
      s.quotaHit = false;
      if (s.later) { s.later = false; s.laterAt = 0; saveOpen(); broadcastList(); }
      emit(s, { type: 'kloni', subtype: 'quota_state', at: 0, resumed: true });
      send(s, 'continue');
    }
  }, Math.max(1000, at - Date.now()));
}
// Compte choisi PENDANT un tour (menu Moteur) : le tour finit tranquillement, puis le processus s'arrete et repart sur ce compte au message suivant
function applyPendingAccount(s) {
  const al = s.switchPending; if (!al || !accGet(al)) { s.switchPending = null; return; }
  setTimeout(() => { if (sessions.get(s.id) === s && s.status !== 'working' && s.status !== 'waiting' && s.status !== 'starting') { s.switchPending = null; s.forceAccount = al; stopIdle(s); emit(s, { type: 'kloni', subtype: 'notice', text: 'Compte change : la discussion continue sur ' + al + ' (au prochain message).' }); s.account = al; saveOpen(); broadcastList(); } }, 1500);
}
function quotaGuard(s, o) {
  if (!o || s.quotaTimer) return;
  const rawTxt = String(o.result || '').trim();
  const cut = !!o.is_error && SUB_CUT_RE.test(rawTxt);
  const isQuota = cut || (o.is_error ? QUOTA_RE.test(rawTxt) : (rawTxt.length > 0 && rawTxt.length < 400 && QUOTA_TEXT_ONLY_RE.test(rawTxt)));
  if (!isQuota) { if (!o.is_error && (s.engine || 'claude') === 'claude') claudeCutSet(0, s.account); return; }
  if (cut) claudeCutSet(Date.now(), s.account);
  s.quotaHit = true;
  if (s.taskId && typeof taskOnQuota === 'function' && taskOnQuota(s, o)) return;
  const at = cut ? 0 : quotaNextResetAt(s, o.result);
  if (!cut) quotaArm(s, at);
  const qEv = {
    type: 'kloni', subtype: 'quota', at, ...(cut ? { cut: true, recovered: true } : {}), // recovered + at 0 : la carte s'ouvre sur le choix du modele, sans compte a rebours
    msg: cut ? 'Abonnement Claude terminé. Choisis un modèle Google pour continuer cette discussion ici (ou « Réessayer » si tu viens de te réabonner).'
      : String(o.result || '').replace(/\|\d{10}\b/g, '').trim().slice(0, 260),
    engine: s.opencode ? 'opencode' : s.agy ? 'agy' : (s.engine || 'claude'),
    account: s.account || '',
    model: s.model || '',
  };
  emit(s, qEv);
  if (s.engine === 'codex') cxLogEvent(s, qEv);
  saveOpen(); broadcastList();
}
