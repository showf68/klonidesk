#!/usr/bin/env node
// Taches planifiees de KloniDesk (src/35-taches-planifiees.js), depuis une session Claude ou un terminal de CETTE machine.
//   node tools/tache.js add --quand "2026-11-25 10:00" --titre "Fournisseur : reponses Pi Zero 2 W" --prompt-file p.md [--modele auto|neon|sonnet-g|sonnet|codex] [--chaque-jour | --chaque-semaine | --chaque-mois]
//   node tools/tache.js list            (etat de toutes les taches)
//   node tools/tache.js cancel|run|delete <id>
//   node tools/tache.js move <id> --quand "2026-11-25 14:00"
// --quand sans fuseau = heure de PARIS (ce que dit l’auteur). Parle au serveur local (server.json : port + jeton).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const DATA = process.env.KLONIDESK_DATA || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'KloniDesk') : path.join(os.homedir(), '.local', 'share', 'klonidesk'));
const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8'));
const [cmd, ...rest] = process.argv.slice(2);
const opt = {}, pos = [];
for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) { const k = rest[i].slice(2); opt[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; } else pos.push(rest[i]); }
// « 2026-11-25 10:00 » = Paris : on cherche le decalage de Paris a cette date (hiver +01, ete +02)
function parisTime(s) {
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(s)) return Date.parse(s);
  const m = String(s).match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)$/); if (!m) return NaN;
  const utc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  for (const off of [1, 2]) { const t = utc - off * 3600e3; const p = new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 16).replace(' ', 'T'); if (p === `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`) return t; }
  return NaN;
}
async function api(method, body) {
  const r = await fetch(`http://127.0.0.1:${st.port}/api/taches`, { method, headers: { 'x-kloni-token': st.token, 'content-type': 'application/json', host: `127.0.0.1:${st.port}` }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'reponse illisible (HTTP ' + r.status + ')' }));
  if (!r.ok || j.error) { console.error('ERREUR : ' + (j.error || r.status)); process.exit(1); }
  return j;
}
const fmt = t => new Date(t).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
(async () => {
  if (cmd === 'add') {
    const when = parisTime(String(opt.quand || ''));
    if (!Number.isFinite(when)) { console.error('--quand illisible (ex. "2026-11-25 10:00")'); process.exit(1); }
    const prompt = opt['prompt-file'] ? fs.readFileSync(opt['prompt-file'], 'utf8') : String(opt.prompt || '');
    const j = await api('POST', { op: 'add', title: opt.titre, when, prompt, model: opt.modele || 'auto', repeat: opt['chaque-jour'] ? 'jour' : opt['chaque-semaine'] ? 'semaine' : opt['chaque-mois'] ? 'mois' : '', cwd: opt.dossier || '', by: opt.par || 'Claude' });
    console.log(`TACHE_POSEE id=${j.task.id} quand=${fmt(j.task.when)} (Paris) titre="${j.task.title}" modele=${j.task.usedLabel || j.task.model}${j.task.repeat ? (j.task.repeat === 'semaine' ? ' chaque semaine' : j.task.repeat === 'mois' ? ' chaque mois' : ' chaque jour') : ''}`);
  } else if (cmd === 'list' || !cmd) {
    const j = await api('GET');
    for (const t of j.tasks) console.log(`${t.id}  ${t.state}${t.live ? '/' + t.live : ''}  ${fmt(t.when)}  [${t.usedLabel || t.model}]  ${t.title}${t.sessionId ? '  session=' + t.sessionId : ''}${t.error ? '  ERREUR: ' + t.error : ''}`);
    if (!j.tasks.length) console.log('(aucune tache)');
  } else if (['cancel', 'run', 'delete'].includes(cmd)) {
    const j = await api('POST', { op: cmd, id: pos[0] }); console.log(JSON.stringify(j.task));
  } else if (cmd === 'move') {
    const j = await api('POST', { op: 'move', id: pos[0], when: new Date(parisTime(String(opt.quand || ''))).toISOString() }); console.log(`deplacee : ${fmt(j.task.when)}`);
  } else { console.error('commande inconnue : add | list | cancel | run | delete | move'); process.exit(1); }
})();
