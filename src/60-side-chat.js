'use strict';
// ---------- Side Chat (/side) : question rapide a cote d'une session, sans jamais polluer son fil ni son contexte ----------
// Lance un processus isole (dossier vide RECAP_CWD, 0 outil / lecture seule, 0 MCP, quota abonnement) sur le fournisseur choisi :
// Claude (haiku / sonnet), Google (agy / Gemini Helium) ou Codex (codex exec -s read-only).
// Ne touche jamais a s.proc, s.buffer, s.status, s.queue, s.later ni s.claudeSession.
const SIDE_DIR = path.join(DATA_DIR, 'side');
const SIDE_ALL_MODELS = [
  { id: 'haiku', name: 'Haiku', desc: 'Rapide', provider: 'claude' },
  { id: 'sonnet', name: 'Sonnet', desc: 'Précis', provider: 'claude' },
  { id: 'gemini', name: 'Gemini', desc: 'Google', provider: 'google' },
  { id: 'codex', name: 'Codex', desc: 'OpenAI', provider: 'codex' },
];
const SIDE_SYS = 'Tu es le Side Chat de KloniDesk : un assistant rapide à côté d’une session de travail en cours avec ' + USER_NAME + '. '
  + 'On te fournit un instantané en LECTURE SEULE de la session principale (résumé, derniers échanges et dernières actions), plus l’historique de ce Side Chat. '
  + 'Tu ne peux modifier aucun fichier ni lancer d’outil : réponds directement, clairement et de façon concise dans la langue de la question (français par défaut). '
  + 'Si un extrait cité est fourni, concentre-toi dessus. Ne prétends jamais avoir exécuté une commande ou édité un fichier.';

const AGY_NO_TOOLS = JSON.stringify({ permissions: { deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'] } });

function sideHasClaude() {
  if (typeof CLAUDE === 'undefined' || !CLAUDE || claudeCut()) return false;
  if (typeof accActive !== 'function') return true;
  const a = accActive();
  if (!a) return !!CONFIG.claude;
  return !a.pending;
}

function sideHasGoogle() {
  if (typeof AGY === 'undefined' || !AGY) return false;
  if (typeof ggActive === 'function' && ggActive()) return true;
  return !!CONFIG.agy;
}

function sideHasCodex() {
  if (typeof CODEX === 'undefined' || !CODEX || !CODEX.length) return false;
  if (typeof cxActive === 'function') {
    const a = cxActive();
    if (a) return !a.pending;
  }
  return !!CONFIG.codex;
}

function sideAvailableModels() {
  const out = [];
  if (sideHasClaude()) out.push(SIDE_ALL_MODELS[0], SIDE_ALL_MODELS[1]);
  if (sideHasGoogle()) out.push(SIDE_ALL_MODELS[2]);
  if (sideHasCodex()) out.push(SIDE_ALL_MODELS[3]);
  // Repli si aucun compte encore detecte (mode test / dev local avec claude par defaut)
  if (!out.length) out.push(SIDE_ALL_MODELS[0], SIDE_ALL_MODELS[1]);
  return out;
}

function sidePickGeminiSlug(a) {
  const prefs = ['gemini-helium-medium', 'gemini-4-hydrogen-medium', 'gemini-4-neon-medium', 'gemini-4-carbon-medium'];
  if (typeof ggCan === 'function' && a) {
    for (const slug of prefs) if (ggCan(a, slug)) return slug;
  }
  return prefs[0];
}

function sideFile(s) {
  return path.join(SIDE_DIR, path.basename(String(s.id || 'x')) + '.json');
}

function sideState(s) {
  if (s.sideChat) return s.sideChat;
  const avail = sideAvailableModels();
  let msgs = [], model = avail[0].id;
  try {
    const raw = JSON.parse(fs.readFileSync(sideFile(s), 'utf8'));
    if (Array.isArray(raw.msgs)) msgs = raw.msgs.slice(-40);
    if (avail.some(m => m.id === raw.model)) model = raw.model;
  } catch (e) { /* aucun historique side */ }
  s.sideChat = { msgs, model, busy: false, proc: null, liveText: '', aborted: false, gen: 0, listeners: new Set() };
  return s.sideChat;
}

function sideSave(s) {
  const st = s.sideChat;
  if (!st) return;
  try {
    fs.mkdirSync(SIDE_DIR, { recursive: true, mode: 0o700 });
    const f = sideFile(s), tmp = f + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify({ model: st.model, msgs: st.msgs.slice(-40) }), { mode: 0o600 });
    fs.renameSync(tmp, f);
  } catch (e) { log('side', 'save', e.message); }
}

function sideClip(t, n) {
  t = String(t || '').replace(/\r\n/g, '\n').trim();
  if (t.length <= n) return t;
  return t.slice(0, Math.round(n * 0.55)) + '\n[...]\n' + t.slice(-Math.round(n * 0.4));
}

function sideTailJsonl(file, maxBytes) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || !st.size) return [];
    const len = Math.min(st.size, maxBytes || 49152);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(len);
    try { fs.readSync(fd, buf, 0, len, st.size - len); } finally { fs.closeSync(fd); }
    const lines = buf.toString('utf8').split('\n');
    if (len < st.size) lines.shift();
    const out = [];
    for (const l of lines) {
      const t = l.trim();
      if (!t || t[0] !== '{') continue;
      try { out.push(JSON.parse(t)); } catch (e) { /* ligne incomplete */ }
    }
    return out;
  } catch (e) { return []; }
}

