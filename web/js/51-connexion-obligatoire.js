'use strict';
// ---------- Assistant de 1er lancement (25/11/2026, refonte 3 moteurs + design 09/12/2026) ----------
// Charge uniquement a la demande (module lazy `login-gate`) quand aucun compte Claude, Codex ni Gemini n'est connecte.
// Propose 14 langues (menu deroulant), 3 cartes Claude / Codex / Gemini avec vrais logos SVG et etat connecte en direct,
// choix du dossier de depart, et bouton « Demarrer KloniDesk » (reste sur l'ecran apres la 1re connexion pour ajouter d'autres moteurs).
let loginGateOn = false, lgState = null, lgPollT = 0, lgLastSig = '', lgCheckSeq = 0, lgLastReady = null;

function lgHasAnyAccount(st) {
  return !!(st && (st.claude || st.codex || st.google));
}
function lgSig(st) {
  return st ? JSON.stringify([!!st.claude, !!st.codex, !!st.google, st.claudeAccount || '', st.codexAccount || '', st.googleAccount || '', st.claudeInstalled !== false, !!st.codexInstalled, !!st.googleInstalled, st.googleDiscover || []]) : '';
}

async function loginGateCheck() {
  const seq = ++lgCheckSeq;
  let st; try { st = await api('/api/login-state'); } catch (e) { return; }
  if (seq !== lgCheckSeq || !st || typeof st.need !== 'boolean') return;
  lgState = st;
  let keepOnboarding = false;
  try { keepOnboarding = sessionStorage.getItem('kloni.onboarding') === '1'; } catch (e) { /* stockage ferme */ }
  if ((st.need || keepOnboarding) && !loginGateOn) {
    loginGateShow(st);
  } else if (loginGateOn) {
    const sig = lgSig(st);
    if (sig !== lgLastSig) { lgLastSig = sig; lgRenderCards(st); }
    lgRenderStart(st);
  }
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
    const fresh = await api('/api/login-state').catch(() => null);
    if (fresh) { lgState = fresh; lgLastSig = lgSig(fresh); lgRenderCards(fresh); lgRenderStart(fresh); }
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

function lgRenderCards(st) {
  const host = document.getElementById('lg-cards');
  if (!host) return;
  const checkSvg = '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>';
  const card = (cls, logoKey, name, sub, installed, connected, accName, btnId, btnLabel, instTarget, instLabel, extra) => {
    const stBadge = connected
      ? '<span class="lg-st done">' + checkSvg + '<span>Connecté</span></span>'
      : '<span class="lg-st ' + (installed ? 'ok' : 'miss') + '">' + (installed ? 'CLI prêt' : 'CLI absent') + '</span>';
    const who = connected && accName
      ? '<div class="lg-who" data-noi18n>' + esc(accName) + '</div>'
      : '';
    const cta = connected
      ? '<button id="' + btnId + '" class="lg-cta addmore" type="button">Ajouter un autre compte</button>'
      : installed
        ? '<button id="' + btnId + '" class="lg-cta" type="button">' + btnLabel + '</button>'
        : '<button id="' + btnId + '-inst" class="lg-cta inst" data-inst="' + instTarget + '" data-lbl="' + esc(instLabel) + '" type="button">Installer ' + esc(instLabel) + '</button>';
    return '<section class="lg-p ' + cls + (connected ? ' connected' : '') + '">'
      + '<div class="lg-ph">'
      + '<span class="pl">' + lgLogo(logoKey) + '</span>'
      + '<div class="lg-pt"><b>' + name + '</b>' + stBadge + '</div>'
      + '</div>'
      + '<p class="lg-sub">' + sub + '</p>'
      + who
      + cta
      + (extra || '')
      + '</section>';
  };
  const disc = (!st.google && st.googleInstalled && Array.isArray(st.googleDiscover) && st.googleDiscover.length)
    ? '<div class="lg-disc"><span>Déjà sur ce PC :</span>' + st.googleDiscover.map(n => '<button type="button" class="lg-imp" data-a="' + esc(n) + '">+ ' + esc(n) + '</button>').join('') + '</div>'
    : '';
  host.innerHTML =
    card('p-claude', 'claude', 'Claude', 'Fable, Opus, Sonnet · claude.ai', st.claudeInstalled !== false, !!st.claude, st.claudeAccount, 'lg-c', 'Se connecter avec claude.ai', 'claude', 'Claude Code')
    + card('p-codex', 'codex', 'Codex', 'Astra, Sol, Terra · ChatGPT', !!st.codexInstalled, !!st.codex, st.codexAccount, 'lg-x', 'Se connecter avec ChatGPT', 'codex', 'Codex')
    + card('p-google', 'google', 'Gemini', 'Neon, Hydrogen + Claude · Google', !!st.googleInstalled, !!st.google, st.googleAccount, 'lg-g', 'Se connecter avec Google', 'agy', 'Antigravity', disc);

  const bc = document.getElementById('lg-c'); if (bc) bc.onclick = () => accForm('login');
  const bx = document.getElementById('lg-x'); if (bx) bx.onclick = () => cxForm();
  const bg = document.getElementById('lg-g'); if (bg) bg.onclick = () => ggForm();
  host.querySelectorAll('button[data-inst]').forEach(b => {
    b.onclick = () => lgInstallCli(b.dataset.inst, b.dataset.lbl, b);
  });
  host.querySelectorAll('button.lg-imp').forEach(b => {
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Connexion…';
      const r = await api('/api/account', { op: 'gg-import', alias: b.dataset.a }).catch(e => ({ error: e.message }));
      if (r && r.error) { toast(r.error); b.disabled = false; b.textContent = '+ ' + b.dataset.a; return; }
      toast('Compte Google connecté : ' + b.dataset.a);
      loginGateCheck();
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
    hint.textContent = ready
      ? 'Prêt ! Vous pouvez démarrer ou ajouter d’autres comptes.'
      : 'Connectez au moins un compte pour démarrer';
  }
}

window._loginGateShow = function (st) {
  loginGateShow(st);
};

function loginGateShow(st) {
  if (loginGateOn) return;
  loginGateOn = true; lgState = st;
  try { sessionStorage.setItem('kloni.onboarding', '1'); } catch (e) { /* stockage ferme */ }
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

  const g = el('div', '', '<div class="lg-bg" aria-hidden="true"></div>'
    + '<div class="lg-card">'
    + '<div class="lg-top">'
    + '<div class="lg-brand">'
    + '<div class="lg-logo-wrap"><img class="lg-logo" src="/icon-512.png" alt=""></div>'
    + '<div class="lg-head-txt">'
    + '<div class="lg-pill">' + lockSvg + '<span>100 % local · clés privées sur votre PC</span></div>'
    + '<h1>Bienvenue sur KloniDesk</h1>'
    + '<p>Connectez un ou plusieurs comptes IA pour démarrer. Tout reste en local sur votre machine.</p>'
    + '</div></div>'
    + '<div class="lg-lang-wrap" data-noi18n>'
    + '<button type="button" id="lg-lang-btn" class="lg-lang-btn" aria-haspopup="listbox" aria-expanded="false" title="Langue">'
    + '<span class="lg-lf">' + curFlag + '</span><span class="lg-ln">' + esc(curLabel) + '</span>' + chevSvg
    + '</button>'
    + '<div id="lg-lang-menu" class="lg-lang-menu" role="listbox">' + langItemsHtml + '</div>'
    + '</div>'
    + '</div>'
    + '<div id="lg-cards" class="lg-cards"></div>'
    + '<div id="lg-prog" class="lg-prog"></div>'
    + '<div id="accform"></div>'
    + '<div class="lg-foot">'
    + '<button type="button" id="lg-cwd" class="lg-cwd' + (chosenCwd ? ' chosen' : '') + '" title="' + esc(chosenCwd || 'Dossier de départ') + '">'
    + folderSvg
    + '<span class="lg-cwd-lbl"' + (chosenCwd ? ' data-noi18n' : '') + '>' + (chosenCwd ? esc(shortCwd(chosenCwd)) : 'Choisir un dossier de départ…') + '</span>'
    + chevSvg
    + '</button>'
    + '<div class="lg-go">'
    + '<span id="lg-hint" class="lg-hint"></span>'
    + '<button type="button" id="lg-start" class="lg-start" disabled><span>Démarrer KloniDesk</span>' + arrowSvg + '</button>'
    + '</div>'
    + '</div>'
    + '</div>');
  g.id = 'logingate';

  const rtl = () => { g.dir = /^(he|ar|fa)/.test(document.documentElement.lang || '') ? 'rtl' : 'ltr'; };
  rtl(); new MutationObserver(rtl).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  document.body.appendChild(g);
  lgLastSig = lgSig(st);
  lgLastReady = null;
  lgRenderCards(st);
  lgRenderStart(st);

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

  // Choix du dossier de depart : passe bien bcwd comme ancre et part de la racine des projets si aucun dossier n'a ete choisi
  const bcwd = document.getElementById('lg-cwd');
  if (bcwd && typeof cwdOpen === 'function') {
    bcwd.onclick = e => {
      e.stopPropagation();
      let curChosen = ''; try { curChosen = localStorage.getItem('kloni.cwd') || ''; } catch (err) { /* ok */ }
      cwdOpen(bcwd, curChosen ? '' : null);
    };
  }

  // Bouton Demarrer KloniDesk : l'utilisateur choisit quand entrer (apres 1, 2 ou 3 moteurs)
  const bstart = document.getElementById('lg-start');
  if (bstart) {
    bstart.onclick = () => {
      if (!lgHasAnyAccount(lgState)) return;
      try { sessionStorage.removeItem('kloni.onboarding'); } catch (e) { /* ok */ }
      location.reload();
    };
  }

  // rien d'autre ne doit reagir au clavier (raccourcis, Echap = Stop, Ctrl+K...) : seulement #logingate et #cwdpop
  for (const t of ['keydown', 'keyup', 'keypress']) {
    addEventListener(t, e => {
      if (loginGateOn && !g.contains(e.target) && !(e.target && e.target.closest && e.target.closest('#cwdpop'))) {
        e.stopImmediatePropagation(); e.preventDefault();
      }
    }, true);
  }
  if (!lgPollT) lgPollT = setInterval(() => { if (!document.hidden) loginGateCheck(); }, 3000);
}
