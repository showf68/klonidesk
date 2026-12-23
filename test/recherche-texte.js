'use strict';
// Recherche dans le texte de toutes les discussions (24/12/2026, src/63-recherche.js + tools/recherche-index.js) : serveur et HOME isoles.
// Usage : node test/recherche-texte.js [--sans-rg]
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 46000 + Math.floor(Math.random() * 900), BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-rech-')), DATA = path.join(BASE, 'data'), PROJ = path.join(BASE, '.claude', 'projects', '-x');
let fail = 0; const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (c || d === undefined ? '' : ' : ' + JSON.stringify(d).slice(0, 600))); if (!c) fail++; };
const U = n => '0000000' + n + '-1111-4111-8111-111111111111';
const u = (t, more) => JSON.stringify(Object.assign({ type: 'user', cwd: '/x', timestamp: '2026-12-20T10:00:00.000Z', message: { role: 'user', content: t } }, more)) + '\n';
const a = t => JSON.stringify({ type: 'assistant', timestamp: '2026-12-20T10:01:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: t }] } }) + '\n';
(async () => {
  fs.mkdirSync(PROJ, { recursive: true }); fs.mkdirSync(path.join(DATA, 'codex-transcripts'), { recursive: true });
  const f = n => path.join(PROJ, U(n) + '.jsonl'), old = (p, j) => fs.utimesSync(p, new Date(Date.now() - j * 864e5), new Date(Date.now() - j * 864e5));
  fs.writeFileSync(f(1), u('Le remboursement du client doit passer par NÉDARIM') + a('Fait, avoir de 40.')); old(f(1), 3);
  fs.writeFileSync(f(2), u('question Nedarim') + a('rien') + u('et le remboursement ?')); old(f(2), 1);
  fs.writeFileSync(f(3), u('autre sujet') + JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'motdansunresultat' }] } }) + '\n' + u('rappel cache', { isMeta: true }));
  fs.writeFileSync(f(4), u('copie du fil zebre42')); old(f(4), 2); fs.writeFileSync(f(5), u('copie du fil zebre42') + a('suite')); // une reprise recopie le fil
  fs.writeFileSync(f(6), u('בדיקה של החשבונית') + JSON.stringify({ type: 'custom-title', customTitle: 'Facture Ornithorynque' }) + '\n');
  fs.mkdirSync(PROJ + '-recap-cwd'); fs.writeFileSync(path.join(PROJ + '-recap-cwd', U(7) + '.jsonl'), u('resume interne lynx5')); // appels internes : pas des discussions
  const cx = (sid, t) => fs.writeFileSync(path.join(DATA, 'codex-transcripts', sid + '.jsonl'), JSON.stringify({ type: 'kloni', subtype: 'user', ts: '2026-12-21T09:00:00Z', text: t }) + '\n' + a('reponse finale'));
  cx('aaaaaaaaaaaa', 'demande girafe9 ouverte'); cx('bbbbbbbbbbbb', 'demande girafe9 fermee'); cx('cccccccccccc', 'demande girafe9 orpheline\nligne deux');
  fs.writeFileSync(path.join(DATA, 'closed-engines.json'), JSON.stringify([{ sid: 'bbbbbbbbbbbb', thread: 'fil-b', agy: true, title: 'fermee', mtime: Date.now() }]));
  fs.writeFileSync(path.join(DATA, 'sessions.json'), JSON.stringify([{ id: 'aaaaaaaaaaaa', cwd: BASE, title: 'Session ouverte', engine: 'codex', agy: true, codexThread: 'fil-a', model: 'gemini-4-hydrogen', mode: 'default' }]));
  const sansRg = process.argv.includes('--sans-rg');
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, sansRg ? { PATH: '/nulle-part' } : {}, { HOME: BASE, USERPROFILE: BASE, KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1', ANTHROPIC_API_KEY: 'test' }), stdio: 'ignore' });
  let T = ''; for (let i = 0; i < 80 && !T; i++) { await new Promise(r => setTimeout(r, 150)); try { const s = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (s.pid === srv.pid) T = s.token; } catch (e) { /* demarrage */ } }
  const get = async p => (await fetch('http://127.0.0.1:' + PORT + p, { headers: { 'X-Kloni-Token': T } })).json().catch(() => null), find = q => get('/api/search?q=' + encodeURIComponent(q));
  const pause = () => new Promise(r => setTimeout(r, 15500)); // l'index se rafraichit au plus toutes les 15 s
  try {
    let r = await find('remboursement nedarim');
    ok('1. plusieurs mots, dans le desordre, sans accent ni majuscule : les deux discussions', r.length === 2, r);
    ok('2. les deux mots dans le meme message d\u2019abord, meme si plus ancien', r[0] && r[0].id === U(1) && r[0].who === 'toi' && /remboursement/.test(r[0].snippet), r[0]);
    ok('3. rouvrable : dossier et identifiant', r[0] && r[0].cwd === '/x' && !r[0].archive && !r[0].open);
    ok('4. hebreu', (await find('החשבונית')).length === 1);
    ok('5. titre donne a la discussion', (await find('ornithorynque')).some(x => x.id === U(6) && x.title === 'Facture Ornithorynque'));
    ok('6. ni resultat d\u2019action, ni rappel cache', !(await find('motdansunresultat')).length && !(await find('rappel cache')).length);
    r = await find('zebre42'); ok('7. une reprise ne donne qu\u2019une ligne, la plus recente', r.length === 1 && r[0].id === U(5), r);
    r = await find('girafe9'); const o = r.find(x => x.open), c = r.find(x => x.id === 'fil-b'), p = r.find(x => x.archive);
    ok('8. session OUVERTE trouvee, avec de quoi y aller', o && o.open === 'aaaaaaaaaaaa' && o.title === 'Session ouverte' && o.who === 'toi', r);
    ok('9. session Google fermee : reprise sur son fil', c && c.engine === 'agy' && c.title === 'fermee', r);
    const ar = p && await get('/api/archive?id=' + p.id); ok('10. discussion sans fil : son texte se lit', ar && ar.mine[0] === 'demande girafe9 orpheline\nligne deux' && ar.last === 'reponse finale' && ar.date === '2026-12-20', ar || r);
    ok('11. caracteres speciaux : pas d\u2019erreur', Array.isArray(await find('a.*(b[')) && Array.isArray(await find('--files')));
    ok('11b. resumes automatiques de KloniDesk : ecartes', !(await find('lynx5')).length);
    ok('12. trop court', !(await find('k')).length);
    fs.appendFileSync(f(3), u('ajout koala7') + '{"type":"user","message":{"role":"user","content":"ligne pas fin'); fs.unlinkSync(f(1)); await pause();
    ok('13. message ajoute depuis : trouve', (await find('koala7')).length === 1);
    ok('14. journal efface : plus propose', !(await find('avoir de 40')).length && !fs.existsSync(path.join(DATA, 'recherche', U(1) + '.txt')));
    fs.appendFileSync(f(3), 'ie panda8"}}\n'); await pause();
    ok('15. ligne incomplete relue une fois finie, sans double', (await find('panda8')).length === 1 && fs.readFileSync(path.join(DATA, 'recherche', U(3) + '.txt'), 'utf8').split('koala7').length === 2);
  } finally { srv.kill(); setTimeout(() => { fs.rmSync(BASE, { recursive: true, force: true }); console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK'); process.exit(fail ? 1 : 0); }, 400); }
})();
