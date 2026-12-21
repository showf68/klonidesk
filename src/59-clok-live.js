'use strict';
// ---------- Suivi des sessions CLOK / CLOP en direct (lecture seule, 21/12/2026) ----------
// Lit uniquement les dossiers locaux de logs CLOK (CLOK_LOGS_DIR ou CONFIG.clokLogsDir, defaut /opt/icall-clok/logs) :
//   - ticks/<tick_id>/{meta.json, prompt.md, stream.jsonl, result.json}
//   - clop_jobs/clop_<id>.out
// 100 % lecture seule, asynchrone (cache 3 s), aucun impact si le dossier est absent.

const CLOK_LIVE_CACHE = { at: 0, data: null, busy: null };
const CLOK_TICK_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const CLOK_CLOP_ID_RE = /^\d{1,12}$/;
const CLOK_ACTIVE_IDLE_MS = 10 * 60 * 1000;
const CLOK_RECENT_WINDOW_MS = 6 * 60 * 60 * 1000;
const CLOK_MAX_REPLAY_BYTES = 2 * 1024 * 1024;

function clokPeekLiveAction(streamFile) {
  const txt = clokReadTailSync(streamFile, 6144).text;
  if (!txt) return '';
  const lines = txt.split('\n').filter(Boolean).reverse();
  for (const l of lines) {
    if (l[0] !== '{') continue;
    let o; try { o = JSON.parse(l); } catch (e) { continue; }
    if ((o.type === 'item.started' || o.type === 'item.updated' || o.type === 'item.completed') && o.item) {
      const it = o.item;
      if (it.type === 'tool_call' && it.tool === 'exec') continue;
      if (it.type === 'command_execution' && it.command) {
        const cmd = String(it.command).replace(/^\/bin\/bash\s+-lc\s+['"]?/, '').replace(/\s+/g, ' ').trim();
        return 'Bash : ' + cmd.slice(0, 68);
      }
      if (it.type === 'mcp_tool_call') {
        return (it.server ? it.server + ' › ' : '') + (it.tool || 'mcp');
      }
      if (it.type === 'agent_message' && it.text) {
        const clean = String(it.text).replace(/<(?:TICKET|CLOV_REPLY)>[\s\S]*$/i, '').replace(/\s+/g, ' ').trim();
        if (clean) return clean.slice(0, 72);
      }
      if (it.type === 'reasoning') return 'Réflexion en cours…';
    }
    if (o.type === 'assistant' && o.message && Array.isArray(o.message.content)) {
      for (const c of o.message.content.slice().reverse()) {
        if (c && c.type === 'tool_use' && c.name) return 'Outil : ' + c.name;
        if (c && c.type === 'text' && c.text) return String(c.text).replace(/\s+/g, ' ').trim().slice(0, 72);
      }
    }
  }
  return '';
}

function clokLogsRoot() {
  const candidates = [
    process.env.CLOK_LOGS_DIR,
    typeof CONFIG !== 'undefined' && CONFIG.clokLogsDir,
  ].filter(Boolean).map(String);
  for (const d of candidates) {
    try {
      if (fs.existsSync(path.join(d, 'ticks')) || fs.existsSync(path.join(d, 'clop_jobs'))) return d;
    } catch (e) { /* inaccessible */ }
  }
  return '';
}

function clokReadHeadSync(file, maxBytes) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (e) { return ''; }
  try {
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, maxBytes);
    if (!n) return '';
    const b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, 0);
    return b.toString('utf8');
  } catch (e) { return ''; }
  finally { try { fs.closeSync(fd); } catch (e) { /* deja ferme */ } }
}

function clokReadTailSync(file, maxBytes) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (e) { return { text: '', size: 0, cut: false }; }
  try {
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, maxBytes);
    if (!n) return { text: '', size, cut: false };
    const b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, size - n);
    let text = b.toString('utf8');
    if (size > n) { const i = text.indexOf('\n'); text = i < 0 ? '' : text.slice(i + 1); }
    return { text, size, cut: size > n };
  } catch (e) { return { text: '', size: 0, cut: false }; }
  finally { try { fs.closeSync(fd); } catch (e) { /* deja ferme */ } }
}

