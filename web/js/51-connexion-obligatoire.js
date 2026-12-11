'use strict';
// ---------- Assistant de 1er lancement & Centre de gestion des comptes (refonte 09/12/2026) ----------
// Charge a la demande (module lazy `login-gate`) :
//  1) Au 1er lancement (0 compte connecte) : bienvenue, 14 langues, choix dossier, connexion Claude/Codex/Gemini, bouton Demarrer.
//  2) Depuis « + Ajouter » / « + Comptes » (mode gestion) : memes 3 cartes avec jauges en direct, renommer (crayon), supprimer (croix) et ajout.
let loginGateOn = false, lgManageMode = false, lgState = null, lgAcc = null, lgPollT = 0, lgLastSig = '', lgCheckSeq = 0, lgLastReady = null, lgKeyBound = false;

function lgHasAnyAccount(st) {
  return !!(st && (st.claude || st.codex || st.google || st.opencode));
}
function lgSig(st, acc) {
  const pick = (arr, kind) => (arr || []).map(a => {
    if (kind === 'gg') return [a.alias, a.on, a.pending, a.gem && a.gem.h5 && a.gem.h5.pct, a.gem && a.gem.d7 && a.gem.d7.pct, a.cl && a.cl.h5 && a.cl.h5.pct, a.cl && a.cl.d7 && a.cl.d7.pct, a.error || ''];
    return [a.alias, a.pending, a.h5 && a.h5.pct, a.d7 && a.d7.pct, a.credit && a.credit.left, a.error || ''];
  });
  return JSON.stringify([
    st ? [!!st.claude, !!st.codex, !!st.google, !!st.opencode, st.claudeAccount || '', st.codexAccount || '', st.googleAccount || '', st.opencodeAccount || '', st.claudeInstalled !== false, !!st.codexInstalled, !!st.googleInstalled, !!st.opencodeInstalled, st.googleDiscover || []] : null,
    acc ? [acc.active, pick(acc.list, 'cl'), acc.codex && acc.codex.active, pick(acc.codex && acc.codex.list, 'cx'), acc.google && acc.google.active, pick(acc.google && acc.google.list, 'gg'), acc.opencode ? [!!acc.opencode.available, !!acc.opencode.ultra, acc.opencode.email || '', (acc.opencode.models || []).length] : null] : null,
  ]);
}

async function loginGateCheck(force) {
  const seq = ++lgCheckSeq;
  let st, acc;
  try {
    [st, acc] = await Promise.all([
      api('/api/login-state'),
      api('/api/accounts').catch(() => null),
    ]);
  } catch (e) { return; }
  if (seq !== lgCheckSeq || !st || typeof st.need !== 'boolean') return;
  lgState = st;
  if (acc) { lgAcc = acc; if (typeof accData !== 'undefined') accData = acc; }
  let keepOnboarding = false;
  try { keepOnboarding = sessionStorage.getItem('kloni.onboarding') === '1'; } catch (e) { /* stockage ferme */ }
  if ((st.need || keepOnboarding) && !loginGateOn) {
    loginGateShow(st, false);
  } else if (loginGateOn) {
    const host = document.getElementById('lg-cards');
    if (host && host.querySelector('input.lg-ren-inp')) return; // ne pas ecraser un renommage en cours
    const sig = lgSig(st, lgAcc);
    if (force || sig !== lgLastSig) { lgLastSig = sig; lgRenderCards(st, lgAcc); }
    lgRenderStart(st);
  }
}

function loginGateClose() {
  if (!loginGateOn) return;
  const g = document.getElementById('logingate');
  if (g) g.remove();
  loginGateOn = false;
  lgManageMode = false;
  lgLastSig = '';
  lgLastReady = null;
  document.body.classList.remove('login-gate');
  if (lgPollT) { clearInterval(lgPollT); lgPollT = 0; }
  try { sessionStorage.removeItem('kloni.onboarding'); } catch (e) { /* ok */ }
  if (typeof loadAcc === 'function') loadAcc();
}

