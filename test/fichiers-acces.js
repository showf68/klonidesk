// Test /api/file et /api/dir (src/45-explorateur-fichiers.js + src/14-routes-http.js), 08/12/2026.
// Verifie les acces legitimes (brain Antigravity, dossiers non-caches sous HOME / google-homes, HEAD, UTF-8)
// ET les refus stricts de securite (oauth-token, dotfiles, .ssh, var-conf*, server.json, symlinks sortants, /etc/passwd).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-fs-test-'));
const HOME_DIR = os.homedir();
const HOME_TMP = path.join(HOME_DIR, 'kloni-fstest-' + process.pid);
const HOME_CONF = path.join(HOME_DIR, 'var-conf-fstest-' + process.pid);
const PORT = 46400 + Math.floor(Math.random() * 500);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ok = true;
const check = (name, cond, detail) => {
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : ' -> ' + JSON.stringify(detail)));
  if (!cond) ok = false;
};

async function startServer() {
  const env = Object.assign({}, process.env, {
    KLONIDESK_DATA: DATA,
    KLONIDESK_NO_RC: '1',
    KLONIDESK_NO_CCU: '1',
    KLONIDESK_NO_ALERTS: '1',
    KLONIDESK_NO_HEALTH: '1',
    KLONIDESK_LOGIN_GATE: 'off'
  });
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env, windowsHide: true, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    try {
      const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8'));
      if (st.pid === srv.pid) return { srv, token: st.token };
    } catch (e) { /* demarrage */ }
  }
  srv.kill();
  throw new Error('serveur non demarre');
}

