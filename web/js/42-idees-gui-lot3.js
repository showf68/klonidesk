'use strict';
// ---------- Idees GUI lot 3 (19/11) : 15 points de controle (rail -> revenir / repartir) · 20 onde de la dictee
// 23 agents prets a l'emploi · 25 apercu d'un site dans la page · 26 couts cliquables · 27 couts par type de travail
// 28 graphiques vivants dans la conversation (bloc ```chart) ----------

// --- 15 : clic droit sur un trait du rail = menu « revenir en arriere » de ce message ---
document.addEventListener('contextmenu', e => {
  const t = e.target.closest('#navrail i'); if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const us = [...conv.querySelectorAll('.msg-user')].filter(x => !x.closest('#agentview'));
  const i = [...t.parentNode.children].indexOf(t), u = us[i]; if (!u) return;
  u.scrollIntoView({ block: 'center' });
  const rb = u.querySelector('.rw'); if (rb && typeof rewindMenu === 'function') rewindMenu(u, rb);
}, true);

// --- 20 : onde sonore pendant la dictee ---
let voiceBars = null;
function voiceLevel(x) {
  const mic = $('#micbtn'); if (!mic) return;
  if (!x) { if (voiceBars) { voiceBars.remove(); voiceBars = null; } return; }
  if (!voiceBars) { voiceBars = el('span', ''); voiceBars.id = 'vbars'; for (let i = 0; i < 9; i++) voiceBars.appendChild(el('i', '')); mic.parentNode.insertBefore(voiceBars, mic); }
  let s = 0; for (let i = 0; i < x.length; i += 16) s += x[i] * x[i];
  const rms = Math.min(1, Math.sqrt(s / (x.length / 16)) * 6);
  const bars = voiceBars.children;
  for (let i = bars.length - 1; i > 0; i--) bars[i].style.height = bars[i - 1].style.height;
  bars[0].style.height = Math.max(3, Math.round(rms * 22)) + 'px';
}

// --- 23 : agents prets a l'emploi (boutons d'action) en cartes sur l'accueil ---
const AGENT_ICON = [[/test|prouv|verif/i, '🧪'], [/doc|readme|fiche/i, '📝'], [/relis|revue|review|audit/i, '🔍'], [/design|visuel|image/i, '🎨'], [/mail|repond/i, '✉️'], [/deploy|serveur|infra/i, '🚀'], [/git|commit|publie/i, '📦']];
function renderAgentsDash() {
  const w = $('#welcome'); if (!w || w.querySelector('#agdash')) return;
  const acts = meta.actions || []; if (!acts.length) return;
  const box = el('div', ''); box.id = 'agdash';
  box.innerHTML = '<h4>Agents prêts à l’emploi</h4><div class="agg">' + acts.map((a, i) => {
    const ic = (AGENT_ICON.find(([re]) => re.test(a.label + ' ' + (a.prompt || ''))) || [0, '🤖'])[1];
    const fam = famOf(a.model || '') || (/sonnet/i.test(a.model || '') ? 'sonnet' : 'opus');
    return '<button class="agc ' + fam + '" data-i="' + i + '" title="' + esc((a.title || '') + '\n' + (a.prompt || '').slice(0, 300)) + '"><span class="agi">' + ic + '</span><b>' + esc(a.label) + '</b><small>' + esc(fam[0].toUpperCase() + fam.slice(1)) + '</small></button>';
  }).join('') + '</div>';
  box.onclick = e => { const b = e.target.closest('.agc'); if (!b) return; const a = acts[Number(b.dataset.i)], p = presetFor(a.model); if (p) newSessions(p.id, 1, a.prompt); };
  const dash = w.querySelector('#dash'); (dash || w).appendChild(box);
}
{ const prev = renderDash; renderDash = function () { prev(); renderAgentsDash(); }; } // eslint-disable-line no-func-assign

