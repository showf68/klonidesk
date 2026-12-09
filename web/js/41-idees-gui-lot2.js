'use strict';
// ---------- Idees GUI lot 2 (19/11) : 5 widgets de la barre d'etat · 6 tableau de bord d'accueil · 10 Ctrl+F dans la
// conversation · 13 resume des fichiers modifies · 19 nouveau message tout fait depuis la saisie ----------

// --- 5 : choisir ce qu'affiche la barre d'etat (memorise dans ce navigateur) ---
const SBW = [['branche', 'Branche git', s => /Branche git/.test(s.title)], ['ctx', 'Contexte', s => s.classList.contains('ctxsb')], ['h5', 'Quota 5 h', s => /Quota 5 heures/.test(s.title)],
  ['d7', 'Quota semaine', s => /Quota de la semaine/.test(s.title)], ['sess', 'Coût de la session', s => /Cout de cette session/.test(s.title)], ['jour', 'Coût du jour', s => s.id === 'sbday'],
  ['mcp', 'MCP', s => /^MCP/.test(s.textContent)], ['ram', 'RAM', s => /Memoire du PC/.test(s.title)]];
let sbHide = new Set(); try { sbHide = new Set(JSON.parse(localStorage.getItem('kloni.sbhide') || '[]')); } catch (e) { /* defaut */ }
function applySbWidgets() {
  const line = $('#statusline'); if (!line) return;
  for (const s of line.querySelectorAll('.sb')) { const w = SBW.find(x => x[2](s)); s.style.display = w && sbHide.has(w[0]) ? 'none' : ''; }
  if (!line.querySelector('#sbwbtn')) {
    const b = el('button', ''); b.id = 'sbwbtn'; b.type = 'button'; b.title = 'Choisir ce qu’affiche cette barre'; b.textContent = '☷';
    b.onclick = e => { e.stopPropagation(); sbWidgetsMenu(b); };
    const gear = line.querySelector('#setbtn'); line.insertBefore(b, gear || null);
  }
}
function sbWidgetsMenu(anchor) {
  let m = $('#sbwmenu'); if (m) { m.remove(); return; }
  m = el('div', ''); m.id = 'sbwmenu';
  m.innerHTML = '<b>Barre d’état</b>' + SBW.map(([k, n]) => '<label><input type="checkbox" data-k="' + k + '"' + (sbHide.has(k) ? '' : ' checked') + '> ' + n + '</label>').join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(); m.style.left = Math.max(8, r.right - 200) + 'px'; m.style.bottom = (innerHeight - r.top + 6) + 'px';
  m.onchange = e => { const k = e.target.dataset.k; if (e.target.checked) sbHide.delete(k); else sbHide.add(k); localStorage.setItem('kloni.sbhide', JSON.stringify([...sbHide])); applySbWidgets(); };
  setTimeout(() => document.addEventListener('mousedown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
}
{ const prev = afterStatus; afterStatus = function (d) { prev(d); applySbWidgets(); }; } // eslint-disable-line no-func-assign

// --- 6 : tableau de bord complet sur l'ecran d'accueil (stats 7j + quotas + reglages rapides + dernieres sessions) ---
function welcomeQuotasHtml() {
  const ad = typeof accData !== 'undefined' ? accData : null;
  const clA = ad && ad.list && (ad.list.find(a => a.alias === ad.active && !a.pending) || ad.list.find(a => !a.pending));
  const cxA = ad && ad.codex && ad.codex.list && (ad.codex.list.find(a => a.alias === ad.codex.active && !a.pending) || ad.codex.list.find(a => !a.pending));
  const ggA = ad && ad.google && ad.google.list && (ad.google.list.find(a => a.on && !a.pending) || ad.google.list.find(a => !a.pending));
  const qRow = (lbl, wObj, cls) => {
    const p = wObj && typeof wObj.pct === 'number' ? Math.max(0, Math.min(100, wObj.pct)) : null;
    const lv = p === null ? 'na' : p >= 90 ? 'hi' : p >= 70 ? 'md' : 'lo';
    return '<div class="wqrow ' + cls + ' ' + lv + '"><span>' + lbl + '</span><div class="wqbar"><i style="width:' + (p === null ? 0 : p) + '%"></i></div><b>' + (p === null ? '—' : p + '%') + '</b></div>';
  };
  return qRow('Claude', clA && (clA.d7 || clA.h5), 'c')
    + qRow('Codex', cxA && (cxA.d7 || cxA.h5), 'x')
    + qRow('Gemini', ggA && ggA.gem && (ggA.gem.d7 || ggA.gem.h5), 'g');
}
function syncWelcomeQuotas() {
  document.querySelectorAll('#welcome .wqlist').forEach(ql => { ql.innerHTML = welcomeQuotasHtml(); });
}
function syncWelcomeExt() {
  const pill = document.querySelector('#welcome #wprefs .wextpill');
  if (!pill) return;
  const extOk = typeof kext !== 'undefined' && kext && kext.installed;
  const extConnected = !!(typeof kext !== 'undefined' && kext && kext.status && (kext.status.browsers || []).some(b => b.connected));
  pill.classList.toggle('ok', extConnected);
  pill.innerHTML = '<i></i>' + esc(extConnected ? 'Chrome relié' : extOk ? 'Extension installée' : 'Extension Chrome non reliée');
}
function syncWelcomePrefs() {
  const wp = $('#wprefs'); if (!wp) return;
  const th = prefGet('theme', 'auto'), inf = prefGet('info', 'on'), ntf = prefGet('notif', 'off');
  wp.querySelectorAll('[data-wk="theme"] button').forEach(b => b.classList.toggle('on', b.dataset.v === th));
  wp.querySelectorAll('[data-wk="info"] button').forEach(b => b.classList.toggle('on', b.dataset.v === inf));
  wp.querySelectorAll('[data-wk="notif"] button').forEach(b => b.classList.toggle('on', b.dataset.v === ntf));
  const ss = typeof serverSettings !== 'undefined' && serverSettings;
  if (ss) {
    wp.querySelectorAll('[data-ws="bypass"] button').forEach(b => b.classList.toggle('on', b.dataset.v === (ss.bypass ? '1' : '0')));
    wp.querySelectorAll('[data-ws="recap"] button').forEach(b => b.classList.toggle('on', b.dataset.v === (ss.recap !== false ? '1' : '0')));
  }
  syncWelcomeExt();
}
async function loadWelcomeStats(w) {
  const host = w && w.querySelector('#wstats-chart');
  const sumEls = w ? w.querySelectorAll('.wstats-7d') : [];
  if (!host) return;
  try {
    const days = await api('/api/conso-days?n=7');
    if (!host.isConnected) return;
    if (!Array.isArray(days) || !days.length) {
      host.innerHTML = '<div class="wchart-empty">Lancez une première session pour voir votre courbe d’activité sur 7 jours.</div>';
      sumEls.forEach(s => { s.textContent = '0,00 $'; });
      return;
    }
    const tot = days.reduce((s, d) => s + ((d.claude && d.claude.usd) || 0) + ((d.codex && d.codex.usd) || 0) + ((d.google && d.google.usd) || 0), 0);
    const totTxt = tot >= 100 ? Math.round(tot) + ' $' : tot.toFixed(2).replace('.', ',') + ' $';
    sumEls.forEach(s => { s.textContent = totTxt; });
    const totals = days.map(d => ({
      date: d.date,
      c: (d.claude && d.claude.usd) || 0,
      x: (d.codex && d.codex.usd) || 0,
      g: (d.google && d.google.usd) || 0,
    }));
    const maxV = Math.max(0.01, ...totals.map(t => t.c + t.x + t.g));
    const todayYmd = (() => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })();
    const shortDay = ymd => { const d = new Date(ymd + 'T12:00:00'); return isNaN(d) ? ymd.slice(-2) : d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', ''); };
    host.innerHTML = '<div class="wbars">' + totals.map(t => {
      const sum = t.c + t.x + t.g;
      const tip = t.date + ' : ' + sum.toFixed(2).replace('.', ',') + ' $' + (t.c ? ' · Claude ' + t.c.toFixed(2) + '$' : '') + (t.x ? ' · Codex ' + t.x.toFixed(2) + '$' : '') + (t.g ? ' · Google ' + t.g.toFixed(2) + '$' : '');
      const hC = (t.c / maxV * 100).toFixed(1), hX = (t.x / maxV * 100).toFixed(1), hG = (t.g / maxV * 100).toFixed(1);
      return '<div class="wbcol' + (t.date === todayYmd ? ' today' : '') + '" title="' + esc(tip) + '">'
        + '<div class="wbstack">'
        + (t.c > 0 ? '<i class="wc-c" style="height:' + hC + '%"></i>' : '')
        + (t.x > 0 ? '<i class="wc-x" style="height:' + hX + '%"></i>' : '')
        + (t.g > 0 ? '<i class="wc-g" style="height:' + hG + '%"></i>' : '')
        + '</div><span>' + esc(t.date === todayYmd ? 'Auj.' : shortDay(t.date)) + '</span></div>';
    }).join('') + '</div>'
      + '<div class="wbleg"><span><i class="wc-c"></i>Claude</span><span><i class="wc-x"></i>Codex</span><span><i class="wc-g"></i>Gemini</span><button type="button" class="wstat-more" data-wcosts="1">Coûts détaillés →</button></div>';
    const more = host.querySelector('[data-wcosts]');
    if (more) more.onclick = () => { if (typeof openCosts === 'function') openCosts(false); };
  } catch (e) {
    if (host.isConnected) host.innerHTML = '<div class="wchart-empty">Statistiques indisponibles.</div>';
  }
}
function renderDash() {
  const w = $('#welcome'); if (!w || w.dataset.dashBuilt === '1') return;
  w.dataset.dashBuilt = '1';
  const open = sessions.filter(s => !s.later), waiting = open.filter(s => s.status === 'waiting'), working = open.filter(s => s.status === 'working' || s.status === 'starting');
  const fin = open.filter(s => s.canClose), d = typeof lastStatus !== 'undefined' && lastStatus || {};
  const money = v => typeof v === 'number' ? (v >= 100 ? Math.round(v) + ' $' : v.toFixed(2).replace('.', ',') + ' $') : '0,00 $';
  const recentOpen = open.slice().sort((a, b) => (b.idleSince || b.created || 0) - (a.idleSince || a.created || 0)).slice(0, 6);
  const recentHist = (!recentOpen.length && typeof histList !== 'undefined' && Array.isArray(histList)) ? histList.slice(0, 6) : [];

  const curLang = (() => { try { return localStorage.getItem('kloni.uilang') || 'auto'; } catch (e) { return 'auto'; } })();
  const langsMap = (typeof kloniI18n !== 'undefined' && kloniI18n.langs) || { fr: 'Français', en: 'English', he: 'עברית' };
  const flagsMap = (typeof kloniI18n !== 'undefined' && kloniI18n.flags) || {};
  const langOpts = '<option value="auto"' + (curLang === 'auto' ? ' selected' : '') + '>🌐 Auto</option>'
    + Object.entries(langsMap).map(([k, n]) => '<option value="' + k + '"' + (curLang === k ? ' selected' : '') + '>' + (flagsMap[k] ? flagsMap[k] + ' ' : '') + esc(n) + '</option>').join('');

  const kpisHtml = (compact) => '<div class="wkpis' + (compact ? ' compact' : '') + '">'
    + '<div class="wkpi' + (waiting.length ? ' warn click' : compact ? ' click' : '') + '"' + (waiting.length ? ' data-act="wait"' : compact ? ' data-wtabgo="stats"' : '') + '><span>Sessions actives</span><b>' + open.length + '</b><small>' + working.length + ' au travail · ' + waiting.length + ' en attente</small></div>'
    + '<div class="wkpi click" ' + (compact ? 'data-wtabgo="stats"' : 'data-wcosts="1"') + '><span>Aujourd’hui</span><b>' + money(d.day && d.day.usd) + '</b><small>Équivalent tarif API</small></div>'
    + '<div class="wkpi click" ' + (compact ? 'data-wtabgo="stats"' : 'data-wcosts="1"') + '><span>7 derniers jours</span><b class="wstats-7d">…</b><small>Claude, Codex &amp; Gemini</small></div>'
    + '<div class="wkpi wqcard click" data-wtabgo="accounts"><span>Quotas hebdo</span><div class="wqlist">' + welcomeQuotasHtml() + '</div></div>'
    + '</div>';

  // 1) Bandeau KPI compact sous les moteurs dans l'onglet Lancer
  const lk = w.querySelector('#wlaunch-kpis');
  if (lk) lk.innerHTML = kpisHtml(true);

  // 2) Onglet Statistiques (tient sur 1 ecran sans scroller)
  const stHost = w.querySelector('#wstats');
  if (stHost) {
    stHost.innerHTML = '<section class="wsec">'
      + '<div class="wsec-h"><h3>Statistiques d’utilisation</h3><button type="button" class="wsec-link" data-wcosts="1">Ouvrir les coûts détaillés →</button></div>'
      + kpisHtml(false)
      + '<div class="wstats-grid">'
      + '<div class="wpanel"><h4>Activité des 7 derniers jours</h4><div id="wstats-chart"><div class="wchart-empty">Chargement…</div></div></div>'
      + '<div class="wpanel"><h4>' + (recentOpen.length ? 'Sessions en cours' : 'Conversations récentes') + '</h4>'
      + (recentOpen.length
        ? '<div class="drec">' + recentOpen.map(s => '<button type="button" class="dr" data-id="' + esc(s.id) + '"><span class="dot ' + esc(s.status || '') + '"></span><span class="t" dir="auto">' + esc(s.title || 'Session') + '</span><small>' + esc(s.status === 'waiting' ? 't’attend' : s.status === 'working' ? 'travaille' : s.canClose ? 'finie' : '') + '</small></button>').join('') + '</div>'
        : recentHist.length
          ? '<div class="drec">' + recentHist.map((h, idx) => '<button type="button" class="dr" data-hidx="' + idx + '"><span class="dot hist"></span><span class="t" dir="auto">' + esc(h.title || 'Conversation') + '</span><small>' + esc(typeof ago === 'function' ? ago(h.mtime) : '') + '</small></button>').join('') + '</div>'
          : '<div class="wchart-empty">Aucune session ouverte pour le moment.</div>')
      + '</div></div></section>';
  }

  // 3) Onglet Reglages (2 colonnes propres + acces directs aux onglets avances)
  const prHost = w.querySelector('#wprefs');
  if (prHost) {
    prHost.innerHTML = '<div class="wpref-cols">'
      + '<section class="wsec"><div class="wsec-h"><h3>Interface &amp; Affichage</h3></div><div class="wplist">'
      + '<div class="wprow"><span>Apparence<small>Thème clair, sombre ou système</small></span><div class="wseg" data-wk="theme"><button type="button" data-v="auto">Auto</button><button type="button" data-v="light">Clair</button><button type="button" data-v="dark">Sombre</button></div></div>'
      + '<div class="wprow"><span>Langue<small>Interface de KloniDesk</small></span><select id="wlangsel" class="wlangsel" data-noi18n aria-label="Langue">' + langOpts + '</select></div>'
      + '<div class="wprow"><span>Panneau droit<small>Quotas, étapes et fichiers</small></span><div class="wseg" data-wk="info"><button type="button" data-v="on">Affiché</button><button type="button" data-v="off">Masqué</button></div></div>'
      + '<div class="wprow"><span>Notifications<small>Quand une session t’attend</small></span><div class="wseg" data-wk="notif"><button type="button" data-v="on">Oui</button><button type="button" data-v="off">Non</button></div></div>'
      + '</div></section>'
      + '<section class="wsec"><div class="wsec-h"><h3>Sessions &amp; Chrome</h3></div><div class="wplist">'
      + '<div class="wprow"><span>Tout autoriser (bypass)<small>Sans demande d’accord</small></span><div class="wseg" data-ws="bypass"><button type="button" data-v="1">Oui</button><button type="button" data-v="0">Non</button></div></div>'
      + '<div class="wprow"><span>Fil de la session<small>Résumé automatique à droite</small></span><div class="wseg" data-ws="recap"><button type="button" data-v="1">Oui</button><button type="button" data-v="0">Non</button></div></div>'
      + '<div class="wprow"><span>Extension Chrome<small>Pilotage du navigateur</small></span><button type="button" class="wextpill" data-wset="sessions"><i></i>Extension Chrome non reliée</button></div>'
      + '</div>'
      + '<div class="wpfoot">'
      + '<button type="button" class="wpchip" data-wset="models">Modèles</button>'
      + '<button type="button" class="wpchip" data-wset="quick">Boutons rapides</button>'
      + '<button type="button" class="wpchip" data-wset="remote">Cloud &amp; Mobile</button>'
      + '<button type="button" class="wpchip prim" data-wset="general">Tous les paramètres →</button>'
      + '</div></section>'
      + '</div>';
  }

  syncWelcomePrefs();
  loadWelcomeStats(w);
  if (typeof api === 'function' && (!serverSettings || typeof serverSettings.bypass === 'undefined')) {
    api('/api/settings').then(s => { if (s && !s.error) { serverSettings = s; syncWelcomePrefs(); } }).catch(() => {});
  }

  w.querySelectorAll('#wprefs [data-wk] button').forEach(b => {
    b.onclick = () => {
      const k = b.parentNode.dataset.wk, v = b.dataset.v;
      prefSet(k, v);
      syncWelcomePrefs();
      if (k === 'theme') applyTheme();
      if (k === 'info') applyInfo();
      if (k === 'notif' && v === 'on' && 'Notification' in window && Notification.permission !== 'granted') Notification.requestPermission();
    };
  });
  w.querySelectorAll('#wprefs [data-ws] button').forEach(b => {
    b.onclick = async () => {
      const k = b.parentNode.dataset.ws, val = b.dataset.v === '1';
      const r = await api('/api/settings', { [k]: val }).catch(() => null);
      if (r && !r.error) {
        serverSettings = r;
        syncWelcomePrefs();
        toast('Réglage enregistré');
      }
    };
  });
  const lsel = w.querySelector('#wlangsel');
  if (lsel) lsel.onchange = () => { if (typeof kloniI18n !== 'undefined') kloniI18n.set(lsel.value); };

  w.addEventListener('click', e => {
    const r = e.target.closest('.dr[data-id]'); if (r) return openSession(r.dataset.id);
    const rh = e.target.closest('.dr[data-hidx]'); if (rh && recentHist[+rh.dataset.hidx] && typeof resume === 'function') return resume(recentHist[+rh.dataset.hidx], meta.defaultCwd);
    if (e.target.closest('[data-act=wait]') && waiting[0]) return openSession(waiting[0].id);
    const tg = e.target.closest('[data-wtabgo]'); if (tg && typeof switchHomeTab === 'function') return switchHomeTab(tg.dataset.wtabgo);
    const sc = e.target.closest('[data-wcosts]'); if (sc) return typeof openCosts === 'function' && openCosts(false);
    const sa = e.target.closest('[data-wadd]'); if (sa) return typeof openAccountsHub === 'function' && openAccountsHub();
    const ss = e.target.closest('[data-wset]'); if (ss) return typeof openSettings === 'function' && openSettings(ss.dataset.wset || 'general');
  });
}
{ const prev = showWelcome; showWelcome = function () { prev.apply(this, arguments); setTimeout(renderDash, 40); }; } // eslint-disable-line no-func-assign

// --- 10 : Ctrl+F = chercher dans la conversation ouverte (surlignage, Entree = suivant, Maj+Entree = precedent) ---
{
  const bar = el('div', ''); bar.id = 'findbar';
  bar.innerHTML = '<input placeholder="Chercher dans cette conversation…" dir="auto"><span class="fn"></span><button data-d="-1" title="Précédent (Maj+Entrée)">↑</button><button data-d="1" title="Suivant (Entrée)">↓</button><button data-x title="Fermer (Échap)">✕</button>';
  $('#main').appendChild(bar);
  const inp = bar.querySelector('input'), cnt = bar.querySelector('.fn');
  let hits = [], at = -1;
  const hiOk = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
  const clear = () => { if (hiOk) { CSS.highlights.delete('kfind'); CSS.highlights.delete('kfindcur'); } hits = []; at = -1; cnt.textContent = ''; };
  const run = () => {
    clear(); const q = inp.value.trim().toLowerCase(); if (q.length < 2) return;
    const w = document.createTreeWalker(conv, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n && hits.length < 500; n = w.nextNode()) {
      if (n.parentElement.closest('#todobar, .tool:not(.open) .b')) continue;
      const t = n.data.toLowerCase(); let i = t.indexOf(q);
      while (i >= 0 && hits.length < 500) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length); hits.push(r); i = t.indexOf(q, i + q.length); }
    }
    if (hiOk) CSS.highlights.set('kfind', new Highlight(...hits));
    cnt.textContent = hits.length ? hits.length + ' résultat(s)' : 'rien';
    if (hits.length) go(hits.length - 1); // le plus recent d'abord
  };
  const go = i => {
    if (!hits.length) return; at = (i + hits.length) % hits.length;
    if (hiOk) CSS.highlights.set('kfindcur', new Highlight(hits[at]));
    const el2 = hits[at].startContainer.parentElement; el2.scrollIntoView({ block: 'center' });
    cnt.textContent = (at + 1) + ' / ' + hits.length;
  };
  const open = () => { bar.classList.add('on'); inp.focus(); inp.select(); if (inp.value) run(); };
  const close = () => { bar.classList.remove('on'); clear(); input.focus(); };
  let tmr = null;
  inp.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(run, 180); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(at + (e.shiftKey ? -1 : 1)); } else if (e.key === 'Escape') { e.preventDefault(); close(); } });
  bar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.x !== undefined) close(); else go(at + Number(b.dataset.d)); });
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f' && cur) { e.preventDefault(); open(); } });
}

