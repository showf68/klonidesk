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
const credits = 'Your workspace is out of credits. Ask your workspace owner to refill in order to continue.';
const notice = { ...event('notice'), text: 'Codex : ' + credits };
const error = { type: 'result', subtype: 'error', is_error: true, result: credits };
assert.equal(replay(notice, error), credits);
assert.equal(replay(error), credits);
assert.equal(replay(notice), credits);
assert.equal(replay(error, event('user'), assistant('OK')), '');
assert.equal(replay({ ...error, result: 'Connection closed' }), '');
assert.equal(replay({ ...error, terminal_reason: 'aborted_streaming' }), '');
console.log('OK crédits Codex, ancienne discussion et reprise');
// Le quota inclus peut être revenu même quand le solde de crédits supplémentaires est nul.
const astra = 'gpt-6.3-astra';
const status = (available, overrides = {}) => ctx.qcAvailability({
  availability: { allowed: true, credits: false, models: { 'gpt-6-astra': available }, ...overrides }
}, astra, true);
assert.equal(status(false), 'blocked');
assert.equal(status(true), 'available');
assert.equal(status(true, { blocked: true }), 'blocked');
assert.equal(status(undefined), 'unknown');
assert.equal(status(undefined, { credits: true }), 'available');
assert.equal(ctx.qcAvailability({ error: 'hors ligne', availability: { allowed: true } }, astra), 'unknown');
console.log('OK modèle disponible sans crédits supplémentaires, limite et erreur de lecture');
const startError = { ...error, result: 'agy acp arrete (code -1)' };
assert.equal(replay(event('user'), startError, event('history_end')), startError.result);
assert.equal(replay(startError, event('user')), '');
assert.equal(replay(assistant(startError.result)), '');
assert.equal(replay({ ...startError, result: 'Interrompu.' }), '');
