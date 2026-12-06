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
