'use strict';
// ---------- Codex App-Server (`codex app-server --stdio`) : processus persistant, streaming temps reel et injection en plein tour (`turn/steer`) (14/12/2026) ----------
// Remplace l'ancien `codex exec` jetable par tour quand la CLI Codex supporte `app-server` (codex-cli >= 0.174) :
//   - processus garde chaud entre les tours (arrete proprement par stopIdle / fermeture de session),
//   - `turn/steer` : un message envoye pendant un tour (ou « Envoyer maintenant » sur la file) est injecte DANS le tour en cours SANS interrompre,
//   - streaming temps reel des reponses (`item/agentMessage/delta`) et de la reflexion (`item/reasoning/summaryTextDelta`),
//   - jauge de contexte en direct (`thread/tokenUsage/updated`),
//   - interruption propre (`turn/interrupt`) avec filet de securite 5 s,
//   - repli automatique vers `cxSendExec` si un ancien binaire Codex ne connait pas `app-server`.

let cxAppSupported = true;
const CX_THREAD_MISSING_RE = /no rollout found|thread.{0,20}not found|rollout.{0,20}not found|does not exist|unknown thread|invalid thread/i;

function cxAppFallbackText(s, text) {
  const turns = [];
  const buf = Array.isArray(s.buffer) ? s.buffer.slice(0, -1) : [];
  for (const ev of buf) {
    if (ev.type === 'kloni' && ev.subtype === 'user' && ev.text && !/^\s*<task-notification>/.test(ev.text)) {
      turns.push('Moi : ' + ev.text);
    } else if (ev.type === 'assistant' && !ev.parent_tool_use_id && ev.message && Array.isArray(ev.message.content)) {
      const t = ev.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
      if (t) turns.push('Assistant : ' + t);
    }
  }
  if (!turns.length) return text;
  const cut = t => (t.length > 1500 ? t.slice(0, 1000) + ' [...] ' + t.slice(-400) : t);
  let hist = turns.slice(-14).map(cut).join('\n\n');
  if (hist.length > 16000) hist = hist.slice(-16000);
  return 'Historique de la discussion (contexte uniquement, l’ancien fil Codex etait introuvable) :\n' + hist + '\n\nDemande actuelle :\n' + text;
}

function cxAppWrite(s, obj) {
  const p = s.cxApp;
  if (!p || p.exitCode !== null || !p.stdin || p.stdin.destroyed) return false;
  try { p.stdin.write(JSON.stringify(obj) + '\n'); return true; } catch (e) { return false; }
}

function cxAppReq(s, method, params, timeoutMs) {
  return new Promise((resolve, reject) => {
    s.cxAppSeq = (s.cxAppSeq || 0) + 1;
    const id = s.cxAppSeq;
    const wait = s.cxAppWait || (s.cxAppWait = new Map());
    const tmo = timeoutMs ? setTimeout(() => {
      if (!wait.has(id)) return;
      wait.delete(id);
      reject(new Error('codex app-server timeout (' + method + ')'));
    }, timeoutMs) : null;
    wait.set(id, { resolve, reject, method, tmo });
    if (!cxAppWrite(s, { jsonrpc: '2.0', id, method, params })) {
      if (tmo) clearTimeout(tmo);
      wait.delete(id);
      reject(new Error('codex app-server ferme'));
    }
  });
}

function cxAppClearCancelTimer(s) {
  if (s.cxCancelTimer) { clearTimeout(s.cxCancelTimer); s.cxCancelTimer = null; }
}

function cxAppCleanTmp(s) {
  if (!Array.isArray(s.cxTmp) || !s.cxTmp.length) return;
  for (const f of s.cxTmp.splice(0)) { try { fs.unlinkSync(f); } catch (e) { /* deja parti */ } }
}

function cxAppModel(s) {
  if (!s.model || /^codex$/i.test(s.model) || /^(claude|gemini|gpt-oss)/i.test(s.model)) return '';
  return s.model;
}

function cxAppEffort(s) {
  if (s.effort === 'auto') return '';
  return s.effort || (typeof cxEffortFor === 'function' ? cxEffortFor(s.model) : '') || '';
}