// --- 25 : apercu d'un site a droite (bouton 👁 a cote des liens web de la conversation) ---
{
  const pv = el('div', ''); pv.id = 'preview';
  pv.innerHTML = '<div class="pvh"><span class="pvu"></span><a class="pvo" target="_blank" rel="noopener" title="Ouvrir dans un onglet">↗</a><button class="pvx" title="Fermer (Échap)">✕</button></div><iframe sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe><div class="pvn">Si la page reste blanche, le site interdit l’affichage dans une autre page : utilisez ↗.</div>';
  document.body.appendChild(pv);
  const close = () => { pv.classList.remove('on'); pv.querySelector('iframe').src = 'about:blank'; };
  pv.querySelector('.pvx').onclick = close;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pv.classList.contains('on')) close(); });
  document.addEventListener('mousedown', e => { if (pv.classList.contains('on') && !pv.contains(e.target) && !e.target.closest('.pvbtn')) close(); });
  window.openPreview = url => {
    // /brain 19/11 : jamais une page de KloniDesk lui-meme dans l'apercu (allow-scripts + allow-same-origin = plus de cloison) -> onglet
    try { if (new URL(url, location.href).origin === location.origin) { window.open(url, '_blank', 'noopener'); return; } } catch (e) { return; } pv.querySelector('.pvu').textContent = url; pv.querySelector('.pvo').href = url; pv.querySelector('iframe').src = url; pv.classList.add('on'); };
}
function previewButtons(root) {
  for (const a of root.querySelectorAll('a[href^="http"]:not(.rlink)')) {
    if (a.nextSibling && a.nextSibling.classList && a.nextSibling.classList.contains('pvbtn')) continue;
    const b = el('button', 'pvbtn', '👁'); b.type = 'button'; b.title = 'Aperçu à droite';
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); openPreview(a.href); };
    a.after(b);
  }
}

// --- 28 : bloc ```chart {json} -> graphique SVG vivant (survol = valeur) ---
const CH_COL = ['#3c6db0', '#c2603f', '#2a9d8f', '#d9a21b', '#8a5cc2', '#d64545', '#7a8794'];
function chartSvg(c) {
  const labels = (c.labels || []).slice(0, 200), series = (c.series || (c.data ? [{ name: c.title || '', data: c.data }] : [])).slice(0, 7).map(s => ({ name: s.name, data: (s.data || []).slice(0, 200).map(v => Number.isFinite(+v) ? +v : 0) }));
  if (!labels.length || !series.length) throw new Error('labels/series');
  const type = c.type || 'bar', W = 560, H = 230, P = { l: 44, r: 12, t: 14, b: 34 };
  const vals = series.flatMap(s => s.data.map(Number)), max = Math.max(1e-9, ...vals.map(v => type === 'bar' && c.stacked ? 0 : v), c.stacked ? Math.max(...labels.map((_, i) => series.reduce((n, s) => n + (+s.data[i] || 0), 0))) : 0);
  const X = i => P.l + (W - P.l - P.r) * (labels.length === 1 ? 0.5 : i / (labels.length - (type === 'bar' ? 0 : 1))), Y = v => H - P.b - (H - P.t - P.b) * v / max;
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = max * k / 4, y = Y(v); g += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y + '" y2="' + y + '" class="gl"/><text x="' + (P.l - 6) + '" y="' + (y + 4) + '" class="ya">' + (+v.toPrecision(3)) + '</text>'; }
  if (type === 'pie') {
    const s = series[0], tot = s.data.reduce((n, v) => n + +v, 0) || 1; let a0 = -Math.PI / 2, cx = 150, cy = 115, R = 95; g = '';
    s.data.forEach((v, i) => { const a1 = a0 + 2 * Math.PI * v / tot, big = a1 - a0 > Math.PI ? 1 : 0; g += '<path d="M' + cx + ' ' + cy + ' L' + (cx + R * Math.cos(a0)) + ' ' + (cy + R * Math.sin(a0)) + ' A' + R + ' ' + R + ' 0 ' + big + ' 1 ' + (cx + R * Math.cos(a1)) + ' ' + (cy + R * Math.sin(a1)) + 'Z" fill="' + CH_COL[i % 7] + '"><title>' + esc(labels[i] + ' : ' + v + ' (' + Math.round(100 * v / tot) + ' %)') + '</title></path>'; a0 = a1; });
    g += labels.map((l, i) => '<rect x="290" y="' + (30 + i * 20) + '" width="12" height="12" rx="3" fill="' + CH_COL[i % 7] + '"/><text x="308" y="' + (40 + i * 20) + '" class="lg">' + esc(l) + ' — ' + s.data[i] + '</text>').join('');
  } else if (type === 'line') {
    series.forEach((s, k) => { g += '<polyline fill="none" stroke="' + CH_COL[k] + '" stroke-width="2.5" points="' + s.data.map((v, i) => X(i) + ',' + Y(+v)).join(' ') + '"/>' + s.data.map((v, i) => '<circle cx="' + X(i) + '" cy="' + Y(+v) + '" r="4" fill="' + CH_COL[k] + '"><title>' + esc((s.name ? s.name + ' · ' : '') + labels[i] + ' : ' + v) + '</title></circle>').join(''); });
  } else {
    const bw = (W - P.l - P.r) / labels.length, inner = Math.max(4, bw * 0.7 / (c.stacked ? 1 : series.length));
    labels.forEach((l, i) => { let acc = 0; series.forEach((s, k) => { const v = +s.data[i] || 0, x = P.l + bw * i + bw * 0.15 + (c.stacked ? 0 : k * inner), y = Y(c.stacked ? acc + v : v), h = Y(c.stacked ? acc : 0) - y; g += '<rect x="' + x + '" y="' + y + '" width="' + inner + '" height="' + Math.max(0, h) + '" rx="3" fill="' + CH_COL[k] + '"><title>' + esc((s.name ? s.name + ' · ' : '') + l + ' : ' + v) + '</title></rect>'; if (c.stacked) acc += v; }); });
  }
  if (type !== 'pie') g += labels.map((l, i) => '<text x="' + (type === 'bar' ? P.l + (W - P.l - P.r) / labels.length * (i + 0.5) : X(i)) + '" y="' + (H - 12) + '" class="xa">' + esc(String(l).slice(0, 12)) + '</text>').join('');
  const leg = series.length > 1 && type !== 'pie' ? '<div class="chleg">' + series.map((s, k) => '<span><i style="background:' + CH_COL[k] + '"></i>' + esc(s.name || '') + '</span>').join('') + '</div>' : '';
  return '<div class="kchart">' + (c.title ? '<b>' + esc(c.title) + '</b>' : '') + '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img">' + g + '</svg>' + leg + '</div>';
}
function liveCharts(root) {
  for (const code of root.querySelectorAll('pre code.language-chart, pre code.lang-chart, pre.lang-chart')) {
    const pre = code.closest('pre') || code; if (pre.dataset.chart) continue; pre.dataset.chart = '1';
    try { const div = el('div', ''); div.innerHTML = chartSvg(JSON.parse((pre.querySelector('code') || pre).textContent)); pre.replaceWith(div.firstChild); } catch (e) { /* JSON incomplet (en cours d'ecriture) ou faux : on laisse le code */ pre.dataset.chart = ''; }
  }
}
// 04/12 : le bloc ```suite ne sert qu'a fabriquer les boutons (replyChoices) : on ne l'affiche pas
function hideSuite(root) { for (const code of root.querySelectorAll('pre code.language-suite, pre code.lang-suite, pre.lang-suite')) { const pre = code.closest('pre') || code; pre.style.display = 'none'; } }
{ const prev = richLinks; richLinks = function (root) { prev(root); previewButtons(root); liveCharts(root); hideSuite(root); }; } // eslint-disable-line no-func-assign

