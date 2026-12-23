'use strict';
// ---------- « Plus tard » : sessions mises de cote, eteintes (pas de RAM), reactivees d'un clic ----------
const LATER_ICO = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
async function setLater(id, on) {
  const r = await api('/api/later', { id, on });
  if (r.error) { toast(r.error); return; }
  const s = sessions.find(x => x.id === id); if (s) s.later = on;
  if (on) { toast('Mise de côté en bas : éteinte (« Plus tard »)'); if (id === cur) showWelcome(); }
  else { toast('Reactivee'); if (typeof setSideTab === 'function') setSideTab('open', false); openSession(id); }
  sigOpen = ''; renderLive();
}
async function setLaterBatch(ids, on) {
  const list = [...new Set(ids || [])].filter(id => {
    const s = sessions.find(x => x.id === id);
    return s && !!s.later !== !!on;
  });
  if (!list.length) return;
  const okIds = [];
  for (const id of list) {
    const r = await api('/api/later', { id, on }).catch(() => null);
    if (r && !r.error) {
      okIds.push(id);
      const s = sessions.find(x => x.id === id); if (s) { s.later = on; if (on) s.laterAt = Date.now(); }
    }
  }
  if (!okIds.length) return;
  if (on && okIds.includes(cur)) {
    const pos = openOrder.indexOf(cur);
    const nextId = openOrder.slice(pos + 1).concat(openOrder.slice(0, pos).reverse()).find(id => !okIds.includes(id) && !closing.has(id));
    if (nextId) openSession(nextId); else showWelcome();
  }
  sigOpen = ''; renderLive();
  if (on && typeof showUndoToast === 'function') {
    showUndoToast(
      okIds.length > 1 ? okIds.length + ' sessions mises de côté' : 'Session mise de côté',
      async () => {
        for (const id of okIds) {
          await api('/api/later', { id, on: false }).catch(() => null);
          const s = sessions.find(x => x.id === id); if (s) s.later = false;
        }
        sigOpen = ''; renderLive(); toast('Mise de côté annulée');
      }
    );
  }
}
function renderLater() {
  const box = $('#later'); if (!box) return;
  const lq = laterQuery(), list = sessions.filter(s => s.later && !closing.has(s.id) && (!lq || String(s.title || '').toLowerCase().includes(lq))).sort((a, b) => (b.laterAt || 0) - (a.laterAt || 0));
  sectCount('#cLater', list.length);
  box.innerHTML = list.length ? '' : '<div class="lempty">Glissez une session ici, ou bouton horloge sur sa ligne</div>';
  for (const s of list) {
    const ago = s.laterAt ? Math.round((Date.now() - s.laterAt) / 3600e3) : 0;
    const mb = s.opencode ? '<span class="mb opencode">OpenCode</span>' : s.agy ? '<span class="mb google">Google</span>' : badge(modelOf(s) || (s.engine === 'codex' ? 'codex' : ''));
    const qTxt = s.quotaAt > Date.now() ? ' · reprend ' + new Date(s.quotaAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
    const it = itemEl({ title: s.title, metaHtml: mb + '<span>éteinte' + (s.laterAt ? ' · ' + (ago < 1 ? 'a l’instant' : ago < 24 ? 'il y a ' + ago + ' h' : 'il y a ' + Math.round(ago / 24) + ' j') : '') + qTxt + '</span>', dot: 'later', sel: false,
      onclick: () => setLater(s.id, false), extra: '<button class="rea" title="Reactiver (relance Claude et ouvre la session)">Reactiver</button><button class="x" title="Fermer la session">✕</button>' });
    it.classList.add('st-later'); it.dataset.id = s.id; it.title = s.title + '\nClic : reactiver';
    it.querySelector('.x').onclick = ev => { ev.stopPropagation(); const x = ev.currentTarget; if (!x.classList.contains('armed')) { x.classList.add('armed'); x.textContent = 'Fermer ?'; setTimeout(() => { x.classList.remove('armed'); x.textContent = '✕'; }, 3000); return; } closeLater([s.id], true); };
    it.draggable = true; it.addEventListener('dragstart', ev => { ev.dataTransfer.setData('text/kloni-session', s.id); ev.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging-sess'); });
    it.addEventListener('dragend', () => document.body.classList.remove('dragging-sess'));
    box.appendChild(it);
  }
}
// glisser une session : sur l'onglet « Plus tard » = mettre de cote ; sur « En cours » = reactiver
for (const [sel, on] of [['.stab[data-k="later"]', true], ['#later', true], ['.stab[data-k="open"]', false], ['#open', false]]) {
  const z = $(sel); if (!z) continue;
  z.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/kloni-session')) { e.preventDefault(); e.stopPropagation(); z.classList.add('dropz'); } });
  z.addEventListener('dragleave', () => z.classList.remove('dropz'));
  z.addEventListener('drop', e => { const id = e.dataTransfer.getData('text/kloni-session'); z.classList.remove('dropz'); if (!id) return; e.preventDefault(); e.stopPropagation(); const s = sessions.find(x => x.id === id); if (s && !!s.later !== on) setLater(id, on); });
}
// Recherche dans « Récentes » (03/12, l’auteur : « une recherche dans les sessions recentes pour en reprendre une ») : champ toujours visible ;
// titres des ~150 dernieres conversations tout de suite, puis (3 lettres et +, apres une courte pause) le CONTENU des conversations via /api/search.
let histHits = { q: '', list: [] }, histHitT = 0, histLimit = 40;
function histQuery() { return ($('#qh').value || '').trim().toLowerCase(); }
function laterQuery() { return ($('#ql').value || '').trim().toLowerCase(); }
function histSearchContent() {
  clearTimeout(histHitT);
  const q = histQuery();
  if (q.length < 3) { if (histHits.list.length) { histHits = { q: '', list: [] }; sigHist = ''; renderHist(); } return; }
  histHitT = setTimeout(async () => {
    const r = await findTalks(q);
    if (histQuery() !== q || !r) return; // frappe plus recente entre-temps
    histHits = { q, list: r }; sigHist = ''; renderHist();
  }, 350);
}
// Resultat de recherche : conversation encore la = rouverte ; effacee (plus de 7 jours) = son resume, a lire ou a reprendre dans une session neuve.
// 24/12 : on arrive SUR le passage trouve, plus en bas de la discussion (foundGo, 45-ouverture-sans-defilement.js, a la fin du rejeu)
async function findTalks(q) { let r; try { r = await api('/api/search?q=' + encodeURIComponent(q)); } catch (e) { return null; } return Array.isArray(r) ? r.map(x => Object.assign(x, { q })) : null; }
function openFound(x) {
  if (!x.archive && x.q) { foundAt = { q: x.q, until: Date.now() + 30000, more: 1 }; if (x.open && x.open === cur) return foundGo(); }
  return x.open && sessions.some(s => s.id === x.open) ? openSession(x.open) : x.archive ? openArchive(x.id) : resume({ id: x.id, title: x.title, engine: x.engine }, x.cwd || meta.defaultCwd);
}
async function openArchive(id) {
  let a; try { a = await api('/api/archive?id=' + encodeURIComponent(id)); } catch (e) { a = null; }
  if (!a || a.error) return toast('Résumé introuvable');
  let m = $('#archive');
  if (!m) {
    m = el('div', 'modal'); m.id = 'archive'; m.appendChild(el('div', 'card')); document.body.appendChild(m);
    m.addEventListener('mousedown', e => { if (e.target === m) m.classList.remove('on'); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && m.classList.contains('on')) { e.stopPropagation(); m.classList.remove('on'); } }, true);
  }
  const clean = t => String(t).replace(/<command-message>[^<]*<\/command-message>/g, '').replace(/<\/?command-[a-z]+>/g, ' ').trim(), day = new Date(a.date + 'T12:00').toLocaleDateString(document.documentElement.lang || 'fr', { day: 'numeric', month: 'long', year: 'numeric' });
  const card = m.firstChild;
  card.innerHTML = '<h3 dir="auto">' + esc(a.title) + '</h3><div class="sub2">' + esc(day) + ' · <span>Résumé gardé, la conversation complète a été effacée</span></div><div class="archbody">'
    + '<h4>Tes messages</h4>' + (a.mine.length ? a.mine.map(t => '<p dir="auto">' + esc(clean(t)) + '</p>').join('') : '<p>—</p>')
    + (a.last ? '<h4>Dernière réponse</h4><div class="archlast" dir="auto">' + md(a.last) + '</div>' : '') + '</div>'
    + '<div class="archbtns"><button type="button" class="archgo">Reprendre dans une nouvelle session</button><button type="button" class="archx">Fermer</button></div>';
  card.querySelector('.archx').onclick = () => m.classList.remove('on');
  card.querySelector('.archgo').onclick = async e => {
    e.currentTarget.disabled = true;
    const r = await api('/api/new', { preset: ((meta.presets || [])[0] || {}).id, auto: 1, title: a.title }).catch(() => ({}));
    if (!r.id) { e.target.disabled = false; return toast('Échec : ' + (r.error || '?')); }
    drafts[r.id] = 'Je reprends une discussion du ' + day + ' (« ' + a.title + ' »). Résumé gardé :\n\nMes messages :\n' + a.mine.map(t => '- ' + clean(t)).join('\n') + '\n\nDernière réponse :\n' + a.last + '\n\nOù en est-on ?';
    storeDrafts(); m.classList.remove('on'); if (typeof setSideTab === 'function') setSideTab('open', false); openSession(r.id); // rien n'est envoye : le texte attend dans la saisie
  };
  m.classList.add('on'); card.scrollTop = 0; card.querySelector('.archgo').focus({ preventScroll: true });
}
function renderHist() {
  const q = histQuery();
  const sig = JSON.stringify([histList.map(h => [h.id, h.mtime, h.title]), liveList.map(l => l.sessionId), sessions.map(x => x.claudeSession || x.codexThread), q, histHits.q === q ? histHits.list.map(x => x.id) : 0, histLimit]);
  if (sig === sigHist) return;
  sigHist = sig;
  const box = $('#hist'); box.innerHTML = '';
  const skip = new Set(liveList.map(l => l.sessionId).concat(sessions.map(s => s.claudeSession), sessions.map(s => s.codexThread)));
  const byTitle = histList.filter(h => !skip.has(h.id) && (!q || hasWords(h.title, q)));
  const shownIds = new Set(byTitle.map(h => h.id));
  const inside = histHits.q === q && q ? histHits.list.filter(x => (x.open || !skip.has(x.id)) && !shownIds.has(x.id)) : [];
  const list = q ? byTitle : byTitle.slice(0, histLimit);
  sectCount('#cHist', q ? byTitle.length + inside.length : byTitle.length);
  if (!list.length && !inside.length) box.appendChild(el('div', 'empty', q ? (q.length >= 3 && histHits.q !== q ? 'Recherche dans le contenu...' : 'Aucun resultat') : 'Rien d\u2019autre'));
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const band = t => t >= day0.getTime() ? 'Aujourd\u2019hui' : t >= day0.getTime() - 86400000 ? 'Hier' : t >= day0.getTime() - 6 * 86400000 ? 'Cette semaine' : 'Plus ancien';
  let last = '';
  for (const h of list) {
    const b = band(h.mtime);
    if (!q && b !== last) { box.appendChild(el('div', 'dsep', esc(b))); last = b; }
    box.appendChild(itemEl({ title: h.title, metaHtml: '<span>' + esc(ago(h.mtime)) + ' \u00b7 ' + (h.engine ? (h.engine === 'opencode' ? 'OpenCode' : h.engine === 'agy' ? 'Google' : 'Codex') : Math.round(h.size / 1024) + ' Ko') + '</span>', dot: 'hist', onclick: () => resume(h, meta.defaultCwd) }));
  }
  if (!q && byTitle.length > histLimit) { const m = el('button', 'histmore', 'Afficher plus (' + (byTitle.length - histLimit) + ')'); m.type = 'button'; m.onclick = () => { histLimit += 40; renderHist(); }; box.appendChild(m); }
  if (inside.length) { box.appendChild(el('div', 'dsep', 'Dans le contenu')); for (const x of inside) box.appendChild(foundEl(x)); }
}
function foundEl(x) { // une discussion trouvee par son contenu
  const it = itemEl({ title: x.title, metaHtml: '<span class="snip">' + (x.open ? '<b>Ouverte</b> \u00b7 ' : '') + esc(x.snippet || '') + '</span>', dot: 'hist', onclick: () => openFound(x) });
  if (x.archive) it.classList.add('archived');
  it.title = x.title + '\n' + (x.who || '') + ' : ' + (x.snippet || '');
  return it;
}
// Tous les mots, dans n'importe quel ordre, accents ignores (comme la recherche du serveur)
function hasWords(t, q) { const f = x => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), a = f(t); return f(q).split(/\s+/).every(w => a.includes(w)); }
// Champ de « En cours » (24/12) : sous les sessions filtrees par titre, les discussions (ouvertes ou fermees) qui CONTIENNENT ces mots
let openHitT = 0;
function openSearchContent() {
  clearTimeout(openHitT);
  const q = query(), box = $('#openfound'); if (q.length < 3) { box.innerHTML = ''; return; }
  openHitT = setTimeout(async () => {
    const r = await findTalks(q); if (query() !== q || !r) return;
    box.innerHTML = ''; const l = r.filter(x => !(x.open && sessions.some(s => s.id === x.open && !s.later && hasWords(s.title, q))));
    box.appendChild(el('div', 'dsep', l.length ? 'Dans toutes les discussions' : 'Rien d\u2019autre dans les discussions')); for (const x of l) box.appendChild(foundEl(x));
  }, 250);
}
$('#qh').addEventListener('input', () => { sigHist = ''; renderHist(); histSearchContent(); });
$('#qh').addEventListener('keydown', e => { if (e.key === 'Enter') { const f = $('#hist .item'); if (f) f.click(); } });
// Onglets de la barre laterale (21/12/2026) : 5 onglets compacts (En cours, CLOK, Chantiers, Fermees, Plus tard) ;
// Ctrl+clic (ou Cmd+clic) sur un onglet ouvre/ferme sa barre de recherche sans bouton loupe.
let sideTab = 'open';
function setSideTab(k, openSearch) {
  const tab = document.querySelector('#sidetabs .stab[data-k="' + k + '"]');
  if (!tab || tab.style.display === 'none') k = 'open';
  sideTab = k;
  document.querySelectorAll('#sidetabs .stab').forEach(t => {
    const on = t.dataset.k === k;
    t.classList.toggle('on', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('#sidebody > .blk').forEach(b => b.classList.toggle('on', b.dataset.k === k));
  try { localStorage.setItem('kloni.sidetab', k); } catch (e) { /* rien */ }
  const blk = document.querySelector('#sidebody > .blk[data-k="' + k + '"]');
  if (openSearch && blk) {
    const inp = blk.querySelector('.sqrow input');
    if (inp) { blk.classList.add('searching'); tab && tab.classList.add('searching'); inp.focus(); inp.select(); }
  }
  if (k === 'clok' && typeof loadClokSessions === 'function') loadClokSessions(true);
}
document.querySelectorAll('#sidebody > .blk').forEach(b => {
  const k = b.dataset.k, inp = b.querySelector('.sqrow input'), x = b.querySelector('.sqx');
  if (!inp || !x) return;
  const tab = () => document.querySelector('#sidetabs .stab[data-k="' + k + '"]');
  const upd = () => { const t = tab(); if (t) t.classList.toggle('searching', b.classList.contains('searching') || !!inp.value); };
  const shut = () => { inp.value = ''; inp.dispatchEvent(new Event('input')); b.classList.remove('searching'); upd(); };
  x.onclick = shut;
  inp.addEventListener('input', upd);
  inp.addEventListener('blur', () => { if (!inp.value.trim()) { b.classList.remove('searching'); upd(); } });
  inp.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); inp.blur(); } });
});
document.querySelectorAll('#sidetabs .stab').forEach(t => {
  const toggleSearch = () => {
    const k = t.dataset.k;
    const blk = document.querySelector('#sidebody > .blk[data-k="' + k + '"]');
    const inp = blk && blk.querySelector('.sqrow input');
    if (sideTab === k && blk && blk.classList.contains('searching') && (!inp || !inp.value)) {
      blk.classList.remove('searching'); t.classList.remove('searching'); return;
    }
    setSideTab(k, true);
  };
  let lpTimer = 0, lpFired = false;
  t.addEventListener('touchstart', () => {
    lpFired = false;
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => { lpFired = true; toggleSearch(); }, 450);
  }, { passive: true });
  t.addEventListener('touchend', () => clearTimeout(lpTimer), { passive: true });
  t.addEventListener('touchmove', () => clearTimeout(lpTimer), { passive: true });
  t.ondblclick = e => { e.preventDefault(); toggleSearch(); };
  t.onclick = e => {
    if (lpFired) { lpFired = false; e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); toggleSearch(); return; }
    setSideTab(t.dataset.k, false);
  };
});
$('#q').addEventListener('input', () => { renderLive(); openSearchContent(); });
$('#ql').addEventListener('input', () => { sigOpen = ''; renderLive(); });
try {
  const savedTab = localStorage.getItem('kloni.sidetab');
  if (savedTab && savedTab !== 'clok' && savedTab !== 'chantier') setSideTab(savedTab, false);
  else setSideTab('open', false);
} catch (e) { setSideTab('open', false); }