function sideExtractEvs(evs, turns, tools) {
  for (const ev of evs) {
    if (!ev) continue;
    if (ev.type === 'kloni' && ev.subtype === 'user' && ev.text) {
      turns.push(USER_NAME + ' : ' + sideClip(ev.text, 900));
    } else if (ev.type === 'user' && ev.message) {
      if (typeof ev.message.content === 'string' && ev.message.content.trim()) {
        turns.push(USER_NAME + ' : ' + sideClip(ev.message.content, 900));
      } else if (Array.isArray(ev.message.content)) {
        const uTxt = ev.message.content.filter(c => c.type === 'text' && c.text).map(c => c.text).join('\n').trim();
        if (uTxt) turns.push(USER_NAME + ' : ' + sideClip(uTxt, 900));
        for (const b of ev.message.content) {
          if (b.type === 'tool_result' && b.is_error) {
            const t = Array.isArray(b.content) ? b.content.map(x => x.text || '').join(' ') : String(b.content || '');
            if (t.trim()) tools.push('  ERREUR : ' + sideClip(t.replace(/\n/g, ' | '), 220));
          }
        }
      }
    } else if (ev.type === 'assistant' && !ev.parent_tool_use_id && ev.message && Array.isArray(ev.message.content)) {
      const txt = ev.message.content.filter(c => c.type === 'text' && c.text).map(c => c.text).join('\n').trim();
      if (txt) turns.push('Assistant : ' + sideClip(txt, 1400));
      for (const b of ev.message.content) {
        if (b.type === 'tool_use') {
          const inp = b.input || {};
          const arg = inp.command || inp.file_path || inp.path || inp.pattern || inp.query || '';
          tools.push('> ' + (b.name || 'outil') + (arg ? ' : ' + sideClip(String(arg).replace(/\n/g, ' '), 160) : ''));
        }
      }
    } else if (ev.type === 'kloni' && (ev.subtype === 'error' || ev.subtype === 'stderr') && ev.text) {
      tools.push('  ERREUR : ' + sideClip(ev.text, 220));
    }
  }
}