function clokParsePromptMeta(promptFile) {
  const out = { subject: '', from: '', mailbox: '' };
  let st;
  try { st = fs.statSync(promptFile); } catch (e) { return out; }
  // Les infos du fil Gmail se trouvent dans le bloc PREFETCH ORCHESTRATEUR (fin du prompt)
  const chunk = clokReadTailSync(promptFile, Math.min(st.size, 120000)).text;
  if (!chunk) return out;
  const sm = chunk.match(/(?:^|\n)\s{1,6}subject\s*:\s*([^\n\r]{2,200})/i)
    || chunk.match(/(?:^|\n)(?:\*\*|###?\s*)?(?:Subject|Sujet|Objet)\s*(?:\*\*)?\s*:\s*([^\n\r]{2,180})/i);
  if (sm) out.subject = sm[1].replace(/^\*+|\*+$/g, '').trim();
  const msgFroms = [...chunk.matchAll(/(?:^|\n)-\s*msg#\d+\b[^\n\r]*\bfrom=([^\n\r]{3,160})/gi)].map(m => m[1].trim());
  const botRe = (typeof CONFIG !== 'undefined' && CONFIG.clokBotEmail) ? new RegExp(String(CONFIG.clokBotEmail).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
  const humanFrom = (botRe ? msgFroms.slice().reverse().find(f => !botRe.test(f)) : '') || msgFroms[msgFroms.length - 1] || '';
  if (humanFrom) out.from = humanFrom.replace(/^"([^"]+)"\s*</, '$1 <');
  else {
    const fm = chunk.match(/(?:^|\n)(?:\*\*)?(?:From|De|Exp[eé]diteur|Agent)\s*(?:\*\*)?\s*:\s*([^\n\r]{3,140})/i);
    if (fm) out.from = fm[1].replace(/^\*+|\*+$/g, '').trim();
  }
  const mm = chunk.match(/CLOK_MAILBOX\s*=\s*([^\s,\n]+)/i);
  if (mm) out.mailbox = mm[1].trim();
  return out;
}

function clokExtractTicket(text) {
  const m = String(text || '').match(/<TICKET>\s*([\s\S]*?)\s*<\/TICKET>/i);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}

function clokDetectEngine(meta, resObj, streamHead) {
  const b = String((resObj && resObj._backend) || (meta && (meta.backend_used || meta.llm_backend)) || '').toLowerCase();
  const m = String((resObj && resObj._model) || (meta && meta.model) || '');
  if (b || m) return { engine: b || (/claude/i.test(m) ? 'claude' : /gemini|neon|carbon|hydrogen/i.test(m) ? 'google' : 'codex'), model: m };
  if (streamHead) {
    if (/"type"\s*:\s*"thread\.started"/.test(streamHead)) return { engine: 'codex', model: 'codex' };
    const cm = streamHead.match(/"model"\s*:\s*"([^"]+)"/);
    if (cm) return { engine: /claude/i.test(cm[1]) ? 'claude' : /gemini/i.test(cm[1]) ? 'google' : 'codex', model: cm[1] };
  }
  return { engine: 'codex', model: '' };
}

async function clokInspectTick(ticksDir, name, now) {
  const dir = path.join(ticksDir, name);
  const metaPath = path.join(dir, 'meta.json');
  const streamPath = path.join(dir, 'stream.jsonl');
  const resultPath = path.join(dir, 'result.json');
  const promptPath = path.join(dir, 'prompt.md');

  let meta = null;
  try { meta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8')); } catch (e) { return null; }
  if (!meta || typeof meta !== 'object') return null;

  const streamStat = await fs.promises.stat(streamPath).catch(() => null);
  const resStat = await fs.promises.stat(resultPath).catch(() => null);
  const metaStat = await fs.promises.stat(metaPath).catch(() => null);

  const startedAt = Date.parse(meta.started_at || meta.orchestrator_started || '') || (metaStat ? metaStat.mtimeMs : now);
  const lastMtime = Math.max(streamStat ? streamStat.mtimeMs : 0, resStat ? resStat.mtimeMs : 0, metaStat ? metaStat.mtimeMs : 0);

  let resObj = null, ticket = null;
  if (resStat) {
    try {
      resObj = JSON.parse(await fs.promises.readFile(resultPath, 'utf8'));
      ticket = clokExtractTicket(resObj && resObj.result);
    } catch (e) { /* result en cours d'ecriture */ }
  }

  let status = 'done';
  if (resObj || meta.llm_exit_code !== undefined) {
    status = (resObj && resObj.is_error) || (meta.llm_exit_code && meta.llm_exit_code !== 0) ? 'error' : 'done';
  } else if (streamStat && (now - streamStat.mtimeMs) < CLOK_ACTIVE_IDLE_MS) {
    status = 'running';
  } else if (!streamStat && (now - startedAt) < 90000) {
    status = 'starting';
  } else {
    // Tick ancien sans stream (ex: skip immediat) -> ignorer pour eviter le bruit
    if (!streamStat || streamStat.size < 40) return null;
    status = 'stopped';
  }

  const isLive = status === 'running' || status === 'starting';
  if (!isLive && (now - lastMtime) > CLOK_RECENT_WINDOW_MS) return null;

  const pm = clokParsePromptMeta(promptPath);
  const head = streamStat ? clokReadHeadSync(streamPath, 1500) : '';
  const em = clokDetectEngine(meta, resObj, head);

  const threadId = String(meta.thread_id || meta.forced_thread || (ticket && ticket.thread_id) || '');
  const agent = String((ticket && ticket.agent_email) || meta.agent_email || pm.from || '');
  const summary = String((ticket && ticket.summary) || '');
  const subject = pm.subject || (summary ? summary.slice(0, 90) : '') || (threadId ? ('Thread ' + threadId) : name);
  const durationSec = resObj && resObj.duration_ms ? Math.round(resObj.duration_ms / 1000)
    : (meta.llm_duration_sec != null ? Math.round(Number(meta.llm_duration_sec)) : Math.max(0, Math.round((now - startedAt) / 1000)));

  return {
    id: 'tick:' + name,
    kind: 'tick',
    tickId: name,
    threadId,
    title: subject,
    from: agent,
    mode: String(meta.mode || 'todo'),
    engine: em.engine,
    model: em.model,
    status,
    active: isLive,
    startedAt,
    updatedAt: lastMtime,
    durationSec,
    size: streamStat ? streamStat.size : 0,
    turns: resObj && resObj.num_turns ? Number(resObj.num_turns) : 0,
    category: ticket && ticket.category ? String(ticket.category) : '',
    summary: summary.slice(0, 240),
    currentAction: isLive && streamStat ? clokPeekLiveAction(streamPath) : '',
    logFile: 'ticks/' + name + '/stream.jsonl',
  };
}

async function clokInspectClop(clopDir, fileName, now) {
  const m = /^clop_(\d+)\.out$/.exec(fileName);
  if (!m) return null;
  const full = path.join(clopDir, fileName);
  const st = await fs.promises.stat(full).catch(() => null);
  if (!st || !st.isFile()) return null;
  if ((now - st.mtimeMs) > CLOK_RECENT_WINDOW_MS) return null;

  const head = clokReadHeadSync(full, 1500);
  const first = head.split('\n')[0] || '';
  const titleM = first.match(/title='([^']*)'/) || first.match(/title="([^"]*)"/);
  const modelM = first.match(/resolved_model=([^\s]+)/);
  const rawModel = modelM ? modelM[1] : '';
  const engine = rawModel.includes(':') ? rawModel.split(':')[0].toLowerCase()
    : (/claude/i.test(rawModel) ? 'claude' : /gemini|neon|carbon|hydrogen/i.test(rawModel) ? 'google' : 'codex');
  const model = rawModel.includes(':') ? rawModel.split(':').slice(1).join(':') : rawModel;

  const tail = clokReadTailSync(full, 6000).text;
  const endedOk = /"type"\s*:\s*"turn\.completed"|"type"\s*:\s*"result"[\s\S]*"is_error"\s*:\s*false|\[CLOP\]\s*(?:DONE|END)\b/i.test(tail);
  const endedErr = /"type"\s*:\s*"turn\.failed"|"type"\s*:\s*"result"[\s\S]*"is_error"\s*:\s*true|\[CLOP\]\s*(?:FAIL|ERROR)\b/i.test(tail);
  const isLive = !endedOk && !endedErr && (now - st.mtimeMs) < CLOK_ACTIVE_IDLE_MS;
  const status = isLive ? 'running' : (endedErr ? 'error' : 'done');
  const startedAt = st.birthtimeMs && st.birthtimeMs > 0 && st.birthtimeMs <= st.mtimeMs ? st.birthtimeMs : st.ctimeMs;

  return {
    id: 'clop:' + m[1],
    kind: 'clop',
    jobId: m[1],
    threadId: '',
    title: (titleM && titleM[1]) ? titleM[1] : ('Job CLOP #' + m[1]),
    from: 'CLOP #' + m[1],
    mode: 'clop',
    engine,
    model,
    status,
    active: isLive,
    startedAt,
    updatedAt: st.mtimeMs,
    durationSec: Math.max(0, Math.round(((isLive ? now : st.mtimeMs) - startedAt) / 1000)),
    size: st.size,
    turns: 0,
    category: 'CLOP',
    summary: '',
    currentAction: isLive ? clokPeekLiveAction(full) : '',
    logFile: 'clop_jobs/' + fileName,
  };
}

async function clokListAsync(fresh) {
  const root = clokLogsRoot();
  if (!root) return { ok: true, enabled: false, at: Date.now(), active: [], recent: [] };
  const now = Date.now();
  if (!fresh && CLOK_LIVE_CACHE.data && (now - CLOK_LIVE_CACHE.at) < 3000) return CLOK_LIVE_CACHE.data;
  if (CLOK_LIVE_CACHE.busy) return CLOK_LIVE_CACHE.busy;

  CLOK_LIVE_CACHE.busy = (async () => {
    const items = [];
    const ticksDir = path.join(root, 'ticks');
    try {
      // Les noms sont YYYYMMDDTHHMMSSZ-xxxxxx -> tri lexicographique inverse = plus recents en tete (O(1) sans stat sur 3000 dossiers)
      const names = (await fs.promises.readdir(ticksDir).catch(() => []))
        .filter(n => CLOK_TICK_ID_RE.test(n))
        .sort()
        .reverse()
        .slice(0, 40);
      const res = await Promise.all(names.map(n => clokInspectTick(ticksDir, n, now)));
      for (const x of res) if (x) items.push(x);
    } catch (e) { /* ticks absent */ }

    const clopDir = path.join(root, 'clop_jobs');
    try {
      const files = (await fs.promises.readdir(clopDir).catch(() => []))
        .filter(f => /^clop_\d+\.out$/.test(f))
        .sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]))
        .slice(0, 20);
      const res = await Promise.all(files.map(f => clokInspectClop(clopDir, f, now)));
      for (const x of res) if (x) items.push(x);
    } catch (e) { /* clop_jobs absent */ }

    const active = items.filter(x => x.active).sort((a, b) => b.startedAt - a.startedAt);
    const recent = items.filter(x => !x.active).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20);
    const data = { ok: true, enabled: true, at: Date.now(), active, recent };
    CLOK_LIVE_CACHE.at = Date.now();
    CLOK_LIVE_CACHE.data = data;
    return data;
  })();
  try { return await CLOK_LIVE_CACHE.busy; } finally { CLOK_LIVE_CACHE.busy = null; }
}

