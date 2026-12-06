'use strict';
// ---------- Saisie ----------
$('#installbtn').onclick = async () => { if (!installEv) return; installEv.prompt(); const r = await installEv.userChoice; if (r && r.outcome === 'accepted') toast(APP_NAME + ' installe'); installEv = null; $('#installbtn').style.display = 'none'; };
if (installEv) $('#installbtn').style.display = '';
// Clic n'importe ou dans la zone de saisie (bord, espace au-dessus du texte, entre les boutons) = curseur dans le champ (17/11)
// et aussi dans toute la conversation (17/11 : « le clic dans la fenetre ne met pas le curseur ») : sauf sur un bouton, un lien,
// un lecteur, une image, une carte d'action repliable ou quand on selectionne du texte (copier reste possible)
for (const zone of [$('#composer'), $('#scroll')]) zone.addEventListener('click', e => {
  if (e.target.closest('button, a, input, textarea, select, label, summary, details > *:not(summary) button, [contenteditable], audio, video, img, .tool, .perm, iframe') || !getSelection().isCollapsed) return;
  if ($('#composer').style.display === 'none') return;
  input.focus({ preventScroll: true });
});