// Instantane lecture seule de la session principale (resume + derniers tours + dernieres actions/erreurs)
function sideContext(s) {
  const parts = [];
  parts.push('SESSION PRINCIPALE : ' + (s.title || 'Sans titre'));
  if (s.cwd) parts.push('DOSSIER : ' + s.cwd);
  parts.push('MOTEUR : ' + (s.agy ? 'Google' : s.opencode ? 'OpenCode' : s.engine === 'codex' ? 'Codex' : 'Claude')
    + (s.model ? ' (' + s.model + ')' : '') + ' · ÉTAT : ' + (s.status || 'idle'));
  const r = typeof recapGet === 'function' ? recapGet(s) : null;
  if (r && r.ou) parts.push('\nRÉSUMÉ EN COURS :\n' + sideClip(r.ou, 1200));

  const turns = [];
  const tools = [];
  const buf = Array.isArray(s.buffer) ? s.buffer.slice(-160) : [];
  sideExtractEvs(buf, turns, tools);
  // Session rouverte / apres relance serveur : s.buffer est court, on complete depuis le journal disque (lecture seule, 48 Ko max)
  if (turns.length < 4) {
    const preTurns = [], preTools = [];
    const cxFile = typeof CX_LOG !== 'undefined' ? path.join(CX_LOG, path.basename(String(s.id || '')) + '.jsonl') : '';
    if (cxFile && fs.existsSync(cxFile)) {
      sideExtractEvs(sideTailJsonl(cxFile, 49152), preTurns, preTools);
    } else if (typeof PROJECTS_DIR !== 'undefined' && typeof slugOf === 'function') {
      const tid = (s.hist && s.hist.id) || s.claudeSession || '';
      const tcwd = (s.hist && s.hist.cwd) || s.cwd || '';
      if (tid && tcwd && /^[0-9a-f-]{8,64}$/i.test(tid)) {
        const clFile = path.join(PROJECTS_DIR, slugOf(tcwd), tid + '.jsonl');
        if (fs.existsSync(clFile)) sideExtractEvs(sideTailJsonl(clFile, 49152), preTurns, preTools);
      }
    }
    if (preTurns.length) turns.unshift(...preTurns.slice(-12));
    if (preTools.length) tools.unshift(...preTools.slice(-8));
  }
  const recentTurns = turns.slice(-14).join('\n\n');
  if (recentTurns) parts.push('\nDERNIERS ÉCHANGES DE LA SESSION :\n' + sideClip(recentTurns, 9000));
  const recentTools = tools.slice(-10).join('\n');
  if (recentTools) parts.push('\nDERNIÈRES ACTIONS / ERREURS :\n' + sideClip(recentTools, 2000));
  return parts.join('\n');
}

function sideView(s) {
  const st = sideState(s);
  const avail = sideAvailableModels();
  if (!avail.some(m => m.id === st.model)) st.model = avail[0].id;
  return {
    ok: true,
    id: s.id,
    title: s.title || 'Session',
    model: st.model,
    models: avail,
    busy: st.busy,
    liveText: st.busy ? st.liveText : '',
    msgs: st.msgs,
  };
}

function sideNotify(st, payload) {
  for (const fn of [...st.listeners]) {
    try { fn(payload); } catch (e) { st.listeners.delete(fn); }
  }
}

function sideStop(s) {
  const st = sideState(s);
  if (!st.busy || !st.proc) return { ok: true, stopped: false };
  st.aborted = true;
  const p = st.proc;
  try { killTree(p); } catch (e) { try { p.kill(); } catch (e2) { /* fini */ } }
  return { ok: true, stopped: true };
}

function sideClear(s) {
  const st = sideState(s);
  st.gen = (st.gen || 0) + 1;
  if (st.busy) sideStop(s);
  st.proc = null;
  st.busy = false;
  st.aborted = false;
  st.msgs = [];
  st.liveText = '';
  sideNotify(st, { type: 'done', stopped: true, msg: null, msgs: [] });
  st.listeners.clear();
  try { fs.unlinkSync(sideFile(s)); } catch (e) { /* absent */ }
  if (typeof broadcastList === 'function') broadcastList();
  return { ok: true };
}

function sideSessionClosed(s) {
  const st = s && s.sideChat;
  if (st) {
    st.gen = (st.gen || 0) + 1;
    st.aborted = true;
    if (st.proc) { try { killTree(st.proc); } catch (e) { try { st.proc.kill(); } catch (e2) { /* fini */ } } st.proc = null; }
    st.busy = false;
    sideNotify(st, { type: 'done', stopped: true, msg: null, msgs: [] });
    st.listeners.clear();
  }
  try { fs.unlinkSync(sideFile(s)); } catch (e) { /* absent */ }
}

