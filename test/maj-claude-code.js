// Test de la mise a jour automatique de Claude Code (src/47-maj-claude-code.js), 06/12/2026.
// Partie 1 (sans reseau ni quota) : faux `claude` (script) qui sait --version, install <v> [--force] et le flux JSON ; la version
// « 9.0.2 » echoue a l'essai. Attendu : a jour = rien installe ; version saine = installee et gardee ; version cassee = installee,
// ESSAI rate, retour a l'ancienne, notee refusee, alerte ; 2e passage sur la version refusee = aucune installation.
// Partie 2 (vrai binaire, quelques jetons Haiku) : `node test/maj-claude-code.js --vrai <binaire> <version>` : l'essai passe sur la
// bonne version, et ECHOUE (temoin) si on lui annonce une autre version que celle lancee.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), { spawn, execFile } = require('child_process');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', '47-maj-claude-code.js'), 'utf8').replace(/^'use strict';/, '').replace(/\nif \(!process\.env\.KLONIDESK_NO_CCU[^\n]*/g, '');
const execFileP = (cmd, args, opt) => new Promise(res => execFile(cmd, args, Object.assign({ encoding: 'utf8' }, opt || {}), (e, out) => res(e ? null : String(out))));

function load(dir, CLAUDE, latest, logs, alerts) {
  const g = { fs, os, path, spawn, require, DATA_DIR: dir, CONFIG: {}, CLAUDE, ACC: {}, accEnv: undefined, execFileP, log: (...a) => logs.push(a.join(' ')),
    writeLater: (f, d) => fs.writeFileSync(f, d), pushSubs: [], pushSend: () => {}, fcmSend: m => alerts.push(m.body) };
  const f = new Function(...Object.keys(g), SRC + ';ccuLatest = async () => ' + JSON.stringify(latest) + ';return { run: claudeAutoUpdate, smoke: ccuSmoke, recover: ccuRecover, state: () => CCU };');
  return f(...Object.values(g));
}

async function partie1() {
  if (process.platform === 'win32') { console.log('partie 1 : faux binaire en shell, sautee sous Windows'); return; }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-ccu-')), bin = path.join(home, '.local', 'bin'); fs.mkdirSync(bin, { recursive: true });
  const st = path.join(home, 'ver'), cnt = path.join(home, 'installs'); fs.writeFileSync(st, '2.1.325'); fs.writeFileSync(cnt, '');
  const fake = path.join(bin, 'claude');
  fs.writeFileSync(fake, `#!/bin/bash
V=$(cat ${st})
case "$1" in
  --version) echo "$V (Claude Code)"; exit 0;;
  install) echo "$2" > ${st}; echo "$2" >> ${cnt}; exit 0;;
esac
read -r line
if [ "$V" = "9.0.2" ]; then echo "boom" >&2; exit 3; fi
echo '{"type":"system","subtype":"init","claude_code_version":"'$V'"}'
if [ "$V" = "9.0.0" ]; then echo '{"type":"result","subtype":"success","is_error":true,"api_error_status":403,"result":"Claude Code cannot use your Claude subscription, usually because your plan has ended"}'; sleep 5; exit 0; fi
echo '{"type":"keep_alive"}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"OK"}'
sleep 5
`, { mode: 0o755 });
  const logs = [], alerts = [], installs = () => fs.readFileSync(cnt, 'utf8').trim().split('\n').filter(Boolean);
  // a jour
  let r = await load(home, fake, '2.1.325', logs, alerts).run(false);
  assert.strictEqual(installs().length, 0, 'a jour : rien ne doit etre installe'); assert(/a jour/.test(r.note), r.note);
  // abonnement Claude fini (23/12) : la version est bonne, c'est le compte qui est refuse => gardee, sans alerte ni retour en arriere
  r = await load(home, fake, '9.0.0', logs, alerts).run(false);
  assert(r.ok && fs.readFileSync(st, 'utf8').trim() === '9.0.0' && !alerts.length && installs().length === 1, 'abonnement fini : version gardee sans alerte ' + JSON.stringify(r));
  fs.writeFileSync(cnt, '');
  // version saine
  r = await load(home, fake, '9.0.1', logs, alerts).run(false);
  assert.strictEqual(fs.readFileSync(st, 'utf8').trim(), '9.0.1', 'saine : doit etre gardee'); assert(r.ok && r.to === '9.0.1', JSON.stringify(r));
  // version cassee
  r = await load(home, fake, '9.0.2', logs, alerts).run(false);
  assert.strictEqual(fs.readFileSync(st, 'utf8').trim(), '9.0.1', 'cassee : retour a 9.0.1 attendu'); assert(!r.ok && r.bad.includes('9.0.2'), JSON.stringify(r));
  assert(alerts.some(a => /9\.0\.2/.test(a)), 'cassee : alerte attendue');
  const n = installs().length; // 9.0.1, 9.0.2, retour 9.0.1
  assert.strictEqual(n, 3, 'installations attendues : 3, vu ' + n);
  // 2e passage sur la version refusee : rien
  r = await load(home, fake, '9.0.2', logs, alerts).run(false);
  assert.strictEqual(installs().length, 3, 'version refusee : aucune nouvelle installation'); assert(/refusee/.test(r.note), r.note);
  // etat relu depuis le disque (claude-update.json)
  assert(JSON.parse(fs.readFileSync(path.join(home, 'claude-update.json'), 'utf8')).bad.includes('9.0.2'), 'etat ecrit sur disque');
  fs.rmSync(home, { recursive: true, force: true });
  console.log('partie 1 OK : a jour = rien ; abonnement fini = gardee sans alerte ; saine = gardee ; cassee = retour + refusee + alerte ; refusee = plus retentee');
}

