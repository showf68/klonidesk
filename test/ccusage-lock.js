// Test du verrou et du garde-fou ccusage (src/06-couts.js, 13/12/2026) :
// 1) ccFindCachedBin : trouve le binaire natif si version FIGEE exacte, refuse une autre version
// 2) ccLockedByOther : verrou avec parent mort + enfant vivant frais => bloque ; enfant vivant > 3 min => tue et libere
// 3) ccScanLinux : fauche un vrai orphelin (PPID=1) et signale « occupe » sans tuer un processus non-orphelin.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawn, execFileSync } = require('child_process');
if (process.platform !== 'linux') { console.log('SKIP (test Linux /proc)'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-cc-'));
const lockFile = path.join(tmp, 'cc.lock');
const logs = [];
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

const src = fs.readFileSync(path.join(__dirname, '..', 'src', '06-couts.js'), 'utf8')
  .replace(/^'use strict';/, '')
  .replace(/const CC_LOCK = [^\n]*\n/, 'const CC_LOCK = __LOCK;\n')
  .replace(/process\.on\('exit', ccKillChild\);/, '');
const g = { fs, os, path, spawn, IS_WIN: false, alive, log: (...a) => logs.push(a.join(' ')), __LOCK: lockFile, PROJECTS_DIR: tmp, UUID_RE: /./, sessionTitle: () => '' };
const api = new Function(...Object.keys(g), src + '\nreturn { CCUSAGE_VER, ccFindCachedBin, ccScanLinux, ccLockedByOther };')(...Object.values(g));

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
    console.log('OK   1/3 ccFindCachedBin (version exacte acceptee, version etrangere refusee)');

    // 2) Verrou avec parent mort (PID inexistant) mais enfant encore vivant
    const sleeper = spawn('sleep', ['30'], { detached: true });
    kids.push(sleeper.pid);
    fs.writeFileSync(lockFile, '9999999 ' + Date.now() + ' ' + sleeper.pid);
    assert.strictEqual(api.ccLockedByOther(), true, 'enfant vivant frais doit bloquer meme si parent mort');
    assert.strictEqual(alive(sleeper.pid), true, 'enfant frais ne doit pas etre tue');

    // Meme enfant, mais verrou vieux de 5 min => doit etre tue
    fs.writeFileSync(lockFile, '9999999 ' + (Date.now() - 300000) + ' ' + sleeper.pid);
    const afterStale = api.ccLockedByOther();
    await new Promise(r => setTimeout(r, 150));
    assert.strictEqual(alive(sleeper.pid), false, 'enfant perime (> 3 min) doit etre tue');
    assert.strictEqual(afterStale, false, 'apres fauchage de l enfant perime, pas de doublon');
    console.log('OK   2/3 ccLockedByOther (enfant frais bloque, enfant perime tue)');

    // 3) ccScanLinux : vrai orphelin PPID=1 fauche vs processus non-orphelin preserve et signale occupe
    const orphPid = Number(execFileSync(process.execPath, ['-e',
      'const c = require("child_process").spawn(process.execPath, ["-e", "setTimeout(()=>{}, 30000)", "--", "@ccusage/ccusage-test-orphan"], { detached: true, stdio: "ignore" }); c.unref(); console.log(c.pid);'
    ], { encoding: 'utf8' }).trim());
    kids.push(orphPid);
    // Attendre que le parent intermediaire sorte et que le noyau rattache l'orphelin a PID 1
    for (let i = 0; i < 20; i++) {
      const st = fs.readFileSync('/proc/' + orphPid + '/stat', 'utf8');
      if (Number(st.slice(st.lastIndexOf(')') + 2).split(' ')[1]) === 1) break;
      await new Promise(r => setTimeout(r, 50));
    }
    const busyOrph = api.ccScanLinux(-1); // limite -1 s : tout orphelin PPID=1 est fauche
    await new Promise(r => setTimeout(r, 150));
    assert.strictEqual(alive(orphPid), false, 'orphelin PPID=1 doit etre fauche par ccScanLinux');
    assert.strictEqual(busyOrph, false, 'apres fauchage du seul orphelin, machine libre');

    // Temoin negatif : processus non-orphelin (son parent est ce test) => signale occupe et NON tue
    const live = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 30000)', '--', '@ccusage/ccusage-test-live']);
    kids.push(live.pid);
    await new Promise(r => setTimeout(r, 100));
    const busyLive = api.ccScanLinux(-1);
    assert.strictEqual(busyLive, true, 'processus non-orphelin doit bloquer un doublon');
    assert.strictEqual(alive(live.pid), true, 'processus non-orphelin ne doit PAS etre tue');
    live.kill('SIGKILL');
    console.log('OK   3/3 ccScanLinux (orphelin PPID=1 fauche, processus vivant preserve et bloque doublon)');
    console.log('TOUT OK (ccusage-lock)');
  } finally {
    for (const p of kids) { try { process.kill(-p, 'SIGKILL'); } catch (e) { try { process.kill(p, 'SIGKILL'); } catch (e2) {} } }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