async function run() {
  // Preparer arborescence de test
  const gHome = path.join(DATA, 'google-homes', 'acc1');
  const brainScratch = path.join(gHome, '.gemini', 'antigravity-cli', 'brain', 'conv-1', 'scratch');
  const gUserDir = path.join(gHome, 'appel_sonde');
  fs.mkdirSync(brainScratch, { recursive: true });
  fs.mkdirSync(gUserDir, { recursive: true });
  fs.mkdirSync(HOME_TMP, { recursive: true });
  fs.mkdirSync(HOME_CONF, { recursive: true });

  const fBrain = path.join(brainScratch, 'billet_test.pdf');
  const fBrainUtf = path.join(brainScratch, 'rapport_été.pdf');
  const fGUser = path.join(gUserDir, 'cours.pdf');
  const fHomeOk = path.join(HOME_TMP, 'L-huile.pdf');
  const fOauth = path.join(gHome, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
  const fDotClaude = path.join(gHome, '.claude.json');
  const fHomeConf = path.join(HOME_CONF, 'secret.txt');
  const fEnvLocal = path.join(HOME_TMP, '.env.local');
  const fSymlink = path.join(brainScratch, 'leak.txt');

  fs.writeFileSync(fBrain, '%PDF-1.4 test');
  fs.writeFileSync(fBrainUtf, '%PDF-1.4 utf8');
  fs.writeFileSync(fGUser, '%PDF-1.4 guser');
  fs.writeFileSync(fHomeOk, '%PDF-1.4 home');
  fs.writeFileSync(fOauth, 'SECRET_OAUTH');
  fs.writeFileSync(fDotClaude, '{"secret":1}');
  fs.writeFileSync(fHomeConf, 'SECRET_CONF');
  fs.writeFileSync(fEnvLocal, 'SECRET=1');
  try { fs.symlinkSync(fOauth, fSymlink); } catch (e) { /* win */ }

  // Conversation Google effacee apres 7 jours : ses fichiers sont ranges dans google-fichiers/ (22/12)
  const GONE = '01234567-89ab-4def-8123-456789abcdef', OTHER = 'fedcba98-7654-4321-8fed-cba987654321';
  const kept = path.join(DATA, 'google-fichiers', '2026-12', GONE), oldBrain = path.join(gHome, '.gemini', 'antigravity-cli', 'brain');
  fs.mkdirSync(path.join(kept, 'scratch'), { recursive: true }); fs.mkdirSync(path.join(kept, 'user_uploaded'), { recursive: true });
  fs.writeFileSync(path.join(kept, 'scratch', 'billet.pdf'), '%PDF-1.4 garde');
  fs.writeFileSync(path.join(kept, 'user_uploaded', 'photo.pdf'), '%PDF-1.4 photo');
  fs.writeFileSync(path.join(kept, 'scratch', '.env'), 'SECRET=1');
  try { fs.symlinkSync(fOauth, path.join(kept, 'scratch', 'leak.txt')); } catch (e) { /* win */ }

  const { srv, token } = await startServer();
  const base = 'http://127.0.0.1:' + PORT;
  const hdrs = { 'X-Kloni-Token': token };
  const getF = (p, extra, method) => fetch(base + '/api/file?p=' + encodeURIComponent(p) + (extra || ''), { method: method || 'GET', headers: hdrs });

  try {
    // POSITIFS
    const rHead = await getF(fBrain, '', 'HEAD');
    check('HEAD sur PDF dans google-homes/.../brain/.../scratch -> 200 PDF', rHead.status === 200 && /application\/pdf/.test(rHead.headers.get('content-type') || ''), rHead.status);

    const rDl = await getF(fBrain, '&dl=1');
    check('GET ?dl=1 sur PDF dans brain/scratch -> 200 + attachment', rDl.status === 200 && /^attachment/.test(rDl.headers.get('content-disposition') || '') && (await rDl.text()) === '%PDF-1.4 test', rDl.status);

    const rUtf = await getF(fBrainUtf, '&dl=1', 'HEAD');
    check('Content-Disposition UTF-8 (filename*=UTF-8)', rUtf.status === 200 && (rUtf.headers.get('content-disposition') || '').includes("filename*=UTF-8''rapport_%C3%A9t%C3%A9.pdf"), rUtf.headers.get('content-disposition'));

    const rGUser = await getF(fGUser);
    check('GET sur dossier non-cache dans google-homes/* -> 200', rGUser.status === 200, rGUser.status);

    const rHomeOk = await getF(fHomeOk);
    check('GET sur dossier non-cache dans HOME -> 200', rHomeOk.status === 200, rHomeOk.status);

    const rTildeOk = await getF('~/' + path.basename(HOME_TMP) + '/L-huile.pdf');
    check('GET avec chemin tilde ~/... -> 200', rTildeOk.status === 200, rTildeOk.status);

    const rTildeDot = await getF('~/.bashrc');
    check('TEMOIN REFUS : tilde ~/.bashrc -> 404', rTildeDot.status === 404, rTildeDot.status);

    const rDir = await fetch(base + '/api/dir?p=' + encodeURIComponent(brainScratch), { headers: hdrs });
    const dDir = await rDir.json();
    check('/api/dir sur brain/scratch -> 200 + liste billet_test.pdf', rDir.status === 200 && Array.isArray(dDir.list) && dDir.list.some(x => x.n === 'billet_test.pdf'), dDir);

    const rKept = await getF(path.join(kept, 'scratch', 'billet.pdf'));
    check('Fichier garde (google-fichiers) -> 200', rKept.status === 200 && (await rKept.text()) === '%PDF-1.4 garde', rKept.status);
    const rOld = await getF(path.join(oldBrain, GONE, 'scratch', 'billet.pdf'));
    check('Ancien lien brain/<conversation effacee>/scratch -> fichier garde', rOld.status === 200 && (await rOld.text()) === '%PDF-1.4 garde', rOld.status);
    const rUp = await getF(path.join(oldBrain, GONE, '.user_uploaded', 'photo.pdf'));
    check('Ancien lien .user_uploaded -> fichier garde', rUp.status === 200 && (await rUp.text()) === '%PDF-1.4 photo', rUp.status);
    const rKd = await (await fetch(base + '/api/dir?p=' + encodeURIComponent(path.join(DATA, 'google-fichiers')), { headers: hdrs })).json();
    check('/api/dir sur google-fichiers -> liste les mois', Array.isArray(rKd.list) && rKd.list.some(x => x.n === '2026-12') && !rKd.up, rKd);

    // NEGATIFS (SECURITE)
    check('TEMOIN REFUS : ancien lien inconnu -> 404', (await getF(path.join(oldBrain, OTHER, 'scratch', 'billet.pdf'))).status === 404);
    check('TEMOIN REFUS : ancien lien avec .. -> 404', (await getF(oldBrain + '/' + GONE + '/../../../server.json')).status === 404);
    check('TEMOIN REFUS : .env garde -> 404', (await getF(path.join(oldBrain, GONE, 'scratch', '.env'))).status === 404);
    if (process.platform !== 'win32') check('TEMOIN REFUS : lien garde vers oauth-token -> 404', (await getF(path.join(oldBrain, GONE, 'scratch', 'leak.txt'))).status === 404);
    check('TEMOIN REFUS : antigravity-oauth-token -> 404', (await getF(fOauth)).status === 404);
    check('TEMOIN REFUS : google-homes/.claude.json -> 404', (await getF(fDotClaude)).status === 404);
    check('TEMOIN REFUS : HOME/.ssh/id_rsa -> 404', (await getF(path.join(HOME_DIR, '.ssh', 'id_rsa'))).status === 404);
    check('TEMOIN REFUS : HOME/.bashrc -> 404', (await getF(path.join(HOME_DIR, '.bashrc'))).status === 404);
    check('TEMOIN REFUS : HOME/var-conf-* -> 404', (await getF(fHomeConf)).status === 404);
    check('TEMOIN REFUS : .env.local -> 404', (await getF(fEnvLocal)).status === 404);
    check('TEMOIN REFUS : DATA_DIR/server.json -> 404', (await getF(path.join(DATA, 'server.json'))).status === 404);
    if (fs.existsSync(fSymlink)) check('TEMOIN REFUS : symlink dans brain -> oauth-token -> 404', (await getF(fSymlink)).status === 404);
    if (process.platform !== 'win32') check('TEMOIN REFUS : /etc/passwd -> 404', (await getF('/etc/passwd')).status === 404);

    // fpParse : plages #L10-L20 et file:///C:/...
    const fpSrc = fs.readFileSync(path.join(ROOT, 'web', 'js', '59-explorateur-fichiers-droite.js'), 'utf8');
    const fnSrc = fs.readFileSync(path.join(ROOT, 'web', 'js', '03-markdown-petit-moteur-maison.js'), 'utf8').match(/function fpParse\(raw\)[\s\S]*?\n\}/)[0];
    const fpParse = new Function(fnSrc + '; return fpParse;')();
    const pRange = fpParse('file:///home/klonidesk/dev/ICALL/CLAUDE.md#L10-L20');
    check('fpParse #L10-L20 -> chemin propre + ligne 10', pRange.p === '/home/klonidesk/dev/ICALL/CLAUDE.md' && pRange.line === 10, pRange);
    const pWin = fpParse('file:///C:/dev/ICALL/notes.md#L5');
    check('fpParse file:///C:/... -> C:/... sans slash initial', pWin.p === 'C:/dev/ICALL/notes.md' && pWin.line === 5, pWin);
    const crSrc = fpSrc.match(/function fpCrumbs\(p, isDir\)[\s\S]*?\n\}/)[0];
    const fpCrumbs = new Function('esc', crSrc + '; return fpCrumbs;')(s => String(s));
    const crTilde = fpCrumbs('~/bd-huile/L-huile.pdf', false);
    check('fpCrumbs ~/... sans slash initial devant ~', crTilde.includes('data-d="~/bd-huile"') && !crTilde.includes('data-d="/~/'), crTilde);
    const crWin = fpCrumbs('C:\\dev\\ICALL\\CLAUDE.md', false);
    check('fpCrumbs Windows C:\\... coupe sur \\ sans slash initial', crWin.includes('data-d="C:/dev/ICALL"') && !crWin.includes('data-d="/C:'), crWin);
  } finally {
    try { srv.kill(); } catch (e) { /* arrete */ }
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tmp */ }
    try { fs.rmSync(HOME_TMP, { recursive: true, force: true }); } catch (e) { /* tmp */ }
    try { fs.rmSync(HOME_CONF, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  }
  console.log(ok ? 'TOUT OK' : 'ECHEC');
  process.exit(ok ? 0 : 1);
}

run().catch(e => { console.error(e); process.exit(1); });
