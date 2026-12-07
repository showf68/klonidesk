'use strict';
// ---------- Taches planifiees (24/11/2026, l’auteur) ----------
// « Je veux un truc de taches que tu te notes a faire, independant : par exemple demain a 10h tu vas sur Fournisseur sur
// SUPERCHROME tout seul et tu verifies ; et un truc dans KD ou je peux voir les taches en attente et ou elles en sont. »
// Une tache = { titre, quand, prompt, modele }. A l'heure dite, le serveur ouvre une VRAIE session (comme un bouton
// d'action) et lui envoie le prompt : elle tourne ici, avec SUPERCHROME, les outils et les coffres de cette machine.
// « Ou elle en est » = l'etat de cette session (en cours / t'attend / finie) + sa derniere phrase, lus en direct.
// Fichier : DATA_DIR/taches.json. Poser une tache : POST /api/taches {op:'add'} ou `node tools/tache.js add ...`.
const TASKS_FILE = path.join(DATA_DIR, 'taches.json');
const TASK_LATE_MS = 12 * 3600 * 1000; // serveur arrete a l'heure dite : lancee au retour si le retard est < 12 h, sinon « manquee »
let tasks = [];
try { tasks = JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8')); if (!Array.isArray(tasks)) tasks = []; } catch (e) { tasks = []; }
// 03/12/2026 (l’auteur, quota du compte 910 a 98 %) : les taches tournent TOUJOURS en Sonnet (Opus par defaut = quota qui fond). Les anciennes aussi.
let tasksMigrated = 0; for (const t of tasks) if (t.model !== 'sonnet') { t.model = 'sonnet'; tasksMigrated++; }
function saveTasks() {
  try { fs.writeFileSync(TASKS_FILE + '.tmp', JSON.stringify(tasks, null, 1)); fs.renameSync(TASKS_FILE + '.tmp', TASKS_FILE); } catch (e) { log('taches : ecriture impossible ' + e.message); }
}
// Derniere phrase de Claude dans la session (texte hors sous-agents), pour « ou elle en est »
function taskLastText(s) {
  for (let i = s.buffer.length - 1; i >= 0; i--) {
    const o = s.buffer[i];
    if (o.type === 'assistant' && !o.parent_tool_use_id && o.message && Array.isArray(o.message.content)) {
      const t = o.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
      if (t) return t.slice(-600);
    }
  }
  return '';
}
// Etat lisible, calcule depuis la session lancee (et garde dans la tache : il survit a la fermeture de la session)
function taskView(t) {
  const s = t.sessionId && sessions.get(t.sessionId);
  if (s && t.state === 'lancee') {
    const txt = taskLastText(s); if (txt) t.last = txt;
    if (s.status === 'waiting') t.live = 'attend';
    else if (s.status === 'working' || s.status === 'starting' || bgBusy(s)) t.live = 'en_cours';
    else if (s.pending) t.live = 'en_cours';
    else { t.live = 'finie'; if (!t.doneAt) { t.doneAt = Date.now(); saveTasks(); } }
  } else if (t.state === 'lancee' && !s) t.live = t.live === 'finie' ? 'finie' : 'fermee';
  return { id: t.id, title: t.title, when: t.when, model: t.model, repeat: t.repeat || '', state: t.state, live: t.live || '', sessionId: s ? t.sessionId : '',
    launchedAt: t.launchedAt || 0, doneAt: t.doneAt || 0, last: t.last || '', created: t.created, by: t.by || '', prompt: t.prompt, error: t.error || '' };
}
function tasksList() {
  return tasks.slice().sort((a, b) => (a.state === 'attente' ? 0 : 1) - (b.state === 'attente' ? 0 : 1) || (a.state === 'attente' ? a.when - b.when : (b.launchedAt || b.when) - (a.launchedAt || a.when))).map(taskView);
}
// Session lancee comme le bouton IA des mails (29-mails.js) : profil Opus / Sonnet / Fable de cette machine
function taskSession(t) {
  const to = 'sonnet'; // jamais Opus ni Fable pour une tache (03/12)
  const re = to === 'fable' ? /fable/i : to === 'sonnet' ? /sonnet/i : /opus/i;
  const p = wtPresets().find(x => re.test((x.model || '') + x.name)) || wtPresets()[0];
  const cwd = t.cwd && fs.existsSync(t.cwd) ? t.cwd : p && p.cwd && fs.existsSync(p.cwd) ? p.cwd : DEFAULT_CWD;
  return createSession({ cwd, model: to === 'fable' ? (modelFor('fable') || 'fable') : p && (p.model || modelFor(p.id)) || to, mode: p && p.mode, env: p && p.env, title: '⏰ ' + t.title, autoTitle: false });
}
function taskRun(t, why) {
  try {
    const s = taskSession(t);
    const head = '[Tache planifiee KloniDesk « ' + t.title + ' » - lancee ' + (why || 'a l’heure prevue') + ' le ' + new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) + ' (heure de Paris). '
      + 'Personne ne regarde en direct : travaille seul jusqu’au bout, puis termine par un court bilan (ce qui a change, ce qui attend une decision de ' + USER_NAME + ').]\n\n';
    send(s, head + t.prompt);
    t.sessionId = s.id; t.launchedAt = Date.now(); t.state = 'lancee'; t.live = 'en_cours'; t.doneAt = 0; t.last = ''; t.error = '';
    log('tache lancee : ' + t.title + ' -> session ' + s.id);
    if (t.repeat === 'jour' || t.repeat === 'semaine' || t.repeat === 'mois') { // la suivante, meme heure le lendemain / 7 jours plus tard / le mois suivant (jamais dans le passe) ; « semaine » : 06/12, « mois » : 07/12 (compta)
      const step = (t.repeat === 'semaine' ? 7 : 1) * 24 * 3600 * 1000;
      let w = t.when;
      if (t.repeat === 'mois') { const d = new Date(w); while (d.getTime() <= Date.now()) { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); } w = d.getTime(); } // meme jour (28-31 : dernier jour du mois court), meme heure
      else while (w <= Date.now()) w += step;
      tasks.push({ id: crypto.randomBytes(5).toString('hex'), title: t.title, when: w, prompt: t.prompt, model: t.model, cwd: t.cwd, repeat: t.repeat, state: 'attente', created: Date.now(), by: t.by });
    }
  } catch (e) { t.state = 'echec'; t.error = e.message; log('tache en echec : ' + t.title + ' : ' + e.message); }
  saveTasks(); broadcastList();
}
function tasksTick() {
  const now = Date.now();
  for (const t of tasks.slice()) {
    if (t.state !== 'attente' || t.when > now) continue;
    if (now - t.when > TASK_LATE_MS) { t.state = 'manquee'; t.error = 'serveur arrete a l’heure prevue'; saveTasks(); continue; }
    taskRun(t, now - t.when > 120000 ? 'en retard (serveur arrete a l’heure prevue)' : '');
  }
}
setInterval(tasksTick, 30000);
setTimeout(tasksTick, 5000);
// Operations (page, appli, outil en ligne de commande)
function taskOp(b) {
  const op = String(b.op || '');
  if (op === 'add') {
    const title = String(b.title || '').trim().slice(0, 120), prompt = String(b.prompt || '').trim();
    const when = typeof b.when === 'number' ? b.when : Date.parse(String(b.when || ''));
    if (!title || !prompt) throw new Error('titre et prompt obligatoires');
    if (!Number.isFinite(when)) throw new Error('heure illisible (ex. 2026-11-25T10:00:00+01:00)');
    if (prompt.length > 20000) throw new Error('prompt trop long (20 000 caracteres max)');
    const t = { id: crypto.randomBytes(5).toString('hex'), title, when, prompt, model: 'sonnet', // toujours Sonnet (03/12), quel que soit `b.model`
      cwd: typeof b.cwd === 'string' ? b.cwd : '', repeat: b.repeat === 'jour' || b.repeat === 'semaine' || b.repeat === 'mois' ? b.repeat : '', state: 'attente', created: Date.now(), by: String(b.by || '').slice(0, 60) };
    tasks.push(t); saveTasks(); return taskView(t);
  }
  const t = tasks.find(x => x.id === String(b.id || '')); if (!t) throw new Error('tache introuvable');
  if (op === 'run') { if (t.state === 'lancee' && t.live === 'en_cours') throw new Error('deja en cours'); taskRun(t, 'a la main depuis KloniDesk'); return taskView(t); }
  if (op === 'cancel') { if (t.state !== 'attente') throw new Error('seule une tache en attente s’annule'); t.state = 'annulee'; saveTasks(); return taskView(t); }
  if (op === 'delete') { if (t.state === 'attente') throw new Error('annuler d’abord'); tasks = tasks.filter(x => x !== t); saveTasks(); return { id: t.id, deleted: true }; }
  if (op === 'move') { if (t.state !== 'attente') throw new Error('seule une tache en attente se deplace'); const w = Date.parse(String(b.when || '')); if (!Number.isFinite(w)) throw new Error('heure illisible'); t.when = w; saveTasks(); return taskView(t); }
  throw new Error('operation inconnue');
}
