'use strict';
// ---------- Couts (refaite le 19/11 : « pas clair ») ----------
// 3 chiffres en tete (aujourd'hui, 7 j, 30 j) + phrase qui dit ce que c'est (equivalent tarif API, pas une facture),
// barres par jour (clic = detail du jour), part de chaque modele, sessions les plus cheres avec leur modele.
const MODEL_COL = { opus: '#c2603f', sonnet: '#3c6db0', haiku: '#7a8794', fable: '#8a5cc2', codex: '#10a37f', other: '#b9a37a' };
const famCol = m => MODEL_COL[famOf(m) || 'other'];
const famName = f => f === 'other' ? 'Autres' : f[0].toUpperCase() + f.slice(1);
const ymdLocal = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const dayLabel = ymd => { const d = new Date(ymd + 'T12:00:00'); return isNaN(d) ? ymd : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }); };
let costsRetryT = null, costsSeq = 0;
function closeCosts() { clearTimeout(costsRetryT); costsRetryT = null; costsSeq++; const b = $('#costs'); if (b) b.classList.remove('on'); }
window._openCosts = async function (force) {
  const box = $('#costs'), card = box.querySelector('.card');
  clearTimeout(costsRetryT); costsRetryT = null;
  const seq = ++costsSeq;
  box.classList.add('on');
  const head = '<div class="chead"><h3>Coûts</h3><a href="#" id="cref" title="Recalculer maintenant">Actualiser</a><button class="cx" id="cclose" title="Fermer (Échap)">✕</button></div>'
    + '<div class="cnote">Ce que Claude Code aurait coûté <b>au tarif de l’API</b> (calcul ccusage). Ce n’est <b>pas une facture</b> : l’abonnement couvre tout, ce chiffre sert à voir où part l’effort.</div>';
  const wire = () => {
    const rf = card.querySelector('#cref'); if (rf) rf.onclick = e => { e.preventDefault(); openCosts(true); };
    const cl = card.querySelector('#cclose'); if (cl) cl.onclick = closeCosts;
  };
  let cdays = [], clokC = null;
  try { [cdays, clokC] = await Promise.all([api('/api/conso-days?n=14').catch(() => []), api('/api/clok/costs' + (force ? '?force=1' : '')).catch(() => null)]); } catch (e) { /* rien */ }
  if (seq !== costsSeq || !box.classList.contains('on')) return;
  const cq = typeof consoDaysHtml === 'function' ? consoDaysHtml(cdays) : '';
  const clokBlock = (kd1, kd7, kd30) => {
    if (!clokC || !clokC.enabled || !clokC.ok) return '';
    // Additionner aussi les sessions Codex & Google de KloniDesk depuis conso-days (ccusage ne compte que Claude)
    const kdDayAll = d => (d ? ['claude', 'codex', 'google'].reduce((n, p) => n + ((d[p] && Number(d[p].w)) || 0), 0) : 0);
    const lim7 = ymdLocal(Date.now() - 6 * 86400000);
    const cdToday = (cdays || []).find(x => x.date === ymdLocal(Date.now()));
    const kd1All = Math.max(kd1 || 0, kdDayAll(cdToday));
    const kd7All = Math.max(kd7 || 0, (cdays || []).filter(x => x.date >= lim7).reduce((n, x) => n + kdDayAll(x), 0));
    const kd30All = Math.max(kd30 || 0, kd7All);
    const pct = (c, k) => { const tot = (c || 0) + (k || 0); return tot > 0 ? Math.round(100 * (c || 0) / tot) : 0; };
    const p1 = pct(clokC.today.cost, kd1All), p7 = pct(clokC.d7.cost, kd7All), p30 = pct(clokC.d30.cost, kd30All);
    const subB = (b, p) => p + ' % du total · ' + b.ticks + ' ticks' + (b.clops ? ' · ' + b.clops + ' CLOP' : '');
    const mods = (clokC.byModel || []).slice(0, 6);
    const totM = clokC.d30.cost || 1;
    const modCol = m => /astra|neon|fable/i.test(m) ? '#8a5cc2' : /sol|opus/i.test(m) ? '#c2603f' : /sonnet|helium|hydrogen/i.test(m) ? '#3c6db0' : '#10a37f';
    return '<div class="clok-costs">'
      + '<div class="csec">Part CLOK / CLOP <span>coût équivalent API &amp; % du total (KloniDesk tous moteurs + CLOK)</span></div>'
      + '<div class="ctiles">'
      + '<div class="ctile clok-t"><span class="cl">CLOK aujourd’hui</span><b>' + usd(clokC.today.cost) + '</b><span class="cs">' + esc(subB(clokC.today, p1)) + '</span></div>'
      + '<div class="ctile clok-t"><span class="cl">CLOK 7 jours</span><b>' + usd(clokC.d7.cost) + '</b><span class="cs">' + esc(subB(clokC.d7, p7)) + '</span></div>'
      + '<div class="ctile clok-t"><span class="cl">CLOK 30 jours</span><b>' + usd(clokC.d30.cost) + '</b><span class="cs">' + esc(subB(clokC.d30, p30)) + '</span></div>'
      + '</div>'
      + '<div class="clok-share"><div class="csbar"><i class="kd" style="width:' + (100 - p7) + '%"></i><i class="ck" style="width:' + p7 + '%"></i></div>'
      + '<div class="csleg"><span><i class="kd"></i>KloniDesk (7 j) ' + (100 - p7) + ' % (' + usd(kd7All) + ')</span><span><i class="ck"></i>CLOK / CLOP (7 j) ' + p7 + ' % (' + usd(clokC.d7.cost) + ')</span></div></div>'
      + (mods.length ? '<div class="clok-mods">' + mods.map(x => '<div class="cmr"><span><i style="background:' + modCol(x.model) + '"></i>' + esc(x.model) + ' <small>(' + x.runs + ')</small></span><span class="ckb"><i style="width:' + (100 * x.cost / totM).toFixed(1) + '%;background:' + modCol(x.model) + '"></i></span><b>' + usd(x.cost) + '</b><em>' + Math.round(100 * x.cost / totM) + ' %</em></div>').join('') + '</div>' : '')
      + '</div>';
  };
  card.innerHTML = head + clokBlock(0, 0, 0) + cq + '<div class="sub2">Calcul des coûts API en cours…</div>'; wire(); // le quota et CLOK (rapides) s'affichent tout de suite ; ccusage prend ~20 s
  let r = null; try { r = await api('/api/costs' + (force ? '?force=1' : '')); } catch (e) { r = null; }
  if (seq !== costsSeq || !box.classList.contains('on')) return;
  if (r && r.pending) { card.innerHTML = head + cq + '<div class="sub2">Détail au tarif API : calcul en cours (le serveur est chargé)…</div>'; wire(); costsRetryT = setTimeout(() => { if (seq === costsSeq && box.classList.contains('on')) openCosts(false); }, 10000); return; }
  if (!r || !r.ok) { card.innerHTML = head + cq + '<div class="sub2">Impossible de lire les coûts API (ccusage).</div>'; wire(); return; }
  const today = ymdLocal(Date.now());
  const all = (r.daily || []).filter(d => d.date).sort((a, b) => a.date < b.date ? -1 : 1);
  const within = n => { const lim = ymdLocal(Date.now() - (n - 1) * 86400000); return all.filter(d => d.date >= lim && d.date <= today); };
  const sum = L => L.reduce((n, d) => n + (d.cost || 0), 0);
  const d1 = all.find(d => d.date === today), d7 = within(7), d30 = within(30);
  const avg7 = d7.length ? sum(d7) / d7.length : 0;
  const since = all.length ? new Date(all[0].date + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : '';
  const tile = (lbl, v, sub, cls) => '<div class="ctile' + (cls ? ' ' + cls : '') + '"><span class="cl">' + lbl + '</span><b>' + usd(v) + '</b><span class="cs">' + sub + '</span></div>';
  let h = head + '<div class="ctiles">'
    + tile('Aujourd’hui', d1 ? d1.cost : 0, avg7 ? (d1 && d1.cost > avg7 * 1.15 ? 'au-dessus' : d1 && d1.cost < avg7 * 0.85 ? 'en dessous' : 'proche') + ' de la moyenne' : '&nbsp;', 'main')
    + tile('7 derniers jours', sum(d7), 'moyenne ' + usd(avg7) + ' / jour')
    + tile('30 derniers jours', sum(d30), d30.length < 30 && since ? 'chiffres depuis le ' + esc(since) : 'moyenne ' + usd(sum(d30) / Math.max(1, d30.length)) + ' / jour')
    + '</div>';
  h += clokBlock(d1 ? d1.cost : 0, sum(d7), sum(d30));
  h += cq;
  // --- par jour (14 derniers jours au plus) ---
  const days = all.slice(-14), max = Math.max(1, ...days.map(d => d.cost));
  const fams = new Map(); d30.forEach(d => d.models.forEach(m => { const f = famOf(m.model) || 'other'; fams.set(f, (fams.get(f) || 0) + (m.cost || 0)); }));
  h += '<div class="csec">Par jour <span>clic sur une barre = détail</span></div><div class="bars">';
  days.forEach((d, i) => {
    h += '<div class="col' + (d.date === today ? ' today' : '') + '" data-i="' + i + '"><span class="v">' + usd(d.cost) + '</span>';
    for (const m of d.models.slice().sort((a, b) => (famOf(a.model) || 'z') < (famOf(b.model) || 'z') ? -1 : 1)) h += '<div class="seg2" style="height:' + (100 * m.cost / max).toFixed(2) + '%;background:' + famCol(m.model) + '"></div>';
    h += '</div>';
  });
  h += '</div><div class="xlab">' + days.map(d => '<span' + (d.date === today ? ' class="today"' : '') + '>' + esc(d.date === today ? 'aujourd’hui' : dayLabel(d.date)) + '</span>').join('') + '</div><div class="cday"></div>';
  // --- par modele (30 j) ---
  const tot30 = sum(d30) || 1;
  h += '<div class="csec">Par modèle <span>30 derniers jours</span></div>' + [...fams.entries()].sort((a, b) => b[1] - a[1]).map(([f, v]) =>
    '<div class="cmr"><span><i style="background:' + MODEL_COL[f] + '"></i>' + famName(f) + '</span><span class="ckb"><i style="width:' + (100 * v / tot30).toFixed(1) + '%;background:' + MODEL_COL[f] + '"></i></span><b>' + usd(v) + '</b><em>' + Math.round(100 * v / tot30) + ' %</em></div>').join('');
  // --- sessions les plus cheres (7 j) : 10 d'abord, « voir tout » ---
  const S = r.sessions || [], smax = Math.max(1, ...S.map(x => x.cost));
  const row = (x, i) => {
    const open = sessions.find(s => s.claudeSession === x.id);
    const mods = [...new Set((x.models || []).map(m => famOf(m)).filter(Boolean))].map(f => '<span class="mb ' + f + '">' + famName(f) + '</span>').join('');
    const dir = String(x.repo || '').replace(/^-home-[^-]+-/, '').replace(/^dev-/, '');
    return '<div class="csr' + (i >= 10 ? ' more' : '') + (open ? ' open' : '') + '"' + (open ? ' data-id="' + esc(open.id) + '" title="Ouvrir cette session"' : '') + '>'
      + '<span class="cbar" style="width:' + (100 * x.cost / smax).toFixed(1) + '%"></span>'
      + '<span class="ct" dir="auto">' + esc(x.title || 'Session') + '</span><span class="cm">' + mods + '<span>' + esc(dir) + (x.last ? ' · il y a ' + esc(ago(Date.parse(x.last))) : '') + '</span></span><b>' + usd(x.cost) + '</b></div>';
  };
  h += '<div class="csec">Sessions les plus chères <span>7 derniers jours</span></div><div class="cses">' + S.map(row).join('') + '</div>'
    + (S.length > 10 ? '<button class="cmore">Voir les ' + S.length + ' sessions</button>' : '');
  card.innerHTML = h; wire();
  // detail d'un jour : modele par modele, sous les barres
  card.querySelectorAll('.bars .col').forEach(c => { c.onclick = () => {
    const d = days[+c.dataset.i]; if (!d) return;
    card.querySelectorAll('.bars .col.pick').forEach(x => x.classList.remove('pick')); c.classList.add('pick');
    card.querySelector('.cday').innerHTML = '<b>' + esc(d.date === today ? 'Aujourd’hui' : new Date(d.date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) + ' : ' + usd(d.cost) + '</b>'
      + d.models.slice().sort((a, b) => b.cost - a.cost).map(m => '<span><i style="background:' + famCol(m.model) + '"></i>' + esc(m.model) + ' <b>' + usd(m.cost) + '</b></span>').join('');
  }; });
  const mb = card.querySelector('.cmore'); if (mb) mb.onclick = () => { card.querySelector('.cses').classList.add('all'); mb.remove(); };
  card.querySelectorAll('.csr.open').forEach(x => { x.onclick = () => { box.classList.remove('on'); openSession(x.dataset.id); }; });
  if (card.querySelector('.ctiles')) {
    const k = el('div', 'ckind'); k.innerHTML = '<div class="csec">Par type de travail <span>7 derniers jours</span></div><div class="sub2">Calcul…</div>'; card.appendChild(k);
    let rk; try { rk = await api('/api/costs-kind'); } catch (e) { rk = null; }
    if (!rk || !rk.kinds) { k.innerHTML = '<div class="csec">Par type de travail</div><div class="sub2">Indisponible</div>'; }
    else {
      const tot = rk.kinds.reduce((n, x) => n + x.w, 0) || 1, COL = { discussion: '#d9a21b', code: '#2e9d5b', lecture: '#3c6db0', commandes: '#7a8794', agents: '#8a5cc2', web: '#c2417a', autre: '#b9a37a' };
      k.innerHTML = '<div class="csec">Par type de travail <span>7 derniers jours, ' + rk.turns + ' réponses</span></div>' + rk.kinds.map(x => '<div class="ckr"><span>' + esc(x.k[0].toUpperCase() + x.k.slice(1)) + '</span><span class="ckb"><i style="width:' + (100 * x.w / tot).toFixed(1) + '%;background:' + (COL[x.k] || '#999') + '"></i></span><b>' + Math.round(100 * x.w / tot) + ' %</b></div>').join('')
        + '<div class="sub2">Part du coût estimée d’après les jetons de chaque réponse (sortie ×5, cache lu ×0,1), selon l’outil utilisé dans la réponse.</div>';
    }
  }
};
$('#costs').onclick = e => { if (e.target.id === 'costs') closeCosts(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#costs.on')) closeCosts(); });
