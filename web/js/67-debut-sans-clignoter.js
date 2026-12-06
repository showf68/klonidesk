'use strict';
// ---------- « Afficher le debut de la conversation » sans tout recharger a l'ecran (05/12, l’auteur : « ca clignote et recharge tout, je veux que ca laisse ce qu'il y a et rajoute les autres ») ----------
// Avant : openSession(cur, true) = fil vide, « Chargement… », tout redessine, retour en bas. Maintenant : une COPIE figee du fil reste a l'ecran
// pendant que le fil complet se reconstruit derriere (meme flux, meme session, brouillon et pieces jointes intacts) ; a la fin du rejeu la copie
// disparait et le fil reste exactement au meme endroit (ancre = distance au bas inchangee : les anciens messages s'ajoutent AU-DESSUS).
let moreCover = null, moreAnchor = null, moreT = 0;
function moreDone() { clearTimeout(moreT); moreAnchor = null; if (moreCover) { moreCover.remove(); moreCover = null; } }
function loadEarlier() {
  if (!cur || moreCover) return;
  const host = scrollEl.parentNode; if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const r = scrollEl.getBoundingClientRect(), p = host.getBoundingClientRect(), cs = getComputedStyle(scrollEl);
  const cover = document.createElement('div'); cover.className = 'morecover';
  Object.assign(cover.style, { position: 'absolute', top: (r.top - p.top) + 'px', left: (r.left - p.left) + 'px', width: r.width + 'px', height: r.height + 'px', overflow: 'hidden', zIndex: 5, background: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : getComputedStyle(host).backgroundColor });
  const copy = conv.cloneNode(true); copy.querySelectorAll('button.more').forEach(b => { b.textContent = 'Chargement…'; });
  cover.appendChild(copy); host.appendChild(cover); cover.scrollTop = scrollEl.scrollTop; moreCover = cover;
  moreAnchor = scrollEl.scrollHeight - scrollEl.scrollTop;   // distance au bas a conserver
  if (typeof pinStop === 'function') pinStop();               // 66 : plus de collage en bas
  moreT = setTimeout(moreDone, 12000);                        // garde-fou : la copie ne reste jamais plus de 12 s
  esOpen(cur, true);                                          // meme session, flux complet : le fil se redessine derriere la copie
}
const _onEvMore = onEv;
onEv = function (o) {
  const r = _onEvMore.apply(this, arguments);
  if (moreCover && o && o.type === 'kloni' && o.subtype === 'replay_end') {
    const a = moreAnchor; if (typeof pinUntil !== 'undefined') pinUntil = 0; // 66 : le collage en bas du rejeu ne doit pas reprendre la main
    const fix = () => { if (a !== null) scrollEl.scrollTop = Math.max(0, scrollEl.scrollHeight - a); };
    fix(); requestAnimationFrame(() => { fix(); requestAnimationFrame(() => { fix(); moreDone(); }); });
  }
  return r;
};
