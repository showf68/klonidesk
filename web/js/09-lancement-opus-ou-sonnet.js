'use strict';
// ---------- Lancement : Opus ou Sonnet, toujours dans le depot des profils WT, tout autorise ----------
function presetCls(p) { return /opus/i.test(p.model + p.name) ? 'opus' : 'sonnet'; }
// Deux boites (17/11, demande l’auteur) : Claude a gauche (Fable, Opus, Sonnet), Codex a droite (Astra, Sol, Terra),
// chaque modele sur sa ligne ; barre etroite = la premiere lettre seulement (requete de conteneur en CSS).
function launchBtn(cls, label, attrs, title) {
  return '<button class="lbtn ' + cls + '" ' + attrs + ' title="' + esc(title) + '"><b class="full">' + esc(label) + '</b><b class="ini">' + esc(label[0]) + '</b></button>';
}
function rlActive() { const d = typeof accData !== 'undefined' && accData; return !!(d && (d.list || []).some(a => a.alias === d.active && a.kind === 'routerlab')); }
function codexPaid() { const c = typeof accData !== 'undefined' && accData && accData.codex; return !!(c && (c.list || []).some(a => a.plan && !/free/i.test(a.plan))); }
// modeles Google proposes (boutons de lancement ET menu d'une session Google) : [classe, libelle, identifiant agy, description, sous-titre]
// Ordre : du plus fort a gauche au plus rapide a droite. Gemini et Claude via Google sont separes (quotas distincts).
const GG_MODELS = [
  ['gg-neon', 'Neon', 'gemini-4-neon-high', 'Gemini 4 Neon (le plus fort)', 'le plus fort'],
  ['gg-carbon', 'Carbon', 'gemini-4-carbon-high', 'Gemini 4 Carbon (projets longs)', 'projets longs'],
  ['gg-orch', 'Orchestrator', 'gemini-pro-orchestrator-neon', 'Orchestrator (planif. Neon + exéc. rapide)', 'planif. + exéc.'],
  ['gg-hydrogen', 'Hydrogen', 'gemini-4-hydrogen-medium', 'Gemini 4 Hydrogen (rapide)', 'rapide'],
  ['gg-hydrogen', 'Helium', 'gemini-helium-medium', 'Gemini Helium', 'nouveau'],
  ['gg-opus', 'Opus G', 'claude-opus-5-5-medium', 'Claude Opus 5.5 via Google (quota Claude + GPT)', 'puissant'],
  ['gg-sonnet', 'Sonnet G', 'claude-sonnet-5-5-medium', 'Claude Sonnet 5.5 via Google (quota Claude + GPT)', 'équilibré'],
  ['gg-opus', 'Opus 4.6 G', 'claude-opus-4-6-thinking', 'Claude Opus 4.6 via Google (comptes sans Claude 5.5)', 'puissant'],
  ['gg-sonnet', 'Sonnet 4.6 G', 'claude-sonnet-4-6', 'Claude Sonnet 4.6 via Google (comptes sans Claude 5.5)', 'équilibré'],
];
// modeles Google que le compte Google ACTIF propose ; onlyFam = 'gem' (Gemini seuls) | 'cl' (Claude via Google seuls) | undefined (tous)
function ggShown(onlyFam) {
  const g = typeof accData !== 'undefined' && accData && accData.google, ms = g && g.models;
  const pick = m => {
    const isCl = /claude|gpt/i.test(m[2]);
    if (onlyFam === 'gem' && isCl) return null;
    if (onlyFam === 'cl' && !isCl) return null;
    if (!ms) return /-4-6/.test(m[2]) ? null : m;
    if (ms.includes(m[2])) return m;
    if (m[2] === 'gemini-pro-orchestrator-neon' && ms.includes('gemini-pro-orchestrator')) return [m[0], m[1], 'gemini-pro-orchestrator', 'Orchestrator (planif. Carbon + exéc. rapide)', m[4]];
    const base = m[2].replace(/-(low|medium|high|xhigh)$/, '');
    const alt = ms.find(x => x === base || x.startsWith(base + '-'));
    return alt ? [m[0], m[1], alt, m[3], m[4]] : null;
  };
  return GG_MODELS.map(pick).filter(Boolean);
}
function launchHtml(big) {
  const ps = meta.presets || [], pOpus = ps.find(p => presetCls(p) === 'opus') || ps[0], pSon = ps.find(p => presetCls(p) === 'sonnet') || ps[1] || ps[0];
  // 26/11 : compte actif = secours RouterLab => seulement les modeles RouterLab qui marchent dans Claude Code (pas d'Opus/Sonnet/Fable ni de Codex)
  if (rlActive() && pOpus) { // 26/11 : deux lignes de trois (les moins chers en haut), une pastille de couleur par modele
    const bs = (accData.rlModels || []).map(m => launchBtn('rl rl-' + m.name.toLowerCase(), m.name, 'data-p="' + esc(pOpus.id) + '" data-model="' + esc(m.id) + '"', 'Nouvelle session ' + m.name + ' par RouterLab, payée sur le crédit (crédits par million de jetons, entrée / sortie : ' + m.price + ')'));
    let h = ''; for (let i = 0; i < bs.length; i += 3) h += '<div class="lrow">' + bs.slice(i, i + 3).join('') + '</div>';
    return h;
  }
  const fable = (meta.models || []).find(m => m.key === 'fable');
  const haiku = (meta.models || []).find(m => m.key === 'haiku');
  const tip = ' \u2014 Clic : nouvelle session · Clic molette : nouvelle session + coller · Ctrl+clic : reprendre la session en cours ici (sans la fermer) · Shift+clic : comparer plusieurs modèles';
  // Tous les modeles lancables, a plat : { key, cls, label, attrs, title, group, desc } (sert aux pastilles ET au panneau « ... »)
  const items = [];
  const add = (key, cls, label, attrs, title, group, desc, tier) => items.push({ key, cls, label, attrs: attrs + ' data-key="' + esc(key) + '"', title, group, desc, tier });
  if (fable && pOpus) add('fable', 'fable', 'Fable', 'data-p="' + esc(pOpus.id) + '" data-model="' + esc(fable.id) + '"', 'Nouvelle session ' + fable.name + tip, 'Claude', fable.name + ' : le plus puissant');
  if (pOpus) add('opus', 'opus', 'Opus', 'data-p="' + esc(pOpus.id) + '"', 'Nouvelle session ' + pOpus.name + ' (Alt+O)' + tip, 'Claude', pOpus.name + ' : raisonnement poussé');
  if (pSon) add('sonnet', 'sonnet', 'Sonnet', 'data-p="' + esc(pSon.id) + '"', 'Nouvelle session ' + pSon.name + ' (Alt+S)' + tip, 'Claude', pSon.name + ' : équilibré');
  if (haiku && (pSon || pOpus)) add('haiku', 'haiku', 'Haiku', 'data-p="' + esc((pSon || pOpus).id) + '" data-model="' + esc(haiku.id) + '"', 'Nouvelle session ' + haiku.name + tip, 'Claude', haiku.name + ' : rapide & léger');
  // Codex : le plus recent de chaque famille (Astra, Sol, Terra, Luna)
  if (meta.codex) for (const fam of ['astra', 'sol', 'terra', 'luna']) {
    // 19/11 + 10/12 : version numerique par composantes (gpt-6.10-sol > gpt-6.2-sol > gpt-6-sol)
    const verCmp = (a, b) => {
      const pa = (String(a.slug || '').match(/(\d+(?:\.\d+)*)/) || ['', '0'])[1].split('.').map(Number);
      const pb = (String(b.slug || '').match(/(\d+(?:\.\d+)*)/) || ['', '0'])[1].split('.').map(Number);
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
      return 0;
    };
    const m = (meta.codexModels || []).filter(x => new RegExp('-' + fam + '$', 'i').test(x.slug)).sort((a, b) => verCmp(b, a))[0];
    if (m) add('cx:' + fam, 'codex cx-' + fam, fam[0].toUpperCase() + fam.slice(1), 'data-engine="codex" data-model="' + esc(m.slug) + '"', 'Nouvelle session Codex ' + m.name + tip, 'Codex', m.name);
  }
  // 19/11 : Astra / Sol / Terra TOUJOURS affiches (meme compte Codex gratuit), sous Fable / Opus / Sonnet
  // 30/11 : modeles de l'abonnement Google (agy, 44-comptes-google.js) : Gemini 4 et le Claude de Google (quota separe, jauges du panneau Comptes)
  if (meta.google) for (const [cls, lbl, mid, tp] of ggShown())
    add('gg:' + mid, 'codex ' + cls, lbl, 'data-engine="agy" data-model="' + mid + '"', 'Nouvelle session ' + tp + tip, /neon|carbon|hydrogen|helium|orchestrator/i.test(mid) ? 'Google' : 'ClaudeG', tp.replace(/ \(.*$/, ''));
  // 11/12 : OpenCode CLI (`opencode acp`, pilote Google AI Ultra quota bonus separe + top 3 gratuits OpenCode)
  if (meta.opencode) for (const m of (meta.opencodeModels || [])) {
    const cls = m.tier === 1 ? 'gg-neon' : m.tier === 3 ? 'gg-hydrogen' : 'cx-sol';
    const grp = m.isGoogle ? 'OpenCode' : 'OpenCodeFree';
    add('oc:' + m.id, 'codex ' + cls, m.label || m.id, 'data-engine="opencode" data-model="' + esc(m.id) + '"', 'Nouvelle session OpenCode · ' + (m.name || m.id) + (m.isGoogle ? ' (quota bonus Ultra)' : ' (modèle gratuit OpenCode)') + tip, grp, m.name || m.id, m.tier);
  }
  launchItems = items;
  if (big) { // onglet Lancer : 3 ou 4 cartes moteurs compactes et propres (tient 100% sans scroller)
    const d = typeof accData !== 'undefined' ? accData : null;
    const logos = typeof PROVIDER_LOGOS !== 'undefined' ? PROVIDER_LOGOS : { claude: 'A', codex: 'O', google: 'G', opencode: 'OC' };
    const clList = (d && d.list || []).filter(a => !a.pending);
    const cxList = (d && d.codex && d.codex.list || []).filter(a => !a.pending);
    const ggList = (d && d.google && d.google.list || []).filter(a => !a.pending);
    const clAcc = clList.find(a => a.alias === (d && d.active)) || clList[0];
    const cxAcc = cxList.find(a => a.alias === (d && d.codex && d.codex.active)) || cxList[0];
    const ggAcc = ggList.find(a => a.on) || ggList[0];
    const oc = (d && d.opencode) || (meta && meta.opencode ? { available: true, ultra: false, models: meta.opencodeModels || [] } : null);
    const hasOc = !!(oc && oc.available);
    const qPill = (w, lbl) => {
      if (!w || typeof w.pct !== 'number') return '';
      const cls = w.pct >= 90 ? 'hi' : w.pct >= 70 ? 'md' : 'lo';
      return '<span class="wqp ' + cls + '" title="Quota ' + lbl + ' : ' + w.pct + ' %">' + lbl + ' ' + w.pct + '%</span>';
    };
    const modelBtn = i => {
      const t = tierOf(i), v = lpVer(i);
      return '<button type="button" class="lbtn wmbtn ' + i.cls + ' t' + t + '" ' + i.attrs + ' title="' + esc(i.title) + '">'
        + '<span class="wmn">' + esc(i.label) + '</span>'
        + '<span class="wmm">' + (v ? '<span class="wmv">' + esc(v) + '</span>' : '')
        + '<span class="wmdots" aria-hidden="true">' + [3, 2, 1].map(n => '<i' + (n >= t ? ' class="on"' : '') + '></i>').join('') + '</span></span>'
        + '</button>';
    };
    const card = (prov, cls, title, acc, total, qHtml, groupKey, emptyTxt, addTarget, extraBody) => {
      const its = items.filter(i => i.group === groupKey);
      const body = its.length
        ? '<div class="wmgrid">' + its.map(modelBtn).join('') + '</div>' + (extraBody || '')
        : '<div class="wmempty"><button type="button" class="wmconn" data-wadd="' + esc(addTarget || '1') + '">' + esc(emptyTxt) + '</button></div>';
      const subBtn = '<button type="button" class="wcsub-btn' + (acc ? ' on' : '') + '" data-wtabgo="accounts" title="Gérer les comptes"><i></i><span data-noi18n>' + esc(acc ? acc.alias : 'Connecter') + '</span>' + (total > 1 ? '<em>+' + (total - 1) + '</em>' : '') + qHtml + '</button>';
      return '<section class="wlcard ' + cls + '">'
        + '<header class="wchd"><span class="wclogo">' + (logos[prov] || prov[0].toUpperCase()) + '</span>'
        + '<div class="wct"><b>' + esc(title) + '</b>' + subBtn + '</div>'
        + '<button type="button" class="wcadd" data-wadd="' + esc(addTarget || '1') + '" title="Ajouter un compte">+</button></header>'
        + body + '</section>';
    };
    const ocFreeIts = items.filter(i => i.group === 'OpenCodeFree');
    const ocFreeHtml = ocFreeIts.length
      ? '<div class="waoc-sep">Gratuits</div><div class="wmgrid">' + ocFreeIts.map(modelBtn).join('') + '</div>'
      : '';
    const ocQ = oc && oc.quota;
    const ocPill = oc && oc.ultra
      ? (ocQ && typeof ocQ.pct === 'number'
        ? '<span class="wqp ' + (ocQ.pct >= 95 ? 'hi' : ocQ.pct >= 80 ? 'md' : 'lo') + '" title="' + esc(typeof ocQuotaTip === 'function' ? ocQuotaTip(ocQ) : ('Quota mensuel Ultra : ' + ocQ.pct + ' %')) + '">Mois ' + ocQ.pct + '%</span>'
        : '<span class="wqp lo" title="Quota mensuel bonus séparé d’Antigravity">Ultra</span>')
      : '';
    const ocCard = hasOc
      ? card(
          'opencode', 'pc-opencode', 'OpenCode',
          oc.ultra ? { alias: oc.email || 'Google AI Ultra' } : null,
          oc.ultra ? 1 : 0,
          ocPill,
          'OpenCode', 'Connecter Google AI Ultra', 'opencode',
          (!oc.ultra ? '<div class="wmempty"><button type="button" class="wmconn" data-wadd="opencode">+ Connecter Google AI Ultra</button></div>' : '') + ocFreeHtml
        )
      : '';
    return '<div class="wlgrid' + (hasOc ? ' n4' : '') + '">'
      + card('claude', 'pc-claude', 'Claude', clAcc, clList.length, clAcc ? qPill(clAcc.d7 || clAcc.h5, clAcc.d7 ? '7j' : '5h') : '', 'Claude', 'Connecter Claude', 'claude')
      + card('codex', 'pc-codex', 'Codex', cxAcc, cxList.length, cxAcc ? qPill(cxAcc.d7 || cxAcc.h5, cxAcc.d7 ? '7j' : '5h') : '', 'Codex', 'Connecter ChatGPT', 'codex')
      + card('google', 'pc-google', 'Gemini', ggAcc, ggList.length, ggAcc ? qPill((ggAcc.gem && (ggAcc.gem.d7 || ggAcc.gem.h5)) || (ggAcc.cl && ggAcc.cl.d7), '7j') : '', 'Google', 'Connecter Google', 'google')
      + ocCard
      + '</div>';
  }
  // 08/12 : acces rapide personnalise (plus de remplacement auto par les 3 derniers) : l'utilisateur choisit, glisse depuis « ... » ou retire avec × en mode edition
  const pins = pinnedModels(items);
  const top = pins.map(k => items.find(i => i.key === k)).filter(Boolean);
  const btns = top.length
    ? top.map((i, n) => {
        const rm = launchEdit ? '<span class="lrm" data-rm="' + esc(i.key) + '" title="Retirer de l\u2019accès rapide" role="button" aria-label="Retirer ' + esc(i.label) + '">\u2715</span>' : '';
        return '<button class="lbtn ' + i.cls + ' t' + tierOf(i) + (n === 2 && top.length === 3 ? ' third' : '') + '"' + (launchEdit ? ' draggable="true"' : '') + ' ' + i.attrs + ' title="' + esc(launchEdit ? 'Glisser pour réordonner · × pour retirer' : i.title) + '"><b class="full">' + esc(i.label) + '</b><b class="ini">' + esc(i.label[0]) + '</b>' + rm + '</button>';
      }).join('')
    : '<span class="lempty">Glisse un modèle ici</span>';
  return '<div class="lrow main' + (top.length > 3 ? ' wrap' : '') + '" data-n="' + top.length + '">' + btns
    + '<button type="button" class="lmore' + (launchEdit ? ' on' : '') + '" title="Tous les modèles & éditer l\u2019accès rapide" aria-label="Tous les modèles" aria-haspopup="true">\u22EF</button></div>';
}
// REGLE DE COULEUR PAR PALIER DE PUISSANCE (05/12, l’auteur) : meme couleur pour le meme palier dans toutes les familles.
// Palier 1 (le plus puissant, violet) : Fable, Astra, Neon. Palier 2 (terracotta) : Opus, Sol, Hydrogen. Palier 3 (bleu) : Sonnet, Terra.
// Un nouveau modele = une entree ici (jamais une couleur propre). Couleurs : --t1 / --t2 / --t3 (02-barre-laterale.css).
const TIER = { fable: 1, 'cx:astra': 1, 'gg:neon': 1, 'gg:carbon': 1, 'gg:orch': 2, opus: 2, 'cx:sol': 2, 'gg:hydrogen': 3, 'gg:helium': 3, sonnet: 3, 'cx:terra': 3, haiku: 3, 'cx:luna': 3 };
const TIER_TXT = { 1: 'palier 1 sur 3 : le plus puissant', 2: 'palier 2 sur 3', 3: 'palier 3 sur 3 : le plus léger' };
function tierOf(i) {
  if (i && (i.tier === 1 || i.tier === 2 || i.tier === 3)) return i.tier;
  if (i.key.startsWith('oc:')) return /neon|carbon/i.test(i.key) ? 1 : /hydrogen|flash-lite|mimo|big-pickle/i.test(i.key) ? 3 : 2;
  const k = i.key.startsWith('gg:') ? (/orchestrator/.test(i.key) ? 'gg:orch' : /neon/.test(i.key) ? 'gg:neon' : /carbon/.test(i.key) ? 'gg:carbon' : /hydrogen/.test(i.key) ? 'gg:hydrogen' : /helium/.test(i.key) ? 'gg:helium' : /opus/.test(i.key) ? 'opus' : 'sonnet') : i.key;
  return TIER[k] || 3;
}
let launchItems = [];
// numero de version affiche apres le nom (Fable 5.2, Opus 5.5, Astra 6.2, Neon 4...)
function lpVer(i) { const m = /(\d+(?:\.\d+)?)/.exec((i.desc || '') + ' ' + (i.group === 'Google' ? (/gemini-(\d+)/.exec(i.attrs) || [])[1] || '' : '')); return m ? m[1] : ''; }
function claudeViaGoogle() { try { return localStorage.getItem('kloni.claudevia') === 'google' && launchItems.some(i => i.group === 'ClaudeG'); } catch (e) { return false; } }
function setClaudeVia(v) { try { localStorage.setItem('kloni.claudevia', v); } catch (e) { /* rien */ } const l = $('#launch'); if (l && !$('#lpanel')) { l.innerHTML = launchHtml(false); bindLaunch(l); } }
let launchEdit = false;
function pinnedModels(items) {
  const list = items || launchItems || [];
  try {
    const raw = localStorage.getItem('kloni.pinnedmodels');
    if (raw != null) {
      const a = JSON.parse(raw);
      if (Array.isArray(a)) return a.filter((k, idx) => a.indexOf(k) === idx && list.some(i => i.key === k));
    }
  } catch (e) { /* defaut */ }
  const def = [];
  for (const k of ['opus', 'sonnet', 'fable']) if (list.some(i => i.key === k)) def.push(k);
  return def.slice(0, 3);
}
function savePinned(arr) {
  try { localStorage.setItem('kloni.pinnedmodels', JSON.stringify(arr.slice(0, 6))); } catch (e) { /* rien */ }
  refreshLaunchBar();
}
function addPinned(key, beforeKey) {
  if (!key || !launchItems.some(i => i.key === key)) return;
  let arr = pinnedModels().filter(k => k !== key);
  if (arr.length >= 6) { toast('Maximum 6 modèles en accès rapide (retire-en un avec ×)'); return; }
  const bi = beforeKey ? arr.indexOf(beforeKey) : -1;
  if (bi >= 0) arr.splice(bi, 0, key); else arr.push(key);
  savePinned(arr);
}
function removePinned(key) {
  savePinned(pinnedModels().filter(k => k !== key));
}
function refreshLaunchBar() {
  const l = $('#launch');
  if (l) { l.classList.toggle('editing', launchEdit); l.innerHTML = launchHtml(false); bindLaunch(l); }
  const pan = $('#lpanel');
  if (pan && typeof pan._sync === 'function') pan._sync();
}
function recentModels() { try { return JSON.parse(localStorage.getItem('kloni.recentmodels') || '[]'); } catch (e) { return []; } }
function noteRecent(key) {
  if (!key) return;
  try { localStorage.setItem('kloni.recentmodels', JSON.stringify([key].concat(recentModels().filter(k => k !== key)).slice(0, 6))); } catch (e) { /* rien */ }
  // 08/12 : on ne modifie PLUS la barre d'acces rapide automatiquement (elle reste fixe selon les choix de l'utilisateur)
}
// Gestes sur un bouton modele : clic gauche = normal ; Ctrl+clic = reprendre la session en cours dans une nouvelle session (SANS jamais fermer l'ancienne) ;
// Shift+clic = selection multi-modeles (comparer le meme prompt sur plusieurs modeles en parallele).
// ⛔ Ne JAMAIS capter clic milieu (reserve a 39-raccourcis-souris.js : nouvelle session + coller presse-papiers) ni clic droit (coupure involontaire).
function bindModelGestures(btn, onNormal, onHandoff, onShift) {
  btn.onclick = e => {
    if ((e.ctrlKey || e.metaKey) && onHandoff) { e.preventDefault(); e.stopPropagation(); return onHandoff(e); }
    if (e.shiftKey && onShift) { e.preventDefault(); e.stopPropagation(); return onShift(e); }
    return onNormal(e);
  };
}
// ---------- Multi-modeles Shift+clic (lancer le meme prompt sur plusieurs modeles en parallele) ----------
let multiPick = [];
function multiPayloadOf(key) {
  const it = (launchItems || []).find(i => i.key === key);
  if (!it) return null;
  const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + it.attrs + '></b>';
  let d = Object.assign({}, tmp.firstChild.dataset);
  const vg = viaGoogleItem(d.key);
  if (vg) { tmp.innerHTML = '<b ' + vg.attrs + '></b>'; d = Object.assign({}, tmp.firstChild.dataset); }
  const payload = d.engine
    ? Object.assign({ engine: d.engine === 'opencode' ? 'opencode' : d.engine === 'agy' ? 'agy' : 'codex', cwd: startCwd() }, d.model ? { model: d.model } : {})
    : Object.assign({ preset: d.p, count: 1, cwd: startCwd() }, d.model ? { model: d.model } : {});
  return { key, label: it.label, payload };
}
function syncMultiButtons() {
  document.querySelectorAll('.lbtn[data-key], .lpr[data-key]').forEach(b => {
    const idx = multiPick.indexOf(b.dataset.key);
    b.classList.toggle('mpick', idx >= 0);
    if (idx >= 0) b.dataset.midx = String(idx + 1); else delete b.dataset.midx;
  });
}
function clearMultiPick() {
  multiPick = [];
  syncMultiButtons();
  const bar = $('#multibar'); if (bar) bar.remove();
}
async function runMultiLaunch(prompt) {
  const targets = multiPick.map(multiPayloadOf).filter(Boolean);
  if (!targets.length) return;
  const pan = $('#lpanel'); if (pan) { if (typeof pan._close === 'function') pan._close(); else pan.remove(); }
  clearMultiPick();
  toast('Lancement de ' + targets.length + ' sessions (' + targets.map(t => t.label).join(', ') + ')…');
  const results = await Promise.all(targets.map(t => apiNew(t.payload).then(r => ({ t, r })).catch(e => ({ t, r: { error: e.message } }))));
  const created = results.filter(x => x.r && x.r.id);
  const failed = results.filter(x => !x.r || !x.r.id);
  if (!created.length) { toast('Échec du lancement multi-modèles'); return; }
  openSession(created[0].r.id);
  const txt = String(prompt || '').trim();
  if (txt) {
    const browser = typeof myMachine === 'function' ? myMachine() : undefined;
    await Promise.all(created.map(x => api('/api/send', { id: x.r.id, text: txt, browser }).catch(() => null)));
  }
  const names = created.map(x => x.t.label).join(', ');
  const failMsg = failed.length ? ' · échec : ' + failed.map(x => x.t.label).join(', ') : '';
  toast(created.length + ' session' + (created.length > 1 ? 's lancées' : ' lancée') + ' en parallèle (' + names + ')' + failMsg);
}
function renderMultiBar() {
  syncMultiButtons();
  let bar = $('#multibar');
  if (!multiPick.length) { if (bar) bar.remove(); return; }
  const prevVal = bar && bar.querySelector('textarea')
    ? bar.querySelector('textarea').value
    : (typeof input !== 'undefined' && input && input.value ? input.value : '');
  if (!bar) {
    bar = el('div', ''); bar.id = 'multibar'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'Comparer plusieurs modèles');
    document.body.appendChild(bar);
  }
  const chips = multiPick.map(k => {
    const it = (launchItems || []).find(i => i.key === k);
    const lbl = it ? it.label : k;
    return '<span class="mchip" data-noi18n>' + esc(lbl) + '<button type="button" data-mk="' + esc(k) + '" title="Retirer">\u2715</button></span>';
  }).join('');
  const n = multiPick.length;
  bar.innerHTML = '<div class="mb-hd"><b>Comparer (' + n + ')</b><div class="mb-chips">' + chips + '</div><small>Shift+clic sur d’autres modèles pour ajouter</small></div>'
    + '<div class="mb-row"><textarea id="multiinp" rows="2" dir="auto" placeholder="Même consigne envoyée en parallèle à ces ' + n + ' modèles… (Entrée = lancer, Échap = annuler)"></textarea>'
    + '<div class="mb-acts"><button type="button" class="mb-go">' + (prevVal.trim() ? 'Lancer ' + n : 'Lancer ' + n) + '</button><button type="button" class="mb-x" title="Annuler (Échap)">Annuler</button></div></div>';
  const ta = bar.querySelector('#multiinp');
  ta.value = prevVal;
  const goBtn = bar.querySelector('.mb-go');
  const syncGo = () => { goBtn.textContent = (ta.value.trim() ? 'Envoyer à ' : 'Ouvrir ') + n; };
  syncGo();
  ta.oninput = syncGo;
  ta.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearMultiPick(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); runMultiLaunch(ta.value); }
  };
  goBtn.onclick = () => runMultiLaunch(ta.value);
  bar.querySelector('.mb-x').onclick = clearMultiPick;
  bar.querySelectorAll('.mchip button').forEach(b => { b.onclick = () => toggleMultiModel(b.dataset.mk); });
  setTimeout(() => ta.focus(), 0);
}
function toggleMultiModel(key) {
  if (!key || !(launchItems || []).some(i => i.key === key)) return;
  const i = multiPick.indexOf(key);
  if (i >= 0) multiPick.splice(i, 1);
  else {
    if (multiPick.length >= 6) { toast('Maximum 6 modèles en parallèle'); return; }
    multiPick.push(key);
  }
  renderMultiBar();
}
// 05/12 : compte Claude = un compte Google (panneau Comptes) => Opus / Sonnet lancent le Claude de Google (agy)
function viaGoogleItem(key) {
  if (!claudeViaGoogle() || (key !== 'opus' && key !== 'sonnet')) return null;
  return launchItems.find(i => i.group === 'ClaudeG' && new RegExp(key, 'i').test(i.attrs)) || null;
}
function launchFrom(d, prompt, account) {
  const vg = viaGoogleItem(d.key);
  if (vg) { const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + vg.attrs + '></b>'; d = Object.assign({}, tmp.firstChild.dataset); }
  noteRecent(d.key);
  const it = (launchItems || []).find(i => i.key === d.key);
  launchLabelNext = it ? it.label : '';
  return d.engine ? newCodex(prompt || null, d.model, d.engine, account) : newSessions(d.p, 1, prompt || null, d.model, account);
}
// Panneau « ... » : tous les modeles, par famille ; mode Edition pour glisser vers l'acces rapide ou cliquer pour epingler/retirer
function openLaunchPanel(anchor) {
  const old = $('#lpanel'); if (old) { launchEdit = false; old.remove(); refreshLaunchBar(); return; }
  const pan = el('div', '', ''); pan.id = 'lpanel'; pan.setAttribute('role', 'menu');
  const groups = [['Claude', 'Anthropic'], ['Codex', 'OpenAI'], ['Google', 'Google'], ['OpenCode', 'OpenCode · Ultra bonus'], ['OpenCodeFree', 'OpenCode · Gratuits']];
  const viaG = claudeViaGoogle();
  const gAcc = (typeof accData !== 'undefined' && accData && accData.google && (accData.google.list || []).find(a => a.on)) || null;
  let outside, esc2;
  const close = () => {
    const wasEdit = launchEdit; launchEdit = false;
    pan.remove();
    if (outside) document.removeEventListener('mousedown', outside, true);
    if (esc2) document.removeEventListener('keydown', esc2, true);
    if (wasEdit) refreshLaunchBar();
  };
  outside = e => {
    const l = $('#launch');
    if (pan.contains(e.target) || anchor.contains(e.target)) return;
    if (launchEdit && l && l.contains(e.target)) return; // en mode edition : laisser cliquer × et glisser dans la barre du haut
    close();
  };
  esc2 = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  function renderPanel() {
    const pins = pinnedModels();
    let h = '<div class="lph"><b>Nouvelle session</b><div class="lph-acts"><button type="button" class="lpedit' + (launchEdit ? ' on' : '') + '" title="Personnaliser les modèles en accès rapide en haut à gauche">' + (launchEdit ? '\u2713 Terminé' : '\u270E Modifier') + '</button><button type="button" class="lpx" aria-label="Fermer">\u2715</button></div></div>';
    if (launchEdit) h += '<div class="lphint">Glisse un modèle vers la barre en haut à gauche (ou clique pour épingler/retirer) · clique <b>×</b> en haut pour enlever.</div>';
    for (const [g, name] of groups) {
      let its = launchItems.filter(i => i.group === g);
      let acct = '';
      if (g === 'Claude' && viaG) {
        const cg = launchItems.filter(i => i.group === 'ClaudeG');
        its = ['opus', 'sonnet'].map(f => { const m = cg.find(i => new RegExp(f, 'i').test(i.attrs)); const base = launchItems.find(i => i.key === f); return m && base ? Object.assign({}, m, { label: base.label, cls: base.cls }) : null; }).filter(Boolean);
        acct = '<small class="lpv">via Google' + (gAcc ? ' \u00b7 ' + esc(gAcc.alias) : '') + '</small>';
      }
      if (!its.length) continue;
      const cols = its.length === 4 ? 2 : Math.min(its.length, 3);
      h += '<div class="lpg"><b>' + esc(name) + '</b>' + acct + '</div><div class="lpl" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))">' + its.map(i => {
        const t = tierOf(i), isPin = pins.includes(i.key);
        const badge = launchEdit ? '<span class="lppin">' + (isPin ? '\u2713' : '+') + '</span>' : (isPin ? '<span class="lppin on" title="Épinglé en accès rapide">\u2605</span>' : '');
        return '<button type="button" class="lpr t' + t + (isPin ? ' pinned' : '') + '" draggable="true" role="menuitem" data-key="' + esc(i.key) + '" title="' + esc(launchEdit ? 'Glisser vers la barre du haut ou cliquer pour ' + (isPin ? 'retirer' : 'ajouter') : i.title + ' (' + TIER_TXT[t] + ')') + '">' + badge + '<span class="lpn">' + esc(i.label) + '</span><span class="lpm"><span class="lpver">' + esc(lpVer(i)) + '</span><span class="lpp" aria-hidden="true">' + [3, 2, 1].map(n => '<i' + (n >= t ? ' class="on"' : '') + '></i>').join('') + '</span></span>' + '</button>';
      }).join('') + '</div>';
    }
    h += '<div class="lpf"><button type="button" class="lpdir" title="' + esc(startCwd()) + '"><i>\uD83D\uDCC1</i><span class="lpdn" data-noi18n>' + esc(cwdName(startCwd())) + '</span><small>dossier de départ</small><span class="lpc">\u203A</span></button></div>';
    pan.innerHTML = h;
    pan.classList.toggle('editing', launchEdit);
    pan.querySelector('.lpx').onclick = close;
    pan.querySelector('.lpedit').onclick = e => { e.stopPropagation(); launchEdit = !launchEdit; refreshLaunchBar(); };
    pan.querySelector('.lpdir').onclick = () => { close(); cwdOpen(anchor); };
    pan.querySelectorAll('.lpr').forEach(b => {
      const key = b.dataset.key;
      b.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/kloni-model', key);
        e.dataTransfer.effectAllowed = 'copyMove';
        const l = $('#launch'); if (l) l.classList.add('drop-model');
      });
      b.addEventListener('dragend', () => {
        const l = $('#launch'); if (l) l.classList.remove('drop-model');
      });
      bindModelGestures(b,
        () => {
          if (launchEdit) {
            if (pinnedModels().includes(key)) removePinned(key); else addPinned(key);
            return;
          }
          const it = launchItems.find(i => i.key === key); close(); if (!it) return;
          const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + it.attrs + '></b>'; launchFrom(tmp.firstChild.dataset);
        },
        () => {
          if (launchEdit) return;
          const it = launchItems.find(i => i.key === key); close(); if (!it) return;
          if (cur && typeof engHandoff === 'function') return engHandoff(it.key);
          const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + it.attrs + '></b>'; launchFrom(tmp.firstChild.dataset);
        },
        () => {
          if (launchEdit) return;
          toggleMultiModel(key);
        }
      );
    });
    syncMultiButtons();
  }
  pan._sync = renderPanel;
  pan._close = close;
  document.body.appendChild(pan);
  renderPanel();
  const r = anchor.getBoundingClientRect();
  pan.style.left = Math.max(8, Math.min(r.left, innerWidth - pan.offsetWidth - 8)) + 'px';
  pan.style.top = Math.min(r.bottom + 8, innerHeight - pan.offsetHeight - 8) + 'px';
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', esc2, true); }, 0);
}
function actionsHtml() {
  return (meta.actions || []).map((a, i) => '<button class="abtn ' + (a.model === 'opus' ? 'opus' : 'sonnet') + '" draggable="true" data-a="' + i + '" title="' + esc((a.title || a.prompt) + ' \u2014 clic : ' + (a.model === 'opus' ? 'Opus' : 'Sonnet') + ' ; glisser sur Opus / Sonnet pour choisir') + '">' + esc(a.label) + '</button>').join('');
}
// Lancement d'une action : reuseEmpty = une session ouverte VIDE (l'affichee d'abord, sinon la 1re) la recoit, quel que soit son modele ;
// sinon nouvelle session (modele de l'action, Sonnet par defaut).
function runAction(a) {
  if (a.reuseEmpty) {
    const live = x => x && x.empty && !x.done && (x.agy || (x.engine || 'claude') === 'claude');
    const t = sessions.find(x => x.id === cur && live(x)) || sessions.find(live);
    if (t) { openSession(t.id); return api('/api/send', { id: t.id, text: a.prompt }); }
  }
  const p = presetFor(a.model); if (p) return newSessions(p.id, 1, a.prompt, '', '', true); // auto : Google si l'abonnement Claude est fini
}
function presetFor(model) { return (meta.presets || []).find(p => presetCls(p) === (model === 'opus' ? 'opus' : 'sonnet')); }
function bindLaunch(root) {
  root.querySelectorAll('.lmore').forEach(b => { b.onclick = () => openLaunchPanel(b); });
  // Zone de depot sur la barre d'acces rapide (#launch) : glisser un modele depuis « ... » ou reordonner
  if (root.id === 'launch') {
    root.ondragover = e => { if (e.dataTransfer && e.dataTransfer.types.includes('text/kloni-model')) { e.preventDefault(); root.classList.add('drop-model'); } };
    root.ondragleave = e => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop-model'); };
    root.ondrop = e => {
      if (!e.dataTransfer || !e.dataTransfer.types.includes('text/kloni-model')) return;
      e.preventDefault(); root.classList.remove('drop-model');
      const key = e.dataTransfer.getData('text/kloni-model');
      const over = e.target.closest && e.target.closest('.lbtn');
      addPinned(key, over && over.dataset.key !== key ? over.dataset.key : null);
    };
  }
  root.querySelectorAll('.lbtn').forEach(b => {
    const rm = b.querySelector('.lrm');
    if (rm) rm.onclick = e => { e.preventDefault(); e.stopPropagation(); removePinned(rm.dataset.rm); };
    if (launchEdit && root.id === 'launch') {
      b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/kloni-model', b.dataset.key); e.dataTransfer.effectAllowed = 'move'; root.classList.add('drop-model'); });
      b.addEventListener('dragend', () => root.classList.remove('drop-model'));
    }
    bindModelGestures(b,
      e => {
        if (launchEdit && root.id === 'launch') return;
        return launchFrom(b.dataset);
      },
      () => {
        if (launchEdit && root.id === 'launch') return;
        if (cur && b.dataset.key && typeof engHandoff === 'function') return engHandoff(b.dataset.key);
        return launchFrom(b.dataset);
      },
      () => {
        if (launchEdit && root.id === 'launch') return;
        if (b.dataset.key) toggleMultiModel(b.dataset.key);
      }
    );
    b.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/kloni-action') || e.dataTransfer.types.includes('text/kloni-model')) { e.preventDefault(); b.classList.add('drop'); } });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', e => {
      if (e.dataTransfer.types.includes('text/kloni-model') && root.id === 'launch') {
        e.preventDefault(); e.stopPropagation(); b.classList.remove('drop'); root.classList.remove('drop-model');
        const key = e.dataTransfer.getData('text/kloni-model');
        addPinned(key, b.dataset.key !== key ? b.dataset.key : null);
        return;
      }
      e.preventDefault(); b.classList.remove('drop');
      const a = (meta.actions || [])[Number(e.dataTransfer.getData('text/kloni-action'))];
      if (a) launchFrom(b.dataset, a.prompt);
    });
  });
  root.querySelectorAll('.abtn').forEach(b => {
    const a = (meta.actions || [])[Number(b.dataset.a)];
    b.onclick = () => runAction(a);
    b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/kloni-action', b.dataset.a); e.dataTransfer.effectAllowed = 'copy'; document.body.classList.add('dragging'); });
    b.addEventListener('dragend', () => document.body.classList.remove('dragging'));
  });
  syncMultiButtons();
}
// 03/12 (l’auteur : « j'appuie plusieurs fois sur Sonnet et ca ne s'ouvre pas, je dois attendre ») : retour IMMEDIAT au clic (ecran « Ouverture de ... » avec chargement),
// un seul lancement a la fois (sinon chaque clic de plus creait une session de plus), erreur affichee et retour a l'accueil.
let launchPending = false;
function launching(label) {
  showWelcome(); $('#ttl').textContent = 'Nouvelle session';
  if (typeof unmountInlineSettings === 'function') unmountInlineSettings();
  conv.innerHTML = '<div id="welcome" class="launching"><div class="lspin"></div><h2>Ouverture de ' + esc(label || 'la session') + '…</h2><p>La session s’ouvre dans un instant.</p></div>';
}
async function launchRun(label, f) {
  if (launchPending) { toast('Ouverture déjà en cours…'); return; }
  launchPending = true; launching(label);
  try { await f(); } finally { setTimeout(() => { launchPending = false; }, 1200); } // 1,2 s de garde apres l'ouverture : un double-clic ne cree pas une 2e session
}
let launchLabelNext = '';
const launchLbl = () => { const l = launchLabelNext; launchLabelNext = ''; return l; };
function newCodex(prompt, model, engine, account) { return launchPending ? launchRun('', null) : launchRun(launchLbl(), () => newCodexGo(prompt, model, engine, account)); }
function newSessions(presetId, count, prompt, model, account, auto) { return launchPending ? launchRun('', null) : launchRun(launchLbl(), () => newSessionsGo(presetId, count, prompt, model, account, auto)); }
async function newCodexGo(prompt, model, engine, account) {
  const r = await apiNew(Object.assign({ engine: engine === 'opencode' ? 'opencode' : engine === 'agy' ? 'agy' : 'codex', cwd: startCwd() }, model ? { model } : {}, account ? { account } : {}));
  if (!r.id) { toast('Echec : ' + (r.error || '?')); showWelcome(); return; }
  openSession(r.id);
  if (prompt) await api('/api/send', { id: r.id, text: prompt });
}
async function newSessionsGo(presetId, count, prompt, model, account, auto) {
  const r = await apiNew(Object.assign({ preset: presetId, count, cwd: startCwd() }, model ? { model } : {}, account ? { account } : {}, auto ? { auto: 1 } : {}));
  if (!r.id) { toast('Echec : ' + (r.error || '?')); showWelcome(); return; }
  openSession(r.id);
  if (prompt) { await api('/api/send', { id: r.id, text: prompt }); }
}
function welcomeEnginesHtml() {
  const d = typeof accData !== 'undefined' ? accData : null;
  const cl = d && d.list && d.list.find(a => a.alias === d.active && !a.pending);
  const cx = d && d.codex && d.codex.available && d.codex.list && d.codex.list.find(a => a.alias === d.codex.active && !a.pending);
  const gg = d && d.google && d.google.available && d.google.list && d.google.list.find(a => a.on && !a.pending);
  const pill = (cls, name, who) => '<button type="button" class="wep ' + cls + (who ? ' on' : '') + '" data-wacc="1">'
    + '<i></i><b>' + name + '</b><span>' + esc(who || 'connecter') + '</span></button>';
  const miss = (meta && (!meta.claude || !meta.codex || !meta.google)) ? '<button type="button" class="wep-tools" data-wupd="1">Outils CLI</button>' : '';
  return pill('pc-c', 'Claude', cl && cl.alias)
    + pill('pc-x', 'Codex', cx && cx.alias)
    + pill('pc-g', 'Gemini', gg && gg.alias)
    + '<button type="button" class="wep-add" data-wadd="1">+ Comptes</button>' + miss;
}
let lastHomeCur = null, homeTab = 'launch';
function switchHomeTab(name) {
  const valid = ['launch', 'accounts', 'stats', 'prefs'];
  homeTab = valid.includes(name) ? name : 'launch';
  const w = $('#welcome'); if (!w) return;
  w.querySelectorAll('.wtab').forEach(b => {
    const on = b.dataset.wtab === homeTab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  w.querySelectorAll('.wpane').forEach(p => p.classList.toggle('on', p.dataset.wpane === homeTab));
  if (homeTab === 'prefs' && typeof mountInlineSettings === 'function') mountInlineSettings();
}
// Resets en reserve sur la carte de l'accueil (22/12 : visibles seulement dans la fiche du panneau) ; clic = fiche du compte
function waResets(a) {
  const g = a.grants || [];
  if (!g.length) return '';
  const n = f => g.filter(f).reduce((s, x) => s + x.left, 0), full = n(x => !x.fable), fable = n(x => x.fable);
  const first = Math.min(...g.map(x => Date.parse(x.endsAt)));
  const txt = [full ? full + ' reset' + (full > 1 ? 's' : '') : '', fable ? fable + ' reset' + (fable > 1 ? 's' : '') + ' Fable' : ''].filter(Boolean).join(' + ');
  return '<button type="button" class="waresets" data-wgrant="' + esc(a.alias) + '" title="Voir et utiliser">&#8635; ' + txt + ' · avant le ' + new Date(first).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + '</button>';
}
function welcomeAccountsHtml() {
  const d = typeof accData !== 'undefined' ? accData : null;
  const logos = typeof PROVIDER_LOGOS !== 'undefined' ? PROVIDER_LOGOS : { claude: 'A', codex: 'O', google: 'G', opencode: 'OC' };
  const clList = (d && d.list || []).filter(a => !a.pending);
  const cxList = (d && d.codex && d.codex.list || []).filter(a => !a.pending);
  const ggList = (d && d.google && d.google.list || []).filter(a => !a.pending);
  const oc = (d && d.opencode) || (meta && meta.opencode ? { available: true, ultra: false, models: meta.opencodeModels || [] } : null);
  const hasOc = !!(oc && oc.available);
  const clActive = d && d.active, cxActive = d && d.codex && d.codex.active;
  const totalCnt = clList.length + cxList.length + ggList.length + (hasOc && oc.ultra ? 1 : 0);
  const badge = document.getElementById('wtab-acc-cnt');
  if (badge) { badge.textContent = String(totalCnt); badge.style.display = totalCnt ? '' : 'none'; }
  const bar = (lbl, w) => {
    const p = w && typeof w.pct === 'number' ? Math.max(0, Math.min(100, w.pct)) : null;
    const lv = p === null ? 'na' : p >= 90 ? 'hi' : p >= 70 ? 'md' : 'lo';
    return '<div class="wabar ' + lv + '"><span>' + lbl + '</span><div class="watrk"><i style="width:' + (p === null ? 0 : p) + '%"></i></div><b>' + (p === null ? '—' : p + '%') + '</b></div>';
  };
  const col = (prov, cls, title, sub, list, cta) => {
    const rows = list.length ? list.map(a => {
      const on = prov === 'claude' ? a.alias === clActive : prov === 'codex' ? a.alias === cxActive : !!a.on;
      const bars = prov === 'google'
        ? bar('G 5h', a.gem && a.gem.h5) + bar('G 7j', a.gem && a.gem.d7) + (a.cl ? bar('C 7j', a.cl.d7) : '')
        : bar('5 h', a.h5) + bar('7 j', a.d7);
      return '<div class="wacard wcchip' + (on ? ' on' : '') + '" data-wcprov="' + prov + '" data-wcalias="' + esc(a.alias) + '" title="' + esc(on ? 'Compte actif' : 'Cliquer pour activer ce compte') + '">'
        + '<div class="wahd"><button type="button" class="wcchip-sel" title="' + esc(on ? 'Compte actif' : 'Activer ce compte') + '"><i></i><span data-noi18n>' + esc(a.alias) + '</span>' + (on ? '<em class="waact">actif</em>' : '') + '</button>'
        + '<button type="button" class="wcchip-ic wcchip-ren" title="Renommer">&#9998;</button>'
        + '<button type="button" class="wcchip-ic wcchip-del" title="Supprimer (2 clics)">&#10005;</button></div>'
        + '<div class="wabars">' + bars + '</div>' + (prov === 'claude' ? waResets(a) : '') + '</div>';
    }).join('') : '<div class="waempty">Aucun compte connecté.</div>';
    return '<section class="wlcard ' + cls + ' wacol">'
      + '<header class="wchd"><span class="wclogo">' + (logos[prov] || prov[0].toUpperCase()) + '</span>'
      + '<div class="wct"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></div>'
      + '<button type="button" class="wrgbtn" data-wreg="' + esc(prov) + '" title="Réglages de ' + esc(title) + '" aria-label="Réglages">&#9881;</button></header>'
      + '<div class="walist">' + rows + '</div>'
      + '<button type="button" class="wmconn" data-wadd="' + esc(prov) + '">' + esc(cta) + '</button>'
      + '</section>';
  };
  const ocCol = (() => {
    if (!hasOc) return '';
    const ms = Array.isArray(oc.models) ? oc.models : [];
    const gNames = ms.filter(m => m.isGoogle).map(m => m.label || m.id).join(' · ');
    const fNames = ms.filter(m => !m.isGoogle).map(m => m.label || m.id).join(' · ');
    const fmtTok = n => !n ? '0' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
    const u = oc.usage || {};
    const q = oc.quota || null;
    const ocBarHtml = (() => {
      if (!q || typeof q.pct !== 'number') return '';
      const p = Math.max(0, Math.min(100, typeof q.pctExact === 'number' ? q.pctExact : q.pct));
      const lv = p >= 95 ? 'hi' : p >= 80 ? 'md' : 'lo';
      const pTxt = typeof ocPctFmt === 'function' ? ocPctFmt(p) + '%' : Math.round(p) + '%';
      const tip = typeof ocQuotaTip === 'function' ? ocQuotaTip(q) : '';
      const rst = q.resetsAt && typeof accWhen === 'function' ? accWhen(q.resetsAt) : '';
      const mods = typeof ocModelsBarHtml === 'function' ? ocModelsBarHtml(q) : '';
      return '<div class="wabars" title="' + esc(tip) + '"><div class="wabar ' + lv + '"><span>Mois</span><div class="watrk"><i style="width:' + p + '%"></i></div><b>' + esc(pTxt) + '</b></div></div>'
        + (rst ? '<div class="waoc-rst">' + esc(rst) + (q.stale ? ' · cache' : '') + '</div>' : '')
        + mods;
    })();
    const usageHtml = '<div class="waoc-usage">'
      + '<span>Ultra : <b>' + fmtTok(u.ultraTokens) + ' tok</b></span>'
      + '<span>Gratuits : <b>' + fmtTok(u.freeTokens) + ' tok</b></span>'
      + '</div>';
    const body = oc.ultra
      ? '<div class="wacard on">'
        + '<div class="wahd"><span class="wcchip-sel"><i></i><span data-noi18n>' + esc(oc.email || 'Google AI Ultra') + '</span><em class="waact">actif</em></span>'
        + '<button type="button" class="wcchip-ic ocrefresh" title="Actualiser le quota, les modèles et compteurs OpenCode">&#8635;</button></div>'
        + ocBarHtml
        + usageHtml
        + '<div class="waoc-meta">' + (gNames ? 'Ultra : <b>' + esc(gNames) + '</b>' : 'Quota mensuel bonus séparé') + (fNames ? '<br>Gratuits : <b>' + esc(fNames) + '</b>' : '') + '</div></div>'
      : '<div class="waempty">Google AI Ultra non connecté.<br><small>Connecte <b>ravyhelg</b> pour débloquer Neon / Carbon / Hydrogen en quota mensuel séparé.</small>' + (fNames ? '<br><small>Gratuits prêts : <b>' + esc(fNames) + '</b></small>' : '') + '</div>';
    return '<section class="wlcard pc-opencode wacol">'
      + '<header class="wchd"><span class="wclogo">' + (logos.opencode || 'OC') + '</span>'
      + '<div class="wct"><b>OpenCode</b><small>Pilote Ultra + top gratuits</small></div><button type="button" class="wrgbtn" data-wreg="opencode" title="Réglages de OpenCode" aria-label="Réglages">&#9881;</button></header>'
      + '<div class="walist">' + body + '</div>'
      + '<button type="button" class="wmconn" data-wadd="opencode">' + (oc.ultra ? 'Reconnecter Google AI Ultra' : '+ Connecter Google AI Ultra') + '</button>'
      + '</section>';
  })();
  return '<div class="wlgrid' + (hasOc ? ' n4' : '') + '">'
    + col('claude', 'pc-claude', 'Claude', 'Fable, Opus, Sonnet · claude.ai', clList, '+ Connecter Claude')
    + col('codex', 'pc-codex', 'Codex', 'Astra, Sol, Terra · ChatGPT', cxList, '+ Connecter ChatGPT')
    + col('google', 'pc-google', 'Gemini', 'Neon, Hydrogen + Claude · Google', ggList, '+ Connecter Google')
    + ocCol
    + '</div>';
}
function goHome(toggleBack, tab) {
  if (tab) homeTab = tab;
  if (cur) {
    lastHomeCur = cur;
    showWelcome();
    if (typeof renderLive === 'function') renderLive();
    return;
  }
  if (toggleBack && !tab && lastHomeCur && sessions.some(s => s.id === lastHomeCur)) {
    openSession(lastHomeCur);
    return;
  }
  showWelcome();
  if (typeof renderLive === 'function') renderLive();
}
{
  const hb = $('#homebtn');
  if (hb) hb.onclick = () => goHome(true);
  document.addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'h') { e.preventDefault(); goHome(true); }
  });
}
function bindWelcomeEngines(root) {
  if (!root) return;
  root.querySelectorAll('[data-wacc]').forEach(b => { b.onclick = () => { const ab = $('#accbtn'); if (ab) ab.click(); }; });
  root.querySelectorAll('[data-wtab]').forEach(b => { b.onclick = () => switchHomeTab(b.dataset.wtab); });
  root.querySelectorAll('[data-wtabgo]').forEach(b => { b.onclick = e => { e.stopPropagation(); switchHomeTab(b.dataset.wtabgo); }; });
  root.querySelectorAll('[data-wback]').forEach(b => { b.onclick = () => { const id = b.dataset.wback; if (id && sessions.some(s => s.id === id)) openSession(id); }; });
  root.querySelectorAll('[data-wgrant]').forEach(b => { b.onclick = e => { e.stopPropagation(); accOpen = 'c:' + b.dataset.wgrant; accPanel.classList.add('on'); renderAcc(); }; });
  root.querySelectorAll('[data-wadd]').forEach(add => {
    add.onclick = e => {
      e.stopPropagation();
      const target = add.dataset.wadd && add.dataset.wadd !== '1' ? add.dataset.wadd : '';
      if (typeof openAccountsHub === 'function') return openAccountsHub(target);
      if (typeof accPanel !== 'undefined') { accOpen = null; accPanel.classList.add('on'); if (typeof renderAcc === 'function') renderAcc(); if (target === 'opencode' && typeof ocForm === 'function') ocForm(); else if (typeof accChooser === 'function') accChooser(target); }
    };
  });
  root.querySelectorAll('[data-wreg]').forEach(b => { b.onclick = e => { e.stopPropagation(); if (typeof openEngineSettings === 'function') openEngineSettings(b.dataset.wreg); }; });
  root.querySelectorAll('[data-wnews]').forEach(b => { b.onclick = () => { if (typeof openNouveautes === 'function') openNouveautes(); }; });
  root.querySelectorAll('[data-wupd]').forEach(upd => { upd.onclick = () => { if (typeof openUpdatesPanel === 'function') openUpdatesPanel(); }; });
  root.querySelectorAll('[data-wset]').forEach(b => { b.onclick = () => { if (typeof openSettings === 'function') openSettings(b.dataset.wset || ''); }; });
  root.querySelectorAll('[data-wcosts]').forEach(b => { b.onclick = () => { if (typeof openCosts === 'function') openCosts(false); }; });
  root.querySelectorAll('[data-wtasks]').forEach(b => { b.onclick = () => { if (typeof openTasks === 'function') openTasks(); }; });
  // Gestion directe des comptes dans l'onglet Comptes (changer actif en cliquant n'importe ou sur la carte, renommer, supprimer 2 clics)
  root.querySelectorAll('.wcchip').forEach(chip => {
    const prov = chip.dataset.wcprov, alias = chip.dataset.wcalias;
    const activate = async () => {
      if (chip.classList.contains('on')) return;
      const op = prov === 'claude' ? 'use' : prov === 'codex' ? 'cx-use' : 'gg-use';
      const r = await api('/api/account', { op, alias }).catch(e => ({ error: e.message }));
      if (r && r.error) return toast(r.error);
      if (prov === 'claude' && typeof setClaudeVia === 'function') setClaudeVia('anthropic');
      toast('Compte actif : ' + alias);
      if (typeof loadAcc === 'function') loadAcc();
    };
    chip.onclick = e => {
      if (e.target && e.target.closest && e.target.closest('.wcchip-ren, .wcchip-del, input')) return;
      activate();
    };
    const sel = chip.querySelector('.wcchip-sel');
    if (sel) sel.onclick = e => { e.stopPropagation(); activate(); };
    const ren = chip.querySelector('.wcchip-ren');
    if (ren) ren.onclick = async e => {
      e.stopPropagation();
      const next = prompt('Nouveau nom pour « ' + alias + ' » :', alias);
      if (!next || next.trim() === alias) return;
      const op = prov === 'claude' ? 'rename' : prov === 'codex' ? 'cx-rename' : 'gg-rename';
      const r = await api('/api/account', { op, alias, to: next.trim() }).catch(err => ({ error: err.message }));
      if (r && r.error) return toast(r.error);
      toast('Compte renommé : ' + next.trim());
      if (typeof loadAcc === 'function') loadAcc();
    };
    const del = chip.querySelector('.wcchip-del');
    if (del) del.onclick = async e => {
      e.stopPropagation();
      if (!del.classList.contains('armed')) {
        del.classList.add('armed'); del.textContent = 'Suppr ?';
        setTimeout(() => { if (del.isConnected) { del.classList.remove('armed'); del.innerHTML = '&#10005;'; } }, 3500);
        return;
      }
      const op = prov === 'claude' ? 'remove' : prov === 'codex' ? 'cx-remove' : 'gg-remove';
      const r = await api('/api/account', { op, alias }).catch(err => ({ error: err.message }));
      if (r && r.error) return toast(r.error);
      toast('Compte supprimé : ' + alias);
      if (typeof loadAcc === 'function') loadAcc();
    };
  });
}
function showWelcome() {
  if (typeof unmountInlineSettings === 'function') unmountInlineSettings();
  if (es) es.close(); es = null; saveDraft(); cur = null; liveSid = null; st = newState();
  $('#livebar').style.display = 'none';
  $('#ttl').textContent = 'Accueil'; setStatus('');
  $('#composer').style.display = 'none';
  conv.classList.remove('center');
  const backSess = lastHomeCur && sessions.find(s => s.id === lastHomeCur);
  const isBypass = (((meta.presets || [])[0] || {}).mode === 'bypassPermissions');
  const permTxt = isBypass ? 'Tout autorisé' : 'Validation manuelle';
  const d = typeof accData !== 'undefined' ? accData : null;
  const totalAccs = ((d && d.list || []).filter(a => !a.pending).length)
    + ((d && d.codex && d.codex.list || []).filter(a => !a.pending).length)
    + ((d && d.google && d.google.list || []).filter(a => !a.pending).length)
    + (d && d.opencode && d.opencode.available && d.opencode.ultra ? 1 : 0);
  const icoBolt = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';
  const icoAcc = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>';
  const icoGear = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.09a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  const icoUpd = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 1-9 9 9 9 0 0 1-6.36-2.64L3 16"/><path d="M3 12a9 9 0 0 1 9-9 9 9 0 0 1 6.36 2.64L21 8"/><path d="M3 21v-5h5M21 3v5h-5"/></svg>';
  const icoCost = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m7 14 4-4 4 3 5-6"/></svg>';
  const icoTask = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const icoDir = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
  const dirFull = startCwd(), dirShort = String(dirFull || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || shortCwd(dirFull);
  const tabBtn = (id, ico, lbl, badge) => '<button type="button" class="wtab' + (homeTab === id ? ' on' : '') + '" data-wtab="' + id + '" role="tab" aria-selected="' + (homeTab === id ? 'true' : 'false') + '">' + ico + '<span>' + lbl + '</span>' + (badge || '') + '</button>';
  conv.innerHTML = '<div id="welcome">'
    + '<header class="whead">'
    + '<div class="whead-top">'
    + '<div class="whero-l">'
    + '<img class="wlogo" src="/icon-512.png" alt="">'
    + '<h2>Accueil</h2>'
    + '<button type="button" class="cwdlink wchip" data-noi18n title="' + esc('Dossier de départ : ' + (dirFull || '')) + '">' + icoDir + '<span>' + esc(dirShort) + '</span><b>▾</b></button>'
    + '<button type="button" class="wchip wperm' + (isBypass ? ' on' : '') + '" data-wtabgo="prefs" title="Permissions par défaut">' + esc(permTxt) + '</button>'
    + (backSess ? '<button type="button" class="wchip wback" data-wback="' + esc(backSess.id) + '" title="Revenir à cette session">← <span data-noi18n>' + esc(backSess.title || 'Session') + '</span></button>' : '')
    + '</div>'
    + '<div class="whead-r">'
    + '<button type="button" class="wtbtn" data-wtasks="1">' + icoTask + '<span>Tâches</span></button>'
    + '<button type="button" class="wtbtn" data-wnews="1">' + icoUpd + '<span>Nouveautés</span></button>'
    + '<button type="button" class="wtbtn" data-wreg="kloni" title="Dictée : mots à reconnaître et corrections">' + icoUpd + '<span>Dictée</span></button>'
    + '<button type="button" class="wtbtn" data-wupd="1">' + icoUpd + '<span>Outils</span></button>'
    + '</div>'
    + '</div>'
    + '<nav class="wtabs" role="tablist" aria-label="Sections de l’accueil">'
    + tabBtn('launch', icoBolt, 'Lancer', '')
    + tabBtn('accounts', icoAcc, 'Comptes', '<em id="wtab-acc-cnt" class="wtab-cnt"' + (totalAccs ? '' : ' style="display:none"') + '>' + totalAccs + '</em>')
    + tabBtn('stats', icoCost, 'Statistiques', '')
    + tabBtn('prefs', icoGear, 'Réglages', '')
    + '</nav>'
    + '</header>'
    + '<div class="wpane' + (homeTab === 'launch' ? ' on' : '') + '" data-wpane="launch">'
    + '<div class="launch" id="wlaunch">' + launchHtml(true) + '</div>'
    + '<div id="wlaunch-kpis"></div>'
    + '<div class="actions">' + actionsHtml() + '</div>'
    + '</div>'
    + '<div class="wpane' + (homeTab === 'accounts' ? ' on' : '') + '" data-wpane="accounts">'
    + '<div id="waccounts">' + welcomeAccountsHtml() + '</div>'
    + '</div>'
    + '<div class="wpane' + (homeTab === 'stats' ? ' on' : '') + '" data-wpane="stats"><div id="wstats"></div></div>'
    + '<div class="wpane' + (homeTab === 'prefs' ? ' on' : '') + '" data-wpane="prefs"><div id="wprefs"></div></div>'
    + '</div>';
  bindLaunch($('#welcome'));
  bindWelcomeEngines($('#welcome'));
  if (homeTab === 'prefs' && typeof mountInlineSettings === 'function') mountInlineSettings();
  updateTop({ title: 'Accueil' }); refreshStatus();
  renderLive();
}
async function resume(h, cwd) {
  const existing = sessions.find(s => s.claudeSession === h.id || (h.engine && s.codexThread === h.id));
  if (existing) { if (typeof setSideTab === 'function') setSideTab('open', false); return openSession(existing.id); }
  const r = await api('/api/new', h.engine ? { resumeEngine: h.id, title: h.title } : { cwd, resume: h.id, title: h.title });
  if (r.id) { if (typeof setSideTab === 'function') setSideTab('open', false); openSession(r.id); } else toast('Echec : ' + (r.error || '?'));
}
