'use strict';
// ---------- Sessions vivantes du terminal ----------
let liveSid = null, liveList = [], histList = [];
const liveLabel = { busy: 'travaille', idle: 'attend', shell: 'commande', waiting: 'attend votre accord' };
function famOf(m) { return /codex|gpt/i.test(m || '') ? 'codex' : /fable/i.test(m || '') ? 'fable' : /opus/i.test(m || '') ? 'opus' : /sonnet/i.test(m || '') ? 'sonnet' : /haiku/i.test(m || '') ? 'haiku' : ''; }
function badge(m) { const f = famOf(m); return f ? '<span class="mb ' + f + '">' + f[0].toUpperCase() + f.slice(1) + '</span>' : ''; }
// Modele affiche d'une session (19/11) : choisi (s.model) sinon celui qui a vraiment repondu (s.modelId, serveur)
function modelOf(s) { return (s && (s.model || s.modelId)) || ''; }
function sidebarModel(s, fam) {
  const model = /^(codex|google|opencode)$/i.test(s.model || '') ? s.modelId || '' : modelOf(s);
  const full = infoModelLabel(s, { model }, s.engine === 'codex', fam);
  const item = s.opencode && typeof meta !== 'undefined' && meta?.opencodeModels?.find(m => m.id === model);
  let short = full.replace(/^(Claude|Google|OpenCode|Codex) · /, '');
  if (/orchestrator/i.test(model)) short = 'Orchestrator';
  else if (item?.label && !/^(?:Neon|Carbon|Hydrogen|Helium)$/i.test(short)) short = item.label;
  return { full, short };
}
// Petite jauge de contexte d'une session (19/11) : anneau + %, couleur selon le remplissage ; rien si inconnu
function ctxRing(s) {
  // 19/11 : une session Claude sans mesure encore (nouvelle) = 0 % tout de suite, au lieu de rien
  const c = s && s.ctx; if (!s) return '';
  if (!c || !c.used || !c.win) return '<span class="cxr ok" style="--p:0" title="Contexte utilise : 0 %"><i></i>0 %</span>';
  const p = Math.min(100, Math.round(100 * c.used / c.win)), k = p >= 75 ? 'bad' : p >= 50 ? 'warn' : 'ok';
  const kt = n => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0).replace('.', ',') + ' M' : Math.round(n / 1000) + ' k';
  return '<span class="cxr ' + k + '" style="--p:' + p + '" title="Contexte utilise : ' + p + ' % (' + kt(c.used) + ' sur ' + kt(c.win) + ')"><i></i>' + p + ' %</span>';
}
function query() { return ($('#q').value || '').trim().toLowerCase(); }
function itemEl({ title, metaHtml, dot, sel, onclick, extra }) {
  const it = el('div', 'item' + (sel ? ' sel' : ''));
  it.innerHTML = '<span class="dot ' + (dot || '') + '"></span><span class="t"><span class="tt"></span><span class="s">' + metaHtml + '</span></span>' + (extra || '');
  const tt = it.querySelector('.tt'); tt.textContent = title; tt.dir = dirOf(title); it.title = title;
  it.onclick = onclick;
  return it;
}
function sectCount(id, n) {
  const e = $(id); if (!e) return;
  const txt = typeof n === 'number' ? (n > 99 ? '99+' : String(n)) : String(n);
  e.textContent = '(' + txt + ')';
}
async function loadTerm() {
  try { liveList = await api('/api/live'); } catch (e) { return; }
  renderLive();
}
function renderTerm() { renderLive(); }
function openLive(l) {
  if (es) es.close();
  saveDraft();
  cur = null; liveSid = l.sessionId; st = newState(); initInfo = null;
  if (typeof unmountInlineSettings === 'function') unmountInlineSettings();
  conv.innerHTML = ''; conv.classList.remove('center'); setStatus('');
  document.body.classList.remove('working');
  $('#composer').style.display = 'none';
  const bar = $('#livebar'); bar.style.display = 'block';
  bar.querySelector('.lt').innerHTML = '<b>En direct depuis le terminal</b> (lecture seule, mise a jour toute seule)<small>Pour ecrire ici : « Continuer ici » ouvre une copie ; le terminal n\u2019est pas touche, vous pourrez le fermer.' + (l.status === 'busy' ? ' Claude travaille encore dans le terminal : la copie s\u2019arretera a ce point.' : '') + '</small>';
  $('#takebtn').onclick = async () => {
    const r = await api('/api/new', { cwd: l.cwd, resume: l.sessionId, title: l.title });
    if (r.id) openSession(r.id); else toast('Echec : ' + (r.error || '?'));
  };
  const mv = $('#movebtn');
  mv.disabled = l.status !== 'idle'; mv.classList.remove('armed'); mv.textContent = 'Déplacer ici';
  mv.title = l.status === 'idle' ? 'Ferme la session dans le terminal et la reprend ici, a l\u2019identique.' : 'Claude travaille encore dans le terminal : attendez qu\u2019il ait fini.';
  mv.onclick = async () => {
    if (!mv.classList.contains('armed')) { mv.classList.add('armed'); mv.textContent = 'Confirmer : fermer le terminal'; setTimeout(() => { mv.classList.remove('armed'); mv.textContent = 'Déplacer ici'; }, 4000); return; }
    mv.disabled = true; mv.textContent = 'Deplacement\u2026';
    const r = await api('/api/move', { sid: l.sessionId });
    if (r.id) { toast('Session deplacee : l\u2019onglet du terminal peut etre ferme'); loadTerm(); openSession(r.id); }
    else { toast(r.error || 'Echec'); mv.disabled = false; mv.classList.remove('armed'); mv.textContent = 'Déplacer ici'; }
  };
  $('#ttl').textContent = l.title;
  es = kSource('/api/livefeed?t=' + TOKEN + '&sid=' + l.sessionId);
  es.onmessage = m => { try { onEv(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  updateTop({ title: l.title, cwd: l.cwd, rcLive: l.rc, model: l.model });
  loadTerm(); renderLive(); refreshStatus();
}

let openOrder = [];  // ids KloniDesk dans l'ordre affiche (Alt+1..9, Alt+fleches)
let sigOpen = '', sigHist = '';
let pins = new Set(); try { pins = new Set(JSON.parse(localStorage.getItem('kloni.pins') || '[]')); } catch (e) { /* rien */ }
const savePins = () => { try { localStorage.setItem('kloni.pins', JSON.stringify([...pins])); } catch (e) { /* rien */ } if (typeof orderPush === 'function') orderPush(); };
// Ordre MANUEL (22/11, glisser-deposer dans la barre laterale) : liste de cles, gardee dans ce navigateur. Une session absente de la
// liste (nouvelle) passe tout en haut ; epinglees toujours d'abord. Un depot range TOUTE la liste affichee (ordre complet).
let sessOrder = []; try { sessOrder = JSON.parse(localStorage.getItem('kloni.order') || '[]') || []; } catch (e) { /* rien */ }
const saveOrder = () => { try { localStorage.setItem('kloni.order', JSON.stringify(sessOrder.slice(-400))); } catch (e) { /* rien */ } orderPush(); };
// 22/11 : ordre et epinglees PARTAGES avec l'appli (serveur, 31-ordre-sessions.js). Au 1er chargement, l'ordre deja range dans ce
// navigateur est envoye au serveur s'il n'a encore rien ; ensuite le serveur fait foi (relu toutes les 20 s : un rangement fait dans
// l'appli apparait ici).
let orderAt = 0;
function orderPush() { api('/api/order', { order: sessOrder.slice(-400), pins: [...pins] }).then(r => { if (r && r.at) orderAt = r.at; }).catch(() => {}); }
async function orderPull() {
  let r; try { r = await api('/api/order'); } catch (e) { return; }
  if (!r || !Array.isArray(r.order)) return;
  if (!r.at && (sessOrder.length || pins.size)) { orderPush(); return; } // serveur vide : il prend l'ordre de ce navigateur
  if (r.at && r.at !== orderAt) {
    orderAt = r.at; sessOrder = r.order; pins = new Set(r.pins || []);
    try { localStorage.setItem('kloni.order', JSON.stringify(sessOrder)); localStorage.setItem('kloni.pins', JSON.stringify([...pins])); } catch (e) { /* rien */ }
    sigOpen = ''; if (typeof renderLive === 'function') renderLive();
  }
}
setTimeout(orderPull, 1500); setInterval(() => { if (!document.hidden) orderPull(); }, 20000);
let dragKey = null;
const picked = new Set(), closing = new Set();
const pinKey = r => r.k === 'k' ? (r.s.claudeSession || r.s.id) : r.l.sessionId;
function updateSelbar() {
  const n = picked.size; $('#selbar').classList.toggle('on', n > 0);
  $('#selbar span').textContent = n + ' session' + (n > 1 ? 's' : '') + ' selectionnee' + (n > 1 ? 's' : '');
}
// Fermeture avec 5 s pour annuler (la session disparait tout de suite, la fermeture reelle part apres)
// Fermetures en attente GARDEES (19/11 : « apres mise a jour ca me rouvre des sessions deja fermees ») : la fermeture part
// 5 s apres le clic (pour « Annuler ») ; une page rechargee pendant ces 5 s, ou un /api/close qui echoue pendant une relance
// du serveur, la perdait => la session revenait. Maintenant : liste { id: echeance } dans localStorage, renvoyee jusqu'au OK.
const CLOSE_KEY = 'kloni.closing';
function closeStore(o) { try { if (o) localStorage.setItem(CLOSE_KEY, JSON.stringify(o)); else return JSON.parse(localStorage.getItem(CLOSE_KEY) || '{}') || {}; } catch (e) { return {}; } }
async function flushCloses(all) {
  const o = closeStore(), now = Date.now();
  for (const [id, entry] of Object.entries(o)) {
    const due = typeof entry === 'object' && entry ? Number(entry.due || 0) : Number(entry || 0);
    const force = !!(typeof entry === 'object' && entry && entry.force);
    if (!all && due > now) continue;
    const sObj = sessions.find(s => s.id === id);
    if (!sObj && sessions.length) { delete o[id]; closing.delete(id); continue; } // deja fermee
    // 14/12 : jamais fermer en differe une session qui travaille ou a recu un message entre-temps (sauf clic explicite sur ✕)
    if (!force && sObj && (sObj.status === 'working' || sObj.status === 'starting' || (sObj.queue && sObj.queue.length))) {
      delete o[id]; closing.delete(id); closeStore(o); sigOpen = ''; renderLive(); continue;
    }
    let ok = false; try { const r = await api('/api/close', { id, force }); ok = !!(r && r.ok); if (r && r.busy) { delete o[id]; closing.delete(id); closeStore(o); sigOpen = ''; renderLive(); continue; } } catch (e) { /* serveur en relance : on reessaiera */ }
    if (ok) { const o2 = closeStore(); delete o2[id]; closeStore(o2); }
  }
  const o3 = closeStore(); for (const id of Object.keys(o3)) if (sessions.length && !sessions.some(s => s.id === id)) { delete o3[id]; closing.delete(id); } closeStore(o3);
}
// au chargement : les sessions dont la fermeture etait en cours restent cachees, et la fermeture repart
for (const id of Object.keys(closeStore())) closing.add(id);
setInterval(() => { if (Object.keys(closeStore()).length) flushCloses(); }, 4000);
// on quitte / recharge la page pendant les 5 s : la fermeture part tout de suite (keepalive = survit au rechargement)
addEventListener('pagehide', () => {
  for (const [id, entry] of Object.entries(closeStore())) {
    const force = !!(typeof entry === 'object' && entry && entry.force);
    try { fetch('/api/close', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: JSON.stringify({ id, force }) }); } catch (e) { /* rien */ }
  }
});
let undoAct = null, undoTimer = 0;
function showUndoToast(label, onUndo, onExpire) {
  const u = $('#undo'); if (!u) return;
  clearTimeout(undoTimer);
  u.querySelector('span').textContent = label;
  const b = u.querySelector('button');
  b.innerHTML = 'Annuler<kbd>Ctrl+Z</kbd>';
  u.classList.add('on');
  undoAct = () => {
    clearTimeout(undoTimer); undoAct = null;
    u.classList.remove('on');
    if (typeof onUndo === 'function') onUndo();
  };
  b.onclick = () => { if (undoAct) undoAct(); };
  undoTimer = setTimeout(() => {
    undoAct = null; u.classList.remove('on');
    if (typeof onExpire === 'function') onExpire();
  }, 5000);
}
document.addEventListener('keydown', e => {
  if (!undoAct || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'z') return;
  const ae = document.activeElement;
  if (ae && (ae.isContentEditable || ((ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && ae.value))) return;
  e.preventDefault(); e.stopPropagation();
  undoAct();
});
function closeLater(ids, force) {
  ids = ids.filter(id => {
    if (closing.has(id)) return false;
    if (!force) {
      const sObj = sessions.find(s => s.id === id);
      if (sObj && (sObj.status === 'working' || sObj.status === 'starting' || sObj.status === 'waiting' || (sObj.queue && sObj.queue.length))) return false;
      if (id === cur && (window._sendingMsg || Date.now() - (window._lastSendAt || 0) < 5000)) return false;
    }
    return true;
  });
  if (!ids.length) return;
  ids.forEach(id => closing.add(id));
  { const o = closeStore(), due = Date.now() + 5000; ids.forEach(id => { o[id] = force ? { due, force: true } : due; }); closeStore(o); }
  const order = curChantier() ? chantierOrder : openOrder, pos = order.indexOf(cur), nextId = order.slice(pos + 1).concat(order.slice(0, Math.max(0, pos)).reverse()).find(id => !closing.has(id));
  if (ids.includes(cur)) { if (nextId) openSession(nextId); else showWelcome(); }
  sigOpen = ''; renderLive();
  showUndoToast(
    ids.length > 1 ? ids.length + ' sessions fermées' : 'Session fermée',
    () => { const o = closeStore(); ids.forEach(id => { closing.delete(id); delete o[id]; }); closeStore(o); sigOpen = ''; renderLive(); toast('Fermeture annulee'); },
    () => flushCloses()
  );
}
// ---------- Glisser-pour-fermer / Plus tard en rafale (#7, drag-to-settle) ----------
let sweep = null, sweepSuppressUntil = 0;
function sweepBadge() {
  let b = $('#sweepbadge');
  if (!b) { b = el('div', ''); b.id = 'sweepbadge'; document.body.appendChild(b); }
  return b;
}
function sweepClear() {
  const wasActive = !!(sweep && sweep.active);
  if (sweep && sweep.startEl) sweep.startEl.draggable = true;
  sweep = null;
  document.body.classList.remove('sweeping-sess');
  document.querySelectorAll('#open .item.sweep-hit, #open .item.sweep-skip').forEach(x => x.classList.remove('sweep-hit', 'sweep-later', 'sweep-skip'));
  const b = $('#sweepbadge'); if (b) b.remove();
  if (wasActive) { sigOpen = ''; setTimeout(() => { if (!sweep) renderLive(); }, 0); }
}
function sweepUpdate(clientX, clientY) {
  if (!sweep) return;
  const rows = [...document.querySelectorAll('#open .item[data-id]')];
  if (!rows.length) return;
  let endIdx = sweep.endIdx;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].getBoundingClientRect();
    if (clientY >= r.top && clientY <= r.bottom) { endIdx = i; break; }
  }
  sweep.endIdx = endIdx;
  const lo = Math.min(sweep.startIdx, endIdx), hi = Math.max(sweep.startIdx, endIdx);
  const pickedIds = [];
  rows.forEach((row, idx) => {
    row.classList.remove('sweep-hit', 'sweep-later', 'sweep-skip');
    if (idx < lo || idx > hi) return;
    const id = row.dataset.id;
    const s = sessions.find(x => x.id === id);
    if (!s) return;
    const busy = s.status === 'working' || s.status === 'starting' || s.status === 'waiting' || (s.queue && s.queue.length);
    if (sweep.mode !== 'later' && busy) { row.classList.add('sweep-skip'); return; }
    row.classList.add('sweep-hit');
    if (sweep.mode === 'later') row.classList.add('sweep-later');
    pickedIds.push(id);
  });
  sweep.ids = pickedIds;
  const b = sweepBadge();
  const verb = sweep.mode === 'later' ? 'Plus tard' : 'Fermer';
  b.textContent = verb + ' : ' + pickedIds.length + ' session' + (pickedIds.length > 1 ? 's' : '') + ' · Échap annule';
  b.style.left = Math.min(innerWidth - 220, Math.max(12, clientX + 16)) + 'px';
  b.style.top = Math.min(innerHeight - 40, Math.max(12, clientY - 14)) + 'px';
}
$('#open').addEventListener('pointerdown', ev => {
  if (ev.button !== 0) return;
  const btn = ev.target && ev.target.closest ? ev.target.closest('button.fclose, button.x, button.lt') : null;
  if (!btn) return;
  const row = btn.closest('.item[data-id]');
  if (!row) return;
  const rows = [...document.querySelectorAll('#open .item[data-id]')];
  const idx = rows.indexOf(row);
  if (idx < 0) return;
  row.draggable = false;
  sweep = {
    mode: btn.classList.contains('lt') ? 'later' : btn.classList.contains('x') ? 'x' : 'fclose',
    startIdx: idx, endIdx: idx, startY: ev.clientY, startEl: row, active: false, ids: [row.dataset.id],
  };
});
window.addEventListener('pointermove', ev => {
  if (!sweep) return;
  if (!sweep.active) {
    if (Math.abs(ev.clientY - sweep.startY) < 8) return;
    sweep.active = true;
    document.body.classList.add('sweeping-sess');
  }
  sweepUpdate(ev.clientX, ev.clientY);
});
window.addEventListener('pointerup', () => {
  if (!sweep) return;
  const st0 = sweep;
  sweepClear();
  if (!st0.active) return;
  sweepSuppressUntil = Date.now() + 350;
  if (!st0.ids.length) { toast('Aucune session inactive dans la sélection'); return; }
  if (st0.mode === 'later') {
    if (typeof setLaterBatch === 'function') setLaterBatch(st0.ids, true);
  } else {
    closeLater(st0.ids, st0.mode === 'x');
  }
});
window.addEventListener('pointercancel', () => { if (sweep) sweepClear(); });
window.addEventListener('blur', () => { if (sweep) sweepClear(); });
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && sweep) { e.preventDefault(); e.stopPropagation(); sweepClear(); toast('Sélection annulée'); }
}, true);
$('#open').addEventListener('click', ev => {
  if (Date.now() < sweepSuppressUntil) { ev.preventDefault(); ev.stopPropagation(); }
}, true);
$('#selclose').onclick = () => { const ids = [...picked]; picked.clear(); updateSelbar(); closeLater(ids, true); };
$('#selnone').onclick = () => { picked.clear(); updateSelbar(); sigOpen = ''; renderLive(); };
let actsOn = {}; // session dont les boutons sont montres par un clic droit (3 s)
function renderLive() {
  if (sweep && sweep.active) return;
  const q = query();
  const sig = JSON.stringify([sessions, liveList.map(l => [l.sessionId, l.status, l.title, l.model, l.rc, l.started]), cur, liveSid, q, [...pins], [...picked], [...closing], sessOrder]);
  if (sig === sigOpen) { renderHist(); return; }
  sigOpen = sig;
  const box = $('#open'); box.innerHTML = '';
  const vis = sessions.filter(s => !closing.has(s.id) && !s.later && !s.chantier); // chantiers : leur onglet (11b)
  renderLater(); renderChantiers();
  sectCount('#cOpen', vis.length + liveList.length);
  // Une ligne = une discussion ; epinglees d'abord, puis date d'OUVERTURE (la plus recente en haut), jamais l'activite
  const rows = vis.map(s => ({ k: 'k', t: s.created || 0, s })).concat(liveList.map(l => ({ k: 't', t: l.started || 0, l })));
  const ordIdx = new Map(sessOrder.map((k, i) => [k, i])), ordOf = r => ordIdx.has(pinKey(r)) ? ordIdx.get(pinKey(r)) : -1;
  rows.sort((a, b) => (pins.has(pinKey(b)) - pins.has(pinKey(a))) || (ordOf(a) - ordOf(b)) || (b.t - a.t));
  const allKeys = rows.map(pinKey);
  openOrder = rows.filter(r => r.k === 'k').map(r => r.s.id);
  let shown = 0;
  for (const r of rows) {
    const key = pinKey(r), pinned = pins.has(key);
    const pinBtn = '<button class="pin' + (pinned ? ' on' : '') + '" title="' + (pinned ? 'Desepingler' : 'Epingler en haut') + '">\u2605</button>';
    let it;
    if (r.k === 'k') {
      const s = r.s, idx = openOrder.indexOf(s.id);
      if (q && !s.title.toLowerCase().includes(q)) continue;
      shown++;
      // 19/11 : agent / tache de fond qui travaille apres la fin du tour => autre indicateur qui tourne (bleu, pointille)
      const bgOn = !!s.bg && !['working', 'starting', 'waiting'].includes(s.status);
      const cls = bgOn ? 'bgwork' : s.status === 'idle' && s.unread && s.id !== cur ? 'unread' : s.status;
      // Ligne de session v2 (18/11, « infos embrouillees ») : UNE phrase claire en couleur + le modele en petit + l'heure.
      // Memoire (Mo), Remote Control et details passent dans l'infobulle ; boutons au survol ; Fermer si fini OU vide.
      const empty = !!s.empty && s.status !== 'working' && s.status !== 'waiting'; // calcule par le serveur (Claude ET Codex)
      const st2 = s.napped && s.status === 'stopped' && !s.quotaAt ? ['pause', 'En pause'] : s.memWait ? ['quota', '⏳ Attend la RAM du serveur'] : s.quotaAt > Date.now() ? ['quota', 'Quota plein · reprend ' + new Date(s.quotaAt).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })]
        : s.status === 'waiting' ? ['wait', 'T’attend'] : s.status === 'working' || s.status === 'starting' ? ['work', 'Travaille…']
        : bgOn ? ['bg', bgText(s.bg)] : empty ? ['empty', 'Vide'] : s.askGo ? ['go', 'Attend ton ' + goLabel(s.askGo)] : s.canClose ? ['done', 'Fini · tu peux fermer'] : s.unread && s.id !== cur ? ['new', 'Nouvelle réponse']
        : s.status === 'stopped' ? ['pause', 'En pause'] : ['ready', '']; // au repos et deja lue : rien a dire (18/11 : « Prete » partout = bruit)
      const when = s.status === 'working' || s.status === 'waiting' ? '' : ago(s.idleSince || s.created || Date.now());
      const fam = s.opencode ? 'opencode' : s.agy ? 'google' : s.engine === 'codex' ? 'codex' : famOf(modelOf(s));
      const label = sidebarModel(s, fam);
      const metaHtml = (fam ? '<span data-noi18n class="mdl ' + fam + '" title="' + esc(label.full) + '">' + esc(label.short) + '</span>' : '') + ctxRing(s) + (fam && st2[1] ? '<span class="msep">·</span>' : '')
        + (st2[1] ? '<span class="stx ' + st2[0] + '">' + esc(st2[1]) + '</span>' : '') + (s.queue && s.queue.length ? '<span class="msep">·</span><span class="qn">' + s.queue.length + ' en attente</span>' : '');
      const extra = '<span class="when">' + esc(when) + '</span>' + pinBtn + (idx < 9 ? '<kbd title="Alt+' + (idx + 1) + '">' + (idx + 1) + '</kbd>' : '')
        + '<button class="lt" title="Plus tard : mettre de côté en bas (éteinte, sans mémoire)">' + LATER_ICO + '</button><button class="x" title="Fermer la session">\u2715</button>'
        + ((s.canClose || empty) && s.status !== 'working' && !bgOn ? '<button class="fclose" title="' + (empty ? 'Session vide : la fermer' : 'Claude dit que vous pouvez fermer') + ' (5 s pour annuler)">Fermer</button>' : '');
      it = itemEl({ title: s.title, metaHtml, dot: cls, sel: s.id === cur, onclick: ev => {
        if (ev.ctrlKey || ev.metaKey) { picked.has(s.id) ? picked.delete(s.id) : picked.add(s.id); updateSelbar(); sigOpen = ''; renderLive(); return; }
        if (s.id === cur) { scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' }); input.focus(); return; } // deja affichee : ne pas vider/redessiner (19/11)
        openSession(s.id);
      }, extra });
      it.dataset.id = s.id; // Alt+clic = ouvrir a droite (cote a cote)
      if (picked.has(s.id)) it.classList.add('picked');
      // clic droit = les 3 boutons (Favori, Plus tard, Fermer) pendant 3 s ; survit aux redessins de la liste
      if (actsOn.id === s.id && Date.now() < actsOn.until) it.classList.add('acts-on');
      const showActs = ev => { ev.preventDefault(); ev.stopPropagation(); clearTimeout(actsOn.t); document.querySelectorAll('#open .item.acts-on').forEach(x => x.classList.remove('acts-on')); actsOn = { id: s.id, until: Date.now() + 3000 }; it.classList.add('acts-on'); actsOn.t = setTimeout(() => { actsOn = {}; document.querySelectorAll('#open .item.acts-on').forEach(x => x.classList.remove('acts-on')); }, 3000); };
      it.addEventListener('contextmenu', showActs);
      // clic molette (bouton du milieu) = pareil ; mousedown bloque le defilement automatique, auxclick bloque l'ouverture d'onglet
      it.addEventListener('mousedown', ev => { if (ev.button === 1) showActs(ev); });
      it.addEventListener('auxclick', ev => { if (ev.button === 1) { ev.preventDefault(); ev.stopPropagation(); } });
      // Couleur de fond : orange = Claude travaille (roue qui tourne), rouge = il vous attend (accord, question),
      // vert = tour fini (bouton « Fermer » direct si Claude a dit « tu peux fermer »)
      it.classList.add(s.status === 'working' || s.status === 'starting' ? 'st-work' : s.status === 'waiting' ? 'st-wait' : bgOn ? 'st-bg' : s.done ? 'st-done' : 'st-none');
      const fc = it.querySelector('.fclose'); if (fc) fc.onclick = ev => { ev.stopPropagation(); closeLater([s.id]); };
      it.querySelector('.lt').onclick = ev => { ev.stopPropagation(); setLater(s.id, true); };
      it.draggable = true; it.addEventListener('dragstart', ev => { ev.dataTransfer.setData('text/kloni-session', s.id); ev.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging-sess'); });
      it.addEventListener('dragend', () => document.body.classList.remove('dragging-sess'));
      it.title = s.title + '\n' + [modelOf(s), s.ctx && s.ctx.win ? 'contexte ' + Math.round(100 * s.ctx.used / s.ctx.win) + ' %' : '', s.rc ? 'Remote Control actif' : '', s.ramMB ? s.ramMB + ' Mo de memoire' : '', s.cost ? s.cost.toFixed(2) + ' $' : ''].filter(Boolean).join(' · ') + '\n(Ctrl+clic : selectionner plusieurs sessions ; Alt+chiffre : y aller)';
      it.querySelector('.x').onclick = ev => {
        ev.stopPropagation();
        const x = ev.currentTarget;
        if (!x.classList.contains('armed')) { x.classList.add('armed'); x.textContent = 'Fermer ?'; setTimeout(() => { x.classList.remove('armed'); x.textContent = '\u2715'; }, 3000); return; }
        closeLater([s.id], true);
      };
      // Clic molette sur la ligne : « Fermer ? » apparait ; un 2e clic molette (ou un clic dessus) ferme (5 s pour annuler)
      it.addEventListener('mousedown', ev => { if (ev.button === 1) ev.preventDefault(); });
      it.addEventListener('auxclick', ev => { if (ev.button !== 1) return; ev.preventDefault(); ev.stopPropagation(); it.querySelector('.x').click(); });
    } else {
      const l = r.l;
      if (q && !l.title.toLowerCase().includes(q)) continue;
      shown++;
      const metaHtml = badge(l.model) + '<span class="tag" title="Ouverte dans un terminal : clic = voir en direct">terminal</span>' + (l.rc ? '<span class="rcb" title="Remote Control actif">RC</span>' : '') + '<span>' + esc(liveLabel[l.status] || l.status) + '</span>';
      it = itemEl({ title: l.title, metaHtml, dot: 'live' + (l.status === 'busy' || l.status === 'shell' ? ' busy' : ''), sel: l.sessionId === liveSid, onclick: () => openLive(l), extra: pinBtn });
    }
    // Glisser-deposer : une ligne se range avant / apres une autre (trait bleu), meme entre epinglees et non epinglees
    it.draggable = true;
    it.addEventListener('dragstart', ev => { dragKey = key; try { ev.dataTransfer.setData('text/kloni-order', key); ev.dataTransfer.effectAllowed = 'move'; } catch (e) { /* rien */ } });
    it.addEventListener('dragend', () => { dragKey = null; document.querySelectorAll('#open .drop-before, #open .drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
    it.addEventListener('dragover', ev => {
      if (!dragKey || dragKey === key) return;
      ev.preventDefault(); ev.stopPropagation(); ev.dataTransfer.dropEffect = 'move';
      const after = ev.clientY > it.getBoundingClientRect().top + it.offsetHeight / 2;
      it.classList.toggle('drop-after', after); it.classList.toggle('drop-before', !after);
    });
    it.addEventListener('dragleave', () => it.classList.remove('drop-before', 'drop-after'));
    it.addEventListener('drop', ev => {
      if (!dragKey || dragKey === key) return;
      ev.preventDefault(); ev.stopPropagation();
      const after = it.classList.contains('drop-after'), from = dragKey; dragKey = null;
      it.classList.remove('drop-before', 'drop-after');
      const keys = allKeys.filter(k => k !== from), at = keys.indexOf(key); if (at < 0) return;
      keys.splice(after ? at + 1 : at, 0, from);
      sessOrder = keys; saveOrder();
      if (pins.has(from) !== pins.has(key)) { pins.has(key) ? pins.add(from) : pins.delete(from); savePins(); toast(pins.has(from) ? 'Session epinglee (rangee parmi les epinglees)' : 'Session desepinglee'); }
      sigOpen = ''; renderLive();
    });
    it.querySelector('.pin').onclick = ev => { ev.stopPropagation(); pins.has(key) ? pins.delete(key) : pins.add(key); savePins(); sigOpen = ''; renderLive(); };
    box.appendChild(it);
  }
  if (!shown) box.appendChild(el('div', 'empty', q ? 'Aucun resultat' : 'Aucune \u2014 boutons Opus / Sonnet ci-dessus'));
  renderHist();
}
async function loadHistory() {
  try { histList = await api('/api/history?limit=300&cwd=' + encodeURIComponent(meta.defaultCwd)); } catch (e) { return; }
  renderHist();
}
// « Agent en fond » / « 2 agents en fond » / « Tâche de fond » (court : la ligne est etroite) (bg = { n, agents, desc } donne par le serveur)
function bgText(bg) {
  if (!bg) return '';
  if (bg.agents) return bg.agents > 1 ? bg.agents + ' agents en fond' : 'Agent en fond';
  return bg.n > 1 ? bg.n + ' tâches de fond' : 'Tâche de fond';
}

// 12/12 : session qui ne « travaille » plus mais attend une tache / un agent de fond (compilation...) : avant, rien ne l'indiquait
// (on la croyait en panne). Message sous le titre (tournant) ET au-dessus de la saisie, avec la description de la tache.
let bgShown = false;
// 12/12 : « J'attends quoi ? » La derniere reponse finit par une ligne « ⏳ ... » / « Ne ferme pas : ... » / « on attend ... » : Claude attend UN TIERS
// (un job, une reponse, une date). Avant, rien ne le disait : la session semblait en panne (« j'attends ou pas ? »).
function waitLineOf() {
  let last = null; for (let n = conv.lastElementChild, k = 0; n && k < 40; n = n.previousElementSibling, k++) { const c = n.matches('.msg-ai, .msg-user') ? n : [...n.querySelectorAll('.msg-ai, .msg-user')].pop(); if (c) { last = c; break; } }
  if (!last || !last.classList.contains('msg-ai')) return '';
  const lines = (last.innerText || '').split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 6); i--) {
    const m = lines[i].match(/^(?:⏳|⛔)?\s*(?:ne ferme pas|on attend|j'attends|en attente)\b\s*:?\s*(.*)$/i) || (/^⏳/.test(lines[i]) ? [0, lines[i].replace(/^⏳\s*/, '')] : null);
    if (m) return (m[1] || lines[i]).slice(0, 220);
  }
  return '';
}
function bgBanner() {
  let bar = document.getElementById('bgbar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'bgbar'; const comp = document.getElementById('composer'); if (comp && comp.parentNode) comp.parentNode.insertBefore(bar, comp); else return; }
  const me = cur && sessions.find(x => x.id === cur);
  const idle = !!me && !['working', 'starting', 'waiting'].includes(me.status);
  const on = !!(idle && me.bg && !me.bg.agents); // 17/12 : agents en fond = deja visibles dans la barre compacte, pas de ligne bleue en plus
  const bgOnly = !!(idle && me.bg);
  const wl = !on && idle && !(st && st.status === 'working') && !document.body.classList.contains('working') ? waitLineOf() : '';
  if (on) {
    const t = bgText(me.bg), d = me.bg.desc ? ' : ' + me.bg.desc : '';
    bar.innerHTML = '<span class="spin"></span><span><b>' + esc(t) + ' en cours</b>' + esc(d) + ' \u2014 ' + esc(aiName()) + ' reprend tout seul d\u00e8s que c\u2019est fini.</span>';
    bar.classList.add('on'); bar.classList.remove('wait');
    if (!topStatus || bgShown) { setStatus(esc(t) + ' en cours\u2026', true); bgShown = true; }
  } else if (bgOnly) {
    bar.classList.remove('on', 'wait'); bar.innerHTML = ''; delete bar.dataset.k;
    if (!topStatus || bgShown) { setStatus(esc(bgText(me.bg)) + ' en cours\u2026', true); bgShown = true; }
  } else if (wl) {
    const key = 'w:' + wl; if (bar.dataset.k !== key) { bar.dataset.k = key; bar.innerHTML = '<span class="wico">\u23f3</span><span><b>En attente</b> \u2014 ' + esc(wl) + '<small>' + esc(aiName()) + ' ne travaille pas en ce moment : il attend cela. Pour qu\u2019il v\u00e9rifie, clique sur \u00ab O\u00f9 \u00e7a en est \u00bb.</small></span>'; }
    bar.classList.add('on', 'wait');
    if (!topStatus || bgShown) { setStatus('\u23f3 En attente : ' + esc(wl.slice(0, 70)), false); bgShown = true; }
  } else {
    bar.classList.remove('on', 'wait'); bar.innerHTML = ''; delete bar.dataset.k;
    if (bgShown) { bgShown = false; if (!(st && st.status === 'working')) setStatus(''); }
  }
}
