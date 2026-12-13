'use strict';
// ---------- Bouton Recharger : rouge quand le code a change (page sur le disque, ou serveur a relancer) ----------
// version de la page servie (ecrite par le serveur dans <meta name="kloni-ver">)
const PAGE_VER = (document.querySelector('meta[name="kloni-ver"]') || {}).content || '__PAGE_VER__';
let reloadNeed = { page: false, server: false }, lastVer = {};
async function checkVersion() {
  try {
    const v = await api('/api/version');
    lastVer = v;
    reloadNeed = { page: v.page !== PAGE_VER && PAGE_VER !== '__PAGE' + '_VER__', server: v.server !== v.serverDisk };
    const b = $('#reloadbtn'), on = reloadNeed.page || reloadNeed.server;
    b.classList.toggle('need', on);
    b.title = on ? 'Nouvelle version' + (reloadNeed.server ? ' du serveur (relance a chaud, puis la page se recharge)' : ' de la page') + ' : cliquer pour recharger' : 'Recharger KloniDesk (a jour)';
    // 29/11 : l’auteur gardait des heures une page ANCIENNE (toutes les corrections du jour invisibles chez lui). Nouvelle page
    // seule (serveur inchange) : rechargement AUTOMATIQUE des que personne ne tape depuis 20 s (onglet cache : tout de suite),
    // brouillon garde (saveDraft), jamais avec des images pretes ou une fenetre de saisie ouverte.
    if (reloadNeed.page && !reloadNeed.server && !reloading) autoReload();
  } catch (e) { /* hors ligne */ }
}
let lastInputAt = Date.now();
['keydown', 'pointerdown', 'input'].forEach(k => addEventListener(k, () => { lastInputAt = Date.now(); }, true));
function autoReload() {
  const busy = (typeof atts !== 'undefined' && atts.length) || document.querySelector('.pinmodal, #pinbox.on, .permcard:focus-within') || (document.activeElement === input && input.value.trim() && Date.now() - lastInputAt < 120000);
  if (busy) return;
  try { if (Date.now() - Number(sessionStorage.getItem('kloni.autoreload') || 0) < 120000) return; } catch (e) { /* sans stockage */ } // jamais en boucle
  if (!document.hidden && Date.now() - lastInputAt < 20000) { setTimeout(checkVersion, 21000); return; }
  reloading = true; saveDraft(); try { sessionStorage.setItem('kloni.autoreload', String(Date.now())); } catch (e) { /* sans stockage */ }
  location.reload();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
// Rechargement : on VOIT ce qui se passe. Bouton grise + roue, bandeau en haut qui dit l'etape :
// « en attente de N session(s) » (avec « Maintenant »), « redemarrage du serveur », « rechargement de la page ».
let reloading = false, reloadTimer = null, reloadGen = 0;
function rlBanner(html, spin) {
  let b = $('#rlbanner'); if (!b) { b = el('div', ''); b.id = 'rlbanner'; document.body.appendChild(b); }
  b.innerHTML = (spin ? '<span class="rlspin"></span>' : '') + '<span>' + html + '</span>'; b.classList.add('on');
  return b;
}
function rlCloseBtn(b, onClose) {
  const x = el('button', 'rlcancel', '×'); x.type = 'button';
  x.title = onClose ? 'Fermer' : 'Annuler la relance'; x.setAttribute('aria-label', x.title);
  x.onclick = onClose || (() => cancelReload());
  b.appendChild(x);
  return x;
}
function rlDismiss() {
  ++reloadGen; clearTimeout(reloadTimer); reloadTimer = null;
  reloading = false; reloadServer.late = false;
  const btn = $('#reloadbtn'); if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
  const b = $('#rlbanner'); if (b) b.classList.remove('on');
}
async function cancelReload() {
  rlDismiss();
  try { await api('/api/reload-server', { cancel: true }); } catch (e) { /* deja arrete */ }
  if (typeof toast === 'function') toast('Relance annulee');
}
async function reloadServer(force) {
  const btn = $('#reloadbtn'), gen = ++reloadGen;
  clearTimeout(reloadTimer); reloadTimer = null;
  reloading = true; reloadServer.late = false;
  btn.disabled = true; btn.classList.add('busy');
  // 08/12 : lire l'etat/PID AVANT /api/reload-server (la relance a chaud va en ~1 s : lire apres donnait deja le NOUVEAU PID => attente infinie)
  const pre = await api('/api/version').catch(() => lastVer || {});
  if (gen !== reloadGen) return;
  if (!force && pre.server && pre.server === pre.serverDisk) {
    saveDraft();
    rlBanner('Serveur deja a jour : rechargement de la page…', true);
    setTimeout(() => location.reload(), 250);
    return;
  }
  let r = {}; try { r = await api('/api/reload-server', force ? { force: true } : {}); } catch (e) { /* deja en train de redemarrer */ }
  if (gen !== reloadGen) return;
  if (r.busy && !force) {
    const b = rlBanner('Relance de KloniDesk des que <b>' + r.busy + ' session' + (r.busy > 1 ? 's' : '') + '</b> auront fini leur tour…', true);
    const now = el('button', 'rlnow', 'Relancer maintenant'); now.title = 'Coupe le tour en cours (la conversation reste, ecrivez « continue » ensuite)';
    now.onclick = () => { now.disabled = true; reloadServer(true); };
    b.appendChild(now);
    rlCloseBtn(b);
  } else {
    const b = rlBanner('Redemarrage du serveur KloniDesk…', true);
    rlCloseBtn(b);
  }
  // 29/11 : api() reessaie en silence pendant la coupure (1+2+4 s) => `down` restait faux et, sans changement de version,
  // la page attendait pour toujours (ligne qui tourne). Le numero de processus change a chaque relance : c'est lui qui tranche.
  const t0 = Date.now(), v0 = r.server || pre.server || lastVer.server, pid0 = r.pid || pre.pid || lastVer.pid;
  let down = false;
  const wait = async () => { // le serveur revient avec le meme jeton : on recharge des qu'il repond avec le nouveau code
    if (gen !== reloadGen) return;
    try {
      const v = await api('/api/version');
      if (gen !== reloadGen) return;
      if (v.server !== v0 || down || (pid0 && v.pid && v.pid !== pid0)) {
        saveDraft();
        if (input.value.trim()) { const b = rlBanner('Serveur relance. Votre texte en cours est garde.', false); const go = el('button', 'rlnow', 'Recharger la page'); go.onclick = () => { saveDraft(); location.reload(); }; b.appendChild(go); rlCloseBtn(b, () => { rlDismiss(); checkVersion(); }); return; }
        rlBanner('Serveur relance : rechargement de la page…', true); setTimeout(() => location.reload(), 400); return;
      } // revenu (nouvelle version, ou meme version apres une coupure)
      if (down) rlCloseBtn(rlBanner('Redemarrage du serveur KloniDesk…', true));
      else if (r.busy && !force && typeof sessions !== 'undefined' && Array.isArray(sessions)) {
        const curBusy = sessions.filter(s => s.status === 'working' && s.engine === 'codex' && !s.agy && !s.opencode).length;
        const bEl = $('#rlbanner');
        if (bEl && bEl.classList.contains('on')) {
          const sp = bEl.querySelector('span:not(.rlspin)');
          if (sp && curBusy > 0) sp.innerHTML = 'Relance de KloniDesk des que <b>' + curBusy + ' session' + (curBusy > 1 ? 's' : '') + '</b> auront fini leur tour…';
          else if (sp && curBusy === 0) sp.textContent = 'Redemarrage du serveur KloniDesk…';
        }
      }
    } catch (e) { if (gen !== reloadGen) return; down = true; rlCloseBtn(rlBanner('Redemarrage du serveur KloniDesk… (il revient dans quelques secondes)', true)); }
    if (gen !== reloadGen) return;
    if ((!r.busy || force) && Date.now() - t0 > 60000 && !reloadServer.late) { // filet : jamais une ligne qui tourne sans rien dire
      reloadServer.late = true;
      const b = rlBanner('La relance prend plus longtemps que prevu.', false); const go = el('button', 'rlnow', 'Recharger la page'); go.onclick = () => { saveDraft(); location.reload(); }; b.appendChild(go); rlCloseBtn(b);
    }
    if (Date.now() - t0 < 2 * 3600e3) reloadTimer = setTimeout(wait, 1500);
  };
  reloadTimer = setTimeout(wait, 1500);
}
$('#reloadbtn').onclick = () => {
  if (reloading) return; // deja en cours : le bandeau dit ou on en est
  if (reloadNeed.server) reloadServer(false);
  else { $('#reloadbtn').classList.add('busy'); rlBanner('Rechargement de la page…', true); location.reload(); }
};
setInterval(checkVersion, 60000); setTimeout(checkVersion, 4000);
