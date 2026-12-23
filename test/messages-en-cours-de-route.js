'use strict';
// Test (29/11) « j'envoie un message et puis il disparait » : un message ecrit PENDANT que Claude travaille est garde dans le
// journal en « attachment » queued_command ; la relecture (rechargement, relance, retour sur la session) doit en refaire une bulle.
// Temoins : message normal (ligne user) = 1 bulle ; fin de tache de fond (<task-notification>) = traitee a part (pas en double) ;
// message lu en cours de route = 1 bulle, a sa place. Logique seule (vm), aucun serveur.  Usage : node test/messages-en-cours-de-route.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console, require, Buffer, path, fs, os: require('os'), PROJECTS_DIR: '/x', DATA_DIR: '/x', setTimeout, clearTimeout, setInterval, slugOf: s => s, peerEventOf: () => null };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '08-historique.js'), 'utf8') + '\n;this.transcriptLine = transcriptLine;', ctx);
const L = [
  { type: 'user', uuid: 'u1', timestamp: 't1', message: { role: 'user', content: 'premier message' } },
  { type: 'queue-operation', operation: 'enqueue', content: 'mais pourquoi je recois encore des amp??' },
  { type: 'attachment', uuid: 'a1', timestamp: 't2', attachment: { type: 'queued_command', prompt: 'mais pourquoi je recois encore des amp??' } },
  { type: 'queue-operation', operation: 'remove', content: 'mais pourquoi je recois encore des amp??' },
  { type: 'attachment', uuid: 'a2', timestamp: 't3', attachment: { type: 'queued_command', prompt: '<task-notification>fin</task-notification>' } },
  { type: 'attachment', uuid: 'a3', timestamp: 't4', attachment: { type: 'queued_command', prompt: [{ type: 'text', text: 'avec image' }, { type: 'image' }] } },
];
const out = []; for (const o of L) ctx.transcriptLine(JSON.stringify(o), out);
const users = out.filter(e => e.subtype === 'user').map(e => e.text);
let fail = 0; const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (d ? ' : ' + d : '')); if (!c) fail++; };
ok('message normal affiche', users[0] === 'premier message', JSON.stringify(users));
ok('message lu en cours de route affiche (a sa place)', users[1] === 'mais pourquoi je recois encore des amp??', JSON.stringify(users));
ok('fin de tache de fond : une seule fois', users.filter(t => /task-notification/.test(t)).length === 1);
ok('message avec image lu en cours de route', users.includes('avec image'));
ok('aucun doublon', users.length === 4, String(users.length));
console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK'); process.exit(fail ? 1 : 0);
