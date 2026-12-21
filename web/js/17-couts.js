'use strict';
// ---------- Couts (refaite 21/12 : 3 tuiles unifiees KloniDesk + CLOK, 0 clignotement sur pending) ----------
const MODEL_COL = { opus: '#c2603f', sonnet: '#3c6db0', haiku: '#7a8794', fable: '#8a5cc2', codex: '#10a37f', other: '#b9a37a' };
const famCol = m => MODEL_COL[famOf(m) || 'other'];
const famName = f => f === 'other' ? 'Autres' : f[0].toUpperCase() + f.slice(1);
const ymdLocal = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const dayLabel = ymd => { const d = new Date(ymd + 'T12:00:00'); return isNaN(d) ? ymd : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }); };
let costsRetryT = null, costsSeq = 0;

function closeCosts() {
  clearTimeout(costsRetryT); costsRetryT = null; costsSeq++;
  const b = $('#costs'); if (b) b.classList.remove('on');
}

window._openCosts = async function (force) {
  const box = $('#costs'), card = box.querySelector('.card');
  clearTimeout(costsRetryT); costsRetryT = null;
  const seq = ++costsSeq;
  box.classList.add('on');

  const today = ymdLocal(Date.now());
  const lim7 = ymdLocal(Date.now() - 6 * 86400000);
  const tile = (lbl, v, sub, cls) => '<div class="ctile' + (cls ? ' ' + cls : '') + '"><span class="cl">' + lbl + '</span><b>' + usd(v) + '</b><span class="cs">' + sub + '</span></div>';

  // Squelette fixe : le haut (#costsSummary + #costsQuota) n'est JAMAIS efface par le chargement/retry de ccusage (#costsApi)
  card.innerHTML = '<div class="chead"><h3>Coûts</h3><a href="#" id="cref" title="Recalculer maintenant">Actualiser</a><button class="cx" id="cclose" title="Fermer (Échap)">✕</button></div>'
    + '<div class="cnote">Équivalent <b>tarif API</b> (pas une facture : tes abonnements couvrent tout). Sert à voir où part l’effort entre <b>KloniDesk</b> et <b>CLOK</b>.</div>'
    + '<div id="costsSummary"><div class="sub2">Chargement…</div></div>'
    + '<div id="costsQuota"></div>'
    + '<div id="costsApi"><div class="sub2">Détail Claude Code (ccusage) : calcul en cours…</div></div>';

  const rf = card.querySelector('#cref'); if (rf) rf.onclick = e => { e.preventDefault(); openCosts(true); };
  const cl = card.querySelector('#cclose'); if (cl) cl.onclick = closeCosts;

  let cdays = [], clokC = null;
  try {
    [cdays, clokC] = await Promise.all([
      api('/api/conso-days?n=14').catch(() => []),
      api('/api/clok/costs' + (force ? '?force=1' : '')).catch(() => null),
    ]);
  } catch (e) { /* rien */ }
  if (seq !== costsSeq || !box.classList.contains('on')) return;

  const hasClok = !!(clokC && clokC.enabled && clokC.ok);
  const kdDayAll = d => (d ? ['claude', 'codex', 'google'].reduce((n, p) => n + ((d[p] && Number(d[p].w)) || 0), 0) : 0);
  const cdToday = (cdays || []).find(x => x.date === today);
  const kd1Conso = kdDayAll(cdToday);
  const kd7Conso = (cdays || []).filter(x => x.date >= lim7).reduce((n, x) => n + kdDayAll(x), 0);
  const kd14Conso = (cdays || []).reduce((n, x) => n + kdDayAll(x), 0);

  const renderSummary = (cc1, cc7, cc30) => {
    const sumEl = card.querySelector('#costsSummary'); if (!sumEl) return;
    const kd1 = Math.max(kd1Conso, cc1 || 0);
    const kd7 = Math.max(kd7Conso, cc7 || 0);
    const kd30 = cc30 != null ? Math.max(cc30, kd14Conso) : kd14Conso;
    const ck1 = hasClok ? (clokC.today.cost || 0) : 0;
    const ck7 = hasClok ? (clokC.d7.cost || 0) : 0;
    const ck30 = hasClok ? (clokC.d30.cost || 0) : 0;
    const pct = (c, k) => { const t = c + k; return t > 0 ? Math.round(100 * c / t) : 0; };
    const p1 = pct(ck1, kd1), p7 = pct(ck7, kd7), p30 = pct(ck30, kd30);

    const sub = (k, c, p, approx30) => hasClok
      ? ('KD ' + usd(k) + ' · <b>CLOK ' + p + ' %</b> (' + usd(c) + ')' + (approx30 ? ' · ≈' : ''))
      : (approx30 ? 'KloniDesk (14 j)' : 'KloniDesk');

    let sh = '<div class="ctiles">'
      + tile('Aujourd’hui', kd1 + ck1, sub(kd1, ck1, p1, false), 'main')
      + tile('7 derniers jours', kd7 + ck7, sub(kd7, ck7, p7, false))
      + tile('30 derniers jours', kd30 + ck30, sub(kd30, ck30, p30, cc30 == null))
      + '</div>';

    if (hasClok) {
      const mods = (clokC.byModel || []).slice(0, 6);
      const totM = clokC.d30.cost || 1;
      const modCol = m => /astra|neon|fable/i.test(m) ? '#8a5cc2' : /sol|opus/i.test(m) ? '#c2603f' : /sonnet|helium|hydrogen/i.test(m) ? '#3c6db0' : '#10a37f';
      sh += '<div class="clok-share">'
        + '<div class="csbar"><i class="kd" style="width:' + (100 - p7) + '%"></i><i class="ck" style="width:' + p7 + '%"></i></div>'
        + '<div class="csleg"><span><i class="kd"></i>KloniDesk (7 j) : <b>' + (100 - p7) + ' %</b> (' + usd(kd7) + ')</span>'
        + '<span><i class="ck"></i>CLOK / CLOP (7 j) : <b>' + p7 + ' %</b> (' + usd(ck7) + ' · ' + clokC.d7.ticks + ' ticks, ' + clokC.d7.clops + ' CLOP)</span></div>'
        + (mods.length ? '<details class="clok-det"><summary>Détail CLOK / CLOP par modèle (30 jours · ' + clokC.d30.runs + ' runs)</summary><div class="clok-mods">'
          + mods.map(x => '<div class="cmr"><span><i style="background:' + modCol(x.model) + '"></i>' + esc(x.model) + ' <small>(' + x.runs + ')</small></span><span class="ckb"><i style="width:' + (100 * x.cost / totM).toFixed(1) + '%;background:' + modCol(x.model) + '"></i></span><b>' + usd(x.cost) + '</b><em>' + Math.round(100 * x.cost / totM) + ' %</em></div>').join('')
          + '</div></details>' : '')
        + '</div>';
    }
    sumEl.innerHTML = sh;
  };

  renderSummary(null, null, null);
  const qEl = card.querySelector('#costsQuota');
  if (qEl) qEl.innerHTML = typeof consoDaysHtml === 'function' ? consoDaysHtml(cdays) : '';

  // Charge uniquement #costsApi (avec retry interne propre sans jamais redessiner le haut)
  const loadApiDetails = async isForce => {
    const apiEl = card.querySelector('#costsApi'); if (!apiEl) return;
    let r = null;
    try { r = await api('/api/costs' + (isForce ? '?force=1' : '')); } catch (e) { r = null; }
    if (seq !== costsSeq || !box.classList.contains('on')) return;
    if (r && r.pending) {
      apiEl.innerHTML = '<div class="sub2">Détail Claude Code (ccusage) en cours de calcul en arrière-plan…</div>';
      costsRetryT = setTimeout(() => { if (seq === costsSeq && box.classList.contains('on')) loadApiDetails(false); }, 10000);
      return;
    }
    if (!r || !r.ok) {
      apiEl.innerHTML = '<div class="sub2">Détail Claude Code (ccusage) indisponible pour le moment.</div>';
      return;
    }

    const all = (r.daily || []).filter(d => d.date).sort((a, b) => a.date < b.date ? -1 : 1);
    const within = n => { const lim = ymdLocal(Date.now() - (n - 1) * 86400000); return all.filter(d => d.date >= lim && d.date <= today); };
    const sum = L => L.reduce((n, d) => n + (d.cost || 0), 0);
    const d1 = all.find(d => d.date === today), d7 = within(7), d30 = within(30);

    // Met a jour les 3 tuiles en place avec le vrai 30 jours Claude (sans saut de mise en page)
    renderSummary(d1 ? d1.cost : 0, sum(d7), sum(d30));

    const days = all.slice(-14), max = Math.max(1, ...days.map(d => d.cost));
    const fams = new Map(); d30.forEach(d => d.models.forEach(m => { const f = famOf(m.model) || 'other'; fams.set(f, (fams.get(f) || 0) + (m.cost || 0)); }));
    let h = '<div class="csec">Claude Code par jour <span>clic sur une barre = détail</span></div><div class="bars">';
    days.forEach((d, i) => {
      h += '<div class="col' + (d.date === today ? ' today' : '') + '" data-i="' + i + '"><span class="v">' + usd(d.cost) + '</span>';
      for (const m of d.models.slice().sort((a, b) => (famOf(a.model) || 'z') < (famOf(b.model) || 'z') ? -1 : 1)) h += '<div class="seg2" style="height:' + (100 * m.cost / max).toFixed(2) + '%;background:' + famCol(m.model) + '"></div>';
      h += '</div>';
    });
    h += '</div><div class="xlab">' + days.map(d => '<span' + (d.date === today ? ' class="today"' : '') + '>' + esc(d.date === today ? 'aujourd’hui' : dayLabel(d.date)) + '</span>').join('') + '</div><div class="cday"></div>';

    const tot30 = sum(d30) || 1;
    h += '<div class="csec">Claude Code par modèle <span>30 derniers jours</span></div>' + [...fams.entries()].sort((a, b) => b[1] - a[1]).map(([f, v]) =>
      '<div class="cmr"><span><i style="background:' + MODEL_COL[f] + '"></i>' + famName(f) + '</span><span class="ckb"><i style="width:' + (100 * v / tot30).toFixed(1) + '%;background:' + MODEL_COL[f] + '"></i></span><b>' + usd(v) + '</b><em>' + Math.round(100 * v / tot30) + ' %</em></div>').join('');

    const S = r.sessions || [], smax = Math.max(1, ...S.map(x => x.cost));
    const row = (x, i) => {
      const open = sessions.find(s => s.claudeSession === x.id);
      const mods = [...new Set((x.models || []).map(m => famOf(m)).filter(Boolean))].map(f => '<span class="mb ' + f + '">' + famName(f) + '</span>').join('');
      const dir = String(x.repo || '').replace(/^-home-[^-]+-/, '').replace(/^dev-/, '');
      return '<div class="csr' + (i >= 10 ? ' more' : '') + (open ? ' open' : '') + '"' + (open ? ' data-id="' + esc(open.id) + '" title="Ouvrir cette session"' : '') + '>'
        + '<span class="cbar" style="width:' + (100 * x.cost / smax).toFixed(1) + '%"></span>'
        + '<span class="ct" dir="auto">' + esc(x.title || 'Session') + '</span><span class="cm">' + mods + '<span>' + esc(dir) + (x.last ? ' · il y a ' + esc(ago(Date.parse(x.last))) : '') + '</span></span><b>' + usd(x.cost) + '</b></div>';
    };
    h += '<div class="csec">Sessions Claude les plus chères <span>7 derniers jours</span></div><div class="cses">' + S.map(row).join('') + '</div>'
      + (S.length > 10 ? '<button class="cmore">Voir les ' + S.length + ' sessions</button>' : '');

    apiEl.innerHTML = h;
    apiEl.querySelectorAll('.bars .col').forEach(c => { c.onclick = () => {
      const d = days[+c.dataset.i]; if (!d) return;
      apiEl.querySelectorAll('.bars .col.pick').forEach(x => x.classList.remove('pick')); c.classList.add('pick');
      apiEl.querySelector('.cday').innerHTML = '<b>' + esc(d.date === today ? 'Aujourd’hui' : new Date(d.date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) + ' : ' + usd(d.cost) + '</b>'
        + d.models.slice().sort((a, b) => b.cost - a.cost).map(m => '<span><i style="background:' + famCol(m.model) + '"></i>' + esc(m.model) + ' <b>' + usd(m.cost) + '</b></span>').join('');
    }; });
    const mb = apiEl.querySelector('.cmore'); if (mb) mb.onclick = () => { apiEl.querySelector('.cses').classList.add('all'); mb.remove(); };
    apiEl.querySelectorAll('.csr.open').forEach(x => { x.onclick = () => { box.classList.remove('on'); openSession(x.dataset.id); }; });

    const k = el('div', 'ckind'); k.innerHTML = '<div class="csec">Par type de travail <span>7 derniers jours</span></div><div class="sub2">Calcul…</div>'; apiEl.appendChild(k);
    let rk; try { rk = await api('/api/costs-kind'); } catch (e) { rk = null; }
    if (seq !== costsSeq || !box.classList.contains('on')) return;
    if (!rk || !rk.kinds) { k.innerHTML = '<div class="csec">Par type de travail</div><div class="sub2">Indisponible</div>'; }
    else {
      const tot = rk.kinds.reduce((n, x) => n + x.w, 0) || 1, COL = { discussion: '#d9a21b', code: '#2e9d5b', lecture: '#3c6db0', commandes: '#7a8794', agents: '#8a5cc2', web: '#c2417a', autre: '#b9a37a' };
      k.innerHTML = '<div class="csec">Par type de travail <span>7 derniers jours, ' + rk.turns + ' réponses</span></div>' + rk.kinds.map(x => '<div class="ckr"><span>' + esc(x.k[0].toUpperCase() + x.k.slice(1)) + '</span><span class="ckb"><i style="width:' + (100 * x.w / tot).toFixed(1) + '%;background:' + (COL[x.k] || '#999') + '"></i></span><b>' + Math.round(100 * x.w / tot) + ' %</b></div>').join('')
        + '<div class="sub2">Part du coût estimée d’après les jetons de chaque réponse (sortie ×5, cache lu ×0,1), selon l’outil utilisé dans la réponse.</div>';
    }
  };

  loadApiDetails(force);
};

$('#costs').onclick = e => { if (e.target.id === 'costs') closeCosts(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#costs.on')) closeCosts(); });