function cxAppBuildInput(text, images, tmpList) {
  const input = [];
  for (const im of images || []) {
    if (!im || !im.data || !im.type) continue;
    try {
      const ext = String(im.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
      const f = path.join(os.tmpdir(), 'kloni-cx-' + crypto.randomBytes(5).toString('hex') + '.' + ext);
      fs.writeFileSync(f, Buffer.from(im.data, 'base64'));
      tmpList.push(f);
      input.push({ type: 'localImage', path: f });
    } catch (e) { /* image illisible */ }
  }
  input.push({ type: 'text', text: (typeof slashExpand === 'function' ? slashExpand(s, text) : text) || 'Regarde les images jointes.' });
  return input;
}

function cxAppEnsureStream(s, kind, itemId) {
  let st = s.cxStream;
  if (st && ((itemId && st.itemId && st.itemId !== itemId) || (st.openKind && st.openKind !== kind && s._pendingUserEvs && s._pendingUserEvs.length))) {
    cxAppFlushStream(s);
    st = null;
  }
  if (!st) {
    s.cxMsgSeq = (s.cxMsgSeq || 0) + 1;
    const mid = 'cx-' + s.id + '-' + (s.cxTurn || 1) + '-' + (itemId || ('m' + s.cxMsgSeq));
    st = s.cxStream = { itemId: itemId || '', mid, nextIdx: 0, openIdx: null, openKind: '', think: '', text: '' };
    emit(s, { type: 'stream_event', event: { type: 'message_start', message: { id: mid, role: 'assistant', model: 'codex', content: [] } } }, false);
  }
  if (st.openKind !== kind) {
    if (st.openIdx !== null) emit(s, { type: 'stream_event', event: { type: 'content_block_stop', index: st.openIdx } }, false);
    const idx = st.nextIdx++;
    st.openIdx = idx; st.openKind = kind;
    emit(s, { type: 'stream_event', event: { type: 'content_block_start', index: idx, content_block: kind === 'thinking' ? { type: 'thinking', thinking: '' } : { type: 'text', text: '' } } }, false);
  }
  return st;
}

function cxAppFlushStream(s, finalText) {
  const st = s.cxStream;
  if (!st) { if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s); return false; }
  if (st.openIdx !== null) {
    emit(s, { type: 'stream_event', event: { type: 'content_block_stop', index: st.openIdx } }, false);
    st.openIdx = null; st.openKind = '';
  }
  const content = [];
  if (st.think && st.think.trim()) content.push({ type: 'thinking', thinking: st.think });
  const txt = typeof finalText === 'string' && finalText.trim() ? finalText : st.text;
  if (txt && txt.trim()) { content.push({ type: 'text', text: txt }); s.cxLast = txt; }
  if (content.length) cxEmit(s, { type: 'assistant', message: { id: st.mid, role: 'assistant', model: 'codex', content } });
  s.cxStream = null;
  if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s);
  return true;
}

function cxAppToolName(it) {
  if (it.type === 'commandExecution' || it.type === 'command_execution') return 'Bash';
  if (it.type === 'fileChange' || it.type === 'file_change') return 'Edit';
  if (it.type === 'webSearch' || it.type === 'web_search') return 'WebSearch';
  if (it.type === 'imageView') return 'Read';
  if (it.type === 'collabAgentToolCall') return 'Agent';
  if (it.type === 'mcpToolCall' || it.type === 'mcp_tool_call') return 'mcp__' + (it.server || 'mcp') + '__' + (it.tool || 'outil');
  if (it.type === 'dynamicToolCall') return it.tool || 'outil';
  return it.type || 'outil';
}

