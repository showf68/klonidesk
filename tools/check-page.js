// Controle d un dossier decoupe (web/js de la page, src du serveur) : lance par test/e2e.js. Usage : node tools/check-page.js <dossier>
// Appels faits AU CHARGEMENT (ligne non indentee) vers une fonction declaree dans un fichier SUIVANT :
// dans l'ancien script unique, la declaration etait remontee (hoisting) ; decoupe en fichiers, elle ne l'est plus.
const fs = require('fs'), path = require('path');
const D = process.argv[2] || path.join(__dirname, '..', 'web', 'js');
let bad = 0;
const files = fs.readdirSync(D).filter(f => f.endsWith('.js')).sort();
const decl = files.map(f => [...fs.readFileSync(path.join(D, f), 'utf8').matchAll(/^(?:async )?function (\w+)/mg)].map(m => m[1]));
files.forEach((f, i) => {
  const lines = fs.readFileSync(path.join(D, f), 'utf8').split('\n');
  lines.forEach((l, n) => {
    if (!l.trim() || /^(\s|\/\/|function|async function|\}|\)|'use)/.test(l)) return;
    // retire les corps de fonctions flechees / function(...) { } de la ligne : ce qui reste s'execute au chargement
    const top = l.replace(/=>\s*\{.*$/, '').replace(/=>[^;]*/g, '').replace(/function\s*\w*\([^)]*\)\s*\{.*$/, '');
    for (let j = i + 1; j < files.length; j++) for (const name of decl[j]) {
      if (top.includes(name + '(') && new RegExp('(^|[^\\w.])' + name + '\\(').test(top)) bad++, console.log(f + ':' + (n + 1) + ' -> ' + name + ' (' + files[j] + ') : ' + l.slice(0, 100));
    }
  });
});
// chaque fichier se lit seul (syntaxe)
for (const f of files) { try { new (require('vm').Script)(fs.readFileSync(path.join(D, f), 'utf8'), { filename: f }); } catch (e) { bad++; console.log(f + ' : ' + e.message); } }
// Deux fichiers qui declarent le MEME nom au niveau racine (const / let / class / function) : « Identifier has already been declared » ; la page charge un <script> par
// fichier, le 2e echoue en silence et tout ce qu'il definit manque (03/12 : `fileKind` en double = page cassee a moitie). Garde ajoutee apres cet incident.
{
  const seen = new Map();
  for (const f of files) for (const m of fs.readFileSync(path.join(D, f), 'utf8').matchAll(/^(?:async\s+)?(?:function\s*\*?\s*|const\s+|let\s+|class\s+)([A-Za-z_$][\w$]*)/mg)) {
    const n = m[1]; if (seen.has(n) && seen.get(n) !== f) { bad++; console.log('nom declare deux fois : ' + n + ' (' + seen.get(n) + ' et ' + f + ')'); } else seen.set(n, f);
  }
}
// 05/12 : la page ne charge QUE les fichiers listes dans web/index.html (<script src>) : un fichier de web/js non liste n'est jamais execute
// (66-ouverture-colle-en-bas.js est reste mort un moment). Meme controle pour les feuilles de style.
if (path.basename(D) === 'js') {
  const html = fs.readFileSync(path.join(D, '..', 'index.html'), 'utf8');
  for (const f of files) if (!html.includes('/web/js/' + f + '?v=')) { bad++; console.log('fichier JS non charge par index.html : ' + f); }
}
console.log(bad ? bad + ' probleme(s)' : 'page OK : ' + files.length + ' fichiers');
process.exit(bad ? 1 : 0);