function sideShutdownAll() {
  for (const s of sessions.values()) {
    const st = s && s.sideChat;
    if (st && st.proc) {
      st.gen = (st.gen || 0) + 1;
      try { killTree(st.proc); } catch (e) { try { st.proc.kill(); } catch (e2) { /* fini */ } }
      st.proc = null; st.busy = false;
    }
  }
}

function sideBuildSpawn(modelObj, input, sys = SIDE_SYS) {
  try { fs.mkdirSync(RECAP_CWD, { recursive: true }); } catch (e) { /* existe */ }
  if (modelObj.provider === 'google') {
    const a = typeof ggActive === 'function' ? ggActive() : null;
    if (!AGY || (!a && !CONFIG.agy)) return { error: 'Aucun compte Google connecté pour Gemini Side Chat.', code: 409 };
    const home = a ? ggHome(a) : HOME, csrf = 'kloni-side-' + crypto.randomBytes(8).toString('hex');
    const env = Object.assign({}, process.env, {
      HOME: home,
      USERPROFILE: home,
      AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
      AGY_CLI_DISABLE_AUTO_UPDATE: '1',
      ANTIGRAVITY_CSRF_TOKEN: csrf,
      ANTIGRAVITY_SERVER_CSRF_TOKEN: csrf,
    });
    const fullPrompt = sideClip(sys + '\n\n' + input, 18000);
    // 23/12 : `--sandbox` seul n'interdit RIEN (essai reel : commande lancee, fichier hors du dossier lu). Tout outil est refuse par reglage de session.
    const args = ['-p', fullPrompt, '--sandbox', '--settings', AGY_NO_TOOLS, '--disable-slash-commands', '--model', modelObj.slug || sidePickGeminiSlug(a), '--print-timeout', '2m', '--output-format', 'stream-json'];
    return { cmd: AGY, args, env, stdinText: null, stdio: ['ignore', 'pipe', 'pipe'] };
  }
  if (modelObj.provider === 'codex') {
    const a = typeof cxActive === 'function' ? cxActive() : null;
    if (!CODEX || !CODEX.length || (a && a.pending) || (!a && !CONFIG.codex)) {
      return { error: 'Aucun compte Codex connecté pour Side Chat.', code: 409 };
    }
    const env = Object.assign({}, process.env, { NO_COLOR: '1' });
    if (a && typeof cxHome === 'function') env.CODEX_HOME = cxHome(a);
    const args = CODEX.slice(1).concat(['exec', '--skip-git-repo-check', '--ignore-user-config', '-s', 'read-only', '-C', RECAP_CWD, '-c', 'model_reasoning_effort=low', '--json', '-']);
    return { cmd: CODEX[0], args, env, stdinText: SIDE_SYS + '\n\n' + input, stdio: ['pipe', 'pipe', 'pipe'] };
  }
  // Claude (haiku / sonnet)
  const env = Object.assign({}, process.env, typeof accEnv === 'function' ? accEnv(accActive()) : {});
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const args = [
    '-p',
    '--model', modelObj.id,
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--strict-mcp-config',
    '--mcp-config', '{"mcpServers":{}}',
    '--setting-sources', '',
    '--tools', '',
    '--system-prompt', SIDE_SYS,
  ];
  return { cmd: CLAUDE, args, env, stdinText: input, stdio: ['pipe', 'pipe', 'pipe'] };
}

