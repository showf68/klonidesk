'use strict';
// ---------- Comptes Google (abonnement AI Plus / Pro / Ultra, Antigravity CLI) : memes cartes et jauges rondes que Claude / Codex ----------
// Serveur : src/44-comptes-google.js. Deux jauges par compte : Gemini, et Claude + GPT (quota separe chez Google).
// Pas de « Utiliser ce compte » : aucune session KloniDesk ne tourne sur Google, c'est un suivi de quota (et un lien d'ajout).
// quota vide sans heure de retour (champ absent chez Google) : on le dit, sinon la jauge pleine reste muette
function ggSub(w) { return w && w.pct >= 100 && !w.resetsAt ? 'épuisé' : undefined; }
function ggRings(n, f) { return '<div class="gf g' + n.slice(0, 2).toLowerCase() + '"><i class="gfl">' + esc(n) + '</i><div class="rr">' + accRing(n + ' 5 h', f && f.h5, ggSub(f && f.h5), 0, 0, '5 h') + (!f || f.d7 ? accRing(n + ' 7 j', f && f.d7, ggSub(f && f.d7), 0, 0, '7 j') : '') + '</div></div>'; }
function ggHtml(g) {
  if (!g || !g.available) return '';
  const hasList = Array.isArray(g.list) && g.list.length > 0;
  const hasDisc = Array.isArray(g.discover) && g.discover.length > 0;
  if (!hasList && !hasDisc) return '';
  let h = '';
  if (hasList) {
    h += accFam('Gemini', 'google', '<button class="grefresh" title="Mesurer le quota maintenant">&#8635;</button>');
    for (const a of g.list) {
      const fr = !!a.frozen;
      h += '<div class="acc gx' + (a.on ? ' on' : '') + (fr ? ' frozen' : '') + '" data-a="' + esc(a.alias) + '" style="' + (fr ? 'opacity:.65;' : '') + '"><div class="hd"><span class="nm">' + esc(a.alias) + (a.email ? '<small>' + esc(a.email) + '</small>' : '') + '</span>'
        + '<span class="tag" title="Compte Google actif pour Gemini (Neon, Hydrogen)">' + (fr ? 'gelé' : a.pending ? 'connexion en cours' : a.on ? 'actif pour Gemini' : 'utiliser') + '</span>'
        + '<button class="ic ren-b" title="Renommer">&#9998;</button></div>'
        + (a.pending ? '' : '<div style="display:flex;gap:6px;margin-top:4px">' + (a.on || fr ? '' : '<button class="use-b">Utiliser pour Gemini</button>') + '<button type="button" class="frz-b" style="background:transparent;border:1px solid var(--warn,#d97706);color:var(--warn,#d97706);border-radius:8px;padding:4px 9px;font-size:12px;font-weight:600;cursor:pointer">' + (fr ? 'Dégeler' : 'Congeler') + '</button></div>')
        + (a.error && !a.gem && !a.cl ? '<div class="bd gerr">' + esc(a.error) + '</div>' : (a.gem || a.cl) ? accMini([...(a.gem && a.gem.h5 ? [['5 h', a.gem.h5]] : []), ['7 j', a.gem && a.gem.d7]]) + '<div class="bd"><div class="rings">' + ggRings('Gemini', a.gem) + ggRings('Claude', a.cl) + '</div></div>' : !a.gem && !a.cl ? '<div class="bd"><div class="rings"><span class="gnone">non mesuré</span></div></div>' : '<div class="bd"><div class="rings">' + ggRings('Gemini', a.gem) + ggRings('Claude', a.cl) + '</div></div>')
        + '<div class="meta">' + (a.error ? esc(a.error) : a.at ? accAgo(a.at) : g.busy ? 'mesure en cours…' : 'jamais mesure') + ' · Claude = Claude + GPT-OSS (quota séparé chez Google ; 5 h et semaine)</div></div>';
    }
    h += '</div></section>';
  }
  if (hasDisc) h += '<div class="gdisc">Déjà connectés sur ce serveur : ' + g.discover.map(n => '<button class="gimp" data-a="' + esc(n) + '" title="Suivre le quota de ce compte Google">+ ' + esc(n) + '</button>').join(' ') + '</div>';
  if (hasList && g.list.some(a => !a.at && !a.error && !a.pending) && !ggWait) { ggWait = setTimeout(() => { ggWait = 0; if (typeof loadAcc === 'function') loadAcc(); }, 2500); } // mesure en cours : on redemande vite, sans attendre la minute
  return h;
}
// 05/12 : un compte Google sert AUSSI de compte Claude (Opus / Sonnet 5.5 par Google) : carte rangee SOUS « Comptes Claude », jauges Claude seulement.
// « actif » = compte Claude choisi pour les prochaines sessions (kloni.claudevia = google) ; clic sur un compte Claude normal = retour a Anthropic.
function ggViaActive(g) { return !!(g && typeof claudeViaGoogle === 'function' && claudeViaGoogle() && (g.list || []).some(a => a.on)); }
function ggClaudeCardsHtml(g) {
  if (!g || !g.available || !(g.list || []).length) return '';
  const via = ggViaActive(g);
  const starSvg = '<svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor" aria-hidden="true"><path d="M12 1.5C12.8 7.2 16.8 11.2 22.5 12c-5.7.8-9.7 4.8-10.5 10.5C11.2 16.8 7.2 12.8 1.5 12 7.2 11.2 11.2 7.2 12 1.5z"/></svg>';
  let h = '';
  for (const a of g.list) {
    const on = via && a.on;
    h += '<div class="acc gx gxc' + (on ? ' on' : '') + '" data-a="' + esc(a.alias) + '"><div class="hd"><span class="nm">' + esc(a.alias) + '<em class="gvia" title="Claude via abonnement Google">' + starSvg + 'Google</em>' + (a.email ? '<small>' + esc(a.email) + '</small>' : '') + '</span>'
      + '<span class="tag" title="Compte Google actif pour Claude (Opus, Sonnet)">' + (a.pending ? 'connexion en cours' : on ? 'actif pour Claude' : 'utiliser') + '</span>'
      + '<button class="ic ren-b" title="Renommer">&#9998;</button></div>' + (on || a.pending ? '' : '<button class="use-b">Utiliser pour Claude</button>')
      + (a.error && !a.cl ? '<div class="bd gerr">' + esc(a.error) + '</div>' : !a.cl ? '<div class="bd"><div class="rings"><span class="gnone">non mesuré</span></div></div>' : accMini([...(a.cl.h5 ? [['5 h', a.cl.h5]] : []), ['7 j', a.cl.d7]]) + '<div class="bd"><div class="rings">' + ggRings('Claude', a.cl) + '</div></div>')
      + '<div class="meta">' + (a.error ? esc(a.error) : a.at ? accAgo(a.at) : g.busy ? 'mesure en cours…' : 'jamais mesure') + ' · Claude + GPT-OSS (quota séparé chez Google)</div></div>';
  }
  return h;
}
let ggWait = 0;
async function ggClick(t, card) {
  const alias = card.dataset.a;
  if (t.classList.contains('frz-b')) {
    const on = !card.classList.contains('frozen');
    const r = await api('/api/account', { op: 'gg-freeze', alias, on });
    if (r.error) return toast(r.error);
    toast(on ? ('Compte Google congelé : ' + alias + (r.killed ? ' (' + r.killed + ' session(s) coupée(s))' : '')) : ('Compte Google dégelé : ' + alias));
    return loadAcc();
  }
  if (t.closest('.use-b')) {
    const r = await api('/api/account', { op: 'gg-use', alias }); if (r.error) return toast(r.error);
    if (card.classList.contains('gxc')) { setClaudeVia('google'); toast('Compte Claude : ' + alias + ' via Google (prochaines sessions Opus et Sonnet)'); } else toast('Compte Google actif : ' + alias + ' (prochaines sessions Neon et Hydrogen)');
    return loadAcc();
  }
  if (t.classList.contains('ren-b')) {
    const nm = card.querySelector('.nm'); nm.innerHTML = '<input class="ren" maxlength="24" value="' + esc(alias) + '">';
    const inp = nm.querySelector('input'); inp.focus(); inp.select();
    addDel(nm, inp);
    const done = async ok => { inp.onblur = null; if (ok && inp.value.trim() && inp.value.trim() !== alias) { const r = await api('/api/account', { op: 'gg-rename', alias, to: inp.value.trim() }); if (r.error) toast(r.error); } inp.blur(); loadAcc(); };
    inp.onkeydown = ev => { if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); ev.stopPropagation(); };
    inp.onblur = () => done(true);
    return;
  }
  if (t.classList.contains('del-b')) {
    if (!t.classList.contains('armed')) { t.classList.add('armed'); t.textContent = 'Supprimer ?'; setTimeout(() => { t.classList.remove('armed'); t.innerHTML = '&#10005; Supprimer'; }, 3000); return; }
    { const ri = card.querySelector('input.ren'); if (ri) ri.onblur = null; }
    const r = await api('/api/account', { op: 'gg-remove', alias }); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (r.error) toast(r.error); else { toast('Compte retiré de KloniDesk : ' + alias + ' (ton compte Google n’est pas touché)'); accOpen = null; }
    return loadAcc();
  }
}
async function ggRefresh(btn, alias) {
  if (btn) { btn.disabled = true; btn.textContent = 'mesure…'; }
  const r = await api('/api/account', { op: 'gg-refresh', alias }); if (r.error) toast(r.error);
  await loadAcc();
}
function ggForm() {
  const f = typeof accFormEl === 'function' ? accFormEl() : $('#accform');
  if (!f) return;
  const seq = typeof accFormSeq !== 'undefined' ? ++accFormSeq : 0;
  const alive = () => typeof accFormSeq === 'undefined' || seq === accFormSeq;
  f.dataset.prov = 'google';
  f.classList.add('on');
  f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const spin = typeof ACC_SPIN !== 'undefined' ? ACC_SPIN : '<span class="acc-spin" aria-hidden="true"></span>';
  const gLogo = typeof PROVIDER_LOGOS !== 'undefined' && PROVIDER_LOGOS.google ? PROVIDER_LOGOS.google : 'G';
  f.innerHTML = '<div class="msg acc-wait">' + spin + '<span>Préparation de la connexion Google…</span></div>';
  const msg = (h, err) => { if (!alive()) return; const m = f.querySelector('.msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.innerHTML = h; } };
  const close = () => {
    if (typeof accFormSeq !== 'undefined' && seq === accFormSeq) accFormSeq++;
    f.classList.remove('on'); delete f.dataset.prov; f.innerHTML = '';
    if (typeof accModal !== 'undefined' && accModal.contains(f)) accModal.classList.remove('on');
  };
  // Capturer l'etat du presse-papiers AVANT d'ouvrir l'onglet Google (pendant que KloniDesk a le focus)
  const clipInitP = (async () => {
    let perm = 'unknown', before = '';
    try {
      if (navigator.permissions && navigator.permissions.query) {
        perm = (await navigator.permissions.query({ name: 'clipboard-read' })).state;
      }
    } catch (e) { /* sans permissions API */ }
    if (perm === 'granted') {
      try { before = String(await navigator.clipboard.readText() || '').trim(); } catch (e) { /* ok */ }
    }
    return { perm, before };
  })();
  const w = preOpen();
  (async () => {
    const post = typeof apiHttp === 'function' ? apiHttp : api;
    const [clipInit, r] = await Promise.all([
      clipInitP,
      post('/api/account', { op: 'gg-add' }).catch(e => ({ error: e.message || 'erreur réseau' })),
    ]);
    if (!alive()) { try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } if (r && r.alias) api('/api/account', { op: 'gg-remove', alias: r.alias, onlyPending: true }).catch(() => {}); return; }
    if (r.error) { if (w) w.close(); f.innerHTML = '<div class="row"><button id="acccancel">Fermer</button></div><div class="msg err"></div>'; f.querySelector('#acccancel').onclick = close; return msg(esc(r.error), true); }
    const alias = r.alias, opened = goTo(w, r.url), serverAutoClip = !!r.autoClip;
    let clipPerm = serverAutoClip ? 'server' : clipInit.perm, clipBefore = clipInit.before;
    // Detecte tout vrai code Google OAuth (token >= 16 car. sans espaces, ou URL contenant ?code= / &code=), different de clipBefore
    const isGoogleCode = s => {
      if (!s || s === clipBefore || /\s/.test(s)) return false;
      if (/^https?:\/\//i.test(s)) return /[?&]code=[\w\-./~%+=:@]{8,}/.test(s);
      return /^[\w\-./~%+=:@]{16,1200}$/.test(s);
    };
    f.innerHTML = '<div class="acc-box">'
      + '<div class="acc-head"><span class="acc-head-ico">' + gLogo + '</span><div class="acc-head-txt"><b class="acc-title">Connexion à Google (Gemini)</b><small id="ggleft">Valable 60 s</small></div></div>'
      + '<div class="acc-steps">'
      + '<div class="acc-step"><span class="acc-num">1</span><div>' + (opened ? 'Dans l’onglet Google ouvert, choisissez votre <b>compte d’abonnement</b> et copiez le code affiché.' : '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">Ouvrez la page Google</a>, choisissez votre <b>compte d’abonnement</b> et copiez le code affiché.') + '</div></div>'
      + '<div class="acc-step"><span class="acc-num">2</span><div id="ggstep2">' + (clipPerm === 'server' || clipPerm === 'granted' ? 'Dès que vous copiez le code sur Google, KloniDesk le <b>détecte automatiquement</b> (rien à coller).' : 'Revenez ici et collez le code dans le champ ci-dessous (<b>Ctrl+V</b>).') + '</div></div>'
      + '</div>'
      + '<div id="ggclipzone" class="acc-clip-row"></div>'
      + '<div id="ggfb"><input id="ggcode" autocomplete="off" spellcheck="false" placeholder="Collez le code Google ici (Ctrl+V)…"></div>'
      + '<div class="msg"></div>'
      + '<div class="acc-status"><span class="acc-status-l">' + spin + '<span>En attente du code Google…</span></span>'
      + '<span class="acc-status-r"><a class="acc-reopen" href="' + esc(r.url) + '" target="_blank" rel="noopener">Rouvrir Google</a><button type="button" id="acccancel" class="acc-cancel">Annuler</button></span></div>'
      + '</div>';
    let onFocusClip = null;
    const cleanupClip = () => { if (onFocusClip) { window.removeEventListener('focus', onFocusClip); document.removeEventListener('visibilitychange', onFocusClip); onFocusClip = null; } };
    const closeAll = () => { cleanupClip(); close(); };
    f.querySelector('#acccancel').onclick = async () => { closeAll(); try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } await api('/api/account', { op: 'gg-remove', alias, onlyPending: true }).catch(() => {}); loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); };
    const showRetry = (reason, detail) => {
      cleanupClip();
      if (!alive()) return;
      api('/api/account', { op: 'gg-remove', alias, onlyPending: true }).catch(() => {});
      f.innerHTML = '<div class="acc-box">'
        + '<div class="acc-head"><span class="acc-head-ico">' + gLogo + '</span><div class="acc-head-txt"><b class="acc-title">Connexion à Google (Gemini)</b><small class="msg err" style="margin:0">' + esc(reason) + '</small></div></div>'
        + (detail ? '<div class="msg err"><small>' + esc(detail) + '</small></div>' : '')
        + '<div class="acc-status"><button type="button" id="ggretry" class="paste-btn" style="width:auto;padding:8px 16px;background:var(--ap,var(--accent))">Nouveau lien Google</button>'
        + '<button type="button" id="acccancel" class="acc-cancel">Fermer</button></div>'
        + '</div>';
      const rb = f.querySelector('#ggretry'); if (rb) rb.onclick = () => ggForm();
      const cb = f.querySelector('#acccancel'); if (cb) cb.onclick = closeAll;
    };
    const clipZone = f.querySelector('#ggclipzone'), inp = f.querySelector('#ggcode'), step2 = f.querySelector('#ggstep2');
    let sent = false;
    const sendCode = async (raw, auto) => {
      const code = String(raw || '').trim();
      if (sent || !alive()) return;
      if (code.length < 8) return msg('Code trop court : copiez d’abord le code Google puis collez-le ici.', true);
      sent = true; cleanupClip();
      if (inp) { inp.value = code; inp.disabled = true; }
      const pbtn = f.querySelector('#ggpaste'); if (pbtn) { pbtn.disabled = true; pbtn.textContent = 'Connexion…'; }
      if (auto) toast('Code Google détecté automatiquement !');
      const x = await api('/api/account', { op: 'gg-code', alias, code }).catch(e => ({ error: e.message || 'erreur réseau' }));
      if (!alive()) return;
      if (x.error) {
        if (/expir/i.test(x.error)) return showRetry('Le lien Google a expiré (60 s). Cliquez ci-dessous pour en ouvrir un nouveau.');
        sent = false; if (inp) inp.disabled = false; if (pbtn) { pbtn.disabled = false; pbtn.textContent = 'Coller maintenant'; } return msg(esc(x.error), true);
      }
      msg('<span class="acc-wait">' + spin + '<span>Code reçu : finalisation de la connexion…</span></span>');
    };
    const checkClipAuto = async () => {
      if (sent || !alive() || clipPerm !== 'granted') return;
      try {
        const txt = String(await navigator.clipboard.readText() || '').trim();
        if (isGoogleCode(txt)) await sendCode(txt, true);
      } catch (e) { /* fenetre sans focus ou refuse */ }
    };
    const renderClipControls = () => {
      if (!clipZone || !alive()) return;
      if (clipPerm === 'server') {
        clipZone.innerHTML = '<span class="acc-clip-on">✓ Détection automatique active : copiez le code sur Google, c’est tout !</span>';
      } else if (clipPerm === 'granted') {
        if (step2) step2.innerHTML = 'Revenez simplement ici : le code copié sera <b>détecté automatiquement</b>.';
        clipZone.innerHTML = '<span class="acc-clip-on">✓ Détection automatique du presse-papiers active</span>'
          + '<button type="button" id="ggpaste" class="acc-clip-btn">Coller maintenant</button>';
        const pbtn = f.querySelector('#ggpaste');
        if (pbtn) pbtn.onclick = async () => {
          if (sent || !alive()) return;
          try { await sendCode(await navigator.clipboard.readText(), false); } catch (e) { if (inp) inp.focus(); msg('Lecture presse-papiers refusée : faites Ctrl+V dans le champ ci-dessous.', true); }
        };
        if (!onFocusClip) {
          onFocusClip = () => { if (!document.hidden) { checkClipAuto(); setTimeout(checkClipAuto, 180); } };
          window.addEventListener('focus', onFocusClip);
          document.addEventListener('visibilitychange', onFocusClip);
        }
        checkClipAuto();
      } else if (clipPerm === 'prompt' || clipPerm === 'unknown') {
        clipZone.innerHTML = '<button type="button" id="ggallowclip" class="acc-clip-btn">⚡ Autoriser la détection auto du presse-papiers</button>';
        const ab = f.querySelector('#ggallowclip');
        if (ab) ab.onclick = async () => {
          const onGranted = curTxt => {
            clipPerm = 'granted';
            if (isGoogleCode(curTxt)) { renderClipControls(); return sendCode(curTxt, true); }
            if (curTxt) clipBefore = curTxt;
            renderClipControls();
            toast('Détection auto activée : copiez le code Google puis revenez ici');
          };
          try {
            const curTxt = String(await navigator.clipboard.readText() || '').trim();
            onGranted(curTxt);
          } catch (e) {
            // Dans Chrome --app, la bulle « Autoriser » vole le focus pendant le 1er readText() alors que la permission EST accordee !
            await new Promise(res => setTimeout(res, 120));
            if (!alive()) return;
            let st2 = 'denied';
            try { if (navigator.permissions && navigator.permissions.query) st2 = (await navigator.permissions.query({ name: 'clipboard-read' })).state; } catch (err) { /* ok */ }
            if (st2 === 'granted') {
              let curTxt = '';
              try { window.focus(); curTxt = String(await navigator.clipboard.readText() || '').trim(); } catch (err) { /* sera lu au retour focus */ }
              onGranted(curTxt);
            } else {
              clipPerm = st2 === 'prompt' ? 'prompt' : 'denied';
              renderClipControls();
              if (inp) inp.focus();
              if (clipPerm === 'denied') msg('Accès au presse-papiers refusé : utilisez simplement Ctrl+V dans le champ ci-dessous.', true);
            }
          }
        };
      } else {
        clipZone.innerHTML = '';
      }
    };
    renderClipControls();
    if (inp) {
      inp.onpaste = () => setTimeout(() => sendCode(inp.value, false), 40);
      inp.oninput = () => { const v = inp.value.trim(); if (v.length >= 16 && !/\s/.test(v)) sendCode(v, false); };
      inp.onkeydown = ev => { if (ev.key === 'Enter') sendCode(inp.value, false); ev.stopPropagation(); };
      if (clipPerm !== 'granted') setTimeout(() => { if (alive() && inp.isConnected) inp.focus(); }, 100);
    }
    for (let i = 0; i < 160 && alive() && f.classList.contains('on'); i++) {
      await new Promise(res => setTimeout(res, 850));
      if (!alive()) { cleanupClip(); return; }
      if (!sent && clipPerm === 'granted') await checkClipAuto();
      if (!alive()) { cleanupClip(); return; }
      const left = Math.round((r.expires - Date.now()) / 1000), lf = f.querySelector('#ggleft');
      if (!sent && left <= 0) return showRetry('Le lien Google a expiré (60 s). Cliquez ci-dessous pour en ouvrir un nouveau.');
      if (lf && !sent) lf.textContent = 'Temps restant : ' + left + ' s';
      if (i % 2 === 1 || sent) {
        const st = await api('/api/account/gg-login?alias=' + encodeURIComponent(alias)).catch(() => ({}));
        if (!alive()) { cleanupClip(); return; }
        if (st.done) {
          if (st.ok) {
            try { if (w && !w.closed) w.close(); } catch (e) { /* deja ferme */ }
            toast('Compte Google connecté'); closeAll();
            try { meta = await api('/api/meta'); } catch (e) { /* loadAcc met a jour */ }
            loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); return;
          }
          return showRetry('Échec de la connexion (lien expiré ou code refusé).', st.tail ? st.tail.trim().slice(-180) : '');
        }
      }
    }
    if (alive() && f.classList.contains('on')) showRetry('Le lien Google a expiré. Cliquez ci-dessous pour en ouvrir un nouveau.');
  })();
}
