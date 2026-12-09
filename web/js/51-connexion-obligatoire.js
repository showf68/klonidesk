'use strict';
// ---------- Connexion obligatoire (25/11/2026) : sans compte Claude ni Codex, UN SEUL ecran, rien d'autre ----------
// Demande : « tant qu'on n'est pas connecte a au moins un Claude ou un Codex, on ne peut rien faire, ni ecrire, ni ouvrir
// de session ; que ce soit le seul ecran ». Le serveur refuse aussi (/api/new, /api/send : 403 needLogin, 37-connexion-
// obligatoire.js) : cet ecran n'est pas la seule barriere. Les formulaires de connexion sont ceux du panneau des comptes
// (accForm / cxForm, 30-comptes-claude-bouton-a.js) : ils ecrivent dans #accform, pose ici dans l'ecran.
// : en hebreu la phrase (melee de noms latins) se lit dans le bon sens.
// Une fois un compte connecte : la page se recharge et l'interface normale apparait.
let loginGateOn = false;
async function loginGateCheck() {
  let st; try { st = await api('/api/login-state'); } catch (e) { return; }
  if (!st || typeof st.need !== 'boolean') return;
  if (st.need && !loginGateOn) loginGateShow(st);
  // connexion en cours dans le formulaire : il ferme d'abord l'onglet de claude.ai (sa reference serait perdue au rechargement)
  else if (!st.need && loginGateOn && !document.querySelector('#logingate #accform.on')) location.reload();
}
window._loginGateShow = function (st) {
  loginGateShow(st);
};
function loginGateShow(st) {
  loginGateOn = true;
  document.body.classList.add('login-gate');
  const g = el('div', '', '<div class="lg-card">'
    + '<img class="lg-logo" src="/icon-512.png" alt="">'
    + '<h1>Connectez-vous pour commencer</h1>'
    + '<p>KloniDesk a besoin d’au moins un compte : Claude (abonnement claude.ai) ou Codex (compte ChatGPT).</p>'
    + '<div class="lg-btns"><button id="lg-c" type="button"><span class="pl">C</span><b>Claude</b><small>abonnement claude.ai</small></button>'
    + (st.codexInstalled ? '<button id="lg-x" type="button"><span class="pl">X</span><b>Codex</b><small>compte ChatGPT / OpenAI</small></button>' : '')
    + '</div><div id="accform"></div>'
    + '<button id="lg-t" class="lg-link" type="button">ou coller un jeton Claude</button>'
    + '</div>');
  g.id = 'logingate';
  const rtl = () => { g.dir = /^(he|ar|fa)/.test(document.documentElement.lang || '') ? 'rtl' : 'ltr'; };
  rtl(); new MutationObserver(rtl).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  document.body.appendChild(g);
  $('#lg-c').onclick = () => accForm('login');
  if ($('#lg-x')) $('#lg-x').onclick = () => cxForm();
  $('#lg-t').onclick = () => accForm('token');
  // rien d'autre ne doit reagir au clavier (raccourcis, Echap = Stop, Ctrl+K...) : seulement les champs de l'ecran
  for (const t of ['keydown', 'keyup', 'keypress']) addEventListener(t, e => { if (loginGateOn && !g.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  setInterval(() => { if (!document.hidden) loginGateCheck(); }, 3000);
}
