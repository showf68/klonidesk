'use strict';
// Un nom qui n'existe nulle part (24/12/2026) : `node --check` ne le voit pas, et un try/catch l'avale. Le serveur (src/, une seule portee) et la page
// (web/js/) passent au controle de TypeScript, installe A PART sur la machine de tests (jamais dans ce depot) :
//   mkdir -p ~/work/tsc && cd ~/work/tsc && npm i typescript@5 @types/node@24
// Usage : node test/noms-inconnus.js   (sans TypeScript : test saute, dit clairement)
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), T = process.env.TSC_DIR || path.join(os.homedir(), 'work', 'tsc'), TSC = path.join(T, 'node_modules', 'typescript', 'bin', 'tsc');
if (!fs.existsSync(TSC)) { console.log('SAUTE : TypeScript absent (' + TSC + ')'); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-noms-')), js = d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.js')).sort().map(f => path.join(ROOT, d, f));
const CONNUS = new Set(['chrome', 'meta', 'goLabel', 'finDeTour', 'goText', 'replyChoices', 'recommendedChoice']); // typeof avant usage, ou module partage 00-fin-de-tour.js
function controle(nom, files, node) { // un seul fichier, avec la correspondance des lignes
  const map = []; let txt = '';
  for (const f of files) { const l = fs.readFileSync(f, 'utf8').split('\n'); l.forEach((_, i) => map.push(path.relative(ROOT, f) + ':' + (i + 1))); txt += l.join('\n') + '\n'; }
  const un = path.join(tmp, nom + '.js'), cfg = path.join(tmp, nom + '.json'); fs.writeFileSync(un, txt);
  fs.writeFileSync(cfg, JSON.stringify({ compilerOptions: { allowJs: true, checkJs: true, noEmit: true, target: 'es2023', lib: ['es2023', 'dom', 'dom.iterable'], types: node ? ['node'] : [], typeRoots: [path.join(T, 'node_modules', '@types')], moduleDetection: 'legacy', module: 'commonjs', strict: false }, files: [un] }));
  const out = spawnSync(process.execPath, [TSC, '-p', cfg], { encoding: 'utf8', maxBuffer: 64e6 }).stdout, bad = [];
  const poses = new Set([...txt.matchAll(/(?:window|global|globalThis)\.([A-Za-z_$][\w$]*)\s*=/g)].map(m => m[1]));
  for (const m of out.matchAll(/\((\d+),\d+\): error TS(?:2304|2552|18004): Cannot find name '([^']+)'/g)) if (!CONNUS.has(m[2]) && !poses.has(m[2])) bad.push(map[m[1] - 1] + ' ' + m[2]);
  const vu = /error TS\d+/.test(out); // le controle a vraiment tourne : il a toujours des remarques de types
  console.log((vu && !bad.length ? 'OK    ' : 'ECHEC ') + nom + ' : ' + files.length + ' fichiers, ' + (vu ? bad.length + ' nom(s) inconnu(s)' : 'TypeScript n\u2019a rien rendu') + (bad.length ? '\n   ' + [...new Set(bad)].join('\n   ') : ''));
  return vu && !bad.length;
}
const temoin = path.join(tmp, 'temoin.txt'); fs.writeFileSync(temoin, 'function a(text) { return slashExpand(s, text); }\nconst x = 1 + {};\nx.y.z();\n');
const muet = console.log; let t; console.log = () => {}; try { t = controle('temoin', [temoin], true); } finally { console.log = muet; }
console.log((t ? 'ECHEC ' : 'OK    ') + 'temoin : une variable oubliee est bien vue');
const r = [!t, controle('serveur', [path.join(ROOT, 'kloni.js'), ...js('src')], true), controle('page', js('web/js'), false)];
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(r.every(Boolean) ? 0 : 1);
