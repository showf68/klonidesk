// Le serveur ne s'arrete plus pour rien (23/12/2026). Sans navigateur, sans quota :
//   1. suivi des taches de fond : la liste de 12 sessions ne lance plus une recherche bloquante chacune ; une tache finie sans
//      annonce est oubliee, une tache vivante reste ;
//   2. ouverture d'un long fil par le WebSocket : memes evenements, meme ordre, mais groupes (`pk=1`) ; ancienne page = comme avant ;
//   3. le compteur `thinking_tokens` n'est plus garde.
// Usage : node test/serveur-fluide.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-fl-')), PORT = 46900 + Math.floor(Math.random() * 600);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const check = (ok, what, d) => { if (!ok) fails++; console.log((ok ? '  OK    ' : '  ECHEC ') + what + (d !== undefined ? ' (' + String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 300) + ')' : '')); };
const until = async (f, ms = 20000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(80); } };

async function taches() {
  const root = '/tmp/claude-' + process.getuid(), dir = path.join(root, 'kd-essai-' + process.pid, 's', 'tasks'); fs.mkdirSync(dir, { recursive: true });
  const f = i => path.join(dir, i + '.output'), vit = 'kdvit' + process.pid, mort = 'kdmort' + process.pid;
  fs.writeFileSync(f(mort), 'x'); const p = spawn('sleep', ['30'], { stdio: ['ignore', fs.openSync(f(vit), 'w'), 'ignore'] });
  const sessions = new Map(); const t = id => [id, { ids: [id], agent: false, desc: 'd', at: Date.now() - 200000 }];
  for (let i = 0; i < 12; i++) sessions.set('s' + i, { proc: {}, tasks: new Map([t(vit), t(mort)]) });
  let listes = 0; const g = { require, process, fs, path, sessions, Date, Map, Set, String, broadcastList: () => { listes++; }, log() {} };
  vm.createContext(g); vm.runInContext(fs.readFileSync(process.env.SRC27 || path.join(ROOT, 'src', '27-taches-de-fond.js'), 'utf8') + '\n;this.bgInfo = bgInfo;', g);
  const all = [...sessions.values()], t0 = performance.now(); const v = all.map(s => g.bgInfo(s)), ms = Math.round(performance.now() - t0);
  check(ms < 60 && v.every(x => x && x.n >= 1), '1a. liste de 12 sessions sans arret du serveur', ms + ' ms');
  await until(() => all.every(s => s.tasks.size === 1), 6000);
  check(all.every(s => s.tasks.has(vit) && !s.tasks.has(mort)), '1b. tache finie oubliee, tache vivante gardee', all.map(s => s.tasks.size).join(''));
  check(listes === 1, '1c. la liste est renvoyee une fois quand quelque chose change', listes);
  p.kill(); fs.rmSync(path.join(root, 'kd-essai-' + process.pid), { recursive: true, force: true });
}

async function fil() {
  const id = 'abcdef012345', N = 2400, evs = [];
  for (let i = 0; i < N; i++) evs.push(i % 3 ? { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't' + i, content: 'ligne « ' + i + ' »\n\ndata: piege\n' + 'resultat '.repeat(120) }] } } : { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't' + (i + 1), name: 'Bash', input: { command: 'echo ' + i } }] } });
  fs.mkdirSync(path.join(DATA, 'codex-transcripts'), { recursive: true }); fs.writeFileSync(path.join(DATA, 'codex-transcripts', id + '.jsonl'), evs.map(e => JSON.stringify(e)).join('\n') + '\n');
  fs.writeFileSync(path.join(DATA, 'sessions.json'), JSON.stringify([{ id, cwd: os.tmpdir(), engine: 'codex', agy: true, codexThread: 'fil-essai', title: 'Long fil', created: Date.now(), model: 'gemini-4-hydrogen' }]));
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, recap: false }));
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1', KLONIDESK_LOGIN_GATE: 'off' }), stdio: 'ignore' });
  try {
    const tok = await until(() => { try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); return st.pid === srv.pid && st.token; } catch (e) { return ''; } }); await sleep(800);
    const ouvre = pk => new Promise((ok, ko) => {
      const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/api/ws?t=' + tok, { headers: { origin: 'http://127.0.0.1:' + PORT } }), r = { msgs: 0, octets: 0, evs: [] };
      ws.onopen = () => ws.send(JSON.stringify({ op: 'sub', n: 1, path: '/api/events?t=' + tok + '&id=' + id + pk })); ws.onerror = () => ko(new Error('ws')); setTimeout(() => ko(new Error('delai')), 15000).unref();
      ws.onmessage = m => { r.msgs++; r.octets += m.data.length; const o = JSON.parse(m.data); if (o.n !== 1) return; if (o.ev === 'end') return ko(new Error('flux ferme ' + o.code)); if (o.ev === 'msg') r.evs.push(JSON.parse(o.data)); else if (o.ev === 'msgs') r.evs.push(...o.d); if (r.evs.length && r.evs[r.evs.length - 1].subtype === 'replay_end') { ws.close(); ok(r); } };
    });
    const a = await ouvre(''), b = await ouvre('&pk=1'), net = r => JSON.stringify(r.evs.map(e => e.subtype === 'reset' ? e.subtype : e));
    check(a.evs.length >= N && net(a) === net(b), '2a. memes evenements, meme ordre', a.evs.length + ' / ' + b.evs.length);
    check(b.msgs * 20 < a.msgs, '2b. messages groupes pour la page a jour', a.msgs + ' -> ' + b.msgs + ', ' + Math.round(a.octets / 1024) + ' -> ' + Math.round(b.octets / 1024) + ' Ko bruts');
    check(a.msgs >= N, '2c. ancienne page : un message par evenement, comme avant');
  } finally { srv.kill(); await sleep(1500); }
}

(async () => {
  try {
    await taches(); await fil();
    check(/subtype === 'thinking_tokens'\)\) \{ emit\(s, o, false\)/.test(fs.readFileSync(path.join(ROOT, 'src', '02-sessions.js'), 'utf8')), '3. compteur de reflexion non garde');
  } catch (e) { fails++; console.error('EXCEPTION', e); }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
  console.log(fails ? '\nECHEC : ' + fails : '\nTOUT OK'); process.exit(fails ? 1 : 0);
})();
