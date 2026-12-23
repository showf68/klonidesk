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
  if (typeof kextPaint === 'function' && document.querySelector('#wprefs #setcard')) kextPaint();
}
function syncWelcomePrefs() { /* conserve pour compatibilite : #setcard gere tous les reglages */ }
let wStatsMode = 'usd', wStatsCache = null, wStatsSelDay = -1;
function paintWelcomeChart(w) {
  const host = w && w.querySelector('#wstats-chart');
  if (!host || !wStatsCache) return;
  const rows = wStatsCache;
  const isPct = wStatsMode === 'pct';
  const todayYmd = (() => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })();
  const fmtMoney = v => v >= 100 ? Math.round(v) + ' $' : v >= 10 ? v.toFixed(1).replace('.', ',') + ' $' : v.toFixed(2).replace('.', ',') + ' $';
  const fmtBar = v => isPct ? (v >= 1 ? Math.round(v) + '%' : v > 0 ? '<1%' : '') : (v >= 100 ? Math.round(v) + '$' : v >= 10 ? Math.round(v) + '$' : v >= 0.05 ? v.toFixed(1).replace('.', ',') + '$' : '');
  const shortDay = ymd => { const d = new Date(ymd + 'T12:00:00'); return isNaN(d) ? ymd.slice(-2) : d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', ''); };
  const longDay = ymd => { const d = new Date(ymd + 'T12:00:00'); return isNaN(d) ? ymd : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }); };

  const vals = rows.map(r => ({
    date: r.date,
    c: isPct ? r.cPct : r.cUsd,
    x: isPct ? r.xPct : r.xUsd,
    g: isPct ? r.gPct : r.gUsd,
  }));
  const totUsd = rows.reduce((s, r) => s + r.cUsd + r.xUsd + r.gUsd, 0);
  const avgUsd = rows.length ? totUsd / rows.length : 0;
  w.querySelectorAll('.wstats-7d').forEach(el2 => { el2.textContent = fmtMoney(totUsd); });
  w.querySelectorAll('.wstats-7d-sub').forEach(el2 => { el2.textContent = totUsd > 0 ? 'moy. ' + fmtMoney(avgUsd) + ' / jour' : 'Claude, Codex & Gemini'; });
  const todayRow = rows.find(r => r.date === todayYmd);
  if (todayRow) {
    const tSum = todayRow.cUsd + todayRow.xUsd + todayRow.gUsd;
    const d0 = typeof lastStatus !== 'undefined' && lastStatus && lastStatus.day && typeof lastStatus.day.usd === 'number' ? lastStatus.day.usd : 0;
    const bestToday = Math.max(tSum, d0);
    if (bestToday > 0) w.querySelectorAll('.wstats-today').forEach(el2 => { el2.textContent = fmtMoney(bestToday); });
  }

  const maxV = Math.max(isPct ? 1 : 0.05, ...vals.map(t => t.c + t.x + t.g));
  const hasAny = vals.some(t => t.c + t.x + t.g > 0);
  if (!hasAny) {
    host.innerHTML = '<div class="wchart-empty">Aucune consommation mesurée sur les 7 derniers jours.</div>';
    return;
  }
  const detailOf = idx => {
    const t = vals[idx]; if (!t) return '';
    const sum = t.c + t.x + t.g;
    const f = v => isPct ? Math.round(v) + ' %' : fmtMoney(v);
    const parts = [];
    if (t.c > 0) parts.push('<span class="wdp"><i class="wc-c"></i>Claude <b>' + esc(f(t.c)) + '</b></span>');
    if (t.x > 0) parts.push('<span class="wdp"><i class="wc-x"></i>Codex <b>' + esc(f(t.x)) + '</b></span>');
    if (t.g > 0) parts.push('<span class="wdp"><i class="wc-g"></i>Gemini <b>' + esc(f(t.g)) + '</b></span>');
    return '<b>' + esc(t.date === todayYmd ? 'Aujourd’hui' : longDay(t.date)) + ' : ' + esc(f(sum)) + '</b>' + (parts.length ? parts.join('') : '<span>0</span>');
  };
  const activeIdx = wStatsSelDay >= 0 && wStatsSelDay < vals.length ? wStatsSelDay : vals.length - 1;
  host.innerHTML = '<div class="wbars">' + vals.map((t, idx) => {
    const sum = t.c + t.x + t.g;
    const f = v => isPct ? Math.round(v) + ' %' : fmtMoney(v);
    const tip = t.date + ' : ' + f(sum) + (t.c ? ' · Claude ' + f(t.c) : '') + (t.x ? ' · Codex ' + f(t.x) : '') + (t.g ? ' · Gemini ' + f(t.g) : '');
    const hC = (t.c / maxV * 100).toFixed(1), hX = (t.x / maxV * 100).toFixed(1), hG = (t.g / maxV * 100).toFixed(1);
    return '<button type="button" class="wbcol' + (t.date === todayYmd ? ' today' : '') + (idx === activeIdx ? ' pick' : '') + '" data-didx="' + idx + '" title="' + esc(tip) + '">'
      + '<em class="wbval">' + esc(fmtBar(sum)) + '</em>'
      + '<div class="wbstack">'
      + (t.c > 0 ? '<i class="wc-c" style="height:' + hC + '%"></i>' : '')
      + (t.x > 0 ? '<i class="wc-x" style="height:' + hX + '%"></i>' : '')
      + (t.g > 0 ? '<i class="wc-g" style="height:' + hG + '%"></i>' : '')
      + '</div><span>' + esc(t.date === todayYmd ? 'Auj.' : shortDay(t.date)) + '</span></button>';
  }).join('') + '</div>'
    + '<div class="wbdetail" id="wbdetail">' + detailOf(activeIdx) + '</div>'
    + '<div class="wbleg"><span><i class="wc-c"></i>Claude</span><span><i class="wc-x"></i>Codex</span><span><i class="wc-g"></i>Gemini</span><button type="button" class="wstat-more" data-wcosts="1">Coûts détaillés →</button></div>';
  host.querySelectorAll('.wbcol').forEach(btn => {
    btn.onclick = () => {
      wStatsSelDay = Number(btn.dataset.didx);
      host.querySelectorAll('.wbcol').forEach(x => x.classList.toggle('pick', x === btn));
      const det = host.querySelector('#wbdetail');
      if (det) det.innerHTML = detailOf(wStatsSelDay);
    };
  });
  const more = host.querySelector('[data-wcosts]');
  if (more) more.onclick = () => { if (typeof openCosts === 'function') openCosts(false); };
}
async function loadWelcomeStats(w) {
  const host = w && w.querySelector('#wstats-chart');
  if (!host) return;
  const pickW = c => c ? (Number(c.w) || 0) + (c.clok && Number(c.clok.w) || 0) : 0;
  const pickP = c => c ? (Number(c.pct) || 0) + (c.clok && Number(c.clok.pct) || 0) + (Number(c.other) || 0) : 0;
  try {
    const days = await api('/api/conso-days?n=7');
    if (!host.isConnected) return;
    if (Array.isArray(days) && days.length) {
      const todayYmd = (() => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })();
      const d0 = typeof lastStatus !== 'undefined' && lastStatus && lastStatus.day && typeof lastStatus.day.usd === 'number' ? lastStatus.day.usd : 0;
      wStatsCache = days.map(d => {
        const row = {
          date: d.date,
          cUsd: pickW(d.claude), xUsd: pickW(d.codex), gUsd: pickW(d.google),
          cPct: pickP(d.claude), xPct: pickP(d.codex), gPct: pickP(d.google),
        };
        if (d.date === todayYmd && row.cUsd + row.xUsd + row.gUsd === 0 && d0 > 0) row.cUsd = d0;
        return row;
      });
      paintWelcomeChart(w);
    }
    // Enrichissement silencieux via /api/costs (si ccusage a un historique $ plus complet sur 7 j, sans ouvrir le modal)
    api('/api/costs').then(r => {
      if (!host.isConnected || !r || !r.ok || !Array.isArray(r.daily)) return;
      const byDate = new Map(r.daily.map(d => [d.date, d]));
      let changed = false;
      if (!wStatsCache) {
        wStatsCache = r.daily.slice(-7).map(d => ({ date: d.date, cUsd: Number(d.cost) || 0, xUsd: 0, gUsd: 0, cPct: 0, xPct: 0, gPct: 0 }));
        changed = true;
      } else {
        for (const row of wStatsCache) {
          const cd = byDate.get(row.date);
          if (cd && (Number(cd.cost) || 0) > row.cUsd) { row.cUsd = Number(cd.cost) || 0; changed = true; }
        }
      }
      if (changed) paintWelcomeChart(w);
    }).catch(() => {});
  } catch (e) {
    if (host.isConnected) host.innerHTML = '<div class="wchart-empty">Statistiques indisponibles.</div>';
  }
}
function renderDash() {
  const w = $('#welcome'); if (!w || w.dataset.dashBuilt === '1') return;
  w.dataset.dashBuilt = '1';
  const open = sessions.filter(s => !s.later && !s.chantier), waiting = open.filter(s => s.status === 'waiting'), working = open.filter(s => s.status === 'working' || s.status === 'starting');
  const d = typeof lastStatus !== 'undefined' && lastStatus || {};
  const money = v => typeof v === 'number' ? (v >= 100 ? Math.round(v) + ' $' : v.toFixed(2).replace('.', ',') + ' $') : '0,00 $';
  const recentOpen = open.slice().sort((a, b) => (b.idleSince || b.created || 0) - (a.idleSince || a.created || 0)).slice(0, 6);
  const recentHist = (!recentOpen.length && typeof histList !== 'undefined' && Array.isArray(histList)) ? histList.slice(0, 6) : [];
  const mdlTag = m => {
    const hit = String(m || '').match(/fable|opus|sonnet|haiku|astra|sol|terra|neon|carbon|orchestrator|hydrogen|codex/i);
    return hit ? hit[0][0].toUpperCase() + hit[0].slice(1).toLowerCase() : '';
  };
  const stPill = s => {
    if (s.status === 'working' || s.status === 'starting') return '<em class="dst work">travaille</em>';
    if (s.status === 'waiting') return '<em class="dst wait">t’attend</em>';
    if (s.canClose) return '<em class="dst done">finie</em>';
    return '';
  };

  const kpisHtml = (compact) => '<div class="wkpis' + (compact ? ' compact' : '') + '">'
    + '<div class="wkpi k-sess' + (waiting.length ? ' warn click' : compact ? ' click' : '') + '"' + (waiting.length ? ' data-act="wait"' : compact ? ' data-wtabgo="stats"' : '') + '><span>Sessions actives</span><b>' + open.length + '</b><small>' + working.length + ' au travail · ' + waiting.length + ' en attente</small></div>'
    + '<div class="wkpi k-day click" ' + (compact ? 'data-wtabgo="stats"' : 'data-wcosts="1"') + '><span>Aujourd’hui</span><b class="wstats-today">' + money(d.day && d.day.usd) + '</b><small>Équivalent tarif API</small></div>'
    + '<div class="wkpi k-week click" ' + (compact ? 'data-wtabgo="stats"' : 'data-wcosts="1"') + '><span>7 derniers jours</span><b class="wstats-7d">…</b><small class="wstats-7d-sub">Claude, Codex &amp; Gemini</small></div>'
    + '<div class="wkpi k-quo wqcard click" data-wtabgo="accounts"><span>Quotas hebdo</span><div class="wqlist">' + welcomeQuotasHtml() + '</div></div>'
    + '</div>';

  // 1) Bandeau KPI compact sous les moteurs dans l'onglet Lancer
  const lk = w.querySelector('#wlaunch-kpis');
  if (lk) lk.innerHTML = kpisHtml(true);

  // 2) Onglet Statistiques (vraies donnees conso-days .w/.pct + /api/costs, $ / %, clic jour, titres RTL propres)
  const stHost = w.querySelector('#wstats');
  if (stHost) {
    stHost.innerHTML = '<section class="wsec">'
      + '<div class="wsec-h"><h3>Statistiques d’utilisation</h3><button type="button" class="wsec-link" data-wcosts="1">Ouvrir les coûts détaillés →</button></div>'
      + kpisHtml(false)
      + '<div class="wstats-grid">'
      + '<div class="wpanel"><div class="wpanel-h"><h4>Activité des 7 derniers jours</h4>'
      + '<div class="wseg" id="wstats-mode"><button type="button" data-m="usd"' + (wStatsMode === 'usd' ? ' class="on"' : '') + '>Équiv. $</button><button type="button" data-m="pct"' + (wStatsMode === 'pct' ? ' class="on"' : '') + '>Quotas %</button></div>'
      + '</div><div id="wstats-chart"><div class="wchart-empty">Chargement…</div></div></div>'
      + '<div class="wpanel"><div class="wpanel-h"><h4>' + (recentOpen.length ? 'Sessions en cours' : 'Conversations récentes') + '</h4><span class="wcnt">' + (recentOpen.length || recentHist.length) + '</span></div>'
      + (recentOpen.length
        ? '<div class="drec">' + recentOpen.map(s => { const mt = mdlTag(s.model); return '<button type="button" class="dr" data-id="' + esc(s.id) + '"><span class="dot ' + esc(s.status || '') + '"></span><span class="t" dir="auto">' + esc(s.title || 'Session') + '</span>' + (mt ? '<span class="dmdl">' + esc(mt) + '</span>' : '') + stPill(s) + '</button>'; }).join('') + '</div>'
        : recentHist.length
          ? '<div class="drec">' + recentHist.map((h, idx) => '<button type="button" class="dr" data-hidx="' + idx + '"><span class="dot hist"></span><span class="t" dir="auto">' + esc(h.title || 'Conversation') + '</span><small>' + esc(typeof ago === 'function' ? ago(h.mtime) : '') + '</small></button>').join('') + '</div>'
          : '<div class="wchart-empty">Aucune session ouverte pour le moment.</div>')
      + '</div></div></section>';
    stHost.querySelectorAll('#wstats-mode button').forEach(b => {
      b.onclick = () => {
        wStatsMode = b.dataset.m;
        stHost.querySelectorAll('#wstats-mode button').forEach(x => x.classList.toggle('on', x === b));
        paintWelcomeChart(w);
      };
    });
  }

  loadWelcomeStats(w);

  w.addEventListener('click', e => {
    const r = e.target.closest('.dr[data-id]'); if (r) return openSession(r.dataset.id);
    const rh = e.target.closest('.dr[data-hidx]'); if (rh && recentHist[+rh.dataset.hidx] && typeof resume === 'function') return resume(recentHist[+rh.dataset.hidx], meta.defaultCwd);
    if (e.target.closest('[data-act=wait]') && waiting[0]) return openSession(waiting[0].id);
    const tg = e.target.closest('#wlaunch-kpis [data-wtabgo], #wstats [data-wtabgo]'); if (tg && typeof switchHomeTab === 'function') return switchHomeTab(tg.dataset.wtabgo);
    const sc = e.target.closest('#wlaunch-kpis [data-wcosts], #wstats [data-wcosts]'); if (sc) return typeof openCosts === 'function' && openCosts(false);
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
