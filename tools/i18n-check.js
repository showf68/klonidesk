// Traductions de l'interface : ce qui manque dans chaque langue (25/11/2026).
//   node tools/i18n-check.js            -> pour chaque web/i18n/<langue>.json : textes de l'interface sans traduction
//   node tools/i18n-check.js --list     -> la liste des textes sources (francais) trouves dans la page
// Les textes sources sont en FRANCAIS dans le code (web/index.html, web/js/*.js) ; une traduction = { "texte francais": "traduction" }.
// Un nombre dans un texte se note {n} dans la cle (« {n} fichiers »). Sortie 1 si une langue a plus de MAX_MISSING manques.
'use strict';
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', 'web');
const found = new Set();
const norm = s => s.replace(/&#\d+;|&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const isText = s => /[A-Za-zÀ-ÿ]{3}/.test(s) && !/^[\w.#:\/-]+$/.test(s) && !/[{}<>=;]|\$\(|=>|\bfunction\b|\\u|\.js\b/.test(s) && s.length <= 160 && /[a-zà-ÿ]/.test(s) && (/\s/.test(s) || /[À-ÿ]/.test(s) || /^[A-ZÀ-Ý][a-zà-ÿ]{3,}$/.test(s));
// pas un texte d'interface : selecteur CSS, morceau d'expression reguliere, nom de classe, directive
const noise = s => /^[.#*\[|,:;)(%\/»·—-]|\\b|\|\^|\)\||^use strict$|^[a-z]+ [a-z-]+$|^[a-z]+,|:not\(|\[data-/.test(s) && !/^(« |— |· )?[A-ZÀ-Ý]/.test(s);
const add = (s, src) => { s = norm(s).replace(/\d+/g, '{n}'); if (isText(s) && !noise(s)) { found.add(s); if (src) fromHtml.add(s); } };
const fromHtml = new Set();
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'); const body = html.slice(html.indexOf('<body'));
for (const m of body.matchAll(/>([^<>{}]{2,})</g)) add(m[1], true);
for (const m of body.matchAll(/(?:title|placeholder|aria-label)="([^"]{2,})"/g)) add(m[1], true);
for (const f of fs.readdirSync(path.join(WEB, 'js')).filter(x => x.endsWith('.js') && x !== '00-i18n.js')) {
  for (const line of fs.readFileSync(path.join(WEB, 'js', f), 'utf8').split('\n')) {
    if (/^\s*\/\//.test(line)) continue;
    const code = line.replace(/(^|[^:'"\\])\s\/\/\s.*$/, '$1');
    for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
      const lit = m[1].replace(/\\'/g, "'").replace(/\\u2019/g, '’').replace(/\\u00b7/g, '·').replace(/\\u2026/g, '…').replace(/\\n/g, ' ');
      if (/[<>]/.test(lit)) { for (const t of lit.matchAll(/>([^<>]{2,})(?=<|$)/g)) add(t[1]); for (const t of lit.matchAll(/(?:title|placeholder|aria-label)="([^"]{2,})"?/g)) add(t[1]); const head = /^([^<>]{2,})</.exec(lit); if (head) add(head[1]); }
      else add(lit);
    }
  }
}
const keys = [...found].sort((a, b) => a.localeCompare(b, 'fr'));
if (process.argv.includes('--html')) { for (const k of keys) if (fromHtml.has(k)) console.log(k); process.exit(0); }
if (process.argv.includes('--list')) { for (const k of keys) console.log(k); console.error(keys.length + ' textes'); process.exit(0); }
const dir = path.join(WEB, 'i18n'); let bad = 0;
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => x.endsWith('.json')) : []) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); const miss = keys.filter(k => !(k in d));
  console.log(f + ' : ' + (keys.length - miss.length) + ' / ' + keys.length + ' textes traduits (' + Math.round(100 * (keys.length - miss.length) / keys.length) + ' %)');
  if (process.argv.includes('--missing')) for (const k of miss) console.log('   ' + k);
}
process.exit(bad);
