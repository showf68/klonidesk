'use strict';
// ---------- Cout et part du quota (03/12/2026) : cette session (panneau de droite) et la journee (puce du haut) ----------
// Les chiffres viennent de GET /api/quota-share (src/04) : poids = cout equivalent API, converti en % du quota 7 j du compte par un taux MESURE.
// Fournisseurs : Claude = cout + part du quota ; Codex et Google ne donnent pas de cout par session : on affiche leur propre jauge (panneau Ressources) et « n/d ».
let qsData = null;
function qsPct(p) { return p == null ? null : p < 0.1 ? '< 0,1 %' : (p < 10 ? p.toFixed(1).replace('.', ',') : String(Math.round(p))) + ' %'; }
async function loadQs() {
  try { qsData = await api('/api/quota-share'); } catch (e) { return; }
  qsPaintDay(); if (typeof renderInfo === 'function') renderInfo();
}
function qsDayHtml() { const p = qsData && qsData.today && qsPct(qsData.today.pct); return p ? '<span class="dq" title="Part du quota 7 j prise aujourd’hui (mesuree sur le compte)">' + (p[0] === '<' ? '' : '≈ ') + p + '</span>' : ''; }
function qsPaintDay() {
  const c = $('#daychip'); if (!c) return;
  const old = c.querySelector('.dq'); if (old) old.remove();
  c.insertAdjacentHTML('beforeend', qsDayHtml());
}
function costTileHtml(s, d, isCx) {
  if (!s) return '';
  if (s.opencode || d.opencode) {
    const isUltra = !!(d.ocUltra || /^google-ai-plan\//i.test(s.model || d.ocmodel || ''));
    const isFree = !!(d.ocFree || /-free$/i.test(s.model || d.ocmodel || '') || (s.model || d.ocmodel) === 'opencode/big-pickle');
    const oq = isUltra && typeof accData !== 'undefined' && accData && accData.opencode ? accData.opencode.quota : null;
    const fmtP = v => typeof ocPctFmt === 'function' ? ocPctFmt(v) : String(Math.round(v));
    const leftVal = isUltra ? 'Bonus Ultra' : isFree ? '0,00 $' : 'OpenCode';
    const rightVal = isUltra ? (oq && typeof oq.remainingPct === 'number' ? fmtP(oq.remainingPct) + ' % libre' : 'Inclus') : isFree ? 'Gratuit' : '—';
    const leftTip = isUltra ? (typeof ocQuotaTip === 'function' ? ocQuotaTip(oq) : 'Modèle Google AI Ultra via OpenCode (quota mensuel bonus séparé d’Antigravity)') : isFree ? 'Modèle gratuit OpenCode' : 'Session pilotée via OpenCode CLI';
    const rightSub = isUltra ? (oq ? 'quota mensuel Ultra' : 'quota Google AI Ultra') : 'tarif OpenCode';
    return '<section class="cst"><div title="' + esc(leftTip) + '"><span>Cette session</span><b>' + esc(leftVal) + '</b></div>'
      + '<div title="' + esc(leftTip) + '"><span>' + esc(rightSub) + '</span><b>' + esc(rightVal) + '</b></div></section>';
  }
  const fmt = v => v >= 100 ? Math.round(v) + ' $' : v > 0 && v < 0.01 ? '< 0,01 $' : (v || 0).toFixed(2).replace('.', ',') + ' $';
  const q = qsData && qsData.sessions && qsData.sessions[s.id];
  const pv = s.agy ? 'Google' : isCx ? 'Codex' : 'Claude';
  // Claude : cout exact du statut ; Codex : jetons exacts x tarif hypothetique ; Google (agy acp) : jetons exacts x tarif equivalent (ou estimes sur anciennes sessions)
  const exact = !isCx && d.cost != null;
  const ggCost = s.agy && (d.cost > 0 || (s.cost || 0) > 0) ? (d.cost || s.cost) : 0;
  const cost = exact ? fmt(d.cost) : q ? (q.est || isCx ? '≈ ' : '') + fmt(q.w) : ggCost ? '≈ ' + fmt(ggCost) : '—';
  const key = (isCx ? (s.agy ? 'google|' : 'codex|') : 'claude|') + (s.account || d.account || '') + '|' + (s.agy ? consoFamOf(s.model) : '');
  const acc = qsData && qsData.acc && qsData.acc[key];
  let pct = q ? qsPct(q.pct) : null, sub = 'du quota ' + (s.agy ? '' : 'semaine');
  if (!pct) { pct = '—'; sub = !q && !ggCost ? 'aucune réponse mesurée' : acc && acc.k == null ? 'mesure en cours' : sub; }
  const tip = pv === 'Claude' ? 'Cout au tarif API (equivalent, pas une facture)' : pv === 'Codex' ? 'Jetons de Codex x tarif equivalent (hypothese)' : (q && q.est ? 'Jetons estimés × tarif équivalent (ancienne session)' : 'Jetons Antigravity × tarif équivalent (hypothèse)');
  return '<section class="cst"><div title="' + esc(tip) + '"><span>Cette session</span><b>' + esc(cost) + '</b></div>'
    + '<div title="Part du quota du compte prise par cette session (taux mesure sur le compte ; les autres usages du compte, comme CLOK, sont exclus)"><span>' + esc(sub.trim()) + '</span><b>' + (pct !== '—' && pct[0] !== '<' ? '≈ ' : '') + esc(pct) + '</b></div></section>';
}
function consoFamOf(m) { return /claude|gpt/i.test(m || '') ? 'cl' : 'gem'; }
// Section « Consommation par jour » du modal des couts : par fournisseur, ce que Kloni a pris (%), ce que le compte a RECU en plus (CLOK, autres appareils), poids en $ equivalent
function consoDaysHtml(days) {
  if (!Array.isArray(days) || !days.length) return '';
  const f1 = p => p == null ? '—' : p < 0.1 ? '< 0,1' : p < 10 ? p.toFixed(1).replace('.', ',') : String(Math.round(p));
  const usd = v => v >= 100 ? Math.round(v) + ' $' : v.toFixed(2).replace('.', ',') + ' $';
  const today = new Date(); const ymd = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'), t = ymd(today);
  const max = { claude: 1, codex: 1, google: 1 };
  for (const d of days) for (const p of Object.keys(max)) if (d[p]) max[p] = Math.max(max[p], d[p].pct + d[p].other);
  const cell = (d, p) => {
    const c = d[p]; if (!c) return '<td class="cz">—</td>';
    const ck = c.clok ? c.clok.pct : 0, a = 100 * c.pct / max[p], k2 = 100 * ck / max[p], o = 100 * c.other / max[p];
    return '<td><div class="cbarr"><i class="k" style="width:' + a.toFixed(1) + '%"></i><i class="c" style="width:' + k2.toFixed(1) + '%"></i><i class="o" style="width:' + o.toFixed(1) + '%"></i></div><span class="cv"><b>' + (!c.n ? '—' : c.known ? f1(c.pct) + ' %' : '…') + '</b>' + (ck >= 0.3 ? ' <em class="ec" title="Part du quota prise par CLOK ce jour-la (jobs lus dans CLOK.CLOP_JOBS)">+' + f1(ck) + ' CLOK</em>' : '') + (c.other >= 0.5 ? ' <em title="Hausse reelle du quota non expliquee ni par KloniDesk ni par CLOK : autres appareils, claude.ai">+' + f1(c.other) + ' autres</em>' : '') + '<small>' + (c.n ? (c.est ? '≈ ' : '') + usd(c.w) : 'non mesuré') + (c.clok ? ' · CLOK ' + usd(c.clok.w) : '') + '</small></span></td>';
  };
  return '<div class="csec">Quota consommé par jour <span>par fournisseur · KloniDesk, CLOK, autres</span></div>'
    + '<table class="cdays"><thead><tr><th></th><th><i style="background:var(--opus)"></i>Claude</th><th><i style="background:var(--codex)"></i>Codex</th><th><i style="background:#4285f4"></i>Google</th></tr></thead><tbody>'
    + days.slice().reverse().map(d => '<tr><th>' + esc(d.date === t ? 'aujourd’hui' : new Date(d.date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })) + '</th>' + cell(d, 'claude') + cell(d, 'codex') + cell(d, 'google') + '</tr>').join('')
    + '</tbody></table><div class="cnote2">% = part du quota du compte (taux mesuré sur la hausse réelle). <b>CLOK</b> = ticks et jobs CLOP mesurés localement (Codex, Claude, Google). « autres » = hausse réelle non expliquée (claude.ai, autres appareils).</div>';
}
// 24/12 : onglet cache = rien (le serveur recalculait la part de quota de toutes les sessions pour des pages que personne ne regarde) ; rattrape au retour
let qsTickAt = Date.now(); const qsTick = () => { if (document.hidden || Date.now() - qsTickAt < 44000) return; qsTickAt = Date.now(); loadQs(); };
loadQs(); setInterval(qsTick, 45000); document.addEventListener('visibilitychange', qsTick);
