'use strict';
// ---------- Changer de session sans voir tout le texte defiler (22/11, l’auteur : « c'est moche ») ----------
// Le serveur rejoue l'historique de la session evenement par evenement ; la page le dessinait EN DIRECT puis descendait en bas
// a « replay_end » : on voyait toute la conversation defiler. Maintenant la conversation reste INVISIBLE (la mise en page et le
// defilement continuent derriere) pendant le rejeu, puis apparait d'un coup, deja en bas. Garde-fou : 20 s au plus (29/11).
// Une session vide (nouvelle) n'a rien a rejouer : pas de masquage.
let openHideT = 0;
function holdScroll(on) {
  scrollEl.classList.toggle('opening', !!on);
  clearTimeout(openHideT);
  if (on) openHideT = setTimeout(() => holdScroll(false), 20000); // 29/11 : 4 s -> 20 s (« ca affiche le haut et ca se remplit petit a petit, ca me rend fou ») ; pendant l'attente : « Chargement… » (53-ouverture-instantanee.js)
}
const _openSessionHold = openSession;
openSession = function (id, full) {
  const s = typeof sessions !== 'undefined' && sessions.find(x => x.id === id);
  holdScroll(!(s && s.empty));
  return _openSessionHold.apply(this, arguments);
};
const _onEvHold = onEv;
onEv = function (o) {
  const r = _onEvHold.apply(this, arguments);
  if (o && o.type === 'kloni' && o.subtype === 'replay_end' && scrollEl.classList.contains('opening')) {
    scrollEl.scrollTop = scrollEl.scrollHeight;
    requestAnimationFrame(() => { scrollEl.scrollTop = scrollEl.scrollHeight; holdScroll(false); });
  }
  return r;
};