// --- 26 + 27 : couts - clic sur une barre = detail du jour ; repartition par type de travail ---
{
  const prev = openCosts;
  openCosts = async function (force) { // eslint-disable-line no-func-assign
    await prev.apply(this, arguments);
    const card = $('#costs .card'); if (!card) return;
    if (!card.querySelector('.ctiles')) return; // erreur ou calcul en cours : rien a ajouter (le clic sur une barre est gere par 17-couts.js depuis le 19/11)
    const k = el('div', 'ckind'); k.innerHTML = '<div class="csec">Par type de travail <span>7 derniers jours</span></div><div class="sub2">Calcul…</div>'; card.appendChild(k);
    let r; try { r = await api('/api/costs-kind'); } catch (e) { r = null; }
    if (!r || !r.kinds) { k.innerHTML = '<div class="csec">Par type de travail</div><div class="sub2">Indisponible</div>'; return; }
    const tot = r.kinds.reduce((n, x) => n + x.w, 0) || 1, COL = { discussion: '#d9a21b', code: '#2e9d5b', lecture: '#3c6db0', commandes: '#7a8794', agents: '#8a5cc2', web: '#c2417a', autre: '#b9a37a' };
    k.innerHTML = '<div class="csec">Par type de travail <span>7 derniers jours, ' + r.turns + ' réponses</span></div>' + r.kinds.map(x => '<div class="ckr"><span>' + esc(x.k[0].toUpperCase() + x.k.slice(1)) + '</span><span class="ckb"><i style="width:' + (100 * x.w / tot).toFixed(1) + '%;background:' + (COL[x.k] || '#999') + '"></i></span><b>' + Math.round(100 * x.w / tot) + ' %</b></div>').join('')
      + '<div class="sub2">Part du coût estimée d’après les jetons de chaque réponse (sortie ×5, cache lu ×0,1), selon l’outil utilisé dans la réponse.</div>';
  };
}
