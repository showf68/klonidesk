// Test du partage de ~/.claude par les comptes « connexion » (src/03-comptes.js accLinkShared, 06/12/2026). Usage : node test/comptes-liens.js
// Faux HOME et faux dossier de donnees : aucune vraie donnee touchee. Sous Windows sans mode developpeur, le lien symbolique
// classique echoue (EPERM) : c'est le TEMOIN de l'ancien comportement ; les jonctions et liens durs doivent passer.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-liens-'));
let ok = true; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };
const W = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const R = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return null; } };
const isLink = f => { try { return fs.lstatSync(f).isSymbolicLink(); } catch (e) { return false; } };
const real = f => { try { return fs.realpathSync(f); } catch (e) { return null; } };

function load(home, data) {
  const logs = [];
  const ctx = { require, process, Buffer, console, JSON, Object, Array, String, Date, Math, Set, Map, RegExp, Number, setTimeout, clearTimeout,
    fs, path, os, HOME: home, DATA_DIR: data, IS_WIN: process.platform === 'win32', SETTINGS: {}, log: (...a) => logs.push(a.join(' ')) };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '03-comptes.js'), 'utf8') + '\n;this.accLinkShared = accLinkShared;', ctx);
  return { ctx, logs };
}

// --- cas 1 : ~/.claude complet, compte avec des dossiers REELS deja crees par Claude (comme sur PC-A) ---
const home = path.join(tmp, 'home'), main = path.join(home, '.claude'), data = path.join(tmp, 'data'), acc = path.join(data, 'accounts', 'acc1');
W(path.join(main, 'settings.json'), '{"main":1}'); W(path.join(main, 'CLAUDE.md'), 'regles'); W(path.join(main, 'skills', 's1', 'SKILL.md'), 'skill');
W(path.join(main, 'projects', 'C--x', 'a.jsonl'), 'main a'); fs.mkdirSync(path.join(main, 'sessions'), { recursive: true });
W(path.join(acc, '.credentials.json'), 'jeton du compte'); W(path.join(acc, 'projects', 'C--x', 'b.jsonl'), 'compte b');
W(path.join(acc, 'projects', 'C--x', 'a.jsonl'), 'compte a (meme nom)'); W(path.join(acc, 'projects', 'C--y', 'c.jsonl'), 'compte c');
W(path.join(acc, 'sessions', '123.json'), '{"pid":123}');

let symErr = 'aucune'; try { fs.symlinkSync(path.join(main, 'skills'), path.join(tmp, 'essai-lien')); } catch (e) { symErr = e.code; }
console.log('      temoin : lien symbolique classique sur cette machine = ' + (symErr === 'aucune' ? 'permis (le bug ne se voit pas ici)' : symErr));

const { ctx, logs } = load(home, data);
ctx.accLinkShared(acc);
check('projects du compte = lien vers ~/.claude/projects', isLink(path.join(acc, 'projects')) && real(path.join(acc, 'projects')) === real(path.join(main, 'projects')), [isLink(path.join(acc, 'projects')), real(path.join(acc, 'projects'))]);
check('historique du compte rapatrie (b et C--y/c visibles depuis ~/.claude)', R(path.join(main, 'projects', 'C--x', 'b.jsonl')) === 'compte b' && R(path.join(main, 'projects', 'C--y', 'c.jsonl')) === 'compte c');
check('JAMAIS d\'ecrasement : a.jsonl de ~/.claude intact', R(path.join(main, 'projects', 'C--x', 'a.jsonl')) === 'main a');
check('nom deja pris mis de cote (rien de perdu)', R(path.join(data, 'accounts', 'acc1.avant-liens', 'projects', 'C--x', 'a.jsonl')) === 'compte a (meme nom)');
check('sessions fusionne + lie', isLink(path.join(acc, 'sessions')) && R(path.join(main, 'sessions', '123.json')) === '{"pid":123}');
check('reglages, CLAUDE.md, skills visibles depuis le compte', R(path.join(acc, 'settings.json')) === '{"main":1}' && R(path.join(acc, 'CLAUDE.md')) === 'regles' && R(path.join(acc, 'skills', 's1', 'SKILL.md')) === 'skill');
fs.writeFileSync(path.join(main, 'settings.json'), '{"main":2}');
check('reglages : une ecriture dans ~/.claude se voit dans le compte (meme fichier)', R(path.join(acc, 'settings.json')) === '{"main":2}');
check('identifiants du compte NON partages (prives)', !isLink(path.join(acc, '.credentials.json')) && R(path.join(acc, '.credentials.json')) === 'jeton du compte');
check('aucune erreur au journal', !logs.some(l => /^lien compte/.test(l)), logs);

// remplacement atomique (ce que font les editeurs) : le lien dur casse ; le plus recent gagne au passage suivant
if (process.platform === 'win32' && !isLink(path.join(acc, 'settings.json'))) {
  const tmpF = path.join(acc, 'settings.json.tmp'); fs.writeFileSync(tmpF, '{"compte":3}'); fs.renameSync(tmpF, path.join(acc, 'settings.json'));
  const t = new Date(Date.now() + 5000); fs.utimesSync(path.join(acc, 'settings.json'), t, t);
  ctx.accLinkShared(acc);
  check('lien dur casse par un remplacement : version la plus recente gardee et partagee', R(path.join(main, 'settings.json')) === '{"compte":3}' && R(path.join(acc, 'settings.json')) === '{"compte":3}');
}
const n0 = logs.length; ctx.accLinkShared(acc);
check('2e passage : rien a refaire, aucune erreur', logs.slice(n0).every(l => !/^lien compte/.test(l)), logs.slice(n0));

// --- cas 2 : profil SANS ~/.claude (1er lancement sur un compte connexion, comme le test « inconnu » du 25/11) ---
const home2 = path.join(tmp, 'home2'), acc2 = path.join(tmp, 'data2', 'accounts', 'acc2');
const l2 = load(home2, path.join(tmp, 'data2')); l2.ctx.accLinkShared(acc2);
check('sans ~/.claude : projects et sessions crees puis partages', isLink(path.join(acc2, 'projects')) && fs.existsSync(path.join(home2, '.claude', 'projects')) && isLink(path.join(acc2, 'sessions')));

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
console.log(ok ? 'TOUT OK' : 'ECHECS'); process.exit(ok ? 0 : 1);
