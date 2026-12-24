'use strict';
// 1. Un tour arrete par une erreur previent le telephone (sauf arret voulu, reprise deja programmee, ou tour tout neuf regarde a l'ecran).
// 2. Une image dont le nom ment (PNG nomme .jpg) part avec son VRAI type : Google refusait le message entier.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-arret-'));
Object.assign(process.env, { HOME: tmp, KLONIDESK_DATA: tmp, KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_RC: '1', KLONIDESK_NO_TASKS: '1' });
process.argv.push('--no-open', '--port=0');
require('../kloni.js');
require('vm').runInThisContext(`AGY = ['mock']; startProcess = () => {}; const avis = []; fcmSend = async m => { avis.push(m); return 1; }; pushSubs.length = 0;
  const recus = []; agySend = (s, text, images) => recus.push(images); cxSend = agySend;`);
const fin = (s, o) => onEvent(s, Object.assign({ type: 'result', total_cost_usd: 0 }, o));
const neuve = () => { const s = createSession({ cwd: tmp, title: 'Devis', engine: 'codex', agy: true, model: 'gemini-4-neon-high' }); s.turnStart = Date.now() - 60000; return s; };
try {
  let s = neuve(); fin(s, { is_error: true, result: 'agy acp arrete (code 0)' });
  assert.equal(avis.length, 1, 'erreur : un avis'); assert(/Arrêtée sur une erreur : agy acp/.test(avis[0].body) && avis[0].id === s.id && avis[0].kind === 'done');
  s = neuve(); fin(s, { is_error: true, result: 'Interrompu.', terminal_reason: 'aborted_streaming' }); assert.equal(avis.length, 1, 'arret voulu : rien');
  s = neuve(); fin(s, { is_error: true, result: "You've hit your weekly limit" }); assert(s.quotaTimer); clearTimeout(s.quotaTimer); assert.equal(avis.length, 1, 'quota avec reprise programmee : rien');
  s = neuve(); s.turnStart = Date.now() - 3000; s.clients.add({ write() {} }); fin(s, { is_error: true, result: 'refus' }); assert.equal(avis.length, 1, 'tour tout neuf, regarde : rien');
  s = neuve(); s.engine = undefined; s.agy = false; fin(s, { is_error: true, result: "Claude Code can't use your Claude subscription, usually because your plan has ended" });
  assert.equal(avis.length, 2); assert(/continuer sur Google/.test(avis[1].body), 'abonnement fini : dit quoi faire');
  s = neuve(); fin(s, { is_error: false, result: 'Voila.' }); assert.equal(avis.length, 2, 'fin normale courte : inchangee');
  console.log('OK avis quand une session s arrete sur une erreur');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', jpg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
  const r = imgClean([{ type: 'image/jpeg', data: png, thumb: 'x' }, { type: 'image/png', data: jpg }, { type: 'image/png', data: png }, { type: 'text/html', data: 'PGh0bWw+' }, null]);
  assert.deepEqual(r.map(i => i.type), ['image/png', 'image/jpeg', 'image/png'], 'vrai type, et rien d autre qu une image'); assert.equal(r[0].thumb, 'x', 'le reste suit');
  console.log('OK type reel des images'); finish(0);
} catch (e) { console.error(e); finish(1); }
function finish(c) { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(c); }
