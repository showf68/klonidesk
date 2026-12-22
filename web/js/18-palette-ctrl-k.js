'use strict';
// ---------- Palette Ctrl+K ----------
const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
let palItems = [], palSel = 0, palFound = [];
async function palSearch(q) {
  palFound = []; toast('Recherche dans les conversations…');
  const r = await api('/api/search?q=' + encodeURIComponent(q));
  palFound = Array.isArray(r) ? r : [];
  if (!palFound.length) toast('Rien trouve pour « ' + q + ' »');
  $('#palette').classList.add('on'); renderPalette();
}
function palCommands() {
  const L = [];
  for (const p of (meta.presets || [])) L.push({ k: 'Nouvelle', t: 'Session ' + p.name, run: () => newSessions(p.id, 1) });
  (meta.actions || []).forEach(a => L.push({ k: 'Action', t: a.label + ' \u2014 ' + (a.title || a.prompt), run: () => runAction(a) }));
  for (const s2 of sessions) L.push({ k: 'Session', t: s2.title, run: () => openSession(s2.id) });
  for (const l of liveList) L.push({ k: 'Terminal', t: l.title, run: () => openLive(l) });
  for (const h of histList) L.push({ k: 'Recente', t: h.title, run: () => resume(h, meta.defaultCwd) });
  if (cur) {
    for (const m of (meta.models || [])) L.push({ k: 'Modele', t: m.name, run: async () => { await api('/api/control', { id: cur, model: m.id }); const so = sessions.find(x => x.id === cur); if (so) so.model = m.id; updateTop(); toast('Modele : ' + m.name); } });
    for (const md2 of MODES) L.push({ k: 'Mode', t: modeLabel(md2), run: () => setMode(md2) });
    L.push({ k: 'Session', t: 'Side Chat (/side · Alt+Q)', run: () => openSideChat({ toggle: true }) });
    L.push({ k: 'Session', t: 'Remote Control (activer / couper)', run: () => $('#rcbtn').click() });
    L.push({ k: 'Session', t: 'Modifications de la session', run: openChanges });
    L.push({ k: 'Session', t: 'Renommer la session', run: () => $('#ttl').dispatchEvent(new MouseEvent('dblclick')) });
  }
  // recherche dans le TEXTE de toutes les conversations (90 jours) : resultats affiches dans la palette
  const q0 = ($('#palette input') || {}).value || '';
  if (q0.trim().length >= 3) L.push({ k: 'Chercher', t: '« ' + q0.trim() + ' » dans toutes les conversations', keep: true, run: () => palSearch(q0.trim()) });
  for (const r of palFound) L.push({ k: 'Trouve', t: r.title + ' — ' + r.who + ' : ' + r.snippet, run: () => resume({ id: r.id, title: r.title, engine: r.engine }, r.cwd) });
  L.push({ k: 'Outil', t: 'Accueil (modèles, comptes, stats & réglages)', run: () => typeof goHome === 'function' && goHome(false) });
  L.push({ k: 'Outil', t: 'Comptes IA & quotas', run: () => typeof openAccountsHub === 'function' && openAccountsHub() });
  L.push({ k: 'Outil', t: 'Coûts au tarif API', run: () => openCosts() });
  L.push({ k: 'Outil', t: 'Tâches planifiées', run: () => typeof openTasks === 'function' && openTasks() });
  L.push({ k: 'Outil', t: 'Tableau des sessions (Kanban)', run: () => typeof openKanban === 'function' && openKanban() });
  L.push({ k: 'Outil', t: 'Mises à jour & outils CLI', run: () => typeof openUpdatesPanel === 'function' && openUpdatesPanel() });
  L.push({ k: 'Outil', t: 'Paramètres', run: () => openSettings('general') });
  return L;
}
window._openPalette = function () {
  const box = $('#palette'), inp = box.querySelector('input');
  box.classList.add('on'); inp.value = ''; palSel = 0; renderPalette(); inp.focus();
}
function renderPalette() {
  const q = norm($('#palette input').value.trim());
  const all = palCommands();
  palItems = q ? all.filter(x => x.k === 'Chercher' || x.k === 'Trouve' || norm(x.k + ' ' + x.t).includes(q)) : all.filter(x => x.k !== 'Recente');
  palItems = palItems.slice(0, 60);
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  const list = $('#palette .list'); list.innerHTML = '';
  palItems.forEach((x, i) => {
    const d = el('div', 'pi' + (i === palSel ? ' on' : ''));
    d.innerHTML = '<span class="k">' + esc(x.k) + '</span><span class="t"></span>';
    d.querySelector('.t').textContent = x.t; d.querySelector('.t').dir = dirOf(x.t);
    d.onclick = () => runPal(i);
    list.appendChild(d);
  });
  if (!palItems.length) list.appendChild(el('div', 'empty', 'Rien trouve'));
}
function runPal(i) { const x = palItems[i]; $('#palette').classList.remove('on'); if (x) x.run(); }
$('#palette input').addEventListener('input', () => { palSel = 0; palFound = []; renderPalette(); });
$('#palette input').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { palSel = Math.min(palItems.length - 1, palSel + 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPal(palSel); }
  else if (e.key === 'Escape') { $('#palette').classList.remove('on'); input.focus(); }
  const on = $('#palette .pi.on'); if (on) on.scrollIntoView({ block: 'nearest' });
});
$('#palette').onclick = e => { if (e.target.id === 'palette') $('#palette').classList.remove('on'); };
