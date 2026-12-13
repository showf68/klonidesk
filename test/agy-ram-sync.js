'use strict';
// Test bout-en-bout de tools/agy-ram-sync.py (migration SD -> RAM, sauvegarde SQLite WAL atomique,
// reprise apres perte de la RAM / reboot, garde anti-ecrasement si RAM vide, refus si FD ouvert).
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync, spawn } = require('child_process');

const PY = 'python3';
const SCRIPT = path.join(__dirname, '..', 'tools', 'agy-ram-sync.py');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-ram-test-'));
const homesDir = path.join(base, 'google-homes');
const ramDir = path.join(base, 'shm-ram');
const home = 'acct01';
const cdir = path.join(homesDir, home, '.gemini', 'antigravity-cli');

let ok = 0, ko = 0;
function check(cond, msg) {
  if (cond) { console.log('  OK   ', msg); ok++; }
  else { console.error('  ECHEC', msg); ko++; }
}
function run(args, expectFail) {
  try {
    const out = execFileSync(PY, [SCRIPT, ...args], { encoding: 'utf8' });
    return JSON.parse(out.trim());
  } catch (e) {
    if (expectFail && e.stdout) return JSON.parse(e.stdout.trim());
    throw e;
  }
}

try {
  // 1) Creer un faux compte avec OAuth + DB SQLite WAL + brain
  fs.mkdirSync(path.join(cdir, 'conversations'), { recursive: true });
  fs.mkdirSync(path.join(cdir, 'brain', 'conv-1'), { recursive: true });
  fs.mkdirSync(path.join(cdir, 'log'), { recursive: true });
  fs.writeFileSync(path.join(cdir, 'antigravity-oauth-token'), 'SECRET_OAUTH_TOKEN');
  fs.writeFileSync(path.join(cdir, 'brain', 'conv-1', 'transcript.jsonl'), '{"step":1}\n');
  fs.writeFileSync(path.join(cdir, 'log', 'old.log'), 'hello\n');
  execFileSync(PY, ['-c', `
import sqlite3
con = sqlite3.connect(${JSON.stringify(path.join(cdir, 'conversations', 'conv-1.db'))})
con.execute('PRAGMA journal_mode=WAL')
con.execute('CREATE TABLE msgs(id INTEGER PRIMARY KEY, txt TEXT)')
con.execute("INSERT INTO msgs(txt) VALUES ('avant_migration')")
con.commit()
con.close()
`]);

  // 2) Temoin de securite : si un processus tient un FD ouvert dans conversations/, migrate REFUSE
  const holder = spawn(PY, ['-c', `import time; f=open(${JSON.stringify(path.join(cdir, 'conversations', 'conv-1.db'))}, 'rb'); print('OPEN', flush=True); time.sleep(10)`]);
  execFileSync(PY, ['-c', 'import time; time.sleep(0.3)']);
  const refused = run(['migrate', homesDir, ramDir], true);
  holder.kill('SIGKILL');
  check(!refused.ok && refused.error === 'processus_actifs', '1) temoin securite : migrate refuse si FD ouvert');

  // 3) Migration reelle (aucun FD ouvert)
  execFileSync(PY, ['-c', 'import time; time.sleep(0.2)']);
  const mig = run(['migrate', homesDir, ramDir]);
  check(mig.ok && mig.migrated.length === 1 && mig.migrated[0].dbs === 1, '2) migrate SD -> RAM reussi (1 db, 1 fichier brain)');
  check(fs.lstatSync(path.join(cdir, 'conversations')).isSymbolicLink(), '2) conversations/ est un symlink vers RAM');
  check(fs.lstatSync(path.join(cdir, 'brain')).isSymbolicLink(), '2) brain/ est un symlink vers RAM');
  check(fs.lstatSync(path.join(cdir, 'log')).isSymbolicLink() && fs.readlinkSync(path.join(cdir, 'log')).startsWith(ramDir), '2) log/ est un symlink dans ramDir (jamais /tmp)');
  check(!fs.lstatSync(path.join(cdir, 'antigravity-oauth-token')).isSymbolicLink() && fs.readFileSync(path.join(cdir, 'antigravity-oauth-token'), 'utf8') === 'SECRET_OAUTH_TOKEN', '2) antigravity-oauth-token intact sur SD (jamais symlink)');

  // 4) Ecriture WAL live en RAM + sync atomique vers SD
  execFileSync(PY, ['-c', `
import sqlite3
con = sqlite3.connect(${JSON.stringify(path.join(cdir, 'conversations', 'conv-1.db'))})
con.execute('PRAGMA journal_mode=WAL')
con.execute("INSERT INTO msgs(txt) VALUES ('ecrit_en_ram')")
con.commit()
con.close()
`]);
  fs.writeFileSync(path.join(cdir, 'brain', 'conv-1', 'transcript.jsonl'), '{"step":1}\n{"step":2}\n');
  const sy = run(['sync', homesDir, ramDir]);
  check(sy.ok && sy.dbs === 1 && sy.files === 1 && sy.errors.length === 0, '3) sync RAM -> SD copie 1 db WAL + 1 fichier brain sans erreur');

  // 5) 2e sync sans changement : 0 ecriture (incremental)
  const sy2 = run(['sync', homesDir, ramDir]);
  check(sy2.ok && sy2.dbs === 0 && sy2.files === 0, '4) 2e sync sans changement = 0 ecriture');

  // 6) Simulation reboot : on EFFACE toute la RAM -> sync ne doit JAMAIS ecraser la SD ; init doit restaurer tout
  fs.rmSync(ramDir, { recursive: true, force: true });
  const syEmpty = run(['sync', homesDir, ramDir]);
  check(syEmpty.ok && syEmpty.dbs === 0 && syEmpty.files === 0, '5) garde reboot : sync sur RAM vide ne touche jamais la SD');
  const ini = run(['init', homesDir, ramDir]);
  check(ini.ok && ini.restored === 1, '6) init apres reboot restaure SD -> RAM');
  const rows = execFileSync(PY, ['-c', `
import sqlite3, json
con = sqlite3.connect(${JSON.stringify(path.join(cdir, 'conversations', 'conv-1.db'))})
print(json.dumps([r[0] for r in con.execute('SELECT txt FROM msgs ORDER BY id').fetchall()]))
`], { encoding: 'utf8' }).trim();
  check(rows === '["avant_migration", "ecrit_en_ram"]', '6) donnees SQLite integralement retrouvees apres reboot (' + rows + ')');
  check(fs.readFileSync(path.join(cdir, 'brain', 'conv-1', 'transcript.jsonl'), 'utf8').includes('"step":2'), '6) fichier brain retrouve apres reboot');

  // 7) Status JSON
  const st = run(['status', homesDir, ramDir]);
  check(st.ok && st.homes.length === 1 && st.homes[0].inRam && st.homes[0].oauthOnSd, '7) status signale inRam=true et oauthOnSd=true');

  // 8) Non-regression 13/12 : si agy remplace le symlink brain/ par un vrai dossier alors que conversations/
  //    est deja vivant en RAM, init doit fusionner brain/ et reposer le symlink SANS jamais ecraser conversations/
  execFileSync(PY, ['-c', `
import sqlite3
con = sqlite3.connect(${JSON.stringify(path.join(cdir, 'conversations', 'conv-1.db'))})
con.execute("INSERT INTO msgs(txt) VALUES ('vivant_en_ram')")
con.commit()
con.close()
`]);
  fs.unlinkSync(path.join(cdir, 'brain'));
  fs.mkdirSync(path.join(cdir, 'brain', 'conv-2'), { recursive: true });
  fs.writeFileSync(path.join(cdir, 'brain', 'conv-2', 'note.txt'), 'nouveau_brain');
  const iniRep = run(['init', homesDir, ramDir]);
  check(iniRep.ok && iniRep.restored === 1, '8) init repare un symlink brain/ remplace par un vrai dossier');
  check(fs.lstatSync(path.join(cdir, 'brain')).isSymbolicLink(), '8) brain/ est de nouveau un symlink vers RAM');
  check(fs.readFileSync(path.join(cdir, 'brain', 'conv-2', 'note.txt'), 'utf8') === 'nouveau_brain', '8) nouveau fichier brain/ fusionne en RAM');
  const rowsAfter = execFileSync(PY, ['-c', `
import sqlite3, json
con = sqlite3.connect(${JSON.stringify(path.join(cdir, 'conversations', 'conv-1.db'))})
print(json.dumps([r[0] for r in con.execute('SELECT txt FROM msgs ORDER BY id').fetchall()]))
`], { encoding: 'utf8' }).trim();
  check(rowsAfter === '["avant_migration", "ecrit_en_ram", "vivant_en_ram"]', '8) conversations/ en RAM NON ecrase par SD (' + rowsAfter + ')');
  const iniRep2 = run(['init', homesDir, ramDir]);
  check(iniRep2.ok && iniRep2.restored === 0, '8) 2e init apres reparation = instantane (restored=0)');
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}

console.log('\nTotal : ' + ok + ' OK, ' + ko + ' ECHEC');
process.exit(ko ? 1 : 0);
