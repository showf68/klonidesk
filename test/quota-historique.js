'use strict';
// Au redémarrage Claude ne rejoue que les tours du transcript.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../web/js/66-carte-quota.js'), 'utf8'), ctx);
const msg = "You've hit your weekly limit · resets Dec 17, 9am (Europe/Paris)";
const assistant = text => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const event = subtype => ({ type: 'kloni', subtype });
const replay = (...events) => events.reduce(ctx.qcReplayText, '');
assert.equal(replay(event('user'), assistant(msg), event('history_end')), msg);
for (const next of [event('user'), event('quota'), event('quota_state'), event('reset'), assistant('OK')])
  assert.equal(replay(assistant(msg), next), '');
assert.equal(replay({ ...assistant(msg), parent_tool_use_id: 'sub' }), '');
assert.equal(replay(assistant('Exemple : ' + msg)), '');
console.log('OK quota Claude, rejeu, absence de doublons et de faux positifs');
