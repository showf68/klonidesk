'use strict';
// ---------- Agents et taches de fond qui travaillent APRES la fin du tour (19/11, l’auteur) ----------
// Un agent lance en arriere-plan (Agent run_in_background) ou une commande de fond (Bash run_in_background) continue
// alors que Claude a fini son tour : la session est « idle » (point vert) mais du travail tourne encore.
// Suivi par les evenements systeme task_started / task_notification / task_updated du flux de Claude Code.
// Liste des sessions : `bg: { n, agents, desc }` => la page affiche un autre indicateur qui tourne (bleu).
function bgTask(s, o) {
  const ids = [o.task_id, o.tool_use_id].filter(Boolean); if (!ids.length) return;
  const T = s.tasks || (s.tasks = new Map()), before = T.size;
  const ended = o.subtype === 'task_notification' || (o.subtype === 'task_updated' && o.patch && o.patch.status && !/^(running|pending)$/.test(o.patch.status));
  if (ended) { for (const [k, t] of T) if (ids.includes(k) || ids.some(i => t.ids.includes(i))) T.delete(k); }
  else if (o.subtype === 'task_started' && ![...T.values()].some(t => ids.some(i => t.ids.includes(i)))) {
    T.set(ids[0], { ids, agent: !!(o.subagent_type || o.task_type === 'local_agent'), desc: String(o.description || '').slice(0, 80), at: Date.now() });
  } else if (o.subtype === 'task_updated' && o.patch && o.patch.is_backgrounded) { /* deja suivie */ }
  if (T.size !== before) broadcastList();
}
// 12/12 : une commande de fond TERMINEE dont la fin n'a jamais ete annoncee (serveur relance, compactage) restait « en cours » 12 h.
// Claude Code ecrit la sortie de chaque tache dans /tmp/claude-<uid>/<dossier>/<session>/tasks/<id>.output et la GARDE OUVERTE tant
// qu'elle tourne : plus aucun processus qui l'ouvre (et tache de plus de 90 s) = fantome, on l'oublie.
// 23/12 : UNE recherche pour toutes les sessions, sans arreter le serveur. Avant : un `find` bloquant par session et par liste
// (122 s de gel sur 600 s mesurees, 153 gels de plus de 0,3 s en 10 min avec 12 sessions). Linux seulement (/proc).
let bgSweepAt = 0, bgSweepBusy = false;
function bgSweep() {
  if (bgSweepBusy || Date.now() - bgSweepAt < 8000) return;
  const old = () => [...sessions.values()].filter(s => s.proc && s.tasks && [...s.tasks.values()].some(t => !t.agent && Date.now() - t.at > 90000));
  if (!old().length || !fs.existsSync('/proc/self/fd')) return;
  bgSweepBusy = true; bgSweepAt = Date.now();
  const me = '/proc/' + process.pid + '/fd/'; // temoin : nos propres fichiers ouverts doivent sortir, sinon la mesure ne vaut rien
  require('child_process').execFile('find', ['/proc', '-maxdepth', '3', '-path', '/proc/[0-9]*/fd/*', '(', '-lname', '*.output', '-o', '-path', me + '*', ')', '-printf', '%p %l\n'],
    { encoding: 'utf8', timeout: 6000, maxBuffer: 8 * 1048576 }, (e, out) => { // find sort 1 des qu'un /proc d'un autre compte est illisible : la sortie reste valable
      bgSweepBusy = false;
      if (e && e.killed || !String(out).includes(me)) return;
      const open = new Set(); for (const l of String(out).split('\n')) { const m = /\/([^/]+)\.output$/.exec(l); if (m) open.add(m[1]); }
      let gone = 0;
      for (const s of old()) for (const [k, t] of s.tasks) if (!t.agent && Date.now() - t.at > 90000 && !t.ids.some(i => open.has(i))) { s.tasks.delete(k); gone++; }
      if (gone) broadcastList();
    });
}
// Taches vivantes : seulement si le processus de Claude tourne (il les porte) ; filet : 12 h max sans fin annoncee
function bgInfo(s) {
  if (!s.proc || !s.tasks || !s.tasks.size) return null;
  for (const [k, t] of s.tasks) if (Date.now() - t.at > 12 * 3600 * 1000) s.tasks.delete(k);
  bgSweep();
  const v = [...s.tasks.values()]; if (!v.length) return null;
  return { n: v.length, agents: v.filter(t => t.agent).length, desc: (v.find(t => t.agent) || v[0]).desc };
}
function bgBusy(s) { return !!bgInfo(s); }
