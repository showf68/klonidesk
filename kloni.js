// KloniDesk - enveloppe legere pour Claude Code (0 package npm, Node seul).
// Lance claude.exe en mode flux JSON et affiche les sessions dans une fenetre Chrome --app.
'use strict';
// Le serveur est range par sujet dans src/ (decoupe le 17/11/2026). Chaque fichier y est charge dans l'ordre, dans
// la MEME portee globale (comme les <script> d'une page) : constantes, variables et fonctions se voient d'un fichier
// a l'autre, exactement comme dans l'ancien fichier unique. Pile d'erreur = vrai nom du fichier et vraie ligne.
// ⚠️ Une fonction declaree dans un fichier SUIVANT n'existe pas encore au chargement d'un fichier precedent :
// controle par tools/check-page.js src (lance par test/e2e.js).
const vm = require('vm'), fs = require('fs'), path = require('path');
Object.assign(global, { require, module, __filename, __dirname });
const SRC = path.join(__dirname, 'src');
for (const f of fs.readdirSync(SRC).filter(x => /^\d\d-[\w-]+\.js$/.test(x)).sort()) {
  vm.runInThisContext(fs.readFileSync(path.join(SRC, f), 'utf8'), { filename: path.join(SRC, f) });
}
