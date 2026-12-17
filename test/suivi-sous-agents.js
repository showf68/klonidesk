// Test du suivi des sous-agents (src/57-suivi-sous-agents.js). Usage : node test/suivi-sous-agents.js
// Journaux de fixture fabriques dans un dossier temporaire (aucun contenu reel). Temoins : ligne tronquee, journal vide,
// agent fini, silence > 5 min, journal de plusieurs Mo (jamais lu en entier), session sans sous-agent.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-ag-'));
const cwd = '/work/projet', sess = '11111111-2222-3333-4444-555555555555';
const slug = cwd.replace(/[:\\/._ ]/g, '-');
const dir = path.join(tmp, slug, sess, 'subagents'); fs.mkdirSync(dir, { recursive: true });
const ctx = { require, process, Buffer, console, JSON, Object, Array, String, Date, Math, Set, Map, fs, path, PROJECTS_DIR: tmp, DATA_DIR: tmp, PORT: 1,
  slugOf: c => c.replace(/[:\\/._ ]/g, '-'), log() {}, extMcpKey: () => 'k' };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '57-suivi-sous-agents.js'), 'utf8') + '\n;this.X = { agParseJournal, agList, agDetail, agReport, agCall, agReadTail, AGENT_TOOLS };', ctx);
const X = ctx.X; let ok = true;
const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };

