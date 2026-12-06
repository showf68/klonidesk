'use strict';
// ---------- Taille du texte de la conversation, retenue dans ce navigateur ----------
// Barre v2 (23/11) : un seul controle « − A 100 % + » (clic sur le milieu = 100 %), le pourcentage reste visible.
// En cote a cote, chaque moitie a SA taille (le cadre de droite la retient sous sa propre cle, 23/11 soir).
const ZOOM_KEY = EMBED ? 'kloni.zoom.r' : 'kloni.zoom';
let chatZoom = 1;
try { chatZoom = Number(localStorage.getItem(ZOOM_KEY)) || 1; } catch (e) { /* defaut */ }
function setChatZoom(z) {
  chatZoom = Math.round(Math.min(1.8, Math.max(0.7, z)) * 10) / 10;
  document.documentElement.style.setProperty('--chat-zoom', chatZoom);
  const pct = $('#fspct'); if (pct) pct.textContent = Math.round(chatZoom * 100) + ' %';
  const mi = $('#fsminus'), pl = $('#fsplus'); if (mi) mi.disabled = chatZoom <= 0.7; if (pl) pl.disabled = chatZoom >= 1.8;
  const fv = $('#fsval'); if (fv) fv.classList.toggle('changed', chatZoom !== 1);
  try { localStorage.setItem(ZOOM_KEY, chatZoom); } catch (e) { /* rien */ }
}
setChatZoom(chatZoom);
$('#fsminus').onclick = () => setChatZoom(chatZoom - 0.1);
$('#fsplus').onclick = () => setChatZoom(chatZoom + 0.1);
$('#fsval').onclick = () => setChatZoom(1);
