'use strict';
// ---------- Ordre MANUEL des sessions et epinglees, PARTAGES page / appli (22/11, l’auteur : « le meme ordre que sur KloniDesk PC,
// et pouvoir reorganiser dans l'appli comme sur le PC ») ----------
// Avant : localStorage du navigateur (kloni.order, kloni.pins) => l'appli ne le voyait pas. Maintenant dans les reglages du serveur.
// Cle d'une session = son identifiant de conversation Claude (claudeSession) sinon son id KloniDesk (comme pinKey de la page).
// Regle de tri (page ET appli) : epinglees d'abord ; puis les sessions absentes de l'ordre (nouvelles) EN HAUT, de la plus recente a la
// plus ancienne ; puis l'ordre manuel.
const KEY_RE = /^[\w{}-]{4,80}$/;
function orderView() { return { order: Array.isArray(SETTINGS.sessOrder) ? SETTINGS.sessOrder : [], pins: Array.isArray(SETTINGS.sessPins) ? SETTINGS.sessPins : [], at: SETTINGS.sessOrderAt || 0 }; }
function orderSet(b) {
  if (Array.isArray(b.order)) SETTINGS.sessOrder = [...new Set(b.order.filter(k => typeof k === 'string' && KEY_RE.test(k)))].slice(-400);
  if (Array.isArray(b.pins)) SETTINGS.sessPins = [...new Set(b.pins.filter(k => typeof k === 'string' && KEY_RE.test(k)))].slice(-200);
  SETTINGS.sessOrderAt = Date.now(); saveSettings();
  return orderView();
}
