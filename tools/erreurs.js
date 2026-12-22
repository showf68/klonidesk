#!/usr/bin/env node
// Revue du journal d'erreurs (src/62-journal-erreurs.js) : tout ce qui a echoue depuis la derniere revue, regroupe et compte.
// A lancer a CHAQUE reprise du sujet KloniDesk, puis reparer, puis `--vu`.
//   node tools/erreurs.js            depuis la derniere revue        node tools/erreurs.js --jours 7   depuis 7 jours
//   node tools/erreurs.js --vu       marque tout comme vu            --json                            sortie brute regroupee
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const arg = n => { const i = process.argv.indexOf(n); return i < 0 ? undefined : process.argv[i + 1] || ''; };
const DATA = process.env.KLONIDESK_DATA || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'KloniDesk') : path.join(os.homedir(), '.local', 'share', 'klonidesk'));
const FILE = path.join(DATA, 'erreurs.jsonl'), SEEN = path.join(DATA, 'erreurs-revue.json');
let seen = 0; try { seen = JSON.parse(fs.readFileSync(SEEN, 'utf8')).at || 0; } catch (e) { /* jamais revu */ }
if (process.argv.includes('--vu')) { fs.writeFileSync(SEEN, JSON.stringify({ at: Date.now() })); console.log('Journal marque comme revu.'); process.exit(0); }
const since = arg('--jours') !== undefined ? Date.now() - (Number(arg('--jours')) || 7) * 86400e3 : seen;
const G = new Map(); let lines = 0, found = false;
for (const f of [FILE + '.1', FILE]) {
  let t; try { t = fs.readFileSync(f, 'utf8'); found = true; } catch (e) { continue; }
  for (const l of t.split('\n')) {
    if (!l) continue; let o; try { o = JSON.parse(l); } catch (e) { continue; }
    lines++; if (o.at < since) continue;
    const k = [o.src, o.where, o.code, String(o.msg).replace(/\d+/g, '#').slice(0, 160)].join('|');
    const g = G.get(k) || { n: 0, first: o.at, last: 0, src: o.src, where: o.where, code: o.code, msg: o.msg, ver: new Set(), dev: new Set(), net: new Set() };
    g.n += o.n || 1; g.first = Math.min(g.first, o.at); if (o.at >= g.last) { g.last = o.at; g.msg = o.msg; }
    if (o.ver) g.ver.add(o.ver); if (o.dev) g.dev.add(o.dev); if (o.net) g.net.add(o.net); G.set(k, g);
  }
}
if (!found) { console.log('Aucun journal dans ' + DATA + ' (serveur anterieur au 22/12, ou aucune erreur).'); process.exit(0); }
const L = [...G.values()].sort((a, b) => b.n - a.n || b.last - a.last), d = t => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
if (process.argv.includes('--json')) { console.log(JSON.stringify(L.map(g => Object.assign({}, g, { ver: [...g.ver], dev: [...g.dev], net: [...g.net] })), null, 1)); process.exit(0); }
console.log(L.length + ' erreur(s) differente(s) depuis ' + (since ? d(since) : 'le debut') + ' (' + lines + ' lignes au journal)');
for (const g of L) console.log('\n' + String(g.n).padStart(4) + ' x  [' + g.src + '] ' + g.where + (g.code ? '  -> ' + g.code : '') + '\n        ' + String(g.msg).slice(0, 400) + '\n        ' + d(g.first) + (g.last !== g.first ? ' -> ' + d(g.last) : '') + [...g.dev].concat([...g.ver], [...g.net]).map(x => ' · ' + x).join(''));
