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
// Taches vivantes : seulement si le processus de Claude tourne (il les porte) ; filet : 12 h max sans fin annoncee
function bgInfo(s) {
  if (!s.proc || !s.tasks || !s.tasks.size) return null;
  for (const [k, t] of s.tasks) if (Date.now() - t.at > 12 * 3600 * 1000) s.tasks.delete(k);
  // 12/12 : une commande de fond TERMINEE dont la fin n'a jamais ete annoncee (serveur relance, compactage) restait « en cours » 12 h.
  // Une commande de fond est un processus ENFANT de Claude : plus aucun enfant (et la tache a plus de 90 s) = fantome, on l'oublie.
  if (s.proc && s.proc.pid && Date.now() - (s.bgChk || 0) > 8000) {
    s.bgChk = Date.now();
    try {
      const rows = require('child_process').execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8', timeout: 3000 }).trim().split('\n').map(l => l.trim().split(/\s+/).map(Number));
      const kids = new Map(); for (const [pid, pp] of rows) { if (!kids.has(pp)) kids.set(pp, []); kids.get(pp).push(pid); }
      let nd = 0; const st = [s.proc.pid]; while (st.length && nd < 500) { const x = st.pop(); for (const c of kids.get(x) || []) { nd++; st.push(c); } }
      if (nd === 0) for (const [k, t] of s.tasks) if (!t.agent && Date.now() - t.at > 90000) s.tasks.delete(k);
    } catch (e) { /* mesure impossible : on garde l'etat */ }
  }
  const v = [...s.tasks.values()]; if (!v.length) return null;
  return { n: v.length, agents: v.filter(t => t.agent).length, desc: (v.find(t => t.agent) || v[0]).desc };
}
function bgBusy(s) { return !!bgInfo(s); }