// --- 19 : « + » dans les boutons rapides = enregistrer la saisie comme message tout fait ---
function quickPlus() {
  const q = $('#quick'); if (!q || q.querySelector('#qplus')) return;
  const b = el('button', ''); b.id = 'qplus'; b.type = 'button'; b.title = 'Enregistrer un message tout fait (ce qui est dans la saisie, ou un nouveau)'; b.textContent = '+';
  b.onclick = e => {
    e.stopPropagation(); let f = $('#qform'); if (f) { f.remove(); return; }
    f = el('div', ''); f.id = 'qform';
    f.innerHTML = '<b>Nouveau message tout fait</b><input class="ql" maxlength="24" placeholder="Nom du bouton (ex. Teste et prouve)"><textarea class="qt" rows="3" placeholder="Texte envoyé"></textarea><div class="qa"><button class="qc">Annuler</button><button class="qs">Enregistrer</button></div>';
    document.body.appendChild(f);
    const r = b.getBoundingClientRect(); f.style.left = Math.min(innerWidth - 330, r.left) + 'px'; f.style.bottom = (innerHeight - r.top + 8) + 'px';
    f.querySelector('.qt').value = input.value.trim(); f.querySelector('.ql').focus();
    f.querySelector('.qc').onclick = () => f.remove();
    f.querySelector('.qs').onclick = async () => {
      const label = f.querySelector('.ql').value.trim(), text = f.querySelector('.qt').value.trim();
      if (!label || !text) return toast('Nom et texte obligatoires');
      const cur2 = (serverSettings && serverSettings.quick) || [];
      const w = await api('/api/settings', { quick: cur2.concat([{ label, text }]) });
      if (w && w.error) return toast(w.error);
      serverSettings = w; renderQuick(w.quick); quickPlus(); f.remove(); toast('Bouton « ' + label + ' » ajouté');
    };
  };
  q.appendChild(b);
}
{ const prev = renderQuick; renderQuick = function (list) { prev(list); quickPlus(); }; } // eslint-disable-line no-func-assign
