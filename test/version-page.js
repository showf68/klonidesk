'use strict';
// Version de la page et paquet all.js / all.css (src/12) : un fichier inchange n'est JAMAIS relu, meme apres une relance ;
// un fichier modifie change la version ; la fabrication du paquet ne bloque pas le serveur (24/12, Grand Audit 04).
//   node test/version-page.js
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), zlib = require('zlib'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
let ko = 0; const ok = (t, c, x) => { console.log((c ? 'OK    ' : 'ECHEC ') + t + (c || x === undefined ? '' : ' : ' + x)); if (!c) ko++; };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-verpage-'));
const wait = ms => new Promise(r => setTimeout(r, ms));
fs.cpSync(path.join(ROOT, 'web'), path.join(D, 'web'), { recursive: true });
fs.mkdirSync(path.join(D, 'src')); fs.mkdirSync(path.join(D, 'data'));
fs.writeFileSync(path.join(D, 'kloni.js'), '// kloni'); fs.writeFileSync(path.join(D, 'src', '01.js'), '// un');
const old = new Date(Date.now() - 60000);
(function vieillir(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) vieillir(p); else fs.utimesSync(p, old, old); } })(D);
function serveur() { // un « demarrage » : le vrai fichier src/12, avec un disque et un compresseur qui comptent
  const n = { lus: 0, sync: 0 };
  const fsx = Object.assign({}, fs, { readFileSync: (f, ...a) => { if (!/^data/.test(path.relative(D, String(f)))) n.lus++; return fs.readFileSync(f, ...a); } });
  const zx = Object.assign({}, zlib, { constants: zlib.constants, brotliCompressSync: (...a) => { n.sync++; return zlib.brotliCompressSync(...a); }, gzipSync: (...a) => { n.sync++; return zlib.gzipSync(...a); } });
  const src = fs.readFileSync(path.join(ROOT, 'src', '12-page-et-versions.js'), 'utf8') + '\n;({ pageVer, serverVer, pageBundle, SERVER_VER });';
  const api = vm.runInNewContext(src, { fs: fsx, path, crypto, zlib: zx, process, Buffer, console, setTimeout, clearTimeout, require, __dirname: D, __filename: path.join(D, 'kloni.js'), DATA_DIR: path.join(D, 'data'), STATE_FILE: path.join(D, 'data', 'server.json') });
  return { api, n };
}
(async () => {
  const a = serveur(), v1 = a.api.pageVer();
  ok('1. une version sort (12 caracteres)', /^[0-9a-f]{12}$/.test(v1), v1);
  await wait(1100); a.n.lus = 0;
  const v1b = a.api.pageVer(), s1b = a.api.serverVer();
  ok('2. controle suivant : meme version', v1b === v1 && s1b === a.api.SERVER_VER);
  ok('3. controle suivant : aucun fichier relu', a.n.lus === 0, a.n.lus + ' lectures');
  a.n.sync = 0; let tours = 0; const tic = setInterval(() => tours++, 1);
  const b = await a.api.pageBundle(); clearInterval(tic);
  ok('4. paquet complet (js, css, modules, brotli et gzip relisibles)', b && b.js && b.css && Object.keys(b.mods).length > 0 && zlib.brotliDecompressSync(b.js.br).equals(b.js.raw) && zlib.gunzipSync(b.css.gzip).equals(b.css.raw));
  ok('5. le serveur continue de tourner pendant la fabrication', a.n.sync === 0 && tours > 3, a.n.sync + ' compressions bloquantes, ' + tours + ' tours');
  const [p, q] = [a.api.pageBundle(), a.api.pageBundle()];
  ok('6. deja pret : le meme paquet est rendu', (await p) === b && (await q) === b);
  await wait(3300); // ecriture differee des empreintes
  const c = serveur(); const vc = c.api.pageVer();
  ok('7. apres une relance : meme version, rien de relu', vc === v1 && c.n.lus === 0, vc + ' / ' + v1 + ', ' + c.n.lus + ' lectures');
  const f = path.join(D, 'web', 'js', fs.readdirSync(path.join(D, 'web', 'js')).find(x => x.endsWith('.js')));
  const avant = fs.readFileSync(f); const st = fs.statSync(f);
  const autre = Buffer.from(avant); autre[autre.length - 1] = autre[autre.length - 1] === 32 ? 10 : 32; // meme taille
  fs.writeFileSync(f, autre); fs.utimesSync(f, st.atime, st.mtime); // et meme date de modification
  await wait(1100); c.n.lus = 0;
  const v2 = c.api.pageVer();
  ok('8. un seul fichier change (meme taille, meme date) : la version change, lui seul est relu', v2 !== v1 && c.n.lus === 1, v2 + ', ' + c.n.lus + ' lectures');
  const b2 = await c.api.pageBundle(); ok('9. le paquet suit la nouvelle version', b2.ver === v2);
  fs.writeFileSync(f, avant); await wait(1100);
  ok('10. contenu remis : version d\'avant', c.api.pageVer() === v1);
  fs.writeFileSync(path.join(D, 'data', 'cache-empreintes.json'), '{casse'); const e = serveur();
  ok('11. cache illisible : memes versions, sans erreur', e.api.pageVer() === v1);
  fs.rmSync(D, { recursive: true, force: true });
  console.log(ko ? ko + ' ECHEC(S)' : 'TOUT OK'); process.exit(ko ? 1 : 0);
})().catch(e => { console.log('ECHEC ' + e.stack); process.exit(1); });
