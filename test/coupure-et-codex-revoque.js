'use strict';
// 22/12/2026 : disque decroche (liste des sessions videe) + connexions Codex revoquees par OpenAI. Sans appel fournisseur.
// Usage : node test/coupure-et-codex-revoque.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-coupure-'));
const F = path.join(tmp, 'sessions.json'), BAK = F + '.bak';
Object.assign(process.env, { HOME: tmp, KLONIDESK_DATA: tmp, CODEX_HOME: path.join(tmp, 'cx'), KLONIDESK_NO_ALERTS: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_RC: '1' });
// depart : liste VIDEE par la coupure, copie intacte
fs.writeFileSync(F, ''); fs.writeFileSync(BAK, JSON.stringify([{ id: 'aaaaaaaaaaaa', cwd: tmp, title: 'Survivante', engine: 'codex', codexThread: 't1', napped: true }]));
process.argv.push('--no-open', '--port=0');
require('../kloni.js');
const delay = ms => new Promise(r => setTimeout(r, ms));
const run = code => require('vm').runInThisContext(code);
const jwt = uid => 'h.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_user_id: uid } })).toString('base64url') + '.s';
const auth = uid => JSON.stringify({ tokens: { access_token: jwt(uid), refresh_token: 'r' } });
(async () => {
  for (let i = 0; i < 100 && !fs.existsSync(path.join(tmp, 'server.json')); i++) await delay(50);
  assert([...run('sessions').values()].some(s => s.title === 'Survivante'));
  console.log('OK liste vide au demarrage : reprise de la copie');
  fs.writeFileSync(F, '[]'); assert.deepEqual(run('readOpen()'), []);
  console.log('OK liste valide mais vide : respectee, pas de session ressuscitee');

  run('saveOpen()'); run('saveOpen(true)'); await delay(400);
  assert.equal(JSON.parse(fs.readFileSync(F, 'utf8')).length, 1);
  run('bakAt = 0'); fs.unlinkSync(BAK); run('saveOpen()'); await delay(400);
  assert.equal(JSON.parse(fs.readFileSync(BAK, 'utf8')).length, 1);
  // photos horaires : la 1re de l'heure n'est pas reecrite par une liste amputee, 72 gardees au plus
  const HD = path.join(tmp, 'sessions-historique'), shots = () => fs.readdirSync(HD).sort();
  const cur0 = shots().pop(); assert.equal(JSON.parse(fs.readFileSync(path.join(HD, cur0), 'utf8')).length, 1);
  run("openHistory('[]')"); assert.equal(JSON.parse(fs.readFileSync(path.join(HD, shots().pop()), 'utf8')).length, 1);
  for (let i = 0; i < 80; i++) fs.writeFileSync(path.join(HD, '2020-01-' + String(1 + Math.floor(i / 24)).padStart(2, '0') + '_' + String(i % 24).padStart(2, '0') + 'h.json'), '[]');
  fs.unlinkSync(path.join(HD, cur0)); run("openHistory('[1]')"); assert.equal(shots().length, 72); assert(shots().pop() >= cur0);
  console.log('OK photos horaires : jamais ecrasees dans l\'heure, 72 gardees');
  // disque qui refuse d'ecrire : l'ancienne liste reste entiere
  const before = fs.readFileSync(F, 'utf8'), wf = fs.writeFile, wfs = fs.writeFileSync;
  fs.writeFile = (f, d, o, cb) => cb(new Error('EIO')); fs.writeFileSync = () => { throw new Error('EIO'); };
  run('saveOpen()'); run('saveOpen(true)'); fs.writeFile = wf; fs.writeFileSync = wfs;
  assert.equal(fs.readFileSync(F, 'utf8'), before);
  run('saveOpen()'); await delay(200); assert(!run('saveBusy'));
  console.log('OK ecriture en echec : ancienne liste intacte, sauvegarde suivante possible');

  // comptes et appareils : ecriture en echec = ancien fichier intact, aucun reste ; ecriture normale = lisible, 0600
  for (const [save, file] of [['saveAcc()', 'ACC_FILE'], ['cxSave()', 'CX_FILE'], ['savePush()', 'PUSH_FILE'], ['extSave()', 'EXT_FILE']]) {
    const f = run(file); run(save); const ok = fs.readFileSync(f, 'utf8'); JSON.parse(ok); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
    const w = fs.writeFileSync; fs.writeFileSync = (t, d, o) => { w(t, String(d).slice(0, 3), o); throw new Error('EIO'); };
    run(save); fs.writeFileSync = w; assert.equal(fs.readFileSync(f, 'utf8'), ok);
  }
  assert(!fs.readdirSync(tmp).some(n => /\.kd-\d+\.tmp$/.test(n)));
  console.log('OK listes de comptes et d\'appareils : une ecriture coupee ne les vide pas');

  // demarrage rate avant la relecture : la vraie liste reste
  const early = path.join(tmp, 'early'); fs.mkdirSync(early); const real0 = JSON.stringify([{ id: 'bbbbbbbbbbbb', cwd: tmp, title: 'Intacte' }]);
  fs.writeFileSync(path.join(early, 'sessions.json'), real0);
  const child = "const vm=require('vm'),o=vm.runInThisContext;vm.runInThisContext=function(c,x){if(x&&/16-demarrage/.test(x.filename||''))process.exit(7);return o.apply(vm,arguments)};process.argv.push('--no-open','--port=0');require(" + JSON.stringify(path.join(__dirname, '..', 'kloni.js')) + ")";
  const r7 = require('child_process').spawnSync(process.execPath, ['-e', child], { env: Object.assign({}, process.env, { KLONIDESK_DATA: early, HOME: early }), timeout: 20000 });
  assert.equal(r7.status, 7); assert.equal(fs.readFileSync(path.join(early, 'sessions.json'), 'utf8'), real0);
  console.log('OK arret avant la relecture des sessions : la vraie liste n\'est pas videe');

  const home = path.join(tmp, 'cx'); fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'auth.json'), auth('u1'));
  const real = globalThis.fetch;
  const answer = (status, body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };
  answer(401, { error: { code: 'token_revoked' } });
  let v = (await run('cxView(true)')).list[0]; assert(v.revoked && /reconnecter/.test(v.error));
  answer(401, { error: { code: 'token_expired' } });
  v = (await run('cxView(true)')).list[0]; assert(!v.revoked && v.error);
  answer(200, { plan_type: 'team', rate_limit: { primary_window: { used_percent: 12, limit_window_seconds: 604800 } } });
  v = (await run('cxView(true)')).list[0]; assert(!v.revoked && !v.error && v.d7.pct === 12);
  console.log('OK revoque / expire / retabli distingues');

  const relog = uid => { const stage = path.join(home, '.relogin'); fs.mkdirSync(stage, { recursive: true }); if (uid) fs.writeFileSync(path.join(stage, 'auth.json'), auth(uid)); globalThis.LT = { stage, out: '' }; const ok = run('cxFinishLogin(CX.list[0], LT)'); assert(!fs.existsSync(stage)); return ok; };
  const cur = () => run('cxUserOf(cxAuth(CX.list[0]))');
  assert.equal(relog(''), false); assert.equal(cur(), 'u1');
  assert.equal(relog('u2'), false); assert.equal(cur(), 'u1'); assert(/m\u00eame compte/.test(globalThis.LT.out));
  assert.equal(relog('u1'), true); assert.equal(cur(), 'u1');
  await delay(100); globalThis.fetch = real;
  console.log('OK reconnexion : annulee / mauvais compte = rien ne change ; bon compte = remplacee');
})().then(() => fin(0), e => { console.error(e); fin(1); });
function fin(c) { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(c); }
