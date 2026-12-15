'use strict';
// Vraie route HTTP et processus local, sans appel fournisseur.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-pause-'));
Object.assign(process.env, { HOME: tmp, KLONIDESK_DATA: tmp, KLONIDESK_NO_ALERTS: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_RC: '1' });
process.argv.push('--no-open', '--port=0');
require('../kloni.js');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const children = [];
(async () => {
  const file = path.join(tmp, 'server.json');
  for (let i=0; i<100 && !fs.existsSync(file); i++) await delay(50);
  const srv = JSON.parse(fs.readFileSync(file, 'utf8'));
  const post = async body => {
    const origin = 'http://127.0.0.1:' + srv.port;
    const r = await fetch(origin + '/api/nap', { method:'POST', headers:{Origin:origin, 'X-Kloni-Token':srv.token, 'Content-Type':'application/json'}, body:JSON.stringify(body) });
    return r.json();
  };
  require('vm').runInThisContext(`
    interrupt = s => setTimeout(() => { s.status = 'idle'; s.cxBusy = false; }, 120);
    cxSend = (s, text) => { s.sent = text; };
  `);
  for (const active of [false,true]) {
    const s = createSession({ engine:'codex', cwd:tmp, title:'Test', codexThread:'thread-' + active });
    const child = require('child_process').spawn(process.execPath,['-e','process.stdin.resume()'],{detached:true});
    children.push(child);
    s.proc = s.cxApp = child; s.cxAppReady = true; s.cxBusy = active;
    s.status = active ? 'working' : 'idle';
    if (active) assert((await post({id:s.id,manual:true})).error);
    else quotaArm(s, Date.now()+60000);
    s.queue = [{text:'en attente'}];
    assert((await post({id:s.id,manual:true,interrupt:true})).error);
    s.queue = [];
    assert((await post({id:s.id,manual:true,interrupt:active})).ok);
    for (let i=0; i<80 && child.exitCode===null; i++) await delay(50);
    assert.equal(child.exitCode,0); assert(!s.proc && !s.cxApp && !s.quotaTimer);
    assert(s.napped && !s.later && s.status==='stopped');
    assert.strictEqual(sessions.get(s.id),s);
    saveOpen(true);
    assert(JSON.parse(fs.readFileSync(path.join(tmp,'sessions.json'))).find(x=>x.id===s.id).napped);
    wake(s); assert(!s.proc);
    send(s,'suite'); assert(!s.napped && s.sent==='suite' && s.codexThread==='thread-'+active);
    console.log('OK pause, arrêt du processus et reprise', active ? 'en activité' : 'au repos');
  }
})().then(()=>finish(0),e=>{ console.error(e); finish(1); });
function finish(code) {
  for (const child of children) if (child.exitCode===null) child.kill();
  fs.rmSync(tmp,{recursive:true,force:true}); process.exit(code);
}
