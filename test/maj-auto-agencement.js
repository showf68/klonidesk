// Mise a jour automatique independante de l'agencement du depot (06/12/2026, prealable a la bascule vers le depot public).
// Usage : node test/maj-auto-agencement.js   (git + bash requis)
// Deux agencements : A = SOFTWARES (code dans KloniDesk/), B = depot public (code a la RACINE). Pour chacun, sur un faux depot
// distant : un commit qui ne touche que la page (web/) => avance rapide SANS relance (temoin) ; un commit dans src/ => relance
// demandee. Verifie server/auto-update.sh (serveur Linux) ET pcAutoUpdate (src/15, PC). Temoin final : l'ancienne regle « KloniDesk/ »
// ne voit rien dans l'agencement B (c'est le defaut que ce test garde).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), cp = require('child_process');
let ok = true; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };
const KD_SRC = path.join(__dirname, '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-maj-'));
const sh = (cmd, cwd, env) => cp.execFileSync('bash', ['-c', cmd], { cwd, env: Object.assign({}, process.env, env || {}), encoding: 'utf8' });
const git = (cwd, args) => cp.execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const ID = ['-c', 'user.name=t', '-c', 'user.email=t@t'];

// Faux restart-when-idle : laisse une trace (on ne relance rien de vrai).
const FAKE_RWI = "require('fs').appendFileSync(process.env.KD_MARK, 'restart\\n');\n";
// pgrep neutralise : un vrai restart-when-idle peut tourner sur la machine de test (il ferait sauter la relance).
const shim = path.join(root, 'shim'); fs.mkdirSync(shim); fs.writeFileSync(path.join(shim, 'pgrep'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });

function makeLayout(name, sub) {
  const base = path.join(root, name), bare = path.join(base, 'origin.git'), work = path.join(base, 'seed'), clone = path.join(base, 'clone');
  fs.mkdirSync(base); git(base, ['init', '-q', '--bare', '-b', 'main', bare]);
  git(base, ['clone', '-q', bare, work]);
  const kd = path.join(work, sub);
  for (const d of ['server', 'tools', 'src', 'web']) fs.mkdirSync(path.join(kd, d), { recursive: true });
  fs.copyFileSync(path.join(KD_SRC, 'server', 'auto-update.sh'), path.join(kd, 'server', 'auto-update.sh'));
  fs.writeFileSync(path.join(kd, 'tools', 'restart-when-idle.js'), FAKE_RWI);
  fs.writeFileSync(path.join(kd, 'kloni.js'), '// kloni\n'); fs.writeFileSync(path.join(kd, 'src', '01-a.js'), '// a\n'); fs.writeFileSync(path.join(kd, 'web', 'index.html'), 'x\n');
  if (sub) fs.writeFileSync(path.join(work, 'AUTRE.txt'), 'autre projet du depot\n');
  git(work, ID.concat(['add', '-A'])); git(work, ID.concat(['commit', '-q', '-m', 'init'])); git(work, ['push', '-q', 'origin', 'HEAD:main']);
  git(base, ['clone', '-q', bare, clone]);
  return { work, kdWork: kd, clone, kdClone: path.join(clone, sub), mark: path.join(base, 'mark') };
}
function pushChange(L, rel) { fs.appendFileSync(path.join(L.kdWork, rel), 'x\n'); git(L.work, ID.concat(['add', '-A'])); git(L.work, ID.concat(['commit', '-q', '-m', rel])); git(L.work, ['push', '-q', 'origin', 'HEAD:main']); }
const marks = L => fs.existsSync(L.mark) ? fs.readFileSync(L.mark, 'utf8').split('\n').filter(Boolean).length : 0;
const waitMarks = (L, n) => { const t = Date.now(); while (marks(L) < n && Date.now() - t < 5000) cp.execFileSync('sleep', ['0.1']); return marks(L); };