const use = (id, name, input, ts) => JSON.stringify({ timestamp: ts, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const res = (id, ts) => JSON.stringify({ timestamp: ts, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const say = (t, ts) => JSON.stringify({ timestamp: ts, message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const put = (id, lines, meta, ageS) => {
  const f = path.join(dir, 'agent-' + id + '.jsonl'); fs.writeFileSync(f, lines);
  if (meta) fs.writeFileSync(path.join(dir, 'agent-' + id + '.meta.json'), JSON.stringify(meta));
  const t = (Date.now() - ageS * 1000) / 1000; fs.utimesSync(f, t, t);
};
const T = '2026-01-01T10:00:00.000Z';
// 1. vivant, recent, ligne finale tronquee, un outil sans resultat, un fichier ecrit
put('aaa111', [use('t1', 'Read', { file_path: '/x/a.php' }, T), res('t1', T), use('t2', 'Write', { file_path: '/x/b.php', content: 'z' }, T), res('t2', T), say('Je continue', T),
  use('t3', 'Bash', { command: 'sleep 100', run_in_background: true }, T), '{"timestamp":"2026-01-01T10:00:01.000Z","message":{"role":"assis'].join('\n'),
  { description: 'Audit un', agentType: 'general-purpose', toolUseId: 'toolu_A', finished: false }, 20);
// 2. journal vide, sans meta
put('bbb222', '', null, 5);
// 3. fini
put('ccc333', [use('t1', 'Grep', { pattern: 'foo' }, T), res('t1', T), say('Termine', T)].join('\n'), { description: 'Audit trois', finished: true }, 4000);
// 4. silence > 5 min, pas fini
put('ddd444', [use('t1', 'Bash', { command: 'make' }, T)].join('\n'), { description: 'Audit quatre', finished: false }, 600);
// 5. gros journal (3 Mo) : seule la queue est lue
const big = []; for (let i = 0; i < 20000; i++) big.push(use('b' + i, 'Read', { file_path: '/x/' + i }, T) + ' '.repeat(100)); put('eee555', big.join('\n'), { description: 'Gros', finished: false }, 10);
// 6. agent arrete via TaskStop (meta sans finished:true, mais <task-notification><status>killed</status> dans le journal parent), silence > 5 min
put('fff666', [use('t1', 'Bash', { command: 'sleep 999' }, T)].join('\n'), { description: 'Arrete TaskStop', toolUseId: 'toolu_F' }, 900);
// 7. agent arrete par l'utilisateur (stoppedByUser:true dans .meta.json), silence > 5 min
put('ggg777', [use('t1', 'Read', { file_path: '/x/y' }, T)].join('\n'), { description: 'Arrete user', stoppedByUser: true }, 900);
// 8. agent en echec (<status>failed</status> dans le journal parent), silence > 5 min
put('hhh888', [use('t1', 'Bash', { command: 'false' }, T)].join('\n'), { description: 'Echec', toolUseId: 'toolu_H' }, 900);
// Journal parent avec les notifications TaskStop / failed (exact format Claude Code)
fs.writeFileSync(path.join(tmp, slug, sess + '.jsonl'), [
  JSON.stringify({ type: 'queue-operation', operation: 'remove', content: '<task-notification>\n<task-id>fff666</task-id>\n<tool-use-id>toolu_F</tool-use-id>\n<status>killed</status>\n<summary>Agent stopped</summary>\n</task-notification>' }),
  JSON.stringify({ type: 'queue-operation', operation: 'remove', content: '<task-notification>\n<task-id>hhh888</task-id>\n<tool-use-id>toolu_H</tool-use-id>\n<status>failed</status>\n<summary>Agent failed</summary>\n</task-notification>' }),
].join('\n'));

const s = { id: 's1', cwd, claudeSession: sess };
const l = X.agList(s);
check('liste : 8 agents, le plus recent d\'abord', l.length === 8 && l[0].id === 'bbb222', l.map(x => x.id));
const a1 = X.agDetail(s, 'aaa111', 12);
check('ligne tronquee ignoree, 3 outils comptes', a1 && a1.tools === 3, a1 && a1.tools);
check('fichier ecrit releve', a1.written.length === 1 && a1.written[0] === '/x/b.php', a1.written);
check('outil sans resultat = Bash(fond)', a1.pending.length === 1 && a1.pending[0].name === 'Bash' && a1.pending[0].bg, a1.pending);
check('agent recent : pas de silence', a1.silent === false, a1.silent);
check('retrouve par toolUseId et par prefixe', X.agDetail(s, 'toolu_A').agent.id === 'aaa111' && X.agDetail(s, 'aaa1').agent.id === 'aaa111', 0);
const a2 = X.agDetail(s, 'bbb222');
check('journal vide : 0 outil, pas d\'erreur', a2 && a2.tools === 0 && a2.rows.length === 0 && !a2.silent, a2);
const a3 = X.agDetail(s, 'ccc333');
check('agent fini : jamais « silence »', a3.agent.finished && !a3.silent, a3.silent);
check('rapport agent fini', /^FINI/.test(X.agReport(s, 'ccc333')), X.agReport(s, 'ccc333'));
const a4 = X.agDetail(s, 'ddd444');
check('silence > 5 min detecte', a4.silent === true, a4.silent);
check('rapport : POSSIBLEMENT BLOQUE', /^POSSIBLEMENT BLOQUE/.test(X.agReport(s, 'ddd444')), X.agReport(s, 'ddd444').split('\n')[0]);
const a5 = X.agDetail(s, 'eee555', 40);
const bytes = X.agReadTail(path.join(dir, 'agent-eee555.jsonl'), 400000);
check('gros journal : fenetre plafonnee', a5.cut && bytes.text.length <= 400000 && fs.statSync(path.join(dir, 'agent-eee555.jsonl')).size > 2000000 && a5.rows.length === 40, [a5.cut, bytes.text.length, a5.rows.length]);
check('liste texte : etats', /fini +ccc333/.test(X.agReport(s)) && /SILENCE +ddd444/.test(X.agReport(s)) && /vivant +aaa111/.test(X.agReport(s)) && /arrete +fff666/.test(X.agReport(s)) && /arrete +ggg777/.test(X.agReport(s)) && /echec +hhh888/.test(X.agReport(s)), X.agReport(s));
const a6 = X.agDetail(s, 'fff666'), a7 = X.agDetail(s, 'ggg777'), a8 = X.agDetail(s, 'hhh888');
check('TaskStop (killed dans parent) : arrete, jamais SILENCE', a6 && a6.agent.stopped && a6.agent.done && !a6.silent && /^ARRETE/.test(X.agReport(s, 'fff666')), [a6 && a6.agent, a6 && a6.silent]);
check('stoppedByUser dans meta : arrete, jamais SILENCE', a7 && a7.agent.stopped && a7.agent.done && !a7.silent && /^ARRETE/.test(X.agReport(s, 'ggg777')), [a7 && a7.agent, a7 && a7.silent]);
check('echec (failed dans parent) : echec, jamais SILENCE', a8 && a8.agent.failed && a8.agent.done && !a8.silent && /^ECHEC/.test(X.agReport(s, 'hhh888')), [a8 && a8.agent, a8 && a8.silent]);
check('agent inconnu', /introuvable/.test(X.agReport(s, 'zzz')), 0);
check('session sans sous-agent', X.agReport({ id: 's2', cwd, claudeSession: 'autre' }) === 'Aucun sous-agent dans cette session.', 0);
check('session sans id Claude : pas de plantage', X.agList({ id: 's3', cwd }).length === 0, 0);
check('traversee de chemin refusee', X.agList({ id: 's4', cwd, claudeSession: '../../..' }).length === 0, 0);
check('outil MCP : un seul, agent_watch', X.AGENT_TOOLS.length === 1 && X.AGENT_TOOLS[0].name === 'agent_watch' && X.agCall(s, 'agent_watch', {}).content[0].text.split('\n').length < 20, 0);
check('outil MCP inconnu = erreur', X.agCall(s, 'autre', {}).isError === true, 0);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(ok ? 'TOUT OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
