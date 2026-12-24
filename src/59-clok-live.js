'use strict';
// ---------- Suivi des sessions CLOK / CLOP en direct (lecture seule, 21/12/2026) ----------
// Lit uniquement les dossiers locaux de logs CLOK (CLOK_LOGS_DIR ou CONFIG.clokLogsDir, defaut /opt/icall-clok/logs) :
//   - ticks/<tick_id>/{meta.json, prompt.md, stream.jsonl, result.json}
//   - clop_jobs/clop_<id>.out
// 100 % lecture seule, asynchrone (cache 3 s), aucun impact si le dossier est absent.

const CLOK_LIVE_CACHE = { at: 0, data: null, busy: null };
const CLOK_AMP_CACHE = { at: 0, data: null, busy: null };
const CLOK_COSTS_CACHE = { at: 0, data: null, busy: null };
const CLOK_TICK_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const CLOK_CLOP_ID_RE = /^\d{1,12}$/;
const CLOK_AMP_TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;
const CLOK_AMP_CHOICE_RE = /^[A-Za-z0-9_-]{1,48}$/;
const CLOK_ACTIVE_IDLE_MS = 10 * 60 * 1000;
const CLOK_RECENT_WINDOW_MS = 6 * 60 * 60 * 1000;
const CLOK_MAX_REPLAY_BYTES = 2 * 1024 * 1024;
const CLOK_MAX_PROMPT_BYTES = 160 * 1024;