async function lgInstallCli(target, label, btn) {
  const prog = document.getElementById('lg-prog');
  if (btn) { btn.disabled = true; btn.textContent = 'Installation…'; }
  if (prog) { prog.className = 'lg-prog on'; prog.textContent = 'Installation de ' + label + ' en cours…'; }
  try {
    let r = await api('/api/updates', { target, action: 'install' });
    let finished = !(r && r.jobId);
    if (r && r.jobId) {
      for (let i = 0; i < 180; i++) {
        await new Promise(x => setTimeout(x, 1500));
        const j = await api('/api/updates?job=' + encodeURIComponent(r.jobId)).catch(() => null);
        if (j && j.done) { r = j; finished = true; break; }
      }
    }
    if (!finished) {
      if (prog) { prog.className = 'lg-prog on err'; prog.textContent = 'Installation de ' + label + ' trop longue : vérifiez votre connexion puis réessayez.'; }
      if (btn) { btn.disabled = false; btn.textContent = 'Réessayer'; }
      return;
    }
    if (!r || !r.ok) {
      if (prog) { prog.className = 'lg-prog on err'; prog.textContent = 'Échec de l’installation de ' + label + ' : ' + ((r && (r.error || r.out)) || 'erreur inconnue'); }
      if (btn) { btn.disabled = false; btn.textContent = 'Réessayer'; }
      return;
    }
    if (prog) { prog.className = 'lg-prog on ok'; prog.textContent = label + ' installé. Actualisation…'; }
    await loginGateCheck(true);
    try { meta = await api('/api/meta'); } catch (e) { /* ok */ }
  } catch (e) {
    if (prog) { prog.className = 'lg-prog on err'; prog.textContent = 'Erreur réseau : ' + e.message; }
    if (btn) { btn.disabled = false; btn.textContent = 'Réessayer'; }
  }
}

function lgLogo(key) {
  if (typeof PROVIDER_LOGOS !== 'undefined' && PROVIDER_LOGOS[key]) return PROVIDER_LOGOS[key];
  return key[0].toUpperCase();
}

function lgBarHtml(lbl, w) {
  const p = w && typeof w.pct === 'number' ? Math.max(0, Math.min(100, w.pct)) : null;
  const cls = p === null ? 'na' : p >= 90 ? 'hi' : p >= 70 ? 'md' : 'lo';
  return '<span class="lg-g ' + cls + '" title="' + esc(lbl + ' : ' + (p === null ? 'non mesuré' : p + ' %')) + '">'
    + '<span class="lg-gl">' + esc(lbl) + '</span>'
    + '<span class="lg-gb"><i style="width:' + (p === null ? 0 : p) + '%"></i></span>'
    + '<em class="lg-gp">' + (p === null ? '?' : p + '%') + '</em>'
    + '</span>';
}

function lgAccountsHtml(prov, list, activeAlias) {
  const readyList = Array.isArray(list) ? list.filter(a => !a.pending) : [];
  if (!readyList.length) return '';
  return '<div class="lg-acclist">' + readyList.map(a => {
    const isAct = prov === 'google' ? !!a.on : a.alias === activeAlias;
    const canDel = !a.pending && a.kind !== 'main';
    let gauges = '';
    if (a.pending) {
      gauges = '<div class="lg-gauges"><span class="lg-pend">connexion en cours…</span></div>';
    } else if (a.kind === 'routerlab') {
      const left = a.credit && a.credit.left !== undefined ? '≈ ' + Number(a.credit.left).toFixed(2) + ' $' : 'mesure…';
      gauges = '<div class="lg-gauges"><span class="lg-pend">' + esc(left) + '</span></div>';
    } else if (prov === 'google') {
      const gBars = [];
      if (a.gem && a.gem.h5) gBars.push(lgBarHtml('G 5h', a.gem.h5));
      if (a.gem && a.gem.d7) gBars.push(lgBarHtml('G 7j', a.gem.d7));
      if (a.cl && a.cl.h5) gBars.push(lgBarHtml('C 5h', a.cl.h5));
      if (a.cl && a.cl.d7) gBars.push(lgBarHtml('C 7j', a.cl.d7));
      gauges = gBars.length
        ? '<div class="lg-gauges">' + gBars.join('') + '</div>'
        : '<div class="lg-gauges"><span class="lg-pend">' + esc(a.error || 'mesure en cours…') + '</span></div>';
    } else {
      const bars = [];
      if (a.h5 || !a.d7) bars.push(lgBarHtml('5h', a.h5));
      bars.push(lgBarHtml('7j', a.d7));
      gauges = '<div class="lg-gauges">' + bars.join('') + '</div>';
    }
    return '<div class="lg-acc' + (isAct ? ' act' : '') + '" data-prov="' + prov + '" data-a="' + esc(a.alias) + '">'
      + '<div class="lg-acc-top">'
      + '<span class="lg-acc-nm" data-noi18n title="' + esc(a.email || a.alias) + '">' + esc(a.alias) + '</span>'
      + (isAct ? '<span class="lg-dot" title="Compte actif"></span>' : '')
      + '<button type="button" class="lg-ic lg-ren" title="Renommer" aria-label="Renommer">&#9998;</button>'
      + (canDel ? '<button type="button" class="lg-ic lg-del" title="Supprimer" aria-label="Supprimer">&#10005;</button>' : '')
      + '</div>'
      + gauges
      + '</div>';
  }).join('') + '</div>';
}

