// Essai de src/38-superchrome-repos.js sur le serveur (Linux), avec un Chromium A PART (port 9334, profil jetable)
// lance avec les memes options que superchrome.sh : le vrai SUPERCHROME (9333) n'est pas touche.
//  temoin 1 : une connexion CDP tenue ouverte => il ne doit PAS etre ferme ;
//  temoin 2 : connexion lachee => ferme apres le delai (processus parti), profil intact ;
//  temoin 3 : relance sur le meme profil => aucun ancien onglet rouvert.
// Usage : DISPLAY=:99 node test/superchrome-repos.js
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os'), { execFileSync, spawn } = require('child_process');
const PORT = 9334, PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-screpos-'));
process.env.KLONIDESK_SC_IDLE_MIN = '0.2'; process.env.KLONIDESK_SC_IDLE_TICK = '2000'; process.env.KLONIDESK_SC_PROFILE = PROFILE;
Object.assign(global, { require, path, os, fs, CONFIG: {}, IS_WIN: false, SC_PORT: PORT, log: (...a) => console.log('  [log]', ...a),
  execFileP: (cmd, args, opt) => new Promise(res => require('child_process').execFile(cmd, args, Object.assign({ encoding: 'utf8' }, opt || {}), (e, out) => res(e ? null : String(out)))) }); // meme aide que 01-config.js
const sleep = ms => new Promise(r => setTimeout(r, ms));
// curl et non fetch : un fetch garde une connexion keep-alive sur le port, que le module compterait comme une utilisation
const curl = p => execFileSync('curl', ['-s', '-f', '-m', '2', 'http://127.0.0.1:' + PORT + p], { encoding: 'utf8' });
const up = () => { try { curl('/json/version'); return true; } catch (e) { return false; } };
async function launch(urls) {
  spawn('chromium', ['--user-data-dir=' + PROFILE, '--remote-debugging-port=' + PORT, '--remote-debugging-address=127.0.0.1', '--no-first-run', '--no-default-browser-check',
    '--window-size=1280,900', '--password-store=basic'].concat(urls), { detached: true, stdio: 'ignore', env: Object.assign({}, process.env, { DISPLAY: process.env.DISPLAY || ':99' }) }).unref();
  for (let i = 0; i < 40 && !up(); i++) await sleep(500);
  await sleep(3000);
}
const pages = () => JSON.parse(curl('/json/list')).filter(x => x.type === 'page').map(x => x.url);
let rc = 1;
(async () => {
  try {
    // profil reglé comme le vrai SUPERCHROME : « reprendre la ou on s'etait arrete »
    fs.mkdirSync(path.join(PROFILE, 'Default'), { recursive: true });
    fs.writeFileSync(path.join(PROFILE, 'Default', 'Preferences'), JSON.stringify({ session: { restore_on_startup: 1 } }));
    // temoin NEGATIF : fermeture propre SANS fermer les onglets => ils reviennent a la relance (sinon le temoin 3 ne prouve rien)
    await launch(['https://example.com/', 'https://example.org/']);
    if (!up()) { console.log('ECHEC lancement'); return; }
    const ws0 = new WebSocket(JSON.parse(curl('/json/version')).webSocketDebuggerUrl); await new Promise(r => { ws0.onopen = r; });
    ws0.send(JSON.stringify({ id: 1, method: 'Browser.close' })); for (let i = 0; i < 30 && up(); i++) await sleep(500); await sleep(4000);
    await launch([]);
    const p0 = pages(); const t0 = p0.some(u => /example\.(com|org)/.test(u));
    console.log(t0 ? 'OK temoin negatif : sans fermeture des onglets, ils reviennent (' + p0.join(' ') + ')' : 'ECHEC temoin negatif : rien ne revient, le temoin 3 ne prouverait rien (' + p0.join(' ') + ')');
    console.log('lance, onglets :', pages().join(' '));
    vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', '38-superchrome-repos.js'), 'utf8'), { filename: '38-superchrome-repos.js' });
    const ws = new WebSocket(JSON.parse(curl('/json/version')).webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
    console.log('temoin 1 : connexion tenue 30 s (delai 12 s)');
    await sleep(30000);
    const t1 = up(); console.log(t1 ? 'OK temoin 1 : toujours lance' : 'ECHEC temoin 1 : ferme alors qu il etait utilise');
    ws.close();
    console.log('temoin 2 : connexion lachee, attente 70 s au plus');
    let t2 = false; for (let i = 0; i < 35; i++) { await sleep(2000); if (!up() && !scMainPids().length) { t2 = true; break; } }
    console.log(t2 ? 'OK temoin 2 : ferme et processus parti' : 'ECHEC temoin 2 : toujours lance');
    const t3 = fs.existsSync(path.join(PROFILE, 'Default'));
    console.log(t3 ? 'OK profil intact' : 'ECHEC profil absent');
    await launch([]);
    const p = pages(); const t4 = !p.some(u => /example\.(com|org)/.test(u));
    console.log(t4 ? 'OK temoin 3 : relance sans ancien onglet (' + p.join(' ') + ')' : 'ECHEC temoin 3 : onglets rouverts ' + p.join(' '));
    rc = t0 && t1 && t2 && t3 && t4 ? 0 : 1;
  } finally {
    for (const pid of typeof scMainPids === 'function' ? await scMainPids() : []) try { process.kill(pid, 'SIGTERM'); } catch (e) { /* parti */ }
    await sleep(3000); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
    process.exit(rc);
  }
})();
