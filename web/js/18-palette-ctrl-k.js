'use strict';
// ---------- Palette Ctrl+K ----------
const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
let palItems = [], palSel = 0, palFound = [], palT = 0, palWait = false;
// Contenu de toutes les discussions, cherche PENDANT la frappe (24/12 : la recherche repond en ~0,1 s, src/63-recherche.js)
function palSearch(q) {
  clearTimeout(palT); palFound = []; palWait = q.length >= 3; if (!palWait) return;
  palT = setTimeout(async () => {
    const r = await findTalks(q);
    if (($('#palette input').value || '').trim() !== q) return;
    palFound = r || []; palWait = false; renderPalette();
  }, 250);
}
function palCommands() {
  const L = [];
  for (const p of (meta.presets || [])) L.push({ k: 'Nouvelle', t: 'Session ' + p.name, run: () => newSessions(p.id, 1) });
  (meta.actions || []).forEach(a => L.push({ k: 'Action', t: a.label + ' \u2014 ' + (a.title || a.prompt), run: () => runAction(a) }));
  for (const s2 of sessions) L.push({ k: 'Session', t: s2.title, run: () => openSession(s2.id) });
  for (const l of liveList) L.push({ k: 'Terminal', t: l.title, run: () => openLive(l) });
  for (const h of histList) L.push({ k: 'Recente', t: h.title, run: () => resume(h, meta.defaultCwd) });
  if (cur) {
    // les modeles de CETTE session, ceux de la barre du haut (avant : toujours ceux de Claude, meme dans une session Google)
    for (const b of document.querySelectorAll('#seg button')) L.push({ k: 'Modele', t: b.title || b.textContent.trim(), run: () => b.click() });
    for (const md2 of MODES) L.push({ k: 'Mode', t: modeLabel(md2), run: () => setMode(md2) });
    L.push({ k: 'Session', t: 'Side Chat (/side · Alt+Q)', run: () => openSideChat({ toggle: true }) });
    if ((sessions.find(x => x.id === cur) || {}).engine !== 'codex') L.push({ k: 'Session', t: 'Remote Control (activer / couper)', run: () => $('#rcbtn').click() }); // propre a Claude Code
    L.push({ k: 'Session', t: 'Modifications de la session', run: openChanges });
    L.push({ k: 'Session', t: 'Renommer la session', run: () => $('#ttl').dispatchEvent(new MouseEvent('dblclick')) });
  }
  for (const r of palFound) L.push({ k: r.open ? 'Ouverte' : 'Trouv\u00e9e', t: r.title + ' \u2014 ' + r.who + ' : ' + r.snippet, found: true, run: () => openFound(r) });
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
  box.classList.add('on'); inp.value = ''; palSel = 0; palSearch(''); renderPalette(); inp.focus();
}
function renderPalette() {
  const q = norm($('#palette input').value.trim());
  const all = palCommands();
  const words = q.split(/\s+/), named = all.filter(x => !x.found && words.every(w => norm(x.k + ' ' + x.t).includes(w)));
  palItems = q ? named.slice(0, 30).concat(all.filter(x => x.found)) : all.filter(x => x.k !== 'Recente'); // par nom d'abord, puis par contenu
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
  if (palWait) list.appendChild(el('div', 'empty', 'Recherche dans les discussions\u2026')); else if (!palItems.length) list.appendChild(el('div', 'empty', 'Rien trouv\u00e9'));
}
function runPal(i) { const x = palItems[i]; $('#palette').classList.remove('on'); if (x) x.run(); }
$('#palette input').addEventListener('input', () => { palSel = 0; palSearch($('#palette input').value.trim()); renderPalette(); });
$('#palette input').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { palSel = Math.min(palItems.length - 1, palSel + 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPal(palSel); }
  else if (e.key === 'Escape') { $('#palette').classList.remove('on'); input.focus(); }
  const on = $('#palette .pi.on'); if (on) on.scrollIntoView({ block: 'nearest' });
});
$('#palette').onclick = e => { if (e.target.id === 'palette') $('#palette').classList.remove('on'); };
