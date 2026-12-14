'use strict';
// ---------- OpenCode CLI (`opencode acp`) : carte panneau Comptes + flux OAuth Google AI Ultra (11/12/2026) ----------
function ocPctFmt(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  const r = Math.min(100, Math.max(0, Math.round(v * 10) / 10));
  return Number.isInteger(r) ? String(r) : r.toFixed(1).replace('.', ',');
}
function ocQuotaTip(q) {
  if (!q || typeof q.pct !== 'number') return 'Quota mensuel bonus séparé d’Antigravity (Google AI Ultra)';
  const used = ocPctFmt(typeof q.pctExact === 'number' ? q.pctExact : q.pct);
  const rem = ocPctFmt(typeof q.remainingPct === 'number' ? q.remainingPct : (100 - q.pct));
  const parts = ['Quota mensuel Google AI Ultra : ' + used + ' % utilisés · ' + rem + ' % restants'];
  if (q.resetsAt && typeof accWhen === 'function') parts.push(accWhen(q.resetsAt));
  if (Array.isArray(q.models) && q.models.length) {
    parts.push('Répartition : ' + q.models.map(m => (m.label || m.id) + ' ' + ocPctFmt(m.pct) + ' %').join(', '));
  }
  if (q.stale) parts.push('dernière mesure connue (jeton en attente d’un tour OpenCode)');
  return parts.join(' · ');
}
function ocModelsBarHtml(q) {
  if (!q || !Array.isArray(q.models) || !q.models.length || !(q.pctExact > 0 || q.pct > 0)) return '';
  const cols = ['#7c3aed', '#3b6fd8', '#10a37f', '#c96442', '#d97706'];
  const tot = q.models.reduce((s, m) => s + (m.pct || 0), 0) || 100;
  const segs = q.models.map((m, i) => '<i style="width:' + Math.max(1, (m.pct || 0) * 100 / tot).toFixed(1) + '%;background:' + cols[i % cols.length] + '" title="' + esc((m.label || m.id) + ' : ' + ocPctFmt(m.pct) + ' %') + '"></i>').join('');
  const leg = q.models.map((m, i) => '<span><i style="background:' + cols[i % cols.length] + '"></i>' + esc(m.label || m.id) + ' <b>' + ocPctFmt(m.pct) + ' %</b></span>').join('');
  return '<div class="ocmodels"><div class="ocm-bar">' + segs + '</div><div class="ocm-leg">' + leg + '</div></div>';
}
function ocHtml(oc) {
  // Jamais de connexion de compte dans le petit popup #accpanel (regle 11/12 : uniquement par Accueil -> Comptes)
  if (!oc || !oc.available || !oc.ultra) return '';
  const ms = Array.isArray(oc.models) ? oc.models : [];
  const names = ms.slice(0, 4).map(m => m.label || m.name || m.id).join(' · ');
  const q = oc.quota || null;
  const sub = q && q.pct >= 100 && !q.resetsAt ? 'épuisé' : undefined;
  const ringsHtml = q
    ? accMini([['Mois', q]]) + '<div class="bd"><div class="rings">' + accRing('Mois', q, sub, 80, 95, 'Mois') + '</div>' + ocModelsBarHtml(q) + '</div>'
    : '<div class="bd"><div class="rings">' + accRing('Mois', null, 'mesure…', 80, 95, 'Mois') + '</div></div>';
  const ageTxt = q && q.at ? (typeof accAgo === 'function' ? accAgo(q.at) : '') + (q.stale ? ' (cache)' : '') : 'mesure en cours…';
  let h = accFam('OpenCode', 'opencode', '<button class="ocrefresh" title="Actualiser le quota et les modèles OpenCode">&#8635;</button>');
  h += '<div class="acc ocx on" data-a="opencode" title="' + esc(ocQuotaTip(q)) + '"><div class="hd">'
    + '<span class="nm">OpenCode' + (oc.email ? '<small>' + esc(oc.email) + '</small>' : '') + '</span>'
    + '<span class="tag">Ultra</span></div>'
    + ringsHtml
    + '<div class="meta">' + esc(ageTxt) + ' · Quota mensuel bonus séparé d’Antigravity (reconnexion 7 j)' + (names ? ' · ' + esc(names) : '') + '</div></div>';
  h += '</div></section>';
  return h;
}