function sideAsk(s, opts, onEvent) {
  const st = sideState(s);
  if (st.busy) return { error: 'Une réponse Side Chat est déjà en cours.', code: 409 };
  const text = String(opts.text || '').trim().slice(0, 8000);
  const quote = String(opts.quote || '').trim().slice(0, 4000);
  if (!text) return { error: 'Question vide.', code: 400 };
  const avail = sideAvailableModels();
  const reqModel = String(opts.model || st.model || avail[0].id).toLowerCase();
  const modelObj = avail.find(m => m.id === reqModel) || avail[0];
  st.model = modelObj.id;

  const prevSide = st.msgs.slice(-10).map(m => (m.role === 'user' ? USER_NAME : 'Side Chat') + ' : ' + sideClip(m.text, 1200)).join('\n\n');
  const promptParts = [sideContext(s)];
  if (prevSide) promptParts.push('\nHISTORIQUE DE CE SIDE CHAT :\n' + sideClip(prevSide, 5000));
  if (quote) promptParts.push('\nEXTRAIT CITÉ PAR ' + USER_NAME.toUpperCase() + ' :\n' + quote);
  promptParts.push('\nQUESTION ACTUELLE DE ' + USER_NAME.toUpperCase() + ' :\n' + text);
  const input = promptParts.join('\n');

  const spec = sideBuildSpawn(modelObj, input);
  if (spec.error) return { error: spec.error, code: spec.code || 409 };

  const userMsg = {
    id: 'su_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    role: 'user',
    text,
    quote: quote || '',
    at: Date.now(),
  };
  st.msgs.push(userMsg);
  if (st.msgs.length > 40) st.msgs.splice(0, st.msgs.length - 40);
  sideSave(s);
  if (typeof broadcastList === 'function') broadcastList();

  st.busy = true;
  st.aborted = false;
  st.liveText = '';
  const gen = st.gen || 0;
  const startedAt = Date.now();
  if (onEvent) st.listeners.add(onEvent);

  let p;
  try {
    p = spawn(spec.cmd, spec.args, { cwd: RECAP_CWD, windowsHide: true, env: spec.env, stdio: spec.stdio, detached: !IS_WIN });
  } catch (e) {
    st.busy = false;
    if (onEvent) st.listeners.delete(onEvent);
    return { error: 'Lancement Side Chat impossible : ' + e.message, code: 500 };
  }
  st.proc = p;

  let buf = '', errBuf = '', resultText = '', assistantText = '', cost = 0, isError = false, finished = false;
  const kill = setTimeout(() => {
    if (finished) return;
    st.aborted = true;
    errBuf = (errBuf ? errBuf + '\n' : '') + 'Délai dépassé (90 s).';
    try { killTree(p); } catch (e) { try { p.kill(); } catch (e2) { /* fini */ } }
  }, 90000);

  const emitDelta = d => {
    if (!d) return;
    st.liveText += d;
    sideNotify(st, { type: 'delta', delta: d });
  };

  const handleLine = line => {
    if (st.gen !== gen) return;
    const l = line.trim();
    if (!l || l[0] !== '{') return;
    let o;
    try { o = JSON.parse(l); } catch (e) { return; }
    // Claude / agy stream_event
    if (o.type === 'stream_event' && o.event && o.event.type === 'content_block_delta' && o.event.delta && o.event.delta.type === 'text_delta' && typeof o.event.delta.text === 'string') {
      emitDelta(o.event.delta.text);
    } else if (o.type === 'content_block_delta' && o.delta && typeof o.delta.text === 'string') {
      emitDelta(o.delta.text);
    } else if (o.type === 'message' && o.role === 'assistant' && typeof o.content === 'string') {
      if (o.delta) emitDelta(o.content); else assistantText = o.content;
    } else if (o.type === 'assistant' && o.message && Array.isArray(o.message.content)) {
      const t = o.message.content.filter(c => c.type === 'text' && c.text).map(c => c.text).join('');
      if (t) assistantText = t;
    } else if (o.type === 'result') {
      if (typeof o.result === 'string' && o.result) resultText = o.result;
      if (o.total_cost_usd) cost = Number(o.total_cost_usd) || 0;
      if (o.is_error) isError = true;
    } else if ((o.type === 'item.completed' || o.type === 'item.updated') && o.item && o.item.type === 'agent_message' && typeof o.item.text === 'string') {
      // Codex exec --json
      if (o.type === 'item.completed') assistantText = o.item.text;
      else if (o.item.text.startsWith(st.liveText)) emitDelta(o.item.text.slice(st.liveText.length));
    } else if ((o.type === 'turn.failed' || o.type === 'error') && (o.error || o.message)) {
      isError = true;
      const m = String((o.error && (o.error.message || o.error)) || o.message || '').trim();
      if (m) resultText = m;
    } else if (o.event === 'step_update' && o.step_update && o.step_update.step_type === 'agent_response') {
      emitDelta(o.step_update.text_delta); // vrai format de agy (1.6) : { event, step_update | result }
    } else if (o.event === 'result' && o.result) {
      resultText = String(o.result.response || o.result.error || '').trim();
      if (o.result.status && o.result.status !== 'SUCCESS') isError = true;
    } else if (typeof o.response === 'string' && o.response) {
      resultText = o.response;
    }
  };

  p.stdout.setEncoding('utf8');
  p.stdout.on('data', chunk => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      handleLine(line);
    }
  });
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', d => { if (errBuf.length < 2000) errBuf += d; });

  const finish = (code, spawnErr) => {
    if (finished) return;
    finished = true;
    clearTimeout(kill);
    if (st.gen !== gen || sessions.get(s.id) !== s) return;
    if (buf.trim()) handleLine(buf);
    const aborted = st.aborted;
    const ms = Date.now() - startedAt;
    let finalText = (st.liveText || (isError ? '' : resultText) || assistantText || '').trim();
    if (!st.liveText && finalText && !isError) sideNotify(st, { type: 'delta', delta: finalText });
    st.proc = null;
    st.busy = false;
    st.aborted = false;
    st.liveText = '';

    if (spawnErr) {
      const msg = 'Impossible de lancer ' + modelObj.name + ' pour Side Chat : ' + spawnErr.message;
      log('side', s.id, msg);
      sideNotify(st, { type: 'error', error: msg });
      st.listeners.clear();
      return;
    }
    if ((isError && !st.liveText && !assistantText) || (!finalText && code && !aborted)) {
      let errMsg = (resultText || errBuf || ('erreur code ' + code)).trim().slice(0, 400);
      if (modelObj.provider === 'claude' && SUB_CUT_RE.test(errMsg)) claudeCutAt = Date.now();
      if (modelObj.provider === 'claude' && (claudeCut() || /limit|quota|429|overloaded|rate/i.test(errMsg))) {
        const alt = sideAvailableModels().filter(m => m.provider !== 'claude').map(m => m.name);
        if (alt.length) errMsg += ' — Bascule sur ' + alt.join(' ou ') + ' en haut du Side Chat.';
      }
      log('side', s.id, modelObj.id, 'err', errMsg);
      sideNotify(st, { type: 'error', error: errMsg });
      st.listeners.clear();
      return;
    }
    if (!finalText && aborted) {
      sideNotify(st, { type: 'done', stopped: true, msg: null, msgs: st.msgs });
      st.listeners.clear();
      return;
    }
    const aiMsg = {
      id: 'sa_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      role: 'assistant',
      text: finalText || '(réponse vide)',
      model: modelObj.id,
      cost,
      ms,
      at: Date.now(),
      stopped: aborted || undefined,
    };
    st.msgs.push(aiMsg);
    if (st.msgs.length > 40) st.msgs.splice(0, st.msgs.length - 40);
    sideSave(s);
    if (typeof broadcastList === 'function') broadcastList();
    log('side', s.id, modelObj.id, ms + 'ms', 'cout', cost.toFixed(5));
    sideNotify(st, { type: 'done', msg: aiMsg, msgs: st.msgs, stopped: aborted });
    st.listeners.clear();
  };

  p.on('error', e => finish(1, e));
  p.on('close', code => finish(code, null));
  if (spec.stdinText !== null && p.stdin) {
    p.stdin.on('error', () => { /* processus deja parti */ });
    try { p.stdin.end(spec.stdinText); } catch (e) { /* ferme */ }
  }

  return { ok: true, user: userMsg, model: modelObj.id, detach: () => { if (onEvent) st.listeners.delete(onEvent); } };
}