function clokSplitFrom(raw) {
  const s = String(raw || '').trim();
  if (!s) return { name: '', email: '' };
  const m = s.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/);
  if (m) return { name: m[1].replace(/^["']|["']$/g, '').trim(), email: m[2].trim() };
  if (/^[^\s<>]+@[^\s<>]+$/.test(s)) return { name: '', email: s };
  return { name: s.replace(/^["']|["']$/g, '').trim(), email: '' };
}

function clokParseThreadMessages(promptText) {
  const txt = String(promptText || '');
  const idx = txt.search(/(?:^|\n)###\s+Thread\s+r[eé]cent\b/i);
  if (idx < 0) return [];
  const after = txt.slice(idx);
  const nextSec = after.slice(5).search(/\n#{2,3}\s+|\n---\n/);
  const block = nextSec > 0 ? after.slice(0, nextSec + 5) : after.slice(0, 24000);
  const parts = block.split(/\n(?=-\s*msg#\d+\b)/i).slice(1);
  const msgs = [];
  for (const p of parts) {
    const lines = p.split(/\r?\n/);
    const h = lines[0] || '';
    const numM = h.match(/msg#(\d+)/i);
    const idM = h.match(/\bid=([^\s]+)/i);
    const dateM = h.match(/\bdate=(.+?)\s+from=/i);
    const fromM = h.match(/\bfrom=(.+)$/i);
    let subject = '', bodyLines = [], inBody = false;
    for (let i = 1; i < lines.length; i++) {
      const l = lines[i];
      if (!inBody) {
        const sm = l.match(/^\s{1,6}subject\s*:\s*(.*)$/i);
        if (sm) { subject = sm[1].trim(); continue; }
        const bm = l.match(/^\s{1,6}body\s*:\s*(.*)$/i);
        if (bm) { inBody = true; if (bm[1]) bodyLines.push(bm[1]); continue; }
      } else {
        bodyLines.push(l.replace(/^\s{2}/, ''));
      }
    }
    const f = clokSplitFrom(fromM ? fromM[1] : '');
    msgs.push({
      num: numM ? Number(numM[1]) : msgs.length + 1,
      id: idM ? idM[1] : '',
      date: dateM ? dateM[1].trim() : '',
      fromName: f.name,
      fromEmail: f.email,
      subject,
      body: bodyLines.join('\n').trim(),
    });
  }
  return msgs;
}

function clokBuildHeader(item, promptFile, streamFile) {
  const f = clokSplitFrom(item.from);
  let promptText = '', promptTotalBytes = 0, messages = [];
  if (item.kind === 'tick' && promptFile) {
    try {
      const st = fs.statSync(promptFile);
      promptTotalBytes = st.size;
      const full = clokReadHeadSync(promptFile, CLOK_MAX_PROMPT_BYTES);
      messages = clokParseThreadMessages(full);
      // Si le prompt depasse 160 Ko, relire aussi la queue pour ne pas manquer ### Thread recent
      if (!messages.length && st.size > CLOK_MAX_PROMPT_BYTES) {
        messages = clokParseThreadMessages(clokReadTailSync(promptFile, 120000).text);
      }
      promptText = full;
    } catch (e) { /* prompt absent */ }
  } else if (item.kind === 'clop' && streamFile) {
    try {
      const head = clokReadHeadSync(streamFile, 48 * 1024);
      const lines = head.split(/\r?\n/);
      const pre = [];
      for (const l of lines) {
        if (l.trim().startsWith('{')) break;
        pre.push(l);
      }
      promptText = pre.join('\n').trim();
      promptTotalBytes = Buffer.byteLength(promptText, 'utf8');
    } catch (e) { /* absent */ }
  }
  return {
    type: 'kloni',
    subtype: 'clok_header',
    id: item.id,
    kind: item.kind,
    tickId: item.tickId || item.jobId || '',
    threadId: item.threadId || '',
    title: item.title || item.id,
    fromName: f.name,
    fromEmail: f.email,
    model: item.model || item.engine || '',
    mode: item.mode || '',
    active: !!item.active,
    status: item.status || '',
    startedAt: item.startedAt || 0,
    messages,
    promptText,
    promptTotalBytes,
    promptTruncated: promptTotalBytes > Buffer.byteLength(promptText, 'utf8'),
  };
}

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

// lastEngine : moteur du dernier lancement note dans orchestrator.log ; sert quand le passage n'a encore rien ecrit (jamais « codex » au hasard).
function clokDetectEngine(meta, resObj, streamHead, liveModel, lastEngine) {
  const b = String((resObj && resObj._backend) || (meta && (meta.backend_used || meta.llm_backend)) || (liveModel && liveModel.engine) || '').toLowerCase();
  const m = String((resObj && resObj._model) || (meta && meta.model) || (liveModel && liveModel.model) || '');
  const cm0 = !m && b && streamHead && streamHead.match(/"model"\s*:\s*"(claude[^"]+)"/);
  if (cm0) return { engine: 'claude', model: cm0[1] };
  if (b || m) return { engine: b || (/claude/i.test(m) ? 'claude' : /gemini|neon|carbon|hydrogen|helium/i.test(m) ? 'google' : 'codex'), model: m };
  if (streamHead) {
    if (/"type"\s*:\s*"thread\.started"/.test(streamHead)) return { engine: 'codex', model: 'codex' };
    const cm = streamHead.match(/"model"\s*:\s*"([^"]+)"/);
    if (cm) return { engine: /claude/i.test(cm[1]) ? 'claude' : /gemini/i.test(cm[1]) ? 'google' : 'codex', model: cm[1] };
    if (/^\s*\{"type"\s*:\s*"system"/.test(streamHead)) return { engine: 'claude', model: '' };
  }
  return { engine: lastEngine || 'codex', model: '' };
}

function clokLiveModelsFromLog(root) {
  const map = new Map();
  const logFile = path.join(root, 'orchestrator.log');
  const txt = clokReadTailSync(logFile, 48 * 1024).text;
  if (!txt) return map;
  const re = /spawn LLM\s*\(\s*([A-Z]+)(?:\s+([^)]+?))?\s*\)\s+tick=([A-Za-z0-9_-]{8,64})/g;
  let m;
  while ((m = re.exec(txt)) !== null) {
    const rawEng = m[1].toLowerCase();
    const eng = rawEng === 'anthropic' || rawEng === 'claude' ? 'claude'
      : (rawEng === 'gemini' || rawEng === 'google' || rawEng === 'antigravity') ? 'google' : 'codex';
    const detail = (m[2] || '').trim();
    const mm = detail.match(/\bmodel=([^\s/)]+)/i);
    const model = mm ? mm[1] : (detail ? detail.split('/')[0] : '');
    map.set(m[3], { engine: eng, model });
  }
  return map;
}

async function clokInspectTick(ticksDir, name, now, liveModels) {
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
  const head = streamStat ? clokReadHeadSync(streamPath, 32 * 1024) : '';
  const em = clokDetectEngine(meta, resObj, head, liveModels && liveModels.get(name), liveModels && [...liveModels.values()].map(x => x.engine).pop());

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

  // Ligne finale « result » de Claude : l'ordre des champs varie selon la version (is_error avant ou apres type).
  const tail = clokReadTailSync(full, 128 * 1024).text;
  const resLine = tail.split('\n').reverse().find(l => /"type"\s*:\s*"result"/.test(l) && !/"type"\s*:\s*"(?:assistant|user|stream_event|item\.\w+)"/.test(l)) || '';
  const endedErr = /"type"\s*:\s*"turn\.failed"|\[CLOP\]\s*(?:FAIL|ERROR)\b/i.test(tail) || /"is_error"\s*:\s*true/.test(resLine);
  const endedOk = !endedErr && (!!resLine || /"type"\s*:\s*"turn\.completed"|\[CLOP\]\s*(?:DONE|END)\b/i.test(tail));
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
    const liveModels = clokLiveModelsFromLog(root);
    const ticksDir = path.join(root, 'ticks');
    try {
      // Les noms sont YYYYMMDDTHHMMSSZ-xxxxxx -> tri lexicographique inverse = plus recents en tete (O(1) sans stat sur 3000 dossiers)
      const names = (await fs.promises.readdir(ticksDir).catch(() => []))
        .filter(n => CLOK_TICK_ID_RE.test(n))
        .sort()
        .reverse()
        .slice(0, 40);
      const res = await Promise.all(names.map(n => clokInspectTick(ticksDir, n, now, liveModels)));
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
    const data = { ok: true, enabled: true, canStop: !!clokStopCmdConfig(), at: Date.now(), active, recent };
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
  let streamFile = '', resultFile = '', promptFile = '', item = null;
  if (root && id.startsWith('tick:')) {
    const tid = id.slice(5);
    if (!CLOK_TICK_ID_RE.test(tid)) { res.writeHead(400); res.end(); return; }
    streamFile = path.join(root, 'ticks', tid, 'stream.jsonl');
    resultFile = path.join(root, 'ticks', tid, 'result.json');
    promptFile = path.join(root, 'ticks', tid, 'prompt.md');
    item = await clokInspectTick(path.join(root, 'ticks'), tid, Date.now(), clokLiveModelsFromLog(root));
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

  // En-tete structure de la session CLOK (carte bidi-safe + fil Gmail + prompt complet depliable)
  sendEv(clokBuildHeader(item, promptFile, streamFile));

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

// ---------- Decisions AMP en attente (100 % generique : commande + URL configurees dans config.json) ----------
function clokAmpConfig() {
  const listCmd = String(process.env.CLOK_AMP_LIST_CMD || (typeof CONFIG !== 'undefined' && CONFIG.clokAmpListCmd) || '').trim();
  const postUrl = String(process.env.CLOK_AMP_POST_URL || (typeof CONFIG !== 'undefined' && CONFIG.clokAmpPostUrl) || '').trim();
  return { listCmd, postUrl };
}

function clokSplitCmd(cmdStr) {
  const args = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(cmdStr)) !== null) args.push(m[1] ?? m[2] ?? m[3]);
  return args;
}

// Decision AMP ouverte en discussion : Claude par defaut (24/12, demande de Yossef Haim), sur le compte actif s'il a de la marge, sinon
// sur un autre compte Claude. Google seulement quand aucun compte Claude ne peut repondre. Un abonnement refuse depuis moins de 7 jours
// est ecarte : sa jauge figee montre encore de la place. Claude sert jusqu'a 98 % : la marge des taches (90 % sur 5 h) envoyait l'AMP sur Google trop tot.
function clokPickAmpLaunch() {
  if (typeof taskAccountsForSpec !== 'function') return null;
  const accs = spec => { try { return taskAccountsForSpec(spec) || []; } catch (e) { return []; } };
  const cut = a => typeof claudeCutAt === 'function' && Date.now() - claudeCutAt(a.account) < 7 * 86400e3;
  const active = typeof accActive === 'function' ? (accActive() || {}).alias : '';
  const claude = accs({ key: 'sonnet', engine: 'claude', model: 'sonnet', fam: '' }).filter(a => !cut(a))
    .sort((a, b) => Number(b.account === active) - Number(a.account === active));
  const google = accs({ key: 'helium', engine: 'agy', model: 'gemini-helium-medium', fam: 'gem' });
  const cooled = a => typeof taskIsCooled === 'function' && taskIsCooled(a.poolKey);
  const c = claude.find(a => a.room || (a.load < 98 && !cooled(a))), g = google.find(a => a.room);
  const best = c || g || claude[0] || google[0];
  if (!best) return null;
  const isClaude = claude.includes(best);
  return {
    engine: isClaude ? '' : 'agy',
    model: isClaude ? 'sonnet' : 'gemini-helium-medium',
    account: best.account || '',
    label: isClaude ? 'Sonnet' : 'Helium',
    room: !!best.room,
    load: typeof best.load === 'number' ? best.load : 50,
  };
}

async function clokAmpListAsync(fresh) {
  const { listCmd, postUrl } = clokAmpConfig();
  if (!listCmd) return { ok: true, enabled: false, at: Date.now(), pending: [], recentResolved: [] };
  const now = Date.now();
  if (!fresh && CLOK_AMP_CACHE.data && (now - CLOK_AMP_CACHE.at) < 10000) {
    return Object.assign({}, CLOK_AMP_CACHE.data, { bestLaunch: clokPickAmpLaunch() });
  }
  if (CLOK_AMP_CACHE.busy) return CLOK_AMP_CACHE.busy;

  CLOK_AMP_CACHE.busy = (async () => {
    const parts = clokSplitCmd(listCmd);
    if (!parts.length) return { ok: false, enabled: true, error: 'commande AMP vide', pending: [], recentResolved: [] };
    const out = await new Promise(resolve => {
      try {
        require('child_process').execFile(parts[0], parts.slice(1), { encoding: 'utf8', timeout: 10000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
          resolve(err ? null : String(stdout || ''));
        });
      } catch (e) { resolve(null); }
    });
    if (!out) {
      return CLOK_AMP_CACHE.data || { ok: false, enabled: true, at: Date.now(), error: 'lecture AMP indisponible', pending: [], recentResolved: [] };
    }
    try {
      const parsed = JSON.parse(out);
      const data = {
        ok: parsed.ok !== false,
        enabled: true,
        canSubmit: !!postUrl,
        bestLaunch: clokPickAmpLaunch(),
        at: Date.now(),
        pending: Array.isArray(parsed.pending) ? parsed.pending : [],
        recentResolved: Array.isArray(parsed.recentResolved) ? parsed.recentResolved : [],
      };
      CLOK_AMP_CACHE.at = Date.now();
      CLOK_AMP_CACHE.data = data;
      return data;
    } catch (e) {
      return { ok: false, enabled: true, at: Date.now(), error: 'JSON AMP invalide', pending: [], recentResolved: [] };
    }
  })();
  try { return await CLOK_AMP_CACHE.busy; } finally { CLOK_AMP_CACHE.busy = null; }
}

function clokAmpPostForm(postUrl, fields) {
  return new Promise(resolve => {
    let u;
    try { u = new URL(postUrl); } catch (e) { return resolve({ ok: false, code: 500, error: 'URL AMP invalide' }); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return resolve({ ok: false, code: 400, error: 'protocole non autorise' });
    const body = new URLSearchParams(fields).toString();
    const mod = u.protocol === 'https:' ? require('https') : require('http');
    const req = mod.request({
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Accept': 'application/json, text/plain, */*',
      },
      timeout: 20000,
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch (e) { /* HTML possible */ }
        const httpOk = res.statusCode >= 200 && res.statusCode < 300;
        const appOk = parsed && typeof parsed === 'object' ? (parsed.error ? false : parsed.ok !== false) : httpOk;
        const ok = httpOk && appOk;
        const msg = (parsed && (parsed.message || parsed.error || parsed.chosen_label))
          || raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
        resolve({ ok, code: res.statusCode || 500, message: msg, data: parsed });
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, code: 504, error: 'delai depasse' }); });
    req.on('error', e => resolve({ ok: false, code: 502, error: e.message || 'erreur reseau' }));
    req.write(body);
    req.end();
  });
}

async function clokAmpDecide(body) {
  const { postUrl } = clokAmpConfig();
  if (!postUrl) return { ok: false, code: 503, error: 'clokAmpPostUrl non configure' };
  const token = String((body && body.token) || '').trim();
  const choice = String((body && body.choice) || '').trim();
  const comment = String((body && body.comment) || '').trim().slice(0, 4000);
  if (!CLOK_AMP_TOKEN_RE.test(token)) return { ok: false, code: 400, error: 'token invalide' };
  if (!CLOK_AMP_CHOICE_RE.test(choice)) return { ok: false, code: 400, error: 'choix invalide' };
  const fields = { token, choice };
  if (comment) fields.comment = comment;
  const r = await clokAmpPostForm(postUrl, fields);
  CLOK_AMP_CACHE.at = 0;
  return r;
}

async function clokAmpRevert(body) {
  const { postUrl } = clokAmpConfig();
  if (!postUrl) return { ok: false, code: 503, error: 'clokAmpPostUrl non configure' };
  const token = String((body && body.token) || '').trim();
  if (!CLOK_AMP_TOKEN_RE.test(token)) return { ok: false, code: 400, error: 'token invalide' };
  const r = await clokAmpPostForm(postUrl, { token, revert: '1' });
  CLOK_AMP_CACHE.at = 0;
  return r;
}

// ---------- Arret propre d'un run CLOK / CLOP actif (commande configuree dans config.json) ----------
function clokStopCmdConfig() {
  return String(process.env.CLOK_STOP_CMD || (typeof CONFIG !== 'undefined' && CONFIG.clokStopCmd) || '').trim();
}

async function clokStopRun(body) {
  const stopCmd = clokStopCmdConfig();
  if (!stopCmd) return { ok: false, code: 503, error: 'clokStopCmd non configure' };
  const id = String((body && body.id) || '').trim();
  const threadId = String((body && body.threadId) || '').trim();
  const validId = (id.startsWith('tick:') && CLOK_TICK_ID_RE.test(id.slice(5)))
    || (id.startsWith('clop:') && CLOK_CLOP_ID_RE.test(id.slice(5)));
  if (!validId) return { ok: false, code: 400, error: 'identifiant CLOK invalide' };
  if (threadId && !/^[A-Za-z0-9_-]{4,64}$/.test(threadId)) return { ok: false, code: 400, error: 'threadId invalide' };
  const parts = clokSplitCmd(stopCmd);
  if (!parts.length) return { ok: false, code: 500, error: 'clokStopCmd vide' };
  const args = parts.slice(1).concat([id, threadId]);
  const res = await new Promise(resolve => {
    try {
      require('child_process').execFile(parts[0], args, { encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
        if (err && !stdout) return resolve({ ok: false, code: 500, error: String(stderr || err.message || 'echec arret').trim().slice(0, 200) });
        try {
          const parsed = JSON.parse(String(stdout || '').trim());
          resolve(Object.assign({ code: parsed.ok === false ? 500 : 200 }, parsed));
        } catch (e) {
          resolve({ ok: !err, code: err ? 500 : 200, message: String(stdout || stderr || '').trim().slice(0, 200) });
        }
      });
    } catch (e) { resolve({ ok: false, code: 500, error: e.message || 'echec exec' }); }
  });
  CLOK_LIVE_CACHE.at = 0;
  return res;
}

// ---------- Surveillance serveur des nouveaux AMP -> Web Push + Android FCM ----------
const CLOK_AMP_SEEN = new Set();
let clokAmpPushBooted = false;

async function clokAmpPollNotify() {
  const { listCmd } = clokAmpConfig();
  if (!listCmd) return;
  const data = await clokAmpListAsync(true).catch(() => null);
  if (!data || !data.ok || !Array.isArray(data.pending)) return;
  const fresh = [];
  for (const d of data.pending) {
    if (!d || !d.token) continue;
    if (CLOK_AMP_SEEN.has(d.token)) continue;
    CLOK_AMP_SEEN.add(d.token);
    if (clokAmpPushBooted) fresh.push(d);
  }
  clokAmpPushBooted = true;
  if (CLOK_AMP_SEEN.size > 500) {
    const cur = new Set(data.pending.map(x => x && x.token).filter(Boolean));
    CLOK_AMP_SEEN.clear();
    for (const t of cur) CLOK_AMP_SEEN.add(t);
  }
  for (const d of fresh) {
    const msg = {
      title: '❓ Décision CLOK',
      body: String(d.subject || d.question || ('Décision #' + d.id)).slice(0, 120),
      id: 'amp:' + d.token,
      url: '/?amp=' + encodeURIComponent(d.token),
      tag: 'kloni-amp-' + d.id,
    };
    if (typeof pushSubs !== 'undefined' && Array.isArray(pushSubs) && pushSubs.length && typeof pushSend === 'function') {
      pushSend(msg).catch(() => {});
    }
    if (typeof fcmSend === 'function') {
      fcmSend(Object.assign({ kind: 'wait' }, msg)).catch(() => {});
    }
  }
}

if (!process.env.KLONIDESK_NO_ALERTS && typeof setInterval === 'function' && typeof clokAmpConfig === 'function' && clokAmpConfig().listCmd) {
  setTimeout(() => clokAmpPollNotify(), 4000);
  const _ampPushTimer = setInterval(() => clokAmpPollNotify(), 25000);
  if (_ampPushTimer && typeof _ampPushTimer.unref === 'function') _ampPushTimer.unref();
}

// ---------- Couts exacts CLOK / CLOP (ticks + clop_jobs, Codex + Claude + Google, 21/12/2026) ----------
function clokPriceFor(prov, model) {
  if (typeof consoPrice === 'function') return consoPrice(prov, model);
  const m = String(model || '').toLowerCase();
  const T = {
    claude: { haiku: [1, 5, 1.25, .10], sonnet: [3, 15, 3.75, .30], opus: [5, 25, 6.25, .50], fable: [10, 50, 12.5, 1] },
    codex: { luna: [1, 4, 0, .10], terra: [2.5, 10, 0, .25], sol: [5, 20, 0, .50], astra: [10, 40, 0, 1] },
    google: { hydrogen: [.5, 3, 0, .05], helium: [.5, 3, 0, .05], carbon: [1, 5, 0, .10], neon: [2, 12, 0, .20], orchestrator: [1.5, 9, 0, .15] },
  }[prov] || { sonnet: [3, 15, 3.75, .30] };
  return T[Object.keys(T).find(k => m.includes(k)) || (prov === 'codex' ? 'sol' : prov === 'google' ? 'neon' : 'sonnet')];
}

function clokUsageCost(prov, model, usage) {
  if (!usage || typeof usage !== 'object') return 0;
  const cr = Number(usage.cached_input_tokens || usage.cache_read_input_tokens || usage.cachedReadTokens || 0) || 0;
  const cw = Number(usage.cache_write_input_tokens || usage.cache_creation_input_tokens || 0) || 0;
  const rawIn = Number(usage.input_tokens || usage.inputTokens || 0) || 0;
  const i = prov === 'codex' ? Math.max(0, rawIn - cr) : rawIn;
  const o = (Number(usage.output_tokens || usage.outputTokens || 0) || 0)
    + (Number(usage.reasoning_output_tokens || usage.thoughtTokens || 0) || 0);
  if (typeof consoW === 'function') return consoW(prov, { m: model, i, o, cw, cr });
  const p = clokPriceFor(prov, model);
  return (i * p[0] + o * p[1] + cw * p[2] + cr * p[3]) / 1e6;
}

function clokExtractLastUsage(file) {
  const txt = clokReadTailSync(file, 4096).text;
  if (!txt) return null;
  const lines = txt.split('\n').filter(Boolean).reverse();
  for (const l of lines) {
    if (l[0] !== '{') continue;
    if (l.indexOf('"usage"') < 0 && l.indexOf('total_cost_usd') < 0) continue;
    try {
      const o = JSON.parse(l);
      if (o && typeof o.total_cost_usd === 'number' && o.total_cost_usd > 0) return { directCost: o.total_cost_usd, usage: o.usage || null };
      if (o && o.usage && typeof o.usage === 'object') return { directCost: 0, usage: o.usage };
    } catch (e) { /* ligne coupee */ }
  }
  return null;
}

function clokYmdLocal(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function clokTickDatePrefix(name) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(name);
  if (!m) return 0;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

function clokClassifyClopRole(firstLine) {
  const s = String(firstLine || '');
  if (/wt=[^\s]*wt-clov-|title=['"]CLOV\b/i.test(s)) return 'clov';
  if (/wt=[^\s]*clop_clon_/i.test(s)) return 'clon';
  if (/title=['"]Reponse preparee/i.test(s)) return 'clop_prep';
  return 'clop';
}

async function clokCostsAsync(force) {
  const root = clokLogsRoot();
  if (!root) return { ok: true, enabled: false, at: Date.now() };
  const now = Date.now();
  if (!force && CLOK_COSTS_CACHE.data && (now - CLOK_COSTS_CACHE.at) < 10 * 60 * 1000) return CLOK_COSTS_CACHE.data;
  if (CLOK_COSTS_CACHE.busy) return CLOK_COSTS_CACHE.busy;

  CLOK_COSTS_CACHE.busy = (async () => {
    const cutoff30 = now - 30 * 86400000;
    const cutoff7 = now - 7 * 86400000;
    const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
    const todayMs = day0.getTime();
    const todayStr = clokYmdLocal(now);

    const mkBucket = () => ({ cost: 0, runs: 0, ticks: 0, clops: 0, byProv: { claude: 0, codex: 0, google: 0 }, byRole: {} });
    const today = mkBucket(), d7 = mkBucket(), d30 = mkBucket();
    const byModel = {}, dailyMap = {}, ledgerEntries = [];
    const addRun = (at, kind, prov, model, cost, role) => {
      if (!(cost > 0) || !(at >= cutoff30)) return;
      const p = (prov === 'claude' || prov === 'google') ? prov : 'codex';
      const rKey = role || (kind === 'clop' ? 'clop' : 'clok');
      const ymd = clokYmdLocal(at);
      const addB = b => {
        b.cost += cost; b.runs++;
        if (kind === 'clop') b.clops++; else b.ticks++;
        b.byProv[p] = (b.byProv[p] || 0) + cost;
        if (!b.byRole[rKey]) b.byRole[rKey] = { role: rKey, cost: 0, runs: 0 };
        b.byRole[rKey].cost += cost;
        b.byRole[rKey].runs++;
      };
      addB(d30);
      if (at >= cutoff7) addB(d7);
      if (at >= todayMs || ymd === todayStr) addB(today);
      const mKey = String(model || p).replace(/^gpt-[\d.]+-/, '').replace(/^claude-/, '').replace(/^gemini-[\d.]+-/, '').replace(/-(low|medium|high|xhigh)$/i, '') || p;
      const mNorm = mKey[0].toUpperCase() + mKey.slice(1);
      if (!byModel[mNorm]) byModel[mNorm] = { model: mNorm, prov: p, cost: 0, runs: 0 };
      byModel[mNorm].cost += cost;
      byModel[mNorm].runs++;
      if (!dailyMap[ymd]) dailyMap[ymd] = { date: ymd, cost: 0, runs: 0, ticks: 0, clops: 0, byProv: { claude: 0, codex: 0, google: 0 } };
      dailyMap[ymd].cost += cost;
      dailyMap[ymd].runs++;
      if (kind === 'clop') dailyMap[ymd].clops++; else dailyMap[ymd].ticks++;
      dailyMap[ymd].byProv[p] = (dailyMap[ymd].byProv[p] || 0) + cost;
      if (at >= now - 21 * 86400000) ledgerEntries.push({ at, p, m: model || p, w: cost, clok: true });
    };

    // 1. Ticks CLOK des 30 derniers jours (tri par nom YYYYMMDD... -> 0 stat sur les vieux dossiers)
    const ticksDir = path.join(root, 'ticks');
    let tickNames = [];
    try { tickNames = (await fs.promises.readdir(ticksDir)).filter(n => CLOK_TICK_ID_RE.test(n)); } catch (e) { /* absent */ }
    let step = 0;
    for (const name of tickNames) {
      const ts = clokTickDatePrefix(name);
      if (ts && ts < cutoff30) continue;
      if (++step % 40 === 0) await new Promise(r => setImmediate(r));
      const dir = path.join(ticksDir, name);
      const resPath = path.join(dir, 'result.json');
      const streamPath = path.join(dir, 'stream.jsonl');
      let resObj = null;
      try { resObj = JSON.parse(await fs.promises.readFile(resPath, 'utf8')); } catch (e) { /* pas de result */ }
      if (!resObj) continue;
      const st = await fs.promises.stat(resPath).catch(() => null);
      const at = ts || (st ? st.mtimeMs : 0);
      if (!(at >= cutoff30)) continue;
      const rawB = String(resObj._backend || '').toLowerCase();
      const model = String(resObj._model || '');
      const prov = rawB === 'anthropic' || rawB === 'claude' || /claude/i.test(model) ? 'claude'
        : rawB === 'google' || rawB === 'gemini' || rawB === 'antigravity' || /gemini|neon|carbon|hydrogen|helium/i.test(model) ? 'google' : 'codex';
      let cost = Number(resObj.total_cost_usd) || 0;
      if (!(cost > 0) && resObj.usage) cost = clokUsageCost(prov, model, resObj.usage);
      if (!(cost > 0)) {
        const u = clokExtractLastUsage(streamPath);
        if (u) cost = u.directCost > 0 ? u.directCost : clokUsageCost(prov, model, u.usage);
      }
      addRun(at, 'tick', prov, model || prov, cost, 'clok');
    }

    // 2. Jobs CLOP des 30 derniers jours (tri par job_id decroissant + arret anticipe apres 25 vieux fichiers)
    const clopDir = path.join(root, 'clop_jobs');
    let clopFiles = [];
    try {
      clopFiles = (await fs.promises.readdir(clopDir))
        .filter(f => /^clop_\d+\.out$/.test(f))
        .sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]));
    } catch (e) { /* absent */ }
    let oldStreak = 0;
    for (const f of clopFiles) {
      if (++step % 40 === 0) await new Promise(r => setImmediate(r));
      const full = path.join(clopDir, f);
      const st = await fs.promises.stat(full).catch(() => null);
      if (!st || st.mtimeMs < cutoff30) { if (++oldStreak >= 25) break; continue; }
      oldStreak = 0;
      const head = clokReadHeadSync(full, 600);
      const first = head.split('\n')[0] || '';
      const modelM = first.match(/resolved_model=([^\s]+)/);
      const rawModel = modelM ? modelM[1] : '';
      const prov = rawModel.startsWith('claude') || rawModel.startsWith('anthropic') || /claude/i.test(rawModel) ? 'claude'
        : rawModel.startsWith('google') || rawModel.startsWith('gemini') || /gemini|neon|carbon|hydrogen|helium/i.test(rawModel) ? 'google' : 'codex';
      const model = rawModel.includes(':') ? rawModel.split(':').slice(1).join(':') : rawModel;
      const u = clokExtractLastUsage(full);
      const cost = u ? (u.directCost > 0 ? u.directCost : clokUsageCost(prov, model, u.usage)) : 0;
      addRun(st.mtimeMs, 'clop', prov, model || prov, cost, clokClassifyClopRole(first));
    }

    const roundB = b => ({
      cost: +b.cost.toFixed(2),
      runs: b.runs,
      ticks: b.ticks,
      clops: b.clops,
      byProv: { claude: +b.byProv.claude.toFixed(2), codex: +b.byProv.codex.toFixed(2), google: +b.byProv.google.toFixed(2) },
      byRole: Object.values(b.byRole).map(x => ({ role: x.role, cost: +x.cost.toFixed(2), runs: x.runs })).sort((a, b) => b.cost - a.cost),
    });
    const data = {
      ok: true,
      enabled: true,
      at: Date.now(),
      today: roundB(today),
      d7: roundB(d7),
      d30: roundB(d30),
      byModel: Object.values(byModel).map(x => Object.assign({}, x, { cost: +x.cost.toFixed(2) })).sort((a, b) => b.cost - a.cost),
      daily: Object.values(dailyMap).sort((a, b) => a.date < b.date ? -1 : 1).slice(-14).map(x => Object.assign({}, x, { cost: +x.cost.toFixed(2) })),
    };
    CLOK_COSTS_CACHE.at = Date.now();
    CLOK_COSTS_CACHE.data = data;
    CLOK_COSTS_CACHE.entries = ledgerEntries;
    if (typeof clokDirty !== 'undefined') { clokDirty = true; if (typeof qsCache !== 'undefined') qsCache = { at: 0, v: null }; if (typeof cdCache !== 'undefined') cdCache = { at: 0, n: 0, v: null }; }
    return data;
  })();
  try { return await CLOK_COSTS_CACHE.busy; } finally { CLOK_COSTS_CACHE.busy = null; }
}

function clokCostsEntries() {
  return Array.isArray(CLOK_COSTS_CACHE.entries) ? CLOK_COSTS_CACHE.entries : [];
}

if (!process.env.KLONIDESK_NO_ALERTS && typeof setInterval === 'function' && clokLogsRoot()) {
  setTimeout(() => clokCostsAsync(false).catch(() => {}), 8000);
  const _costTimer = setInterval(() => clokCostsAsync(false).catch(() => {}), 10 * 60 * 1000);
  if (_costTimer && typeof _costTimer.unref === 'function') _costTimer.unref();
}
