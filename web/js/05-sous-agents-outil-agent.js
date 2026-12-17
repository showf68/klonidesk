'use strict';
// ---------- Sous-agents (outil Agent / Task) : barre au-dessus de la saisie, clic = voir son travail en direct ----------
const isAgentTool = n => n === 'Agent' || n === 'Task';
let agentOpen = null;
// Etat d'un sous-agent (19/11, « toujours un ✓ ») : le tool_result d'un agent LANCE EN ARRIERE-PLAN arrive tout de suite
// (« Async agent launched ») alors que l'agent travaille encore. La vraie fin = evenement systeme task_notification
// (en direct) ou message <task-notification> (historique relu). Etats : run (au premier plan), bg (arriere-plan, travaille),
// ok, err, stop (arrete), unk (lance en arriere-plan, fin inconnue : historique relu sans la notification).
function agentFor(id, inp) {
  let a = st.agents.get(id);
  if (!a) { a = { id, desc: '', type: '', status: 'run', items: [], t0: Date.now(), live: !st.replaying, tools: 0, ms: 0 }; st.agents.set(id, a); }
  if (inp) { a.desc = inp.description || a.desc || (inp.prompt || '').slice(0, 60); a.type = inp.subagent_type || a.type || (inp.name || ''); a.prompt = inp.prompt || a.prompt; }
  return a;
}
function agentPush(a, item) { a.items.push(item); if (agentOpen === a.id) renderAgentView(); }
const agentBusy = a => a.status === 'run' || a.status === 'bg';
function agentDur(a) {
  let ms = a.ms || 0;
  // en cours : derniere duree connue (task_progress) + temps ecoule depuis ; sinon depuis le lancement vu ici
  if (agentBusy(a) && (a.live || a.msAt)) ms = a.msAt ? ms + (Date.now() - a.msAt) : Math.max(ms, Date.now() - a.t0);
  else if (!ms && a.t1 && a.live) ms = a.t1 - a.t0;
  if (ms < 1000) return '';
  const s = Math.round(ms / 1000);
  return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') : Math.floor(s / 3600) + ' h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0');
}
// libelle court : 2 mots (18 car. max) ; le titre complet est dans l'infobulle
function agentShort(a) {
  const w = String(a.desc || a.type || 'Agent').replace(/\s+/g, ' ').trim().split(' ').slice(0, 2).join(' ');
  return w.length > 18 ? w.slice(0, 17) + '\u2026' : w;
}
function agentNTools(a) { return Math.max(a.tools || 0, a.items.filter(x => x.k === 'tool').length); }
function agentMeta(a) {
  const n = agentNTools(a), d = agentDur(a);
  return [n ? n + (n > 1 ? ' outils' : ' outil') : '', d].filter(Boolean).join(' · ');
}
const AG_LABEL = { run: 'travaille', bg: 'travaille en arrière-plan', ok: 'fini', err: 'échec', stop: 'arrêté', unk: 'lancé en arrière-plan' };
function agentIcon(a) {
  if (agentBusy(a)) return '<i class="agspin" aria-hidden="true"></i>';
  return a.status === 'ok' ? '&#10003;' : a.status === 'unk' ? '&#8599;' : '&#10005;';
}
// fin d'un agent : statut de Claude Code -> etat de la carte
function agentEnd(a, status, extra) {
  if (!a) return;
  a.status = status === 'completed' ? 'ok' : status === 'failed' ? 'err' : status === 'killed' || status === 'stopped' ? 'stop' : a.status;
  if (!agentBusy(a) && !a.t1) a.t1 = Date.now();
  if (extra && extra.summary) a.summary = extra.summary;
  if (extra && extra.usage) { if (extra.usage.tool_uses) a.tools = extra.usage.tool_uses; if (extra.usage.duration_ms) a.ms = extra.usage.duration_ms; }
  a.msAt = 0;
  agentSync(a);
}
// evenements systeme task_* (en direct, et rejoues depuis la memoire du serveur)
function agentTask(o) {
  const id = o.tool_use_id; if (!id) return;
  const known = st.agents.get(id), t = st.tools[id];
  if (!known && !(t && isAgentTool(t.name)) && !o.subagent_type && o.task_type !== 'local_agent') return; // tache de fond Bash : pas un agent
  const a = known || agentFor(id, t && t.input);
  a.seenTask = true;
  if (o.subtype === 'task_started') { if (o.description && !a.desc) a.desc = o.description; if (o.subagent_type && !a.type) a.type = o.subagent_type; if (o.is_backgrounded) a.bg = true; if (!agentBusy(a)) a.status = a.bg ? 'bg' : 'run'; }
  else if (o.subtype === 'task_progress') { if (o.usage) { a.tools = o.usage.tool_uses || a.tools; if (o.usage.duration_ms) { a.ms = o.usage.duration_ms; a.msAt = Date.now(); } } if (o.last_tool_name) a.last = o.last_tool_name; if (o.summary) a.summary = o.summary; }
  else if (o.subtype === 'task_notification') agentEnd(a, o.status, o);
  else if (o.subtype === 'task_updated' && o.patch) { if (o.patch.is_backgrounded) a.bg = true; if (o.patch.status && o.patch.status !== 'running' && o.patch.status !== 'pending') agentEnd(a, o.patch.status); }
  agentSync(a);
}
// message <task-notification> (historique relu, ou injecte en direct) : retrouve l'agent par son tool-use-id
function agentNotif(text) {
  const g = k => ((text.match(new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>')) || [])[1] || '').trim();
  const a = st.agents.get(g('tool-use-id')); if (!a) return false;
  agentEnd(a, g('status') || 'completed', { summary: g('summary') });
  return true;
}
// met a jour la ligne de l'outil dans la conversation + la barre des agents
function agentSync(a) {
  const t = st.tools[a.id], s = t && t.e.querySelector('.st');
  if (s) { s.className = 'st agst ' + a.status; s.innerHTML = agentIcon(a) + ' ' + esc(AG_LABEL[a.status] || ''); }
  renderAgents();
  if (agentOpen === a.id) renderAgentView();
}
function renderAgents(map) {
  const bar = $('#agentbar'); if (!bar) return;
  map = map || (st && st.agents) || new Map();
  const all = [...map.values()];
  if (st && st.replaying === false) for (const a of all) if (a.status === 'bg' && !a.seenTask && !a.live) a.status = 'unk'; // relu sans fin connue : pas de faux « travaille »
  const busy = all.filter(agentBusy), done = all.filter(a => !agentBusy(a)).reverse();
  const showAll = bar.dataset.all === '1';
  bar.innerHTML = '';
  bar.classList.toggle('on', all.length > 0);
  // 17/12 : barre COMPACTE (une ligne) : en cours = 2 mots + duree ; termines = UNE pastille « ✓ N » qui se deplie
  const chip = a => {
    const b = el('button', 'agchip ' + a.status);
    b.type = 'button';
    const m = agentDur(a);
    b.innerHTML = '<span class="ags">' + agentIcon(a) + '</span><span class="agd" dir="auto">' + esc(agentShort(a)) + '</span>' + (m ? '<span class="agm">' + esc(m) + '</span>' : '');
    b.title = (a.desc || 'Sous-agent') + (a.type ? ' (' + a.type + ')' : '') + ' : ' + (AG_LABEL[a.status] || '') + (agentMeta(a) ? ' \u00b7 ' + agentMeta(a) : '') + (a.summary ? '\n' + a.summary : '') + '\nClic = voir son travail';
    b.onclick = () => { agentOpen = a.id; renderAgentView(); $('#agentview').classList.add('on'); };
    return b;
  };
  for (const a of busy) bar.appendChild(chip(a));
  if (done.length) {
    const mo = el('button', 'agmore' + (showAll ? ' open' : ''), '\u2713 ' + done.length + ' termin\u00e9' + (done.length > 1 ? 's' : '') + (showAll ? ' \u25b4' : ' \u25be'));
    mo.type = 'button'; mo.title = showAll ? 'Replier' : 'Voir les agents termin\u00e9s'; mo.onclick = () => { bar.dataset.all = showAll ? '' : '1'; renderAgents(); };
    bar.appendChild(mo);
    if (showAll) for (const a of done) bar.appendChild(chip(a));
  }
  clearInterval(renderAgents.tick);
  if (busy.some(a => a.live || a.msAt)) renderAgents.tick = setInterval(() => { if (!document.hidden) renderAgentsTimes(); }, 1000);
}
// la duree qui avance (sans redessiner les cartes : le survol et le clic restent stables)
function renderAgentsTimes() {
  const bar = $('#agentbar'); if (!bar || !st) return;
  const busy = [...st.agents.values()].filter(agentBusy), chips = bar.querySelectorAll('.agchip');
  busy.forEach((a, i) => { const c = chips[i]; if (!c) return; let m = c.querySelector('.agm'); const v = agentDur(a); if (!v) return; if (!m) { m = el('span', 'agm'); c.appendChild(m); } m.textContent = v; });
  if (agentOpen && $('#agentview').classList.contains('on')) { const a = st.agents.get(agentOpen); if (a && agentBusy(a)) { const sm = $('#agentview header .agvm'); if (sm) sm.textContent = agentMeta(a); } }
}
// fin de la relecture : un agent d'arriere-plan relu SANS evenement de tache (historique du disque) = fin inconnue
function agentsAfterReplay() { for (const a of st.agents.values()) { if (a.status === 'bg' && !a.seenTask && !a.live) a.status = 'unk'; agentSync(a); } }
function renderAgentView() {
  const a = st.agents.get(agentOpen); if (!a) return;
  const v = $('#agentview');
  v.querySelector('b').innerHTML = '<span class="agvs ' + a.status + '">' + agentIcon(a) + '</span> ' + esc(a.desc || 'Sous-agent')
    + (a.type ? ' <span class="agt">' + esc(a.type) + '</span>' : '') + ' <span class="agvm">' + esc(agentMeta(a)) + '</span>';
  const body = v.querySelector('.body'), atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  let h = '<div class="agvst ' + a.status + '">' + esc(AG_LABEL[a.status] || '') + (a.last && agentBusy(a) ? ' · dernier outil : ' + esc(shortName(a.last)) : '') + '</div>';
  if (a.prompt) h += '<details class="agp"><summary>Consigne reçue</summary>' + md(a.prompt.slice(0, 6000)) + '</details>';
  for (const x of a.items) {
    if (x.k === 'text') h += '<div class="msg-ai">' + md(x.text) + '</div>';
    else if (x.k === 'tool') h += '<div class="agtool"><b>' + esc(shortName(x.name)) + '</b> ' + esc(toolSummary(x.name, x.input)) + '</div>';
    else if (x.k === 'res') h += '<pre class="agres">' + esc(x.text.slice(0, 3000)) + '</pre>';
    else if (x.k === 'final') h += '<details class="agfinal"' + (agentBusy(a) ? '' : ' open') + '><summary>' + (x.launch ? 'Lancement' : 'Résultat rendu à Claude') + '</summary><div class="msg-ai">' + md(x.text) + '</div></details>';
  }
  if (a.summary && !agentBusy(a)) h += '<div class="agfinal"><div class="lbl">Fin</div>' + esc(a.summary) + '</div>';
  body.innerHTML = h;
  if (atEnd) body.scrollTop = body.scrollHeight;
}
function nearBottom() { return scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 160; }
// 17/12 : « pendant qu'un message s'ecrit, je ne peux pas remonter, ca me ramene en bas » : l'intention de l'utilisateur prime.
// Molette vers le haut / doigt / touches = on lache le bas ; on ne recolle que si l'utilisateur est revenu tout en bas (ou clique ↓).
let followBottom = true;
const distBottom = () => scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
let userAt = 0; // dernier geste de l'utilisateur sur la zone (molette, doigt, clavier)
scrollEl.addEventListener('wheel', e => { userAt = Date.now(); if (e.deltaY < 0) followBottom = false; }, { passive: true });
scrollEl.addEventListener('touchmove', () => { userAt = Date.now(); if (distBottom() > 24) followBottom = false; }, { passive: true });
scrollEl.addEventListener('keydown', e => { userAt = Date.now(); if (['PageUp', 'ArrowUp', 'Home'].includes(e.key)) followBottom = false; });
// 17/12 : seul un geste de l'utilisateur (scrollTop qui DIMINUE) lache le bas, et on ne re-colle JAMAIS pendant qu'il remonte
// (avant : les premiers pixels d'une remontee, a moins de 24 px du bas, re-activaient le suivi => retour force en bas).
let lastTop = 0;
scrollEl.addEventListener('scroll', () => {
  const d = distBottom(), t = scrollEl.scrollTop, up = t < lastTop - 1;
  if (up && d > 4) followBottom = false; else if (d < 24 && !up && Date.now() - userAt > 250) followBottom = true; else if (d < 24 && !up && t > lastTop) followBottom = true;
  lastTop = t;
}, { passive: true });
// Je suis en bas => je reste en bas quoi qui change (images qui chargent, saisie qui change de hauteur, blocs repliables)
function keepBottom() { if (followBottom && Date.now() - userAt > 400 && !(typeof st !== 'undefined' && st && st.replaying)) scrollEl.scrollTop = scrollEl.scrollHeight; }
try { const ro = new ResizeObserver(() => keepBottom()); ro.observe(scrollEl); if (typeof conv !== 'undefined' && conv) ro.observe(conv); } catch (e) { /* rien */ }
// envoi d'un message : on revient en bas, toujours
function goBottomNow() { followBottom = true; scrollEl.scrollTop = scrollEl.scrollHeight; requestAnimationFrame(() => { scrollEl.scrollTop = scrollEl.scrollHeight; }); }
function stick(f) { if (st.replaying) { f(); return; } const b = followBottom && nearBottom(); f(); if (b) scrollEl.scrollTop = scrollEl.scrollHeight; }

function toolSummary(name, inp) {
  inp = inp || {};
  const pick = inp.description || inp.command || inp.file_path || inp.path || inp.pattern || inp.query || inp.url || inp.skill || inp.prompt || inp.subject || '';
  let s = String(pick);
  if ((name === 'Read' || name === 'Edit' || name === 'Write') && inp.file_path) s = inp.file_path;
  if (name === 'Bash' || name === 'PowerShell') s = inp.description ? inp.description + '  \u2014  ' + (inp.command || '') : (inp.command || '');
  return s.replace(/\s+/g, ' ').slice(0, 300);
}
function shortName(n) { return n.startsWith('mcp__') ? n.split('__').slice(1).join(' \u203a ') : n; }
function resultText(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(x => x.type === 'text' ? x.text : '[' + x.type + ']').join('\n');
  return JSON.stringify(c, null, 2);
}
function toolBody(name, inp) {
  inp = inp || {};
  let h = '';
  if (name === 'Edit' && inp.old_string != null) {
    h += '<div class="lbl">' + esc(inp.file_path || '') + '</div><pre class="del">' + hl(String(inp.old_string), hlLangOf(name, inp)) + '</pre><pre class="add">' + hl(String(inp.new_string || ''), hlLangOf(name, inp)) + '</pre>';
  } else if (name === 'Write' && inp.content != null) {
    h += '<div class="lbl">' + esc(inp.file_path || '') + '</div><pre class="add">' + hl(String(inp.content).slice(0, 6000), hlLangOf(name, inp)) + '</pre>';
  } else if ((name === 'Bash' || name === 'PowerShell') && inp.command) {
    h += '<pre class="code">' + hl(String(inp.command), 'sh') + '</pre>';
  } else {
    h += '<pre>' + esc(JSON.stringify(inp, null, 2)) + '</pre>';
  }
  return h;
}
// Groupe d'actions : les outils consecutifs se rangent dans UNE ligne repliee.
function currentGroup() {
  const last = conv.lastElementChild;
  if (last && last.classList.contains('tgroup')) return st.groups.get(last);
  const e = el('div', 'tgroup');
  e.innerHTML = '<div class="gh"><span class="ar">\u25B8</span><span class="gn"></span><span class="gd"></span><span class="ge"></span><span class="gs"></span></div><div class="gb"></div><div class="gf">\u25B4 Replier</div>';
  e.querySelector('.gh').onclick = () => e.classList.toggle('open');
  e.querySelector('.gf').onclick = () => {
    e.classList.remove('open');
    // on garde la ligne repliee a l'ecran (sinon le texte qui suit sauterait vers le haut)
    const r = e.getBoundingClientRect(), sr = scrollEl.getBoundingClientRect();
    if (r.top < sr.top) scrollEl.scrollTop += r.top - sr.top - 40;
  };
  conv.appendChild(e);
  const g = { e, body: e.querySelector('.gb'), tools: [] };
  st.groups.set(e, g);
  return g;
}
function updateGroup(g) {
  const n = g.tools.length;
  const counts = {};
  let errs = 0, running = 0;
  for (const t of g.tools) { counts[t.name] = (counts[t.name] || 0) + 1; if (t.err) errs++; if (!t.done) running++; }
  const last = g.tools[n - 1];
  g.e.querySelector('.gn').textContent = n === 1 ? shortName(last.name) : n + ' actions';
  const lastTxt = last ? toolSummary(last.name, last.input) : '';
  g.e.querySelector('.gd').textContent = n === 1 ? lastTxt
    : Object.entries(counts).map(([k, v]) => shortName(k) + (v > 1 ? ' \u00d7' + v : '')).join(' \u00b7 ') + (running && lastTxt ? '  \u2014  ' + lastTxt : '');
  g.e.querySelector('.ge').textContent = errs ? errs + (errs > 1 ? ' erreurs' : ' erreur') : '';
  g.e.classList.toggle('run', running > 0 && !st.replaying);
}
function ensureTool(id, name, parentEl) {
  let t = st.tools[id];
  if (t) return t;
  const g = parentEl ? null : currentGroup();
  const e = el('div', 'tool');
  e.innerHTML = '<div class="h"><span class="n"></span><span class="d"></span><span class="st run">\u2026</span></div><div class="b"><div class="in"></div><div class="subs"></div><div class="out"></div></div>';
  e.querySelector('.n').textContent = shortName(name || '?'); e.kName = name;
  e.querySelector('.h').onclick = () => e.classList.toggle('open');
  (parentEl || g.body).appendChild(e);
  t = st.tools[id] = { e, name, g, t0: Date.now() }; // t0 : debut vu par la page (64-suivi-outils.js : chrono, « bloque ? », Arreter)
  if (g) { g.tools.push(t); updateGroup(g); }
  return t;
}
function fillTool(id, name, inp, parentEl) {
  const t = ensureTool(id, name, parentEl);
  t.input = inp; t.e.kInp = inp; infoSoon();
  if (name === 'SendUserFile') sentFiles(t, inp); // fichier envoye : lecteur / visionneuse dans la conversation
  if (isAgentTool(name)) agentSync(agentFor(id, inp));
  // Mode « tout autoriser » : AskUserQuestion ne passe PAS par une demande de permission => personne ne voyait la question.
  // Si aucune demande n'arrive, on affiche quand meme la carte ; la reponse part comme un message.
  if (name === 'AskUserQuestion' && inp && Array.isArray(inp.questions) && !st.replaying && !t.qShown) {
    t.qShown = true;
    setTimeout(() => {
      const asked = (st.askedAt && Date.now() - st.askedAt < 10000) || Object.values(st.perms).some(p => p.r && p.r.tool_name === 'AskUserQuestion' && (!p.r.tool_use_id || p.r.tool_use_id === id));
      if (asked || !st.tools[id]) return;
      const d = el('div', 'perm');
      renderQuestion(d, null, inp.questions, ans => {
        const txt = Object.entries(ans).map(([q, a]) => (inp.questions.length > 1 ? q + ' → ' : '') + a).join('\n');
        d.innerHTML = '<span class="res">Réponse envoyée : ' + esc(txt) + '</span>';
        api('/api/send', { id: cur, text: txt, browser: myMachine() });
      });
      stick(() => conv.appendChild(d)); notifyWaiting();
    }, 1500);
  }
  t.e.querySelector('.d').textContent = toolSummary(name, inp);
  if (t.g) updateGroup(t.g);
  t.e.querySelector('.in').innerHTML = toolBody(name, inp);
  if (name === 'TodoWrite' && inp && Array.isArray(inp.todos)) {
    if (typeof todoBar === 'function') todoBar(inp.todos);
    t.e.querySelector('.in').innerHTML = '<pre>' + esc(inp.todos.map(x => (x.status === 'completed' ? '[x] ' : x.status === 'in_progress' ? '[>] ' : '[ ] ') + (x.content || '')).join('\n')) + '</pre>';
  }
}
function toolResult(b) {
  const t = st.tools[b.tool_use_id];
  if (!t) return;
  const txt = resultText(b.content);
  const s = t.e.querySelector('.st');
  s.className = 'st ' + (b.is_error ? 'err' : 'ok'); s.textContent = b.is_error ? 'erreur' : 'ok';
  t.done = true; t.err = !!b.is_error;
  if (t.g) updateGroup(t.g);
  if (b.is_error && /auto mode classifier/.test(txt)) classifierCard(t, b.tool_use_id, txt);
  const lang = b.is_error ? '' : hlLangOf(t.name, t.input); // langue du fichier lu ou cite dans la commande (coloration, 18/11)
  t.e.querySelector('.out').innerHTML = '<div class="lbl">Resultat</div><pre' + (lang ? ' class="code"' : '') + '>' + hl(txt.length > 8000 ? txt.slice(0, 8000) + '\n[...]' : txt, lang) + '</pre>';
  jsonView(t.e.querySelector('.out'), txt);
  if (typeof rawToggle === 'function') rawToggle(t, txt);
  if (!b.is_error) addToolThumbs(imgPaths(JSON.stringify(t.input || {}) + '\n' + txt));
  if (isAgentTool(t.name)) {
    const a = agentFor(b.tool_use_id, t.input);
    const launched = !b.is_error && /^\s*Async agent launched/i.test(txt); // arriere-plan : ce n'est PAS la fin
    if (launched) { a.bg = true; if (a.status === 'run') a.status = 'bg'; }
    else { a.status = b.is_error ? 'err' : 'ok'; if (!a.t1) a.t1 = Date.now(); }
    agentPush(a, { k: 'final', text: launched ? 'Lancé en arrière-plan : la fin arrivera par une notification.' : txt, launch: launched });
    agentSync(a);
  }
}
