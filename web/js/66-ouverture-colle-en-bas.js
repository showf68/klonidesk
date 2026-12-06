'use strict';
// ---------- Une session s'ouvre TOUJOURS tout en bas, sur le dernier message (05/12, l’auteur : « ca m'affiche au milieu de l'ecran ») ----------
// Cause : le fil etait descendu UNE fois (a « replay_end », puis a la fin du masquage) ; ensuite la mise en page bougeait encore
// (images, blocs de code, markdown, polices, calque instantane retire) et le bas s'eloignait. Maintenant : pendant les premieres
// secondes apres l'ouverture, chaque changement de taille du fil recolle en bas ; tout geste de l'utilisateur (molette, tactile,
// touches de defilement, clic dans l'ascenseur) arrete immediatement ce collage.
let pinUntil = 0, pinFree = false;
function pinApply() {
  if (pinFree || Date.now() > pinUntil) return;
  scrollEl.scrollTop = scrollEl.scrollHeight;
  const ov = document.getElementById('convsnap'); if (ov && ov.classList.contains('on')) ov.scrollTop = ov.scrollHeight;
}
function pinBottom(ms) { pinUntil = Date.now() + ms; pinFree = false; pinApply(); requestAnimationFrame(pinApply); }
if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(pinApply); ro.observe(conv); ro.observe(scrollEl); }
conv.addEventListener('load', pinApply, true); // image qui finit de charger
const pinStop = () => { pinFree = true; };
scrollEl.addEventListener('wheel', pinStop, { passive: true });
scrollEl.addEventListener('touchstart', pinStop, { passive: true });
scrollEl.addEventListener('keydown', e => { if (/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End| )$/.test(e.key)) pinStop(); });
scrollEl.addEventListener('mousedown', e => { if (e.offsetX >= scrollEl.clientWidth) pinStop(); }); // clic dans l'ascenseur
new MutationObserver(() => { if (!scrollEl.classList.contains('opening')) { pinApply(); requestAnimationFrame(pinApply); } }).observe(scrollEl, { attributes: true, attributeFilter: ['class'] });
const _openSessionPin = openSession;
openSession = function (id, full) {
  const r = _openSessionPin.apply(this, arguments); pinBottom(5000);
  // 05/12 : filet — fil toujours masque 6 s apres l'ouverture (rejeu jamais arrive : flux perdu, serveur fige) => on rouvre le flux au lieu de laisser un ecran vide
  setTimeout(() => { if (cur === id && scrollEl.classList.contains('opening') && typeof esRevive === 'function') esRevive('ouverture sans fin de rejeu apres 6 s'); }, 6000);
  return r;
};
const _onEvPin = onEv;
onEv = function (o) { const r = _onEvPin.apply(this, arguments); if (o && o.type === 'kloni' && o.subtype === 'replay_end') pinBottom(3000); return r; };