function ocForm() {
  const inGate = typeof loginGateOn !== 'undefined' && loginGateOn && document.querySelector('#logingate #accform');
  const inModal = typeof accModal !== 'undefined' && accModal && accModal.classList.contains('on') && accModal.querySelector('#accform');
  if (!inGate && !inModal) {
    if (typeof openAccountsHub === 'function') return openAccountsHub('opencode');
  }
  const f = document.querySelector('#logingate #accform') || (typeof accFormEl === 'function' ? accFormEl() : $('#accform'));
  if (!f) return;
  const seq = typeof accFormSeq !== 'undefined' ? ++accFormSeq : 0;
  const alive = () => typeof accFormSeq === 'undefined' || seq === accFormSeq;
  f.dataset.prov = 'opencode';
  f.classList.add('on');
  const spin = typeof ACC_SPIN !== 'undefined' ? ACC_SPIN : '<span class="acc-spin" aria-hidden="true"></span>';
  const ocLogo = typeof PROVIDER_LOGOS !== 'undefined' && (PROVIDER_LOGOS.opencode || PROVIDER_LOGOS.google) ? (PROVIDER_LOGOS.opencode || PROVIDER_LOGOS.google) : 'OC';
  f.innerHTML = '<div class="msg acc-wait">' + spin + '<span>Préparation de la connexion Google AI Ultra (OpenCode)…</span></div>';
  f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const msg = (h, err) => { if (!alive()) return; const m = f.querySelector('.msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.innerHTML = h; } };
  const close = () => {
    if (typeof accFormSeq !== 'undefined' && seq === accFormSeq) accFormSeq++;
    f.classList.remove('on'); delete f.dataset.prov; f.innerHTML = '';
    if (typeof accModal !== 'undefined' && accModal.contains(f)) accModal.classList.remove('on');
  };
  // Capturer l'etat du presse-papiers AVANT d'ouvrir l'onglet Google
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
  const expectAutoChrome = !!(typeof accData !== 'undefined' && accData && accData.opencode && accData.opencode.autoChrome);
  const w = !expectAutoChrome && typeof preOpen === 'function' ? preOpen() : null;
  (async () => {
    const post = typeof apiHttp === 'function' ? apiHttp : api;
    const [clipInit, r] = await Promise.all([
      clipInitP,
      post('/api/account', { op: 'oc-add' }).catch(e => ({ error: e.message || 'erreur réseau' })),
    ]);
    if (!alive()) { try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } if (r && r.id) api('/api/account', { op: 'oc-cancel', id: r.id }).catch(() => {}); return; }
    if (r.error) {
      if (w) w.close();
      const canUpd = /trop ancien|Outils/i.test(r.error) && typeof openUpdatesPanel === 'function';
      f.innerHTML = '<div class="msg err"></div><div class="row">' + (canUpd ? '<button type="button" id="ocopenupd" class="go">Ouvrir Outils</button>' : '') + '<button id="acccancel">Fermer</button></div>';
      f.querySelector('#acccancel').onclick = close;
      const ubtn = f.querySelector('#ocopenupd');
      if (ubtn) ubtn.onclick = () => { close(); openUpdatesPanel('opencode'); };
      return msg(esc(r.error), true);
    }
    const lid = r.id;
    const autoChrome = !!r.autoChrome;
    if (autoChrome) { try { if (w && !w.closed) w.close(); } catch (e) { /* ouvert par l'extension */ } }
    const opened = autoChrome ? true : (typeof goTo === 'function' ? goTo(w, r.url) : false);
    let clipPerm = clipInit.perm, clipBefore = clipInit.before;
    const isOcCallback = s => {
      if (!s || s === clipBefore || /\s/.test(s)) return false;
      return /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/oauth2callback\?/i.test(s) && /[?&]code=/.test(s);
    };
    const stepsHtml = autoChrome
      ? '<div class="acc-step"><span class="acc-num">1</span><div>Onglet Google ouvert dans ton Chrome' + (r.browserName ? ' (<b>' + esc(r.browserName) + '</b>)' : '') + ' : choisis ton compte <b>Google AI Ultra</b> (<code>ravyhelg</code>) puis clique <b>Continuer</b>.</div></div>'
        + '<div class="acc-step"><span class="acc-num">2</span><div><b>Rien à copier !</b> KloniDesk détecte automatiquement le retour Google, ferme l’onglet et active tes modèles Ultra.</div></div>'
      : '<div class="acc-step"><span class="acc-num">1</span><div>' + (opened ? 'Dans l’onglet Google ouvert, choisis ton compte <b>Google AI Ultra</b> (<code>ravyhelg</code>) puis <b>Continuer</b>.' : '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">Ouvre la page Google</a>, choisis ton compte <b>Google AI Ultra</b> puis <b>Continuer</b>.') + '</div></div>'
        + '<div class="acc-step"><span class="acc-num">2</span><div id="ocstep2">Chrome va afficher <b>« Ce site est inaccessible »</b> sur <code>127.0.0.1</code> — <b>c’est normal</b> (OpenCode tourne sur <code>pi6</code>). Copie toute la barre d’adresse (<b>Ctrl+L</b> puis <b>Ctrl+C</b>) et ' + (clipPerm === 'granted' ? 'reviens ici : <b>détection automatique active</b>.' : 'colle-la ci-dessous (<b>Ctrl+V</b>).') + '</div></div>';
    f.innerHTML = '<div class="acc-box">'
      + '<div class="acc-head"><span class="acc-head-ico">' + ocLogo + '</span><div class="acc-head-txt"><b class="acc-title">Google AI Ultra via OpenCode</b><small>' + (autoChrome ? 'Connexion automatique via extension KloniDesk Chrome' : 'Quota mensuel bonus séparé d’Antigravity') + '</small></div></div>'
      + '<div class="acc-steps">' + stepsHtml + '</div>'
      + (autoChrome ? '' : '<div id="occlipzone" class="acc-clip-row"></div><div><input id="occode" autocomplete="off" spellcheck="false" placeholder="Colle ici http://127.0.0.1:…/oauth2callback?code=…"></div>')
      + '<div class="msg"></div>'
      + '<div class="acc-status"><span class="acc-status-l">' + spin + '<span>' + (autoChrome ? 'En attente de ton clic « Continuer » dans Google…' : 'En attente du lien de retour…') + '</span></span>'
      + '<span class="acc-status-r"><a class="acc-reopen" href="' + esc(r.url) + '" target="_blank" rel="noopener">Rouvrir Google</a><button type="button" id="acccancel" class="acc-cancel">Annuler</button></span></div>'
      + '</div>';
    let onFocusClip = null;
    const cleanupClip = () => { if (onFocusClip) { window.removeEventListener('focus', onFocusClip); document.removeEventListener('visibilitychange', onFocusClip); onFocusClip = null; } };
    const closeAll = () => { cleanupClip(); close(); };
    const inp = f.querySelector('#occode'), clipZone = f.querySelector('#occlipzone'), step2 = f.querySelector('#ocstep2');
    let sent = false;
    const submitUrl = async (raw, auto) => {
      const v = String(raw || '').trim();
      if (sent || !alive() || v.length < 12) return;
      sent = true; cleanupClip();
      if (inp) { inp.value = v; inp.disabled = true; }
      const pbtn = f.querySelector('#ocpaste'); if (pbtn) { pbtn.disabled = true; pbtn.textContent = 'Validation…'; }
      if (auto) toast('Lien de retour Google détecté automatiquement !');
      msg('<span class="acc-wait">' + spin + '<span>Validation auprès de Google et découverte des modèles…</span></span>', false);
      const res = await api('/api/account', { op: 'oc-code', id: lid, code: v }).catch(e => ({ error: e.message }));
      if (!alive()) return;
      if (res.error) {
        sent = false;
        if (inp) inp.disabled = false;
        if (pbtn) { pbtn.disabled = false; pbtn.textContent = 'Coller maintenant'; }
        return msg(esc(res.error), true);
      }
      try { if (w && !w.closed) w.close(); } catch (e) { /* deja ferme */ }
      toast('Google AI Ultra connecté dans OpenCode !');
      closeAll();
      try { meta = await api('/api/meta'); } catch (e) { /* loadAcc met a jour */ }
      if (typeof loadAcc === 'function') await loadAcc();
      if (typeof loginGateCheck === 'function') await loginGateCheck(true);
    };
    const checkClipAuto = async () => {
      if (sent || !alive() || clipPerm !== 'granted') return;
      try {
        const txt = String(await navigator.clipboard.readText() || '').trim();
        if (isOcCallback(txt)) await submitUrl(txt, true);
      } catch (e) { /* fenetre sans focus ou refuse */ }
    };
    const renderClipControls = () => {
      if (!clipZone || !alive()) return;
      if (clipPerm === 'granted') {
        if (step2) step2.innerHTML = 'Chrome va afficher <b>« Ce site est inaccessible »</b> sur <code>127.0.0.1</code> — <b>c’est normal</b>. Copie toute la barre d’adresse (<b>Ctrl+L</b> puis <b>Ctrl+C</b>) et reviens ici : <b>détection auto active</b>.';
        clipZone.innerHTML = '<span class="acc-clip-on">✓ Détection auto du presse-papiers active</span>'
          + '<button type="button" id="ocpaste" class="acc-clip-btn">Coller maintenant</button>';
        const pbtn = f.querySelector('#ocpaste');
        if (pbtn) pbtn.onclick = async () => {
          if (sent || !alive()) return;
          try {
            const t = String(await navigator.clipboard.readText() || '').trim();
            if (!t) return msg('Presse-papiers vide : copie d’abord la barre d’adresse 127.0.0.1 dans Chrome.', true);
            await submitUrl(t, false);
          } catch (e) { if (inp) inp.focus(); msg('Lecture presse-papiers refusée : fais Ctrl+V dans le champ ci-dessous.', true); }
        };
        if (!onFocusClip) {
          onFocusClip = () => { if (!document.hidden) { checkClipAuto(); setTimeout(checkClipAuto, 180); } };
          window.addEventListener('focus', onFocusClip);
          document.addEventListener('visibilitychange', onFocusClip);
        }
        checkClipAuto();
      } else if (clipPerm === 'prompt' || clipPerm === 'unknown') {
        clipZone.innerHTML = '<button type="button" id="ocallowclip" class="acc-clip-btn">⚡ Coller / activer la détection auto</button>';
        const ab = f.querySelector('#ocallowclip');
        if (ab) ab.onclick = async () => {
          try {
            const curTxt = String(await navigator.clipboard.readText() || '').trim();
            clipPerm = 'granted';
            if (isOcCallback(curTxt)) { renderClipControls(); return submitUrl(curTxt, true); }
            if (curTxt) clipBefore = curTxt;
            renderClipControls();
            toast('Détection auto activée : copie la barre d’adresse 127.0.0.1 puis reviens ici');
          } catch (e) {
            await new Promise(res => setTimeout(res, 120));
            if (!alive()) return;
            let st2 = 'denied';
            try { if (navigator.permissions && navigator.permissions.query) st2 = (await navigator.permissions.query({ name: 'clipboard-read' })).state; } catch (err) { /* ok */ }
            if (st2 === 'granted') {
              clipPerm = 'granted';
              renderClipControls();
              checkClipAuto();
            } else {
              clipPerm = st2 === 'prompt' ? 'prompt' : 'denied';
              renderClipControls();
              if (inp) inp.focus();
            }
          }
        };
      } else {
        clipZone.innerHTML = '';
      }
    };
    if (!autoChrome) renderClipControls();
    if (inp) {
      inp.addEventListener('paste', () => setTimeout(() => submitUrl(inp.value, false), 30));
      inp.addEventListener('input', () => { const v = inp.value.trim(); if (isOcCallback(v)) submitUrl(v, false); });
      inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); submitUrl(inp.value, false); } });
      if (clipPerm !== 'granted') inp.focus();
    }
    f.querySelector('#acccancel').onclick = async () => { closeAll(); try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } api('/api/account', { op: 'oc-cancel', id: lid }).catch(() => {}); };
    // Surveille la finalisation (capture auto par l'extension Chrome ou connexion locale)
    for (let i = 0; i < 600 && alive() && f.classList.contains('on'); i++) {
      await new Promise(res => setTimeout(res, autoChrome ? 1000 : 1500));
      if (!alive()) { cleanupClip(); return; }
      if (!autoChrome && !sent && clipPerm === 'granted') await checkClipAuto();
      if (!alive() || sent) continue;
      if (autoChrome || i % 2 === 1) {
        const st = await api('/api/account', { op: 'oc-status', id: lid }).catch(() => ({}));
        if (!alive()) { cleanupClip(); return; }
        if (st && st.done) {
          if (st.ok) {
            try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ }
            toast('Google AI Ultra connecté dans OpenCode !');
            closeAll();
            try { meta = await api('/api/meta'); } catch (e) { /* ok */ }
            if (typeof loadAcc === 'function') await loadAcc();
            if (typeof loginGateCheck === 'function') await loginGateCheck(true);
            return;
          }
          return msg('Échec de la connexion : ' + esc((st.tail || 'lien expiré').trim().slice(-180)), true);
        }
      }
    }
  })();
}

document.addEventListener('click', async e => {
  const ref = e.target.closest && e.target.closest('.ocrefresh');
  if (ref) {
    e.stopPropagation();
    ref.disabled = true;
    const r = await api('/api/account', { op: 'oc-refresh' }).catch(err => ({ error: err.message }));
    ref.disabled = false;
    if (r.error) toast(r.error); else toast('Quota et modèles OpenCode actualisés');
    if (typeof loadAcc === 'function') loadAcc();
    return;
  }
  const btn = e.target.closest && e.target.closest('.oc-conn');
  if (btn) { e.stopPropagation(); ocForm(); }
});
