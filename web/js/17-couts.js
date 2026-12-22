'use strict';
// ---------- Couts (refaite 21/12 : 3 tuiles claires KD + CLOK, tableau par jour en $ + % CLOK, 0 clignotement) ----------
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
  const lim30 = ymdLocal(Date.now() - 29 * 86400000);
  const pct = (part, tot) => tot > 0 ? Math.round(100 * part / tot) : 0;

  // Squelette fixe : le haut (#costsSummary + #costsDaily + #costsKind) ne saute jamais pendant le chargement de ccusage (#costsApi)
  card.innerHTML = '<div class="chead"><h3>Coûts</h3><a href="#" id="cref" title="Recalculer maintenant">Actualiser</a><button class="cx" id="cclose" title="Fermer (Échap)">✕</button></div>'
    + '<div class="cnote">Équivalent <b>tarif API</b> (pas une facture : tes abonnements couvrent tout). Montre combien part dans <b>KloniDesk</b> et combien part dans <b>CLOK</b>.</div>'
    + '<div id="costsSummary"><div class="sub2">Chargement…</div></div>'
    + '<div id="costsDaily"></div>'
    + '<div id="costsKind"></div>'
    + '<div id="costsApi"><div class="sub2">Chargement du détail des sessions…</div></div>'
    + '<div id="costsTech"></div>';

  const rf = card.querySelector('#cref'); if (rf) rf.onclick = e => { e.preventDefault(); openCosts(true); };
  const cl = card.querySelector('#cclose'); if (cl) cl.onclick = closeCosts;

  let cdays = [], clokC = null;
  try {
    [cdays, clokC] = await Promise.all([
      api('/api/conso-days?n=30').catch(() => []),
      api('/api/clok/costs' + (force ? '?force=1' : '')).catch(() => null),
    ]);
  } catch (e) { /* rien */ }
  if (seq !== costsSeq || !box.classList.contains('on')) return;

  const hasClokApi = !!(clokC && clokC.enabled && clokC.ok);
  const kdProvOf = (d, p) => (d && d[p] ? Number(d[p].w) || 0 : 0);
  const ckProvOf = (d, p) => (d && d[p] && d[p].clok ? Number(d[p].clok.w) || 0 : 0);
  const ckDayFallback = d => ckProvOf(d, 'claude') + ckProvOf(d, 'codex') + ckProvOf(d, 'google');

  const clokDailyByDate = new Map();
  if (hasClokApi) for (const x of (clokC.daily || [])) clokDailyByDate.set(x.date, x);

  const cdToday = (cdays || []).find(x => x.date === today);
  const kd7Days = (cdays || []).filter(x => x.date >= lim7);
  const kd30Days = (cdays || []).filter(x => x.date >= lim30);
  const sumProv = (arr, p) => arr.reduce((n, x) => n + kdProvOf(x, p), 0);
  const ck1Fallback = ckDayFallback(cdToday);
  const ck7Fallback = kd7Days.reduce((n, x) => n + ckDayFallback(x), 0);
  const ck30Fallback = kd30Days.reduce((n, x) => n + ckDayFallback(x), 0);
  const hasClok = hasClokApi || ck30Fallback > 0.01;

  const kdTile = (lbl, kdVal, ckVal, isMain, approx) => {
    const tot = kdVal + ckVal;
    const pCk = pct(ckVal, tot), pKd = tot > 0 ? (100 - pCk) : 0;
    const rows = hasClok
      ? '<div class="ct-rows">'
        + '<div class="ct-r"><span class="ct-k"><i class="kd"></i>KloniDesk</span><span class="ct-v"><strong>' + usd(kdVal) + '</strong> <em>' + pKd + ' %</em></span></div>'
        + '<div class="ct-r"><span class="ct-k"><i class="ck"></i>CLOK</span><span class="ct-v"><strong>' + usd(ckVal) + '</strong> <em>' + pCk + ' %</em></span></div>'
        + '</div>'
      : '<span class="cs">' + (approx ? '14 derniers jours' : 'KloniDesk') + '</span>';
    return '<div class="ctile' + (isMain ? ' main' : '') + '"><span class="cl">' + lbl + '</span><b class="ct-big">' + usd(tot) + '</b>' + rows + '</div>';
  };

  const renderSummary = (cc1, cc7, cc30) => {
    const sumEl = card.querySelector('#costsSummary'); if (!sumEl) return;
    // Formule coherente : max(conso.claude, ccusage) + codex + google (n'ecrase jamais Codex/Google)
    const kd1Cl = Math.max(kdProvOf(cdToday, 'claude'), cc1 || 0);
    const kd1 = kd1Cl + kdProvOf(cdToday, 'codex') + kdProvOf(cdToday, 'google');
    const kd7Cl = Math.max(sumProv(kd7Days, 'claude'), cc7 || 0);
    const kd7Cx = sumProv(kd7Days, 'codex');
    const kd7Gg = sumProv(kd7Days, 'google');
    const kd7 = kd7Cl + kd7Cx + kd7Gg;
    const kd30Cl = Math.max(sumProv(kd30Days, 'claude'), cc30 || 0);
    const kd30 = kd30Cl + sumProv(kd30Days, 'codex') + sumProv(kd30Days, 'google');
    const ck1 = hasClokApi ? (clokC.today.cost || 0) : ck1Fallback;
    const ck7 = hasClokApi ? (clokC.d7.cost || 0) : ck7Fallback;
    const ck30 = hasClokApi ? (clokC.d30.cost || 0) : ck30Fallback;
    const p7 = pct(ck7, kd7 + ck7);

    let sh = '<div class="ctiles">'
      + kdTile('Aujourd’hui', kd1, ck1, true, false)
      + kdTile('7 derniers jours', kd7, ck7, false, false)
      + kdTile('30 derniers jours', kd30, ck30, false, false)
      + '</div>';

    // Repartition 7 jours : barre KloniDesk vs CLOK + 3 cartes fournisseurs (Claude / Codex / Google, somme = tot7)
    const tot7All = kd7 + ck7;
    const k7ByProv = { claude: kd7Cl, codex: kd7Cx, google: kd7Gg };
    const provCard = (key, name, col) => {
      const k7 = k7ByProv[key] || 0;
      const c7 = hasClokApi ? (Number((clokC.d7.byProv || {})[key]) || 0) : kd7Days.reduce((n, x) => n + ckProvOf(x, key), 0);
      const t7 = k7 + c7;
      const pc = pct(c7, t7), pk = t7 > 0 ? (100 - pc) : 0;
      const share = pct(t7, tot7All);
      return '<div class="cprov" style="--pcol:' + col + '">'
        + '<div class="cprov-h"><span class="cprov-n"><i></i>' + name + '</span>'
        + (t7 > 0 && share > 0 ? '<span class="cprov-sh">' + share + ' %</span>' : '')
        + '<strong>' + usd(t7) + '</strong></div>'
        + (t7 > 0
          ? '<div class="cprov-bar">'
            + (pk > 0 ? '<i class="kd" style="width:' + pk + '%"></i>' : '')
            + (pc > 0 ? '<i class="ck" style="width:' + pc + '%"></i>' : '')
            + '</div>'
            + '<div class="cprov-sp">'
            + '<div class="cp-side' + (pk < 5 ? ' dim' : '') + '"><span class="cp-l"><i class="kd"></i>KD <b>' + pk + ' %</b></span><small>' + usd(k7) + '</small></div>'
            + '<div class="cp-side r' + (pc < 5 ? ' dim' : '') + '"><span class="cp-l"><b>' + pc + ' %</b> CLOK<i class="ck"></i></span><small>' + usd(c7) + '</small></div>'
            + '</div>'
          : '<div class="cprov-empty">Aucune dépense sur 7 j</div>')
        + '</div>';
    };

    sh += '<div class="clok-share">';
    if (hasClok) {
      const runsMeta = hasClokApi ? (Number(clokC.d7.ticks || 0).toLocaleString('fr-FR') + ' ticks · ' + Number(clokC.d7.clops || 0).toLocaleString('fr-FR') + ' CLOP') : '';
      sh += '<div class="cs-top"><span class="cs-ttl">Répartition sur 7 jours</span>' + (runsMeta ? '<span class="cs-meta">' + runsMeta + '</span>' : '') + '</div>'
        + '<div class="csbar">'
        + (100 - p7 > 0 ? '<i class="kd" style="width:' + (100 - p7) + '%"></i>' : '')
        + (p7 > 0 ? '<i class="ck" style="width:' + p7 + '%"></i>' : '')
        + '</div>'
        + '<div class="csleg">'
        + '<div class="csl"><i class="kd"></i><span class="csl-k">KloniDesk</span><strong>' + (100 - p7) + ' %</strong><em>' + usd(kd7) + '</em></div>'
        + '<div class="csl r"><em>' + usd(ck7) + '</em><strong>' + p7 + ' %</strong><span class="csl-k">CLOK / CLOP</span><i class="ck"></i></div>'
        + '</div>';
    } else {
      sh += '<div class="cs-top"><span class="cs-ttl">Répartition par fournisseur · 7 jours</span></div>';
    }
    sh += '<div class="cprovs">'
      + provCard('claude', 'Claude', 'var(--opus)')
      + provCard('codex', 'Codex', 'var(--codex)')
      + provCard('google', 'Google', '#4285f4')
      + '</div>';

    if (hasClok && Array.isArray(clokC.d7.byRole) && clokC.d7.byRole.length) {
      const ROLE_META = {
        clok:      { name: 'CLOK',         sub: 'ticks mails',    col: '#7c3aed' },
        clop:      { name: 'CLOP',         sub: 'tâches de fond', col: '#0ea5e9' },
        clop_prep: { name: 'Rép. prép.',   sub: 'brouillons',     col: '#14b8a6' },
        clon:      { name: 'CLON',         sub: 'relances',       col: '#f59e0b' },
        clov:      { name: 'CLOV',         sub: 'réponses client',col: '#ec4899' },
      };
      const totR = clokC.d7.cost || 1;
      sh += '<div class="croles-w"><div class="croles-h"><span>Détail automatisation · 7 jours</span><em>' + usd(ck7) + '</em></div><div class="croles">'
        + clokC.d7.byRole.map(x => {
          const rm = ROLE_META[x.role] || { name: x.role.toUpperCase(), sub: '', col: '#7c3aed' };
          const rp = Math.max(1, Math.round(100 * x.cost / totR));
          return '<div class="crole" style="--rcol:' + rm.col + '" title="' + esc(rm.name + (rm.sub ? ' — ' + rm.sub : '') + ' : ' + x.runs + ' runs') + '">'
            + '<div class="crole-t"><i></i><span>' + esc(rm.name) + '</span><b>' + usd(x.cost) + '</b></div>'
            + '<div class="crole-s"><span>' + rp + ' %</span><span>' + Number(x.runs || 0).toLocaleString('fr-FR') + ' runs</span></div>'
            + '<div class="crole-bar"><i style="width:' + Math.min(100, rp) + '%"></i></div>'
            + '</div>';
        }).join('')
        + '</div></div>';
    }

    if (hasClokApi && (clokC.byModel || []).length) {
      const mods = clokC.byModel.slice(0, 6);
      const totM = clokC.d30.cost || 1;
      const modCol = m => /astra|neon|fable/i.test(m) ? '#8a5cc2' : /sol|opus/i.test(m) ? '#c2603f' : /sonnet|helium|hydrogen/i.test(m) ? '#3c6db0' : '#10a37f';
      sh += '<details class="clok-det"><summary><span class="cd-t">Détail CLOK / CLOP par modèle</span><span class="cd-b">30 j · ' + Number(clokC.d30.runs || 0).toLocaleString('fr-FR') + ' runs</span></summary><div class="clok-mods">'
        + mods.map(x => '<div class="cmr"><span><i style="background:' + modCol(x.model) + '"></i>' + esc(x.model) + ' <small>(' + x.runs + ')</small></span><span class="ckb"><i style="width:' + (100 * x.cost / totM).toFixed(1) + '%;background:' + modCol(x.model) + '"></i></span><b>' + usd(x.cost) + '</b><em>' + Math.round(100 * x.cost / totM) + ' %</em></div>').join('')
        + '</div></details>';
    }
    sh += '</div>';
    sumEl.innerHTML = sh;
  };

  // Tableau par jour ultra clair : dollars par fournisseur + Total + % CLOK (plus de « +149 autres » illisible)
  const renderDailyTable = () => {
    const elDaily = card.querySelector('#costsDaily'); if (!elDaily) return;
    const dateSet = new Set((cdays || []).map(x => x.date));
    if (hasClokApi) for (const x of (clokC.daily || [])) dateSet.add(x.date);
    const dates = [...dateSet].sort().reverse().slice(0, 14);
    if (!dates.length) { elDaily.innerHTML = ''; return; }
    const cdMap = new Map((cdays || []).map(x => [x.date, x]));

    const cellP = (kd, ck) => {
      const tot = kd + ck;
      if (tot < 0.01) return '<td class="csimp-z">—</td>';
      let sub = '';
      if (ck >= 0.5 && kd >= 0.5) sub = '<small>KD ' + usd(kd) + ' · CLOK ' + usd(ck) + '</small>';
      else if (ck >= 0.5) sub = '<small class="ck-only">CLOK</small>';
      return '<td><strong>' + usd(tot) + '</strong>' + sub + '</td>';
    };

    const rows = dates.map(dt => {
      const cd = cdMap.get(dt), cl = clokDailyByDate.get(dt);
      const bp = (cl && cl.byProv) || {};
      const kCl = kdProvOf(cd, 'claude'), cCl = hasClokApi ? (Number(bp.claude) || 0) : ckProvOf(cd, 'claude');
      const kCx = kdProvOf(cd, 'codex'),  cCx = hasClokApi ? (Number(bp.codex) || 0)  : ckProvOf(cd, 'codex');
      const kGg = kdProvOf(cd, 'google'), cGg = hasClokApi ? (Number(bp.google) || 0) : ckProvOf(cd, 'google');
      const totKd = kCl + kCx + kGg, totCk = cCl + cCx + cGg, tot = totKd + totCk;
      const pCk = pct(totCk, tot);
      const lbl = dt === today ? 'Aujourd’hui' : dayLabel(dt);
      return '<tr' + (dt === today ? ' class="today"' : '') + '><th>' + esc(lbl) + '</th>'
        + cellP(kCl, cCl) + cellP(kCx, cCx) + cellP(kGg, cGg)
        + '<td class="csimp-tot"><strong>' + usd(tot) + '</strong></td>'
        + '<td class="csimp-pct">' + (totCk >= 0.5 ? '<span class="ck-pill">' + pCk + ' %</span>' : '<span class="csimp-z">—</span>') + '</td></tr>';
    }).join('');

    elDaily.innerHTML = '<div class="csec">Dépense par jour <span>14 derniers jours · KloniDesk + CLOK</span></div>'
      + '<table class="csimp"><thead><tr><th>Jour</th><th><i style="background:var(--opus)"></i>Claude</th><th><i style="background:var(--codex)"></i>Codex</th><th><i style="background:#4285f4"></i>Google</th><th class="r">Total</th><th class="r">CLOK</th></tr></thead>'
      + '<tbody>' + rows + '</tbody></table>';
  };

  renderSummary(null, null, null);
  renderDailyTable();

  // Ancien tableau technique des quotas range en bas dans un accordeon (14 derniers jours)
  const techEl = card.querySelector('#costsTech');
  if (techEl && typeof consoDaysHtml === 'function') {
    const cq = consoDaysHtml((cdays || []).slice(-14));
    if (cq) techEl.innerHTML = '<details class="clok-det ctech"><summary>Détail technique des quotas par compte (avancé)</summary>' + cq + '</details>';
  }

  // Par type de travail (/api/costs-kind) : charge en parallele sans attendre ccusage
  (async () => {
    const kEl = card.querySelector('#costsKind'); if (!kEl) return;
    let rk; try { rk = await api('/api/costs-kind'); } catch (e) { rk = null; }
    if (seq !== costsSeq || !box.classList.contains('on')) return;
    if (!rk || !rk.kinds || !rk.kinds.length) { kEl.innerHTML = ''; return; }
    const tot = rk.kinds.reduce((n, x) => n + x.w, 0) || 1, COL = { discussion: '#d9a21b', code: '#2e9d5b', lecture: '#3c6db0', commandes: '#7a8794', agents: '#8a5cc2', web: '#c2417a', autre: '#b9a37a' };
    kEl.innerHTML = '<div class="ckind"><div class="csec">Par type de travail <span>7 derniers jours, ' + rk.turns + ' réponses</span></div>' + rk.kinds.map(x => '<div class="ckr"><span>' + esc(x.k[0].toUpperCase() + x.k.slice(1)) + '</span><span class="ckb"><i style="width:' + (100 * x.w / tot).toFixed(1) + '%;background:' + (COL[x.k] || '#999') + '"></i></span><b>' + Math.round(100 * x.w / tot) + ' %</b></div>').join('')
      + '<div class="sub2">Part du coût estimée d’après les jetons de chaque réponse (sortie ×5, cache lu ×0,1), selon l’outil utilisé.</div></div>';
  })();

  // Detail Claude Code (ccusage) : charge uniquement dans #costsApi sans jamais faire clignoter le haut
  const loadApiDetails = async isForce => {
    const apiEl = card.querySelector('#costsApi'); if (!apiEl) return;
    let r = null;
    try { r = await api('/api/costs' + (isForce ? '?force=1' : '')); } catch (e) { r = null; }
    if (seq !== costsSeq || !box.classList.contains('on')) return;
    if (r && r.pending) {
      apiEl.innerHTML = '<div class="sub2">Détail des sessions Claude en cours de calcul en arrière-plan…</div>';
      costsRetryT = setTimeout(() => { if (seq === costsSeq && box.classList.contains('on')) loadApiDetails(false); }, 10000);
      return;
    }
    if (!r || !r.ok) {
      apiEl.innerHTML = '';
      return;
    }

    const all = (r.daily || []).filter(d => d.date).sort((a, b) => a.date < b.date ? -1 : 1);
    const within = n => { const lim = ymdLocal(Date.now() - (n - 1) * 86400000); return all.filter(d => d.date >= lim && d.date <= today); };
    const sum = L => L.reduce((n, d) => n + (d.cost || 0), 0);
    const d1 = all.find(d => d.date === today), d7 = within(7), d30 = within(30);

    // Met a jour les 3 tuiles en place avec le vrai 30 jours Claude (sans saut)
    renderSummary(d1 ? d1.cost : 0, sum(d7), sum(d30));

    const fams = new Map(); d30.forEach(d => d.models.forEach(m => { const f = famOf(m.model) || 'other'; fams.set(f, (fams.get(f) || 0) + (m.cost || 0)); }));
    const tot30 = sum(d30) || 1;
    let h = '<div class="csec">KloniDesk (Claude) par modèle <span>30 derniers jours</span></div>'
      + [...fams.entries()].sort((a, b) => b[1] - a[1]).map(([f, v]) =>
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
    h += '<div class="csec">Sessions KloniDesk les plus chères <span>7 derniers jours</span></div><div class="cses">' + S.map(row).join('') + '</div>'
      + (S.length > 10 ? '<button class="cmore">Voir les ' + S.length + ' sessions</button>' : '');

    apiEl.innerHTML = h;
    const mb = apiEl.querySelector('.cmore'); if (mb) mb.onclick = () => { apiEl.querySelector('.cses').classList.add('all'); mb.remove(); };
    apiEl.querySelectorAll('.csr.open').forEach(x => { x.onclick = () => { box.classList.remove('on'); openSession(x.dataset.id); }; });
  };

  loadApiDetails(force);
};

$('#costs').onclick = e => { if (e.target.id === 'costs') closeCosts(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#costs.on')) closeCosts(); });