// Partie 3 (06/12, incident serveur) : relance du serveur entre `claude install` et l'essai. La marque « pending » ecrite sur le disque
// doit faire finir le travail au demarrage suivant. Temoin : sans marque, rien.
async function partie3() {
  if (process.platform === 'win32') { console.log('partie 3 : faux binaire en shell, sautee sous Windows'); return; }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-ccu3-')), bin = path.join(home, '.local', 'bin'); fs.mkdirSync(bin, { recursive: true });
  const st = path.join(home, 'ver'), cnt = path.join(home, 'installs'), fake = path.join(bin, 'claude'), stf = path.join(home, 'claude-update.json');
  fs.writeFileSync(fake, [
    '#!/bin/bash', 'V=$(cat ' + st + ')', 'case "$1" in', '  --version) echo "$V (Claude Code)"; exit 0;;',
    '  install) echo "$2" > ' + st + '; echo "$2" >> ' + cnt + '; exit 0;;', 'esac', 'read -r line',
    'if [ "$V" = "9.0.2" ]; then echo "boom" >&2; exit 3; fi',
    'echo \'{"type":"system","subtype":"init","claude_code_version":"\'$V\'"}\'',
    'echo \'{"type":"result","subtype":"success","is_error":false,"result":"OK"}\'', 'sleep 5', ''].join('\n'), { mode: 0o755 });
  const installs = () => fs.readFileSync(cnt, 'utf8').trim().split('\n').filter(Boolean);
  const cas = async (ver, pending) => {
    fs.writeFileSync(st, ver); fs.writeFileSync(cnt, ''); fs.writeFileSync(stf, JSON.stringify(Object.assign({ bad: [] }, pending ? { pending } : {})));
    const logs = [], alerts = []; const r = await load(home, fake, '9.9.9', logs, alerts).recover();
    return { r, alerts, disk: JSON.parse(fs.readFileSync(stf, 'utf8')) };
  };
  // a) installee et saine : gardee, marque effacee
  let x = await cas('9.0.3', { from: '9.0.1', to: '9.0.3', at: 1 });
  assert(x.r.ok && x.r.current === '9.0.3' && /apres une relance/.test(x.r.note), 'a) ' + JSON.stringify(x.r));
  assert(!x.disk.pending, 'a) marque effacee'); assert.strictEqual(installs().length, 0, 'a) rien a reinstaller');
  // b) installee et cassee : retour a l'ancienne, refusee, alerte
  x = await cas('9.0.2', { from: '9.0.1', to: '9.0.2', at: 1 });
  assert(!x.r.ok && x.r.current === '9.0.1' && x.r.bad.includes('9.0.2'), 'b) ' + JSON.stringify(x.r));
  assert(x.alerts.some(a => a.includes('9.0.2')), 'b) alerte'); assert.strictEqual(installs().join(','), '9.0.1', 'b) une installation : retour 9.0.1'); assert(!x.disk.pending, 'b) marque effacee');
  // c) installation jamais faite : rien
  x = await cas('9.0.1', { from: '9.0.1', to: '9.0.4', at: 1 });
  assert(/interrompue avant/.test(x.r.note) && installs().length === 0, 'c) ' + JSON.stringify(x.r)); assert(!x.disk.pending, 'c) marque effacee');
  // TEMOIN : sans marque, la reprise ne fait rien (meme avec une version cassee en place)
  x = await cas('9.0.2', null);
  assert(installs().length === 0 && !x.alerts.length && x.r.ok !== false, 'temoin : ' + JSON.stringify(x.r));
  fs.rmSync(home, { recursive: true, force: true });
  console.log('partie 3 OK : reprise apres relance = saine gardee ; cassee = retour + refusee + alerte ; jamais installee = rien ; sans marque = rien');
}

async function partie2(binP, ver) {
  const m = load(fs.mkdtempSync(path.join(os.tmpdir(), 'kd-ccu2-')), binP, ver, [], []);
  const a = await m.smoke(binP, ver); console.log('essai reel', ver, JSON.stringify(a)); assert(a.ok, 'essai reel : doit passer');
  const b = await m.smoke(binP, '0.0.1'); console.log('temoin (mauvaise version annoncee)', JSON.stringify(b)); assert(!b.ok && /version lancee/.test(b.why), 'temoin : doit echouer');
  console.log('partie 2 OK : essai reel passe, temoin echoue');
}

(async () => {
  await partie1();
  await partie3();
  const i = process.argv.indexOf('--vrai'); if (i > 0) await partie2(process.argv[i + 1], process.argv[i + 2]);
  console.log('TOUT OK (maj Claude Code)');
})().catch(e => { console.error('ECHEC', e.message); process.exit(1); });
