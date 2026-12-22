// Version publique (06/12/2026) : le jeton de connexion Claude n'est LU que si claudeToken:true ; la connexion se voit par sa
// seule presence ; personal.json / actions.json viennent d'un dossier prive hors du depot (personalDir). Usage : node test/version-publique.js
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-pub-'));
let ok = true; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };
const W = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const SRC = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

function load(cfg) {
  const home = path.join(tmp, 'home'), data = path.join(tmp, 'data');
  W(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'JETON-SECRET', refreshToken: 'R', expiresAt: Date.now() + 3600e3 } }));
  W(path.join(data, 'accounts', 'acc1', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'JETON-2', refreshToken: 'R2' } }));
  W(path.join(data, 'accounts', 'vide', '.credentials.json'), '{}');
  const ctx = { require, process, Buffer, console, JSON, Object, Array, String, Date, Math, Set, Map, RegExp, Number, fs, path, os,
    HOME: home, DATA_DIR: data, IS_WIN: process.platform === 'win32', SETTINGS: {}, CONFIG: cfg, log: () => {} };
  vm.createContext(ctx);
  vm.runInContext(SRC('03-comptes.js') + '\n;this.accCreds = accCreds; this.accHasCreds = accHasCreds;', ctx);
  return ctx;
}
const main = { alias: 'principal', kind: 'main' }, acc1 = { alias: 'a1', kind: 'login', id: 'acc1' }, vide = { alias: 'v', kind: 'login', id: 'vide' };

let c = load({});
check('par defaut : jeton JAMAIS lu (accCreds = null)', c.accCreds(main) === null && c.accCreds(acc1) === null);
check('par defaut : connexion vue par sa presence', c.accHasCreds(main) === true && c.accHasCreds(acc1) === true);
check('TEMOIN identifiants vides : pas connecte', c.accHasCreds(vide) === false);
c = load({ claudeToken: true });
check('claudeToken:true (proprietaire) : jeton lu comme avant', (c.accCreds(main) || {}).accessToken === 'JETON-SECRET' && (c.accCreds(acc1) || {}).accessToken === 'JETON-2', c.accCreds(main));

// Aucun autre chemin de lecture du jeton que accCreds / la dictee gardee (grep du code)
const all = fs.readdirSync(path.join(__dirname, '..', 'src')).filter(f => f.endsWith('.js')).map(f => [f, SRC(f)]);
const raw = all.filter(([f, s]) => /claudeAiOauth/.test(s)).map(([f]) => f).sort();
check('lecture brute de claudeAiOauth seulement dans 03 (garde) et 07 (dictee gardee)', raw.join(',') === '03-comptes.js,07-dictee.js', raw);
check('dictee : garde claudeToken avant la lecture', /claudeToken !== true\) return null;[^\n]*\r?\n[^\n]*claudeAiOauth/.test(SRC('07-dictee.js')));
check('jeton de l\'environnement (23) garde', /if \(CONFIG\.claudeToken === true\) \{\s*if \(process\.env\.CLAUDE_CODE_OAUTH_TOKEN/.test(SRC('23-derniers-modeles.js')));
check('compte « jeton » refuse sans claudeToken (14)', /op === 'add-token' && CONFIG\.claudeToken !== true\) return json\(res, 403/.test(SRC('14-routes-http.js')));

// personalDir : personal.json lu dans le dossier prive, pas dans le depot
const priv = path.join(tmp, 'prive'); W(path.join(priv, 'personal.json'), JSON.stringify({ userName: 'Proprio' })); W(path.join(priv, 'actions.json'), '[{"label":"x","prompt":"/x"}]');
const data2 = path.join(tmp, 'data2'); W(path.join(data2, 'config.json'), JSON.stringify({ personalDir: priv }));
const env = Object.assign({}, process.env, { KLONIDESK_DATA: data2 }); delete env.KLONIDESK_PERSONAL_DIR;
const c2 = { require, process: Object.assign(Object.create(process), { env, argv: ['node', 'kloni.js'] }), Buffer, console, JSON, Object, Array, String, Date, Math, Set, Map, RegExp, Number, setTimeout, setInterval: () => ({ unref() {} }), clearTimeout, __dirname: path.join(tmp, 'depot') };
vm.createContext(c2);
try { vm.runInContext(SRC('01-config.js') + '\n;this.CONFIG = CONFIG; this.personalFile = personalFile;', c2); } catch (e) { check('chargement de 01-config', false, e.message); }
check('personalDir : personal.json pris dans le dossier prive', c2.CONFIG && c2.CONFIG.userName === 'Proprio', c2.CONFIG && c2.CONFIG.userName);
check('personalDir : actions.json aussi', c2.personalFile && c2.personalFile('actions.json') === path.join(priv, 'actions.json'), c2.personalFile && c2.personalFile('actions.json'));

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
console.log(ok ? 'TOUT OK' : 'ECHECS'); process.exit(ok ? 0 : 1);
