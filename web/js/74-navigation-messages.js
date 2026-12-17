// 17/12 : petits boutons a cote de la saisie : debut de MON message PRECEDENT / SUIVANT (pas ceux de l'agent) ; au dernier, « suivant » va tout en bas
(function () {
  const box = document.getElementById('box'), mic = document.getElementById('micbtn');
  if (!box || !mic) return;
  const mk = (id, title, d) => { const b = document.createElement('button'); b.id = id; b.type = 'button'; b.className = 'navbtn'; b.title = title; b.setAttribute('aria-label', title);
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; return b; };
  const up = mk('navprev', 'Mon message précédent', 'M6 15l6-6 6 6'), down = mk('navnext', 'Mon message suivant (ou tout en bas)', 'M6 9l6 6 6-6');
  box.insertBefore(up, mic); box.insertBefore(down, mic);
  const items = () => [...conv.querySelectorAll('.msg-user')].filter(x => !x.closest('#agentview') && x.offsetParent !== null);
  const topOf = e => e.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top;
  const go = (e) => { followBottom = false; scrollEl.scrollTo({ top: scrollEl.scrollTop + topOf(e) - 8, behavior: 'smooth' }); };
  // plus de message precedent charge : s'il reste un debut de conversation a charger, le bouton le charge LUI-MEME puis monte
  const moreBtn = () => conv.querySelector('button.more');
  let loadingUp = false;
  const prevMine = () => { const l = items().filter(e => topOf(e) < -12); return l.length ? l[l.length - 1] : null; };
  up.onclick = async () => {
    if (loadingUp) return;
    let e = prevMine();
    if (!e && moreBtn()) {
      loadingUp = true; up.style.opacity = '.5';
      try {
        for (let i = 0; i < 4 && !e && moreBtn(); i++) {
          const n0 = items().length, h0 = scrollEl.scrollHeight;
          moreBtn().click();
          for (let t = 0; t < 80; t++) { await new Promise(r => setTimeout(r, 150)); if (!document.querySelector('.morecover') && (scrollEl.scrollHeight !== h0 || items().length !== n0)) break; }
          e = prevMine();
        }
      } finally { loadingUp = false; up.style.opacity = ''; }
    }
    if (e) go(e); else scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
  };
  down.onclick = () => { const l = items().filter(e => topOf(e) > 12); if (l.length) go(l[0]); else { followBottom = true; scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' }); } };

  // 17/12 : clic LONG (0,35 s) = defilement continu tant que le bouton est maintenu (haut ou bas) ; relacher = stop ; pas de saut de message apres
  const hold = (btn, dir) => {
    let timer = 0, raf = 0, ran = false, lastLoad = 0;
    const stop = () => { clearTimeout(timer); cancelAnimationFrame(raf); raf = 0; };
    const step = () => {
      scrollEl.scrollTop += dir * 22;
      if (dir < 0) { followBottom = false; if (scrollEl.scrollTop <= 2 && moreBtn() && Date.now() - lastLoad > 1500) { lastLoad = Date.now(); moreBtn().click(); } }
      else if (distBottom() < 4) followBottom = true;
      raf = requestAnimationFrame(step);
    };
    btn.addEventListener('pointerdown', ev => { if (ev.button) return; ran = false; timer = setTimeout(() => { ran = true; if (dir > 0) followBottom = false; step(); }, 350); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(t, stop);
    btn.addEventListener('click', ev => { if (ran) { ev.stopImmediatePropagation(); ev.preventDefault(); ran = false; } }, true);
    btn.addEventListener('contextmenu', ev => ev.preventDefault());
  };
  hold(up, -1); hold(down, 1);
})();
