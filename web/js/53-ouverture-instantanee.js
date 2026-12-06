'use strict';
// ---------- Changement de session instantane (29/11, « go tout ») ----------
// Mesure du 29/11 : changer de session = 0,4 a 2 s d'ecran vide (45-ouverture-sans-defilement.js cache le fil pendant que le
// serveur rejoue l'historique). Les 5 dernieres sessions quittees gardent leur fil DEJA DESSINE (noeuds deplaces, pas copies) ;
// y revenir l'affiche aussitot dans un calque par-dessus, pendant que la version fraiche se construit derriere ; le calque
// disparait des que le vrai fil est pret (fin du masquage). Rien d'autre ne change : le vrai fil reste la seule source.
if (!EMBED) {
  const SNAP_MAX = 12, /* 05/12 : 5 -> 12 sessions gardees DEJA dessinees (bascule instantanee pour la plupart de tes sessions) */ snaps = new Map();
  const ov = el('div', ''); ov.id = 'convsnap'; const inner = el('div', 'convsnapin'); ov.appendChild(inner);
  const host = scrollEl.parentNode; host.insertBefore(ov, scrollEl.nextSibling);
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  let showing = '';
  const hide = () => { if (!showing) return; showing = ''; ov.classList.remove('on'); inner.replaceChildren(); };
  const place = () => {
    const r = scrollEl.getBoundingClientRect(), p = host.getBoundingClientRect(), cs = getComputedStyle(scrollEl);
    Object.assign(ov.style, { top: (r.top - p.top) + 'px', left: (r.left - p.left) + 'px', width: r.width + 'px', height: r.height + 'px', background: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : getComputedStyle(host).backgroundColor });
  };
  // le vrai fil est pret (classe « opening » retiree par 45-ouverture-sans-defilement.js, garde-fou 4 s compris) => calque retire
  new MutationObserver(() => { if (showing && !scrollEl.classList.contains('opening')) hide(); }).observe(scrollEl, { attributes: true, attributeFilter: ['class'] });
  const _openSnap = openSession;
  openSession = function (id, full) {
    const prev = cur;
    if (prev && prev !== id && conv.childElementCount > 0) {
      const f = document.createDocumentFragment(); while (conv.firstChild) f.appendChild(conv.firstChild);
      snaps.delete(prev); snaps.set(prev, f); while (snaps.size > SNAP_MAX) snaps.delete(snaps.keys().next().value);
    }
    hide();
    const r = _openSnap.apply(this, arguments);
    const f = !full && snaps.get(id);
    if (f && scrollEl.classList.contains('opening')) { snaps.delete(id); place(); inner.replaceChildren(f); showing = id; ov.classList.remove('loading'); ov.classList.add('on'); ov.scrollTop = ov.scrollHeight; }
    // jamais vue : « Chargement… » au lieu d'un ecran vide (et jamais la conversation qui se remplit depuis le haut)
    else if (scrollEl.classList.contains('opening')) { place(); inner.replaceChildren(el('div', 'snapload', 'Chargement de la conversation…')); showing = id; ov.classList.add('on', 'loading'); }
    return r;
  };
  window.kSnapInfo = () => ({ cached: [...snaps.keys()], showing });
}
