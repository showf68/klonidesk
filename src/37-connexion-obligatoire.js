'use strict';
// ---------- Connexion obligatoire (25/11/2026, test de la version publique) ----------
// Demande : « tant qu'on n'est pas connecte a au moins un Claude ou un Codex, on ne peut RIEN faire : ni ecrire, ni ouvrir
// de session ; un seul ecran qui demande de se connecter pour demarrer ». Un inconnu sans compte voyait l'interface entiere,
// cliquait un bouton, et lisait « Not logged in · Please run /login » (consigne du terminal, pas de la fenetre).
// Ici : etat de connexion (Claude : un compte dont les identifiants existent ; Codex : un auth.json avec un jeton) ;
// sans aucun compte, /api/new et /api/send refusent (403 needLogin) et startProcess ne lance rien ; la page montre
// l'ecran de connexion (web/js/51-connexion-obligatoire.js).
// KLONIDESK_LOGIN_GATE=off : tests sans compte (CI) ; =on : forcer l'ecran (essai de la page).
function claudeLogged(a) {
  if (!a || a.pending) return false;
  if (accHasCreds(a)) return true; // 06/12 : presence seule (le jeton n'est lu que si claudeToken, src/03)
  return a.kind === 'main' && !!accEmail(a); // macOS : identifiants dans le trousseau, pas dans .credentials.json
}
function codexLogged(a) {
  const au = a && cxAuth(a);
  return !!(au && ((au.tokens && au.tokens.access_token) || au.OPENAI_API_KEY));
}
function googleLogged() {
  return typeof AGY !== 'undefined' && !!AGY && typeof GG !== 'undefined' && Array.isArray(GG.list)
    && GG.list.some(a => !a.pending && typeof ggConnected === 'function' && ggConnected(a));
}
function loginState() {
  const gate = String(process.env.KLONIDESK_LOGIN_GATE || '').toLowerCase();
  const forced = gate === 'on';
  const claude = !forced && (ACC.list.some(claudeLogged) || !!process.env.CLAUDE_CODE_OAUTH_TOKEN || !!process.env.ANTHROPIC_API_KEY);
  const codex = !forced && !!CODEX && CX.list.some(codexLogged);
  const google = !forced && googleLogged();
  const googleDiscover = !forced && typeof ggDiscover === 'function' ? ggDiscover() : [];
  return {
    claude, codex, google,
    need: gate !== 'off' && !claude && !codex && !google,
    claudeInstalled: !!CLAUDE,
    codexInstalled: !!CODEX,
    googleInstalled: typeof AGY !== 'undefined' && !!AGY,
    googleDiscover,
    defaultCwd: DEFAULT_CWD,
    claudeToken: CONFIG.claudeToken === true,
  };
}
// Un compte vient de se connecter alors que le compte ACTIF ne l'est pas (1er lancement) : il devient le compte actif,
// sinon la 1re session partirait encore sur le compte vide.
function loginAdopt(a) {
  if (claudeLogged(a) && !claudeLogged(accActive()) && !ASK_FIRST.has(a.alias)) { ACC.active = a.alias; saveAcc(); log('compte actif', a.alias, '(le precedent n’etait pas connecte)'); }
}
function cxLoginAdopt(a) {
  if (codexLogged(a) && !codexLogged(cxActive())) { CX.active = a.alias; cxSave(); log('compte codex actif', a.alias, '(le precedent n’etait pas connecte)'); }
}
function ggLoginAdopt(a) {
  if (a && typeof GG !== 'undefined' && typeof ggConnected === 'function' && ggConnected(a) && !GG.active) { GG.active = a.alias; if (typeof ggSave === 'function') ggSave(); log('compte google actif', a.alias); }
}
