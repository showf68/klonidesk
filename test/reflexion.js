// Test du reglage « Reflexion » (18/11) : Parametres -> Haiku = low ; la session Haiku doit etre lancee avec --effort low et repondre.
// Usage : node test/reflexion.js   -- cout : une fraction de centime (Haiku).
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-')), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ devRoot: path.resolve(ROOT, '..', '..') }));
const PORT = 45000 + Math.floor(Math.random() * 900); let TOKEN = '';
// liste des sessions = 1re ligne du flux /api/list (comme la page)
const listOnce = () => new Promise(ok => { const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/list?t=' + TOKEN }, res => { let d = ''; res.on('data', c => { d += c; const i = d.indexOf('\n\n'); if (i >= 0) { r.destroy(); try { ok(JSON.parse(d.slice(6, i))); } catch (e) { ok([]); } } }); }); r.on('error', () => ok([])); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const req = (method, p, body) => new Promise((ok, ko) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN } }, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { ok(JSON.parse(d)); } catch (e) { ok(d); } }); }); r.on('error', ko); if (body) r.write(JSON.stringify(body)); r.end(); });
(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1' }), windowsHide: true });
  for (let i = 0; i < 60 && !TOKEN; i++) { await sleep(250); try { TOKEN = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')).token; } catch (e) { /* pas encore */ } }
  let ok = false;
  try {
    const st = await req('GET', '/api/settings');
    const models = st.models.map(m => m.key === 'haiku' ? Object.assign({}, m, { effort: 'low' }) : m);
    const w = await req('POST', '/api/settings', { models });
    const bad = await req('POST', '/api/settings', { models: st.models.map(m => m.key === 'haiku' ? Object.assign({}, m, { effort: 'enorme' }) : m) });
    console.log('reglage low :', JSON.stringify(w).slice(0, 60), '| temoin valeur invalide refusee :', JSON.stringify(bad).slice(0, 80));
    const id = (await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'default' })).id;
    await req('POST', '/api/send', { id, text: 'Reponds juste : OK.' });
    let done = false;
    for (let i = 0; i < 120 && !done; i++) { await sleep(1000); const s = await listOnce(); const x = s.find(y => y.id === id); if (x && x.status === 'idle' && x.cost > 0) done = true; }
    const log = fs.readFileSync(path.join(DATA, 'kloni.log'), 'utf8');
    const line = (log.match(/spawn [^\n]*/g) || []).pop() || '';
    console.log('lancement :', /--effort low/.test(line) ? 'AVEC --effort low' : 'SANS --effort', '| tour fini :', done);
    ok = /--effort low/.test(line) && done && /reflexion invalide/.test(JSON.stringify(bad));
    // 2) a chaud (18/11) : menu Modele -> Haute pour CETTE session, sans relance
    await req('POST', '/api/control', { id, effort: 'high' });
    await sleep(4000);
    const evs = await new Promise(okk => { let d = ''; const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/events?id=' + id + '&t=' + TOKEN }, res => { res.on('data', c => d += c); setTimeout(() => { r.destroy(); okk(d); }, 1500); }); r.on('error', () => okk(d)); });
    const hot = /Reflexion : high/.test(evs), later = /prochaine relance/.test(evs);
    const lst = (await listOnce()).find(y => y.id === id) || {};
    let saved = ''; try { saved = (JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')).find(y => y.id === id) || {}).effort; } catch (e) { saved = 'illisible'; }
    const badHot = await req('POST', '/api/control', { id, effort: 'enorme' });
    await req('POST', '/api/send', { id, text: 'Reponds juste : OK2.' });
    let done2 = false;
    for (let i = 0; i < 120 && !done2; i++) { await sleep(1000); const evs2 = await new Promise(okk => { let d = ''; const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/events?id=' + id + '&t=' + TOKEN }, res => { res.on('data', c => d += c); setTimeout(() => { r.destroy(); okk(d); }, 700); }); r.on('error', () => okk(d)); }); if ((evs2.match(/"type":"result"/g) || []).length >= 2) done2 = true; }
    console.log('a chaud :', hot ? 'ACCEPTE par Claude' : later ? 'REFUSE (prochaine relance)' : 'AUCUNE reponse', '| liste effort =', lst.effort, '| sauve =', saved, '| temoin invalide :', JSON.stringify(badHot).slice(0, 50), '| 2e tour fini :', done2);
    ok = ok && hot && lst.effort === 'high' && saved === 'high' && /invalide/.test(JSON.stringify(badHot)) && done2;
    // 3) Auto (18/11) : Claude decide seul -> effortLevel null a chaud, garde 'auto' (pas de --effort a la relance) ; defaut du modele = low
    await req('POST', '/api/control', { id, effort: 'auto' });
    await sleep(4000);
    const evs3 = await new Promise(okk => { let d = ''; const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/events?id=' + id + '&t=' + TOKEN }, res => { res.on('data', c => d += c); setTimeout(() => { r.destroy(); okk(d); }, 1500); }); r.on('error', () => okk(d)); });
    const l3 = (await listOnce()).find(y => y.id === id) || {};
    let s3 = ''; try { s3 = (JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')).find(y => y.id === id) || {}).effort; } catch (e) { s3 = 'illisible'; }
    const autoOk = /Reflexion : par defaut/.test(evs3);
    console.log('auto a chaud :', autoOk ? 'ACCEPTE' : 'NON', '| liste =', l3.effort, '| defaut modele =', l3.effortDefault, '| sauve =', s3);
    ok = ok && autoOk && l3.effort === 'auto' && l3.effortDefault === 'low' && s3 === 'auto';
    await req('POST', '/api/close', { id });
  } catch (e) { console.log('ECHEC', e.message); }
  console.log(ok ? 'OK   reflexion par modele' : 'ECHEC reflexion par modele');
  await sleep(3000); try { await req('POST', '/api/quit', {}); } catch (e) { /* arrete */ } await sleep(2500); if (srv.exitCode === null) srv.kill();
  process.exit(ok ? 0 : 1);
})();
