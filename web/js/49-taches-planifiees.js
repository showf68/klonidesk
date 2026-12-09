'use strict';
// ---------- Taches planifiees (24/11/2026, l’auteur) : voir les taches en attente et ou elles en sont ----------
// Serveur : src/35-taches-planifiees.js (a l'heure dite, une vraie session s'ouvre avec le prompt). Ici : la liste,
// l'etat en direct (en attente / en cours / t'attend / finie), la derniere phrase, et Annuler / Lancer / Supprimer / + Nouvelle.
const TASK_LIVE = { en_cours: ['En cours', 'work'], attend: ['T’attend', 'wait'], quota: ['En attente quota', 'wait'], echec: ['Échec', 'bad'], finie: ['Finie', 'done'], fermee: ['Session fermée', 'idle'] };
const TASK_MODEL_NAME = { auto: 'Auto', neon: 'Gemini 4 Neon', 'sonnet-g': 'Sonnet (Google)', sonnet: 'Sonnet', hydrogen: 'Gemini 4 Hydrogen', carbon: 'Gemini 4 Carbon', 'opus-g': 'Opus (Google)', codex: 'Codex' };
const TASK_STATE = { attente: ['En attente', 'plan'], annulee: ['Annulée', 'idle'], manquee: ['Manquée', 'bad'], echec: ['Échec', 'bad'] };
let taskCount = 0;
if (!EMBED) {
  const b = el('button', 'tbtn', 'Tâches planifiées'); b.id = 'tachbtn'; b.title = 'Les tâches qui se lancent toutes seules à une heure donnée, et où elles en sont';
  b.onclick = () => { const p = $('#morepop'); if (p) p.classList.remove('on'); openTasks(); };
  const k = $('#kanbtn'); if (k && k.parentNode) k.parentNode.insertBefore(b, k.nextSibling); else { const m = $('#morepop .tmenu'); if (m) m.appendChild(b); }
  // compteur dans le menu (taches en attente + en cours), relu chaque minute
  const count = async () => { try { const j = await api('/api/taches'); const L = j.tasks || []; taskCount = L.filter(t => t.state === 'attente' || (t.state === 'lancee' && /en_cours|attend|quota/.test(t.live))).length; b.textContent = 'Tâches planifiées' + (taskCount ? ' (' + taskCount + ')' : ''); } catch (e) { /* serveur en relance */ } };
  setTimeout(count, 3000); setInterval(count, 60000);
}
function openTasks() {
  let k = $('#tasks');
  if (!k) {
    k = el('div', ''); k.id = 'tasks'; document.body.appendChild(k);
    k.addEventListener('mousedown', e => { if (e.target === k) closeTasks(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#tasks.on') && !$('#tasks .tkform.on')) closeTasks(); });
  }
  k.classList.add('on'); drawTasks();
  clearInterval(openTasks.t); openTasks.t = setInterval(() => { if ($('#tasks.on') && !$('#tasks .tkform.on')) drawTasks(); }, 5000);
}
function closeTasks() { const k = $('#tasks'); if (k) k.classList.remove('on'); clearInterval(openTasks.t); }
function taskWhen(ms) {
  const d = new Date(ms), now = Date.now(), diff = ms - now;
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const day = new Date(now).toDateString() === d.toDateString() ? 'aujourd’hui' : new Date(now + 864e5).toDateString() === d.toDateString() ? 'demain' : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  if (diff > 0) { const h = Math.floor(diff / 36e5), m = Math.round((diff % 36e5) / 6e4); return day + ' ' + hm + ' · dans ' + (h ? h + ' h ' : '') + m + ' min'; }
  return day + ' ' + hm;
}
async function drawTasks() {
  const k = $('#tasks'); if (!k) return;
  let L = [];
  try { L = (await api('/api/taches')).tasks || []; } catch (e) { k.innerHTML = '<div class="tkb"><div class="tkh"><b>Tâches planifiées</b><button class="kbx">✕</button></div><p class="tkempty">' + esc(e.message) + '</p></div>'; k.querySelector('.kbx').onclick = closeTasks; return; }
  const wait = L.filter(t => t.state === 'attente'), other = L.filter(t => t.state !== 'attente');
  const pill = t => { const [txt, cls] = t.state === 'lancee' ? (TASK_LIVE[t.live] || ['Lancée', 'work']) : (TASK_STATE[t.state] || [t.state, 'idle']); return '<span class="tkp tk-' + cls + '">' + txt + '</span>'; };
  const repTxt = t => t.repeat === 'semaine' ? ' · chaque semaine' : t.repeat === 'mois' ? ' · chaque mois' : t.repeat ? ' · chaque jour' : '';
  const mdlTxt = t => t.usedLabel || TASK_MODEL_NAME[t.model] || t.model || 'Auto';
  const card = t => '<div class="tkc" data-id="' + esc(t.id) + '">'
    + '<div class="tkl1">' + pill(t) + '<b dir="auto">' + esc(t.title) + '</b><span class="tkm">' + esc(mdlTxt(t) + repTxt(t)) + '</span></div>'
    + '<div class="tkl2">' + (t.state === 'attente' ? '⏰ ' + esc(taskWhen(t.when)) : 'Lancée ' + esc(taskWhen(t.launchedAt || t.when)) + (t.doneAt ? ' · finie ' + esc(taskWhen(t.doneAt)) : '')) + (t.error ? ' · <span class="tkerr">' + esc(t.error) + '</span>' : '') + '</div>'
    + (t.last ? '<div class="tklast" dir="auto">' + esc(t.last.split('\n').filter(x => x.trim()).slice(-4).join('\n')) + '</div>' : '')
    + '<details class="tkpr"><summary>Ce qu’elle doit faire</summary><pre dir="auto">' + esc(t.prompt) + '</pre></details>'
    + '<div class="tka">'
    + (t.sessionId ? '<button data-a="open">Ouvrir la session</button>' : '')
    + (t.state === 'attente' ? '<button data-a="run">Lancer maintenant</button><button data-a="cancel">Annuler</button>' : '<button data-a="run">Relancer</button><button data-a="delete">Retirer</button>')
    + '</div></div>';
  k.innerHTML = '<div class="tkb"><div class="tkh"><b>Tâches planifiées</b><span>elles se lancent toutes seules à l’heure dite, dans une vraie session de ce serveur</span><button class="tknew">＋ Nouvelle</button><button class="kbx">✕</button></div>'
    + '<div class="tkbody">'
    + '<h4>En attente <span>' + wait.length + '</span></h4>' + (wait.length ? wait.map(card).join('') : '<p class="tkempty">Aucune tâche en attente.</p>')
    + '<h4>Lancées <span>' + other.length + '</span></h4>' + (other.length ? other.map(card).join('') : '<p class="tkempty">Rien encore.</p>')
    + '</div>'
    + '<form class="tkform"><h4>Nouvelle tâche</h4><input name="ttl" placeholder="Titre (ex. Réponses des fournisseurs)" required>'
    + '<div class="tkrow"><input name="when" type="datetime-local" required><select name="model"><option value="auto">Auto (selon quota)</option><option value="neon">Gemini 4 Neon</option><option value="sonnet-g">Sonnet (Google)</option><option value="sonnet">Sonnet (Anthropic)</option><option value="codex">Codex</option></select><label><input name="repeat" type="checkbox"> chaque jour</label></div>'
    + '<textarea name="prompt" rows="6" placeholder="Ce que la session doit faire toute seule" required></textarea>'
    + '<div class="tka"><button type="submit">Poser la tâche</button><button type="button" data-a="close">Fermer</button></div></form></div>';
  k.querySelector('.kbx').onclick = closeTasks;
  const f = k.querySelector('.tkform');
  k.querySelector('.tknew').onclick = () => { f.classList.add('on'); const d = new Date(Date.now() + 36e5); d.setMinutes(0, 0, 0); f.when.value = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); f.ttl.focus(); };
  f.querySelector('[data-a=close]').onclick = () => f.classList.remove('on');
  f.onsubmit = async e => {
    e.preventDefault();
    const r = await api('/api/taches', { op: 'add', title: f.ttl.value, when: new Date(f.when.value).getTime(), model: f.model.value, repeat: f.repeat.checked ? 'jour' : '', prompt: f.prompt.value, by: (meta && meta.userName) || '' });
    if (r.error) return toast(r.error);
    toast('Tâche posée : ' + taskWhen(r.task.when)); f.classList.remove('on'); drawTasks();
  };
  k.querySelectorAll('.tkc [data-a]').forEach(btn => btn.onclick = async () => {
    const id = btn.closest('.tkc').dataset.id, a = btn.dataset.a, t = L.find(x => x.id === id);
    if (a === 'open') { closeTasks(); openSession(t.sessionId); return; }
    const r = await api('/api/taches', { op: a, id });
    if (r.error) return toast(r.error);
    toast(a === 'run' ? 'Lancée : la session s’ouvre dans la liste' : a === 'cancel' ? 'Annulée' : 'Retirée');
    drawTasks();
  });
}
