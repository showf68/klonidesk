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
