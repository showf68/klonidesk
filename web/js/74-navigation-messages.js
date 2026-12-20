// 17/12 : petits boutons a cote de la saisie : debut de MON message PRECEDENT / SUIVANT (pas ceux de l'agent) ; au dernier, « suivant » va tout en bas
(function () {
  const box = document.getElementById('box'), mic = document.getElementById('micbtn');
  if (!box || !mic) return;
  const mk = (id, title, d) => { const b = document.createElement('button'); b.id = id; b.type = 'button'; b.className = 'navbtn'; b.title = title; b.setAttribute('aria-label', title);
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; return b; };
  const up = mk('navprev', 'Mon message précédent', 'M6 15l6-6 6 6'), down = mk('navnext', 'Mon message suivant (ou tout en bas)', 'M6 9l6 6 6-6');
  mic.parentNode.insertBefore(up, mic); mic.parentNode.insertBefore(down, mic);
  const items = () => [...conv.querySelectorAll('.msg-user')].filter(x => !x.closest('#agentview') && x.offsetParent !== null);
  const topOf = e => e.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top;
  const go = (e, smooth = true) => { followBottom = false; scrollEl.scrollTo({ top: scrollEl.scrollTop + topOf(e) - 8, behavior: smooth ? 'smooth' : 'auto' }); };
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
  // 17/12 : clic = message precedent/suivant ; clic LONG = on enchaine, un message apres l'autre, tant que c'est maintenu ; Ctrl+clic = tout en haut / tout en bas
  const nextMine = () => { const l = items().filter(e => topOf(e) > 12); return l.length ? l[0] : null; };
  const toBottom = () => { followBottom = true; scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' }); };
  const toTop = async () => { // charge tout le debut de la conversation s'il reste a charger, puis tout en haut
    if (loadingUp) return; loadingUp = true; up.style.opacity = '.5'; followBottom = false;
    try { for (let i = 0; i < 12 && moreBtn(); i++) { const h0 = scrollEl.scrollHeight; moreBtn().click(); for (let t = 0; t < 80; t++) { await new Promise(r => setTimeout(r, 150)); if (!document.querySelector('.morecover') && scrollEl.scrollHeight !== h0) break; } } }
    finally { loadingUp = false; up.style.opacity = ''; }
    scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
  };
  down.onclick = ev => { if (ev && (ev.ctrlKey || ev.metaKey)) return toBottom(); const e = nextMine(); if (e) go(e); else toBottom(); };
  const upClick = up.onclick; up.onclick = ev => { if (ev && (ev.ctrlKey || ev.metaKey)) return toTop(); return upClick(); };
  const hold = (btn, dir) => {
    let timer = 0, rep = 0, ran = false;
    const stop = () => { clearTimeout(timer); clearInterval(rep); rep = 0; };
    const tick = async () => {
      if (dir > 0) { const e = nextMine(); if (e) go(e, false); else { toBottom(); stop(); } }
      else { const e = prevMine(); if (e) go(e, false); else if (moreBtn() && !loadingUp) { stop(); await up.onclick(); } else { scrollEl.scrollTo({ top: 0 }); stop(); } }
    };
    btn.addEventListener('pointerdown', ev => { if (ev.button || ev.ctrlKey || ev.metaKey) return; ran = false; timer = setTimeout(() => { ran = true; tick(); rep = setInterval(tick, 320); }, 350); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(t, stop);
    btn.addEventListener('click', ev => { if (ran) { ev.stopImmediatePropagation(); ev.preventDefault(); ran = false; } }, true);
    btn.addEventListener('contextmenu', ev => ev.preventDefault());
  };
  hold(up, -1); hold(down, 1);
})();
