'use strict';
// ---------- Assistant de 1er lancement (25/11/2026, refonte 3 moteurs 09/12/2026) ----------
// Charge uniquement a la demande (module lazy `login-gate`) quand aucun compte Claude, Codex ni Gemini n'est connecte.
// Propose langue FR/EN/HE, 3 cartes Claude / Codex / Gemini (avec installation CLI 1 clic via /api/updates),
// importation des comptes Google deja presents, dossier de travail et repli jeton Claude (#lg-t -> #acctok).
let loginGateOn = false, lgState = null, lgPollT = 0;

async function loginGateCheck() {
  let st; try { st = await api('/api/login-state'); } catch (e) { return; }
  if (!st || typeof st.need !== 'boolean') return;
  lgState = st;
  if (st.need && !loginGateOn) loginGateShow(st);
  else if (!st.need && loginGateOn && !document.querySelector('#logingate #accform.on')) location.reload();
}

async function lgInstallCli(target, label, btn) {
  const prog = document.getElementById('lg-prog');
  if (btn) { btn.disabled = true; btn.textContent = 'Installation…'; }
  if (prog) { prog.className = 'lg-prog on'; prog.textContent = 'Installation de ' + label + ' en cours…'; }
  try {
    let r = await api('/api/updates', { target, action: 'install' });
    if (r && r.jobId) {
      for (let i = 0; i < 180; i++) {
        await new Promise(x => setTimeout(x, 1500));
        const j = await api('/api/updates?job=' + encodeURIComponent(r.jobId)).catch(() => null);
        if (j && j.done) { r = j; break; }
      }
    }
    if (!r || !r.ok) {
      if (prog) { prog.className = 'lg-prog on err'; prog.textContent = 'Échec de l’installation de ' + label + ' : ' + ((r && (r.error || r.out)) || 'erreur inconnue'); }
      if (btn) { btn.disabled = false; btn.textContent = 'Réessayer'; }
      return;
    }
    if (prog) { prog.className = 'lg-prog on ok'; prog.textContent = label + ' installé. Actualisation…'; }
    const fresh = await api('/api/login-state').catch(() => null);
    if (fresh) { lgState = fresh; lgRenderCards(fresh); }
    try { meta = await api('/api/meta'); } catch (e) { /* ok */ }
  } catch (e) {
    if (prog) { prog.className = 'lg-prog on err'; prog.textContent = 'Erreur réseau : ' + e.message; }
    if (btn) { btn.disabled = false; btn.textContent = 'Réessayer'; }
  }
}

function lgRenderCards(st) {
  const host = document.getElementById('lg-cards');
  if (!host) return;
  const card = (cls, ico, name, sub, installed, btnId, btnLabel, instTarget, instLabel, extra) =>
    '<section class="lg-p ' + cls + '">'
    + '<div class="lg-ph"><span class="pl">' + ico + '</span><div class="lg-pt"><b>' + name + '</b><small>' + sub + '</small></div>'
    + '<span class="lg-st ' + (installed ? 'ok' : 'miss') + '">' + (installed ? 'CLI prêt' : 'CLI absent') + '</span></div>'
    + (installed
      ? '<button id="' + btnId + '" class="lg-cta" type="button">' + btnLabel + '</button>'
      : '<button id="' + btnId + '-inst" class="lg-cta inst" data-inst="' + instTarget + '" data-lbl="' + esc(instLabel) + '" type="button">Installer ' + esc(instLabel) + '</button>')
    + (extra || '')
    + '</section>';
  const disc = (st.googleInstalled && Array.isArray(st.googleDiscover) && st.googleDiscover.length)
    ? '<div class="lg-disc"><span>Déjà sur ce PC :</span>' + st.googleDiscover.map(n => '<button type="button" class="lg-imp" data-a="' + esc(n) + '">+ ' + esc(n) + '</button>').join('') + '</div>'
    : '';
  host.innerHTML =
    card('p-claude', 'A', 'Claude', 'Fable, Opus, Sonnet · claude.ai', st.claudeInstalled !== false, 'lg-c', 'Se connecter avec claude.ai', 'claude', 'Claude Code')
    + card('p-codex', 'O', 'Codex', 'Astra, Sol, Terra · ChatGPT', !!st.codexInstalled, 'lg-x', 'Se connecter avec ChatGPT', 'codex', 'Codex')
    + card('p-google', 'G', 'Gemini · Google', 'Neon, Hydrogen + Claude via Google', !!st.googleInstalled, 'lg-g', 'Se connecter avec Google', 'agy', 'Antigravity', disc);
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

window._loginGateShow = function (st) {
  loginGateShow(st);
};
function loginGateShow(st) {
  if (loginGateOn) return;
  loginGateOn = true; lgState = st;
  document.body.classList.add('login-gate');
  const curLang = (typeof kloniI18n !== 'undefined' && kloniI18n.lang) || 'fr';
  const langsHtml = [['fr', 'FR'], ['en', 'EN'], ['he', 'עב']].map(([k, l]) =>
    '<button type="button" class="' + (curLang === k ? 'on' : '') + '" data-lang="' + k + '">' + l + '</button>').join('');
  const cwd = (typeof startCwd === 'function' ? startCwd() : '') || st.defaultCwd || '';
  const g = el('div', '', '<div class="lg-card">'
    + '<div class="lg-top"><div class="lg-brand"><img class="lg-logo" src="/icon-512.png" alt=""><div><h1>Bienvenue sur KloniDesk</h1><p>Connectez au moins un compte IA pour démarrer. Vos sessions et vos clés restent sur votre machine.</p></div></div>'
    + '<div class="lg-langs" data-noi18n aria-label="Langue">' + langsHtml + '</div></div>'
    + '<div id="lg-cards" class="lg-cards"></div>'
    + '<div id="lg-prog" class="lg-prog"></div>'
    + '<div id="accform"></div>'
    + '<div class="lg-foot">'
    + (cwd ? '<button type="button" id="lg-cwd" class="lg-cwd" data-noi18n title="Dossier de travail par défaut">📁 ' + esc(shortCwd(cwd)) + '</button>' : '<span></span>')
    + '<button id="lg-t" class="lg-link" type="button">ou coller un jeton Claude</button>'
    + '</div></div>');
  g.id = 'logingate';
  const rtl = () => { g.dir = /^(he|ar|fa)/.test(document.documentElement.lang || '') ? 'rtl' : 'ltr'; };
  rtl(); new MutationObserver(rtl).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  document.body.appendChild(g);
  lgRenderCards(st);
  g.querySelectorAll('.lg-langs button').forEach(b => {
    b.onclick = () => { if (typeof kloniI18n !== 'undefined') kloniI18n.set(b.dataset.lang); };
  });
  const bcwd = document.getElementById('lg-cwd');
  if (bcwd && typeof cwdOpen === 'function') bcwd.onclick = () => cwdOpen();
  const bt = document.getElementById('lg-t');
  if (bt) bt.onclick = () => accForm('token');
  // rien d'autre ne doit reagir au clavier (raccourcis, Echap = Stop, Ctrl+K...) : seulement les champs de l'ecran
  for (const t of ['keydown', 'keyup', 'keypress']) addEventListener(t, e => { if (loginGateOn && !g.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  if (!lgPollT) lgPollT = setInterval(() => { if (!document.hidden) loginGateCheck(); }, 3000);
}