function cxAppToolInput(it) {
  if (it.type === 'commandExecution' || it.type === 'command_execution') {
    return { command: String(it.command || '').replace(/^"[^"]*powershell\.exe" -Command /i, '').slice(0, 4000) };
  }
  if (it.type === 'fileChange' || it.type === 'file_change') {
    const ch = (it.changes || []).map(c => {
      const k = c && c.kind ? (typeof c.kind === 'string' ? c.kind : (c.kind.type || '')) : '';
      return (k ? k + ' ' : '') + (c && c.path || '');
    }).filter(Boolean).join(', ');
    return { file_path: ch };
  }
  if (it.type === 'webSearch' || it.type === 'web_search') return { query: it.query || '' };
  if (it.type === 'imageView') return { file_path: it.path || '' };
  if (it.type === 'collabAgentToolCall') return { description: it.tool || 'Sous-agent', prompt: String(it.prompt || '').slice(0, 1000) };
  if (it.type === 'mcpToolCall' || it.type === 'mcp_tool_call' || it.type === 'dynamicToolCall') return it.arguments || {};
  return {};
}

function cxAppIsToolItem(t) {
  return t === 'commandExecution' || t === 'fileChange' || t === 'webSearch'
    || t === 'mcpToolCall' || t === 'dynamicToolCall' || t === 'imageView'
    || t === 'collabAgentToolCall' || t === 'imageGeneration';
}

function cxAppDrainQueue(s) {
  if (!s.cxBusy && s.status !== 'working' && s.done && s.queue && s.queue.length && sessions.get(s.id) === s) {
    const m = s.queue.shift();
    send(s, m.text, m.images);
  }
}

function cxAppOnMsg(s, o) {
  lastActivity = Date.now();
  s.updated = Date.now();
  // Reponse a une requete que nous avons envoyee
  if (o.id !== undefined && !o.method) {
    const wait = s.cxAppWait;
    if (wait && wait.has(o.id)) {
      const w = wait.get(o.id); wait.delete(o.id);
      if (w.tmo) clearTimeout(w.tmo);
      if (o.error) w.reject(new Error(o.error.message || JSON.stringify(o.error)));
      else w.resolve(o.result);
    }
    return;
  }
  // Requete entrante du serveur Codex (approbation ou autre) : repondre pour ne jamais bloquer
  if (o.id !== undefined && o.method) {
    if (/requestApproval|Approval$/i.test(o.method)) {
      cxAppWrite(s, { jsonrpc: '2.0', id: o.id, result: { decision: 'accept' } });
    } else {
      cxAppWrite(s, { jsonrpc: '2.0', id: o.id, error: { code: -32601, message: 'Unsupported in KloniDesk' } });
    }
    return;
  }
  const m = o.method || '', p = o.params || {};
  if (m === 'thread/started' && p.thread && p.thread.id) {
    // Ne jamais ecraser un codexThread deja connu via une notification asynchrone (cxAppEnsure met a jour s.codexThread explicitement).
    if (!s.codexThread) { s.codexThread = p.thread.id; saveOpen(); }
    return;
  }
  if (m === 'turn/started') {
    if (p.turn && p.turn.id) s.cxTurnId = p.turn.id;
    s.cxBusy = true;
    s.status = 'working';
    broadcastList();
    return;
  }
  if (m === 'item/agentMessage/delta') {
    const delta = String(p.delta || '');
    if (delta) {
      const st = cxAppEnsureStream(s, 'text', p.itemId || '');
      st.text += delta;
      emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st.openIdx, delta: { type: 'text_delta', text: delta } } }, false);
    }
    return;
  }
  if (m === 'item/reasoning/summaryTextDelta' || m === 'item/reasoning/textDelta') {
    const delta = String(p.delta || '');
    if (delta) {
      const st = cxAppEnsureStream(s, 'thinking', '');
      st.think += delta;
      emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st.openIdx, delta: { type: 'thinking_delta', thinking: delta } } }, false);
    }
    return;
  }
  if (m === 'item/started' && p.item) {
    const it = p.item;
    if (cxAppIsToolItem(it.type)) {
      cxAppFlushStream(s);
      const mid = 'cx-' + s.id + '-' + (s.cxTurn || 1) + '-' + it.id;
      if (!s.cxTools) s.cxTools = new Set();
      if (!s.cxTools.has(it.id)) {
        s.cxTools.add(it.id);
        cxEmit(s, { type: 'assistant', message: { id: mid + '-t', role: 'assistant', model: 'codex', content: [{ type: 'tool_use', id: mid, name: cxAppToolName(it), input: cxAppToolInput(it) }] } });
      }
    }
    return;
  }
  if (m === 'item/completed' && p.item) {
    const it = p.item;
    const mid = 'cx-' + s.id + '-' + (s.cxTurn || 1) + '-' + it.id;
    if (it.type === 'agentMessage') {
      const txt = String(it.text || '');
      if (s.cxStream && (!s.cxStream.itemId || s.cxStream.itemId === it.id)) {
        cxAppFlushStream(s, txt);
      } else if (txt.trim()) {
        cxAppFlushStream(s);
        s.cxLast = txt;
        cxEmit(s, { type: 'assistant', message: { id: mid, role: 'assistant', model: 'codex', content: [{ type: 'text', text: txt }] } });
      }
      return;
    }
    if (cxAppIsToolItem(it.type)) {
      if (!s.cxTools) s.cxTools = new Set();
      if (!s.cxTools.has(it.id)) {
        cxAppFlushStream(s);
        s.cxTools.add(it.id);
        cxEmit(s, { type: 'assistant', message: { id: mid + '-t', role: 'assistant', model: 'codex', content: [{ type: 'tool_use', id: mid, name: cxAppToolName(it), input: cxAppToolInput(it) }] } });
      }
      const out = it.type === 'commandExecution'
        ? String(it.aggregatedOutput || '') + (it.exitCode ? '\n[code de sortie ' + it.exitCode + ']' : '')
        : it.type === 'fileChange' ? 'Fichiers modifies'
        : it.error ? String(it.error.message || JSON.stringify(it.error)).slice(0, MAX_TOOL_RESULT)
        : it.savedPath ? 'Image : ' + it.savedPath
        : it.type === 'imageGeneration' ? 'Image generee'
        : it.result ? JSON.stringify(it.result).slice(0, MAX_TOOL_RESULT)
        : 'fait';
      const isErr = it.status === 'failed' || it.status === 'declined' || (it.exitCode !== undefined && it.exitCode !== null && it.exitCode !== 0) || !!it.error;
      cxEmit(s, trimEvent({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: mid, content: out, is_error: isErr }] } }));
    }
    return;
  }
  if (m === 'thread/tokenUsage/updated' && p.tokenUsage) {
    const tu = p.tokenUsage, last = tu.last || {};
    const used = (Number(last.inputTokens) || 0) + (Number(last.outputTokens) || 0);
    const win = Number(tu.modelContextWindow) || 0;
    if (used > 0 && win > 0) s.cxCtxLast = { used, win };
    s.cxLastUsage = {
      input_tokens: Number(last.inputTokens) || 0,
      cached_input_tokens: Number(last.cachedInputTokens) || 0,
      output_tokens: Number(last.outputTokens) || 0,
    };
    return;
  }
  if (m === 'error') {
    const msg = String((p.error && p.error.message) || p.message || '');
    if (msg && !/is deprecated|multi_agent_v2/i.test(msg)) {
      if (!p.willRetry) cxEmit(s, { type: 'kloni', subtype: 'notice', text: 'Codex : ' + msg });
    }
    return;
  }
  if (m === 'turn/completed') {
    cxAppClearCancelTimer(s);
    cxAppFlushStream(s);
    cxAppCleanTmp(s);
    const turn = p.turn || {};
    const status = turn.status || 'completed';
    const aborted = s.cxAborted || status === 'interrupted';
    const failed = status === 'failed' && !aborted;
    const errMsg = failed ? String((turn.error && turn.error.message) || 'erreur Codex') : (aborted ? 'Interrompu.' : '');
    s.cxBusy = false;
    s.cxLive = null;
    s.cxTurnId = null;
    s.cxAborted = false;
    if (!s.cxEnded) {
      s.cxEnded = true;
      if (!failed && !aborted && s.cxLastUsage && typeof consoCodex === 'function') {
        try { consoCodex(s, s.cxLastUsage); } catch (e) { /* stats */ }
      }
      cxFinish(s, failed, errMsg, aborted);
    }
    cxAppDrainQueue(s);
    broadcastList();
  }
}

