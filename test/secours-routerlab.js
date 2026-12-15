// Test du compte « secours RouterLab » (26/11) : serveur a part, on ajoute le secours, on l'active, on ouvre une session
// demandee en claude-sonnet-5-5 (nom complet, comme le bouton Fable) : elle doit tourner en aws-claude-haiku-5-5 (nom qui n'existe que chez RouterLab), lire un fichier et finir.
// Temoin : le compte n'a ni jauges ni sonde (pas de connexion claude.ai). Usage : node test/secours-routerlab.js
// Cout : une fraction de centime (Haiku RouterLab). Exige /var/conf/routerlab/api_key.env.
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
// --glm teste explicitement GLM, sans modifier le modèle de secours par défaut.
const expected = process.argv.includes('--glm') ? 'glm-5.3-flash' : 'aws-claude-haiku-5-5';
const requested = process.argv.includes('--glm') ? expected : 'claude-sonnet-5-5';
const ROOT = path.join(__dirname, '..');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ devRoot: path.resolve(ROOT, '..', '..') }));
fs.writeFileSync(path.join(WORK, 'temoin.txt'), 'SECOURS-' + process.pid);
const PORT = 46000 + Math.floor(Math.random() * 900);
let TOKEN = '';
const assert = (c, m) => { if (!c) throw new Error(m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function req(method, p, body) {
  return new Promise((ok, ko) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN } }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => d += c); res.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (e) { /* texte */ } ok({ code: res.statusCode, body: j }); });
    });
    r.on('error', ko); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
function events(id) {
  const evs = [];
  const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/events?id=' + id + '&t=' + TOKEN }, res => {
    let buf = ''; res.setEncoding('utf8');
    res.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const ch = buf.slice(0, i); buf = buf.slice(i + 2); if (ch.startsWith('data: ')) evs.push(JSON.parse(ch.slice(6))); } });
  });
  r.on('error', () => { /* serveur arrete */ });
  return { evs, close: () => r.destroy(), async wait(pred, ms, label) { const t0 = Date.now(); for (;;) { const e = evs.find(pred); if (e) return e; if (Date.now() - t0 > ms) throw new Error('delai : ' + label); await sleep(200); } } };
}
(async () => {
  let srv, id, ok = false;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_PROBE: '1' }), windowsHide: true });
    srv.stderr.on('data', d => process.stderr.write('[serveur] ' + d));
    for (let i = 0; i < 60 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* pas encore */ } }
    assert(TOKEN, 'serveur non demarre');
    const add = await req('POST', '/api/account', { op: 'add-routerlab' });
    assert(add.code === 200 && add.body.alias === 'secours RouterLab', 'ajout : ' + JSON.stringify(add.body));
    const again = await req('POST', '/api/account', { op: 'add-routerlab' });
    assert(again.code === 400, 'un 2e secours ne doit pas etre accepte');
    const use = await req('POST', '/api/account', { op: 'use', alias: 'secours RouterLab' });
    assert(use.code === 200, 'activation : ' + JSON.stringify(use.body));
    const acc = (await req('GET', '/api/accounts')).body.list.find(a => a.kind === 'routerlab');
    assert(acc && acc.h5 === null && acc.d7 === null, 'le secours ne doit pas avoir de jauges : ' + JSON.stringify(acc));
    id = (await req('POST', '/api/new', { cwd: WORK, model: requested, mode: 'bypassPermissions' })).body.id;
    const ev = events(id);
    await req('POST', '/api/send', { id, text: 'Lis le fichier temoin.txt avec ton outil Read et reponds uniquement son contenu.' });
    const res = await ev.wait(e => e.type === 'result', 240000, 'fin du tour');
    const inits = ev.evs.filter(e => e.type === 'kloni' && e.subtype === 'init' && e.init).map(e => e.init.model); // le dernier = celui annonce par Claude
    const used = Object.keys(res.modelUsage || {});
    console.log('modele annonce :', inits.join(' -> '), '| modeles factures :', used.join(','), '| resultat :', JSON.stringify(String(res.result).slice(0, 80)));
    assert(!res.is_error, 'erreur du relais : ' + String(res.result).slice(0, 130));
    assert(inits[inits.length - 1] === expected, 'modèle inattendu : ' + inits.join(','));
    assert(used.length && used.every(m => m === expected), 'modèle facturé absent ou différent : ' + used.join(','));
    assert(String(res.result).includes('SECOURS-' + process.pid), 'contenu du témoin incorrect');
    console.log('OK   secours RouterLab : ' + requested + ' servi par ' + expected + ', fichier lu, pas de jauges');
    ok = true; ev.close();
  } catch (e) { console.log('ECHEC secours RouterLab : ' + e.message); }
  try { if (id) await req('POST', '/api/close', { id }); } catch (e) { /* deja arrete */ }
  await sleep(2000);
  try { await req('POST', '/api/quit', {}); } catch (e) { /* deja arrete */ }
  await sleep(2000);
  if (srv && srv.exitCode === null) srv.kill();
  process.exit(ok ? 0 : 1);
})();
