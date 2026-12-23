// Une session Google fait-elle ce que fait une session Claude ? (23/12/2026) Vrai serveur KloniDesk, faux `agy acp`, aucun quota :
//   1. « tout autoriser » = sans bac a sable (--dangerously-skip-permissions, mode accept-edits) ; les commandes ont le vrai HOME ;
//   2. question a choix native (`elicitation/create`) : carte, reponse (choix, plusieurs choix, texte libre) dans le meme tour ;
//   3. avant / apres d'un fichier modifie ; 4. changement de mode : meme fil, processus relance sans l'option ;
//   5. fil illisible chez Google : la discussion est redonnee au lieu d'etre perdue ; 6. relance du serveur : le processus garde son reglage.
// Usage : node test/agy-comme-claude.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-cc-'));
const PORT = 46200 + Math.floor(Math.random() * 600), JOURNAL = path.join(DATA, 'agy.jsonl'), FAKE = path.join(DATA, 'agy');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fails = 0;
const check = (ok, what, d) => { if (!ok) fails++; console.log((ok ? '  OK    ' : '  ECHEC ') + what + (!ok && d !== undefined ? ' -> ' + String(typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 400) : '')); };
const api = async (p, b) => (await fetch('http://127.0.0.1:' + PORT + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: b ? JSON.stringify(b) : undefined })).json();
const until = async (f, ms = 15000) => { const t = Date.now(); for (;;) { const v = f(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(60); } };
const journal = () => { try { return fs.readFileSync(JOURNAL, 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch (e) { return []; } };

fs.writeFileSync(FAKE, `#!${process.execPath}
const fs = require('fs'), cp = require('child_process'), J = ${JSON.stringify(JOURNAL)}, note = o => fs.appendFileSync(J, JSON.stringify(Object.assign({ pid: process.pid }, o)) + '\\n');
const args = process.argv.slice(2);
if (args[0] === 'models') { console.log('gemini-4-hydrogen-low\\tx'); process.exit(0); }
if (args[0] !== 'acp') { setTimeout(() => process.exit(0), 300); return; }
note({ start: args, home: process.env.HOME });
const out = o => process.stdout.write(JSON.stringify(Object.assign({ jsonrpc: '2.0' }, o)) + '\\n'), up = (sid, update) => out({ method: 'session/update', params: { sessionId: sid, update } });
let buf = '', pend = null, sid = '';
process.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) on(JSON.parse(l)); } });
process.stdin.on('end', () => process.exit(0));
function on(o) {
  if (!o.method) { note({ reponse: o.result, id: o.id }); if (pend) { const f = pend; pend = null; f(o.result); } return; }
  const ok = r => o.id !== undefined && out({ id: o.id, result: r }), p = o.params || {};
  if (o.method === 'initialize') { note({ caps: p.clientCapabilities }); return ok({ protocolVersion: 1 }); }
  if (o.method === 'session/new') { sid = 'fil-' + process.pid; note({ neuf: sid }); return ok({ sessionId: sid }); }
  if (o.method === 'session/resume') { note({ reprise: p.sessionId }); if (fs.existsSync(J + '.casse')) return out({ id: o.id, error: { code: -32603, message: 'Failed to read session' } }); sid = p.sessionId; return ok({ sessionId: sid }); }
  if (o.method === 'session/set_config_option') { note({ config: p.configId, valeur: p.value }); return ok({}); }
  if (o.method !== 'session/prompt') return ok({});
  const t = p.prompt.map(x => x.text || '').join(''); note({ prompt: t });
  const fin = x => { up(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: x } }); ok({ stopReason: 'end_turn' }); };
  if (/^commande/.test(t)) { const r = cp.spawnSync('bash', ['-c', 'echo "$HOME"; HOME=/ailleurs bash -c \\'echo "$HOME"\\''], { encoding: 'utf8' }); return fin('HOME ' + r.stdout.trim().split('\\n').join(' ')); }
  if (/^question/.test(t)) {
    up(sid, { sessionUpdate: 'tool_call', toolCallId: 'q', name: 'ask_question', rawInput: { questions: [{ question: 'Couleurs ?', options: ['Rouge', 'Vert, clair'], is_multi_select: true }, { question: 'Taille ?', options: ['Petit', 'Grand'] }] }, status: 'pending' });
    out({ id: '1', method: 'elicitation/create', params: { sessionId: sid, toolCallId: 'q', mode: 'form', requestedSchema: { type: 'object', properties: {
      q1: { type: 'array', title: 'Couleurs ?', items: { anyOf: [{ const: '1', title: 'Rouge' }, { const: '2', title: 'Vert, clair' }] } }, q1_other: { type: 'string', title: 'Other' },
      q2: { type: 'string', title: 'Taille ?', oneOf: [{ const: '1', title: 'Petit' }, { const: '2', title: 'Grand' }] }, q2_other: { type: 'string', title: 'Other' } } } } });
    pend = r => { up(sid, { sessionUpdate: 'tool_call_update', toolCallId: 'q', name: 'ask_question', status: 'completed' }); fin('recu ' + JSON.stringify(r)); }; return;
  }
  if (/^modifie/.test(t)) { up(sid, { sessionUpdate: 'tool_call', toolCallId: 'e', name: 'edit_file', rawInput: { Path: '/x/a.txt', Edits: [{ Target: 'avant1', Replacement: 'apres1' }, { Target: 'avant2', Replacement: 'apres2' }] }, status: 'completed', rawOutput: {} }); return fin('modifie'); }
  if (/^inconnu/.test(t)) { out({ id: '9', method: 'fs/inconnu', params: {} }); pend = () => fin('debloque'); return; }
  if (/^\\/compact/.test(t)) return ok({ stopReason: 'end_turn' });
  if (/^lent/.test(t)) return setTimeout(() => fin('lent fini'), 6000);
  fin('ok');
}
`, { mode: 0o755 });
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ agy: FAKE }));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, recap: false }));
fs.writeFileSync(path.join(DATA, 'google-accounts.json'), JSON.stringify({ active: 'essai', list: [{ alias: 'essai', id: 'abc123' }] }));
const GH = path.join(DATA, 'google-homes', 'abc123', '.gemini', 'antigravity-cli'); fs.mkdirSync(GH, { recursive: true });
fs.writeFileSync(path.join(GH, 'antigravity-oauth-token'), JSON.stringify({ access_token: 'x'.repeat(40) }));

