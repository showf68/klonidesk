// Test du relais (17/11) : une session qui ATTEND un accord passe une relance du serveur sans etre coupee.
// 1) serveur A, session Haiku en mode « demander », Claude demande l'accord pour ecrire un fichier
// 2) relance pour mise a jour (/api/quit keep) puis serveur B (meme dossier de donnees, meme port)
// 3) B doit reafficher la MEME demande, Claude (MEME processus) ecrit le fichier apres « oui » et finit son tour.
// Usage : node test/relais.js   -- cout : quelques fractions de centime (Haiku).
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify(Object.assign({ devRoot: path.resolve(ROOT, '..', '..') }, process.env.RELAIS_OFF ? { relay: false } : {}))); // RELAIS_OFF=1 : temoin (doit ECHOUER)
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
// premiere liste des sessions (flux /api/list : le 1er message est la liste complete)
function listOnce() {
  return new Promise(ok => {
    const r = http.get({ host: '127.0.0.1', port: PORT, path: '/api/list?t=' + TOKEN }, res => {
      let buf = ''; res.setEncoding('utf8');
      res.on('data', c => { buf += c; const i = buf.indexOf('\n\n'); if (i >= 0) { r.destroy(); try { ok(JSON.parse(buf.slice(0, i).replace(/^data: /, ''))); } catch (e) { ok([]); } } });
    });
    r.on('error', () => ok([]));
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
async function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA }, process.env.RELAIS_RC ? {} : { KLONIDESK_NO_RC: '1' }), windowsHide: true });
  srv.stderr.on('data', d => process.stderr.write('[serveur] ' + d));
  for (let i = 0; i < 60; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { TOKEN = st.token; return srv; } } catch (e) { /* pas encore */ } }
  throw new Error('serveur non demarre');
}
function claudePids() {
  try {
    if (process.platform !== 'win32') return execFileSync('ps', ['-eo', 'pid=,comm='], { encoding: 'utf8' }).split('\n').map(l => l.trim().split(/\s+/)).filter(a => a[1] === 'claude').map(a => Number(a[0]));
    const j = JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | Select-Object -ExpandProperty ProcessId | ConvertTo-Json"], { encoding: 'utf8', windowsHide: true }) || '[]');
    return (Array.isArray(j) ? j : [j]).map(Number);
  } catch (e) { return []; }
}
(async () => {
  let srvA, srvB, id, ok = false;
  const f = path.join(WORK, 'kloni-relais.txt').replace(/\\/g, '/');
  try {
    const before = new Set(claudePids());
    srvA = await startServer();
    id = (await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'default' })).body.id;
    const a = events(id);
    await req('POST', '/api/send', { id, text: 'Cree avec Write le fichier ' + f + ' contenant RELAIS-OK, puis reponds juste : fait.' });
    const p1 = await a.wait(e => e.subtype === 'perm', 120000, 'demande d accord');
    const mine = claudePids().filter(p => !before.has(p));
    console.log('A : demande d accord recue (' + p1.reqId + '), claude PID ' + mine.join(','));
    assert(mine.length >= 1 && !fs.existsSync(f), 'etat avant relance');
    a.close();
    await req('POST', '/api/quit', { keep: 1 });
    await new Promise(r => { if (srvA.exitCode !== null) r(); else srvA.on('exit', r); });
    console.log('A arrete (relance pour mise a jour)');
    const still = claudePids().filter(p => mine.includes(p));
    assert(still.length === mine.length, 'Claude a ete tue par la relance : ' + still.join(','));
    srvB = await startServer();
    console.log('B demarre');
    const b = events(id);
    const p2 = await b.wait(e => e.subtype === 'perm', 20000, 'demande reaffichee par B');
    assert(p2.reqId === p1.reqId, 'pas la meme demande : ' + p2.reqId);
    const st = (await req('GET', '/api/ping')).body;
    console.log('B : demande reaffichee (' + p2.reqId + ')');
    // RELAIS_RC=1 (19/11) : Remote Control doit etre ACTIF apres la relance (avant : « coupe » pour toujours)
    if (process.env.RELAIS_RC) {
      let rc = null; for (let i = 0; i < 40 && !(rc && rc.state); i++) { await sleep(500); const sb = await listOnce(); const me = sb.find(x => x.id === id); rc = me && me.rc; }
      console.log('B : Remote Control apres relance = ' + JSON.stringify(rc));
      assert(rc && rc.state, 'Remote Control coupe apres la relance');
    }
    await req('POST', '/api/perm', { id, reqId: p2.reqId, decision: 'allow' });
    await b.wait(e => e.type === 'result', 120000, 'fin du tour apres la relance');
    assert(fs.existsSync(f) && /RELAIS-OK/.test(fs.readFileSync(f, 'utf8')), 'fichier absent apres accord');
    assert(claudePids().filter(p => mine.includes(p)).length === mine.length, 'pas le meme processus Claude');
    console.log('OK   relais : demande gardee, accord donne apres la relance, fichier ecrit par le MEME Claude' + (st ? '' : ''));
    ok = true;
    b.close();
  } catch (e) { console.log('ECHEC relais : ' + e.message); }
  try { if (id) await req('POST', '/api/close', { id }); } catch (e) { /* deja arrete */ }
  await sleep(3500);
  try { await req('POST', '/api/quit', {}); } catch (e) { /* deja arrete */ }
  await sleep(3000);
  for (const s of [srvA, srvB]) if (s && s.exitCode === null) s.kill();
  process.exit(ok ? 0 : 1);
})();
