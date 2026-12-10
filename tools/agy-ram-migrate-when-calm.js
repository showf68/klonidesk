'use strict';
// Attend qu'aucune session Google (agy) ne soit en cours de tour (« working »), arrete proprement
// les processus `agy` au repos (SIGTERM pour checkpoint WAL), puis migre google-homes vers /dev/shm
// via tools/agy-ram-sync.py migrate. Les sessions reprennent ensuite sur le prochain message via session/resume.
const fs = require('fs'), path = require('path'), http = require('http'), { execFileSync } = require('child_process');

const LD = process.env.KLONIDESK_DATA || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local'), 'KloniDesk') : path.join(require('os').homedir(), '.local', 'share', 'klonidesk')); // 11/12 : meme defaut que commande-kloni (d2fbf69)
const HOMES = path.join(LD, 'google-homes');
const RAM = process.argv[2] || '/dev/shm/kloni-ram/agy';
const SYNC = path.join(__dirname, 'agy-ram-sync.py');
const LOG = '/tmp/kloni-ram/migrate-when-calm.log';
const RES = '/tmp/kloni-ram/migrate-result.json';

fs.mkdirSync('/tmp/kloni-ram', { recursive: true });
const log = (...a) => {
  const line = '[' + new Date().toISOString() + '] ' + a.join(' ') + '\n';
  try { fs.appendFileSync(LOG, line); } catch (e) {}
  process.stdout.write(line);
};

function getList(st) {
  return new Promise((res, rej) => {
    const r = http.get({ host: '127.0.0.1', port: st.port, path: '/api/list', headers: { 'X-Kloni-Token': st.token } }, x => {
      let d = '';
      x.on('data', c => { d += c; if (d.includes('\n\n')) { x.destroy(); res(d); } });
      x.on('end', () => res(d));
    });
    r.on('error', rej);
  });
}

function liveAgyPids() {
  try {
    const out = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
    const pids = [];
    for (const l of out.split('\n')) {
      const m = l.match(/^\s*(\d+)\s+(.*)$/);
      if (!m) continue;
      const pid = Number(m[1]), cmd = m[2];
      if (pid === process.pid) continue;
      if (/\/agy(\s|$)/.test(cmd) && (cmd.includes(' acp') || cmd.includes(' -p '))) pids.push(pid);
    }
    return pids;
  } catch (e) { return []; }
}

(async () => {
  const st0 = JSON.parse(execFileSync('python3', [SYNC, 'status', HOMES, RAM], { encoding: 'utf8' }));
  if (st0.homes && st0.homes.length && st0.homes.every(h => h.inRam)) {
    log('Deja migre en RAM:', JSON.stringify(st0));
    fs.writeFileSync(RES, JSON.stringify({ already: true, status: st0 }, null, 2));
    return;
  }
  log('Attente fenetre calme (0 session Google working) pour migrer vers', RAM);
  const t0 = Date.now();
  for (let attempt = 1; attempt <= 6; attempt++) {
    let calm = 0;
    for (;;) {
      let busy = 1;
      try {
        const st = JSON.parse(fs.readFileSync(path.join(LD, 'server.json'), 'utf8'));
        const raw = await getList(st);
        const list = JSON.parse(raw.split('\n')[0].replace(/^data: /, ''));
        busy = list.filter(s => s.agy && s.status === 'working').length;
      } catch (e) { log('poll err:', e.message); }
      calm = busy === 0 ? calm + 1 : 0;
      if (calm >= 2) break; // 10 s de calme d'affilee
      if (Date.now() - t0 > 6 * 3600e3) { log('Timeout 6 h : abandon propre'); process.exit(2); }
      await new Promise(r => setTimeout(r, 5000));
    }

    // Arret propre (SIGTERM) des processus agy au repos pour liberer les FDs SQLite WAL proprement
    const pids = liveAgyPids();
    log('Fenetre calme (essai ' + attempt + ') : SIGTERM sur', pids.length, 'processus agy au repos:', pids.join(','));
    for (const pid of pids) { try { process.kill(pid, 'SIGTERM'); } catch (e) {} }
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 500));
      if (liveAgyPids().length === 0) break;
    }
    const rem = liveAgyPids();
    if (rem.length) {
      log('Encore presents apres 10 s -> SIGKILL:', rem.join(','));
      for (const pid of rem) { try { process.kill(pid, 'SIGKILL'); } catch (e) {} }
      await new Promise(r => setTimeout(r, 1000));
    }

    log('Lancement agy-ram-sync.py migrate (essai ' + attempt + ')...');
    let mig;
    try {
      const migOut = execFileSync('python3', [SYNC, 'migrate', HOMES, RAM], { encoding: 'utf8' }).trim();
      mig = JSON.parse(migOut);
    } catch (e) {
      try { mig = JSON.parse(String(e.stdout || '').trim()); } catch (e2) { mig = { ok: false, error: e.message }; }
    }
    if (mig && mig.ok) {
      const statusOut = execFileSync('python3', [SYNC, 'status', HOMES, RAM], { encoding: 'utf8' }).trim();
      const result = { at: new Date().toISOString(), attempt, migrate: mig, status: JSON.parse(statusOut) };
      fs.writeFileSync(RES, JSON.stringify(result, null, 2));
      log('MIGRATION TERMINEE:', JSON.stringify(mig));
      return;
    }
    log('Essai ' + attempt + ' reporte (' + (mig && mig.error || 'inconnu') + ') : nouvelle attente de fenetre calme...');
    await new Promise(r => setTimeout(r, 10000));
  }
  log('Echec apres 6 essais');
  process.exit(1);
})();
