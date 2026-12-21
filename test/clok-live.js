// Test unitaire du suivi live CLOK / CLOP (src/59-clok-live.js) :
// 1) dossier absent -> enabled:false ; 2) tick actif + tick fini + job CLOP ;
// 3) flux SSE lecture seule + mise a jour incrementale ; 4) rejet path traversal.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), { EventEmitter } = require('events');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-clok-'));
let ok = true;
const check = (name, cond, detail) => {
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : ' -> ' + JSON.stringify(detail)));
  if (!cond) ok = false;
};

function makeSandbox(envLogsDir) {
  const env = Object.assign({}, process.env);
  if (envLogsDir) env.CLOK_LOGS_DIR = envLogsDir; else delete env.CLOK_LOGS_DIR;
  const sb = {
    fs, path, os, Buffer, setInterval, clearInterval, Date, JSON, Math, RegExp, Set, Map, Promise, Number, String, Array, Object,
    process: Object.assign(Object.create(process), { env }),
    CONFIG: {},
    MAX_TOOL_RESULT: 8000,
    cxToolName: it => it.type === 'command_execution' ? 'Bash' : (it.type === 'mcp_tool_call' ? 'mcp__' + it.server + '__' + it.tool : it.type),
    cxToolInput: it => it.type === 'command_execution' ? { command: it.command || '' } : (it.arguments || {}),
    trimEvent: ev => ev,
  };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '59-clok-live.js'), 'utf8'), sb);
  return sb;
}

(async () => {
  // 1. Desactive si aucun dossier configure
  const sbOff = makeSandbox('');
  const rOff = await sbOff.clokListAsync(true);
  check('desactive sans CLOK_LOGS_DIR', rOff.ok === true && rOff.enabled === false && rOff.active.length === 0, rOff);

  // 2. Fixtures reelles (tick actif, tick fini, job CLOP actif)
  const ticks = path.join(tmp, 'ticks');
  const clops = path.join(tmp, 'clop_jobs');
  const tAct = path.join(ticks, '20261221T190500Z-act001');
  const tFin = path.join(ticks, '20261221T185747Z-fin002');
  fs.mkdirSync(tAct, { recursive: true });
  fs.mkdirSync(tFin, { recursive: true });
  fs.mkdirSync(clops, { recursive: true });

  fs.writeFileSync(path.join(tAct, 'meta.json'), JSON.stringify({
    tick_id: '20261221T190500Z-act001',
    started_at: new Date(Date.now() - 40000).toISOString(),
    thread_id: '1a299f679c8c09b3',
    mode: 'todo',
  }));
  fs.writeFileSync(path.join(tAct, 'prompt.md'),
    '### Thread recent\n- msg#1 id=1a299f679c8c09b3 date=Mon, 21 Dec 2026 from="Agent" <agent@example.com>\n  subject: Verification fax urgent [TKT:70136]\n');
  fs.writeFileSync(path.join(tAct, 'stream.jsonl'), [
    JSON.stringify({ type: 'thread.started', thread_id: 'th-1' }),
    JSON.stringify({ type: 'item.started', item: { id: 'i_wrap', type: 'tool_call', tool: 'exec' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: 'Verification du ticket en cours.\n<CLOV_REPLY>{"action":"reply","categorie":"CONFIG","resume":"Tout est pret","body":"שלום\\nהכל תקין"}</CLOV_REPLY>' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'echo hi', aggregated_output: 'hi', exit_code: 0 } }),
  ].join('\n') + '\n');

  fs.writeFileSync(path.join(tFin, 'meta.json'), JSON.stringify({
    tick_id: '20261221T185747Z-fin002',
    started_at: new Date(Date.now() - 300000).toISOString(),
    thread_id: '1a29900000000001',
    mode: 'todo',
    llm_duration_sec: 120,
    llm_exit_code: 0,
  }));
  fs.writeFileSync(path.join(tFin, 'stream.jsonl'), JSON.stringify({ type: 'turn.completed' }) + '\n');
  fs.writeFileSync(path.join(tFin, 'result.json'), JSON.stringify({
    is_error: false, duration_ms: 120000, num_turns: 12, _backend: 'codex', _model: 'gpt-6.3-astra',
    result: '<TICKET>{"thread_id":"1a29900000000001","summary":"Corrige et teste."}</TICKET>',
  }));

  fs.writeFileSync(path.join(clops, 'clop_16840.out'),
    "[CLOP] START job=16840 title='Audit nocturne' resolved_model=codex:gpt-6.3-astra\n===\n"
    + JSON.stringify({ type: 'item.completed', item: { id: 'c0', type: 'agent_message', text: 'Lecture des logs.' } }) + '\n');

  const sb = makeSandbox(tmp);
  const list = await sb.clokListAsync(true);
  check('active=2 (tick + clop), recent=1 (tick fini)', list.enabled && list.active.length === 2 && list.recent.length === 1, { a: list.active.length, r: list.recent.length });
  const tickAct = list.active.find(x => x.id === 'tick:20261221T190500Z-act001');
  const clopAct = list.active.find(x => x.id === 'clop:16840');
  check('sujet et expediteur extraits du prompt reel', tickAct && tickAct.title === 'Verification fax urgent [TKT:70136]' && tickAct.from.includes('agent@example.com'), tickAct);
  check('job CLOP actif reconnu avec modele', clopAct && clopAct.title === 'Audit nocturne' && clopAct.model === 'gpt-6.3-astra', clopAct);

  // 3. Flux SSE lecture seule
  const chunks = [];
  const req = new EventEmitter();
  let code = 0;
  const res = { writeHead(c) { code = c; }, write(s) { chunks.push(String(s)); }, end() {} };
  await sb.clokFeed(req, res, 'tick:20261221T190500Z-act001');
  req.emit('close');
  const raw = chunks.join('');
  check('flux SSE 200 avec contexte, message, outil et replay_end', code === 200 && raw.includes('Verification fax urgent') && raw.includes('Verification du ticket en cours.') && raw.includes('"name":"Bash"') && raw.includes('replay_end'), { code, len: raw.length });
  check('en-tete sans markdown brut (** ni backticks)', !raw.includes('**Verification fax urgent') && !raw.includes('Thread `'), raw.slice(0, 300));
  check('bruit wrapper tool_call exec filtre', !raw.includes('"name":"tool_call"'), raw);
  check('bloc CLOV_REPLY formate en markdown + citation RTL', raw.includes('### Réponse CLOV') && raw.includes('> שלום') && !raw.includes('<CLOV_REPLY>'), raw);
  check('action en cours extraite sur tick actif', tickAct && tickAct.currentAction === 'Bash : echo hi', tickAct);

  // 4. Securite path traversal refusee
  let badCode = 0;
  await sb.clokFeed(new EventEmitter(), { writeHead(c) { badCode = c; }, write() {}, end() {} }, 'tick:../../etc/passwd');
  check('path traversal refuse (400)', badCode === 400, badCode);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(ok ? 'TOUT OK' : 'ECHECS');
  process.exit(ok ? 0 : 1);
})().catch(e => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (x) { /* ignore */ }
  console.error(e);
  process.exit(1);
});
