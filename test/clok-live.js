// Test unitaire du suivi live CLOK / CLOP + decisions AMP (src/59-clok-live.js) :
// 1) dossier absent -> enabled:false ; 2) tick actif + tick fini + job CLOP ;
// 3) flux SSE lecture seule + clok_header (fil + prompt complet) + CLOV_REPLY + filtre bruit ;
// 4) rejet path traversal ; 5) cycle AMP complet (list, decide, revert, validation).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), http = require('http'), { EventEmitter } = require('events');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-clok-'));
let ok = true;
const check = (name, cond, detail) => {
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : ' -> ' + JSON.stringify(detail)));
  if (!cond) ok = false;
};

function makeSandbox(envLogsDir, extraCfg) {
  const env = Object.assign({}, process.env);
  if (envLogsDir) env.CLOK_LOGS_DIR = envLogsDir; else delete env.CLOK_LOGS_DIR;
  delete env.CLOK_AMP_LIST_CMD;
  delete env.CLOK_AMP_POST_URL;
  const sb = {
    fs, path, os, Buffer, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, Date, JSON, Math, RegExp, Set, Map, Promise, Number, String, Array, Object, require,
    process: Object.assign(Object.create(process), { env }),
    CONFIG: Object.assign({}, extraCfg || {}),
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
  const aOff = await sbOff.clokAmpListAsync(true);
  check('AMP desactive sans clokAmpListCmd', aOff.ok === true && aOff.enabled === false && aOff.pending.length === 0, aOff);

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
    '# Prompt complet\n### Thread recent\n- msg#1 id=1a299f679c8c09b3 date=Mon, 21 Dec 2026 from="אברהם יצחק" <agent@example.com>\n  subject: Verification fax urgent [TKT:70136]\n  body: Bonjour, merci de verifier le fax 70136.\n');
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
  fs.writeFileSync(path.join(tFin, 'stream.jsonl'), JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1000000, cached_input_tokens: 800000, output_tokens: 10000 } }) + '\n');
  fs.writeFileSync(path.join(tFin, 'result.json'), JSON.stringify({
    is_error: false, duration_ms: 120000, num_turns: 12, _backend: 'codex', _model: 'gpt-6.3-astra',
    result: '<TICKET>{"thread_id":"1a29900000000001","summary":"Corrige et teste."}</TICKET>',
  }));

  fs.writeFileSync(path.join(clops, 'clop_16840.out'),
    "[CLOP] START job=16840 title='Audit nocturne' resolved_model=codex:gpt-6.3-astra\n===\n"
    + JSON.stringify({ type: 'item.completed', item: { id: 'c0', type: 'agent_message', text: 'Lecture des logs.' } }) + '\n');

  fs.writeFileSync(path.join(tmp, 'orchestrator.log'),
    '[2026-12-21T19:05:01Z] [INFO] spawn LLM (CODEX gpt-6.3-astra/medium) tick=20261221T190500Z-act001 thread=1a299f679c8c09b3\n');

  const sb = makeSandbox(tmp);
  const list = await sb.clokListAsync(true);
  check('active=2 (tick + clop), recent=1 (tick fini)', list.enabled && list.active.length === 2 && list.recent.length === 1, { a: list.active.length, r: list.recent.length });
  const tickAct = list.active.find(x => x.id === 'tick:20261221T190500Z-act001');
  const clopAct = list.active.find(x => x.id === 'clop:16840');
  check('sujet, expediteur et modele reel (Astra) extraits sur tick actif', tickAct && tickAct.title === 'Verification fax urgent [TKT:70136]' && tickAct.from.includes('agent@example.com') && tickAct.model === 'gpt-6.3-astra', tickAct);
  check('job CLOP actif reconnu avec modele', clopAct && clopAct.title === 'Audit nocturne' && clopAct.model === 'gpt-6.3-astra', clopAct);
  check('action en cours extraite sur tick actif', tickAct && tickAct.currentAction === 'Bash : echo hi', tickAct);

  // 2bis. Travail Claude fini : ligne « result » avec is_error AVANT type (15 « actives » fantomes le 23/12)
  const finClop = (id, o) => fs.writeFileSync(path.join(clops, 'clop_' + id + '.out'), "[CLOP] START job=" + id + " title='Fini' resolved_model=claude-opus-5-6\n===\n" + JSON.stringify(o) + '\n');
  finClop(16841, { stop_reason: 'end_turn', is_error: false, subtype: 'success', result: 'ACTION: NON', type: 'result', duration_ms: 3483 });
  finClop(16842, { is_error: true, result: 'quota', type: 'result' });
  finClop(16843, { type: 'result', is_error: false, result: 'x'.repeat(40000) });
  finClop(16844, { is_error: false, result: 'y'.repeat(40000), type: 'result' });
  const l2 = await sb.clokListAsync(true);
  const st = id => (l2.active.concat(l2.recent).find(x => x.id === 'clop:' + id) || {}).status;
  check('CLOP Claude fini : done / error, jamais actif', l2.active.length === 2 && st(16841) === 'done' && st(16842) === 'error' && st(16844) === 'done', { a: l2.active.map(x => x.id), s: [16841, 16842, 16843, 16844].map(st) });
  for (const id of [16841, 16842, 16843, 16844]) fs.unlinkSync(path.join(clops, 'clop_' + id + '.out'));

  // 2ter. CLOK sur Claude : le modele arrive apres ~7 Ko de crochets, le journal dit « (CLAUDE) » sans modele
  const tCl = path.join(ticks, '20261221T190600Z-cla003'), tNu = path.join(ticks, '20261221T190700Z-cla004');
  for (const [d, th] of [[tCl, 'a'], [tNu, 'b']]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ started_at: new Date().toISOString(), thread_id: th })); }
  fs.writeFileSync(path.join(tCl, 'stream.jsonl'), JSON.stringify({ type: 'system', subtype: 'hook_started', x: 'z'.repeat(7000) }) + '\n' + JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-opus-5-6' }) + '\n');
  fs.appendFileSync(path.join(tmp, 'orchestrator.log'), '[2026-12-21T19:06:01Z] [INFO] spawn LLM (CLAUDE) tick=20261221T190600Z-cla003 thread=a\n');
  const l3 = (await sb.clokListAsync(true)).active, e3 = id => { const x = l3.find(y => y.id === 'tick:' + id) || {}; return x.engine + '/' + x.model; };
  check('CLOK sur Claude : jamais affiche Codex', e3('20261221T190600Z-cla003') === 'claude/claude-opus-5-6' && e3('20261221T190700Z-cla004') === 'claude/' && /^codex/.test(e3('20261221T190500Z-act001')), l3.map(x => [x.id, x.engine, x.model]));
  fs.rmSync(tCl, { recursive: true }); fs.rmSync(tNu, { recursive: true });

  // 2quater. CLOK sur Antigravity : le journal ecrit « (ANTIGRAVITY main model=gemini-4-neon-medium) » (24/12 : s'affichait « Claude »)
  const tAg = path.join(ticks, '20261221T190800Z-agy005');
  fs.mkdirSync(tAg, { recursive: true });
  fs.writeFileSync(path.join(tAg, 'meta.json'), JSON.stringify({ started_at: new Date().toISOString(), thread_id: 'c' }));
  fs.writeFileSync(path.join(tAg, 'stream.jsonl'), JSON.stringify({ type: 'text', text: 'ok' }) + '\n');
  fs.appendFileSync(path.join(tmp, 'orchestrator.log'), '[2026-12-21T19:08:01Z] [INFO] spawn LLM (ANTIGRAVITY main model=gemini-4-neon-medium) tick=20261221T190800Z-agy005 thread=c\n');
  const l4 = (await sb.clokListAsync(true)).active, e4 = id => { const x = l4.find(y => y.id === 'tick:' + id) || {}; return x.engine + '/' + x.model; };
  check('CLOK sur Antigravity : affiche google/gemini-4-neon-medium, jamais Claude', e4('20261221T190800Z-agy005') === 'google/gemini-4-neon-medium', l4.map(x => [x.id, x.engine, x.model]));
  fs.rmSync(tAg, { recursive: true });

  // 3. Flux SSE lecture seule + clok_header
  const chunks = [];
  const req = new EventEmitter();
  let code = 0;
  const res = { writeHead(c) { code = c; }, write(s) { chunks.push(String(s)); }, end() {} };
  await sb.clokFeed(req, res, 'tick:20261221T190500Z-act001');
  req.emit('close');
  const raw = chunks.join('');
  const firstData = chunks.map(c => c.replace(/^data:\s*/, '').trim()).find(Boolean);
  const hdr = JSON.parse(firstData || '{}');
  check('clok_header structure avec fromName/fromEmail, messages et promptText',
    hdr.subtype === 'clok_header' && hdr.fromName === 'אברהם יצחק' && hdr.fromEmail === 'agent@example.com'
    && Array.isArray(hdr.messages) && hdr.messages.length === 1 && hdr.messages[0].body.includes('70136')
    && hdr.promptText.includes('# Prompt complet'), hdr);
  check('flux SSE 200 avec message, outil et replay_end', code === 200 && raw.includes('Verification du ticket en cours.') && raw.includes('"name":"Bash"') && raw.includes('replay_end'), { code, len: raw.length });
  check('bruit wrapper tool_call exec filtre', !raw.includes('"name":"tool_call"'), raw);
  check('bloc CLOV_REPLY formate en markdown + citation RTL', raw.includes('### Réponse CLOV') && raw.includes('> שלום') && !raw.includes('<CLOV_REPLY>'), raw);

  // 4. Securite path traversal refusee
  let badCode = 0;
  await sb.clokFeed(new EventEmitter(), { writeHead(c) { badCode = c; }, write() {}, end() {} }, 'tick:../../etc/passwd');
  check('path traversal refuse (400)', badCode === 400, badCode);

  // 5. Cycle AMP complet (mock commande list + serveur HTTP local)
  const ampScript = path.join(tmp, 'amp_list.js');
  fs.writeFileSync(ampScript, 'console.log(JSON.stringify({ok:true,pending:[{id:42,token:"11111111-2222-4333-8444-555555555555",threadId:"th42",agentEmail:"a@b.c",subject:"Test AMP",summary:"Res",question:"Go ?",options:[{key:"go_dev",label:"GO",recommended:true}]}],recentResolved:[]}));\n');
  const posted = [];
  const srv = http.createServer((rq, rs) => {
    const bufs = [];
    rq.on('data', c => bufs.push(c));
    rq.on('end', () => {
      posted.push(Buffer.concat(bufs).toString('utf8'));
      rs.writeHead(200, { 'Content-Type': 'application/json' });
      rs.end(JSON.stringify({ ok: true, message: 'Decision enregistree' }));
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const sbAmp = makeSandbox(tmp, {
    clokAmpListCmd: process.execPath + ' ' + ampScript,
    clokAmpPostUrl: 'http://127.0.0.1:' + port + '/decision',
  });
  const claudeAccs = [{ account: 'cl-coupe', room: true, load: 20 }, { account: 'cl2', room: true, load: 40 }, { account: 'cl1', room: true, load: 88 }];
  let accs = claudeAccs, cuts = {};
  sbAmp.taskAccountsForSpec = spec => spec.key === 'helium' ? [{ account: 'gg1', room: true, load: 12 }] : accs;
  sbAmp.accActive = () => ({ alias: 'cl1' });
  sbAmp.claudeCutAt = alias => cuts[alias] || 0;
  const ampList = await sbAmp.clokAmpListAsync(true);
  check('AMP list lit les decisions en attente', ampList.ok && ampList.enabled && ampList.canSubmit && ampList.pending.length === 1 && ampList.pending[0].id === 42, ampList);
  const pickIs = (name, model, account) => { const b = sbAmp.clokPickAmpLaunch(); check(name, b && b.model === model && b.account === account && b.engine === (model === 'sonnet' ? '' : 'agy'), b); };
  check('AMP list porte ce choix', ampList.bestLaunch && ampList.bestLaunch.model === 'sonnet' && ampList.bestLaunch.account === 'cl1', ampList.bestLaunch);
  pickIs('AMP : Claude par defaut, compte actif, meme si Google est plus libre', 'sonnet', 'cl1');
  accs = claudeAccs.map(a => a.account === 'cl1' ? Object.assign({}, a, { room: false, load: 100 }) : a); cuts = { 'cl-coupe': Date.now() - 3600e3 };
  pickIs('AMP : compte actif plein -> autre compte Claude, jamais celui dont l’abonnement est refuse', 'sonnet', 'cl2');
  accs = [claudeAccs[0], { account: 'cl1', room: false, load: 94 }];
  pickIs('AMP : compte Claude a 94 % (deja « plein » pour les taches) -> reste sur Claude', 'sonnet', 'cl1');
  sbAmp.taskIsCooled = () => true;
  pickIs('AMP : compte Claude qui vient de refuser -> Google en secours', 'gemini-helium-medium', 'gg1');
  delete sbAmp.taskIsCooled;
  accs = [claudeAccs[0], { account: 'cl1', room: false, load: 100 }];
  pickIs('AMP : aucun compte Claude ne peut repondre -> Google en secours', 'gemini-helium-medium', 'gg1');
  cuts = { 'cl-coupe': Date.now() - 8 * 86400e3 };
  pickIs('AMP : refus de plus de 7 jours -> le compte est reessaye', 'sonnet', 'cl-coupe');
  const badDec = await sbAmp.clokAmpDecide({ token: '../bad', choice: 'go_dev' });
  check('AMP decide rejette token invalide', badDec.ok === false && badDec.code === 400, badDec);
  const dec = await sbAmp.clokAmpDecide({ token: '11111111-2222-4333-8444-555555555555', choice: 'go_dev', comment: 'ok fonce' });
  const rev = await sbAmp.clokAmpRevert({ token: '11111111-2222-4333-8444-555555555555' });
  srv.close();
  check('AMP decide + revert envoient le form exact', dec.ok && rev.ok && posted[0] === 'token=11111111-2222-4333-8444-555555555555&choice=go_dev&comment=ok+fonce' && posted[1] === 'token=11111111-2222-4333-8444-555555555555&revert=1', { dec, rev, posted });

  // 6. Notifications push serveur sur nouvel AMP (jamais de spam au 1er tick)
  const pushed = [], fcmed = [];
  sbAmp.pushSubs = [{ endpoint: 'https://example.test/push' }];
  sbAmp.pushSend = async m => { pushed.push(m); };
  sbAmp.fcmSend = async m => { fcmed.push(m); };
  await sbAmp.clokAmpPollNotify(); // 1er boot -> memorise sans notifier
  check('AMP push ne spamme pas au demarrage', pushed.length === 0 && fcmed.length === 0, { pushed, fcmed });
  fs.writeFileSync(ampScript, 'console.log(JSON.stringify({ok:true,pending:[{id:42,token:"11111111-2222-4333-8444-555555555555",subject:"Ancien"},{id:43,token:"22222222-2222-4333-8444-555555555555",subject:"Nouvel AMP urgent"}],recentResolved:[]}));\n');
  await sbAmp.clokAmpPollNotify(); // 2e tick -> notifie uniquement #43
  check('AMP push notifie uniquement le nouvel AMP (Web Push + FCM)', pushed.length === 1 && pushed[0].id === 'amp:22222222-2222-4333-8444-555555555555' && fcmed.length === 1 && fcmed[0].title.includes('CLOK'), { pushed, fcmed });

  // 7. Arret propre d'un tick actif (/api/clok/stop) + validation stricte
  const stopScript = path.join(tmp, 'stop_mock.js');
  fs.writeFileSync(stopScript, 'console.log(JSON.stringify({ok:true,got:process.argv.slice(2)}));\n');
  const sbStop = makeSandbox(tmp, { clokStopCmd: process.execPath + ' ' + stopScript });
  const badStop = await sbStop.clokStopRun({ id: 'tick:../bad', threadId: 'th1' });
  check('clokStopRun rejette identifiant invalide', badStop.ok === false && badStop.code === 400, badStop);
  const okStop = await sbStop.clokStopRun({ id: 'tick:20261221T190500Z-act001', threadId: '1a299f679c8c09b3' });
  check('clokStopRun passe id et threadId proprement', okStop.ok === true && okStop.got[0] === 'tick:20261221T190500Z-act001' && okStop.got[1] === '1a299f679c8c09b3', okStop);

  // 8. Calcul des couts CLOK + ventilation par role (CLOK, CLOP, Rep. prep., CLON, CLOV)
  const clopDir = path.join(tmp, 'clop_jobs');
  fs.mkdirSync(clopDir, { recursive: true });
  const mkClop = (id, title, wt) => fs.writeFileSync(path.join(clopDir, 'clop_' + id + '.out'),
    "[CLOP] START job=" + id + " title='" + title + "' resolved_model=codex:gpt-6.3-astra wt=" + wt + "\n"
    + JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 100000, cached_input_tokens: 80000, output_tokens: 1000 } }) + "\n");
  mkClop(101, 'CLOV - reponse client 1a29', '/tmp/clop/wt-clov-1a29');
  mkClop(102, 'Suivi dossier', '/tmp/clop/wt-clop_clon_2577');
  mkClop(103, 'Reponse preparee msg 103900 (ticket 70100)', '/tmp/clop/wt-clop_20261221_1000');
  mkClop(104, 'Tache de fond dev', '/tmp/clop/wt-tkt70108');
  const costs = await sb.clokCostsAsync(true);
  const roleNames = (costs.d7.byRole || []).map(x => x.role).sort().join(',');
  check('clokCostsAsync calcule le cout et ventile les 5 roles', costs.ok && costs.enabled && costs.d30.runs === 5 && costs.d30.cost > 2 && roleNames === 'clok,clon,clop,clop_prep,clov', { runs: costs.d30.runs, cost: costs.d30.cost, roleNames });

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(ok ? 'TOUT OK' : 'ECHECS');
  process.exit(ok ? 0 : 1);
})().catch(e => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (x) { /* ignore */ }
  console.error(e);
  process.exit(1);
});
