// Relance pendant qu'un profil CPU est branche (23/12/2026 : serveur fige 2 min, « Waiting for the debugger to disconnect ») :
//   1. profileur vivant : le serveur sort tout de suite ; 2. profileur gele (SIGSTOP) : il sort quand meme, en moins de 12 s ;
//   3. sans profileur : sortie normale, aucun filet lance. Usage : node test/sortie-avec-profil.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0;
const check = (ok, what, d) => { if (!ok) fails++; console.log((ok ? '  OK    ' : '  ECHEC ') + what + (d !== undefined ? ' (' + d + ')' : '')); };
const CLIENT = `(async()=>{const l=await(await fetch('http://127.0.0.1:'+process.argv[1]+'/json/list')).json();const w=new WebSocket(l[0].webSocketDebuggerUrl);w.onopen=()=>{w.send(JSON.stringify({id:1,method:'Profiler.enable'}));w.send(JSON.stringify({id:2,method:'Profiler.start'}));console.log('branche')};setInterval(()=>{},1000)})()`;
async function cas(nom, profil, gele, max, k) {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-sp-')), PORT = 47600 + Math.floor(Math.random() * 300), INS = 9400 + k * 10 + Math.floor(Math.random() * 9);
  fs.writeFileSync(path.join(DATA, 'settings.json'), '{"lockBypass":false}');
  const srv = spawn(process.execPath, (profil ? ['--inspect=127.0.0.1:' + INS] : []).concat([path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT]), { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1' }), stdio: 'ignore' });
  let parti = 0; srv.on('exit', () => { parti = Date.now(); }); let st = null, cl = null;
  for (let i = 0; i < 100 && !st; i++) { await sleep(150); try { const x = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (x.pid === srv.pid) st = x; } catch (e) { /* attend */ } }
  if (profil) { cl = spawn(process.execPath, ['-e', CLIENT, String(INS)], { stdio: ['ignore', 'pipe', 'ignore'] }); await new Promise(r => { cl.stdout.once('data', r); setTimeout(r, 5000); }); if (gele) cl.kill('SIGSTOP'); }
  const t0 = Date.now(); await fetch('http://127.0.0.1:' + PORT + '/api/quit', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': st.token }, body: '{"keep":1}' }).catch(() => {});
  while (!parti && Date.now() - t0 < 15000) await sleep(50);
  check(parti && parti - t0 < max, nom, parti ? 'sorti en ' + (parti - t0) + ' ms' : 'TOUJOURS LA apres 15 s');
  if (cl) cl.kill('SIGKILL'); if (!parti) srv.kill('SIGKILL'); await sleep(200); fs.rmSync(DATA, { recursive: true, force: true });
}
(async () => {
  await Promise.all([cas('1. profileur branche : sortie tout de suite', true, false, 3000, 0), cas('2. profileur gele : sortie par le filet', true, true, 12000, 1), cas('3. sans profileur : sortie normale', false, false, 3000, 2)]);
  console.log(fails ? '\nECHEC : ' + fails : '\nTOUT OK'); process.exit(fails ? 1 : 0);
})();
