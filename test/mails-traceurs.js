// Panneau Mails : aucun traceur ne doit survivre au nettoyage (13/12/2026, cas reel Srulik : pixel Vmail Plus t.email36.com/p/).
// Charge la VRAIE fonction mailSafe de src/29-mails.js (extraction du source, pas une copie) et verifie : aucune adresse distante restante
// et AUCUN telechargement d'image tente (mailFetchImg espionnee). Temoin : l'ancien comportement (mailLoadImages:true) telecharge bien une image saine.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', '29-mails.js'), 'utf8');
const a = src.indexOf('const VmShield ='), b = src.indexOf('async function mailThreadHtml');
assert(a > 0 && b > a, 'bornes du bloc introuvables');
const unent = src.match(/function mailUnent[\s\S]*?\n/)[0], ents = src.match(/const HTML_ENT = [\s\S]*?\n/);
function run(cfg, html) {
  const fetched = [];
  const sb = { path, require, __dirname: path.join(__dirname, '..'), CONFIG: cfg, log() {}, Buffer, fetch: async () => { throw new Error('reseau interdit'); }, AbortSignal, console, fetched,
    HTML_ENT: { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } };
  vm.createContext(sb);
  vm.runInContext(unent + src.slice(a, b) + '\nmailFetchImg = async (u) => { fetched.push(u); return "data:image/png;base64,AAAA"; };\nmailRawHtml.set("boite@exemple.fr:m1", { html: ' + JSON.stringify(html) + ' });\nthis.mailSafe = mailSafe;', sb);
  return sb.mailSafe("m1", "boite@exemple.fr").then(r => ({ r, fetched }));
}
const HTML = [
  '<div>Bonjour</div>',
  '<img src="https://t.email36.com/p/22c5b1cce05af0092c52cf902cc997bc.png" width="1" height="1" alt="" style="width: 1px; height: 1px; border: 0px;">',
  '<img src="https://api.i-call.me/track.php?id=39e3cb006417ad3405acc68fe3dbc839" alt="">',
  '<img src="https://news.exemple.co.il/img/banniere.jpg?uid=998877" width="600" height="200" alt="pub">',
  '<img src="//cdn.exemple.com/p.gif?u=1" width="600" height="200">',
  '<img src="data:image/png;base64,AAAA" srcset="https://srcset.exemple.com/x.png 2x" width="50" height="50">',
  '<table background="https://bg.exemple.com/b.png"><tr><td style="background:url(//cdn.exemple.com/bg.png)">x</td></tr></table>',
  '<div style="background-image:url(&quot;https://ent.exemple.com/a.png&quot;)">y</div>',
  '<style>@import "https://imp.exemple.com/a.css"; @import url(//imp2.exemple.com/a.css); .a{background:image-set("https://is.exemple.com/a.png" 1x)}</style>',
  '<video poster="https://poster.exemple.com/p.png"><source src="https://v.exemple.com/v.mp4"></video><audio src="https://a.exemple.com/a.mp3"></audio>',
  '<svg><image href="https://svg.exemple.com/i.png"/><use xlink:href="https://svg2.exemple.com/s.svg#a"/></svg>',
  '<a href="https://mailtrack.io/trace/link/abc?url=https%3A%2F%2Fexample.org%2Fpage&utm_source=x">lien</a>',
].join('\n');
(async () => {
  const strict = await run({ mailStrictImages: true }, HTML);
  const out = strict.r.html;
  const left = (out.match(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')<]*/gi) || []).filter(u => !/^https?:\/\/example\.org/i.test(u));
  assert.deepStrictEqual(left, [], 'adresses distantes restantes : ' + left.join(' | '));
  assert.strictEqual(strict.fetched.length, 0, 'telechargement tente en mode strict : ' + strict.fetched.join(' | '));
  assert(/Vmail Plus/.test(strict.r.blocked.join()), 'pixel Vmail Plus non compte comme bloque');
  assert(/example\.org\/page/.test(out) && !/mailtrack\.io/.test(out), 'lien de suivi non deballe');
  assert(/Bonjour/.test(out), 'texte perdu');
  console.log('OK strict : 0 adresse distante, 0 telechargement, bloques =', strict.r.blocked.join(', '));
  const def = await run({}, HTML);
  const left2 = (def.r.html.match(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')<]*/gi) || []).filter(u => !/^https?:\/\/example\.org/i.test(u));
  assert.deepStrictEqual(left2, [], 'mode par defaut : adresses distantes restantes : ' + left2.join(' | '));
  assert(def.fetched.length === 1 && /banniere\.jpg/.test(def.fetched[0]), 'mode par defaut : seule l image saine doit etre telechargee, vu : ' + def.fetched.join(' | '));
  assert(/Vmail Plus/.test(def.r.blocked.join()), 'mode par defaut : pixel Vmail Plus non bloque');
  console.log('OK defaut : pixels et pieges retires, la banniere saine est telechargee par le serveur (' + def.fetched.length + '), 0 adresse distante dans le resultat');
})().catch(e => { console.error('ECHEC', e.message); process.exit(1); });
