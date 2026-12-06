'use strict';
// Test du masquage des secrets du partage en lecture seule (29/11). Logique seule (vm). Usage : node test/partage-lecture.js
// Temoins : chaque secret DOIT disparaitre ; le texte normal (Thread-ID 16 hexa, numero de telephone, date, prix) DOIT rester.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { TOKEN: 'a'.repeat(48), USER_NAME: 'l’auteur', path, fs }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '42-partage-lecture.js'), 'utf8') + ';this.shareMask = shareMask;', ctx);
let fail = 0; const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (d ? ' : ' + d : '')); if (!c) fail++; };
const secrets = { anthropic: 'sk-ant-api03-AbCdEf0123456789xyz', openai: 'sk-proj-ABCDEFGHIJKLMNOPqrstu', aws: 'AKIAABCDEFGHIJKLMNOP', github: 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ12', google: 'AIzaSyA1234567890abcdefghijklmnopqrstuv', jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N', mdp: 'password: Tr3sS3cret!', carte: '4111 1111 1111 1111', iban: 'FR76 3000 6000 0112 3456 7890 189', hex: '3ed3a2489f0c4b1aa3ed3a2489f0c4b1aa3ed3a2', kloni: 'a'.repeat(48), cle: '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----' };
for (const [k, v] of Object.entries(secrets)) { const out = ctx.shareMask('avant ' + v + ' apres'); ok('masque : ' + k, !out.includes(k === 'mdp' ? 'Tr3sS3cret' : v) && !(k === 'iban' && /FR76|7890|189/.test(out)) && out.includes('avant') && out.includes('apres'), out.slice(0, 80)); }
const keep = 'Thread-ID 1a228d83c19efa0a, appel au 0765989988, le 29/11/2026, prix 60 ₪, dossier 78480926, version 1.13.6';
ok('texte normal garde', ctx.shareMask(keep) === keep, ctx.shareMask(keep));
console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK'); process.exit(fail ? 1 : 0);