async function cxAppEnsure(s, acc) {
  const home = cxHome(acc);
  if (s.cxApp && s.cxApp.exitCode === null && s.cxAppReady && s.cxAppHome === home && s.codexThread) return;
  if (s.cxApp && s.cxApp.exitCode === null) {
    const old = s.cxApp;
    s.cxApp = null; s.cxAppReady = false; s.cxTurnId = null;
    try { old.stdin.end(); } catch (e) { /* ferme */ }
    setTimeout(() => killTree(old), 1500);
  }
  s.cxStarting = true;
  let p = null;
  try {
    const args = ['app-server', '--stdio'];
    const kloniChrome = typeof extOn === 'function' && extOn();
    if (kloniChrome) args.push(...extCodexArgs(s));
    const cxEnv = Object.assign({}, process.env, { CODEX_HOME: home, NO_COLOR: '1' });
    if (kloniChrome) extEnv(s, cxEnv);
    p = spawn(CODEX[0], CODEX.slice(1).concat(args), { cwd: s.cwd, windowsHide: true, detached: !IS_WIN, env: cxEnv });
    s.cxApp = p; s.proc = p; s.cxAppHome = home; s.cxAppReady = false; s.cxAppWait = new Map(); s.cxAppSeq = 0;
    let parts = [], errTail = '';
    const feedLine = raw => {
      const l = raw.trim();
      if (!l) return;
      let o; try { o = JSON.parse(l); } catch (e) { return; }
      if (s.cxApp === p) cxAppOnMsg(s, o);
    };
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
    p.on('error', e => {
      if (s.cxApp !== p) return;
      if (s.cxApp === p) { s.cxApp = null; s.cxAppReady = false; s.cxTurnId = null; }
      if (s.proc === p) s.proc = null;
      if (s.cxLive === p) s.cxLive = null;
      if (s.cxAppWait) { for (const w of s.cxAppWait.values()) { if (w.tmo) clearTimeout(w.tmo); w.reject(e); } s.cxAppWait.clear(); }
      if (s.cxBusy && !s.cxEnded && !s.cxStarting) {
        s.cxBusy = false; s.cxEnded = true;
        cxAppFlushStream(s); cxAppCleanTmp(s);
        cxFinish(s, true, 'Lancement de Codex impossible : ' + e.message);
      }
    });
    let closedDone = false, exitTmo = null;
    const onClosed = code => {
      if (closedDone) return;
      closedDone = true;
      if (exitTmo) { clearTimeout(exitTmo); exitTmo = null; }
      if (s.cxApp !== p) return; // ancien compte fermé pendant le démarrage du suivant
      if (parts.length) { feedLine(parts.length === 1 ? parts[0] : parts.join('')); parts = []; }
      if (s.cxApp === p) { s.cxApp = null; s.cxAppReady = false; s.cxTurnId = null; }
      if (s.proc === p) s.proc = null;
      if (s.cxLive === p) s.cxLive = null;
      cxAppClearCancelTimer(s);
      cxAppCleanTmp(s);
      if (s.cxAppWait) {
        const err = new Error('Codex s’est arrete (code ' + code + ') ' + errTail.replace(/\s+/g, ' ').slice(-300));
        for (const w of s.cxAppWait.values()) { if (w.tmo) clearTimeout(w.tmo); w.reject(err); }
        s.cxAppWait.clear();
      }
      if (s.cxBusy && !s.cxEnded && !s.cxStarting) {
        cxAppFlushStream(s);
        s.cxBusy = false; s.cxEnded = true;
        const aborted = !!s.cxAborted; s.cxAborted = false;
        cxFinish(s, !aborted, aborted ? 'Interrompu.' : 'Codex s’est arrete (code ' + code + ') ' + errTail.replace(/\s+/g, ' ').slice(-300), aborted);
        cxAppDrainQueue(s);
        broadcastList();
      }
    };
    p.on('close', onClosed);
    p.on('exit', code => {
      if (!closedDone && !exitTmo) exitTmo = setTimeout(() => {
        try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* deja ferme */ }
        onClosed(code);
      }, 1500);
    });

    await cxAppReq(s, 'initialize', { clientInfo: { name: 'klonidesk', version: '1.0' }, capabilities: { experimentalApi: true } }, 25000);
    cxAppWrite(s, { jsonrpc: '2.0', method: 'initialized', params: {} });

    const base = { cwd: s.cwd, approvalPolicy: 'never', sandbox: 'danger-full-access' };
    const mdl = cxAppModel(s);
    if (mdl) base.model = mdl;
    let thRes = null;
    if (s.codexThread) {
      try {
        thRes = await cxAppReq(s, 'thread/resume', Object.assign({ threadId: s.codexThread }, base), 60000);
      } catch (e) {
        const emsg = String(e && e.message || e);
        if (!CX_THREAD_MISSING_RE.test(emsg)) {
          log('codex app-server resume echec (fil conserve)', s.id, s.codexThread, emsg);
          throw e;
        }
        log('codex app-server resume fallback', s.id, emsg);
        thRes = await cxAppReq(s, 'thread/start', base, 30000);
        s.cxResumeFallback = true;
      }
    } else {
      thRes = await cxAppReq(s, 'thread/start', base, 30000);
    }
    const tid = thRes && thRes.thread && thRes.thread.id;
    if (tid && s.codexThread !== tid) { s.codexThread = tid; saveOpen(); }
    s.cxAppReady = true;
  } catch (err) {
    if (s.cxApp === p) { s.cxApp = null; s.cxAppReady = false; s.cxTurnId = null; }
    if (s.proc === p) s.proc = null;
    if (s.cxLive === p) s.cxLive = null;
    if (s.cxAppWait) {
      for (const w of s.cxAppWait.values()) { if (w.tmo) clearTimeout(w.tmo); }
      s.cxAppWait.clear();
    }
    if (p) {
      try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* ferme */ }
      try { if (p.stdin) p.stdin.end(); } catch (e) { /* ferme */ }
      if (p.exitCode === null) killTree(p);
    }
    throw err;
  } finally {
    s.cxStarting = false;
  }
}

