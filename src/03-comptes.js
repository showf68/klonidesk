'use strict';
// ---------- Comptes Claude (plusieurs abonnements, un clic pour passer de l'un a l'autre) ----------
// Compte « connexion » : dossier de config a lui (CLAUDE_CONFIG_DIR) qui partage tout ~/.claude par liens
// (historique, plugins, memoire...) SAUF ce qui appartient au compte (identifiants, limites, Chrome).
// Le compte principal = ~/.claude lui-meme. Compte « jeton » = CLAUDE_CODE_OAUTH_TOKEN (claude setup-token :
// pas de Claude in Chrome). Les jetons restent sur CETTE machine (fichier 600), comme .credentials.json.
const ACC_FILE = path.join(DATA_DIR, 'accounts.json');
const ACC_DIR = path.join(DATA_DIR, 'accounts');
const MAIN_CFG = path.join(HOME, '.claude');
const ACC_PRIVATE = new Set(['.credentials.json', '.claude.json', 'backups', 'chrome', '.last-cleanup', 'policy-limits.json', 'policy-limits.json.signature.json', 'policy-limits.json.stamp.json', 'remote-settings.json', 'remote-settings.json.synced-at', 'statsig']);
const ALIAS_RE = /^[\p{L}\p{N} ._-]{1,24}$/u;
let ACC = { active: 'principal', list: [{ alias: 'principal', kind: 'main' }] };
try { const a = JSON.parse(fs.readFileSync(ACC_FILE, 'utf8')); if (a && Array.isArray(a.list) && a.list.length) ACC = a; } catch (e) { /* 1er lancement */ }
function saveAcc() { try { writeSafe(ACC_FILE, JSON.stringify(ACC, null, 1)); } catch (e) { log('comptes', e.message); } }
function accGet(alias) { return ACC.list.find(a => a.alias === alias); }
function accFrozen(a) { return !!(a && a.frozen); }
function accActive() { return accGet(ACC.active) || ACC.list.find(a => !a.frozen) || ACC.list[0]; }
// Congeler / degeler un compte Claude (25/12) : coupe immediatement toute session en cours sur ce compte,
// empeche de le choisir, et bascule le compte actif vers un autre compte disponible.
function accFreeze(alias, on) {
  const a = accGet(alias); if (!a) return { error: 'compte inconnu' };
  a.frozen = !!on;
  if (on) a.frozenAt = Date.now(); else delete a.frozenAt;
  let killed = 0;
  if (on) {
    for (const s of sessions.values()) {
      if (s.account !== alias) continue;
      if (s.proc || ['working', 'waiting', 'starting'].includes(s.status)) {
        try { if (typeof interrupt === 'function') interrupt(s); } catch (e) { /* ok */ }
        try { if (typeof stopIdle === 'function') stopIdle(s); } catch (e) { /* ok */ }
        s.status = 'stopped'; s.ramMB = 0; s.napped = true; killed++;
      }
    }
    if (ACC.active === alias) {
      const nx = ACC.list.find(x => x !== a && !x.pending && !x.frozen && !ASK_FIRST.has(x.alias))
        || ACC.list.find(x => x !== a && !x.pending && !x.frozen);
      if (nx) ACC.active = nx.alias;
    }
    if (typeof saveOpen === 'function') saveOpen();
    if (typeof broadcastList === 'function') broadcastList();
  }
  saveAcc();
  log('compte', on ? 'CONGELE' : 'degele', alias, killed ? '(' + killed + ' session(s) coupee(s))' : '');
  return { ok: true, frozen: a.frozen, killed, active: ACC.active };
}
function accCfgDir(a) { return a.kind === 'login' || a.kind === 'routerlab' ? path.join(ACC_DIR, a.id) : MAIN_CFG; }
// Compte « secours RouterLab » (26/11, l’auteur : « branche-le en secours ») : Claude Code par le revendeur RouterLab, paye a
// l'usage avec la cle du coffre, FORCE sur Haiku (Sonnet/Opus y gonflent les tokens, mesure 26/11, DOCS/kb/ai-tools.md § RouterLab).
// Pas de quota lisible => jamais choisi par la bascule automatique sur quota plein : seulement « Utiliser ce compte ».
const RL_KEY_FILE = '/var/conf/routerlab/api_key.env', RL_MODEL = 'aws-claude-haiku-5-5';
// Modeles proposes en mode secours = ceux qui ont REUSSI une vraie session Claude Code (lire un fichier avec Read) le 26/11.
// Exclus : Sonnet/Opus (tokens fantomes factures, jusqu'a 607 k pour 31 k), gemini-3.8-flash (refuse par Claude Code), GPT (en panne).
// Prix = credits RouterLab par million de tokens (entree / sortie), lus dans /v1/model/info.
const RL_MODELS = [
  { id: 'aws-claude-haiku-5-5', name: 'Haiku', price: '0,06 / 0,30' },
  { id: 'deepseek-v4.1-flash', name: 'DeepSeek', price: '0,15 / 0,45' },
  { id: 'glm-5.3-flash', name: 'GLM', price: '0,10 / 0,35' },
  { id: 'minimax-m3.1-flash', name: 'MiniMax', price: '0,15 / 0,60' },
  { id: 'kimi-k3', name: 'Kimi', price: '1,85 / 9,50' },
  { id: 'grok-4.6', name: 'Grok', price: '2 / 6' },
];
function rlKey() { try { const m = fs.readFileSync(RL_KEY_FILE, 'utf8').match(/^ROUTERLAB_API_KEY=(\S+)/m); return m ? m[1] : ''; } catch (e) { return ''; } }
// Credit restant (26/11, « affiche le reste de credit au lieu de la jauge ») : RouterLab n'a pas d'API de solde ; chaque reponse
// porte x-litellm-key-spend (total depense par la cle). Reste = credits achetes (acc.credits, 155 au 26/11) - depense.
// Verifie le 24/11 : solde du tableau de bord 147,47 = 150 - 2,53 depenses. Mesure par un appel Haiku d'1 jeton (~0,00001 $), au plus toutes les 10 min.
const RL_CREDITS = 155, rlSpend = { v: null, at: 0, busy: false };
function rlRefreshSpend() {
  const key = rlKey(); if (!key || rlSpend.busy || Date.now() - (rlSpend.checked || 0) < 600000) return;
  rlSpend.busy = true; rlSpend.checked = Date.now();
  const r = require('https').request('https://api.routerlab.ch/v1/messages', { method: 'POST', timeout: 20000, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } }, res => {
    rlSpend.haiku = res.statusCode === 200;
    const v = parseFloat(res.headers['x-litellm-key-spend']); if (isFinite(v)) { rlSpend.v = v; rlSpend.at = Date.now(); }
    res.resume(); res.on('end', () => { rlSpend.busy = false; });
  });
  r.on('error', e => { rlSpend.haiku = false; rlSpend.busy = false; log('routerlab solde', e.message); }); r.on('timeout', () => r.destroy(new Error('delai')));
  r.end(JSON.stringify({ model: RL_MODEL, max_tokens: 1, messages: [{ role: 'user', content: 'OK' }] }));
}
function rlCredit(a) { rlRefreshSpend(); const total = Number(a.credits) || RL_CREDITS; return rlSpend.v === null ? { total, haiku: rlSpend.haiku } : { total, haiku: rlSpend.haiku, spent: rlSpend.v, left: total - rlSpend.v, at: rlSpend.at }; }
function accTokenFile(a) { return path.join(ACC_DIR, a.id + '.token'); }
// Liens vers ~/.claude, refaits a chaque lancement (une entree nee depuis dans ~/.claude est rattrapee)
// 06/12/2026 (PC-A) : sous Windows sans « mode developpeur », symlinkSync = EPERM (553 refus au journal) => un compte
// « connexion » tournait SANS settings.json (hooks), sans CLAUDE.md global ni skills, et son historique (projects) partait dans
// accounts/<id>/ = INVISIBLE dans Recentes (PROJECTS_DIR = ~/.claude/projects). Remede : dossiers = JONCTION (aucun droit
// requis) ; fichiers = lien dur (meme volume), refait si une ecriture par remplacement l'a casse (le plus recent gagne).
// Dossier REEL deja cree par Claude dans le compte : son contenu passe dans ~/.claude (jamais d'ecrasement : un nom deja pris
// part dans accounts/<id>.avant-liens/), puis jonction. Echec (fichier ouvert, autre volume) = on garde, on reessaie au lancement
// suivant. Profil sans ~/.claude (1er lancement sur un compte « connexion ») : projects et sessions sont crees pour etre partages.
let accAside = 0; // noms deja pris mis de cote pendant une fusion : resume au journal (789 lignes au 1er passage sur PC-A)
function accMerge(from, to, bak) {
  let ok = true;
  for (const e of fs.readdirSync(from)) {
    const f = path.join(from, e), t = path.join(to, e);
    let fl; try { fl = fs.lstatSync(f); } catch (x) { continue; }
    let tl = null; try { tl = fs.lstatSync(t); } catch (x) { /* libre */ }
    try {
      if (!tl) fs.renameSync(f, t);
      else if (fl.isDirectory() && !fl.isSymbolicLink() && tl.isDirectory()) { if (accMerge(f, t, path.join(bak, e))) fs.rmdirSync(f); else ok = false; }
      else { fs.mkdirSync(bak, { recursive: true }); fs.renameSync(f, path.join(bak, e)); accAside++; }
    } catch (x) { ok = false; log('fusion compte', f, x.message); }
  }
  return ok;
}
function accLinkShared(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const d of ['projects', 'sessions']) try { fs.mkdirSync(path.join(MAIN_CFG, d), { recursive: true }); } catch (e) { /* tant pis */ }
  let names = []; try { names = fs.readdirSync(MAIN_CFG); } catch (e) { return; }
  for (const n of names) {
    if (ACC_PRIVATE.has(n)) continue;
    const src = path.join(MAIN_CFG, n), dst = path.join(dir, n);
    let dl = null; try { dl = fs.lstatSync(dst); } catch (e) { /* absent : on lie */ }
    if (dl && dl.isSymbolicLink()) continue; // lien (ou jonction) deja pose
    let ss; try { ss = fs.statSync(src); } catch (e) { continue; }
    try {
      if (ss.isDirectory()) {
        if (dl && !dl.isDirectory()) continue; // un fichier du compte la ou ~/.claude a un dossier : on n'y touche pas
        if (dl) { const bak = path.join(path.dirname(dir), path.basename(dir) + '.avant-liens', n); accAside = 0; if (!accMerge(dst, src, bak)) continue; fs.rmdirSync(dst); log('fusion compte', n, '-> ' + src, accAside ? '(' + accAside + ' nom(s) deja pris mis de cote dans ' + bak + ')' : ''); }
        fs.symlinkSync(src, dst, IS_WIN ? 'junction' : 'dir');
      } else if (ss.isFile()) {
        if (dl && !IS_WIN) continue; // Linux : un vrai fichier du compte reste a lui (comportement d'avant)
        if (dl) {
          if (!dl.isFile() || (dl.ino === ss.ino && dl.dev === ss.dev)) continue; // lien dur intact
          if (dl.mtimeMs > ss.mtimeMs) fs.copyFileSync(dst, src); // le compte a ecrit en dernier : sa version devient la commune
          fs.unlinkSync(dst);
        }
        try { fs.symlinkSync(src, dst, 'file'); } catch (e) { if (!IS_WIN) throw e; fs.linkSync(src, dst); }
      }
    } catch (e) { log('lien compte', n, e.message); }
  }
}
function accEnv(a) {
  if (!a || a.kind === 'main') return {};
  if (a.kind === 'routerlab') {
    accLinkShared(accCfgDir(a));
    return { CLAUDE_CONFIG_DIR: accCfgDir(a), CLAUDE_CODE_OAUTH_TOKEN: undefined, ANTHROPIC_API_KEY: undefined, ANTHROPIC_BASE_URL: 'https://api.routerlab.ch', ANTHROPIC_AUTH_TOKEN: rlKey(),
      ANTHROPIC_MODEL: RL_MODEL, ANTHROPIC_DEFAULT_OPUS_MODEL: RL_MODEL, ANTHROPIC_DEFAULT_SONNET_MODEL: RL_MODEL, ANTHROPIC_DEFAULT_HAIKU_MODEL: RL_MODEL, CLAUDE_CODE_SUBAGENT_MODEL: RL_MODEL };
  }
  if (a.kind === 'login') { accLinkShared(accCfgDir(a)); return { CLAUDE_CONFIG_DIR: accCfgDir(a), CLAUDE_CODE_OAUTH_TOKEN: undefined }; }
  let tok = ''; try { tok = fs.readFileSync(accTokenFile(a), 'utf8').trim(); } catch (e) { /* perdu */ }
  return { CLAUDE_CODE_OAUTH_TOKEN: tok };
}
// 06/12/2026 (version publique) : conditions d'Anthropic, lues a la source (code.claude.com/docs/en/legal-and-compliance) :
// « developers may not collect, store, or intermediate Claude.ai credentials or session tokens ». KloniDesk ne LIT donc le jeton de
// connexion Claude (dictee, jauges de quota, remise a zero, alertes d'abonnement, derniers modeles, comptes « jeton ») que si son
// proprietaire l'a decide pour lui-meme sur SES machines : claudeToken:true (personal.json ou config.json). Sinon ces fonctions
// sont absentes ; la connexion reste celle de Claude Code (claude auth login) et seule sa PRESENCE est vue (accHasCreds).
function accCreds(a) { return CONFIG.claudeToken === true ? accCredsRead(a) : null; }
// Connecte ? Sans garder ni transmettre le jeton : identifiants presents et non vides (compte « jeton » : son fichier).
function accHasCreds(a) {
  if (!a) return false;
  if (a.kind === 'token') { try { return fs.statSync(accTokenFile(a)).size > 0; } catch (e) { return false; } }
  try { const o = JSON.parse(fs.readFileSync(path.join(accCfgDir(a), '.credentials.json'), 'utf8')).claudeAiOauth; return !!(o && (o.accessToken || o.refreshToken)); } catch (e) { return false; }
}
function accCredsRead(a) {
  if (a.kind === 'routerlab') return null; // pas de connexion claude.ai : ni jauges, ni sonde, ni dictee
  if (a.kind === 'token') { try { return { accessToken: fs.readFileSync(accTokenFile(a), 'utf8').trim(), expiresAt: 0 }; } catch (e) { return null; } }
  try { return JSON.parse(fs.readFileSync(path.join(accCfgDir(a), '.credentials.json'), 'utf8')).claudeAiOauth; } catch (e) { return null; }
}
function accEmail(a) {
  if (a.kind === 'token') return '';
  const f = a.kind === 'main' ? path.join(HOME, '.claude.json') : path.join(accCfgDir(a), '.claude.json');
  try { const o = JSON.parse(fs.readFileSync(f, 'utf8')).oauthAccount || {}; return o.emailAddress || ''; } catch (e) { return ''; }
}
