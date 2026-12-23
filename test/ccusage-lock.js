// Test du verrou et du garde-fou ccusage (src/06-couts.js, 13/12/2026) :
// 1) ccFindCachedBin : trouve le binaire natif si version FIGEE exacte, refuse une autre version
// 2) ccLockedByOther : refuse cpid=1/-5/self (jamais kill(-1)), ne tue pas un PID reutilise non-ccusage, bloque si enfant frais
// 3) ccScanLinux : ignore un faux positif (sleep portant '@ccusage/ccusage-x' en argument), fauche un vrai orphelin ccusage
// 4) ccAcquireLock : verrou atomique (wx), un seul gagnant
// 5) ccPrepareFilteredDir : ne garde que les .jsonl recents (>= --since - 48 h) par hardlinks
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawn, execFileSync } = require('child_process');
if (process.platform !== 'linux') { console.log('SKIP (test Linux /proc)'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-cc-'));
const cacheTmp = fs.mkdtempSync(path.join(os.homedir(), '.cache', 'kd-cc-test-'));
const lockFile = path.join(cacheTmp, 'cc.lock');
const projTmp = path.join(cacheTmp, 'projects');
fs.mkdirSync(path.join(projTmp, 'projA'), { recursive: true });
const logs = [];
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

const src = fs.readFileSync(path.join(__dirname, '..', 'src', '06-couts.js'), 'utf8')
  .replace(/^'use strict';/, '')
  .replace(/const CC_CACHE_DIR = [^\n]*\n/, 'const CC_CACHE_DIR = __CACHE;\n')
  .replace(/const CC_LOCK = [^\n]*\n/, 'const CC_LOCK = __LOCK;\n')
  .replace(/process\.on\('exit', ccKillChild\);/, '');
const g = { fs, os, path, spawn, IS_WIN: false, alive, log: (...a) => logs.push(a.join(' ')), __CACHE: cacheTmp, __LOCK: lockFile, PROJECTS_DIR: projTmp, DATA_DIR: tmp, UUID_RE: /./, sessionTitle: () => '' };
const api = new Function(...Object.keys(g), src + '\nreturn { CCUSAGE_VER, ccFindCachedBin, ccIsCcusageArgv, ccScanLinux, ccLockedByOther, ccAcquireLock, ccPrepareFilteredDir };')(...Object.values(g));

function makeFakeNpx(ver) {
  const root = fs.mkdtempSync(path.join(tmp, 'npx-'));
  const nm = path.join(root, 'hash1', 'node_modules');
  fs.mkdirSync(path.join(nm, 'ccusage'), { recursive: true });
  fs.writeFileSync(path.join(nm, 'ccusage', 'package.json'), JSON.stringify({ name: 'ccusage', version: ver }));
  const binDir = path.join(nm, '@ccusage', 'ccusage-' + process.platform + '-' + process.arch, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const bin = path.join(binDir, 'ccusage');
  fs.writeFileSync(bin, '#!/bin/sh\necho "{}"\n', { mode: 0o755 });
  return { root, bin };
}

(async () => {
  const kids = [];
  try {
    // 1) Binaire en cache : version exacte OK, autre version refusee
    const good = makeFakeNpx(api.CCUSAGE_VER);
    const bad = makeFakeNpx('99.9.9');
    assert.strictEqual(api.ccFindCachedBin(good.root), good.bin, 'doit trouver le binaire de la version figee');
    assert.strictEqual(api.ccFindCachedBin(bad.root), null, 'temoin negatif : mauvaise version doit etre ignoree');
    console.log('OK   1/5 ccFindCachedBin (version exacte acceptee, version etrangere refusee)');

    // 2) P0 : cpid=1, -5, self ne doivent JAMAIS declencher process.kill(-1/1/self)
    const realKill = process.kill;
    const killCalls = [];
    process.kill = (pid, sig) => {
      if (sig === 0) return realKill.call(process, pid, sig);
      killCalls.push([pid, sig]);
      return true;
    };
    try {
      for (const badLock of ['123 1 1', '123 1 -5', '123 1 ' + process.pid]) {
        fs.writeFileSync(lockFile, badLock);
        api.ccLockedByOther();
      }
      assert.strictEqual(killCalls.length, 0, 'JAMAIS de kill sur cpid=1/-5/self : ' + JSON.stringify(killCalls));
    } finally {
      process.kill = realKill;
    }

    // PID reutilise non-ccusage (sleep) : frais bloque, perime n'est PAS tue
    const sleeper = spawn('sleep', ['30'], { detached: true });
    kids.push(sleeper.pid);
    fs.writeFileSync(lockFile, '9999999 ' + Date.now() + ' ' + sleeper.pid);
    assert.strictEqual(api.ccLockedByOther(), true, 'enfant vivant frais doit bloquer');
    fs.writeFileSync(lockFile, '9999999 ' + (Date.now() - 300000) + ' ' + sleeper.pid);
    api.ccLockedByOther();
    await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(alive(sleeper.pid), true, 'un PID non-ccusage (reutilise) ne doit PAS etre tue');
    fs.unlinkSync(lockFile);
    console.log('OK   2/5 ccLockedByOther (cpid=1/-5/self bloques, PID reutilise protege)');

    // 3) P0/P1 : faux positif setsid node -e portant '@ccusage/ccusage-x' en argument NON tue ; vrai orphelin node .../.bin/ccusage fauche
    const fakeOrph = Number(execFileSync(process.execPath, ['-e',
      'const c = require("child_process").spawn(process.execPath, ["-e", "setTimeout(()=>{}, 30000)", "--", "@ccusage/ccusage-fake"], { detached: true, stdio: "ignore" }); c.unref(); console.log(c.pid);'
    ], { encoding: 'utf8' }).trim());
    kids.push(fakeOrph);
    const fakeBinDir = path.join(tmp, 'node_modules', '.bin');
    fs.mkdirSync(fakeBinDir, { recursive: true });
    const fakeCc = path.join(fakeBinDir, 'ccusage');
    fs.writeFileSync(fakeCc, 'setTimeout(()=>{}, 30000);\n');
    const realOrph = Number(execFileSync(process.execPath, ['-e',
      'const c = require("child_process").spawn(process.execPath, [' + JSON.stringify(fakeCc) + '], { detached: true, stdio: "ignore" }); c.unref(); console.log(c.pid);'
    ], { encoding: 'utf8' }).trim());
    kids.push(realOrph);
    for (let i = 0; i < 20; i++) {
      const s1 = fs.readFileSync('/proc/' + fakeOrph + '/stat', 'utf8');
      const s2 = fs.readFileSync('/proc/' + realOrph + '/stat', 'utf8');
      if (Number(s1.slice(s1.lastIndexOf(')') + 2).split(' ')[1]) === 1 && Number(s2.slice(s2.lastIndexOf(')') + 2).split(' ')[1]) === 1) break;
      await new Promise(r => setTimeout(r, 50));
    }
    const busy = api.ccScanLinux(-1);
    await new Promise(r => setTimeout(r, 150));
    assert.strictEqual(alive(fakeOrph), true, 'faux positif sleep avec argument ccusage ne doit PAS etre tue');
    assert.strictEqual(alive(realOrph), false, 'vrai orphelin node_modules/.bin/ccusage doit etre fauche');
    assert.strictEqual(busy, false, 'faux positif ne doit pas bloquer comme occupe');
    console.log('OK   3/5 ccScanLinux (faux positif protege, vrai orphelin fauche)');

    // 4) Verrou atomique (wx) : 1er prend, 2e refuse si 1er vivant
    assert.strictEqual(api.ccAcquireLock(Date.now()), true, '1re prise du verrou doit reussir');
    // Simuler un autre PID vivant dans le verrou (sleeper)
    fs.writeFileSync(lockFile, sleeper.pid + ' ' + Date.now() + ' 0');
    assert.strictEqual(api.ccAcquireLock(Date.now()), false, '2e prise doit echouer quand un autre PID tient le verrou');
    fs.unlinkSync(lockFile);
    console.log('OK   4/5 ccAcquireLock (verrou atomique wx)');

    // 5) Filtrage CLAUDE_CONFIG_DIR par mtime (hardlinks)
    const fOld = path.join(projTmp, 'projA', 'old.jsonl'), fNew = path.join(projTmp, 'projA', 'new.jsonl');
    fs.writeFileSync(fOld, '{}\n'); fs.writeFileSync(fNew, '{}\n');
    const tenDaysAgo = new Date(Date.now() - 10 * 86400 * 1000);
    fs.utimesSync(fOld, tenDaysAgo, tenDaysAgo);
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filtered = await api.ccPrepareFilteredDir(['daily', '--since', today, '--json']);
    assert(filtered, 'ccPrepareFilteredDir doit creer un dossier filtre');
    assert.strictEqual(fs.existsSync(path.join(filtered, 'projects', 'projA', 'new.jsonl')), true, 'fichier recent inclus');
    assert.strictEqual(fs.existsSync(path.join(filtered, 'projects', 'projA', 'old.jsonl')), false, 'fichier ancien exclu');
    fs.rmSync(filtered, { recursive: true, force: true });
    console.log('OK   5/5 ccPrepareFilteredDir (hardlinks recents inclus, anciens exclus)');
    console.log('TOUT OK (ccusage-lock)');
  } finally {
    for (const p of kids) { try { process.kill(-p, 'SIGKILL'); } catch (e) { try { process.kill(p, 'SIGKILL'); } catch (e2) {} } }
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(cacheTmp, { recursive: true, force: true });
  }
})();
