'use strict';
const { spawnChromium } = require('./fixtures/chromium.js'); // groupe Chromium arrete a toute sortie du test (06/12)
// Test « demandes poussees » (29/11) : la page n'interroge plus /api/cmdok/pending et /api/pin/pending toutes les 2,5 s
// (~50 requetes/min sur les 6 connexions HTTP/1.1 de un filtre HTTPS) ; le serveur la previent par le flux /api/pend (WebSocket).
// Verifie : 1) au repos, 10 s sans presque aucune interrogation ; 2) une commande demandee fait apparaitre la carte en < 3 s ;
// 3) /api/version rend le numero de processus (bouton Relancer le serveur).
// Temoin : sur l'ancien code, l'etape 1 ECHOUE (8 interrogations en 10 s).  Usage : node test/demandes-poussees.js
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 44000 + Math.floor(Math.random() * 900), CDP = 9800 + Math.floor(Math.random() * 150);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-')), WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-'));
const PROF = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-chr-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fail = 0;
const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (d ? ' : ' + d : '')); if (!c) fail++; };
function req(p) { return new Promise((res, rej) => { http.get({ host: '127.0.0.1', port: PORT, path: p, headers: { 'X-Kloni-Token': TOKEN } }, r => { let s = ''; r.on('data', c => s += c); r.on('end', () => res({ code: r.statusCode, body: s })); }).on('error', rej); }); }
function ask(cmd, why) {
  const f = path.join(WORK, 'c' + Math.random().toString(36).slice(2) + '.txt'); fs.writeFileSync(f, cmd);
  const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'commande-kloni'), '--why', why, '--cwd', WORK, '--file', f], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA }) });
  return new Promise(resolve => p.on('close', resolve));
}
(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1' }) });
  let ch, ws;
  try {
    for (let i = 0; i < 80 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* pas encore */ } }
    if (!TOKEN) throw new Error('serveur de test non demarre');
    const v = JSON.parse((await req('/api/version')).body);
    ok('/api/version rend le pid', v.pid === srv.pid, String(v.pid));
    ch = spawnChromium(['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP, '--user-data-dir=' + PROF, 'about:blank']);
    let tgt; for (let i = 0; i < 60 && !tgt; i++) { await sleep(250); try { tgt = (await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json()).find(t => t.type === 'page'); } catch (e) { /* pas encore */ } }
    if (!tgt) throw new Error('Chromium sans ecran non demarre');
    ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; });
    let n = 0; const wait = new Map();
    ws.onmessage = m => { const o = JSON.parse(m.data); if (o.id && wait.has(o.id)) { wait.get(o.id)(o); wait.delete(o.id); } };
    const send = (method, params) => new Promise(a => { const id = ++n; wait.set(id, a); ws.send(JSON.stringify({ id, method, params })); });
    const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
    await send('Page.enable'); await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN });
    await sleep(6000);
    const count = () => ev("performance.getEntriesByType('resource').filter(e => /\\/api\\/(cmdok|pin)\\/pending/.test(e.name)).length");
    if (process.env.DBG) console.log(await ev("JSON.stringify({def: typeof kPendOn, ok: typeof kPend!=='undefined' && kPend.ok, src: typeof kPend!=='undefined' && !!kPend.src, fns: typeof kPend!=='undefined' && kPend.fns.length, up: kHub.up, broken: kHub.broken})"));
    if (process.env.DBG) console.log(await ev("new Promise(r => { const got = []; const x = kSource('/api/pend'); x.onmessage = m => got.push('msg ' + m.data); x.onerror = e => got.push('err rs=' + x.readyState); const old = kHub.ws.onmessage; kHub.ws.addEventListener('message', m => got.push('raw ' + String(m.data).slice(0, 80))); setTimeout(() => r(JSON.stringify(got)), 2500); })"));
    const c0 = await count(); await sleep(10000); const c1 = await count();
    ok('au repos : presque plus d interrogations (10 s)', c1 - c0 <= 2, (c1 - c0) + ' requetes (avant : ~8)');
    // 29/11 : api() passe par le WebSocket (aucune requete HTTP de plus), un POST aussi ; reponse identique a fetch
    const viaWs = await ev("(async () => { const n0 = performance.getEntriesByType('resource').length; const a = await api('/api/settings'); const b = await api('/api/settings', { napMin: a.napMin }); const n1 = performance.getEntriesByType('resource').length; const f = await (await fetch('/api/settings?t=' + TOKEN)).json(); return JSON.stringify({ http: n1 - n0, same: JSON.stringify(a) === JSON.stringify(f), post: !!(b && b.napMin === a.napMin) }); })()");
    const vw = JSON.parse(viaWs || '{}');
    const menu = await ev("JSON.stringify(['santebtn','sharebtn','phscrbtn','adbphonebtn','dbgbtn'].map(id => { const e = document.getElementById(id); return id + ':' + (e && document.getElementById('morepop').contains(e) ? 'ok' : 'ABSENT'); }))"); ok('menu : Sante, Partager, Ecran, Telephone presents', !/ABSENT/.test(menu), menu);
    const ext = await ev('kHub.ws && kHub.ws.extensions'); ok('WebSocket compresse (permessage-deflate)', /permessage-deflate/.test(ext || ''), ext);
    ok('api() par le WebSocket : 0 requete HTTP, meme reponse, POST ok', vw.http === 0 && vw.same && vw.post, viaWs);
    const big = await ev("(async () => { const n0 = performance.getEntriesByType('resource').length; await api('/api/settings'); kHub.hbOk = false; await api('/api/settings'); kHub.hbOk = true; return performance.getEntriesByType('resource').length - n0; })()");
    ok('WebSocket non sain -> repli fetch', big === 1, String(big));
    // 29/11 : « Ce qui t'attend » : autorisation + GO + GO Store ; le GO Store n'a PAS de bouton GO (regle Store)
    const wt = await ev("(async () => { sessions.push({ id: 'tx1', title: 'Autorisation test', status: 'waiting', ask: { reqId: 'r1', text: 'rm -rf x', tool: 'Bash' } }, { id: 'tx2', title: 'Go test', status: 'idle', askGo: 'go' }, { id: 'tx3', title: 'Store test', status: 'idle', askGo: 'go Store', askGoStore: true }); await new Promise(r => setTimeout(r, 1200)); const b = document.getElementById('waitbtn'); b.click(); await new Promise(r => setTimeout(r, 200)); const p = document.getElementById('waitpane'); const res = { btn: b.textContent, shown: b.style.display !== 'none', cards: p.querySelectorAll('.wcard').length, go: p.querySelectorAll('.wb.go').length, oui: p.querySelectorAll('.wb.ok').length, open: p.classList.contains('on') }; sessions.splice(sessions.length - 3, 3); b.click(); return JSON.stringify(res); })()");
    const w = JSON.parse(wt || '{}');
    ok('Ce qui t attend : 3 cartes, 1 seul bouton GO (pas le Store), Oui present', w.shown && w.btn === '⏳ 3' && w.cards === 3 && w.go === 1 && w.oui === 1 && w.open, wt);
    // 29/11 : page ancienne -> rechargement automatique au repos (on simule une version de page perimee)
    const ar = await ev("(async () => { window.__avantRechargement = 1; const _a = api; api = async (p, b) => p === '/api/version' ? { page: 'autre-version', server: 'x', serverDisk: 'x' } : _a(p, b); lastInputAt = 0; try { sessionStorage.removeItem('kloni.autoreload'); } catch (e) {} await checkVersion(); await new Promise(r => setTimeout(r, 2500)); return typeof window.__avantRechargement === 'undefined'; })()").catch(() => 'navigation');
    await new Promise(r => setTimeout(r, 4000));
    const reloaded = await ev("typeof window.__avantRechargement === 'undefined' && !!sessionStorage.getItem('kloni.autoreload') && typeof kHub === 'object'");
    ok('page ancienne -> rechargee toute seule au repos', !!reloaded, String(ar));
    const t0 = Date.now(); const job = ask('echo coucou', 'Test : carte poussee');
    let seen = false; for (let i = 0; i < 40 && !seen; i++) { await sleep(150); seen = await ev("!!(document.querySelector('.cmdtxt') && /coucou/.test(document.querySelector('.cmdtxt').textContent))"); }
    const dt = Date.now() - t0;
    ok('la carte « commande a autoriser » apparait vite', seen && dt < 3000, dt + ' ms');
    // refuser pour que commande-kloni rende la main
    const p = JSON.parse((await req('/api/cmdok/pending')).body).list[0];
    if (p) await new Promise(r => { const d = JSON.stringify({ id: p.id, ok: false }); const q = http.request({ host: '127.0.0.1', port: PORT, path: '/api/cmdok/answer', method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN, 'Content-Length': d.length } }, x => { x.resume(); x.on('end', r); }); q.end(d); });
    await Promise.race([job, sleep(3000)]);
    let gone = false; for (let i = 0; i < 20 && !gone; i++) { await sleep(150); gone = await ev("!document.querySelector('.cmdtxt')"); }
    ok('la carte disparait apres la reponse', gone);
  } catch (e) { ok('deroulement', false, e.message); }
  finally {
    try { ws && ws.close(); } catch (e) { /* ferme */ }
    if (ch) ch.kill('SIGKILL'); srv.kill(); await sleep(300);
    for (const d of [DATA, WORK, PROF]) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) { /* deja */ }
  }
  console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK'); process.exit(fail ? 1 : 0);
})();