function lgRenderCards(st, acc) {
  const host = document.getElementById('lg-cards');
  if (!host) return;
  const checkSvg = '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>';
  const clList = (acc && Array.isArray(acc.list) && acc.list.length) ? acc.list : (st.claude && st.claudeAccount ? [{ alias: st.claudeAccount }] : []);
  const cxList = (acc && acc.codex && Array.isArray(acc.codex.list) && acc.codex.list.length) ? acc.codex.list : (st.codex && st.codexAccount ? [{ alias: st.codexAccount }] : []);
  const ggList = (acc && acc.google && Array.isArray(acc.google.list) && acc.google.list.length) ? acc.google.list : (st.google && st.googleAccount ? [{ alias: st.googleAccount, on: true }] : []);

  const card = (cls, prov, logoKey, name, sub, installed, connected, accsHtml, btnId, btnLabel, instTarget, instLabel, extra) => {
    const stBadge = connected
      ? '<span class="lg-st done">' + checkSvg + '<span>Connecté</span></span>'
      : '<span class="lg-st ' + (installed ? 'ok' : 'miss') + '">' + (installed ? 'CLI prêt' : 'CLI absent') + '</span>';
    const cta = connected
      ? '<button id="' + btnId + '" class="lg-cta addmore" type="button">+ Ajouter un autre compte</button>'
      : installed
        ? '<button id="' + btnId + '" class="lg-cta" type="button">' + btnLabel + '</button>'
        : '<button id="' + btnId + '-inst" class="lg-cta inst" data-inst="' + instTarget + '" data-lbl="' + esc(instLabel) + '" type="button">Installer ' + esc(instLabel) + '</button>';
    return '<section class="lg-p ' + cls + (connected ? ' connected' : '') + '">'
      + '<div class="lg-ph">'
      + '<span class="pl">' + lgLogo(logoKey) + '</span>'
      + '<div class="lg-pt"><b>' + name + '</b>' + stBadge + '</div>'
      + '</div>'
      + '<p class="lg-sub">' + sub + '</p>'
      + accsHtml
      + cta
      + (extra || '')
      + '</section>';
  };
  const disc = (st.googleInstalled && Array.isArray(st.googleDiscover) && st.googleDiscover.length)
    ? '<div class="lg-disc"><span>Déjà sur ce PC :</span>' + st.googleDiscover.map(n => '<button type="button" class="lg-imp" data-a="' + esc(n) + '">+ ' + esc(n) + '</button>').join('') + '</div>'
    : '';
  const oc = (acc && acc.opencode) || (st.opencodeInstalled ? { available: true, ultra: !!st.opencode, email: st.opencodeAccount || '', models: [] } : null);
  const hasOc = !!(oc && oc.available);
  const ocConnected = !!(hasOc && (oc.ultra || st.opencode));
  const ocModelsTxt = hasOc && Array.isArray(oc.models) && oc.models.length ? oc.models.filter(m => m.isGoogle).map(m => m.label || m.id).join(' · ') : '';
  const fmtOcTok = n => !n ? '0' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
  const ocU = oc && oc.usage ? oc.usage : null;
  const ocUsageTxt = ocU ? ('Ultra ' + fmtOcTok(ocU.ultraTokens) + ' · Gratuits ' + fmtOcTok(ocU.freeTokens) + ' tok') : (ocModelsTxt ? 'Quota bonus · ' + ocModelsTxt : 'Quota mensuel bonus séparé');
  const ocAccsHtml = ocConnected
    ? '<div class="lg-acclist"><div class="lg-acc act"><div class="lg-acc-top"><span class="lg-acc-nm" data-noi18n>' + esc(oc.email || 'Google AI Ultra') + '</span><span class="lg-dot" title="Google AI Ultra actif"></span></div><div class="lg-gauges"><span class="lg-pend">' + esc(ocUsageTxt) + '</span></div></div></div>'
    : '';
  const ocCard = hasOc
    ? '<section class="lg-p p-opencode' + (ocConnected ? ' connected' : '') + '">'
      + '<div class="lg-ph"><span class="pl">' + lgLogo('opencode') + '</span>'
      + '<div class="lg-pt"><b>OpenCode</b>' + (ocConnected ? '<span class="lg-st done">' + checkSvg + '<span>Connecté</span></span>' : '<span class="lg-st ok">CLI prêt</span>') + '</div></div>'
      + '<p class="lg-sub">Neon, Carbon, Hydrogen · Pilote Ultra (quota séparé)</p>'
      + ocAccsHtml
      + '<button id="lg-oc" class="lg-cta' + (ocConnected ? ' addmore' : '') + '" type="button">' + (ocConnected ? 'Reconnecter Google AI Ultra' : 'Connecter Google AI Ultra') + '</button>'
      + '</section>'
    : '';
  host.classList.toggle('n4', hasOc);
  host.innerHTML =
    card('p-claude', 'claude', 'claude', 'Claude', 'Fable, Opus, Sonnet · claude.ai', st.claudeInstalled !== false, !!st.claude || clList.some(a => !a.pending), lgAccountsHtml('claude', clList, acc && acc.active), 'lg-c', 'Se connecter avec claude.ai', 'claude', 'Claude Code')
    + card('p-codex', 'codex', 'codex', 'Codex', 'Astra, Sol, Terra · ChatGPT', !!st.codexInstalled, !!st.codex || cxList.some(a => !a.pending), lgAccountsHtml('codex', cxList, acc && acc.codex && acc.codex.active), 'lg-x', 'Se connecter avec ChatGPT', 'codex', 'Codex')
    + card('p-google', 'google', 'google', 'Gemini', 'Neon, Hydrogen + Claude · Google', !!st.googleInstalled, !!st.google || ggList.some(a => !a.pending), lgAccountsHtml('google', ggList, acc && acc.google && acc.google.active), 'lg-g', 'Se connecter avec Google', 'agy', 'Antigravity', disc)
    + ocCard;

  const bc = document.getElementById('lg-c'); if (bc) bc.onclick = () => accForm('login');
  const bx = document.getElementById('lg-x'); if (bx) bx.onclick = () => cxForm();
  const bg = document.getElementById('lg-g'); if (bg) bg.onclick = () => ggForm();
  const boc = document.getElementById('lg-oc'); if (boc && typeof ocForm === 'function') boc.onclick = () => ocForm();
  host.querySelectorAll('button[data-inst]').forEach(b => {
    b.onclick = () => lgInstallCli(b.dataset.inst, b.dataset.lbl, b);
  });
  host.querySelectorAll('button.lg-imp').forEach(b => {
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Connexion…';
      const r = await api('/api/account', { op: 'gg-import', alias: b.dataset.a }).catch(e => ({ error: e.message }));
      if (r && r.error) { toast(r.error); b.disabled = false; b.textContent = '+ ' + b.dataset.a; return; }
      toast('Compte Google connecté : ' + b.dataset.a);
      loginGateCheck(true);
    };
  });
  // Renommer un compte inline
  host.querySelectorAll('.lg-ren').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      const row = btn.closest('.lg-acc'), nm = row && row.querySelector('.lg-acc-nm');
      if (!row || !nm || row.querySelector('input.lg-ren-inp')) return;
      const prov = row.dataset.prov, alias = row.dataset.a;
      const op = prov === 'codex' ? 'cx-rename' : prov === 'google' ? 'gg-rename' : 'rename';
      nm.innerHTML = '<input class="lg-ren-inp" maxlength="24" value="' + esc(alias) + '">';
      const inp = nm.querySelector('input');
      inp.focus(); inp.select();
      let doneOnce = false;
      const finish = async ok => {
        if (doneOnce) return; doneOnce = true;
        const nv = inp.value.trim();
        if (ok && nv && nv !== alias) {
          const r = await api('/api/account', { op, alias, to: nv }).catch(err => ({ error: err.message }));
          if (r && r.error) toast(r.error);
          else toast('Compte renommé : ' + nv);
        }
        loginGateCheck(true);
      };
      inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); };
      inp.onblur = () => finish(true);
    };
  });
  // Supprimer un compte (confirmation 2 clics)
  host.querySelectorAll('.lg-del').forEach(btn => {
    btn.onclick = async e => {
      e.stopPropagation();
      const row = btn.closest('.lg-acc'); if (!row) return;
      if (!btn.classList.contains('armed')) {
        btn.classList.add('armed');
        btn.textContent = 'Supprimer ?';
        setTimeout(() => { if (btn.isConnected) { btn.classList.remove('armed'); btn.innerHTML = '&#10005;'; } }, 3500);
        return;
      }
      const prov = row.dataset.prov, alias = row.dataset.a;
      const op = prov === 'codex' ? 'cx-remove' : prov === 'google' ? 'gg-remove' : 'remove';
      btn.disabled = true; btn.textContent = '…';
      const r = await api('/api/account', { op, alias }).catch(err => ({ error: err.message }));
      if (r && r.error) { toast(r.error); btn.disabled = false; btn.classList.remove('armed'); btn.innerHTML = '&#10005;'; return; }
      toast('Compte supprimé : ' + alias);
      await loginGateCheck(true);
      if (typeof loadAcc === 'function') loadAcc();
    };
  });
}