let srv = null;
async function start(more) {
  TOKEN = '';
  srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT].concat(more || []), { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1', KLONIDESK_LOGIN_GATE: 'off', KLONIDESK_MEM_TEST: '1' }), stdio: 'ignore' });
  await until(() => { try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* attend */ } return TOKEN; }, 25000);
  await sleep(300);
}
const evs = []; let ac = null;
function listen(sid) {
  ac = new AbortController(); const my = ac;
  (async () => { try { const r = await fetch('http://127.0.0.1:' + PORT + '/api/events?id=' + sid + '&t=' + TOKEN, { signal: my.signal }), rd = r.body.getReader(), dec = new TextDecoder(); let b = '';
    for (;;) { const { value, done } = await rd.read(); if (done) break; b += dec.decode(value, { stream: true }); let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); if (l.startsWith('data: ')) try { evs.push(JSON.parse(l.slice(6))); } catch (e) { /* autre */ } } } } catch (e) { /* coupe */ } })();
}
async function tour(sid, text) { const n = evs.length; await api('/api/send', { id: sid, text }); const r = await until(() => evs.slice(n).find(e => e.type === 'result')); return { r, ev: evs.slice(n), texte: evs.slice(n).filter(e => e.type === 'assistant').flatMap(e => e.message.content).filter(c => c.type === 'text').map(c => c.text).join('') }; }

