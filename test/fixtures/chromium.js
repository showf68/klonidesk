// Chromium sans ecran des tests KloniDesk : arrete EN ENTIER (groupe de processus) a la sortie du test, quelle qu'elle soit.
// 06/12/2026 (serveur sature, charge 28) : 3 Chromium de tests restaient ORPHELINS (PPID 1, etat D). Deux causes :
// ch.kill('SIGKILL') ne visait que le processus principal (zygote, rendus, crashpad survivaient), et il n'etait appele
// qu'en fin NORMALE du test (exception, Ctrl+C ou SIGTERM = navigateur abandonne).
// Remede : groupe a lui (hors Windows) + arret du groupe a la sortie (exit, SIGINT, SIGTERM, SIGHUP).
// Un test tue par SIGKILL ne peut rien faire : le ramasse-orphelins du serveur prend le relais (src/22-garde-memoire.js).
'use strict';
const { spawn, execFileSync } = require('child_process');
const IS_WIN = process.platform === 'win32';
const live = new Set();

function killGroup(ch) {
  if (!ch || !ch.pid || !live.has(ch)) return;
  live.delete(ch);
  try {
    if (IS_WIN) execFileSync('taskkill', ['/PID', String(ch.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-ch.pid, 'SIGKILL'); // le groupe survit a son chef : -pid atteint aussi les enfants restes
  } catch (e) { /* groupe deja vide */ }
}

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  process.on('exit', () => { for (const ch of [...live]) killGroup(ch); });
  for (const [sig, n] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) {
    process.on(sig, () => { for (const ch of [...live]) killGroup(ch); process.exit(128 + n); });
  }
}

const fs = require('fs');
function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  if (IS_WIN) {
    for (const p of ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']) {
      if (fs.existsSync(p)) return p;
    }
  }
  return '/usr/bin/chromium';
}
// Meme appel que spawn(CHROMIUM, args, { stdio: 'ignore' }) ; ch.kill() arrete tout le groupe.
function spawnChromium(args) {
  hook();
  const ch = spawn(findChromium(), args, { stdio: 'ignore', detached: !IS_WIN });
  live.add(ch);
  ch.kill = () => { killGroup(ch); return true; };
  return ch;
}

module.exports = { spawnChromium };