function lgRenderStart(st) {
  const ready = lgHasAnyAccount(st);
  if (ready === lgLastReady) return;
  lgLastReady = ready;
  const btn = document.getElementById('lg-start');
  const hint = document.getElementById('lg-hint');
  if (btn) {
    btn.disabled = !ready;
    btn.classList.toggle('ready', ready);
  }
  if (hint) {
    hint.classList.toggle('ready', ready);
    hint.textContent = lgManageMode
      ? (ready ? 'Vos comptes sont synchronisés en temps réel.' : 'Connectez au moins un compte pour utiliser KloniDesk')
      : (ready ? 'Prêt ! Vous pouvez démarrer ou ajouter d’autres comptes.' : 'Connectez au moins un compte pour démarrer');
  }
}

window._loginGateShow = function (st) {
  loginGateShow(st, false);
};
window._loginGateOpenManage = async function (focusProv) {
  if (loginGateOn) {
    if (focusProv === 'opencode' && typeof ocForm === 'function') ocForm();
    return;
  }
  let st = lgState;
  try {
    const [s, a] = await Promise.all([api('/api/login-state'), api('/api/accounts').catch(() => null)]);
    if (s) st = s;
    if (a) lgAcc = a;
  } catch (e) { /* ok */ }
  loginGateShow(st || { claude: true, codex: false, google: false, need: false, claudeInstalled: true, codexInstalled: true, googleInstalled: true }, true);
  if (focusProv === 'opencode' && typeof ocForm === 'function') setTimeout(() => ocForm(), 40);
};