(async () => {
  try {
    await start(); check(!!TOKEN, 'serveur demarre');
    const { id } = await api('/api/new', { engine: 'agy', model: 'gemini-4-hydrogen-low', mode: 'bypassPermissions', cwd: ROOT, title: 'Essai' }); check(!!id, 'session Google creee');
    listen(id); await sleep(300);

    const liste = async () => JSON.parse((await (async () => { const c = new AbortController(), r = await fetch('http://127.0.0.1:' + PORT + '/api/list?t=' + TOKEN, { signal: c.signal }), rd = r.body.getReader(); let b = ''; while (!b.includes('\n\n')) b += new TextDecoder().decode((await rd.read()).value); c.abort(); return b; })()).split('\n\n')[0].slice(6)).find(x => x.id === id);
    const prep = await until(() => journal().find(x => x.neuf), 6000), l0 = await liste();
    check(!!prep && l0.empty === true && !l0.codexThread, '8a. nouvelle session : agy pret avant le 1er message, session toujours « vide »', { prep, empty: l0.empty, fil: l0.codexThread });
    let t = await tour(id, 'commande'), j = journal();
    check(j.filter(x => x.start).length === 1 && j.filter(x => x.neuf).length === 1 && (await liste()).codexThread === (prep || {}).neuf, '8b. le 1er message prend ce fil, sans rien relancer', j.filter(x => x.start || x.neuf));
    check((j.find(x => x.start) || {}).start.includes('--dangerously-skip-permissions'), '1a. « tout autoriser » : agy lance sans bac a sable', j[0]);
    check(j.some(x => x.config === 'mode' && x.valeur === 'accept-edits') && !j.some(x => x.valeur === 'auto'), '1b. jamais le mode « auto », qui impose le bac a sable', j.filter(x => x.config));
    check(t.texte === 'HOME ' + os.homedir() + ' /ailleurs', '1c. commandes avec le vrai HOME, un HOME choisi par un script reste', t.texte);
    check(j.find(x => x.start).home !== os.homedir(), '1d. agy lui-meme garde le dossier de son compte');

    check(!!(j.find(x => x.caps) || { caps: {} }).caps.elicitation, '2a. questions natives annoncees a agy');
    let n = evs.length; await api('/api/send', { id, text: 'question' });
    const q = await until(() => evs.slice(n).find(e => e.type === 'kloni' && e.subtype === 'perm'));
    check(!!q && q.req.tool_name === 'AskUserQuestion' && q.req.input.questions.length === 2 && q.req.input.questions[0].multiSelect && q.req.input.questions[0].options[1].label === 'Vert, clair', '2b. carte de question avec les choix', q);
    const li = await api('/api/status?id=' + id); check(li && li.status !== 'working', '2c. la session « attend »', li && li.status);
    await api('/api/perm', { id, reqId: q && q.reqId, decision: 'allow', answers: { 'Couleurs ?': 'Vert, clair, Rouge, mauve', 'Taille ?': 'Moyen' } });
    await until(() => evs.slice(n).find(e => e.type === 'result'));
    const rep = (journal().find(x => x.reponse && x.reponse.action) || {}).reponse;
    check(JSON.stringify(rep) === JSON.stringify({ action: 'accept', content: { q1: ['2', '1'], q1_other: 'mauve', q2_other: 'Moyen' } }), '2d. choix et texte libre renvoyes a agy, meme tour', rep);

    t = await tour(id, 'modifie'); const ed = t.ev.filter(e => e.type === 'assistant').flatMap(e => e.message.content).find(c => c.type === 'tool_use');
    check(ed && ed.input.old_string === 'avant1\n[...]\navant2' && ed.input.new_string === 'apres1\n[...]\napres2', '3. avant / apres du fichier modifie', ed);

    t = await tour(id, 'inconnu'); check(t.texte === 'debloque', '3b. demande inconnue d’agy : reponse, pas d’attente sans fin', t.texte);

    const fil = journal().find(x => x.neuf).neuf;
    await api('/api/control', { id, mode: 'default' }); t = await tour(id, 'bonjour'); j = journal(); let st = j.filter(x => x.start);
    check(st.length === 2 && !st[1].start.includes('--dangerously-skip-permissions'), '4a. mode « demander » : processus relance sans l’option', st);
    check(j.some(x => x.reprise === fil) && t.texte === 'ok' && !t.r.is_error, '4b. meme discussion, reponse normale', { fil, t: t.texte });
    await api('/api/control', { id, mode: 'bypassPermissions' }); await tour(id, 'bonjour'); st = journal().filter(x => x.start);
    check(st.length === 3 && st[2].start.includes('--dangerously-skip-permissions'), '4c. retour a « tout autoriser »', st.map(x => x.start));
    await tour(id, 'bonjour'); check(journal().filter(x => x.start).length === 3, '4d. meme mode : aucun processus de plus');

    { const gros = 'DEBUT consigne ' + 'x'.repeat(150000) + ' MILIEU-SECRET ' + 'y'.repeat(150000) + ' FIN consigne'; t = await tour(id, gros);
      const pr = journal().filter(x => x.prompt).pop().prompt, f = (/fichier ("[^"]+")/.exec(pr) || [])[1];
      check(pr.length < 60000 && pr.startsWith('DEBUT consigne') && pr.endsWith('FIN consigne') && f && fs.readFileSync(JSON.parse(f), 'utf8') === gros, '7. gros collage : texte entier dans un fichier (agy le coupait en silence)', pr.length); }

    { // commandes « / » : Claude Code insere leur mode d'emploi, agy oubliait de le lire une fois sur deux
      const proj = path.join(DATA, 'proj'), C = path.join(proj, '.claude', 'commands'); fs.mkdirSync(C, { recursive: true }); fs.mkdirSync(path.join(proj, '.claude', 'skills', 'dessin'), { recursive: true });
      fs.writeFileSync(path.join(C, 'goafond.md'), '---\ndescription: a fond\n---\nMETHODE-GOAFOND pour « $ARGUMENTS »'); fs.writeFileSync(path.join(C, 'longue.md'), 'DEBUT-LONGUE ' + 'z'.repeat(90000) + ' FIN-LONGUE');
      fs.writeFileSync(path.join(proj, '.claude', 'skills', 'dessin', 'SKILL.md'), 'METHODE-DESSIN');
      const sc = (await api('/api/new', { engine: 'agy', model: 'gemini-4-hydrogen-low', mode: 'bypassPermissions', cwd: proj, title: 'Commandes' })).id; ac.abort(); listen(sc); await sleep(400);
      const der = () => journal().filter(x => x.prompt).pop().prompt; n = evs.length;
      await tour(sc, '/goafond le point 2'); let d = der();
      check(d.startsWith('/goafond le point 2\n') && d.includes('METHODE-GOAFOND pour « le point 2 »') && !d.includes('description: a fond'), '10a. commande « / » : mode d’emploi insere, avec la precision tapee', d);
      check(evs.slice(n).some(e => e.subtype === 'user' && e.text === '/goafond le point 2'), '10b. a l’ecran : seulement ce qui a ete tape');
      await tour(sc, '/dessin'); check(der().includes('METHODE-DESSIN'), '10c. idem pour un skill', der());
      await tour(sc, '/longue'); d = der(); check(d.length < 20000 && d.includes('DEBUT-LONGUE') && /lis le fichier en entier/.test(d), '10d. mode d’emploi tres long : son debut et l’ordre de le lire', d.length);
      await tour(sc, '/inconnue x'); check(der() === '/inconnue x', '10e. temoin : commande inconnue, texte intact', der());
      await tour(sc, 'voir /goafond plus tard'); check(der() === 'voir /goafond plus tard', '10f. temoin : le nom au milieu d’une phrase n’est pas une commande', der());
      const l = (await api('/api/slash?id=' + sc)).map(x => x.n), ini = evs.filter(e => e.subtype === 'init').pop();
      check(l.includes('goafond') && l.includes('dessin') && l.includes('compact') && !l.includes('clear') && ini && ini.init.slash.includes('goafond'), '10g. liste proposee : le projet et ce qu’agy sait faire, pas /clear', l);
      await tour(sc, '/compact'); check(evs.some(e => e.subtype === 'notice' && /résumée/.test(e.text)), '10h. /compact : un retour s’affiche');
      const us = evs.filter(e => e.subtype === 'user' && e.text === '/longue').pop(), nf = await api('/api/new', { forkOf: sc, before: us && us.ts }); // « Repartir d'ici »
      const lf = JSON.parse(await (async () => { const c = new AbortController(), r = await fetch('http://127.0.0.1:' + PORT + '/api/list?t=' + TOKEN, { signal: c.signal }), rd = r.body.getReader(); let b = ''; while (!b.includes('\n\n')) b += new TextDecoder().decode((await rd.read()).value); c.abort(); return b.split('\n').find(x => x.startsWith('data: ')).slice(6); })());
      const sf = (lf.sessions || lf).find(x => x.id === nf.id); check(sf && sf.agy && /reprise/.test(sf.title) && /hydrogen/.test(sf.model), '11a. repartir d’un message : une copie, toujours sur Google', { nf, sf: sf && [sf.agy, sf.title, sf.model] });
      const md = fs.readFileSync(path.join(DATA, 'discussions', nf.id + '.md'), 'utf8'); check(md.includes('/dessin') && !md.includes('/longue') && !md.includes('/inconnue'), '11b. la copie s’arrete juste avant ce message', md.slice(-300));
      ac.abort(); listen(nf.id); await sleep(200); await tour(nf.id, 'autre suite'); check(/Reprise de la discussion KloniDesk/.test(der()) && /autre suite$/.test(der()), '11c. Google recoit le debut du fil', der().slice(0, 200));
      check((await api('/api/new', { forkOf: sc, before: '2020-01-01T00:00:00.000Z' })).error, '11d. temoin : message introuvable = refus clair');
      await api('/api/close', { id: nf.id });
      await api('/api/close', { id: sc }); ac.abort(); listen(id); await sleep(300);
    }

    const avant = journal().filter(x => x.start).length;
    n = evs.length; await api('/api/send', { id, text: 'lent' }); await sleep(800);
    await api('/api/quit', { keep: 1 }).catch(() => {}); await until(() => srv.exitCode !== null, 8000); if (ac) ac.abort();
    await start(['--restart']); listen(id);
    const f = await until(() => { const k = evs.findIndex((e, x) => x >= n && e.type === 'assistant' && e.message.content.some(c => c.text === 'lent fini')); return k >= 0 && evs.slice(k).find(e => e.type === 'result'); }, 15000); // le flux rejoue l'historique : attendre CETTE reponse
    check(!!f, '6a. relance du serveur en plein tour : la reponse arrive');
    await tour(id, 'bonjour'); check(journal().filter(x => x.start).length === avant, '6b. le processus garde son reglage apres la relance', journal().filter(x => x.start).length);

    fs.writeFileSync(JOURNAL + '.casse', ''); await api('/api/control', { id, mode: 'default' });
    t = await tour(id, 'suite'); const pr = journal().filter(x => x.prompt).pop().prompt;
    check(/Reprise de la discussion KloniDesk/.test(pr) && /lent fini/.test(pr) && /suite$/.test(pr), '5a. fil perdu chez Google : la discussion est redonnee', pr.slice(-300));
    check(t.ev.some(e => e.type === 'kloni' && e.subtype === 'notice' && /redonnée/.test(e.text)) && !t.r.is_error, '5b. et c’est dit a l’ecran');
    await api('/api/close', { id });

    await api('/api/mem-test', { id, hold: 1, resume: 1 }); await sleep(200);
    const s9 = (await api('/api/new', { engine: 'agy', model: 'gemini-4-hydrogen-low', mode: 'bypassPermissions', cwd: ROOT, title: 'Essai memoire' })).id; await sleep(700);
    const nb = journal().filter(x => x.start).length; ac.abort(); listen(s9); await sleep(200); n = evs.length; await api('/api/send', { id: s9, text: 'bonjour' }); await sleep(1500);
    check(journal().filter(x => x.start).length === nb && evs.slice(n).some(e => /Memoire du serveur/.test(e.text || '')), '9a. RAM pleine : la session Google attend, comme Claude');
    await api('/api/mem-test', { id: s9, hold: 100, resume: 100 });
    check(!!await until(() => evs.slice(n).find(e => e.type === 'result'), 16000), '9b. le message garde part tout seul quand la RAM redescend');
    await api('/api/close', { id: s9 });
  } catch (e) { fails++; console.error('EXCEPTION', e); }
  finally { try { ac && ac.abort(); } catch (e) { /* fini */ } try { srv && srv.kill(); } catch (e) { /* fini */ } await sleep(3500); try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tant pis */ } }
  console.log(fails ? '\nECHEC : ' + fails : '\nTOUT OK'); process.exit(fails ? 1 : 0);
})();
