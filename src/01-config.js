'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn, execFileSync } = require('child_process');

const HOME = os.homedir();
const DATA_DIR = process.env.KLONIDESK_DATA || (process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'KloniDesk')
  : path.join(HOME, '.local', 'share', 'klonidesk'));
const STATE_FILE = path.join(DATA_DIR, 'server.json');
const LOG_FILE = path.join(DATA_DIR, 'kloni.log');
const PROJECTS_DIR = path.join(HOME, '.claude', 'projects');
const IS_WIN = process.platform === 'win32';
// Reglages d'un serveur (serveur...) : %DATA_DIR%/config.json. Sur le PC Windows, rien a ecrire.
let CONFIG = {};
try { CONFIG = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'config.json'), 'utf8')); } catch (e) { /* PC : valeurs par defaut */ }
// Reglages propres a celui qui installe, communs a toutes ses machines : personal.json a cote de kloni.js (absent de la version
// publique). DATA_DIR/config.json passe devant. Sans rien : valeurs neutres (aucun nom, aucune adresse, aucun service en dur).
// 06/12/2026 (depot public unique) : personal.json n'est plus dans le depot. Ordre : dossier PRIVE designe par config.json
// (personalDir, ex. un dossier d'un depot prive synchronise entre les machines) ou KLONIDESK_PERSONAL_DIR, puis le dossier de
// donnees, puis a cote de kloni.js (ancienne place, transition).
const PERSONAL_DIRS = [CONFIG.personalDir, process.env.KLONIDESK_PERSONAL_DIR, DATA_DIR, __dirname].filter(Boolean).map(String);
function personalFile(name) { for (const d of PERSONAL_DIRS) { const f = path.join(d, name); if (fs.existsSync(f)) return f; } return null; }
try { const pf = personalFile('personal.json'); if (pf) CONFIG = Object.assign({}, JSON.parse(fs.readFileSync(pf, 'utf8')), CONFIG); } catch (e) { /* version publique : rien de personnel */ }
/** Comment nommer l'utilisateur dans les consignes donnees a Claude */
// Comptes qui ne sont PAS a l'utilisateur (pretes par un proche) : jamais choisis automatiquement, usage sur permission confirmee (personal.json : askFirstAccounts)
const ASK_FIRST = new Set([].concat(CONFIG.askFirstAccounts || []).map(String));
const USER_NAME = String(CONFIG.userName || 'l’utilisateur').slice(0, 60);
// Reglages modifiables depuis la page (ecran Parametres), communs a tous les appareils : %DATA_DIR%/settings.json
// Listes qu'on ne peut pas perdre (comptes, appareils) : contenu force sur le disque AVANT le renommage. Une ecriture en place coupee par
// une panne laisse un fichier vide, donc « aucun compte » (22/12/2026, meme defaut que sessions.json).
function writeSafe(file, data, mode = 0o600) {
  const tmp = file + '.kd-' + process.pid + '.tmp';
  try { fs.writeFileSync(tmp, data, { mode, flush: true }); fs.renameSync(tmp, file); }
  catch (e) { try { fs.unlinkSync(tmp); } catch (e2) { /* jamais cree */ } throw e; }
}
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
// Boutons au-dessus de la saisie : ceux de personal.json / config.json (« quick »), sinon deux boutons neutres. Modifiables dans Parametres.
const QUICK_DEFAULT = Array.isArray(CONFIG.quick) && CONFIG.quick.length ? CONFIG.quick.filter(q => q && q.label && q.text).slice(0, 24)
  : [{ label: 'continue', text: 'continue' }, { label: 'alors ?', text: 'alors?' }]; // relance un tour coupe (relance du serveur, interruption)
