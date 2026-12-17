'use strict';
// ---------- Suivi des sous-agents d'arriere-plan (17/12/2026) ----------
// Besoin : « que le principal puisse regarder le travail d'agent, lui donner des consignes, recevoir des infos ».
// Claude Code ecrit le journal de chaque sous-agent dans <PROJECTS_DIR>/<dossier>/<session>/subagents/agent-<id>.jsonl (+ .meta.json :
// description, toolUseId, finished). Ce fichier fait vite plusieurs Mo : on n'en lit jamais que la QUEUE (AG_TAIL octets).
// Servi de deux facons : outil MCP `agent_watch` pour le principal (/mcp-agents/<session>, meme cle que le MCP navigateur)
// et GET /api/agents pour le panneau de la page. Lecture seule. Pas d'`agent_nudge` : Claude Code n'offre aucun moyen d'ecrire
// dans un sous-agent depuis l'exterieur (SendMessage est un outil du principal lui-meme) ; la page passe par le principal.
const AG_TAIL = 400000, AG_SILENCE_MS = 5 * 60000;
const agShort = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; };
// Queue d'un fichier en texte ; la 1re ligne est abandonnee si on a coupe au milieu
function agReadTail(file, max) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch (e) { return { text: '', cut: false, size: 0 }; }
  try {
    const size = fs.fstatSync(fd).size, n = Math.min(size, max), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, size - n);
    let text = b.toString('utf8');
    if (size > n) { const i = text.indexOf('\n'); text = i < 0 ? '' : text.slice(i + 1); }
    return { text, cut: size > n, size };
  } finally { fs.closeSync(fd); }
}
// Journal (texte JSONL) -> resume. Lignes illisibles (tronquees, vides) ignorees.
function agParseJournal(text) {
  const out = { tools: 0, rows: [], written: [], pending: [], firstTs: '', lastTs: '' };
  const open = new Map();
  for (const l of String(text || '').split('\n')) {
    if (!l.trim()) continue;
    let o; try { o = JSON.parse(l); } catch (e) { continue; }
    if (!o || typeof o !== 'object') continue;
    if (o.timestamp) { out.firstTs = out.firstTs || o.timestamp; out.lastTs = o.timestamp; }
    const m = o.message, c = m && Array.isArray(m.content) ? m.content : null;
    if (!c) continue;
    for (const b of c) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'tool_use') {
        out.tools++; const i = b.input || {};
        if ((b.name === 'Write' || b.name === 'Edit') && i.file_path && !out.written.includes(i.file_path)) out.written.push(i.file_path);
        const what = agShort(i.command || i.file_path || i.pattern || i.query || i.description || i.message || JSON.stringify(i), 160);
        out.rows.push({ k: 'tool', name: b.name || '?', text: what, ts: o.timestamp || '' });
        if (b.id) open.set(b.id, { name: b.name || '?', text: what, bg: !!i.run_in_background, ts: o.timestamp || '' });
      } else if (b.type === 'tool_result' && b.tool_use_id) open.delete(b.tool_use_id);
      else if (b.type === 'text' && m.role === 'assistant' && String(b.text || '').trim()) out.rows.push({ k: 'text', text: agShort(b.text, 260), ts: o.timestamp || '' });
    }
  }
  out.pending = [...open.values()]; // outils lances sans resultat (dans la fenetre lue) : en cours, ou fond
  return out;
}
function agDir(s) {
  if (!s || !s.claudeSession || !s.cwd) return '';
  return path.join(PROJECTS_DIR, slugOf(s.cwd), String(s.claudeSession).replace(/[^\w-]/g, ''), 'subagents');
}
// Lit les statuts finaux (<task-notification>) dans la queue du journal PARENT :
// Claude Code n'ecrit pas toujours finished:true dans .meta.json lors d'un TaskStop (il ecrit <status>killed</status> dans le parent).
const AG_PARENT_TAIL = 2000000;
function agParentStatuses(s) {
  const map = new Map();
  if (!s || !s.claudeSession || !s.cwd) return map;
  const pf = path.join(PROJECTS_DIR, slugOf(s.cwd), String(s.claudeSession).replace(/[^\w-]/g, '') + '.jsonl');
  const text = agReadTail(pf, AG_PARENT_TAIL).text;
  if (!text) return map;
  const rx = /<task-notification>([\s\S]*?)<\/task-notification>/g;
  let m;
  while ((m = rx.exec(text)) !== null) {
    const blk = m[1];
    const g = k => { const x = blk.match(new RegExp('<' + k + '>([^<]*)<\\/' + k + '>')); return x ? x[1].trim() : ''; };
    const st = g('status'); if (!st) continue;
    const tid = g('task-id'), tuid = g('tool-use-id');
    if (tid) map.set(tid, st);
    if (tuid) map.set(tuid, st);
  }
  return map;
}
// Liste des sous-agents de la session : [{ id, desc, type, toolUseId, finished, stopped, failed, done, ageS, size }] du plus recent au plus ancien
function agList(s) {
  const d = agDir(s); let names = []; try { names = fs.readdirSync(d); } catch (e) { return []; }
  const pstMap = agParentStatuses(s);
  const out = [];
  for (const f of names) {
    const m = /^agent-([\w-]+)\.jsonl$/.exec(f); if (!m) continue;
    let st; try { st = fs.statSync(path.join(d, f)); } catch (e) { continue; }
    let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(d, 'agent-' + m[1] + '.meta.json'), 'utf8')); } catch (e) { /* pas encore ecrit */ }
    const pst = pstMap.get(m[1]) || (meta.toolUseId ? pstMap.get(meta.toolUseId) : '') || '';
    const stopped = !!meta.stoppedByUser || pst === 'killed' || pst === 'stopped';
    const failed = !stopped && pst === 'failed';
    const finished = !stopped && !failed && (!!meta.finished || pst === 'completed');
    const done = finished || stopped || failed;
    out.push({ id: m[1], desc: meta.description || '', type: meta.agentType || '', toolUseId: meta.toolUseId || '', finished, stopped, failed, done, ageS: Math.max(0, Math.round((Date.now() - st.mtimeMs) / 1000)), size: st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs || st.ctimeMs });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}
