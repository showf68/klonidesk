'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../web/js/03-markdown-petit-moteur-maison.js'), 'utf8');
const inline = vm.runInNewContext(source + '\ninline', { esc: String, isolate: String });
assert.equal(inline('**Mon conseil sur `https://flowmusic.google` avec *Sim Shalom* ou *Mamie*.**'),
  '<strong>Mon conseil sur <code>https://flowmusic.google</code> avec <em>Sim Shalom</em> ou <em>Mamie</em>.</strong>');
assert.equal(inline('**a *b*** et **c**'), '<strong>a <em>b</em></strong> et <strong>c</strong>');
assert.equal(inline('*a **b***'), '<em>a <strong>b</strong></em>');
assert.equal(inline('***abc***'), '<strong><em>abc</em></strong>');
assert.equal(inline('**en cours'), '**en cours');
assert.equal(inline('2 * 3 * 4'), '2 * 3 * 4');
assert.equal(inline('`**code**`'), '<code>**code**</code>');
assert.match(inline('**https://example.org**'), /^<strong><a .*<\/a><\/strong>$/);
assert.equal(inline('[**FEELSO**](https://example.org)'),
  '<a href="https://example.org" target="_blank" rel="noopener noreferrer"><strong>FEELSO</strong></a>');
assert.equal(inline('[**Magichome (21,99 €)**](https://example.org)'),
  '<a href="https://example.org" target="_blank" rel="noopener noreferrer"><strong>Magichome (21,99 €)</strong></a>');
assert.equal(inline('[*italique* et `code`](https://example.org)'),
  '<a href="https://example.org" target="_blank" rel="noopener noreferrer"><em>italique</em> et <code>code</code></a>');
assert.equal(inline('https://example.org/a_b_c'),
  '<a href="https://example.org/a_b_c" target="_blank" rel="noopener noreferrer">https://example.org/a_b_c</a>');
assert.equal(inline('`` `code` ``'), '<code>`code`</code>');
assert.equal(inline('`RE_MDLINK` excluait les marqueurs de `` `code` `` (`\\u0000`), je relance `test/markdown-gras.js`.'),
  '<code>RE_MDLINK</code> excluait les marqueurs de <code>`code`</code> (<code>\\u0000</code>), je relance <code>test/markdown-gras.js</code>.');
assert.equal(inline('un ` non ferme'), 'un ` non ferme');