function clokQuoteLines(text) {
  return String(text || '').trim().split(/\r?\n/).map(l => '> ' + l).join('\n');
}

function clokFormatAgentText(text) {
  let s = String(text || '');
  // 1. Formatage propre des blocs <CLOV_REPLY>{...}</CLOV_REPLY>
  s = s.replace(/<CLOV_REPLY>\s*([\s\S]*?)\s*<\/CLOV_REPLY>/gi, (_, raw) => {
    try {
      const o = JSON.parse(raw);
      const out = ['\n---\n### Réponse CLOV'];
      const meta = [
        o.action ? 'Action : **' + o.action + '**' : '',
        o.categorie || o.category ? 'Catégorie : **' + (o.categorie || o.category) + '**' : '',
        o.escalade ? 'Escalade : **' + o.escalade + '**' : '',
      ].filter(Boolean);
      if (meta.length) out.push(meta.join(' · '));
      if (o.resume || o.summary) out.push('**Résumé :** ' + String(o.resume || o.summary));
      const body = o.body || o.reply || o.message || '';
      if (body) out.push(clokQuoteLines(body));
      return out.join('\n\n') + '\n';
    } catch (e) {
      return '\n```json\n' + raw.trim() + '\n```\n';
    }
  });
  // 2. Formatage propre des blocs <TICKET>{...}</TICKET>
  s = s.replace(/<TICKET>\s*([\s\S]*?)\s*<\/TICKET>/gi, (_, raw) => {
    try {
      const o = JSON.parse(raw);
      const out = ['\n---\n### Ticket CLOK'];
      const meta = [
        o.status ? 'Statut : **' + o.status + '**' : '',
        o.category ? 'Catégorie : **' + o.category + '**' : '',
        o.action ? 'Action : **' + o.action + '**' : '',
        o.thread_id ? 'Thread : `' + o.thread_id + '`' : '',
      ].filter(Boolean);
      if (meta.length) out.push(meta.join(' · '));
      if (o.summary) out.push('**Résumé :** ' + String(o.summary));
      if (o.next_step) out.push('**Suite :** ' + String(o.next_step));
      if (o.reply_text || o.body) out.push(clokQuoteLines(o.reply_text || o.body));
      return out.join('\n\n') + '\n';
    } catch (e) {
      return '\n```json\n' + raw.trim() + '\n```\n';
    }
  });
  return s;
}

