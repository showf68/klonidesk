// 17/12 : petits boutons a cote de la saisie : debut du message PRECEDENT / SUIVANT (utilisateur ou Claude) ; au dernier, « suivant » va tout en bas
(function () {
  const box = document.getElementById('box'), mic = document.getElementById('micbtn');
  if (!box || !mic) return;
  const mk = (id, title, d) => { const b = document.createElement('button'); b.id = id; b.type = 'button'; b.className = 'navbtn'; b.title = title; b.setAttribute('aria-label', title);
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; return b; };
  const up = mk('navprev', 'Début du message précédent', 'M6 15l6-6 6 6'), down = mk('navnext', 'Début du message suivant (ou tout en bas)', 'M6 9l6 6 6-6');
  box.insertBefore(up, mic); box.insertBefore(down, mic);
  const items = () => [...conv.querySelectorAll('.msg-user, .ai-wrap')].filter(x => !x.closest('#agentview') && x.offsetParent !== null);
  const topOf = e => e.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top;
  const go = (e) => { followBottom = false; scrollEl.scrollTo({ top: scrollEl.scrollTop + topOf(e) - 8, behavior: 'smooth' }); };
  up.onclick = () => { const l = items().filter(e => topOf(e) < -12); if (l.length) go(l[l.length - 1]); else scrollEl.scrollTo({ top: 0, behavior: 'smooth' }); };
  down.onclick = () => { const l = items().filter(e => topOf(e) > 12); if (l.length) go(l[0]); else { followBottom = true; scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' }); } };
})();
