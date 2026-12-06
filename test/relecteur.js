// Test du relecteur du « tu peux fermer » (30/11/2026) : (1) ses preuves viennent bien des outils du tour, (2) vrai Haiku sur 2 cas :
// reponse prouvee par une commande -> ok ; vrai reste (brouillon a valider) -> doute. Usage : node test/relecteur.js [--sans-llm]
// ⚠️ Le cas « Alter » ci-dessous passe AUSSI avec l'ancien prompt (mesure 30/11) : le correctif porteur est l'attente du resume FRAIS (recapBusy) et les preuves du tour ; ce test garde l'extraction des preuves et le temoin « vrai reste ».
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), { spawnSync } = require('child_process');
const ctx = { process, console, Date, JSON, Math, setTimeout, clearTimeout, USER_NAME: 'l’auteur', SETTINGS: {}, sessions: new Map(), log: () => {}, clip: (t, n) => { t = String(t || '').trim(); return t.length > n ? t.slice(0, n) : t; }, fs, path, spawn: null, RECAP_CWD: '/tmp', CLAUDE: process.env.CLAUDE || require('path').join(require('os').homedir(), '.local', 'bin', 'claude'), accEnv: () => ({}), accActive: () => ({}), emit: () => {}, broadcastList: () => {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '41-relecteur.js'), 'utf8') + '\n;this.relecteurActions = relecteurActions; this.REL_SYS = REL_SYS;', ctx);
let ok = true; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };
const s = { buffer: [
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'old command du tour precedent' } }] } },
  { type: 'kloni', subtype: 'user', text: '/jepeuxfermer' },
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'php gmail_reply_send.php --verify' } }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'b', content: 'OK message_id=18c2 label SENT present dans la boite d envoi' }] } },
] };
const acts = ctx.relecteurActions(s);
check('actions : celles du tour courant seulement (pas le tour precedent)', /gmail_reply_send/.test(acts) && !/old command/.test(acts), acts);
check('actions : le resultat est joint a la commande', /SENT present/.test(acts), acts);
if (process.argv.includes('--sans-llm')) { console.log(ok ? 'TOUT OK' : 'ECHEC'); process.exit(ok ? 0 : 1); }
const ask = (resume, acts2, rep) => {
  const input = 'RESUME DE SESSION (peut etre en retard) :\n' + resume + '\n\nDERNIER MESSAGE DE L’AUTEUR :\n/jepeuxfermer\n\nACTIONS DU TOUR (preuves) :\n' + acts2 + '\n\nREPONSE FINALE DE CLAUDE :\n' + rep;
  const r = spawnSync(ctx.CLAUDE, ['-p', '--model', 'haiku', '--output-format', 'json', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--tools', '', '--system-prompt', ctx.REL_SYS], { input, cwd: '/tmp', encoding: 'utf8', timeout: 90000 });
  try { const j = JSON.parse(r.stdout); return JSON.parse((String(j.result).match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch (e) { return { err: String(r.stdout).slice(0, 200) + String(r.stderr).slice(0, 200) }; }
};
// cas Alter : le resume (en retard) dit « envoi non verifie », mais le tour l'a verifie et la reponse le dit
const a = ask('But: repondre a Alter. Fait: reponse ecrite. Reste: envoi pas encore verifie.', acts, 'Fini : la reponse est partie depuis la boite (verifiee dans la boite d envoi, label SENT). Reste : rien pour toi. Oui, tu peux fermer.');
check('cas Alter (resume en retard, preuve dans les actions) : le relecteur ne doute PAS', a.ok === true, a);
const b = ask('But: repondre a Alter. Fait: brouillon ecrit.', '(aucune)', 'J ai ecrit le brouillon de reponse ci-dessus. Dis-moi si tu veux le modifier, puis je l envoie. Oui, tu peux fermer.');
check('temoin (brouillon en attente de validation) : le relecteur doute', b.ok === false, b);
console.log(ok ? 'TOUT OK' : 'ECHEC'); process.exit(ok ? 0 : 1);
