'use strict';
// Test du gardien de sante (29/11) : serveur isole ; /api/sante rend les mesures ; un telephone qui boucle (25 tunnels en
// 10 min) passe l'alerte « adb » au rouge ; temoin : au depart l'alerte est verte. Usage : node test/gardien-sante.js
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 43000 + Math.floor(Math.random() * 900), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fail = 0; const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (d ? ' : ' + d : '')); if (!c) fail++; };
const get = p => new Promise((res, rej) => http.get({ host: '127.0.0.1', port: PORT, path: p, headers: { 'X-Kloni-Token': TOKEN } }, r => { let s = ''; r.on('data', c => s += c); r.on('end', () => res(s)); }).on('error', rej));
(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_HEALTH_TEST: '1' }), stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    for (let i = 0; i < 80 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* pas encore */ } }
    let h = JSON.parse(await get('/api/sante'));
    for (let i = 0; i < 30 && !h.at; i++) { await sleep(1000); h = JSON.parse(await get('/api/sante')); }
    const k = key => h.checks.find(c => c.key === key) || {};
    ok('mesures rendues', h.at > 0 && h.checks.length >= 4, h.checks.map(c => c.key).join(','));
    ok('memoire mesuree', typeof k('ram').value === 'number' && k('ram').value > 0, JSON.stringify(k('ram')));
    ok('temoin : telephone stable au depart', k('adb').ok === true, JSON.stringify(k('adb')));
    ok('serveur reactif', k('lag').ok === true, JSON.stringify(k('lag')));
    await get('/api/sante?test_adb=25');
    h = JSON.parse(await get('/api/sante')); ok('telephone qui boucle -> alerte', k('adb').ok === false && /boucle/.test(k('adb').text), JSON.stringify(k('adb')));
  } catch (e) { ok('deroulement', false, e.message); }
  finally { srv.kill(); await sleep(300); fs.rmSync(DATA, { recursive: true, force: true }); }
  console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK'); process.exit(fail ? 1 : 0);
})();
