'use strict';
// ---------- Demandes de permission (comme dans le terminal) ----------
function permTitle(r) {
  const n = r.tool_name || '?';
  if (n === 'Bash' || n === 'PowerShell') return 'Executer une commande';
  if (n === 'Write') return 'Créer / ecraser un fichier';
  if (n === 'Edit' || n === 'MultiEdit' || n === 'NotebookEdit') return 'Modifier un fichier';
  if (n === 'ExitPlanMode') return 'Valider le plan et passer a l\u2019action';
  if (n === 'WebFetch') return 'Ouvrir une page web';
  return 'Utiliser ' + shortName(r.display_name || n);
}
function renderPerm(reqId, r) {
  const d = el('div', 'perm');
  st.perms[reqId] = { e: d, r };
  const i = r.input || {};
  if (r.tool_name === 'AskUserQuestion' && Array.isArray(i.questions)) { st.askedAt = Date.now(); renderQuestion(d, reqId, i.questions); conv.appendChild(d); notifyWaiting(); return; }
  const body = (r.tool_name === 'ExitPlanMode' && i.plan) ? '<div class="msg-ai">' + md(i.plan) + '</div>' : toolBody(r.tool_name, i);
  d.innerHTML = '<div class="pt">' + esc(permTitle(r)) + (r.description ? ' \u2014 <code>' + esc(r.description) + '</code>' : '') + '</div>' + body +
    (r.decision_reason ? '<div class="res">' + esc(r.decision_reason) + '</div>' : '') +
    '<div class="pb"><button class="y"><kbd>1</kbd>Oui</button>' +
    (Array.isArray(r.permission_suggestions) && r.permission_suggestions.length ? '<button class="a"><kbd>2</kbd>Oui, et ne plus demander (' + esc(suggestLabel(r.permission_suggestions)) + ')</button>' : '') +
    '<button class="n"><kbd>3</kbd>Non (le texte tape = la raison)</button></div>';
  d.querySelector('.y').onclick = () => answer(reqId, 'allow');
  const a = d.querySelector('.a'); if (a) a.onclick = () => answer(reqId, 'always');
  d.querySelector('.n').onclick = () => { const why = input.value.trim(); if (why) { input.value = ''; draftDirty = true; saveDraft(); autosize(); } answer(reqId, 'deny', why || undefined); };
  conv.appendChild(d);
  d.tabIndex = -1;
  d.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || !['1', '2', '3'].includes(e.key)) return;
    const btn = d.querySelector(e.key === '1' ? '.y' : e.key === '2' ? '.a' : '.n');
    if (btn) { e.preventDefault(); btn.click(); }
  });
  if (!st.replaying && document.activeElement !== input) d.focus({ preventScroll: true });
  else if (!st.replaying && !input.value) d.focus({ preventScroll: true });
  notifyWaiting();
}
function suggestLabel(sugs) {
  return sugs.map(x => x.type === 'setMode' ? 'mode ' + x.mode : x.type === 'addRules' ? (x.rules || []).map(r => r.toolName + (r.ruleContent ? '(' + r.ruleContent + ')' : '')).join(', ') : x.type === 'addDirectories' ? 'dossier ' + (x.directories || []).join(', ') : x.type).join(' ; ').slice(0, 120) + ' pour cette session';
}
function renderQuestion(d, reqId, questions, onAnswer) {
  const picks = questions.map(() => new Set());
  let h = '';
  questions.forEach((q, qi) => {
    h += '<div class="pt" dir="auto">' + esc(q.question || '') + (q.multiSelect ? ' <span class="res">(plusieurs choix)</span>' : '') + '</div>';
    (q.options || []).forEach((o, oi) => { h += '<button class="opt" data-q="' + qi + '" data-o="' + oi + '" dir="auto">' + esc(o.label) + (o.description ? '<small>' + esc(o.description) + '</small>' : '') + '</button>'; });
    h += '<input class="other" data-q="' + qi + '" placeholder="Autre réponse (facultatif)" dir="auto">';
  });
  d.innerHTML = h + '<div class="pb"><button class="y">Envoyer la réponse</button><button class="n">Refuser de repondre</button></div>';
  d.querySelectorAll('.opt').forEach(b => b.onclick = () => {
    const qi = +b.dataset.q, oi = +b.dataset.o, q = questions[qi];
    if (!q.multiSelect) { picks[qi].clear(); d.querySelectorAll('.opt[data-q="' + qi + '"]').forEach(x => x.classList.remove('on')); }
    if (picks[qi].has(oi)) { picks[qi].delete(oi); b.classList.remove('on'); } else { picks[qi].add(oi); b.classList.add('on'); }
    if (questions.length === 1 && !q.multiSelect) d.querySelector('.y').click();
  });
  d.querySelector('.y').onclick = () => {
    const answers = {};
    questions.forEach((q, qi) => {
      const other = d.querySelector('input.other[data-q="' + qi + '"]').value.trim();
      const labels = [...picks[qi]].map(oi => q.options[oi].label);
      if (other) labels.push(other);
      answers[q.question] = labels.join(', ');
    });
    if (Object.values(answers).some(v => !v)) { toast('Choisissez une réponse pour chaque question'); return; }
    if (onAnswer) onAnswer(answers); else answer(reqId, 'allow', undefined, answers);
  };
  d.querySelector('.n').onclick = () => { if (onAnswer) d.remove(); else answer(reqId, 'deny', "L'utilisateur prefere ne pas repondre."); };
}
async function answer(reqId, decision, message, answers) {
  const r = await api('/api/perm', { id: cur, reqId, decision, message, answers });
  if (!r.ok) toast('Demande expiree');
  input.focus();
}
function permDone(reqId, decision, answers) {
  const p = st.perms[reqId];
  if (!p) return;
  delete st.perms[reqId];
  // Accord donne a un outil : la carte disparait (la ligne de l'action suffit). Reponse a une question : une ligne.
  if ((decision === 'allow' || decision === 'always') && p.r.tool_name !== 'AskUserQuestion') {
    p.e.remove();
    if (!Object.keys(st.perms).length && !st.replaying && st.status === 'working') setStatus(aiName() + ' travaille…', true);
    return;
  }
  if (answers && p.r.tool_name === 'AskUserQuestion') {
    p.e.classList.add('done');
    p.e.innerHTML = Object.entries(answers).map(([q, a]) => '<div class="res" dir="auto">' + esc(q) + ' → <b>' + esc(a) + '</b></div>').join('');
    if (!Object.keys(st.perms).length && !st.replaying && st.status === 'working') setStatus(aiName() + ' travaille…', true);
    return;
  }
  const lbl = { allow: 'Autorise', always: 'Autorise pour la session', deny: 'Refuse', annule: 'Sans réponse' }[decision] || decision;
  const r = p.r;
  p.e.classList.add('done');
  p.e.innerHTML = '<span class="res">' + esc(lbl) + ' \u2014 ' + esc(r.tool_name === 'AskUserQuestion' ? 'question' : permTitle(r)) + (r.description ? ' : ' + esc(r.description) : '') + '</span>';
  if (!Object.keys(st.perms).length && !st.replaying && st.status === 'working') setStatus(aiName() + ' travaille\u2026', true);
}
function notifyWaiting() {
  if (st.replaying) return;
  setStatus('<b>' + aiName() + ' attend votre accord</b>', false);
  if (document.hidden && !curChantier()) document.title = '\u25CF Accord demande \u2014 ' + APP_NAME;
}
let slashSel = 0, slashItems = [], slashKind = '/';
// Brouillons par session GARDES dans le navigateur (17/11 : un long message tape a ete perdu au rechargement automatique
// de la page apres une relance du serveur). Ecrit a chaque frappe et a la fermeture ; relu au chargement.
const drafts = (() => { try { return JSON.parse(localStorage.getItem('kloni.drafts') || '{}'); } catch (e) { return {}; } })();
function storeDrafts() { try { for (const k of Object.keys(drafts)) if (!drafts[k]) delete drafts[k]; localStorage.setItem('kloni.drafts', JSON.stringify(drafts)); } catch (e) { /* stockage plein ou interdit */ } }
let sent = []; try { sent = JSON.parse(localStorage.getItem('kloni.sent') || '[]'); } catch (e) { sent = []; }
let histPos = -1, sentHere = [];
const MODES = ['bypassPermissions', 'acceptEdits', 'auto', 'default', 'plan'];
function modeLabel(m) { return { default: 'demander a chaque action', auto: 'auto', acceptEdits: 'accepter les modifications', plan: 'plan seulement', bypassPermissions: 'tout autoriser' }[m] || m; }
async function setMode(m) { if (!cur) return; const r = await api('/api/control', { id: cur, mode: m }); if (r && r.error) toast(r.error); }
const MODE_SHORT = { bypassPermissions: '\u26A1 Tout', acceptEdits: '\u270E Modifs', auto: '\u25D0 Auto', default: '\u2753 Demander', plan: '\u25A4 Plan' };
$('#modebtn').onclick = () => { const curM = $('#modebtn').dataset.m || 'bypassPermissions'; setMode(MODES[(MODES.indexOf(curM) + 1) % MODES.length]); };