// ---------- server/auto-update.sh (serveur Linux) ----------
function runSh(L) {
  const home = path.join(path.dirname(L.mark), 'home'); fs.mkdirSync(path.join(home, '.local', 'share', 'klonidesk'), { recursive: true });
  sh('/bin/bash "' + path.join(L.kdClone, 'server', 'auto-update.sh') + '"', os.tmpdir(), { HOME: home, KD_MARK: L.mark, PATH: shim + path.delimiter + process.env.PATH });
}
for (const [name, sub] of [['A-softwares', 'KloniDesk'], ['B-public', '']]) {
  const L = makeLayout('sh-' + name, sub);
  pushChange(L, 'web/index.html'); runSh(L);
  check('[auto-update.sh ' + name + '] page seule : avance rapide', git(L.clone, ['rev-parse', 'HEAD']) === git(L.work, ['rev-parse', 'HEAD']));
  cp.execFileSync('sleep', ['0.5']);
  check('[auto-update.sh ' + name + '] TEMOIN page seule : pas de relance', marks(L) === 0, marks(L));
  pushChange(L, 'src/01-a.js'); runSh(L);
  check('[auto-update.sh ' + name + '] src/ change : relance demandee', waitMarks(L, 1) === 1, marks(L));
}

// ---------- pcAutoUpdate (src/15, PC Windows) : meme fonction executee hors Windows (IS_WIN force) ----------
const s15 = fs.readFileSync(path.join(KD_SRC, 'src', '15-arret-et-taches.js'), 'utf8');
const i = s15.indexOf('function pcAutoUpdate() {'); let d = 0, j = i;
for (; j < s15.length; j++) { if (s15[j] === '{') d++; else if (s15[j] === '}') { d--; if (d === 0) { j++; break; } } }
async function runPc(L) {
  const spawned = [], logs = [];
  const ctx = { IS_WIN: true, CONFIG: {}, path, require, __dirname: L.kdClone, process, Promise, String, log: (...a) => logs.push(a.join(' ')), spawn: (exe, args) => { spawned.push(args[0]); return { unref() {} }; } };
  vm.createContext(ctx); vm.runInContext(s15.slice(i, j) + '\n;this.f = pcAutoUpdate;', ctx);
  ctx.f(); const t = Date.now(); while (ctx.f.busy && Date.now() - t < 30000) await new Promise(r => setTimeout(r, 50));
  return { spawned, logs };
}
(async () => {
  for (const [name, sub] of [['A-softwares', 'KloniDesk'], ['B-public', '']]) {
    const L = makeLayout('pc-' + name, sub);
    pushChange(L, 'web/index.html'); let r = await runPc(L);
    check('[pcAutoUpdate ' + name + '] page seule : avance rapide', git(L.clone, ['rev-parse', 'HEAD']) === git(L.work, ['rev-parse', 'HEAD']), r.logs);
    check('[pcAutoUpdate ' + name + '] TEMOIN page seule : pas de relance', r.spawned.length === 0, r);
    pushChange(L, 'src/01-a.js'); r = await runPc(L);
    check('[pcAutoUpdate ' + name + '] src/ change : relance demandee (tools/restart-when-idle.js du bon dossier)',
      r.spawned.length === 1 && r.spawned[0] === path.join(L.kdClone, 'tools', 'restart-when-idle.js'), r);
  }
  // Temoin du defaut garde : l'ancienne regle (prefixe KloniDesk/) ne voit pas un changement de src/ a la racine.
  const L = makeLayout('temoin', '');
  const before = git(L.clone, ['rev-parse', 'HEAD']); pushChange(L, 'src/01-a.js'); git(L.clone, ['pull', '-q', '--ff-only']);
  const oldRule = git(L.clone, ['diff', '--name-only', before, 'HEAD', '--', 'KloniDesk/']);
  check('TEMOIN ancienne regle « KloniDesk/ » aveugle a la racine (defaut corrige)', oldRule === '' && !/^KloniDesk\/(kloni\.js|src\/|tools\/)/m.test(oldRule), oldRule);
  fs.rmSync(root, { recursive: true, force: true });
  console.log(ok ? 'TOUT OK' : 'ECHECS'); process.exit(ok ? 0 : 1);
})().catch(e => { console.log('FAIL exception ' + e.stack); process.exit(1); });