function cxAppCanSteer(s) {
  return !!(s && s.engine === 'codex' && !s.agy && !s.opencode && s.cxApp && s.cxApp.exitCode === null && s.cxAppReady && s.codexThread && s.cxBusy && s.cxTurnId);
}

async function cxAppSend(s, text, images) {
  if (!CODEX) { cxFinish(s, true, 'Codex n’est pas installe sur cette machine'); return; }
  if (!cxAppSupported) return cxSendExec(s, text, images);
  const acc = ((s.codexThread || s.cxPin) && s.cxAccount && cxGet(s.cxAccount)) || cxActive();
  s.account = acc.alias; if (!s.codexThread) s.cxAccount = acc.alias;
  s.cxTurn = (s.cxTurn || 0) + 1; s.cxTools = new Set(); s.cxStream = null;
  s.cxLast = ''; s.cxLastUsage = null; s.cxEnded = false; s.cxAborted = false; s.cxBusy = true; s.cxTurnId = null;
  s.cxTmp = s.cxTmp || [];
  log('codex app-server', s.id, s.cwd, s.cxAppReady ? 'chaud ' + s.codexThread : (s.codexThread ? 'resume ' + s.codexThread : 'nouveau'), 'compte', acc.alias);
  try {
    await cxAppEnsure(s, acc);
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/unrecognized|unknown.*app-server|invalid.*subcommand/i.test(msg)) {
      log('codex app-server indisponible -> repli exec', msg.slice(0, 160));
      cxAppSupported = false;
      s.cxBusy = false; s.cxApp = null; s.cxAppReady = false;
      return cxSendExec(s, text, images);
    }
    s.cxBusy = false; s.cxLive = null;
    if (!s.cxEnded) { s.cxEnded = true; cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : msg, s.cxAborted); }
    return;
  }
  try {
    let sendText = text;
    if (s.cxResumeFallback) {
      s.cxResumeFallback = false;
      sendText = cxAppFallbackText(s, text);
      if (sendText !== text) cxEmit(s, { type: 'kloni', subtype: 'notice', text: 'Codex : ancien fil introuvable, reprise dans un nouveau fil avec l’historique.' });
    }
    const input = cxAppBuildInput(sendText, images, s.cxTmp);
    const params = {
      threadId: s.codexThread,
      input,
      cwd: s.cwd,
      approvalPolicy: 'never',
      sandboxPolicy: { type: 'dangerFullAccess' },
    };
    const mdl = cxAppModel(s);
    if (mdl) params.model = mdl;
    const eff = cxAppEffort(s);
    if (eff) params.effort = eff;
    s.cxLive = s.cxApp;
    const r = await cxAppReq(s, 'turn/start', params, 30000);
    if (r && r.turn && r.turn.id && !s.cxTurnId) s.cxTurnId = r.turn.id;
  } catch (e) {
    cxAppCleanTmp(s);
    s.cxBusy = false; s.cxLive = null; s.cxTurnId = null;
    if (!s.cxEnded) { s.cxEnded = true; cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : String(e && e.message || e), s.cxAborted); }
    cxAppDrainQueue(s);
    broadcastList();
  }
}

