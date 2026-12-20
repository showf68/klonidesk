'use strict';
// Test « Recentes » garde les sessions Codex / Google FERMEES (10/12/2026) : serveur isole, session Codex semee dans sessions.json.
// Temoins : fermee -> presente dans /api/history (engine) ; rouverte -> meme identifiant + meme fil, et sortie de Recentes ;
// fil inconnu -> 404 ; session Claude fermee -> PAS dans le registre Codex.  Usage : node test/recentes-moteurs.js
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 47000 + Math.floor(Math.random() * 900);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fail = 0;
const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (d ? ' : ' + d : '')); if (!c) fail++; };
function req(method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: Object.assign({ 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, data ? { 'Content-Length': data.length } : {}) }, res => {
      let s = ''; res.on('data', c => s += c); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch (e) { /* texte */ } resolve({ code: res.statusCode, body: j }); });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
// /api/list = flux SSE : on lit le 1er evenement puis on coupe
function sseFirst(p) {
  return new Promise(resolve => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, headers: { 'X-Kloni-Token': TOKEN } }, res => {
      let s = ''; res.on('data', c => { s += c; const m = s.match(/^data: (.*)\n\n/m); if (m) { r.destroy(); try { resolve(JSON.parse(m[1])); } catch (e) { resolve(null); } } });
    });
    r.on('error', () => resolve(null)); r.setTimeout(5000, () => { r.destroy(); resolve(null); }); r.end();
  });
}
(async () => {
  fs.mkdirSync(path.join(DATA, 'codex-transcripts'), { recursive: true });
  fs.writeFileSync(path.join(DATA, 'codex-transcripts', 'aaaaaaaaaaaa.jsonl'),
    JSON.stringify({ type: 'kloni', subtype: 'user', text: 'ouvre le controle de gmara ce matin' }) + '\n' +
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Voici le controle de Bava Metzia.' }] } }) + '\n');
  fs.writeFileSync(path.join(DATA, 'sessions.json'), JSON.stringify([
    { id: 'aaaaaaaaaaaa', cwd: os.tmpdir(), title: 'Codex test', engine: 'codex', codexThread: 'th-test-1', model: 'gpt-x', effort: 'high' },
    { id: 'bbbbbbbbbbbb', cwd: os.tmpdir(), title: 'Claude test', resume: '11111111-2222-3333-4444-555555555555' }
  ]));
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', ANTHROPIC_API_KEY: 'test' }) });
  for (let i = 0; i < 80 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* pas encore */ } }
  try {
    const hist = async () => (await req('GET', '/api/history?limit=50&cwd=' + encodeURIComponent(os.tmpdir()))).body || [];
    ok('avant fermeture : pas dans Recentes', !(await hist()).some(h => h.id === 'th-test-1'));
    await req('POST', '/api/close', { id: 'aaaaaaaaaaaa' });
    await req('POST', '/api/close', { id: 'bbbbbbbbbbbb' });
    let h = (await hist()).find(x => x.id === 'th-test-1');
    ok('Codex fermee -> dans Recentes (engine codex, titre)', h && h.engine === 'codex' && h.title === 'Codex test', JSON.stringify(h));
    const found = (await req('GET', '/api/search?q=gmara')).body || [];
    const fh = found.find(x => x.id === 'th-test-1');
    ok('Codex fermee -> trouvee par /api/search avec engine', fh && fh.engine === 'codex' && /gmara/i.test(fh.snippet), JSON.stringify(fh));
    const reg = JSON.parse(fs.readFileSync(path.join(DATA, 'closed-engines.json'), 'utf8'));
    ok('Claude fermee -> PAS dans le registre Codex/Google', reg.length === 1 && reg[0].thread === 'th-test-1', String(reg.length));
    const bad = await req('POST', '/api/new', { resumeEngine: 'inconnu' });
    ok('fil inconnu -> 404', bad.code === 404, String(bad.code));
    const r = await req('POST', '/api/new', { resumeEngine: 'th-test-1', title: 'Codex test' });
    ok('rouverte -> meme identifiant de session', r.body && r.body.id === 'aaaaaaaaaaaa', JSON.stringify(r.body));
    const list = await sseFirst('/api/list');
    const s = (list || []).find(x => x.id === 'aaaaaaaaaaaa');
    ok('rouverte -> meme fil Codex, moteur codex', s && s.codexThread === 'th-test-1' && s.engine === 'codex', JSON.stringify(s && { t: s.codexThread, e: s.engine }));
    ok('rouverte -> effort Codex restaure', s && s.effort === 'high' && s.effortOwn === true, s && String(s.effort));
    const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'closed-engines.json'), 'utf8'));
    ok('rouverte -> registre vide (retire apres succes)', saved.length === 0, String(saved.length));
    ok('rouverte -> sortie de Recentes', !(await hist()).some(x => x.id === 'th-test-1'));
  } finally { srv.kill(); await sleep(300); try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* deja */ } }
  console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK'); process.exit(fail ? 1 : 0);
})();
