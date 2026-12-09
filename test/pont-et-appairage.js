// Test reel 2 serveurs : appairage QR/code sans Google/Cloudflare + pont WebSocket sortant multi-machines (Option A).
// Cout nul, aucun navigateur. Usage : node test/pont-et-appairage.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };

async function startNode(name, port) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-' + name + '-'));
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ serverName: name }));
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + port], {
    env: Object.assign({}, process.env, { KLONIDESK_DATA: data, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1', KLONIDESK_NO_HEALTH: '1', KLONIDESK_NO_CCU: '1' }),
    windowsHide: true, stdio: 'ignore',
  });
  for (let i = 0; i < 80; i++) {
    await sleep(200);
    try { const st = JSON.parse(fs.readFileSync(path.join(data, 'server.json'), 'utf8')); if (st.pid === srv.pid) return { srv, data, port, token: st.token, pid: srv.pid, base: 'http://127.0.0.1:' + port }; } catch (e) {}
  }
  srv.kill(); throw new Error(name + ' non demarre');
}

(async () => {
  const basePort = 47100 + Math.floor(Math.random() * 400);
  const cloud = await startNode('CloudTest', basePort);
  const pc = await startNode('PCLocal', basePort + 1);
  try {
    // 1. Appairage QR/code appli Android (sans Google, sans Cloudflare)
    const p1 = await (await fetch(cloud.base + '/api/app/pair-create', { method: 'POST', headers: { 'X-Kloni-Token': cloud.token, 'Content-Type': 'application/json' }, body: '{}' })).json();
    assert(p1.ok && p1.code && p1.qrText.startsWith('klonidesk://pair?'), 'pair-create invalide');
    const bad = await fetch(cloud.base + '/api/app/pair-claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'faux-code', device: 'Pixel' }) });
    assert(bad.status === 401, 'TEMOIN mauvais code doit rendre 401, eu ' + bad.status);
    const cl = await (await fetch(cloud.base + '/api/app/pair-claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: p1.code, device: 'Pixel9' }) })).json();
    assert(cl.ok && cl.token && cl.name === 'Pixel9', 'pair-claim echoue');
    const replay = await fetch(cloud.base + '/api/app/pair-claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: p1.code, device: 'Replay' }) });
    assert(replay.status === 401, 'TEMOIN rejeu du code doit rendre 401, eu ' + replay.status);
    const pingApp = await (await fetch(cloud.base + '/api/ping', { headers: { 'X-Kloni-App': cl.token } })).json();
    assert(pingApp.ok && pingApp.pid === cloud.pid, 'X-Kloni-App depuis pair-claim refuse');
    console.log('OK   appairage QR/code : usage unique, 401 sur mauvais code/rejeu, X-Kloni-App accepte');

    // 2. Pont WebSocket sortant multi-machines (Option A) : PCLocal -> CloudTest
    const pb = await (await fetch(cloud.base + '/api/app/pair-create', { method: 'POST', headers: { 'X-Kloni-Token': cloud.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'bridge' }) })).json();
    assert(pb.ok && pb.kind === 'bridge', 'pair-create bridge echoue');
    const conn = await (await fetch(pc.base + '/api/bridge/connect', { method: 'POST', headers: { 'X-Kloni-Token': pc.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ url: cloud.base, code: pb.code, name: 'MonPC' }) })).json();
    assert(conn.ok, 'bridge/connect echoue : ' + JSON.stringify(conn));
    let mach = null;
    for (let i = 0; i < 30; i++) {
      await sleep(200);
      const m = await (await fetch(cloud.base + '/api/machines', { headers: { 'X-Kloni-Token': cloud.token } })).json();
      mach = (m.machines || []).find(x => x.name === 'MonPC');
      if (mach) break;
    }
    assert(mach && mach.online, 'PCLocal non visible dans /api/machines du Cloud');
    console.log('OK   pont WebSocket sortant : MonPC visible sur Cloud (/api/machines)');

    // 3. Proxy transparent Cloud /api/m/<id>/api/ping -> PCLocal
    const prox = await (await fetch(cloud.base + '/api/m/' + mach.id + '/api/ping', { headers: { 'X-Kloni-App': cl.token } })).json();
    assert(prox.ok && prox.pid === pc.pid && prox.pid !== cloud.pid, 'proxy /api/m/ n a pas atteint PCLocal : ' + JSON.stringify(prox));
    console.log('OK   proxy /api/m/<id>/api/ping : atteint bien PCLocal (pid ' + prox.pid + ' != cloud ' + cloud.pid + ')');

    // 3b. Flux SSE en direct a travers le pont (/api/m/<id>/api/list) : ce que lit l'appli Android
    const ac = new AbortController();
    const sseRes = await fetch(cloud.base + '/api/m/' + mach.id + '/api/list', { headers: { 'X-Kloni-App': cl.token, Accept: 'text/event-stream' }, signal: ac.signal });
    assert(sseRes.status === 200 && /text\/event-stream/i.test(sseRes.headers.get('content-type') || ''), 'SSE pont status/type invalide');
    const reader = sseRes.body.getReader(), dec = new TextDecoder();
    let sseBuf = '', gotData = false;
    const t0 = Date.now();
    while (!gotData && Date.now() - t0 < 5000) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuf += dec.decode(value, { stream: true });
      if (/^data: \[/m.test(sseBuf)) gotData = true;
    }
    ac.abort();
    assert(gotData, 'flux SSE /api/m/<id>/api/list n a pas recu de trame data: [...] : ' + sseBuf.slice(0, 120));
    console.log('OK   flux SSE temps reel /api/m/<id>/api/list recu a travers le pont');

    // 4. Deconnexion propre
    const disc = await (await fetch(pc.base + '/api/bridge/disconnect', { method: 'POST', headers: { 'X-Kloni-Token': pc.token, 'Content-Type': 'application/json' }, body: '{}' })).json();
    assert(disc.ok && !disc.bridge.configured, 'bridge/disconnect echoue');
    await sleep(400);
    const after = await (await fetch(cloud.base + '/api/machines', { headers: { 'X-Kloni-Token': cloud.token } })).json();
    assert(!(after.machines || []).some(x => x.id === mach.id), 'MonPC encore present apres deconnexion');
    console.log('OK   deconnexion propre du pont');
    console.log('TOUT OK');
  } finally {
    try { cloud.srv.kill(); } catch (e) {}
    try { pc.srv.kill(); } catch (e) {}
    setTimeout(() => { try { fs.rmSync(cloud.data, { recursive: true, force: true }); } catch (e) {} try { fs.rmSync(pc.data, { recursive: true, force: true }); } catch (e) {} }, 400);
  }
})().catch(e => { console.error('ECHEC :', e.message); process.exit(1); });
