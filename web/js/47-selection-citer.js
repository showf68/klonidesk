'use strict';
// ---------- Selection dans la conversation : « Citer » + la frappe va dans la saisie (22/11, l’auteur) ----------
// « Si je clique dans la conversation le curseur va dans la saisie, mais si je selectionne du texte il n'y est plus » :
//  1) on garde la selection (copier doit rester possible), mais toute FRAPPE (lettre, chiffre, espace, effacement) part dans la
//     saisie : le champ reprend le clavier au premier caractere, rien n'est perdu ;
//  2) « propose de citer » : une petite bulle « ❝ Citer » apparait sur la selection ; un clic met le passage en citation (« > ... »)
//     dans la saisie, curseur a la fin, pret a ecrire la question.
if (!EMBED) {
  const bub = el('div', ''); bub.id = 'quotebtn';
  const qBtn = el('button', 'qb-quote', '❝ Citer'); qBtn.type = 'button'; qBtn.title = 'Citer ce passage dans le message';
  const sBtn = el('button', 'qb-side', '◫ /side'); sBtn.type = 'button'; sBtn.title = 'Poser une question sur ce passage dans le Side Chat (sans toucher à la session)';
  const cBtn = el('button', 'qb-copy', '⧉ Copier'); cBtn.type = 'button'; cBtn.title = 'Copier le texte sélectionné';
  bub.append(qBtn, sBtn, cBtn);
  document.body.appendChild(bub);
  const hide = () => bub.classList.remove('on');
  const selInConv = () => {
    const s = getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return null;
    const r = s.getRangeAt(0), n = r.commonAncestorContainer;
    if (!conv.contains(n.nodeType === 1 ? n : n.parentNode)) return null;
    const t = s.toString().trim(); return t ? { r, t } : null;
  };
  // 22/11 v2 (« si je double-clique une ligne, la saisie perd le curseur ») : la selection est GARDEE et DESSINEE (API CSS
  // Highlight : le surlignage reste visible), puis le curseur revient dans la saisie. Ctrl+C copie toujours le passage,
  // « Citer » le reprend, « Copier » le copie en 1 clic ; un nouveau clic dans la conversation l'efface.
  let held = null; // { r: Range, t: texte }
  const HL = typeof Highlight !== 'undefined' && CSS.highlights;
  const drop = () => { held = null; if (HL) CSS.highlights.delete('kloni-sel'); hide(); };
  scrollEl.addEventListener('mousedown', e => { if (!bub.contains(e.target)) drop(); });
  scrollEl.addEventListener('mouseup', () => setTimeout(() => {
    const x = selInConv(); if (!x || $('#composer').style.display === 'none') { if (!held) hide(); return; }
    const b = x.r.getBoundingClientRect();
    bub.style.left = Math.max(8, Math.min(innerWidth - 240, b.left + b.width / 2 - 110)) + 'px';
    bub.style.top = Math.max(8, b.top - 40) + 'px';
    bub.classList.add('on');
    if (!HL) return; // navigateur sans surlignage durable : on garde l'ancien comportement (la frappe part dans la saisie)
    held = { r: x.r.cloneRange(), t: x.t };
    CSS.highlights.set('kloni-sel', new Highlight(held.r));
    const end = input.value.length; input.focus({ preventScroll: true }); input.setSelectionRange(end, end);
  }, 10));
  // Ctrl+C dans la saisie vide de selection = le passage garde
  document.addEventListener('copy', e => {
    if (!held || document.activeElement !== input || input.selectionStart !== input.selectionEnd) return;
    e.clipboardData.setData('text/plain', held.t); e.preventDefault(); toast('Passage copié');
  });
  bub.addEventListener('mousedown', e => e.preventDefault()); // ne pas perdre la selection en cliquant la bulle
  qBtn.onclick = () => {
    const x = held || selInConv(); drop(); if (!x) return;
    const q = x.t.split(/\r?\n/).map(l => '> ' + l).join('\n') + '\n\n';
    input.value = (input.value.trim() ? input.value.replace(/\s*$/, '') + '\n\n' : '') + q;
    getSelection().removeAllRanges();
    autosize(); input.focus(); input.setSelectionRange(input.value.length, input.value.length);
    if (typeof draftDirty !== 'undefined') { draftDirty = true; saveDraft(); }
  };
  sBtn.onclick = () => {
    const x = held || selInConv(); drop(); if (!x) return;
    getSelection().removeAllRanges();
    openSideChat({ quote: x.t });
  };
  cBtn.onclick = () => {
    const x = held || selInConv(); drop(); if (!x) return;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(x.t).catch(() => {});
    else { const ta = document.createElement('textarea'); ta.value = x.t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); }
    getSelection().removeAllRanges();
    toast('Passage copié');
  };
  document.addEventListener('selectionchange', () => { if (bub.classList.contains('on') && !held && !selInConv()) hide(); });
  scrollEl.addEventListener('scroll', () => { if (!held) hide(); else bub.classList.remove('on'); }, { passive: true });
  // 1) la frappe va dans la saisie meme quand une selection est active dans la conversation
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (bub.classList.contains('on') || held)) { drop(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return; // Ctrl+C, raccourcis : inchanges
    const a = document.activeElement;
    if (a && (a === input || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
    // SUPERCHROME (23/11) : son cadre recoit la frappe pour la page distante ; sans cette sortie, la 1re lettre
    // partait dans SUPERCHROME et toutes les suivantes dans la saisie de KloniDesk.
    if (a && a.closest && a.closest('#scview')) return;
    if ($('#composer').style.display === 'none' || document.querySelector('#fviewer, #pinmodal .pini:focus')) return;
    if (e.key.length !== 1 && e.key !== 'Backspace') return;
    hide(); input.focus({ preventScroll: true }); // le caractere tape part dans le champ (le focus change avant la saisie)
  }, true);
}
