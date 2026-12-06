// Test garde memoire (18/11) : seuil d'attente force a 1 % -> une NOUVELLE session attend (message garde, aucun processus),
// puis reprise automatique (seuil de reprise 99 %) -> le message part et le tour finit. Usage : node test/memoire.js (Haiku, centimes)
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-')), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, keepAlive: false, memHold: 1, memResume: 1, memWarn: 1, memShed: 100 }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ devRoot: path.resolve(ROOT, '..', '..') }));
const PORT = 45000 + Math.floor(Math.random() * 900); let TOKEN = '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const req = (method, p, body) => new Promise((ok, ko) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN } }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { ok(JSON.parse(d)); } catch (e) { ok(d); } }); }); r.on('error', ko); if (body) r.write(JSON.stringify(body)); r.end(); });
const listOnce = () => new Promise(ok => { const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/list?t=' + TOKEN }, res => { let d = ''; res.on('data', c => { d += c; const i = d.indexOf('\n\n'); if (i >= 0) { r.destroy(); try { ok(JSON.parse(d.slice(6, i))); } catch (e) { ok([]); } } }); }); r.on('error', () => ok([])); });
(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_MEM_TEST: '1' }), windowsHide: true });
  for (let i = 0; i < 60 && !TOKEN; i++) { await sleep(250); try { TOKEN = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')).token; } catch (e) { /* pas encore */ } }
  let ok = false;
  try {
    await sleep(11000); // 1er passage de la garde (10 s)
    const mem = await req('GET', '/api/mem');
    const id = (await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'default' })).id;
    await req('POST', '/api/send', { id, text: 'Reponds juste : OK.' });
    await sleep(1500);
    const x1 = (await listOnce()).find(y => y.id === id) || {};
    const held = x1.memWait === true && x1.queue && x1.queue.length === 1 && !(x1.ramMB > 0) && x1.status !== 'working';
    console.log('RAM', mem.pct + '%', '| attente :', held ? 'OUI (message garde, pas de processus)' : 'NON ' + JSON.stringify({ w: x1.memWait, q: x1.queue, st: x1.status }));
    // reprise : seuil de reprise -> 99 % (settings.json relu ? non : SETTINGS en memoire -> on passe par le fichier + relance impossible) => on utilise /api/settings brut
    const ss = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8'));
    await req('POST', '/api/mem-test', { resume: 99, hold: 100 });
    let done = false;
    for (let i = 0; i < 120 && !done; i++) { await sleep(1000); const x = (await listOnce()).find(y => y.id === id); if (x && x.status === 'idle' && x.cost > 0 && !x.memWait) done = true; }
    console.log('reprise automatique + tour fini :', done);
    ok = held && done;
    await req('POST', '/api/close', { id });
  } catch (e) { console.log('ECHEC', e.message); }
  console.log(ok ? 'OK   garde memoire' : 'ECHEC garde memoire');
  await sleep(2000); try { await req('POST', '/api/quit', {}); } catch (e) { /* arrete */ } await sleep(2500); if (srv.exitCode === null) srv.kill();
  process.exit(ok ? 0 : 1);
})();
