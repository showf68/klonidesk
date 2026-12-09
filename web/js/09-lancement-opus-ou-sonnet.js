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
  const tip = ' \u2014 Clic : nouvelle session · Clic molette : nouvelle session + coller · Ctrl+clic : reprendre la session en cours ici (sans la fermer)';
  // Tous les modeles lancables, a plat : { key, cls, label, attrs, title, group, desc } (sert aux pastilles ET au panneau « ... »)
  const items = [];
  const add = (key, cls, label, attrs, title, group, desc) => items.push({ key, cls, label, attrs: attrs + ' data-key="' + esc(key) + '"', title, group, desc });
  if (fable && pOpus) add('fable', 'fable', 'Fable', 'data-p="' + esc(pOpus.id) + '" data-model="' + esc(fable.id) + '"', 'Nouvelle session ' + fable.name + tip, 'Claude', fable.name + ' : le plus puissant');
  if (pOpus) add('opus', 'opus', 'Opus', 'data-p="' + esc(pOpus.id) + '"', 'Nouvelle session ' + pOpus.name + ' (Alt+O)' + tip, 'Claude', pOpus.name + ' : raisonnement poussé');
  if (pSon) add('sonnet', 'sonnet', 'Sonnet', 'data-p="' + esc(pSon.id) + '"', 'Nouvelle session ' + pSon.name + ' (Alt+S)' + tip, 'Claude', pSon.name + ' : rapide');
  // Codex : le plus recent de chaque famille (la liste de Codex est rangee du plus recent au plus ancien)
  if (meta.codex) for (const fam of ['astra', 'sol', 'terra']) {
    // 19/11 : la version la PLUS HAUTE de la famille (gpt-6.2-sol > gpt-6.1-sol > gpt-6-sol), pas l'ordre de la liste
    const ver = x => Number((x.slug.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    const m = (meta.codexModels || []).filter(x => new RegExp('-' + fam + '$', 'i').test(x.slug)).sort((a, b) => ver(b) - ver(a))[0];
    if (m) add('cx:' + fam, 'codex cx-' + fam, fam[0].toUpperCase() + fam.slice(1), 'data-engine="codex" data-model="' + esc(m.slug) + '"', 'Nouvelle session Codex ' + m.name + tip, 'Codex', m.name);
  }
  // 19/11 : Astra / Sol / Terra TOUJOURS affiches (meme compte Codex gratuit), sous Fable / Opus / Sonnet
  // 30/11 : modeles de l'abonnement Google (agy, 44-comptes-google.js) : Gemini 4 et le Claude de Google (quota separe, jauges du panneau Comptes)
  if (meta.google) for (const [cls, lbl, mid, tp] of ggShown())
    add('gg:' + mid, 'codex ' + cls, lbl, 'data-engine="agy" data-model="' + mid + '"', 'Nouvelle session ' + tp + tip, /neon|carbon|hydrogen|orchestrator/i.test(mid) ? 'Google' : 'ClaudeG', tp.replace(/ \(.*$/, ''));
  launchItems = items;
  if (big) { // accueil : tout, par familles (comme avant)
    const grp = g => items.filter(i => i.group === g).map(i => launchBtn(i.cls + ' t' + tierOf(i), i.label, i.attrs, i.title)).join('');
    return '<div class="lrow">' + grp('Claude') + '</div>' + (grp('Codex') ? '<div class="lrow cx">' + grp('Codex') + '</div>' : '') + (grp('Google') ? '<div class="lrow cx">' + grp('Google') + '</div>' : '');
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
const TIER = { fable: 1, 'cx:astra': 1, 'gg:neon': 1, 'gg:carbon': 1, 'gg:orch': 2, opus: 2, 'cx:sol': 2, 'gg:hydrogen': 3, sonnet: 3, 'cx:terra': 3 };
const TIER_TXT = { 1: 'palier 1 sur 3 : le plus puissant', 2: 'palier 2 sur 3', 3: 'palier 3 sur 3 : le plus léger' };
function tierOf(i) { const k = i.key.startsWith('gg:') ? (/orchestrator/.test(i.key) ? 'gg:orch' : /neon/.test(i.key) ? 'gg:neon' : /carbon/.test(i.key) ? 'gg:carbon' : /hydrogen/.test(i.key) ? 'gg:hydrogen' : /opus/.test(i.key) ? 'opus' : 'sonnet') : i.key; return TIER[k] || 3; }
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
// Gestes sur un bouton modele : clic gauche = normal ; Ctrl+clic = reprendre la session en cours dans une nouvelle session (SANS jamais fermer l'ancienne).
// ⛔ Ne JAMAIS capter clic milieu (reserve a 39-raccourcis-souris.js : nouvelle session + coller presse-papiers) ni clic droit (coupure involontaire).
function bindModelGestures(btn, onNormal, onHandoff) {
  btn.onclick = e => {
    if ((e.ctrlKey || e.metaKey) && onHandoff) { e.preventDefault(); e.stopPropagation(); return onHandoff(e); }
    return onNormal(e);
  };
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
  const groups = [['Claude', 'Anthropic'], ['Codex', 'OpenAI'], ['Google', 'Google']];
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
        }
      );
    });
  }
  pan._sync = renderPanel;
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
    const live = x => x && x.empty && !x.done && (x.engine || 'claude') === 'claude';
    const t = sessions.find(x => x.id === cur && live(x)) || sessions.find(live);
    if (t) { openSession(t.id); return api('/api/send', { id: t.id, text: a.prompt }); }
  }
  const p = presetFor(a.model); if (p) return newSessions(p.id, 1, a.prompt);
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
}
// 03/12 (l’auteur : « j'appuie plusieurs fois sur Sonnet et ca ne s'ouvre pas, je dois attendre ») : retour IMMEDIAT au clic (ecran « Ouverture de ... » avec chargement),
// un seul lancement a la fois (sinon chaque clic de plus creait une session de plus), erreur affichee et retour a l'accueil.
let launchPending = false;
function launching(label) {
  showWelcome(); $('#ttl').textContent = 'Nouvelle session';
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
function newSessions(presetId, count, prompt, model, account) { return launchPending ? launchRun('', null) : launchRun(launchLbl(), () => newSessionsGo(presetId, count, prompt, model, account)); }
async function newCodexGo(prompt, model, engine, account) {
  const r = await apiNew(Object.assign({ engine: engine === 'agy' ? 'agy' : 'codex', cwd: startCwd() }, model ? { model } : {}, account ? { account } : {}));
  if (!r.id) { toast('Echec : ' + (r.error || '?')); showWelcome(); return; }
  openSession(r.id);
  if (prompt) await api('/api/send', { id: r.id, text: prompt });
}
async function newSessionsGo(presetId, count, prompt, model, account) {
  const r = await apiNew(Object.assign({ preset: presetId, count, cwd: startCwd() }, model ? { model } : {}, account ? { account } : {}));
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
function bindWelcomeEngines(root) {
  if (!root) return;
  root.querySelectorAll('[data-wacc]').forEach(b => { b.onclick = () => { const ab = $('#accbtn'); if (ab) ab.click(); }; });
  const add = root.querySelector('[data-wadd]');
  if (add) add.onclick = e => {
    e.stopPropagation();
    if (typeof openAccountsHub === 'function') return openAccountsHub();
    if (typeof accPanel !== 'undefined') { accOpen = null; accPanel.classList.add('on'); if (typeof renderAcc === 'function') renderAcc(); if (typeof accChooser === 'function') accChooser(); }
  };
  const upd = root.querySelector('[data-wupd]');
  if (upd) upd.onclick = () => { if (typeof openUpdatesPanel === 'function') openUpdatesPanel(); };
}
function showWelcome() {
  if (es) es.close(); es = null; saveDraft(); cur = null; liveSid = null; st = newState();
  $('#livebar').style.display = 'none';
  $('#ttl').textContent = 'Nouvelle session'; setStatus('');
  $('#composer').style.display = 'none';
  conv.classList.add('center');
  const permTxt = (((meta.presets || [])[0] || {}).mode === 'bypassPermissions') ? 'tout autorisé' : 'demande avant d’agir';
  conv.innerHTML = '<div id="welcome">'
    + '<div class="whd"><h2>Nouvelle session</h2><div id="weng" class="weng">' + welcomeEnginesHtml() + '</div></div>'
    + '<p><span>Claude, Codex et Gemini dans le même espace —</span> <button type="button" class="cwdlink" data-noi18n title="Changer le dossier de départ">📁 ' + esc(shortCwd(startCwd())) + ' ▾</button><span> · ' + permTxt + '.</span></p>'
    + '<div class="launch">' + launchHtml(true) + '</div><div class="actions">' + actionsHtml() + '</div></div>';
  bindLaunch($('#welcome'));
  bindWelcomeEngines($('#welcome'));
  updateTop({ title: 'Nouvelle session' }); refreshStatus();
  renderLive();
}
async function resume(h, cwd) {
  const existing = sessions.find(s => s.claudeSession === h.id);
  if (existing) return openSession(existing.id);
  const r = await api('/api/new', { cwd, resume: h.id, title: h.title });
  if (r.id) openSession(r.id); else toast('Echec : ' + (r.error || '?'));
}
