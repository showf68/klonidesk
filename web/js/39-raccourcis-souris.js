'use strict';
// ---------- Raccourcis souris (19/11, l’auteur) ----------
// 1) Clic MOLETTE sur un bouton de lancement (Fable / Opus / Sonnet / modele Codex) = nouvelle session, le presse-papiers
//    (texte ou image) COLLE dans sa saisie, SANS envoyer (on relit, puis Entree ou clic droit).
document.addEventListener('mousedown', e => { if (e.button === 1 && e.target.closest('.lbtn')) e.preventDefault(); }); // pas de defilement auto
document.addEventListener('auxclick', async e => {
  const b = e.button === 1 && e.target.closest('.lbtn'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  // presse-papiers lu AVANT de creer la session (le navigateur exige le geste de l'utilisateur)
  let txt = '', img = null;
  try {
    for (const it of (navigator.clipboard.read ? await navigator.clipboard.read() : [])) {
      const t = it.types.find(x => /^image\/(png|jpeg|gif|webp)$/.test(x)); if (t) { img = new File([await it.getType(t)], 'colle.' + t.split('/')[1], { type: t }); break; }
    }
  } catch (err) { /* lecture des images refusee : on tente le texte */ }
  if (!img) { try { txt = (await navigator.clipboard.readText()) || ''; } catch (err) { return toast('Presse-papiers illisible (autorise l’accès au presse-papiers pour cette page)'); } }
  if (b.dataset.engine) await newCodex(null, b.dataset.model, b.dataset.engine); else await newSessions(b.dataset.p, 1, null, b.dataset.model);
  setTimeout(() => { if (img) addImageFile(img); else if (txt.trim()) insertPaste(txt); input.focus(); }, 350);
}, true);
// 2) Clic DROIT n'importe ou dans la fenetre = appui sur le bouton rond, quel qu'il soit (19/11) : Envoyer, GO ou Fermer.
//    Exceptions : ligne de session (ses 3 boutons), texte selectionne (menu Copier), liens, images, SUPERCHROME,
//    les champs autres que la saisie ; et un GO Store (bouton seulement, 25-reponses-en-un-clic).
document.addEventListener('contextmenu', e => {
  const t = e.target;
  if (t.closest('#open .item, a, img, video, audio, #scview, iframe, #settings') || (t.closest('input, textarea, select') && t !== input)) return;
  if (String(window.getSelection && window.getSelection()).trim()) return;
  if (!cur) return;
  e.preventDefault();
  const b = $('#sendbtn'); if (b && !b.disabled) { b.classList.add('rpress'); setTimeout(() => b.classList.remove('rpress'), 180); } // on voit le bouton s'enfoncer
  sendBtnPress(true);
});
