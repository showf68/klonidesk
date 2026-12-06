'use strict';
// ---------- Telephone : tiroirs (sessions a gauche, infos a droite), appli installable, notifications ----------
const isPhone = () => matchMedia('(max-width: 820px)').matches;
const scrim = el('div', ''); scrim.id = 'scrim'; document.body.appendChild(scrim);
function drawers(side, info) { document.body.classList.toggle('side-open', !!side); document.body.classList.toggle('info-open', !!info); if (info) renderInfoPhone(); }
// sur telephone, le panneau d'infos n'est pas « a cote » : on le remplit quand on l'ouvre
function renderInfoPhone() {
  renderInfo();
  // le choix du modele n'a pas sa place dans la barre du haut du telephone : il est ici, en tete du tiroir
  const segBtns = [...$('#seg').querySelectorAll('button')]; if (!segBtns.length) return;
  const sec = el('section', 'phmodel'); sec.innerHTML = '<h5>Modèle</h5><div class="seg"></div>';
  for (const b of segBtns) { const c = b.cloneNode(true); c.onclick = () => { b.click(); setTimeout(renderInfoPhone, 400); }; sec.lastChild.appendChild(c); }
  const ih = $('#info .ih'); if (ih) ih.after(sec);
}
scrim.onclick = () => drawers(false, false);
const sideClick = $('#sidebtn').onclick, infoClick = $('#infobtn').onclick;
$('#sidebtn').onclick = e => { if (isPhone()) drawers(!document.body.classList.contains('side-open'), false); else sideClick(e); };
$('#infobtn').onclick = e => { if (isPhone()) drawers(false, !document.body.classList.contains('info-open')); else infoClick(e); };
// choisir une session (ou en lancer une) ferme le tiroir
$('#side').addEventListener('click', e => { if (isPhone() && e.target.closest('.item, .lbtn, .abtn') && !e.target.closest('.x, .lt, .pin, .rea, .suggest')) setTimeout(() => drawers(false, false), 50); });
// glisser du bord gauche vers la droite = ouvrir les sessions ; glisser un tiroir vers son bord = le fermer
let tx0 = null, ty0 = 0;
addEventListener('touchstart', e => { const t = e.touches[0]; tx0 = t.clientX; ty0 = t.clientY; }, { passive: true });
addEventListener('touchend', e => {
  if (tx0 === null || !isPhone()) return;
  const t = e.changedTouches[0], dx = t.clientX - tx0, dy = Math.abs(t.clientY - ty0);
  if (dy < 60 && Math.abs(dx) > 70) {
    if (dx > 0 && tx0 < 30 && !document.body.classList.contains('info-open')) drawers(true, false);
    else if (dx < 0 && document.body.classList.contains('side-open')) drawers(false, false);
    else if (dx > 0 && document.body.classList.contains('info-open')) drawers(false, false);
  }
  tx0 = null;
}, { passive: true });
addEventListener('resize', () => { if (!isPhone()) drawers(false, false); phonePlaceholder(); });
// saisie : texte d'aide court sur telephone
const longPh = input.placeholder;
function phonePlaceholder() { input.placeholder = isPhone() ? 'Écrire à ' + aiName() + '…' : longPh.replace(/Claude/, aiName()); } // 19/11 : Codex aussi
phonePlaceholder();
// Appli installee : petit service worker (exige par Chrome pour l'installation et pour les notifications)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* navigateur sans service worker */ });
// Notifications (Web Push) : s'abonner sur CET appareil ; le serveur previent quand une session t'attend ou a fini
const b64ToBytes = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function pushState() {
  const st0 = $('#pushstate'); if (!st0) return;
  if (!('PushManager' in window)) { st0.textContent = 'Ce navigateur ne sait pas recevoir de notifications'; return; }
  const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
  st0.textContent = sub ? 'Active sur cet appareil' : Notification.permission === 'denied' ? 'Bloque dans le navigateur (cadenas a gauche de l’adresse > Notifications)' : 'Pas encore active sur cet appareil';
}
$('#pushon').onclick = async () => {
  try {
    if (await Notification.requestPermission() !== 'granted') { toast('Notifications refusees par le navigateur'); return pushState(); }
    const reg = await navigator.serviceWorker.ready, k = await api('/api/push/key');
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(k.key) });
    const r = await api('/api/push/sub', { sub: sub.toJSON() });
    toast(r.ok ? 'Notifications activees sur cet appareil' : 'Echec : ' + (r.error || '?'));
  } catch (e) { toast('Notifications impossibles : ' + e.message); }
  pushState();
};
$('#pushtest').onclick = async () => { const r = await api('/api/push/test', {}); toast(r.subs ? 'Notification envoyee (' + r.subs + ' appareil(s))' : 'Aucun appareil active'); };
$('#pushoff').onclick = async () => { const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription(); if (sub) { await api('/api/push/unsub', { endpoint: sub.endpoint }); await sub.unsubscribe(); } toast('Notifications coupees sur cet appareil'); pushState(); };
$('#gearbtn').addEventListener('click', () => setTimeout(pushState, 100));
// clic sur une notification : la page ouvre la session concernee
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { const id = e.data && e.data.id; if (e.data && e.data.kloni === 'open' && id && sessions.some(s => s.id === id)) openSession(id); });

// Appli Android : appareils connectes (jeton d'appareil), retrait = l'appli redemande la connexion Google
async function appDevs() {
  const box = $('#appdevbtns'), lbl = $('#appdevs'); if (!box) return;
  const list = await api('/api/app/devices');
  box.innerHTML = '';
  if (!Array.isArray(list) || !list.length) { lbl.textContent = 'Aucun téléphone connecte a l’appli'; return; }
  lbl.textContent = list.map(d => d.name + ' (vu ' + new Date(d.seen).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) + ')').join(' · ');
  for (const d of list) { const b = el('button', '', 'Retirer ' + esc(d.name)); b.onclick = async () => { await api('/api/app/devices', { op: 'revoke', id: d.id }); toast('Appareil retire'); appDevs(); }; box.appendChild(b); }
}
$('#gearbtn').addEventListener('click', () => setTimeout(appDevs, 120));
