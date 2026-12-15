'use strict';
// Même moteur que le chat, sans navigateur ni fournisseur.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const ctx = vm.createContext({ cur: 'a', sessions: [{id:'a', cwd:'/home/dev/app'}, {id:'b', cwd:'C:\\dev\\autre'}],
  dirOf: () => 'ltr', esc: String, isolate: String, withDir: (_, html) => html });
for (const name of ['03-markdown-petit-moteur-maison', '36-fichiers-envoyes']) {
  vm.runInContext(fs.readFileSync(require.resolve('../web/js/' + name + '.js'), 'utf8'), ctx);
}
function cards(text) {
  const html = ctx.md(text);
  const links = [...html.matchAll(/data-fp="([^"]+)"/g)].map(m => ({ dataset: {fp:m[1]} }));
  return Array.from(ctx.messageFiles(text, {querySelectorAll: () => links}));
}
const dir = 'DOCS/PUBLICITES/asifa-2026/';
const files = ['recto.png','verso.png','Asifa-A5.pdf'];
const reply = '- [Recto — וירטואל מייל](' + dir + 'recto.png)\n- [Verso](' + dir + 'verso.png)\n- **[PDF A5](' + dir + 'Asifa-A5.pdf)**';
assert.deepEqual(cards(reply), files.map(f => '/home/dev/app/' + dir + f));
assert.deepEqual(cards('[a](./dossier/../un%20test%20(2).pdf) et `un test (2).pdf`'), ['/home/dev/app/un test (2).pdf']);
assert.deepEqual(cards('[a](file:///tmp/mon%20fichier.pdf) et [b](/tmp/mon fichier.pdf)'), ['/tmp/mon fichier.pdf']);
assert.deepEqual(cards('![a](photos/a.png) et `DOCS/un dossier/fiche.pdf`'), ['/home/dev/app/photos/a.png','/home/dev/app/DOCS/un dossier/fiche.pdf']);
assert.deepEqual(cards('[web](https://site.test/a.pdf) et https://site.test/b.pdf'), []);
assert.match(ctx.mdDocument('[lire](../note.md#L4)', '/tmp/docs/index.md'), /data-fp="\/tmp\/note.md#L4"/);
assert.deepEqual(cards('[a](a.pdf)'), ['/home/dev/app/a.pdf']);
ctx.cur = 'b';
assert.deepEqual(cards('[a](DOCS/a.pdf)'), ['C:/dev/autre/DOCS/a.pdf']);
console.log('OK liens du fil, cartes, chemins encodés et documents');
