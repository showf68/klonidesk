'use strict';
// ---------- Demarrage ----------
(async () => {
  try { const t = localStorage.getItem('kloni.theme'); if (t) document.documentElement.dataset.theme = t; } catch (e) { /* rien */ }
  meta = await api('/api/meta');
  if (typeof cwdPaint === 'function') cwdPaint(); // dossier de depart (50-dossier-de-depart.js) : le defaut vient de meta
  // bouton « Cloud » : seulement si une adresse de serveur distant est reglee (cloudUrl) ; SUPERCHROME : seulement s'il est installe
  if (!IS_CLOUD && meta.cloudUrl) { $('#cloudbtn').style.display = ''; $('#cloudbtn').onclick = () => window.open(meta.cloudUrl, '_blank', 'noopener'); }
  if (meta.superchrome === false) { const sb = $('#scbtn'); if (sb) sb.style.display = 'none'; }
  initMachine();
  initServers();
  if (meta.presets && meta.presets[0]) meta.defaultCwd = meta.presets[0].cwd;
  $('#launch').innerHTML = launchHtml(false); $('#actions').innerHTML = actionsHtml(); bindLaunch($('#side'));
  // Moitie droite du cote a cote : pas de barre laterale => ni historique ni sessions du terminal (19/11 : chaque requete
  // compte, le Chrome de l’auteur passe en HTTP/1.1 = 6 connexions par site pour TOUS les onglets)
  if (!EMBED) {
    loadHistory();
    setInterval(() => { if (!document.hidden) loadHistory(); }, 60000);
    // « go leger » (19/11) : sessions du terminal toutes les 5 s seulement s'il y en a ; sinon toutes les 30 s (serveur : jamais)
    let termAt = 0; const termTick = () => { termAt = Date.now(); loadTerm(); };
    termTick(); setInterval(() => { if (!document.hidden && (liveList.length || Date.now() - termAt >= 30000)) termTick(); }, 5000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (!EMBED) loadTerm(); refreshStatus(); } });
  // Liste des sessions en direct. ⚠️ Un EventSource qui recoit une reponse NON-200 (502 de Cloudflare pendant la relance
  // du serveur, juste apres le bouton rouge) s'arrete POUR TOUJOURS : la barre laterale ne bougeait plus et les nouvelles
  // sessions n'apparaissaient pas (17/11). => on rouvre nous-memes le flux (2 s, puis jusqu'a 15 s), et au retour sur l'onglet.
  let pendingHashS = (/^#s=([a-zA-Z0-9_-]{3,40})$/.exec(location.hash || '') || [])[1] || '';
  if (pendingHashS) try { history.replaceState(null, '', '/'); } catch (e) { /* rien */ }
  function applyHashSession() {
    const h = (/^#s=([a-zA-Z0-9_-]{3,40})$/.exec(location.hash || '') || [])[1] || '';
    if (!h) return;
    try { history.replaceState(null, '', '/'); } catch (e) { /* rien */ }
    if (sessions.some(s => s.id === h)) { pendingHashS = ''; openSession(h); }
    else pendingHashS = h;
  }
  window.addEventListener('hashchange', applyHashSession);
  let first = true, ls = null, lsWait = 2000;
  // Cote a cote (19/11) : le cadre de droite n'ouvre PAS son propre flux de liste, il recoit celui de la page parente
  // (en HTTP/1.1 chaque flux garde une des 6 connexions du site ; 2 flux de plus = le cadre restait blanc).
  const fromParent = EMBED && parent !== window && (() => { try { return typeof parent.kloniListSub === 'function'; } catch (e) { return false; } })();
  const listOpen = () => {
    if (fromParent) return parent.kloniListSub(m => onList(m));
    if (ls) ls.close();
    const me = ls = kSource('/api/list?delta=1&t=' + TOKEN);
    lsSeen = Date.now(); lsArmed = false;
    me.onopen = () => { lsWait = 2000; };
    me.onerror = () => { if (ls === me && me.readyState === 2) { setTimeout(listOpen, lsWait); lsWait = Math.min(15000, lsWait * 2); } };
    me.onmessage = m => { lsSeen = Date.now(); onList(m); };
    me.addEventListener('ping', () => { lsSeen = Date.now(); lsArmed = true; }); // 19/11 : flux mort sans fermeture (voir 08-navigation)
  };
  let lsSeen = 0, lsArmed = false;
  window.listSeen = () => fromParent ? Date.now() : lsSeen;
  window.listRevive = why => { if (!fromParent) { console.warn('liste rouverte : ' + why); listOpen(); } };
  setInterval(() => { if (!fromParent && ls && lsArmed && ls.readyState !== 2 && Date.now() - lsSeen > 50000) window.listRevive('flux de la liste muet depuis 50 s'); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ls && ls.readyState === 2) listOpen(); });
  const onList = m => {
    // « go leger » (19/11) : le serveur n'envoie plus que les sessions CHANGEES ({ d:1, upd, del, ids? }) apres la 1re liste
    const got = JSON.parse(m.data);
    if (got && got.d === 1 && !Array.isArray(got)) {
      const by = new Map(sessions.map(x => [x.id, x]));
      for (const x of got.upd || []) by.set(x.id, x);
      for (const id of got.del || []) by.delete(id);
      const order = got.ids || sessions.map(x => x.id).concat((got.upd || []).map(x => x.id).filter(id => !sessions.some(y => y.id === id)));
      sessions = order.map(id => by.get(id)).filter(Boolean);
    } else sessions = got;
    // le cadre de droite (cote a cote) recoit toujours la liste COMPLETE (il peut arriver entre deux changements)
    if (!EMBED) { window.kloniLastList = null; if (window.kloniListSubs.size) { const full = { data: JSON.stringify(sessions) }; window.kloniLastList = full; for (const f of window.kloniListSubs) try { f(full); } catch (e) { /* cadre ferme */ } } }
    notifyChanges();
    renderLive();
    splitCheck();
    { const me = sessions.find(x => x.id === cur), k = me ? closeReady(me) + '|' + me.status : ''; if (k !== onList.ready) { onList.ready = k; infoSoon(); if (cur) refreshStatus(); } } // « Fermer » rouge du panneau suit l'etat (19/11)
    if (cur && !sessions.some(x => x.id === cur)) {
      const lost = input.value.trim();
      const deliberate = typeof closing !== 'undefined' && closing.has(cur);
      if (lost && !deliberate && typeof keepLostDraft === 'function') keepLostDraft(input.value);
      showWelcome();
      if (typeof showLostDraftBanner === 'function') showLostDraftBanner();
      return;
    }
    if (cur) updateTop();
    if (typeof bgBanner === 'function') bgBanner();
    renderQueue();
    if (pendingHashS && sessions.some(s => s.id === pendingHashS)) { const h = pendingHashS; pendingHashS = ''; first = false; openSession(h); return; }
    if (first) {
      first = false;
      let last = null; try { last = EMBED || localStorage.getItem('kloni.cur'); } catch (e) { /* rien */ }
      if (last && sessions.some(s => s.id === last)) openSession(last); else if (sessions.length) openSession(sessions[0].id); else showWelcome();
    }
  };
  listOpen();
  if (typeof showLostDraftBanner === 'function') showLostDraftBanner();
})();