let SETTINGS = {};
try { SETTINGS = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {}; } catch (e) { /* defauts */ }
// Boutons nouvellement proposes par les defauts (personal.json / config.json) : ajoutes UNE seule fois a la liste enregistree, apres
// le bouton qui les precede dans les defauts. quickSeen = defauts deja proposes : un bouton supprime ne revient jamais.
// Premiere passe (pas de quickSeen) : on note les defauts actuels sans rien ajouter (pas de surprise).
function quickMigrate() {
  if (!Array.isArray(SETTINGS.quick)) return false;
  const defs = QUICK_DEFAULT.map(q => q.text);
  if (!Array.isArray(SETTINGS.quickSeen)) { SETTINGS.quickSeen = defs; return true; }
  const fresh = QUICK_DEFAULT.filter(q => !SETTINGS.quickSeen.includes(q.text));
  if (!fresh.length) return false;
  for (const q of fresh) {
    if (SETTINGS.quick.length >= 24 || SETTINGS.quick.some(x => x.text === q.text)) continue;
    let at = -1;
    for (let i = QUICK_DEFAULT.indexOf(q) - 1; i >= 0 && at < 0; i--) at = SETTINGS.quick.findIndex(x => x.text === QUICK_DEFAULT[i].text);
    SETTINGS.quick.splice(at < 0 ? SETTINGS.quick.length : at + 1, 0, { label: q.label, text: q.text });
  }
  SETTINGS.quickSeen = defs.concat(SETTINGS.quickSeen.filter(t => !defs.includes(t)));
  return true;
}
try { if (quickMigrate()) fs.writeFileSync(SETTINGS_FILE, JSON.stringify(SETTINGS, null, 1)); } catch (e) { /* retente au prochain demarrage */ }
function saveSettings() { try { writeLater(SETTINGS_FILE, JSON.stringify(SETTINGS, null, 1)); } catch (e) { log('reglages', e.message); } }
// Session « eveillee » : processus Claude garde vivant (Remote Control toujours joignable depuis claude.ai / le telephone).
// Par defaut sur le serveur (serveur : 16 Go, ~280 Mo par session) ; sur le PC, arret apres inactivite comme avant.
// Verrou « tout autoriser » : chaque session tourne et RESTE en bypassPermissions (l’auteur, 16/11 : « je veux
// bypass ! ») ; un changement de mode venu d'ailleurs (bouton, Maj+Tab, fin de plan, reprise d'une session du terminal)
// est annule. Les questions de Claude (AskUserQuestion) et la validation d'un plan restent posees. Defaut : OUI.
// Valeur de depart : reglage `lockBypassDefault` (personal.json / config.json). Version publique : NON (Claude demande son accord).
function lockBypass() { return SETTINGS.lockBypass !== undefined ? !!SETTINGS.lockBypass : CONFIG.lockBypassDefault === true; }
// Serveurs KloniDesk joignables (selecteur en haut de la page et dans l'appli) : serveur et les PC relies par leur tunnel.
// config.json : "name": "PC-C", "peers": [{ "name": "serveur", "url": "https://desk.example.com" }, ...]
const HOST_NAME = (() => { let h = os.hostname(); const sfx = String(CONFIG.hostSuffixStrip || ''); if (sfx && h.toLowerCase().endsWith(sfx.toLowerCase())) h = h.slice(0, -sfx.length); return h; })();
const SERVER_NAME = String(CONFIG.name || (IS_WIN ? HOST_NAME.toUpperCase() : CONFIG.linuxName || HOST_NAME)).slice(0, 30);
const PEERS = (Array.isArray(CONFIG.peers) ? CONFIG.peers : [])
  .filter(p => p && /^https:\/\/[\w.-]+$/.test(String(p.url || '')) && String(p.name || '').trim()).map(p => ({ name: String(p.name).slice(0, 30), url: String(p.url) }));
function keepAlive() { return SETTINGS.keepAlive !== undefined ? !!SETTINGS.keepAlive : process.platform !== 'win32'; }
// Dossier des projets : reglage `devRoot`, sinon C:/dev ou ~/dev s'il existe, sinon le dossier personnel. Dossier de travail des
// nouvelles sessions : `defaultCwd`, sinon `defaultProject` sous le dossier des projets, sinon le dossier des projets lui-meme.
const DEV_ROOT = CONFIG.devRoot || (d => fs.existsSync(d) ? d : HOME)(IS_WIN ? 'C:/dev' : path.join(HOME, 'dev'));
const DEFAULT_CWD = CONFIG.defaultCwd || (CONFIG.defaultProject && fs.existsSync(path.join(DEV_ROOT, String(CONFIG.defaultProject))) ? path.join(DEV_ROOT, String(CONFIG.defaultProject)).split(path.sep).join('/') : DEV_ROOT);
// Nom public (tunnel Cloudflare) accepte en plus de 127.0.0.1, ex. "desk.example.com"
const PUBLIC_HOST = CONFIG.publicHost || process.env.KLONIDESK_PUBLIC_HOST || '';
const IDLE_EXIT_MS = 30 * 60 * 1000;
const MAX_TOOL_RESULT = 8000;
const MAX_BUFFER_EVENTS = 4000;