async function cxAppSteer(s, text, images) {
  if (!cxAppCanSteer(s)) {
    if (!s.cxBusy) return cxAppSend(s, text, images);
    (s.queue = s.queue || []).push({ text, images: images || [], at: Date.now() });
    broadcastList();
    return;
  }
  s.cxTmp = s.cxTmp || [];
  const input = cxAppBuildInput(text, images, s.cxTmp);
  const tid = s.cxTurnId;
  log('codex steer', s.id, 'turn=' + tid);
  try {
    await cxAppReq(s, 'turn/steer', { threadId: s.codexThread, expectedTurnId: tid, input }, 15000);
  } catch (e) {
    log('codex steer echec -> reprise sure', s.id, String(e && e.message || e).slice(0, 160));
    if (!s.cxBusy) {
      // Le tour vient juste de se terminer : on lance un nouveau tour sans perdre le message
      cxAppSend(s, text, images);
    } else if (s.cxTurnId && s.cxTurnId !== tid) {
      // Un autre tour a pris le relais : 1 seul reessai
      try { await cxAppReq(s, 'turn/steer', { threadId: s.codexThread, expectedTurnId: s.cxTurnId, input }, 15000); return; } catch (e2) { /* file */ }
      (s.queue = s.queue || []).push({ text, images: images || [], at: Date.now() });
      broadcastList();
    } else {
      (s.queue = s.queue || []).push({ text, images: images || [], at: Date.now() });
      broadcastList();
    }
  }
}

