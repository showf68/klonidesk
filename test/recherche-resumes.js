'use strict';
// Recherche dans les resumes des conversations effacees apres 7 jours (22/12/2026) : serveur isole, resumes semes.
// Usage : node test/recherche-resumes.js [--sans-rg]
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 48000 + Math.floor(Math.random() * 900), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
let fail = 0; const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (c || d === undefined ? '' : ' : ' + JSON.stringify(d))); if (!c) fail++; };
(async () => {
  const dir = path.join(DATA, 'conversations-resumes'); fs.mkdirSync(dir, { recursive: true });
  const row = o => JSON.stringify(Object.assign({ projet: 'x', titre: '', yossef: [], fin: '', jetons: {} }, o));
  fs.writeFileSync(path.join(dir, '2026-11.jsonl'), row({ id: '11111111-2222-4333-8444-555555555555', date: '2026-11-20', titre: 'Billets Zanzibar', yossef: ['cherche un vol'], fin: 'Le vol **ZQX77** est libre.' }) + '\n{coupee\n');
  fs.writeFileSync(path.join(dir, '2026-12.jsonl'), [row({ id: '0123456789ab', date: '2026-12-02', yossef: ['<command-name>/go</command-name> devis zqx77 pour שלום'], fin: 'ok' }),
    row({ id: '22222222-2222-4333-8444-555555555555', date: '2026-12-02', yossef: ['<command-name>/go</command-name> devis zqx77 pour שלום'], fin: 'ok' })].join('\n') + '\n');
  fs.writeFileSync(path.join(DATA, 'closed-engines.json'), JSON.stringify([{ sid: 'aaaaaaaaaaaa', thread: 'mort', agy: true, title: 'morte', mtime: Date.now() - 9 * 86400000 }, { sid: 'bbbbbbbbbbbb', thread: 'neuf', agy: true, title: 'recente', mtime: Date.now() }]));
  fs.mkdirSync(path.join(DATA, 'codex-transcripts')); // discussion encore la : tri par rg, puis sans rg (PATH vide)
  fs.writeFileSync(path.join(DATA, 'codex-transcripts', 'bbbbbbbbbbbb.jsonl'), JSON.stringify({ type: 'kloni', subtype: 'user', text: 'Discussion VIVANTE kwv31' }) + '\n');
  const sansRg = process.argv.includes('--sans-rg');
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, sansRg ? { PATH: '/nulle-part' } : {}, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', ANTHROPIC_API_KEY: 'test' }), stdio: 'ignore' });
  let T = ''; for (let i = 0; i < 80 && !T; i++) { await new Promise(r => setTimeout(r, 150)); try { const s = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (s.pid === srv.pid) T = s.token; } catch (e) { /* demarrage */ } }
  const get = async p => { const r = await fetch('http://127.0.0.1:' + PORT + p, { headers: { 'X-Kloni-Token': T } }); return { code: r.status, body: await r.json().catch(() => null) }; };
  try {
    const f = (await get('/api/search?q=ZQX77')).body.filter(x => x.archive);
    ok('trouve dans les deux mois, doublon Google retire, plus recent d\u2019abord', f.length === 2 && f[0].mtime > f[1].mtime, f);
    ok('titre fabrique sans balise de commande', f[0] && /^\/go devis zqx77/.test(f[0].title), f[0]);
    ok('auteur : toi / IA', f[0].who === 'toi' && f[1].who === 'IA', f.map(x => x.who));
    const t0 = Date.now(), v = (await get('/api/search?q=KWV31')).body;
    ok('discussion encore la trouvee' + (sansRg ? ' sans rg' : ' avec rg'), v.length === 1 && v[0].id === 'neuf' && !v[0].archive, v); console.log('      ' + (Date.now() - t0) + ' ms');
    ok('recherche en hebreu', (await get('/api/search?q=' + encodeURIComponent('שלום'))).body.some(x => x.archive));
    ok('temoin : mot absent -> aucun resume', !(await get('/api/search?q=motquinexistepas')).body.some(x => x.archive));
    const a = await get('/api/archive?id=11111111-2222-4333-8444-555555555555');
    ok('resume complet', a.code === 200 && a.body.title === 'Billets Zanzibar' && a.body.mine[0] === 'cherche un vol' && /ZQX77/.test(a.body.last), a);
    ok('temoins : inconnu et chemin -> 404', (await get('/api/archive?id=99999999-2222-4333-8444-555555555555')).code === 404 && (await get('/api/archive?id=../../server.json')).code === 404);
    const h = (await get('/api/history?limit=50')).body.map(x => x.id);
    ok('Fermees : une discussion Google effacee n\u2019est plus proposee, une recente oui', !h.includes('mort') && h.includes('neuf'), h);
  } finally { srv.kill(); setTimeout(() => { fs.rmSync(DATA, { recursive: true, force: true }); process.exit(fail ? 1 : 0); }, 400); }
})();