fs.mkdirSync(DATA_DIR, { recursive: true });
// Journal borne (audit 25/11 : il grossissait sans fin) : au demarrage, au-dela de 5 Mo l'ancien passe en kloni.log.1 (un seul garde).
try { if (fs.statSync(LOG_FILE).size > 5 * 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.1'); } catch (e) { /* pas encore de journal */ }
// Journal ASYNCHRONE groupe (05/12 : appendFileSync gelait la boucle d'evenements 1,5 s+ quand la SD de serveur sature) :
// les lignes s'accumulent, une seule ecriture asynchrone les vide ; vidage synchrone a la sortie du processus.
let logBuf = '', logBusy = false;
function logFlush() {
  if (logBusy || !logBuf) return;
  const chunk = logBuf; logBuf = ''; logBusy = true;
  fs.appendFile(LOG_FILE, chunk, () => { logBusy = false; if (logBuf) setTimeout(logFlush, 200); });
}
// 05/12 : lancer un outil SANS bloquer la boucle d'evenements (ps, ss, git... en execFileSync pouvaient figer le serveur des secondes
// quand serveur est charge). Rend la sortie texte, ou null en cas d'erreur / depassement du delai.
function execFileP(cmd, args, opt) { return new Promise(res => { try { require('child_process').execFile(cmd, args, Object.assign({ encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, opt || {}), (e, out) => res(e ? null : String(out))); } catch (e) { res(null); } }); }
function log(...a) {
  logBuf += new Date().toISOString() + ' ' + a.join(' ') + '\n';
  if (logBuf.length > 2 * 1024 * 1024) logBuf = logBuf.slice(-1024 * 1024); // garde-fou memoire
  if (!logBusy) setTimeout(logFlush, 50);
}
process.on('exit', () => { if (logBuf) { try { fs.appendFileSync(LOG_FILE, logBuf); } catch (e) { /* journal best effort */ } logBuf = ''; } });
// 06/12 (profil du serveur en direct : appendFileSync du registre de consommation = 11,7 s de serveur FIGE sur 2 min quand la carte SD
// de serveur sature ; « ca attend longtemps pour ouvrir une session ») : journaux et petits fichiers d'etat ecrits SANS bloquer.
// appendLater = lignes mises bout a bout, une seule ecriture en vol par fichier ; writeLater = derniere valeur seulement.
// A la sortie : ce qui reste est ecrit en synchrone (rien de perdu a une relance).
const appendQ = new Map(), writeQ = new Map();
function appendLater(file, text) {
  let q = appendQ.get(file); if (!q) appendQ.set(file, q = { buf: '', busy: false });
  q.buf += text; if (!q.busy) appendFlush(file, q);
}
function appendFlush(file, q) {
  if (!q.buf) { q.busy = false; return; }
  const chunk = q.buf; q.buf = ''; q.busy = true;
  fs.appendFile(file, chunk, () => appendFlush(file, q));
}
function writeLater(file, data, mode) {
  let q = writeQ.get(file); if (!q) writeQ.set(file, q = { data: null, inFlight: null, mode: null, busy: false });
  q.data = data; if (mode) q.mode = mode;
  if (q.busy) return;
  const go = () => {
    if (q.data === null) { q.busy = false; return; }
    const d = q.data, m = q.mode; q.data = null; q.inFlight = d; q.busy = true;
    const tmp = file + '.kd-' + process.pid;
    fs.writeFile(tmp, d, m ? { mode: m } : {}, err => {
      if (err) { q.inFlight = null; try { fs.unlinkSync(tmp); } catch (e) { /* absent */ } return go(); }
      fs.rename(tmp, file, err2 => { q.inFlight = null; if (err2) { try { fs.unlinkSync(tmp); } catch (e) { /* absent */ } } go(); });
    });
  };
  go();
}
process.on('exit', () => {
  for (const [f, q] of appendQ) if (q.buf) { try { fs.appendFileSync(f, q.buf); } catch (e) { /* best effort */ } q.buf = ''; }
  for (const [f, q] of writeQ) {
    const d = q.data !== null ? q.data : q.inFlight;
    if (d !== null) {
      const tmp = f + '.kd-' + process.pid;
      try { fs.writeFileSync(tmp, d, q.mode ? { mode: q.mode } : {}); fs.renameSync(tmp, f); }
      catch (e) { try { fs.unlinkSync(tmp); } catch (e2) { /* absent */ } }
      q.data = null; q.inFlight = null;
    }
  }
});

function findClaude() {
  if (CONFIG.claude) return CONFIG.claude;
  const local = path.join(HOME, '.local', 'bin', IS_WIN ? 'claude.exe' : 'claude');
  if (fs.existsSync(local)) return local;
  // Installation npm (sans installeur natif) : le vrai binaire est sous node_modules ; `where claude` rend
  // d'abord le script shell sans extension, que spawn ne sait pas lancer sous Windows.
  if (IS_WIN) {
    const npmExe = path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (fs.existsSync(npmExe)) return npmExe;
  }
  try {
    const lines = execFileSync(IS_WIN ? 'where' : 'which', ['claude'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    return (IS_WIN ? lines.find(l => /\.exe$/i.test(l)) : lines[0]) || 'claude';
  } catch (e) { return 'claude'; }
}
function findChrome() {
  const c = [
    path.join(process.env['ProgramFiles'] || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
  ];
  return c.find(p => fs.existsSync(p)) || null;
}
let CLAUDE = findClaude();

function openWindow(url) {
  // macOS et Linux de bureau (version publique, installation locale) : fenetre « application » de Chrome / Chromium s'il existe,
  // sinon le navigateur par defaut. Serveur sans ecran (aucun DISPLAY) ou lancement avec --no-open : rien, on y accede par le navigateur.
  if (!IS_WIN) {
    try {
      if (process.platform === 'darwin') {
        const app = ['/Applications/Google Chrome.app', '/Applications/Chromium.app', '/Applications/Microsoft Edge.app'].find(p => fs.existsSync(p));
        if (app) spawn('open', ['-na', app, '--args', '--app=' + url, '--window-size=1280,900'], { detached: true, stdio: 'ignore' }).unref();
        else spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
      } else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
        const bin = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map(b => ['/usr/bin/' + b, '/usr/local/bin/' + b, '/snap/bin/' + b].find(p => fs.existsSync(p))).find(Boolean);
        if (bin) spawn(bin, ['--app=' + url, '--window-size=1280,900'], { detached: true, stdio: 'ignore' }).unref();
        else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
      }
    } catch (e) { log('fenetre', e.message); }
    return;
  }
  const chrome = findChrome();
  if (!chrome) { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return; }
  spawn(chrome, ['--app=' + url, '--window-size=1280,900'], { detached: true, stdio: 'ignore' }).unref();
  // Sinon Windows range la fenetre sous l'icone de Chrome : on lui donne sa propre identite (ShowF.KloniDesk) et son icone
  const ps = path.join(__dirname, 'tools', 'aumid.ps1');
  // Chrome remet son identite apres le chargement de la page (18/11, PC-A) : on repose a 0, 8 et 20 s
  const pose = (w) => spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps, '-Apply', '-WaitSec', String(w)], { stdio: 'ignore', windowsHide: true }).unref(); // 06/12 : PAS detached (powershell detache sort en 80 ms sans rien faire, mesure PC-A)
  if (fs.existsSync(ps)) { pose(20); setTimeout(() => pose(5), 8000); setTimeout(() => pose(5), 20000); }
}

// Compteur des boutons rapides (19/11, l’auteur : « journalise combien j'appuie sur chacun ») : compte au SERVEUR, a
// l'envoi, tout message dont le texte est celui d'un bouton (page ET appli Android). DATA_DIR/quick-usage.json
// { "<texte>": { n, last, days: { "AAAA-MM-JJ": n } } } (60 derniers jours gardes par bouton).
const QUICK_USAGE_FILE = path.join(DATA_DIR, 'quick-usage.json');
let quickUsage = null;
function quickUsageLoad() { if (!quickUsage) { try { quickUsage = JSON.parse(fs.readFileSync(QUICK_USAGE_FILE, 'utf8')) || {}; } catch (e) { quickUsage = {}; } } return quickUsage; }
function quickHit(text) {
  const list = Array.isArray(SETTINGS.quick) ? SETTINGS.quick : QUICK_DEFAULT;
  const t = String(text || '').trim();
  if (!t || !list.some(q => String(q.text || '').trim() === t)) return;
  const u = quickUsageLoad(), d = new Date().toISOString().slice(0, 10);
  const e = u[t] || (u[t] = { n: 0, last: 0, days: {} });
  e.n++; e.last = Date.now(); e.days[d] = (e.days[d] || 0) + 1;
  const ks = Object.keys(e.days).sort(); while (ks.length > 60) delete e.days[ks.shift()];
  try { writeLater(QUICK_USAGE_FILE, JSON.stringify(u)); } catch (er) { log('boutons', er.message); }
  log('bouton', t, e.n);
}