function loginGateShow(st, manage) {
  if (loginGateOn) return;
  loginGateOn = true;
  lgManageMode = !!manage;
  lgState = st;
  if (!lgManageMode) { try { sessionStorage.setItem('kloni.onboarding', '1'); } catch (e) { /* stockage ferme */ } }
  document.body.classList.add('login-gate');

  const langsMap = (typeof kloniI18n !== 'undefined' && kloniI18n.langs) || { fr: 'Français', en: 'English', he: 'עברית' };
  const flagsMap = (typeof kloniI18n !== 'undefined' && kloniI18n.flags) || { fr: '🇫🇷', en: '🇬🇧', he: '🇮🇱' };
  const curLang = (typeof kloniI18n !== 'undefined' && kloniI18n.lang) || 'fr';
  const curFlag = flagsMap[curLang] || '🌐';
  const curLabel = langsMap[curLang] || curLang.toUpperCase();

  const langItemsHtml = Object.entries(langsMap).map(([k, name]) =>
    '<button type="button" class="lg-lopt' + (curLang === k ? ' on' : '') + '" data-lang="' + k + '">'
    + '<span class="lg-lf">' + (flagsMap[k] || '🌐') + '</span>'
    + '<span class="lg-ln">' + esc(name) + '</span>'
    + '<span class="lg-lc">' + k.toUpperCase() + '</span>'
    + (curLang === k ? '<span class="lg-lck">✓</span>' : '')
    + '</button>'
  ).join('');

  let chosenCwd = '';
  try { chosenCwd = localStorage.getItem('kloni.cwd') || ''; } catch (e) { /* stockage ferme */ }

  const folderSvg = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
  const lockSvg = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const chevSvg = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>';
  const arrowSvg = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h12m-5-5 5 5-5 5"/></svg>';

  const titleTxt = lgManageMode ? 'Gérer mes comptes' : 'Bienvenue sur KloniDesk';
  const subTxt = lgManageMode
    ? 'Ajoutez, renommez ou supprimez vos comptes IA et suivez leurs quotas en direct.'
    : 'Connectez un ou plusieurs comptes IA pour démarrer. Vos sessions et identifiants restent sur votre machine.';
  const startLabel = lgManageMode ? 'Retour aux sessions' : 'Démarrer KloniDesk';

  const g = el('div', '', '<div class="lg-bg" aria-hidden="true"></div>'
    + '<div class="lg-card">'
    + '<div class="lg-top">'
    + '<div class="lg-brand">'
    + '<div class="lg-logo-wrap"><img class="lg-logo" src="/icon-512.png" alt=""></div>'
    + '<div class="lg-head-txt">'
    + '<div class="lg-pill">' + lockSvg + '<span>100 % local · clés privées sur votre PC</span></div>'
    + '<h1>' + titleTxt + '</h1>'
    + '<p>' + subTxt + '</p>'
    + '</div></div>'
    + '<div class="lg-top-r">'
    + '<div class="lg-lang-wrap" data-noi18n>'
    + '<button type="button" id="lg-lang-btn" class="lg-lang-btn" aria-haspopup="listbox" aria-expanded="false" title="Langue">'
    + '<span class="lg-lf">' + curFlag + '</span><span class="lg-ln">' + esc(curLabel) + '</span>' + chevSvg
    + '</button>'
    + '<div id="lg-lang-menu" class="lg-lang-menu" role="listbox">' + langItemsHtml + '</div>'
    + '</div>'
    + (lgManageMode ? '<button type="button" id="lg-close" class="lg-close" title="Fermer" aria-label="Fermer">✕</button>' : '')
    + '</div>'
    + '</div>'
    + '<div id="lg-cards" class="lg-cards"></div>'
    + '<div id="lg-prog" class="lg-prog"></div>'
    + '<div id="accform"></div>'
    + '<div class="lg-foot">'
    + '<div class="lg-foot-l">'
    + '<button type="button" id="lg-cwd" class="lg-cwd' + (chosenCwd ? ' chosen' : '') + '" title="' + esc(chosenCwd || 'Dossier de départ') + '">'
    + folderSvg
    + '<span class="lg-cwd-lbl"' + (chosenCwd ? ' data-noi18n' : '') + '>' + (chosenCwd ? esc(shortCwd(chosenCwd)) : 'Choisir un dossier de départ…') + '</span>'
    + chevSvg
    + '</button>'
    + '<button type="button" id="lg-clip" class="lg-clip" style="display:none" title="Permet de détecter automatiquement les codes de connexion copiés">⚡ Collage auto</button>'
    + '</div>'
    + '<div class="lg-go">'
    + '<span id="lg-hint" class="lg-hint"></span>'
    + '<button type="button" id="lg-start" class="lg-start" disabled><span>' + startLabel + '</span>' + arrowSvg + '</button>'
    + '</div>'
    + '</div>'
    + '</div>');
  g.id = 'logingate';

  const rtl = () => { g.dir = /^(he|ar|fa)/.test(document.documentElement.lang || '') ? 'rtl' : 'ltr'; };
  rtl(); new MutationObserver(rtl).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  document.body.appendChild(g);
  lgLastSig = lgSig(st, lgAcc);
  lgLastReady = null;
  lgRenderCards(st, lgAcc);
  lgRenderStart(st);
  // Recuperer les jauges a jour tout de suite
  loginGateCheck(true);

  // Menu deroulant des 14 langues
  const lbtn = document.getElementById('lg-lang-btn');
  const lmenu = document.getElementById('lg-lang-menu');
  const closeLang = () => { if (lmenu) lmenu.classList.remove('open'); if (lbtn) lbtn.setAttribute('aria-expanded', 'false'); };
  if (lbtn && lmenu) {
    lbtn.onclick = e => {
      e.stopPropagation();
      const open = !lmenu.classList.contains('open');
      lmenu.classList.toggle('open', open);
      lbtn.setAttribute('aria-expanded', String(open));
    };
    lmenu.querySelectorAll('.lg-lopt').forEach(b => {
      b.onclick = () => { closeLang(); if (typeof kloniI18n !== 'undefined') kloniI18n.set(b.dataset.lang); };
    });
    document.addEventListener('mousedown', e => { if (lmenu.classList.contains('open') && !lmenu.contains(e.target) && !lbtn.contains(e.target)) closeLang(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && lmenu.classList.contains('open')) { e.stopPropagation(); closeLang(); } }, true);
  }

  const bclose = document.getElementById('lg-close');
  if (bclose) bclose.onclick = () => { if (lgHasAnyAccount(lgState)) loginGateClose(); else toast('Connectez au moins un compte'); };

  // Choix du dossier de depart
  const bcwd = document.getElementById('lg-cwd');
  if (bcwd && typeof cwdOpen === 'function') {
    bcwd.onclick = e => {
      e.stopPropagation();
      let curChosen = ''; try { curChosen = localStorage.getItem('kloni.cwd') || ''; } catch (err) { /* ok */ }
      cwdOpen(bcwd, curChosen ? '' : null);
    };
  }

  // Bouton optionnel d'autorisation presse-papiers des l'accueil (uniquement en mode distant : en local Windows/macOS le serveur detecte automatiquement)
  const bclip = document.getElementById('lg-clip');
  const isLocalHost = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  if (bclip && !isLocalHost && navigator.clipboard && navigator.clipboard.readText && navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'clipboard-read' }).then(ps => {
      if (ps.state === 'prompt') bclip.style.display = '';
      ps.onchange = () => { if (ps.state !== 'prompt') bclip.style.display = 'none'; };
    }).catch(() => {});
    bclip.onclick = async () => {
      try {
        await navigator.clipboard.readText();
        bclip.style.display = 'none';
        toast('Détection automatique du presse-papiers activée');
      } catch (e) {
        await new Promise(res => setTimeout(res, 120));
        let st2 = '';
        try { st2 = (await navigator.permissions.query({ name: 'clipboard-read' })).state; } catch (err) { /* ok */ }
        if (st2 === 'granted') {
          bclip.style.display = 'none';
          toast('Détection automatique du presse-papiers activée');
        } else if (st2 === 'denied') {
          bclip.style.display = 'none';
          toast('Presse-papiers refusé : vous pourrez coller avec Ctrl+V');
        }
      }
    };
  }

  // Bouton Demarrer KloniDesk / Retour aux sessions
  const bstart = document.getElementById('lg-start');
  if (bstart) {
    bstart.onclick = () => {
      if (!lgHasAnyAccount(lgState)) return;
      if (lgManageMode) { loginGateClose(); return; }
      try { sessionStorage.removeItem('kloni.onboarding'); } catch (e) { /* ok */ }
      location.reload();
    };
  }

  if (!lgKeyBound) {
    lgKeyBound = true;
    for (const t of ['keydown', 'keyup', 'keypress']) {
      addEventListener(t, e => {
        if (!loginGateOn) return;
        const gateEl = document.getElementById('logingate');
        if (t === 'keydown' && e.key === 'Escape' && lgManageMode && lgHasAnyAccount(lgState)
          && !document.getElementById('cwdpop')
          && !(gateEl && gateEl.querySelector('#accform.on, .lg-lang-menu.open, input.lg-ren-inp'))) {
          e.stopImmediatePropagation(); e.preventDefault(); loginGateClose(); return;
        }
        if (gateEl && !gateEl.contains(e.target) && !(e.target && e.target.closest && e.target.closest('#cwdpop'))) {
          e.stopImmediatePropagation(); e.preventDefault();
        }
      }, true);
    }
  }
  if (!lgPollT) lgPollT = setInterval(() => { if (!document.hidden) loginGateCheck(false); }, 3500);
}