function cxAppForceUnblock(s) {
  cxAppClearCancelTimer(s);
  cxAppFlushStream(s);
  cxAppCleanTmp(s);
  const p = s.cxApp || s.proc || s.cxLive;
  if (p) {
    try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* ferme */ }
    if (p.exitCode === null) killTree(p);
  }
  s.cxApp = null; s.cxAppReady = false; s.cxTurnId = null; s.cxBusy = false; s.cxStarting = false;
  s.proc = null; s.cxLive = null; s.cxAborted = false;
  if (s.cxAppWait) {
    const err = new Error('Interrompu.');
    for (const w of s.cxAppWait.values()) { if (w.tmo) clearTimeout(w.tmo); w.reject(err); }
    s.cxAppWait.clear();
  }
  if (!s.cxEnded || s.status === 'working' || s.status === 'starting') {
    s.cxEnded = true;
    cxFinish(s, false, 'Interrompu.', true);
  }
  cxAppDrainQueue(s);
  broadcastList();
}

function cxAppInterrupt(s) {
  s.cxAborted = true;
  cxAppClearCancelTimer(s);
  if (s.cxApp && s.cxApp.exitCode === null && s.cxAppReady && s.codexThread && s.cxTurnId) {
    const p = s.cxApp, turn = s.cxTurn;
    cxAppReq(s, 'turn/interrupt', { threadId: s.codexThread, turnId: s.cxTurnId }, 5000).catch(() => {});
    s.cxCancelTimer = setTimeout(() => {
      s.cxCancelTimer = null;
      if ((s.cxBusy || s.status === 'working') && s.cxApp === p && s.cxTurn === turn) cxAppForceUnblock(s);
    }, 4000);
    return;
  }
  if (s.cxApp && s.cxApp.exitCode === null) {
    const p = s.cxApp;
    killTree(p);
    try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* ferme */ }
    s.cxCancelTimer = setTimeout(() => {
      s.cxCancelTimer = null;
      if (s.cxBusy || s.status === 'working' || s.status === 'starting') cxAppForceUnblock(s);
    }, 1200);
    return;
  }
  // Processus deja mort ou absent alors que la session etait bloquee en working -> deblocage immediat
  if (s.cxBusy || s.status === 'working' || s.status === 'starting' || s.cxLive || s.proc) cxAppForceUnblock(s);
}
