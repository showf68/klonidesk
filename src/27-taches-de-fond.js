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
  // Claude Code ecrit la sortie de chaque tache dans /tmp/claude-<uid>/<dossier>/<session>/tasks/<id>.output et la GARDE OUVERTE tant
  // qu'elle tourne : fichier absent, ou plus aucun processus qui l'ouvre (et tache de plus de 90 s) = fantome, on l'oublie.
  if (Date.now() - (s.bgChk || 0) > 8000) {
    s.bgChk = Date.now();
    try {
      const root = '/tmp/claude-' + (process.getuid ? process.getuid() : 0), files = new Map();
      const ls = d => { try { return fs.readdirSync(d); } catch (e) { return []; } };
      for (const d1 of ls(root)) for (const d2 of ls(path.join(root, d1))) { const td = path.join(root, d1, d2, 'tasks'); let l; try { l = fs.readdirSync(td); } catch (e) { continue; } for (const f of l) if (f.endsWith('.output')) files.set(f.slice(0, -7), path.join(td, f)); }
      for (const [k, t] of s.tasks) {
        if (t.agent || Date.now() - t.at < 90000) continue;
        const f = t.ids.map(i => files.get(i)).find(Boolean);
        let alive = !!f;
        if (f) { let r = ''; try { r = require('child_process').execFileSync('find', ['/proc', '-maxdepth', '3', '-path', '/proc/[0-9]*/fd/*', '-lname', '*' + path.basename(f)], { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { r = e.status === 1 && e.stdout ? String(e.stdout) : 'mesure-impossible'; } alive = !!r.trim(); } // find sort 1 des qu'un /proc d'un autre compte est illisible : la sortie reste valable
        if (!alive) s.tasks.delete(k);
      }
    } catch (e) { /* mesure impossible : on garde l'etat */ }
  }
  const v = [...s.tasks.values()]; if (!v.length) return null;
  return { n: v.length, agents: v.filter(t => t.agent).length, desc: (v.find(t => t.agent) || v[0]).desc };
}
function bgBusy(s) { return !!bgInfo(s); }
