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
      h += '<div class="acc gx' + (a.on ? ' on' : '') + '" data-a="' + esc(a.alias) + '"><div class="hd"><span class="nm">' + esc(a.alias) + (a.email ? '<small>' + esc(a.email) + '</small>' : '') + '</span>'
        + '<span class="tag" title="Compte Google actif pour Gemini (Neon, Hydrogen)">' + (a.pending ? 'connexion en cours' : a.on ? 'actif pour Gemini' : 'utiliser') + '</span>'
        + '<button class="ic ren-b" title="Renommer">&#9998;</button></div>' + (a.on || a.pending ? '' : '<button class="use-b">Utiliser pour Gemini</button>')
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
function ggClaudeHtml(g) {
  if (!g || !g.available || !(g.list || []).length) return '';
  const via = ggViaActive(g);
  let h = accFam('Via Google', 'google');
  for (const a of g.list) {
    const on = via && a.on;
    h += '<div class="acc gx gxc' + (on ? ' on' : '') + '" data-a="' + esc(a.alias) + '"><div class="hd"><span class="nm">' + esc(a.alias) + (a.email ? '<small>' + esc(a.email) + '</small>' : '') + '</span>'
      + '<span class="tag" title="Compte Google actif pour Claude (Opus, Sonnet)">' + (a.pending ? 'connexion en cours' : on ? 'actif pour Claude' : 'utiliser') + '</span>'
      + '<button class="ic ren-b" title="Renommer">&#9998;</button></div>' + (on || a.pending ? '' : '<button class="use-b">Utiliser pour Claude</button>')
      + (a.error && !a.cl ? '<div class="bd gerr">' + esc(a.error) + '</div>' : !a.cl ? '<div class="bd"><div class="rings"><span class="gnone">non mesuré</span></div></div>' : accMini([...(a.cl.h5 ? [['5 h', a.cl.h5]] : []), ['7 j', a.cl.d7]]) + '<div class="bd"><div class="rings">' + ggRings('Claude', a.cl) + '</div></div>')
      + '<div class="meta">' + (a.error ? esc(a.error) : a.at ? accAgo(a.at) : g.busy ? 'mesure en cours…' : 'jamais mesure') + ' · Claude + GPT-OSS (quota séparé chez Google)</div></div>';
  }
  return h + '</div></section>';
}
let ggWait = 0;
async function ggClick(t, card) {
  const alias = card.dataset.a;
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
  const w = preOpen();
  const spin = typeof ACC_SPIN !== 'undefined' ? ACC_SPIN : '<span class="acc-spin" aria-hidden="true"></span>';
  const gLogo = typeof PROVIDER_LOGOS !== 'undefined' && PROVIDER_LOGOS.google ? PROVIDER_LOGOS.google : 'G';
  f.innerHTML = '<div class="msg acc-wait">' + spin + '<span>Préparation de la connexion Google…</span></div>';
  const msg = (h, err) => { if (!alive()) return; const m = f.querySelector('.msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.innerHTML = h; } };
  const close = () => { if (typeof accFormSeq !== 'undefined' && seq === accFormSeq) accFormSeq++; f.classList.remove('on'); delete f.dataset.prov; f.innerHTML = ''; };
  (async () => {
    const r = await api('/api/account', { op: 'gg-add' }).catch(e => ({ error: e.message || 'erreur réseau' }));
    if (!alive()) { try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } if (r && r.alias) api('/api/account', { op: 'gg-remove', alias: r.alias, onlyPending: true }).catch(() => {}); return; }
    if (r.error) { if (w) w.close(); f.innerHTML = '<div class="row"><button id="acccancel">Fermer</button></div><div class="msg err"></div>'; f.querySelector('#acccancel').onclick = close; return msg(esc(r.error), true); }
    const alias = r.alias, opened = goTo(w, r.url);
    f.innerHTML = '<div class="acc-box">'
      + '<div class="acc-head"><span class="acc-head-ico">' + gLogo + '</span><div class="acc-head-txt"><b class="acc-title">Connexion à Google (Gemini)</b><small id="ggleft">Valable 60 s</small></div></div>'
      + '<div class="acc-steps">'
      + '<div class="acc-step"><span class="acc-num">1</span><div>' + (opened ? 'Dans l’onglet Google ouvert, choisissez votre <b>compte d’abonnement</b> et copiez le code affiché.' : '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">Ouvrez la page Google</a>, choisissez votre <b>compte d’abonnement</b> et copiez le code affiché.') + '</div></div>'
      + '<div class="acc-step"><span class="acc-num">2</span><div>Revenez ici et cliquez sur <b>Coller</b>.</div></div>'
      + '</div>'
      + '<div class="paste-wrap" style="margin-top:0"><button type="button" id="ggpaste" class="paste-btn" style="background:var(--ap,var(--accent))"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="4" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>Coller</button></div>'
      + '<div id="ggfb" style="display:none"><input id="ggcode" autocomplete="off" spellcheck="false" placeholder="Ctrl+V"></div>'
      + '<div class="msg"></div>'
      + '<div class="acc-status"><span class="acc-status-l">' + spin + '<span>En attente du code Google…</span></span>'
      + '<span class="acc-status-r"><a class="acc-reopen" href="' + esc(r.url) + '" target="_blank" rel="noopener">Rouvrir Google</a><button type="button" id="acccancel" class="acc-cancel">Annuler</button></span></div>'
      + '</div>';
    f.querySelector('#acccancel').onclick = async () => { close(); try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } await api('/api/account', { op: 'gg-remove', alias, onlyPending: true }).catch(() => {}); loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); };
    const showRetry = (reason, detail) => {
      if (!alive()) return;
      api('/api/account', { op: 'gg-remove', alias, onlyPending: true }).catch(() => {});
      f.innerHTML = '<div class="acc-box">'
        + '<div class="acc-head"><span class="acc-head-ico">' + gLogo + '</span><div class="acc-head-txt"><b class="acc-title">Connexion à Google (Gemini)</b><small class="msg err" style="margin:0">' + esc(reason) + '</small></div></div>'
        + (detail ? '<div class="msg err"><small>' + esc(detail) + '</small></div>' : '')
        + '<div class="acc-status"><button type="button" id="ggretry" class="paste-btn" style="width:auto;padding:8px 16px;background:var(--ap,var(--accent))">Nouveau lien Google</button>'
        + '<button type="button" id="acccancel" class="acc-cancel">Fermer</button></div>'
        + '</div>';
      const rb = f.querySelector('#ggretry'); if (rb) rb.onclick = () => ggForm();
      const cb = f.querySelector('#acccancel'); if (cb) cb.onclick = close;
    };
    const pbtn = f.querySelector('#ggpaste'), inp = f.querySelector('#ggcode'), fb = f.querySelector('#ggfb');
    let sent = false;
    const sendCode = async raw => {
      const code = String(raw || '').trim();
      if (sent || !alive()) return;
      if (code.length < 8) return msg('Presse-papiers vide ou code trop court : copie d’abord le code Google puis clique Coller.', true);
      sent = true; pbtn.disabled = true; pbtn.textContent = 'Connexion…';
      const x = await api('/api/account', { op: 'gg-code', alias, code }).catch(e => ({ error: e.message || 'erreur réseau' }));
      if (!alive()) return;
      if (x.error) {
        if (/expir/i.test(x.error)) return showRetry('Le lien Google a expiré (60 s). Cliquez ci-dessous pour en ouvrir un nouveau.');
        sent = false; pbtn.disabled = false; pbtn.textContent = 'Coller'; return msg(esc(x.error), true);
      }
      msg('<span class="acc-wait">' + spin + '<span>Code envoyé : connexion en cours…</span></span>');
    };
    pbtn.onclick = async () => {
      if (sent || !alive()) return;
      try {
        const txt = await navigator.clipboard.readText();
        await sendCode(txt);
      } catch (e) {
        fb.style.display = 'block'; inp.focus();
        msg('Presse-papiers bloqué par le navigateur : fais Ctrl+V dans le champ ci-dessous.', true);
      }
    };
    inp.onpaste = () => setTimeout(() => sendCode(inp.value), 50);
    inp.onkeydown = ev => { if (ev.key === 'Enter') sendCode(inp.value); ev.stopPropagation(); };
    for (let i = 0; i < 100 && alive() && f.classList.contains('on'); i++) {
      await new Promise(res => setTimeout(res, 1500));
      if (!alive()) return;
      const left = Math.round((r.expires - Date.now()) / 1000), lf = f.querySelector('#ggleft');
      if (!sent && left <= 0) return showRetry('Le lien Google a expiré (60 s). Cliquez ci-dessous pour en ouvrir un nouveau.');
      if (lf && !sent) lf.textContent = 'Temps restant : ' + left + ' s';
      const st = await api('/api/account/gg-login?alias=' + encodeURIComponent(alias)).catch(() => ({}));
      if (!alive()) return;
      if (st.done) {
        if (st.ok) {
          try { if (w && !w.closed) w.close(); } catch (e) { /* deja ferme */ }
          toast('Compte Google connecté'); close();
          try { meta = await api('/api/meta'); } catch (e) { /* loadAcc met a jour */ }
          loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); return;
        }
        return showRetry('Échec de la connexion (lien expiré ou code refusé).', st.tail ? st.tail.trim().slice(-180) : '');
      }
    }
    if (alive() && f.classList.contains('on')) showRetry('Le lien Google a expiré. Cliquez ci-dessous pour en ouvrir un nouveau.');
  })();
}