function clokTranslateLine(line, ctx) {
  const s = String(line || '').trim();
  if (!s) return [];
  if (s[0] !== '{') return [];
  let o;
  try { o = JSON.parse(s); } catch (e) { return []; }
  if (!o || typeof o !== 'object') return [];

  // 1. Format Codex (--json)
  if (o.type === 'thread.started' || o.type === 'turn.started') return [];
  if ((o.type === 'item.started' || o.type === 'item.updated' || o.type === 'item.completed') && o.item) {
    const it = o.item;
    const mid = 'clok-' + ctx.id + '-' + (it.id || (++ctx.seq));
    if (it.type === 'agent_message') {
      if (o.type === 'item.completed' && it.text) {
        const formatted = clokFormatAgentText(it.text);
        ctx.lastText = formatted;
        return [{ type: 'assistant', message: { id: mid, role: 'assistant', model: ctx.model || 'codex', content: [{ type: 'text', text: formatted }] } }];
      }
      return [];
    }
    if (it.type === 'reasoning') {
      if (o.type === 'item.completed' && it.text) {
        return [{ type: 'assistant', message: { id: mid + '-r', role: 'assistant', model: ctx.model || 'codex', content: [{ type: 'thinking', thinking: it.text }] } }];
      }
      return [];
    }
    if (it.type === 'error' && it.message) {
      return [{ type: 'kloni', subtype: 'notice', text: 'CLOK : ' + it.message }];
    }
    if (it.type === 'todo_list') return [];
    if (it.type === 'tool_call' && it.tool === 'exec') return [];

    const evs = [];
    if (!ctx.tools.has(it.id)) {
      ctx.tools.add(it.id);
      const tname = typeof cxToolName === 'function' ? cxToolName(it) : (it.type || 'outil');
      const tinput = typeof cxToolInput === 'function' ? cxToolInput(it) : {};
      evs.push({ type: 'assistant', message: { id: mid + '-t', role: 'assistant', model: ctx.model || 'codex', content: [{ type: 'tool_use', id: mid, name: tname, input: tinput }] } });
    }
    if (o.type === 'item.completed') {
      const out = it.type === 'command_execution'
        ? String(it.aggregated_output || '') + (it.exit_code ? '\n[code de sortie ' + it.exit_code + ']' : '')
        : it.type === 'file_change' ? 'Fichiers modifies'
        : it.result ? JSON.stringify(it.result).slice(0, MAX_TOOL_RESULT) : 'fait';
      const ev = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: mid, content: out, is_error: it.status === 'failed' || (it.exit_code !== undefined && it.exit_code !== null && it.exit_code !== 0) }] } };
      evs.push(typeof trimEvent === 'function' ? trimEvent(ev) : ev);
    }
    return evs;
  }
  if (o.type === 'turn.completed' || o.type === 'turn.failed') {
    ctx.ended = true;
    const err = o.type === 'turn.failed';
    return [{ type: 'result', subtype: err ? 'error' : 'success', is_error: err, result: err ? String((o.error && (o.error.message || o.error)) || 'echec') : '' }];
  }

  // 2. Format Claude Code (--output-format stream-json)
  if (o.type === 'assistant' || o.type === 'user' || o.type === 'result') {
    if (o.type === 'result') ctx.ended = true;
    if (o.type === 'assistant' && o.message && Array.isArray(o.message.content)) {
      o = Object.assign({}, o, {
        message: Object.assign({}, o.message, {
          content: o.message.content.map(c => (c && c.type === 'text' && c.text) ? Object.assign({}, c, { text: clokFormatAgentText(c.text) }) : c),
        }),
      });
    }
    return [typeof trimEvent === 'function' ? trimEvent(o) : o];
  }
  return [];
}

