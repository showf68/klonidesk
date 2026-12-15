'use strict';
// Vrai serveur isolé, moteurs simulés. Aucune connexion fournisseur.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-reprise-'));
Object.assign(process.env, { HOME: tmp, KLONIDESK_DATA: tmp, KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_RC: '1' });
process.argv.push('--no-open', '--port=0');
require('../kloni.js');
require('vm').runInThisContext(`
CODEX = ['mock']; AGY = ['mock'];
ggGet = alias => ['g1','g2'].includes(alias) && {alias};
ggConnected = () => true;
accountsView = async () => ({list:[],google:{available:true,list:[{alias:'g1'},{alias:'g2'}]},codex:{list:[{alias:'a'},{alias:'b'}]}});
cxGet = alias => ['a','b','c','d'].includes(alias) && {alias};
accGet = alias => alias === 'cl' && {alias};
wtPresets = () => [{ id:'opus', model:'opus', mode:'default' }];
ocReady = () => true;
startProcess = s => { if (!s.engine) s.proc = { stdin: {end() {}} }; };
const received = [];
function mockAnswer(s, text) {
  received.push(text);
  s.status = 'idle'; s.pending = false;
  if (s.engine) s.codexThread = 'new-' + received.length;
  else s.claudeSession = 'cl-thread';
  const reply = {type:'assistant',message:{content:[{type:'text',text:'Réponse ' + received.length}]}};
  if (s.engine) cxEmit(s,reply); else emit(s,reply);
}
cxSend = mockAnswer; writeLine = (s,o) => mockAnswer(s,o.message.content);
killTree = () => {};
`);
(async () => {
  const first = createSession({id:'abc123', cwd:tmp, title:'Projet', engine:'codex', cxAccount:'a', model:'gpt-test', codexThread:'old'});
  cxEmit(first,{type:'kloni',subtype:'user',text:'début unique ' + 'x'.repeat(80000)});
  cxEmit(first,{type:'assistant',message:{content:[{type:'tool_use',id:'t1',name:'Read',input:'hors texte'},{type:'text',text:'ancienne réponse'}]}});
  const clients = first.clients; const out = [];
  clients.add({write: l => out.push(l)});
  let i = 0;
  for (const [engine,account] of [['agy','g2'],['codex','b'],['claude','cl'],['opencode',''],['codex','c'],['codex','d'],['codex','a']]) {
    const s = sessions.get(first.id);
    quotaGuard(s,{is_error:true,result:'quota reached'});
    assert(s.quotaAt > Date.now());
    const body = {engine,account,model:engine === 'agy' ? 'gemini-4-neon-high' : 'test',preset:'opus',retry:true,at:s.quotaAt};
    assert((await kdContinue(s,{...body,at:1})).error);
    if (!i) assert((await kdContinue(s,{...body,account:'unknown'})).error);
    const p = kdContinue(s,body);
    assert((await kdContinue(s,body)).error);
    const r = await p;
    assert(r.ok, r.error);
    const next = sessions.get(first.id);
    assert.equal(sessions.size,1); assert.equal(next.title,'Projet'); assert.equal(next.clients,clients);
    assert.equal(next.account,account || null);
    assert(!next.quotaAt && !s.quotaTimer);
    const prompt = received[i++];
    const file = kdDiscussionFile(next);
    assert(prompt.includes(file) && prompt.includes(first.id));
    const text = fs.readFileSync(file,'utf8');
    assert(text.includes('début unique') && text.includes('ancienne réponse') && !text.includes('hors texte'));
    if (i > 1) assert(text.includes('Réponse ' + (i-1)));
    assert(!text.includes(file) && !out.join('').includes(file));
    console.log('OK',engine,account);
  }
  saveOpen(true);
  assert(JSON.parse(fs.readFileSync(path.join(tmp,'sessions.json'))).some(s => s.id === first.id && s.kdMixed));
  while ([...appendQ.values()].some(q=>q.busy)) await new Promise(r=>setTimeout(r,20));
  sessions.clear();
  restoreOpen();
  assert(sessions.get(first.id).buffer.some(ev => ev.text?.startsWith('début unique')));
  assert.equal(sessions.get(first.id).cxAccount,'a');
  console.log('OK historique > 60k, sélection, double clic, timer, flux et persistance');
})().then(()=>finish(0),e=>{console.error(e);finish(1)});
function finish(code) { fs.rmSync(tmp,{recursive:true,force:true});process.exit(code); }
