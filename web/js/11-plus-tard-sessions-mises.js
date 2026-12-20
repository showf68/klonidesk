'use strict';
// ---------- « Plus tard » : sessions mises de cote, eteintes (pas de RAM), reactivees d'un clic ----------
const LATER_ICO = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
async function setLater(id, on) {
  const r = await api('/api/later', { id, on });
  if (r.error) { toast(r.error); return; }
  const s = sessions.find(x => x.id === id); if (s) s.later = on;
  if (on) { toast('Mise de côté en bas : éteinte (« Plus tard »)'); if (id === cur) showWelcome(); }
  else { toast('Reactivee'); openSession(id); }
  sigOpen = ''; renderLive();
}
function renderLater() {
  const box = $('#later'); if (!box) return;
  const lq = laterQuery(), list = sessions.filter(s => s.later && !closing.has(s.id) && (!lq || String(s.title || '').toLowerCase().includes(lq))).sort((a, b) => (b.laterAt || 0) - (a.laterAt || 0));
  sectCount('#cLater', list.length);
  box.innerHTML = list.length ? '' : '<div class="lempty">Glissez une session ici, ou bouton horloge sur sa ligne</div>';
  for (const s of list) {
    const ago = s.laterAt ? Math.round((Date.now() - s.laterAt) / 3600e3) : 0;
    const mb = s.opencode ? '<span class="mb opencode">OpenCode</span>' : s.agy ? '<span class="mb google">Google</span>' : badge(modelOf(s) || (s.engine === 'codex' ? 'codex' : ''));
    const it = itemEl({ title: s.title, metaHtml: mb + '<span>éteinte' + (s.laterAt ? ' · ' + (ago < 1 ? 'a l’instant' : ago < 24 ? 'il y a ' + ago + ' h' : 'il y a ' + Math.round(ago / 24) + ' j') : '') + '</span>', dot: 'later', sel: false,
      onclick: () => setLater(s.id, false), extra: '<button class="rea" title="Reactiver (relance Claude et ouvre la session)">Reactiver</button><button class="x" title="Fermer la session">✕</button>' });
    it.classList.add('st-later'); it.dataset.id = s.id; it.title = s.title + '\nClic : reactiver';
    it.querySelector('.x').onclick = ev => { ev.stopPropagation(); const x = ev.currentTarget; if (!x.classList.contains('armed')) { x.classList.add('armed'); x.textContent = 'Fermer ?'; setTimeout(() => { x.classList.remove('armed'); x.textContent = '✕'; }, 3000); return; } closeLater([s.id], true); };
    it.draggable = true; it.addEventListener('dragstart', ev => { ev.dataTransfer.setData('text/kloni-session', s.id); ev.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging-sess'); });
    it.addEventListener('dragend', () => document.body.classList.remove('dragging-sess'));
    box.appendChild(it);
  }
}
// glisser une session : sur « Plus tard » = mettre de cote ; sur « En cours » = reactiver
for (const [sel, on] of [['.sect.laters', true], ['#later', true], ['.sect[data-k="open"]', false], ['#open', false]]) {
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
    let r; try { r = await api('/api/search?q=' + encodeURIComponent(q)); } catch (e) { return; }
    if (histQuery() !== q || !Array.isArray(r)) return; // frappe plus recente entre-temps
    histHits = { q, list: r }; sigHist = ''; renderHist();
  }, 350);
}
function renderHist() {
  const q = histQuery();
  const sig = JSON.stringify([histList.map(h => [h.id, h.mtime, h.title]), liveList.map(l => l.sessionId), sessions.map(x => x.claudeSession || x.codexThread), q, histHits.q === q ? histHits.list.map(x => x.id) : 0, histLimit]);
  if (sig === sigHist) return;
  sigHist = sig;
  const box = $('#hist'); box.innerHTML = '';
  const skip = new Set(liveList.map(l => l.sessionId).concat(sessions.map(s => s.claudeSession), sessions.map(s => s.codexThread)));
  const byTitle = histList.filter(h => !skip.has(h.id) && (!q || h.title.toLowerCase().includes(q)));
  const shownIds = new Set(byTitle.map(h => h.id));
  const inside = histHits.q === q && q ? histHits.list.filter(x => !skip.has(x.id) && !shownIds.has(x.id)) : [];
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
  if (inside.length) {
    box.appendChild(el('div', 'dsep', 'Dans le contenu'));
    for (const x of inside) {
      const it = itemEl({ title: x.title, metaHtml: '<span class="snip">' + esc(x.snippet || '') + '</span>', dot: 'hist', onclick: () => resume({ id: x.id, title: x.title, engine: x.engine }, x.cwd || meta.defaultCwd) });
      it.title = x.title + '\n' + (x.who || '') + ' : ' + (x.snippet || ''); box.appendChild(it);
    }
  }
}
$('#qh').addEventListener('input', () => { sigHist = ''; renderHist(); histSearchContent(); });
$('#qh').addEventListener('keydown', e => { if (e.key === 'Enter') { const f = $('#hist .item'); if (f) f.click(); } });
// Une loupe par section (03/12) : elle ouvre/ferme le champ de recherche de la section, sans lui reserver de ligne quand elle est fermee
document.querySelectorAll('.blk').forEach(b => {
  const sq = b.querySelector('.sq'), inp = b.querySelector('.sqrow input'), x = b.querySelector('.sqx'), sect = b.querySelector('.sect');
  const upd = () => sq.classList.toggle('on', b.classList.contains('searching') || !!inp.value);
  const shut = () => { inp.value = ''; inp.dispatchEvent(new Event('input')); b.classList.remove('searching'); upd(); };
  sq.onclick = e => {
    e.stopPropagation();
    if (sect.classList.contains('closed')) sect.click(); // section repliee : on la deplie d'abord
    if (b.classList.contains('searching') && !inp.value) { b.classList.remove('searching'); upd(); return; }
    b.classList.add('searching'); upd(); inp.focus();
  };
  x.onclick = shut;
  inp.addEventListener('input', upd);
  inp.addEventListener('blur', () => { if (!inp.value.trim()) { b.classList.remove('searching'); upd(); } });
  inp.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); inp.blur(); } });
});
$('#q').addEventListener('input', () => renderLive());
$('#ql').addEventListener('input', () => { sigOpen = ''; renderLive(); });
document.querySelectorAll('.sect').forEach(sx => {
  const k = sx.dataset.k, list = sx.nextElementSibling;
  let closed = false; try { closed = localStorage.getItem('kloni.closed.' + k) === '1'; } catch (e) { /* rien */ }
  sx.classList.toggle('closed', closed); list.classList.toggle('closed', closed);
  sx.onclick = () => { const c = !list.classList.contains('closed'); list.classList.toggle('closed', c); sx.classList.toggle('closed', c); try { localStorage.setItem('kloni.closed.' + k, c ? '1' : '0'); } catch (e) { /* rien */ } };
});