async function clokFeed(req, res, rawId) {
  const root = clokLogsRoot();
  const id = String(rawId || '');
  let streamFile = '', resultFile = '', item = null;
  if (root && id.startsWith('tick:')) {
    const tid = id.slice(5);
    if (!CLOK_TICK_ID_RE.test(tid)) { res.writeHead(400); res.end(); return; }
    streamFile = path.join(root, 'ticks', tid, 'stream.jsonl');
    resultFile = path.join(root, 'ticks', tid, 'result.json');
    item = await clokInspectTick(path.join(root, 'ticks'), tid, Date.now());
  } else if (root && id.startsWith('clop:')) {
    const jid = id.slice(5);
    if (!CLOK_CLOP_ID_RE.test(jid)) { res.writeHead(400); res.end(); return; }
    streamFile = path.join(root, 'clop_jobs', 'clop_' + jid + '.out');
    item = await clokInspectClop(path.join(root, 'clop_jobs'), 'clop_' + jid + '.out', Date.now());
  } else {
    res.writeHead(404); res.end(); return;
  }
  if (!item) { res.writeHead(404); res.end(); return; }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });
  const sendEv = ev => { try { res.write('data: ' + JSON.stringify(ev) + '\n\n'); } catch (e) { /* ferme */ } };
  const ctx = { id, model: item.model || item.engine || 'codex', tools: new Set(), seq: 0, ended: !item.active, lastText: '' };

  // En-tete de contexte de la session CLOK (texte brut propre, sans markdown non parse)
  const headerLines = [
    item.title,
    [
      item.kind === 'tick' && item.threadId ? 'Thread ' + item.threadId : '',
      item.from || '',
      item.model || item.engine || '',
      item.active ? 'En cours' : (item.status === 'error' ? 'Terminé (erreur)' : 'Terminé'),
    ].filter(Boolean).join(' · '),
  ];
  sendEv({ type: 'kloni', subtype: 'user', text: headerLines.join('\n') });

  // Relecture initiale (bornee a 2 Mo en fin de fichier pour ne jamais surcharger la RAM)
  let pos = 0, rest = '';
  if (streamFile && fs.existsSync(streamFile)) {
    const tail = clokReadTailSync(streamFile, CLOK_MAX_REPLAY_BYTES);
    pos = tail.size;
    if (tail.cut) sendEv({ type: 'kloni', subtype: 'notice', text: 'Début du journal tronqué (affichage des derniers 2 Mo).' });
    const lines = tail.text.split('\n');
    rest = lines.pop() || '';
    for (const l of lines) for (const ev of clokTranslateLine(l, ctx)) sendEv(ev);
  } else if (item.active) {
    sendEv({ type: 'kloni', subtype: 'notice', text: 'Démarrage du tick CLOK… en attente des premiers événements.' });
  }

  sendEv({ type: 'kloni', subtype: 'replay_end', status: (!ctx.ended && item.active) ? 'working' : 'idle' });

  let closed = false;
  let pingTick = 0;
  const timer = setInterval(() => {
    if (closed) return;
    pingTick++;
    if (pingTick % 25 === 0) { try { res.write('event: ping\ndata: 1\n\n'); } catch (e) { /* ferme */ } }
    let st;
    try { st = fs.statSync(streamFile); } catch (e) { return; }
    if (st.size < pos) pos = 0;
    if (st.size > pos) {
      const delta = Math.min(st.size - pos, 512 * 1024);
      let b;
      try {
        const fd = fs.openSync(streamFile, 'r');
        b = Buffer.alloc(delta);
        fs.readSync(fd, b, 0, delta, pos);
        fs.closeSync(fd);
      } catch (e) { return; }
      pos += delta;
      const txt = rest + b.toString('utf8');
      const lines = txt.split('\n');
      rest = lines.pop() || '';
      for (const l of lines) for (const ev of clokTranslateLine(l, ctx)) sendEv(ev);
    }
    if (!ctx.ended && resultFile && fs.existsSync(resultFile)) {
      ctx.ended = true;
      try {
        const r = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
        sendEv({ type: 'result', subtype: r.is_error ? 'error' : 'success', is_error: !!r.is_error, result: '' });
      } catch (e) {
        sendEv({ type: 'result', subtype: 'success', is_error: false, result: '' });
      }
    }
  }, 800);

  req.on('close', () => { closed = true; clearInterval(timer); });
}