// Completion @fichier (comme le terminal)
let fileTimer = null;
function atToken() {
  const v = input.value, pos = input.selectionStart;
  const m = v.slice(0, pos).match(/(^|\s)@([^\s@]*)$/);
  return m ? { q: m[2], start: pos - m[2].length - 1, end: pos } : null;
}
function showFiles() {
  const t = atToken();
  if (!t || !cur) return false;
  clearTimeout(fileTimer);
  fileTimer = setTimeout(async () => {
    const list = await api('/api/files?id=' + cur + '&q=' + encodeURIComponent(t.q));
    if (!atToken()) return;
    slashKind = '@'; slashItems = list; slashSel = 0;
    if (!list.length) return hideSlash();
    const box = $('#slash');
    box.innerHTML = list.map((c, i) => '<div data-c="' + esc(c) + '" class="' + (i === slashSel ? 'on' : '') + '">@' + esc(c) + '</div>').join('');
    box.style.display = 'block';
    box.querySelectorAll('div').forEach(d => d.onclick = () => pickFile(d.dataset.c));
  }, 120);
  return true;
}
function pickFile(f) {
  const t = atToken(); if (!t) return;
  input.value = input.value.slice(0, t.start) + '@' + f + ' ' + input.value.slice(t.end);
  hideSlash(); input.focus();
}
function redrawMenu() {
  const box = $('#slash');
  box.querySelectorAll('div').forEach((d, i) => d.classList.toggle('on', i === slashSel));
  const on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
// descriptions des commandes (serveur : 36-commandes-slash.js), chargees une fois par session affichee
let slashDesc = {}, slashDescFor = null, slashAll = [];
function loadSlashDesc() {
  if (!cur || slashDescFor === cur) return;
  slashDescFor = cur; const id = cur;
  api('/api/slash?id=' + id).then(l => { if (cur !== id || !Array.isArray(l)) return; slashDesc = {}; slashAll = l.map(x => x.n); for (const x of l) if (x.d) slashDesc[x.n] = x.d; if (/^\/[\w:-]*$/.test(input.value) && slashKind === '/') showSlash(); }).catch(() => { slashDescFor = null; });
}
function hideSlash() { $('#slash').style.display = 'none'; slashItems = []; slashKind = '/'; }
function showSlash() {
  const v = input.value;
  if (showFiles()) return;
  slashKind = '/';
  if (!/^\/[\w:-]*$/.test(v)) return hideSlash();
  loadSlashDesc();
  // session neuve (Claude pas encore demarre, pas d'init) : la liste du serveur (dossiers skills/commands + integrees)
  const names = initInfo && (initInfo.slash || []).length ? initInfo.slash : slashAll;
  if (!names.length) return hideSlash();
  const q = v.slice(1).toLowerCase();
  const term = new Set((initInfo && initInfo.terminal) || []);
  // 25/11 : le debut du nom d'abord, puis le debut d'un mot, puis n'importe ou, puis la description ; description sous le nom
  const rank = c => { const l = c.toLowerCase(); return l.startsWith(q) ? 0 : l.split(/[-:_]/).some(w => w.startsWith(q)) ? 1 : l.includes(q) ? 2 : q && (slashDesc[c] || '').toLowerCase().includes(q) ? 3 : 9; };
  slashItems = names.map(c => [rank(c), c]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).map(x => x[1]).slice(0, 40);
  if (!slashItems.length) return hideSlash();
  slashSel = Math.min(slashSel, slashItems.length - 1);
  const box = $('#slash');
  box.innerHTML = slashItems.map((c, i) => '<div data-c="' + esc(c) + '" class="' + (i === slashSel ? 'on' : '') + (term.has(c) ? ' no' : '') + '" title="' + (term.has(c) ? 'Uniquement dans le terminal' : esc(slashDesc[c] || '')) + '">/' + esc(c) + (slashDesc[c] ? '<small>' + esc(slashDesc[c]) + '</small>' : '') + '</div>').join('');
  box.style.display = 'block';
  box.querySelectorAll('div').forEach(d => d.onclick = () => { input.value = '/' + d.dataset.c + ' '; hideSlash(); input.focus(); });
}
input.addEventListener('input', () => { updateSendBtn(); autosize(); slashSel = 0; histPos = -1; showSlash(); });
input.addEventListener('keydown', e => {
  if (slashItems.length && $('#slash').style.display === 'block') {
    if (e.key === 'ArrowDown') { slashSel = (slashSel + 1) % slashItems.length; redrawMenu(); e.preventDefault(); return; }
    if (e.key === 'ArrowUp') { slashSel = (slashSel - 1 + slashItems.length) % slashItems.length; redrawMenu(); e.preventDefault(); return; }
    if (slashKind === '@' && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) { pickFile(slashItems[slashSel]); e.preventDefault(); return; }
    if (slashKind === '/' && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && input.value.trim() !== '/' + slashItems[slashSel]))) { input.value = '/' + slashItems[slashSel] + ' '; hideSlash(); e.preventDefault(); return; }
    if (e.key === 'Escape') { hideSlash(); e.preventDefault(); return; }
  }
  // Maj+Tab : mode suivant (comme le terminal)
  if (e.key === 'Tab' && e.shiftKey) {
    e.preventDefault();
    const curM = (initInfo && initInfo.permissionMode) || $('#modebtn').dataset.m || 'bypassPermissions';
    setMode(MODES[(MODES.indexOf(curM) + 1) % MODES.length]);
    return;
  }
  // Fleches haut/bas : messages deja envoyes DANS CETTE SESSION (lus dans la conversation affichee, historique compris)
  if (e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && (histPos >= 0 || !input.value)) {
    if (histPos < 0) { sentHere = [...conv.querySelectorAll('.msg-user')].map(x => (x.kText || '').trim()).filter(Boolean).filter((t, i, a) => t !== a[i - 1]); if (!sentHere.length) return; drafts[cur] = input.value; histPos = sentHere.length; }
    if (histPos > 0) { histPos--; input.value = sentHere[histPos]; autosize(); }
    e.preventDefault(); return;
  }
  if (e.key === 'ArrowDown' && !e.shiftKey && !e.altKey && histPos >= 0) {
    histPos++;
    if (histPos >= sentHere.length) { histPos = -1; input.value = drafts[cur] || ''; } else input.value = sentHere[histPos];
    autosize(); e.preventDefault(); return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    const goNext = !!(e.ctrlKey || e.metaKey) && !e.altKey;
    const fromId = cur;
    const jumpNext = sid => {
      if (!goNext || !Array.isArray(openOrder) || !openOrder.length) return;
      const pos = openOrder.indexOf(sid);
      const ring = pos >= 0 ? openOrder.slice(pos + 1).concat(openOrder.slice(0, pos)) : openOrder.slice();
      const cand = ring.map(id => sessions.find(x => x.id === id)).filter(s => s && !s.later && !(typeof closing !== 'undefined' && closing.has(s.id)));
      const next = cand.find(s => s.status === 'waiting' || s.askGo || s.unread || s.canClose)
        || cand.find(s => s.status !== 'working' && s.status !== 'starting');
      if (next) { openSession(next.id); toast('\u2192 ' + (next.title || 'Session suivante')); }
      else toast('Envoyé · aucune autre session en attente');
    };
    // saisie vide : Entree = comme le clic droit (23/11) -> GO ou Fermer en attente se declenche (jamais un GO Store : bouton seulement) ;
    // sinon un message en attente part tout de suite (25-reponses-en-un-clic). Ctrl+Entree : envoie puis passe a la session suivante qui attend.
    if (!input.value.trim() && !atts.length) {
      if (e.repeat) return;
      const m = sendMode();
      if (m === 'go' || m === 'close' || m === 'pick') sendBtnPress(true); else sendQueuedNow();
      if (goNext) jumpNext(fromId);
      return;
    } // touche maintenue = rien (audit 23/11)
    sendMsg(goNext ? { onCaptured: jumpNext } : undefined);
  }
});
document.addEventListener('keydown', e => {
  if (e.ctrlKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape' && document.getElementById('sidechat') && document.getElementById('sidechat').classList.contains('on')) { e.preventDefault(); if (window._closeSideChat) window._closeSideChat(); return; }
  if (e.key === 'Escape' && ($('#costs').classList.contains('on') || $('#drawer').classList.contains('on'))) { $('#costs').classList.remove('on'); $('#drawer').classList.remove('on'); return; }
  // Echap (18/11) : un message en ATTENTE de la fin du tour => il revient dans la saisie (le tour continue, rien n'est coupe) ;
  // file vide => Echap interrompt Claude, comme avant.
  if (e.key === 'Escape' && cur && !slashItems.length) {
    const so = sessions.find(x => x.id === cur), q = (so && so.queue) || [];
    if (q.length) {
      e.preventDefault();
      api('/api/queue', { id: cur, op: 'edit', index: q.length - 1 }).then(r => {
        if (!r || !r.text) return;
        input.value = r.text + (input.value ? '\n' + input.value : ''); draftDirty = true; saveDraft(); autosize(); input.focus();
        toast('Message repris dans la saisie (Claude continue)');
      });
      return;
    }
  }
  if (e.key === 'Escape' && cur && st && st.status === 'working' && !slashItems.length) { window.intAt = Date.now(); api('/api/interrupt', { id: cur }); toast('Interruption demandee'); }
  // Raccourcis de navigation : Alt (Ctrl+Tab, Ctrl+1..9 et Ctrl+N sont reserves par Chrome).
  if (e.altKey && !e.ctrlKey && !e.shiftKey) {
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); showWelcome(); return; }
    if (k === 'q' && cur) { e.preventDefault(); openSideChat({ toggle: true }); return; }
    if (k === 'o' || k === 's') { const p = (meta.presets || []).find(x => presetCls(x) === (k === 'o' ? 'opus' : 'sonnet')); if (p) { e.preventDefault(); newSessions(p.id, 1); } return; }
    if (/^[1-9]$/.test(e.key) || /^Digit[1-9]$/.test(e.code)) {
      const n = Number(e.code.startsWith('Digit') ? e.code.slice(5) : e.key) - 1;
      if (openOrder[n]) { e.preventDefault(); openSession(openOrder[n]); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!sessions.length) return;
      e.preventDefault();
      const i = openOrder.indexOf(cur);
      const d = e.key === 'ArrowDown' ? 1 : -1;
      const next = openOrder[((i < 0 ? (d > 0 ? -1 : 0) : i) + d + openOrder.length) % openOrder.length];
      openSession(next);
    }
  }
  // Ctrl+Tab / Ctrl+Maj+Tab = session suivante / precedente (recu seulement si Chrome le laisse passer a la page)
  if (e.ctrlKey && !e.altKey && e.key === 'Tab' && openOrder.length) {
    e.preventDefault();
    const i = openOrder.indexOf(cur), d = e.shiftKey ? -1 : 1;
    openSession(openOrder[((i < 0 ? (d > 0 ? -1 : 0) : i) + d + openOrder.length) % openOrder.length]);
  }
});
$('#sendbtn').onclick = () => sendBtnPress(false); // envoyer / GO / fermer selon la fin de tour (25-reponses-en-un-clic)
// Boutons rapides au-dessus de la saisie : lancent la skill tout de suite dans la session affichee
// Liste reglable dans Parametres (nom affiche + texte envoye) ; communs a tous les appareils (settings.json du serveur)
let serverSettings = null;
// Icone du bouton d'apres la skill qu'il lance (« /doc »...), sinon une etincelle. Traits fins, couleur du texte.
const QICON = {
  oucaenest: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  goafond: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2"/><path d="M9 15l-3-3c1-4 5-9 12-9 0 7-5 11-9 12z"/><circle cx="14.5" cy="9.5" r="1.5"/>',
  ameliore: '<path d="M12 20V5M6 11l6-6 6 6"/><path d="M5 20h14"/>',
  jepeuxfermer: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M9 16l-4-4 4-4M5 12h10"/>',
  doc: '<path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h6M8 11h6"/>',
  design: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5-1.5-2-1-3.5.4-1 1.5-1 3-1a5 5 0 0 0 5-5c0-3.5-4-6.5-9-6.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  chepa: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2"/><circle cx="15" cy="15" r="1.2"/><circle cx="15" cy="9" r="1.2"/><circle cx="9" cy="15" r="1.2"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  reexplique: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01"/>',
  tonew: '<path d="M4 12h12M12 6l6 6-6 6"/><path d="M20 4v16"/>',
  notifyme: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  ilarepondu: '<path d="M4 6h16v10H8l-4 4z"/><path d="M14 9l-3 3 3 3"/><path d="M11 12h5"/>',
  rereflechi: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/><path d="M9 12l2 2 4-4"/>', // tout revalider (22/11)
  continue: '<path d="M7 5l11 7-11 7z"/>',
  alors: '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9"/>',
  _: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
};
function qIcon(q) { const tx = (q.text || '').trim().toLowerCase(), k = tx === 'continue' ? 'continue' : /^alors ?\??$/.test(tx) ? 'alors' : ((q.text || '').match(/^\/([\w-]+)/) || [])[1]; return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (QICON[k] || QICON._) + '</svg>'; }
// Boutons rapides RANGES PAR THEME (17/11) : noms lisibles sans « / », une teinte par groupe ; le texte envoye ne change pas
const QTHEME = [ // 19/11 : regroupes par USAGE (avancer · suivre · comprendre · clore)
  { k: 'go', label: 'Avancer', keys: ['continue', 'alors', 'goafond', 'ameliore', 'vazy'] },
  { k: 'point', label: 'Suivre', keys: ['oucaenest', 'ilarepondu', 'jepeuxfermer', 'notifyme', 'recap'] },
  { k: 'think', label: 'Comprendre / réfléchir', keys: ['reexplique', 'chepa', 'brain', 'rereflechi', 'design'] },
  { k: 'end', label: 'Clore', keys: ['doc', 'tonew', 'tachlis', 'jedoispartir'] },
];
const QNAME = { continue: 'Continue', alors: 'Alors ?', goafond: 'Go', ameliore: 'Améliore', oucaenest: 'Où ça en est', reexplique: 'Réexplique', jepeuxfermer: 'Fermer ?',
  chepa: 'Chepa', brain: 'Brainstorm', rereflechi: 'Re-réfléchir', design: 'Design', doc: 'Documenter', tonew: 'ToNew', notifyme: 'Notifie', ilarepondu: 'Répondu ?' };
