'use strict';
// ---------- Barre du haut allegee (17/11) : « Modele ▾ » et « ⋯ » sont des menus ; ⟳ n'apparait que s'il y a une mise a jour ----------
for (const pop of document.querySelectorAll('#top .tpop')) {
  pop.firstElementChild.onclick = e => {
    e.stopPropagation();
    const open = !pop.classList.contains('open');
    document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open'));
    pop.classList.toggle('open', open);
  };
}
// un choix dans un menu le ferme (sauf A- / A+ et les listes deroulantes, qu'on regle en plusieurs fois)
document.addEventListener('click', e => {
  const pop = e.target.closest('#top .tpop');
  if (pop && (e.target.closest('.fsrow') || e.target.tagName === 'SELECT')) return;
  if (pop && (pop.id === 'mdlpop' || pop.id === 'modepop')) return; // modepop (23/11) : idem, le verrou se regle dans le menu // menu Modele : reste ouvert quand on choisit (modele, reflexion) ; clic dehors ou Echap = ferme (18/11)
  if (pop && !e.target.closest('.tmenu button')) return;
  if (e.target.closest('#logoutbtn')) return; // 1er clic = demande de confirmation dans le menu, qui reste ouvert (19/11)
  document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open'));
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open')); });
// nom du modele = bouton allume du choix (Opus, Sonnet, ou modele Codex) ; menu cache quand il n'y a pas de choix
function syncTopMenus() {
  const seg = $('#seg'), on = seg.querySelector('button.on'), pop = $('#mdlpop');
  pop.style.display = seg.style.display === 'none' || !seg.children.length ? 'none' : '';
  $('#mdlname').textContent = on ? on.textContent : 'Modele';
  $('#mdlbtn').className = 'tbtn' + (on ? ' ' + on.className.replace(/\bon\b/, '').trim() : '');
}
new MutationObserver(syncTopMenus).observe($('#seg'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
syncTopMenus();
// Recherche des sessions : une loupe par section (11-plus-tard-sessions-mises.js)
// numeros de raccourci des sessions : visibles seulement en tenant Alt (18/11, ligne de session allegee)
addEventListener('keydown', e => { if (e.key === 'Alt') document.body.classList.add('alt-held'); });
addEventListener('keyup', e => { if (e.key === 'Alt') document.body.classList.remove('alt-held'); });
addEventListener('blur', () => document.body.classList.remove('alt-held'));
// boutons des sessions (epingler, plus tard, fermer) : visibles seulement en tenant Maj (18/11)
addEventListener('keydown', e => { if (e.key === 'Shift') document.body.classList.add('shift-held'); });
addEventListener('keyup', e => { if (e.key === 'Shift') document.body.classList.remove('shift-held'); });
addEventListener('blur', () => document.body.classList.remove('shift-held'));
// Deconnexion (19/11) : seulement par le tunnel (desk.example.com). 1er clic = « Confirmer ? » 4 s, 2e clic = sortie Cloudflare Access.
// /cdn-cgi/access/logout efface la session Access de cette appli ; la prochaine ouverture repasse par Google.
if (IS_CLOUD) {
  const b = $('#logoutbtn'), label = b.innerHTML;
  let armed = 0;
  b.style.display = '';
  b.onclick = () => {
    if (armed) { clearTimeout(armed); b.disabled = true; b.textContent = 'Deconnexion...'; location.href = '/cdn-cgi/access/logout'; return; }
    b.textContent = 'Confirmer la deconnexion ?';
    b.classList.add('danger');
    armed = setTimeout(() => { armed = 0; b.innerHTML = label; b.classList.remove('danger'); }, 4000);
  };
}

// ---------- Modeles affiches dans le menu Modele (10/12) : crayon = choisir lesquels on voit ----------
// « je veux choisir les modeles que je vois et en mettre plusieurs » : crayon a cote de « Moteur » ; en mode edition TOUS les modeles
// du fournisseur sont montres (coche = affiche, plus = masque), un clic bascule ; hors edition seuls les affiches restent (le modele de la
// session en cours reste toujours visible). Reglage par navigateur (localStorage kloni.seghidden = identifiants masques : un NOUVEAU modele
// apparait donc tout seul).
(() => {
  const seg = $('#seg'), pop = $('#mdlpop'), hd = pop && pop.querySelector('.mhd'); if (!seg || !hd) return;
  const KEY = 'kloni.seghidden';
  const hiddenSet = () => { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return new Set(Array.isArray(a) ? a : []); } catch (e) { return new Set(); } };
  const save = s => { try { localStorage.setItem(KEY, JSON.stringify([...s])); } catch (e) { /* rien */ } };
  let edit = false;
  const pen = document.createElement('button'); pen.type = 'button'; pen.className = 'segpen'; pen.title = 'Choisir les modèles affichés'; pen.setAttribute('aria-label', 'Choisir les modèles affichés');
  pen.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  hd.appendChild(pen);
  const note = document.createElement('div'); note.className = 'segnote'; note.hidden = true; note.textContent = 'Clique un modèle pour l’afficher (✓) ou le masquer (+). Le crayon referme.';
  hd.after(note);
  function apply() {
    const h = hiddenSet();
    seg.classList.toggle('editing', edit); pen.classList.toggle('on', edit); note.hidden = !edit;
    for (const b of seg.querySelectorAll('button')) {
      const off = h.has(b.dataset.id || '');
      b.classList.toggle('kx-off', off);
      const want = !edit && off && !b.classList.contains('on') ? 'none' : '';
      if (b.style.display !== want) b.style.display = want;
    }
  }
  pen.onclick = e => { e.stopPropagation(); edit = !edit; apply(); };
  // en edition, un clic sur un modele le bascule (et ne lance / ne change rien)
  for (const ev of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick', 'contextmenu', 'click']) seg.addEventListener(ev, e => {
    if (!edit) return;
    const b = e.target.closest('button'); if (!b || !seg.contains(b)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (ev !== 'click') return;
    const h = hiddenSet(), id = b.dataset.id || '';
    if (!id) return;
    if (h.has(id)) h.delete(id);
    else { const shown = [...seg.querySelectorAll('button')].filter(x => !h.has(x.dataset.id || '')).length; if (shown <= 1) { toast('Garde au moins un modèle affiché'); return; } h.add(id); }
    save(h); apply();
  }, true);
  new MutationObserver(apply).observe(seg, { childList: true });
  seg.addEventListener('click', () => setTimeout(apply, 0)); // apres un choix de modele : le nouveau choisi reste visible, l'ancien peut se masquer
  new MutationObserver(() => { if (!pop.classList.contains('open') && edit) { edit = false; apply(); } }).observe(pop, { attributes: true, attributeFilter: ['class'] });
  apply();
})();
