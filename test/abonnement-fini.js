'use strict';
// Abonnement Claude fini (403) : la session propose un modele Google au lieu de rester sur une erreur anglaise, sans relance en boucle ;
// une tache planifiee sur Claude part aussitot sur Google ; une version neuve de Claude Code n'est pas prise pour une version cassee.
// Vrai serveur isolé, moteurs simulés. Aucune connexion fournisseur.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-abo-'));
Object.assign(process.env, { HOME: tmp, KLONIDESK_DATA: tmp, KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_NO_RC: '1', KLONIDESK_NO_TASKS: '1' });
process.argv.push('--no-open', '--port=0');
require('../kloni.js');
require('vm').runInThisContext(`
AGY = ['mock'];
GG.list = [{ alias: 'g1', id: 'g1' }]; ggGet = alias => GG.list.find(a => a.alias === alias); ggConnected = () => true; ggReady = () => true; ggRates.set('g1', { at: Date.now(), models: ['gemini-4-neon-high', 'claude-sonnet-5-5-medium'] });
ACC.list = [{ alias: 'cl', kind: 'login', id: 'cl' }]; ACC.active = 'cl'; accHasCreds = () => true;
wtPresets = () => [{ id: 'sonnet', name: 'Sonnet', model: 'sonnet', mode: 'default' }];
startProcess = s => { if (!s.engine) s.proc = { stdin: { end() {} } }; };
const envois = [];
send = (s, text) => { s.status = 'working'; envois.push({ id: s.id, moteur: s.agy ? 'google' : s.engine || 'claude', text }); };
killTree = () => {};
`);
const NEUF = "Claude Code can't use your Claude subscription, usually because your plan has ended or a payment is past due · Pay or renew at https://claude.ai/settings/billing (if you just paid, try again shortly)";
const ANCIEN = 'Your organization has disabled Claude subscription access for Claude Code · Use an Anthropic API key instead, or ask your admin to enable access';
const refus = result => ({ type: 'result', subtype: 'success', is_error: true, api_error_status: 403, result });
const cartes = s => s.buffer.filter(e => e.type === 'kloni' && e.subtype === 'quota');
(async () => {
  // 1. session normale : une carte, aucune minuterie, aucun envoi tout seul
  for (const [nom, txt] of [['nouveau message', NEUF], ['ancien message', ANCIEN]]) {
    const s = createSession({ cwd: tmp, title: nom, model: 'sonnet', mode: 'default' });
    s.account = 'cl';
    quotaGuard(s, refus(txt));
    const c = cartes(s);
    assert.equal(c.length, 1, nom + ' : une carte attendue');
    assert(c[0].cut && c[0].recovered && c[0].at === 0, nom + ' : carte sans compte a rebours');
    assert(/Abonnement Claude terminé/.test(c[0].msg), nom + ' : message en francais');
    assert(!s.quotaTimer && !s.quotaAt, nom + ' : aucune relance programmee');
    console.log('OK session,', nom);
  }
  // 2. temoins : un vrai quota garde sa reprise automatique, une reponse normale ne declenche rien
  const q = createSession({ cwd: tmp, title: 'quota', model: 'sonnet', mode: 'default' });
  quotaGuard(q, { type: 'result', is_error: true, result: "You've hit your weekly limit" });
  assert(q.quotaTimer && q.quotaAt > Date.now() && !cartes(q)[0].cut, 'quota ordinaire : reprise automatique gardee');
  clearTimeout(q.quotaTimer);
  const n = createSession({ cwd: tmp, title: 'normal', model: 'sonnet', mode: 'default' });
  quotaGuard(n, { type: 'result', is_error: false, result: "J'ai lu le message « can't use your Claude subscription » dans le journal." });
  assert.equal(cartes(n).length, 0, 'une reponse qui cite le message ne declenche rien');
  console.log('OK temoins : quota ordinaire et reponse normale');
  // 3. la meme discussion continue sur Google depuis la carte
  const s3 = [...sessions.values()].find(s => s.title === 'nouveau message');
  s3.status = 'idle'; s3.buffer.push({ type: 'kloni', subtype: 'user', text: 'ma demande de depart' });
  const r = await kdContinue(s3, { engine: 'agy', account: 'g1', model: 'gemini-4-neon-high', at: 0, retry: true });
  assert(r.ok, r.error); assert(sessions.get(s3.id).agy, 'la session est passee sur Google');
  assert.equal(envois.pop().moteur, 'google');
  console.log('OK suite sur Google dans la meme discussion');
  // 4. tache planifiee epinglee sur Sonnet : Google prend la suite tout de suite
  const t = taskOp({ op: 'add', title: 'essai', when: Date.now() + 60000, prompt: 'Verifie', model: 'sonnet' });
  assert(tasks.find(x => x.id === t.id).modelPinned, 'tache epinglee');
  taskOp({ op: 'run', id: t.id });
  assert.equal(envois.at(-1).moteur, 'claude', 'part bien sur Claude tant que rien ne dit le contraire');
  quotaGuard(sessions.get(envois.at(-1).id), refus(NEUF));
  assert.equal(envois.at(-1).moteur, 'google', 'repli Google attendu');
  assert(envois.at(-1).text.includes('Verifie'), 'la consigne suit');
  assert.equal(taskView(tasks.find(x => x.id === t.id)).live, 'en_cours');
  console.log('OK tache epinglee sur Claude : repli Google immediat');
  // 5. fil de la session : Claude refuse une fois, Gemini prend la suite (sans outil), puis directement Gemini
  const FC = path.join(tmp, 'claude'), FG = path.join(tmp, 'agy'), jr = path.join(tmp, 'appels');
  fs.writeFileSync(FC, '#!/bin/bash\ncat >/dev/null; echo claude >> ' + jr + "\ncat <<'X'\n" + JSON.stringify(refus(NEUF)) + '\nX\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(FG, '#!/usr/bin/env node\nconst a = process.argv; require("fs").appendFileSync(' + JSON.stringify(jr) + ', "google " + a[a.indexOf("--model") + 1] + (a.join(" ").includes("command(*)") ? " verrou" : "") + "\\n");\n'
    + 'console.log(JSON.stringify({ event: "init" })); console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: JSON.stringify({ etape: "essai -> fait", ou: "But : x" }) } }));\n', { mode: 0o755 });
  require('vm').runInThisContext('CLAUDE = ' + JSON.stringify(FC) + '; AGY = ' + JSON.stringify(FG) + '; ggActive = () => GG.list[0]; claudeCutSet(0);');
  const s5 = createSession({ cwd: tmp, title: 'fil', model: 'sonnet', mode: 'default' });
  const attend = async n => { for (let i = 0; i < 80 && recapGet(s5).steps.length < n; i++) await new Promise(k => setTimeout(k, 50)); };
  recapTurn(s5, 'demande', 'reponse'); await attend(1);
  assert.equal(recapGet(s5).ou, 'But : x'); assert.equal(recapGet(s5).by, 'Gemini');
  recapTurn(s5, 'suite', 'reponse 2'); await attend(2);
  assert.deepEqual(fs.readFileSync(jr, 'utf8').trim().split('\n'), ['claude', 'google gemini-helium-low verrou', 'google gemini-helium-low verrou']);
  assert.equal(sideAvailableModels()[0].id, 'gemini', 'Side Chat : Google par defaut quand Claude est coupe');
  console.log('OK fil de la session et Side Chat : Google prend la suite');
  // 6. nouvelle session que personne n'a voulue sur Claude (bouton d'action, resume repris, appli) : Google ; choix expres d'un modele Claude : garde
  while (!server.listening) await new Promise(k => setTimeout(k, 20));
  const neuve = async b => { const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/new', { method: 'POST', headers: { 'X-Kloni-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(x => x.json()); assert(r.id, r.error); return sessions.get(r.id); };
  await new Promise(k => setTimeout(k, 100));
  assert(JSON.parse(fs.readFileSync(path.join(tmp, 'claude-fini.json'), 'utf8')).comptes.cl > 0, 'la coupure survit a une relance du serveur');
  assert((await neuve({})).agy, 'sans choix : Google'); assert((await neuve({ preset: 'sonnet', auto: 1 })).agy, 'bouton d action : Google');
  assert(!(await neuve({ preset: 'sonnet' })).agy, 'clic sur Sonnet : Sonnet'); assert.equal((await neuve({})).model, 'gemini-4-neon-high');
  // un AUTRE compte Claude (secours paye a l'usage) qui repond ne remet pas l'abonnement coupe en service ; un autre abonnement refuse ne coupe pas celui qui marche
  require('vm').runInThisContext("ACC.list.push({ alias: 'secours', kind: 'routerlab', id: 'r' }, { alias: 'cl2', kind: 'login', id: 'c2' });");
  const autre = createSession({ cwd: tmp, title: 'secours', model: 'sonnet', mode: 'default' }); autre.account = 'secours';
  quotaGuard(autre, { type: 'result', is_error: false, result: 'Bonjour.' });
  assert((await neuve({})).agy, 'le secours repond : le compte actif reste coupe');
  s5.account = 'cl'; quotaGuard(s5, { type: 'result', is_error: false, result: 'Bonjour, voici la suite.' });
  assert(!(await neuve({})).agy, 'le compte actif repond : Claude');
  autre.account = 'cl2'; quotaGuard(autre, refus(NEUF));
  assert(!(await neuve({})).agy, 'un autre abonnement coupe : le compte actif garde Claude');
  assert(!(await neuve({})).agy && !(await neuve({ preset: 'sonnet', auto: 1 })).agy, 'Claude repond de nouveau : tout revient comme avant');
  console.log('OK nouvelle session par defaut : Google pendant la coupure, Claude apres reabonnement');
})().then(() => finish(0), e => { console.error(e); finish(1); });
function finish(code) { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(code); }