function qKey(q) { const tx = (q.text || '').trim().toLowerCase(); return tx === 'continue' ? 'continue' : /^alors ?\??$/.test(tx) ? 'alors' : (((q.text || '').match(/^\/([\w-]+)/) || [])[1] || '').toLowerCase(); }
function renderQuick(list) {
  $('#quick').querySelectorAll('button:not(.reply), .qg').forEach(b => b.remove());
  const groups = new Map();
  for (const q of list || []) {
    const k = qKey(q), th = QTHEME.find(t => t.keys.includes(k)) || { k: 'other', label: 'Autres' };
    if (!groups.has(th.k)) groups.set(th.k, { th, items: [] });
    groups.get(th.k).items.push(q);
  }
  for (const g of groups.values()) g.items.sort((a, b) => { const ia = g.th.keys ? g.th.keys.indexOf(qKey(a)) : 0, ib = g.th.keys ? g.th.keys.indexOf(qKey(b)) : 0; return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
  const order = QTHEME.map(t => t.k).concat('other');
  for (const gk of order) {
    const g = groups.get(gk); if (!g) continue;
    const box = el('span', 'qg qg-' + gk); box.title = g.th.label;
    for (const q of g.items) {
      const b = el('button', ''); b.type = 'button';
      const name = QNAME[qKey(q)] || String(q.label || '').replace(/^\//, '');
      b.innerHTML = qIcon(q) + '<span></span>'; b.lastChild.textContent = name; const hit = quickUsage && quickUsage[String(q.text || '').trim()]; b.title = g.th.label + ' — envoie : ' + q.text.slice(0, 200) + (hit ? '\nUtilisé ' + hit.n + ' fois' + (hit.days && hit.days[new Date().toISOString().slice(0, 10)] ? ' (' + hit.days[new Date().toISOString().slice(0, 10)] + ' aujourd’hui)' : '') : '');
      b.onclick = async () => {
        if (!cur) { toast('Ouvrez d’abord une session'); return; }
        const sid = cur, s0 = sessions.find(x => x.id === sid);
        const busy = st && (st.status === 'working' || document.body.classList.contains('working'));
        const willQueue = !!(busy && s0 && s0.opencode);
        clearFin(sid);
        if (!willQueue && typeof localUserEcho === 'function') localUserEcho(q.text, []);
        const r = await api('/api/send', { id: sid, text: q.text, browser: myMachine() }).catch(e => ({ error: e.message }));
        if (!r || !r.ok) { conv.querySelectorAll('.msg-user.localecho').forEach(x => x.remove()); toast('Non envoyé : ' + ((r && r.error) || '?')); }
        else if (typeof expectEcho === 'function') expectEcho(sid);
      };
      box.appendChild(b);
    }
    $('#quick').appendChild(box);
  }
}
let quickUsage = null; // nombre de clics par bouton (serveur, /api/quick-usage) : affiche au survol
async function loadServerSettings() { try { serverSettings = await api('/api/settings'); try { quickUsage = await api('/api/quick-usage'); } catch (e) { /* ancien serveur */ } renderQuick(serverSettings.quick); } catch (e) { /* hors ligne */ } }
loadServerSettings();
$('#stopbtn').onclick = () => { if (cur) { window.intAt = Date.now(); api('/api/interrupt', { id: cur }); toast('Interruption demandee'); } };
conv.addEventListener('click', e => {
  if (e.target.classList.contains('copy')) {
    const src = e.target.nextElementSibling;
    if (src.classList.contains('bq')) {
      // brouillon : texte brut + HTML (gras et listes gardes au collage dans Gmail)
      const toPlain = n => [...n.childNodes].map(c => c.nodeType === 3 ? c.nodeValue
        : c.tagName === 'BR' ? '\n'
        : c.tagName === 'LI' ? '- ' + toPlain(c).trim() + '\n'
        : /^(P|DIV|H\d|UL|OL|PRE|TABLE|TR)$/.test(c.tagName) ? toPlain(c) + '\n\n'
        : toPlain(c)).join('');
      const plain = toPlain(src).replace(/\n{3,}/g, '\n\n').trim();
      const done = () => toast('Brouillon copie');
      const rich = window.ClipboardItem ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([plain], { type: 'text/plain' }), 'text/html': new Blob([src.innerHTML], { type: 'text/html' }) })]) : Promise.reject();
      rich.then(done, () => navigator.clipboard.writeText(plain).then(done));
    } else navigator.clipboard.writeText(src.textContent).then(() => toast('Copie'));
  }
});