// Detail d'un agent (id exact, prefixe, ou toolUseId) : { agent, tools, rows, written, pending, silent, cut }
function agDetail(s, key, n) {
  key = String(key || ''); const l = agList(s);
  const a = key && (l.find(x => x.id === key || x.toolUseId === key) || l.find(x => x.id.startsWith(key)));
  if (!a) return null;
  const r = agReadTail(path.join(agDir(s), 'agent-' + a.id + '.jsonl'), AG_TAIL), p = agParseJournal(r.text);
  return { agent: a, tools: p.tools, cut: r.cut, rows: p.rows.slice(-Math.max(1, Math.min(n || 12, 40))), written: p.written.slice(-10), pending: p.pending.slice(-5), silent: !a.done && a.ageS * 1000 > AG_SILENCE_MS };
}
const agAge = sec => sec < 90 ? sec + ' s' : sec < 5400 ? Math.round(sec / 60) + ' min' : (sec / 3600).toFixed(1) + ' h';
// Texte court pour le modele (quelques dizaines de lignes)
function agReport(s, key, n) {
  if (!key) {
    const l = agList(s); if (!l.length) return 'Aucun sous-agent dans cette session.';
    const lbl = a => a.stopped ? 'arrete ' : a.failed ? 'echec  ' : a.finished ? 'fini   ' : a.ageS * 1000 > AG_SILENCE_MS ? 'SILENCE ' : 'vivant ';
    return l.slice(0, 15).map(a => lbl(a) + a.id + '  ' + agShort(a.desc || a.type || '?', 50) + '  derniere ecriture il y a ' + agAge(a.ageS)).join('\n') + (l.length > 15 ? '\n(' + (l.length - 15) + ' plus anciens non listes)' : '') + '\nDetail : agent_watch {agent:"<id>"}';
  }
  const d = agDetail(s, key, n); if (!d) return 'Agent introuvable : ' + key;
  const a = d.agent, head = a.stopped ? 'ARRETE' : a.failed ? 'ECHEC' : a.finished ? 'FINI' : d.silent ? 'POSSIBLEMENT BLOQUE : aucune ecriture depuis ' + agAge(a.ageS) : 'vivant';
  const L = [head + ' - ' + a.id + ' - ' + agShort(a.desc || a.type, 80),
    'derniere ecriture il y a ' + agAge(a.ageS) + ' ; appels d\'outils ' + (d.cut ? '>= ' : '') + d.tools + (d.cut ? ' (fenetre lue)' : '')];
  if (d.written.length) L.push('fichiers ecrits : ' + d.written.join(', '));
  if (d.pending.length) L.push('sans resultat : ' + d.pending.map(x => x.name + (x.bg ? '(fond)' : '') + ' ' + agShort(x.text, 80)).join(' | '));
  L.push('--- derniers evenements ---');
  for (const r of d.rows) L.push((r.k === 'tool' ? r.name + ' ' : 'DIT ') + r.text);
  return L.join('\n');
}
const AGENT_TOOLS = [{ name: 'agent_watch', description: 'Watch the background sub-agents of this session (read-only). Without arguments: list with state (fini / arrete / echec / vivant / SILENCE = no write for 5 min), age of the last write. With agent (id from the list, or its tool_use id): tool-call count, files written, tool calls with no result yet, last events and texts. Short output. To give an order to a running agent, use SendMessage {to: agent id}; to stop it, TaskStop.',
  inputSchema: { type: 'object', properties: { agent: { type: 'string', description: 'Agent id (or prefix) from the list; omit to list all.' }, events: { type: 'integer', minimum: 1, maximum: 40, description: 'Number of last events (default 12).' } } } }];
function agCall(s, name, inp) {
  if (name !== 'agent_watch') return { content: [{ type: 'text', text: 'Outil inconnu : ' + name }], isError: true };
  return { content: [{ type: 'text', text: agReport(s, inp && inp.agent, inp && inp.events) }] };
}
// MCP du principal : toujours branche aux sessions Claude (meme cle HMAC que le MCP navigateur)
function agClaudeArgs(s) {
  const dir = path.join(DATA_DIR, 'mcp-agents'), f = path.join(dir, String(s.id).replace(/[^\w-]/g, '_') + '.json');
  const body = JSON.stringify({ mcpServers: { agents: { type: 'http', url: 'http://127.0.0.1:' + PORT + '/mcp-agents/' + encodeURIComponent(s.id), headers: { Authorization: 'Bearer ' + extMcpKey(s) } } } });
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, body, { mode: 0o600 }); fs.chmodSync(f, 0o600); } catch (e) { log('mcp agents', e.message); return []; }
  return ['--mcp-config', f];
}
