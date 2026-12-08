// Attend que plus aucune session ne travaille, puis relance KloniDesk (meme port, meme jeton, sessions gardees).
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const IS_WIN = process.platform === 'win32';
// Meme dossier que kloni.js ; sur un serveur (serveur) c'est systemd (Restart=always) qui relance apres /api/quit
const LD = process.env.KLONIDESK_DATA || (IS_WIN ? path.join(process.env.LOCALAPPDATA, 'KloniDesk') : path.join(require('os').homedir(), '.local', 'share', 'klonidesk'));
const CANCEL = path.join(LD, 'restart.cancel');
if (process.env.KLONIDESK_FROM_SERVER !== '1') { try { fs.unlinkSync(CANCEL); } catch (e) { /* aucun marqueur d'annulation precedent */ } }
const st = JSON.parse(fs.readFileSync(path.join(LD, 'server.json'), 'utf8'));
const get = (p) => new Promise((res, rej) => { const r = http.get({ host: '127.0.0.1', port: st.port, path: p, headers: { 'X-Kloni-Token': st.token } }, x => { let d = ''; x.on('data', c => { d += c; if (d.includes('\n\n')) { x.destroy(); res(d); } }); x.on('end', () => res(d)); }); r.on('error', rej); });
const post = (p, body) => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port: st.port, path: p, method: 'POST', headers: { 'X-Kloni-Token': st.token, 'Content-Type': 'application/json' } }, x => { x.resume(); x.on('end', res); }); r.on('error', res); r.end(JSON.stringify(body || {})); });
(async () => {
  let pid0;
  try { pid0 = JSON.parse(await get('/api/ping')).pid; } catch (e) { console.log('KloniDesk ne tourne pas : rien a relancer (le prochain lancement prendra la nouvelle version).'); return; }
  const t0 = Date.now();
  let calm = 0;
  // KLONIDESK_FORCE=1 (2e clic sur le bouton de rechargement) : tout de suite, meme si des sessions travaillent
  for (;;) {
    if (process.env.KLONIDESK_FORCE === '1') break;
    if (fs.existsSync(CANCEL)) { console.log('relance annulee'); return; }
    // deja relance entre-temps (relance forcee, systemd) : plus rien a faire
    try { if (JSON.parse(await get('/api/ping')).pid !== pid0) { console.log('deja relance par ailleurs'); return; } } catch (e) { await new Promise(r => setTimeout(r, 1000)); continue; }
    const list = JSON.parse((await get('/api/list')).split('\n')[0].replace(/^data: /, ''));
    // « waiting » (question ou accord en attente d'un humain) peut durer des heures : seul un tour en cours (« working ») retient la relance
    // Sessions Claude et Google (agy acp) : gardees vivantes par leur relais pendant la relance (tools/relay.js) -> seul un tour Codex direct retient
    const busy = list.filter(s => s.status === 'working' && s.engine === 'codex' && !s.agy);
    calm = busy.length ? 0 : calm + 1;
    if (calm >= 3) break; // 3 s de calme d'affilee (03/12 : 15 s avant, trop long pour un simple rechargement)
    if (Date.now() - t0 > 7200000) { console.log('toujours occupe'); process.exit(3); }
    await new Promise(r => setTimeout(r, 1000));
  }
  if (process.env.KLONIDESK_FORCE !== '1' && fs.existsSync(CANCEL)) { console.log('relance annulee'); return; }
  await post('/api/quit', { keep: 1 }); // keep : les relais (et donc Claude) continuent
  await new Promise(r => setTimeout(r, 1000));
  if (!IS_WIN) { console.log('arrete apres', Math.round((Date.now() - t0) / 1000), 's : systemd relance'); return; }
  const out = fs.openSync(path.join(LD, 'restart.log'), 'w');
  spawn(process.execPath, [path.join(__dirname, '..', 'kloni.js'), '--restart'], { detached: true, stdio: ['ignore', out, out], windowsHide: true }).unref();
  await new Promise(r => setTimeout(r, 2500));
  console.log('relance apres', Math.round((Date.now() - t0) / 1000), 's :', fs.readFileSync(path.join(LD, 'restart.log'), 'utf8').trim());
})();
