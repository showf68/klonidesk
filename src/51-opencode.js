'use strict';
// ---------- OpenCode CLI (`opencode acp`) : pilote Google AI Ultra (quota bonus separe) + modeles OpenCode (11/12/2026) ----------
// Protocole ACP bidirectionnel (JSON-RPC 2.0 sur stdin/stdout, comme agy acp) :
//   - streaming temps reel des pensees (`agent_thought_chunk`) et du texte (`agent_message_chunk`),
//   - demandes de permission interactives (`session/request_permission`) + modes (`build` / `plan`),
//   - changement a chaud du modele et du mode (`session/set_config_option`),
//   - memes serveurs MCP que Claude (`mcpServers` HTTP + stdio + extension Chrome),
//   - vrais jetons + jauge de contexte (`usage_update` + `usage`), reprise par `session/resume`,
//   - connexion OAuth Google AI Ultra depuis le panneau Comptes (renvoi local du callback 127.0.0.1:<port>/oauth2callback).

function ocIsPeExe(p) {
  if (!IS_WIN) return true;
  try {
    const fd = fs.openSync(p, 'r');
    const b = Buffer.alloc(2);
    const n = fs.readSync(fd, b, 0, 2, 0);
    fs.closeSync(fd);
    return n === 2 && b[0] === 0x4d && b[1] === 0x5a; // 'MZ'
  } catch (e) { return false; }
}
function findOpencode() {
  if (CONFIG.opencode && fs.existsSync(CONFIG.opencode)) return CONFIG.opencode;
  const appData = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const cands = IS_WIN ? [
    path.join(HOME, '.opencode', 'bin', 'opencode.exe'),
    path.join(HOME, '.local', 'bin', 'opencode.exe'),
    path.join(localAppData, 'opencode', 'opencode.exe'),
    path.join(appData, 'npm', 'node_modules', 'opencode-windows-x64', 'bin', 'opencode.exe'),
    path.join(appData, 'npm', 'node_modules', 'opencode-windows-arm64', 'bin', 'opencode.exe'),
    path.join(appData, 'npm', 'node_modules', 'opencode-windows-x64-baseline', 'bin', 'opencode.exe'),
    path.join(appData, 'npm', 'node_modules', 'opencode-ai', 'node_modules', 'opencode-windows-x64', 'bin', 'opencode.exe'),
    path.join(appData, 'npm', 'node_modules', 'opencode-ai', 'node_modules', 'opencode-windows-arm64', 'bin', 'opencode.exe'),
    path.join(appData, 'npm', 'node_modules', 'opencode-ai', 'node_modules', 'opencode-windows-x64-baseline', 'bin', 'opencode.exe'),
  ] : [
    path.join(HOME, '.local', 'bin', 'opencode'),
    path.join(HOME, '.opencode', 'bin', 'opencode'),
    '/usr/local/bin/opencode',
    '/usr/bin/opencode',
  ];
  for (const p of cands) if (fs.existsSync(p) && ocIsPeExe(p)) return p;
  if (IS_WIN) {
    const aiExe = path.join(appData, 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
    if (fs.existsSync(aiExe) && ocIsPeExe(aiExe)) return aiExe;
  }
  try {
    const lines = execFileSync(IS_WIN ? 'where' : 'which', ['opencode'], { encoding: 'utf8', timeout: 3000, windowsHide: true }).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (IS_WIN) {
      const exe = lines.find(l => /\.exe$/i.test(l) && fs.existsSync(l) && ocIsPeExe(l));
      if (exe) return exe;
      const cmd = lines.find(l => /\.(cmd|bat)$/i.test(l) && fs.existsSync(l));
      if (cmd) return cmd;
    } else if (lines[0] && fs.existsSync(lines[0])) {
      return lines[0];
    }
  } catch (e) { /* absent */ }
  if (IS_WIN) {
    const npmCmd = path.join(appData, 'npm', 'opencode.cmd');
    if (fs.existsSync(npmCmd)) return npmCmd;
  }
  return null;
}
function ocExecSpec(bin, args) {
  const b = bin || OC;
  const a = Array.isArray(args) ? args.map(String) : [];
  if (IS_WIN && b && /\.(cmd|bat)$/i.test(b)) {
    const q = s => /[\s"&|<>^()%]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    const line = q(b) + (a.length ? ' ' + a.map(q).join(' ') : '');
    return { cmd: process.env.COMSPEC || 'cmd.exe', args: ['/d', '/s', '/c', '"' + line + '"'], opts: { windowsVerbatimArguments: true } };
  }
  return { cmd: b, args: a, opts: {} };
}

let OC = findOpencode();
const OC_DATA_DIR = path.join(HOME, '.local', 'share', 'opencode');
const OC_SD_DIR = path.join(HOME, '.local', 'share', 'opencode-sd');
const OC_RAM_DIR = !IS_WIN && fs.existsSync('/dev/shm/kloni-ram') ? '/dev/shm/kloni-ram/opencode' : '';
const OC_RAM_SYNC = path.join(__dirname, '..', 'tools', 'opencode-ram-sync.py');
function ocRamReady() {
  if (!OC_RAM_DIR) return true;
  try {
    if (!fs.existsSync(path.join(OC_RAM_DIR, '.ready'))) return false;
    return fs.lstatSync(OC_DATA_DIR).isSymbolicLink() && fs.realpathSync(OC_DATA_DIR) === fs.realpathSync(OC_RAM_DIR);
  } catch (e) { return false; }
}
function ocRamInitAsync() {
  if (!OC_RAM_DIR || !fs.existsSync(OC_RAM_SYNC)) return Promise.resolve();
  if (ocRamReady()) return Promise.resolve();
  // N'agit que si deja migre (symlink present ou dossier SD existant)
  let migrated = false;
  try { migrated = fs.lstatSync(OC_DATA_DIR).isSymbolicLink() || fs.existsSync(OC_SD_DIR); } catch (e) { migrated = fs.existsSync(OC_SD_DIR); }
  if (!migrated) return Promise.resolve();
  return new Promise(resolve => {
    try {
      require('child_process').execFile('python3', [OC_RAM_SYNC, 'init', OC_DATA_DIR, OC_RAM_DIR, OC_SD_DIR], { windowsHide: true, timeout: 30000 }, err => {
        if (err) log('opencode ram init', err.message);
        resolve();
      });
    } catch (e) { log('opencode ram init', e.message); resolve(); }
  });
}
ocRamInitAsync();
const OC_CACHE_FILE = path.join(DATA_DIR, 'opencode-state.json');
const OC_LOCAL_DATA_DIR = IS_WIN ? path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'opencode') : '';
const OC_DB_FILE = () => {
  if (process.env.KLONIDESK_OC_DB) return process.env.KLONIDESK_OC_DB;
  const p = path.join(OC_DATA_DIR, 'opencode.db');
  if (fs.existsSync(p) || !OC_LOCAL_DATA_DIR) return p;
  const p2 = path.join(OC_LOCAL_DATA_DIR, 'opencode.db');
  return fs.existsSync(p2) ? p2 : p;
};
const OC_QUOTA_URL = () => process.env.KLONIDESK_OC_QUOTA_URL || 'https://generativelanguage.googleapis.com/v1alpha:getUsagePerUserQuota';
const OC_AUTH_FILES = [
  path.join(HOME, '.local', 'share', 'opencode', 'auth.json'),
  path.join(HOME, '.config', 'opencode', 'auth.json'),
].concat(OC_LOCAL_DATA_DIR ? [path.join(OC_LOCAL_DATA_DIR, 'auth.json')] : []);
let ocState = { models: [], ultra: false, email: '', checkedAt: 0, quota: null };
try {
  const saved = JSON.parse(fs.readFileSync(OC_CACHE_FILE, 'utf8'));
  if (saved && Array.isArray(saved.models)) ocState = Object.assign(ocState, saved);
} catch (e) { /* 1er lancement */ }
function ocSaveState() {
  try {
    const body = JSON.stringify(ocState, null, 1);
    if (typeof writeLater === 'function') writeLater(OC_CACHE_FILE, body);
    else {
      const tmp = OC_CACHE_FILE + '.tmp.' + process.pid;
      fs.writeFileSync(tmp, body, { mode: 0o600 });
      fs.renameSync(tmp, OC_CACHE_FILE);
    }
  } catch (e) { log('opencode save', e.message); }
}

let ocUserAgent = 'opencode/2.5.1';
function ocRefreshUserAgent() {
  if (!OC || typeof execFileP !== 'function') return;
  const spv = ocExecSpec(OC, ['--version']);
  execFileP(spv.cmd, spv.args, Object.assign({ timeout: 5000 }, spv.opts)).then(out => {
    const m = String(out || '').match(/(\d+\.\d+\.\d+)/);
    if (m) ocUserAgent = 'opencode/' + m[1];
  }).catch(() => {});
}
function ocRefreshBin() {
  const fresh = findOpencode();
  if (fresh && fresh !== OC) {
    OC = fresh;
    ocRefreshUserAgent();
  } else if (!fresh && OC && !fs.existsSync(OC)) {
    OC = null;
  }
  return OC;
}
function ocInstalled() { if (!OC || !fs.existsSync(OC)) ocRefreshBin(); return !!OC; }
function ocReady() { return ocInstalled(); }
async function ocDetectVersion(bin) {
  const b = bin || OC;
  if (!b || !fs.existsSync(b) || typeof execFileP !== 'function') return '';
  try {
    const spv = ocExecSpec(b, ['--version']);
    const out = await execFileP(spv.cmd, spv.args, Object.assign({ timeout: 5000 }, spv.opts));
    const m = String(out || '').match(/(\d+\.\d+\.\d+)/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}
function ocIsOldVersion(ver) {
  const m = String(ver || '').match(/^(\d+)\.(\d+)/);
  if (!m) return false;
  const maj = Number(m[1]), min = Number(m[2]);
  return maj < 2 || (maj === 2 && min < 5);
}

// Lecture stricte en lecture seule du jeton OAuth `google-ai-plan` dans opencode.db (OpenCode v2) ou auth.json (repli)
function ocReadGoogleCred() {
  const dbPath = OC_DB_FILE();
  if (dbPath && fs.existsSync(dbPath)) {
    try {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        const row = db.prepare("SELECT value FROM credential WHERE integration_id = 'google-ai-plan' LIMIT 1").get();
        if (row && row.value) {
          const v = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
          const access = String((v && (v.access || v.access_token)) || '');
          const expires = Number(v && v.expires) || 0;
          const email = String((v && v.metadata && v.metadata.email) || '');
          if (access || email) return { access, expires, email, file: dbPath };
        }
      } finally {
        try { db.close(); } catch (e) { /* ferme */ }
      }
    } catch (e) { /* node:sqlite indisponible ou table absente -> repli auth.json */ }
  }
  for (const f of OC_AUTH_FILES) {
    try {
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      const g = j && (j['google-ai-plan'] || j.google || j.gemini);
      if (g && (g.access || g.access_token || g.refresh || g.token)) {
        return {
          access: String(g.access || g.access_token || ''),
          expires: Number(g.expires || 0),
          email: String((g.metadata && g.metadata.email) || g.email || ''),
          file: f,
        };
      }
    } catch (e) { /* illisible */ }
  }
  return null;
}

// Lecture rapide des credentials OpenCode (sans lancer de sous-processus)
function ocReadAuth() {
  const cred = ocReadGoogleCred();
  if (cred && (cred.access || cred.email)) return { ultra: true, email: cred.email || '', file: cred.file || '' };
  for (const f of OC_AUTH_FILES) {
    try {
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      const raw = JSON.stringify(j || {});
      const hasUltra = /google[-_ ]?ai[-_ ]?ultra|google[-_ ]?ultra|peruserquota|680186431664/i.test(raw)
        || Object.keys(j || {}).some(k => /google|gemini/i.test(k) && j[k] && (j[k].access || j[k].refresh || j[k].token || j[k].type === 'oauth'));
      const em = (raw.match(/[\w.+-]+@gmail\.com/i) || [])[0] || '';
      return { ultra: hasUltra, email: em, file: f };
    } catch (e) { /* illisible */ }
  }
  return { ultra: false, email: '', file: '' };
}

// Formate un modele OpenCode pour l'affichage KloniDesk (priorite aux Gemini 4 du pilote Ultra + top 3 gratuits ancres sur -free$)
const OC_TOP_FREE = [
  [/^opencode\/subq-savant.*-free$/i, 'Savant 1.4', 2, 20],
  [/^opencode\/deepseek-v4.*-free$/i, 'DeepSeek 4.1', 2, 21],
  [/^opencode\/mimo-v2\.6.*-free$/i, 'MiMo 2.6', 3, 22],
];
function ocFormatModel(opt) {
  const id = String(opt && (opt.value || opt.id) || '');
  const rawName = String(opt && opt.name || id);
  const isGoogle = /^google-ai-plan\//i.test(id) || (/gemini|google/i.test(id + ' ' + rawName) && !/-free$/i.test(id));
  const isFree = /-free$/i.test(id) || id === 'opencode/big-pickle';
  let label = rawName.replace(/^[^/]+\/\s*/, '').trim();
  let tier = 2, rank = 50, topFree = false;
  if (/neon/i.test(id) && isGoogle) { label = 'Neon'; tier = 1; rank = 1; }
  else if (/carbon/i.test(id) && isGoogle) { label = 'Carbon'; tier = 1; rank = 2; }
  else if (/hydrogen/i.test(id) && isGoogle) { label = 'Hydrogen'; tier = 3; rank = 3; }
  else if (/flash-lite/i.test(id) && isGoogle) { label = 'Flash Lite'; tier = 3; rank = 9; }
  else if (isGoogle) { tier = 2; rank = 10; }
  else if (isFree) {
    const f = OC_TOP_FREE.find(([re]) => re.test(id));
    if (f) { label = f[1]; tier = f[2]; rank = f[3]; topFree = true; }
    else if (id === 'opencode/big-pickle') { label = 'Big Pickle'; tier = 3; rank = 40; }
  }
  return { id, name: rawName, label, isGoogle, isFree, topFree, tier, rank };
}

// Liste des modeles proposes dans KloniDesk :
// - Google AI Ultra (si connecte) : Neon, Carbon, Hydrogen (3 phares, sans doublon Flash Lite)
// - Top 3 meilleurs gratuits OpenCode strictement -free$ : Savant 1.4, DeepSeek 4.1, MiMo 2.6
function ocModels() {
  const all = (ocState.models || []).map(ocFormatModel).filter(m => m.id);
  all.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const dedup = arr => { const seen = new Set(); return arr.filter(m => { const k = m.label.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };
  const goog = ocState.ultra ? dedup(all.filter(m => m.isGoogle && !/flash-lite/i.test(m.id))) : [];
  const topFree = dedup(all.filter(m => m.topFree));
  const freePicked = topFree.length ? topFree : dedup(all.filter(m => m.isFree)).slice(0, 3);
  const picked = goog.concat(freePicked);
  if (picked.length) return picked;
  return [{ id: 'opencode/deepseek-v4.1-flash-free', name: 'OpenCode / DeepSeek V4.1 Flash Free', label: 'DeepSeek 4.1', isGoogle: false, isFree: true, topFree: true, tier: 2, rank: 21 }];
}
function ocDefaultModel() {
  const ms = ocModels();
  const neon = ms.find(m => /neon/i.test(m.id));
  return (neon || ms[0] || { id: 'opencode/deepseek-v4.1-flash-free' }).id;
}

// Environnement rapide pour OpenCode CLI/ACP :
// - snapshots=false : evite `git write-tree` + pack sur tout le depot a CHAQUE etape (+15 a 50 s sur SD / gros repos)
// - OPENCODE_DISABLE_FILEWATCHER=1 : evite 30+ watchers inotify par session ACP
// - OPENCODE_DISABLE_AUTOUPDATE=1 : KloniDesk gere les mises a jour (48-mises-a-jour.js)
// Respecte un reglage explicite `snapshots: true` dans ~/.config/opencode/opencode.json.
function ocUserWantsSnapshots() {
  try {
    const f = path.join(HOME, '.config', 'opencode', 'opencode.json');
    if (!fs.existsSync(f)) return false;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    return !!(j && (j.snapshots === true || j.snapshot === true));
  } catch (e) { return false; }
}
function ocEnvBase() {
  const env = Object.assign({}, process.env, {
    HOME, USERPROFILE: HOME, NO_COLOR: '1',
    OPENCODE_DISABLE_FILEWATCHER: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
  });
  if (!ocUserWantsSnapshots()) {
    let cfg = {};
    try { if (env.OPENCODE_CONFIG_CONTENT) cfg = JSON.parse(env.OPENCODE_CONFIG_CONTENT); } catch (e) { cfg = {}; }
    if (cfg && typeof cfg === 'object' && cfg.snapshots === undefined && cfg.snapshot === undefined) {
      cfg.snapshots = false;
      env.OPENCODE_CONFIG_CONTENT = JSON.stringify(cfg);
    }
  }
  return env;
}

// Compteur local de tokens OpenCode (`opencode stats --models`, cache 10 min non bloquant — rafraichi apres un tour OpenCode, jamais en boucle toutes les 60 s sur disque)
let ocStatsCache = { at: 0, busy: false, ultraTokens: 0, freeTokens: 0, totalTokens: 0, ultraSteps: 0, freeSteps: 0 };
function ocParseTok(s) {
  const m = String(s || '').trim().match(/^([\d.,]+)\s*([kmb])?$/i);
  if (!m) return 0;
  const v = parseFloat(m[1].replace(',', '.')) || 0;
  const u = (m[2] || '').toLowerCase();
  return Math.round(v * (u === 'b' ? 1e9 : u === 'm' ? 1e6 : u === 'k' ? 1e3 : 1));
}
function ocRefreshStats(force) {
  if (!ocInstalled() || ocStatsCache.busy || (!force && Date.now() - ocStatsCache.at < 600000)) return;
  // Eviter toute contention SQLite sur opencode.db pendant qu'une session OpenCode demarre
  if (typeof sessions !== 'undefined' && [...sessions.values()].some(x => x && x.opencode && x.acpStarting)) {
    setTimeout(() => ocRefreshStats(force), 5000);
    return;
  }
  ocStatsCache.busy = true;
  const { execFile } = require('child_process');
  const sp = ocExecSpec(OC, ['stats', '--models']);
  execFile(sp.cmd, sp.args, Object.assign({ encoding: 'utf8', timeout: 15000, killSignal: 'SIGKILL', env: ocEnvBase(), windowsHide: true }, sp.opts), (err, out) => {
    ocStatsCache.busy = false;
    if (err || !out) { ocStatsCache.at = Date.now() - 540000; return; }
    ocStatsCache.at = Date.now();
    let ultraTokens = 0, freeTokens = 0, ultraSteps = 0, freeSteps = 0;
    for (const line of String(out).split(/\r?\n/)) {
      const m = line.replace(/\x1b\[[0-9;]*m/g, '').trim().match(/^(\S+)\s+([\d.,]+[kmb]?)\s+(\d+)\s+\$/i);
      if (!m) continue;
      const mid = m[1], toks = ocParseTok(m[2]), steps = Number(m[3]) || 0;
      if (/google-ai-plan|gemini/i.test(mid)) { ultraTokens += toks; ultraSteps += steps; }
      else { freeTokens += toks; freeSteps += steps; }
    }
    ocStatsCache.ultraTokens = ultraTokens;
    ocStatsCache.freeTokens = freeTokens;
    ocStatsCache.totalTokens = ultraTokens + freeTokens;
    ocStatsCache.ultraSteps = ultraSteps;
    ocStatsCache.freeSteps = freeSteps;
  });
}
if (OC) setTimeout(() => ocRefreshStats(true), 8000);

// ---------- Jauge mensuelle Google AI Ultra via OpenCode (`GET generativelanguage.googleapis.com/v1alpha:getUsagePerUserQuota`, 13/12/2026) ----------
// Meme endpoint officiel que PR anomalyco/opencode #70283 : Bearer OAuth (sans DPoP) + User-Agent `opencode/<semver>`.
// Cache 60 s en memoire + persistance dans opencode-state.json (si le jeton OAuth a expire entre deux tours, on garde la derniere jauge connue avec stale:true).
if (OC) ocRefreshUserAgent();
let ocQuotaBusy = null, ocQuotaCheckedAt = 0, ocQuotaStale = false, ocQuotaErr = '';
function ocRound1(n) { return Math.min(100, Math.max(0, Math.round(n * 10) / 10)); }
function ocParseQuotaPayload(body) {
  if (!body || typeof body.remainingPercentage !== 'number' || !Number.isFinite(body.remainingPercentage)) return null;
  const remainingPct = ocRound1(body.remainingPercentage);
  const pctExact = ocRound1(100 - remainingPct);
  const pct = Math.round(pctExact);
  const parsedReset = body.resetTime ? Date.parse(body.resetTime) : NaN;
  const resetsAt = Number.isFinite(parsedReset) ? Math.round(parsedReset / 1000) : null;
  const models = pctExact > 0 && Array.isArray(body.modelUsages)
    ? body.modelUsages
      .filter(m => m && m.modelId && typeof m.usedPercentage === 'number' && Number.isFinite(m.usedPercentage) && m.usedPercentage > 0)
      .map(m => {
        const id = String(m.modelId);
        const f = ocFormatModel({ id: 'google-ai-plan/' + id, name: id });
        return { id, label: f.label || id, pct: ocRound1(m.usedPercentage) };
      })
      .sort((a, b) => b.pct - a.pct)
    : [];
  return { pct, pctExact, remainingPct, resetsAt, models, at: Date.now() };
}
function ocQuotaView() {
  const q = ocState && ocState.quota;
  if (!q || typeof q.pct !== 'number') return null;
  const expired = !!(q.resetsAt && q.resetsAt * 1000 < Date.now());
  return {
    pct: expired ? 0 : q.pct,
    pctExact: expired ? 0 : (typeof q.pctExact === 'number' ? q.pctExact : q.pct),
    remainingPct: expired ? 100 : (typeof q.remainingPct === 'number' ? q.remainingPct : ocRound1(100 - q.pct)),
    resetsAt: q.resetsAt || null,
    models: expired ? [] : (Array.isArray(q.models) ? q.models : []),
    at: q.at || 0,
    stale: !!(ocQuotaStale && !expired),
    error: ocQuotaErr || '',
  };
}
async function ocRefreshQuota(force) {
  if (!ocInstalled()) return null;
  if (ocQuotaBusy) return ocQuotaBusy;
  if (!force && Date.now() - ocQuotaCheckedAt < 60000) return ocQuotaView();
  ocQuotaBusy = (async () => {
    try {
      const cred = ocReadGoogleCred();
      if (!cred || !cred.access) return ocQuotaView();
      if (cred.email && !ocState.email) ocState.email = cred.email;
      if (cred.expires && cred.expires < Date.now() + 10000) {
        ocQuotaStale = true;
        ocQuotaErr = '';
        ocQuotaCheckedAt = Date.now();
        return ocQuotaView();
      }
      ocQuotaCheckedAt = Date.now();
      const r = await fetch(OC_QUOTA_URL(), {
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + cred.access,
          'User-Agent': ocUserAgent,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) {
        ocQuotaErr = 'HTTP ' + r.status;
        if (r.status === 401 || r.status === 403) ocQuotaStale = true;
        return ocQuotaView();
      }
      const j = await r.json().catch(() => null);
      const parsed = ocParseQuotaPayload(j);
      if (!parsed) {
        ocQuotaErr = '';
        return ocQuotaView();
      }
      ocState.quota = parsed;
      ocState.ultra = true;
      if (cred.email) ocState.email = cred.email;
      ocQuotaStale = false;
      ocQuotaErr = '';
      ocSaveState();
      return ocQuotaView();
    } catch (e) {
      ocQuotaErr = e && e.message ? String(e.message).slice(0, 80) : 'erreur réseau';
      return ocQuotaView();
    }
  })().finally(() => { ocQuotaBusy = null; });
  return ocQuotaBusy;
}
if (OC && !process.env.KLONIDESK_NO_ALERTS) setTimeout(() => { ocRefreshQuota(true).catch(() => {}); }, 5000);

function ocReadAuthEmail() {
  try {
    const sp = ocExecSpec(OC, ['auth', 'list']);
    const out = execFileSync(sp.cmd, sp.args, Object.assign({ encoding: 'utf8', timeout: 4000, env: ocEnvBase(), windowsHide: true }, sp.opts));
    const line = String(out || '').split(/\r?\n/).find(l => /google\s+ai\s+ultra/i.test(l));
    const em = line && line.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
    return em ? em[0] : '';
  } catch (e) { return ''; }
}

// Decouverte des modeles reels via un handshake `opencode acp` (0 quota consomme)
let ocProbeBusy = null;
async function ocRefreshModels() {
  if (!ocInstalled()) return ocState;
  if (ocProbeBusy) return ocProbeBusy;
  ocProbeBusy = new Promise(resolve => {
    const env = ocEnvBase();
    let buf = '', done = false;
    const sp = ocExecSpec(OC, ['acp']);
    const p = spawn(sp.cmd, sp.args, Object.assign({ cwd: DEFAULT_CWD, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }, sp.opts));
    const fin = () => {
      if (done) return; done = true; clearTimeout(tm);
      try { killTree(p); } catch (e) { /* deja fini */ }
      const auth = ocReadAuth();
      ocState.ultra = auth.ultra || (ocState.models || []).some(m => /gemini|google/i.test(String(m.value || m.id || '')));
      const em = auth.email || (ocState.ultra ? ocReadAuthEmail() : '');
      if (em) ocState.email = em;
      else if (!ocState.ultra) ocState.email = '';
      ocState.checkedAt = Date.now();
      ocSaveState();
      resolve(ocState);
    };
    const tm = setTimeout(fin, 18000);
    p.on('error', fin);
    p.on('exit', fin);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!l.trim()) continue;
        let o; try { o = JSON.parse(l); } catch (e) { continue; }
        if (o.id === 1 && !o.error) {
          try { p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: DEFAULT_CWD, mcpServers: [] } }) + '\n'); } catch (e) { fin(); }
        } else if (o.id === 2) {
          const opts = (((o.result && o.result.configOptions) || []).find(c => c.id === 'model') || {}).options;
          if (Array.isArray(opts) && opts.length) ocState.models = opts;
          fin();
        }
      }
    });
    try { p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } }) + '\n'); } catch (e) { fin(); }
  }).finally(() => { ocProbeBusy = null; });
  return ocProbeBusy;
}

// Au demarrage : sonde non bloquante si cache vide et binaire present
if (OC && !ocState.checkedAt) setTimeout(() => { ocRefreshModels().then(() => { if (typeof broadcastList === 'function') broadcastList(); }).catch(() => {}); }, 4000);

function ocExtPick() {
  if (typeof extPick !== 'function' || typeof extDispatch !== 'function') return null;
  const br = extPick({});
  return br && !br.error && br.id ? br : null;
}

function ocView() {
  const inst = ocInstalled();
  const auth = inst ? ocReadAuth() : { ultra: false, email: '' };
  const hasGoogleModels = (ocState.models || []).some(m => /gemini|google/i.test(String(m.value || m.id || '')));
  const br = ocExtPick();
  if (inst && !ocStatsCache.at) ocRefreshStats();
  return {
    available: inst,
    ultra: !!(auth.ultra || hasGoogleModels),
    email: auth.email || ocState.email || '',
    models: inst ? ocModels() : [],
    checkedAt: ocState.checkedAt || 0,
    autoChrome: !!br,
    browserName: br && typeof extName === 'function' ? extName(br) : '',
    usage: {
      ultraTokens: ocStatsCache.ultraTokens,
      freeTokens: ocStatsCache.freeTokens,
      totalTokens: ocStatsCache.totalTokens,
      ultraSteps: ocStatsCache.ultraSteps,
      freeSteps: ocStatsCache.freeSteps,
    },
    quota: ocQuotaView(),
  };
}

// ---- Connexion OAuth Google AI Ultra (`opencode auth login "Google AI Ultra plan"`) ----
const ocLogins = new Map(); // id -> { id, p, url, port, done, ok, out, at, canceled, extBrowserId, extSess }
function ocParseTabs(r) {
  try {
    const t = r && Array.isArray(r.content) && r.content.find(x => x && x.type === 'text');
    if (!t || !t.text) return [];
    const j = JSON.parse(t.text);
    return Array.isArray(j.availableTabs) ? j.availableTabs : [];
  } catch (e) { return []; }
}
function ocCloseExtGroup(L) {
  if (!L || !L.extBrowserId || !L.extSess || typeof extDispatch !== 'function') return;
  const bid = L.extBrowserId, sess = L.extSess;
  L.extBrowserId = '';
  extDispatch(bid, 'close_group', {}, sess, 8000).catch(() => {});
}
async function ocLaunchChromeAuto(L, br) {
  const sess = { id: 'oc-oauth-' + L.id, title: 'OpenCode Google AI Ultra' };
  L.extBrowserId = br.id;
  L.extSess = sess;
  const ctx = await extDispatch(br.id, 'tabs_context_mcp', { createIfEmpty: true }, sess, 3500);
  if (!ctx || ctx.error) { L.extBrowserId = ''; return false; }
  const tabs = ocParseTabs(ctx);
  const tabId = tabs[0] && tabs[0].tabId;
  if (!tabId) { ocCloseExtGroup(L); return false; }
  // Ouvre la page Google OAuth et passe l'onglet devant l'utilisateur (sans attendre le chargement complet pour rester reactif)
  extDispatch(br.id, 'navigate', { url: L.url, tabId }, sess, 25000).catch(() => {});
  setTimeout(() => { if (!L.done && !L.canceled && L.extBrowserId) extDispatch(br.id, 'show_tab', { tabId }, sess, 10000).catch(() => {}); }, 350);
  // Surveille l'onglet (toutes les 300 ms) : des que Chrome redirige vers 127.0.0.1:<port>/oauth2callback?..., on ferme l'onglet et on valide sur pi6
  (async () => {
    while (!L.done && !L.canceled && Date.now() - L.at < 10 * 60000) {
      await new Promise(r => setTimeout(r, 300));
      if (L.done || L.canceled || !L.extBrowserId) break;
      let res;
      try { res = await extDispatch(br.id, 'tabs_context_mcp', {}, sess, 8000); } catch (e) { continue; }
      const list = ocParseTabs(res);
      if (!list.length) break; // l'utilisateur a ferme l'onglet
      const hit = list.find(t => /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/oauth2callback\?/i.test(String(t.url || '')) && /[?&]code=/.test(String(t.url || '')));
      if (hit && !L.used) {
        try {
          const u = new URL(String(hit.url).replace(/^https?:\/\/localhost:/i, 'http://127.0.0.1:'));
          const code = u.searchParams.get('code') || '';
          const state = u.searchParams.get('state') || '';
          if (code && L.port && (!L.state || state === L.state)) {
            L.used = true;
            ocCloseExtGroup(L);
            const q = new URLSearchParams({ code }); if (state) q.set('state', state);
            await fetch('http://127.0.0.1:' + L.port + '/oauth2callback?' + q.toString(), { signal: AbortSignal.timeout(10000) });
            break;
          }
        } catch (e) {
          log('opencode auto-callback', e.message);
        }
      }
    }
    if (L.canceled || L.done) ocCloseExtGroup(L);
  })();
  return true;
}
function ocStartLogin(standalone) {
  // Ferme une ancienne tentative encore ouverte
  for (const [k, L] of ocLogins.entries()) {
    L.canceled = true;
    if (L.timer) clearTimeout(L.timer);
    ocCloseExtGroup(L);
    if (!L.done) { try { killTree(L.p); } catch (e) { /* fini */ } }
    ocLogins.delete(k);
  }
  ocRefreshBin();
  const id = crypto.randomBytes(6).toString('hex');
  const env = Object.assign({}, process.env, { HOME, USERPROFILE: HOME, NO_COLOR: '1', BROWSER: 'true', OPENCODE_DISABLE_AUTOUPDATE: '1' });
  const args = standalone !== false ? ['auth', 'login', '--standalone', 'google-ai-plan'] : ['auth', 'login', 'google-ai-plan'];
  const sp = ocExecSpec(OC, args);
  const p = spawn(sp.cmd, sp.args, Object.assign({ cwd: DEFAULT_CWD, env, windowsHide: true, detached: !IS_WIN, stdio: ['pipe', 'pipe', 'pipe'] }, sp.opts));
  const L = { id, p, url: '', port: 0, state: '', used: false, done: false, ok: false, out: '', at: Date.now(), canceled: false, extBrowserId: '', extSess: null, timer: null };
  ocLogins.set(id, L);
  p.on('error', err => {
    L.out = (L.out + '\n' + (err && err.message || 'erreur spawn opencode')).slice(-4000);
    L.done = true;
    L.ok = false;
  });
  L.timer = setTimeout(() => {
    if (!L.done) { L.canceled = true; ocCloseExtGroup(L); try { killTree(L.p); } catch (e) { /* fini */ } L.done = true; }
  }, 10 * 60000);
  const onData = d => {
    const s = String(d);
    L.out = (L.out + s).slice(-4000);
    if (!L.url) {
      const m = L.out.match(/https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?[^\s\r\n]+/);
      if (m) {
        L.url = m[0];
        try {
          const u = new URL(L.url);
          L.state = u.searchParams.get('state') || '';
          const redir = u.searchParams.get('redirect_uri') || '';
          const pm = redir.match(/127\.0\.0\.1:(\d+)\/oauth2callback/);
          if (pm) L.port = Number(pm[1]) || 0;
        } catch (e) { /* fallback regex */ }
        if (!L.port) {
          const pm = decodeURIComponent(L.url).match(/127\.0\.0\.1:(\d+)\/oauth2callback/);
          if (pm) L.port = Number(pm[1]) || 0;
        }
      }
    }
  };
  p.stdout.setEncoding('utf8'); p.stdout.on('data', onData);
  p.stderr.setEncoding('utf8'); p.stderr.on('data', onData);
  p.stdin.on('error', () => { /* ferme */ });
  p.on('exit', code => {
    L.done = true;
    L.ok = code === 0;
    if (L.timer) { clearTimeout(L.timer); L.timer = null; }
    ocCloseExtGroup(L);
    if (L.ok) {
      Promise.all([ocRefreshModels(), ocRefreshQuota(true)]).then(() => { if (typeof broadcastList === 'function') broadcastList(); }).catch(() => {});
    }
  });
  return L;
}

async function ocOp(b, here) {
  if (!ocInstalled()) return [400, { error: 'OpenCode CLI non installe sur cette machine' }];
  if (b.op === 'oc-refresh') {
    if (b.quotaOnly) {
      await ocRefreshQuota(true);
    } else {
      await Promise.all([ocRefreshModels(), ocRefreshQuota(true)]);
      ocRefreshStats(true);
    }
    return [200, { ok: true, opencode: ocView() }];
  }
  if (b.op === 'oc-add') {
    ocRefreshBin();
    if (!OC) return [400, { error: 'OpenCode CLI non installe sur cette machine' }];
    const ver = await ocDetectVersion(OC);
    if (ver) ocUserAgent = 'opencode/' + ver;
    if (ocIsOldVersion(ver)) {
      return [500, { error: 'OpenCode est trop ancien (v' + ver + ' sans Google AI Ultra). Ouvre « Outils » et mets OpenCode à jour vers la v2.5+.' }];
    }
    const L = ocStartLogin(true);
    for (let i = 0; i < 75 && !L.url && !L.done; i++) await new Promise(r => setTimeout(r, 200));
    if (!L.url) {
      const tail = L.out.replace(/\s+/g, ' ').slice(-220) || ('opencode n’a pas répondu (' + (OC || '?') + ')');
      if (!L.done) { L.canceled = true; if (L.timer) { clearTimeout(L.timer); L.timer = null; } try { killTree(L.p); } catch (e) { /* fini */ } L.done = true; }
      const errMsg = /Integration not found/i.test(tail) && (!ver || ocIsOldVersion(ver))
        ? 'OpenCode est trop ancien (' + (ver ? 'v' + ver : 'version 1.x') + ' sans Google AI Ultra). Ouvre « Outils » et mets OpenCode à jour vers la v2.5+.'
        : 'Lien Google introuvable (' + (ver ? 'v' + ver + ' · ' : '') + (OC || '?') + ') : ' + tail;
      return [500, { error: errMsg }];
    }
    let autoChrome = false, browserName = '';
    const br = ocExtPick();
    if (br) {
      autoChrome = await ocLaunchChromeAuto(L, br).catch(() => false);
      if (autoChrome && typeof extName === 'function') browserName = extName(br);
    }
    return [200, { id: L.id, url: L.url, port: L.port, here: !!here, autoChrome, browserName }];
  }
  if (b.op === 'oc-code') {
    const L = ocLogins.get(String(b.id || '')) || [...ocLogins.values()].find(x => !x.done) || null;
    if (!L || L.done || !L.port) return [400, { error: 'Connexion expirée : clique sur Nouveau lien Google' }];
    if (L.used) return [400, { error: 'Lien déjà utilisé : attends la finalisation ou recommence' }];
    const raw = String(b.code || '').trim();
    if (!raw || raw.length < 12) return [400, { error: 'Colle l’adresse complète http://127.0.0.1:…/oauth2callback?code=…' }];
    let code = '', state = '';
    if (/^https?:\/\//i.test(raw)) {
      let u;
      try { u = new URL(raw); } catch (e) { return [400, { error: 'Adresse invalide' }]; }
      if ((u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') || u.pathname !== '/oauth2callback') {
        return [400, { error: 'Adresse refusée : seul http://127.0.0.1:…/oauth2callback?… est accepté' }];
      }
      code = u.searchParams.get('code') || '';
      state = u.searchParams.get('state') || '';
      if (!code) return [400, { error: 'Paramètre code manquant dans le lien de retour' }];
      if (L.state && state !== L.state) return [400, { error: 'Lien de retour invalide (state différent de la tentative en cours)' }];
    } else {
      return [400, { error: 'Adresse invalide : copie toute la barre d’adresse commençant par http://127.0.0.1:…/oauth2callback?…' }];
    }
    L.used = true;
    ocCloseExtGroup(L);
    // Reconstruit strictement l'URL vers le port local ouvert par L (jamais un host/port/path fourni par le client)
    try {
      const q = new URLSearchParams({ code });
      if (state) q.set('state', state);
      await fetch('http://127.0.0.1:' + L.port + '/oauth2callback?' + q.toString(), { signal: AbortSignal.timeout(10000) });
    } catch (e) {
      L.used = false;
      return [400, { error: 'Le serveur local OpenCode ne répond plus : clique sur Nouveau lien Google' }];
    }
    for (let i = 0; i < 40 && !L.done; i++) await new Promise(r => setTimeout(r, 250));
    if (!L.done) return [200, { ok: true, pending: true }];
    if (!L.ok) return [400, { error: 'Validation refusée : ' + L.out.replace(/\s+/g, ' ').slice(-220) }];
    await ocRefreshModels();
    if (typeof broadcastList === 'function') broadcastList();
    return [200, { ok: true, opencode: ocView() }];
  }
  if (b.op === 'oc-cancel') {
    const L = ocLogins.get(String(b.id || ''));
    if (L) {
      L.canceled = true;
      if (L.timer) { clearTimeout(L.timer); L.timer = null; }
      ocCloseExtGroup(L);
      if (!L.done) { try { killTree(L.p); } catch (e) { /* fini */ } L.done = true; }
    }
    return [200, { ok: true }];
  }
  if (b.op === 'oc-status') {
    const L = ocLogins.get(String(b.id || ''));
    return [200, L ? { done: L.done, ok: L.ok, tail: L.done && !L.ok ? L.out.slice(-260) : '' } : { none: true }];
  }
  return [400, { error: 'operation OpenCode inconnue' }];
}

// ---------- Moteur ACP `opencode acp` ----------
const OC_TOOLS = {
  shell: 'Bash', bash: 'Bash', run_command: 'Bash',
  read: 'Read', view_file: 'Read', read_file: 'Read',
  write: 'Write', write_file: 'Write',
  edit: 'Edit', patch: 'Edit', apply_patch: 'Edit', multiedit: 'Edit',
  grep: 'Grep', glob: 'Glob', list: 'Glob', ls: 'Glob',
  webfetch: 'WebFetch', websearch: 'WebSearch',
  todowrite: 'TodoWrite', todoread: 'TodoWrite',
  question: 'AskUserQuestion', ask_question: 'AskUserQuestion',
};
function ocToolName(rawName, p) {
  const n = String(rawName || 'outil');
  if (OC_TOOLS[n]) return OC_TOOLS[n];
  if (OC_TOOLS[n.toLowerCase()]) return OC_TOOLS[n.toLowerCase()];
  return n;
}
function ocToolInput(rawName, p) {
  p = p || {};
  const n = String(rawName || '').toLowerCase();
  if (n === 'shell' || n === 'bash' || n === 'run_command') return { command: String(p.command || p.CommandLine || '').slice(0, 4000) };
  if (/^(read|write|edit|patch|view_file|read_file|write_file)$/.test(n)) {
    return { file_path: String(p.filePath || p.file_path || p.path || p.Path || '') };
  }
  if (n === 'grep') return { pattern: String(p.pattern || p.query || ''), path: String(p.path || '') };
  if (n === 'glob' || n === 'list') return { pattern: String(p.pattern || p.path || '') };
  if (n === 'websearch') return { query: String(p.query || '') };
  if (n === 'webfetch') return { url: String(p.url || '') };
  return p;
}
function ocToolHasPayload(rawName, p) {
  if (!p || typeof p !== 'object') return false;
  const n = String(rawName || '').toLowerCase();
  if (n === 'shell' || n === 'bash') return !!(p.command || p.CommandLine);
  if (/^(read|write|edit|patch)$/.test(n)) return !!(p.filePath || p.file_path || p.path);
  return Object.keys(p).length > 0;
}
// OpenCode met le vrai texte de sortie dans u.content[].content.text (rawOutput ne porte souvent que {metadata:{exit:0}})
function ocToolOutput(u) {
  if (Array.isArray(u.content)) {
    const t = u.content.map(c => c && c.content && typeof c.content.text === 'string' ? c.content.text : (c && typeof c.text === 'string' ? c.text : '')).filter(Boolean).join('\n');
    if (t) return t;
  }
  const ro = u.rawOutput;
  if (typeof ro === 'string') return ro;
  if (ro && typeof ro === 'object') {
    if (typeof ro.output === 'string') return ro.output;
    if (typeof ro.content === 'string') return ro.content;
    if (typeof ro.error === 'string') return ro.error;
    try { return JSON.stringify(ro); } catch (e) { /* ignore */ }
  }
  return 'fait';
}

function ocWrite(s, obj) {
  if (!s.acpProc || !s.acpProc.stdin || !s.acpProc.stdin.writable) return false;
  try { s.acpProc.stdin.write(JSON.stringify(obj) + '\n'); return true; } catch (e) { log('opencode acp write', s.id, e.message); return false; }
}
function ocPromptsInFlight(s) {
  let n = 0;
  if (s.acpWait) for (const w of s.acpWait.values()) if (w.method === 'session/prompt') n++;
  return n;
}
function ocReq(s, method, params) {
  return new Promise((resolve, reject) => {
    const id = ++s.acpSeq;
    s.acpWait.set(id, { resolve, reject, method });
    if (!ocWrite(s, { jsonrpc: '2.0', id, method, params })) { s.acpWait.delete(id); reject(new Error('opencode acp ferme')); }
  });
}

function ocFlushStream(s) {
  const st = s.acpStream;
  if (!st) return;
  if (st.openIdx !== null) { emit(s, { type: 'stream_event', event: { type: 'content_block_stop', index: st.openIdx } }, false); st.openIdx = null; st.openKind = ''; }
  const content = [];
  if (st.think && st.think.trim()) content.push({ type: 'thinking', thinking: st.think });
  if (st.text && st.text.trim()) { content.push({ type: 'text', text: st.text }); s.cxLast = st.text; }
  if (content.length) cxEmit(s, { type: 'assistant', message: { id: st.mid, role: 'assistant', model: 'opencode', content } });
  s.acpStream = null;
}
function ocEnsureStream(s, kind) {
  let st = s.acpStream;
  if (!st) {
    s.acpMsgSeq = (s.acpMsgSeq || 0) + 1;
    const mid = 'oc-' + s.id + '-' + s.cxTurn + '-m' + s.acpMsgSeq;
    st = s.acpStream = { mid, nextIdx: 0, openIdx: null, openKind: '', think: '', text: '' };
    emit(s, { type: 'stream_event', event: { type: 'message_start', message: { id: mid, role: 'assistant', model: 'opencode', content: [] } } }, false);
  }
  if (st.openKind !== kind) {
    if (st.openIdx !== null) emit(s, { type: 'stream_event', event: { type: 'content_block_stop', index: st.openIdx } }, false);
    const idx = st.nextIdx++;
    st.openIdx = idx; st.openKind = kind;
    emit(s, { type: 'stream_event', event: { type: 'content_block_start', index: idx, content_block: kind === 'thinking' ? { type: 'thinking', thinking: '' } : { type: 'text', text: '' } } }, false);
  }
  return st;
}

// Filtre les MCP HTTP distants sans en-tete d'authentification (ex. connecteurs OAuth propres a Claude Code dans ~/.claude.json :
// ils renvoient systematiquement HTTP 401 dans OpenCode et ralentissent chaque session/new).
function ocFilterMcp(mcp) {
  if (!mcp) return { acpServers: [], initMcp: [] };
  const drop = new Set();
  const acpServers = (mcp.acpServers || []).filter(sv => {
    if (sv && sv.type === 'http' && sv.url && !/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(sv.url) && (!sv.headers || !sv.headers.length)) {
      drop.add(sv.name);
      return false;
    }
    return true;
  });
  const initMcp = (mcp.initMcp || []).filter(m => !drop.has(m.name));
  return { acpServers, initMcp };
}

function ocModelLabel(id) {
  const raw = String(id || '').trim();
  if (!raw || raw === 'opencode' || raw === 'codex') return '';
  const hit = (ocState.models || []).find(m => (m.value || m.id) === raw);
  const f = ocFormatModel(hit || { id: raw, name: raw });
  return f.label || raw;
}

const OC_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'default']);
function ocNormEffort(eff) {
  const v = String(eff || '').trim().toLowerCase();
  if (!v || v === 'auto' || v === 'default') return 'default';
  if (v === 'max' || v === 'ultra') return 'xhigh';
  return OC_EFFORTS.has(v) ? v : 'default';
}

async function ocApplyConfig(s) {
  if (!s.acpReady || !s.codexThread) return;
  const wantModel = s.model && s.model !== 'opencode' && s.model !== 'codex' ? s.model : ocDefaultModel();
  const mode = (typeof lockBypass === 'function' && lockBypass()) ? 'bypassPermissions' : (s.mode || 'bypassPermissions');
  s.mode = mode; s.permissionMode = mode;
  const ocMode = mode === 'plan' ? 'plan' : 'build';
  const wantEffort = ocNormEffort(s.effort);
  const jobs = [];
  if (wantModel && s.acpAppliedModel !== wantModel) {
    jobs.push(ocReq(s, 'session/set_config_option', { sessionId: s.codexThread, configId: 'model', value: wantModel }).then(res => {
      s.acpAppliedModel = wantModel;
      // Changer de modele peut reinitialiser effort cote OpenCode : lire la valeur reelle retournee si presente
      const eOpt = ((res && res.configOptions) || []).find(c => c.id === 'effort');
      if (eOpt && eOpt.currentValue) s.acpAppliedEffort = String(eOpt.currentValue);
      else if (s.acpAppliedEffort && s.acpAppliedEffort !== 'default') s.acpAppliedEffort = '';
    }));
  }
  if (s.acpAppliedMode !== ocMode) {
    jobs.push(ocReq(s, 'session/set_config_option', { sessionId: s.codexThread, configId: 'mode', value: ocMode }).then(() => { s.acpAppliedMode = ocMode; }));
  }
  try {
    if (jobs.length) await Promise.all(jobs);
    if (s.acpHasEffort !== false && wantEffort && s.acpAppliedEffort !== wantEffort) {
      await ocReq(s, 'session/set_config_option', { sessionId: s.codexThread, configId: 'effort', value: wantEffort });
      s.acpAppliedEffort = wantEffort;
    }
  } catch (e) { log('opencode acp config', s.id, e.message); }
}

function ocControl(s, changes) {
  if (changes.model !== undefined && changes.model) {
    s.model = String(changes.model);
    emit(s, { type: 'kloni', subtype: 'notice', text: 'Modèle OpenCode : ' + (ocModelLabel(s.model) || s.model) });
  }
  if (changes.effort !== undefined) {
    const v = String(changes.effort || '');
    s.effort = v === 'auto' || v === 'default' ? '' : v;
    emit(s, { type: 'kloni', subtype: 'notice', text: 'Réflexion OpenCode : ' + (s.effort || 'auto') });
  }
  if (changes.mode !== undefined) {
    s.mode = changes.mode; s.permissionMode = changes.mode;
    if (s.init) s.init.permissionMode = changes.mode;
    emit(s, { type: 'kloni', subtype: 'mode', mode: changes.mode });
  }
  saveOpen(); broadcastList();
  if (s.acpReady) ocApplyConfig(s).catch(() => {});
}

function ocAnswerPerm(s, reqId, decision, message, answers) {
  const r = s.perms.get(reqId);
  if (!r || !r._acpId) return false;
  s.perms.delete(reqId);
  const opts = r._acpOpts || [];
  let pick = null;
  if (decision === 'deny') pick = opts.find(x => x.kind === 'reject_once' || x.kind === 'reject_always') || opts[opts.length - 1];
  else if (decision === 'always') pick = opts.find(x => x.kind === 'allow_always') || opts.find(x => x.kind === 'allow_once') || opts[0];
  else pick = opts.find(x => x.kind === 'allow_once') || opts[0];
  if (pick) ocWrite(s, { jsonrpc: '2.0', id: r._acpId, result: { outcome: { outcome: 'selected', optionId: pick.optionId } } });
  else ocWrite(s, { jsonrpc: '2.0', id: r._acpId, result: { outcome: { outcome: 'cancelled' } } });
  if (!s.perms.size) { s.status = 'working'; broadcastList(); }
  emit(s, { type: 'kloni', subtype: 'perm_done', reqId, decision, answers: answers || null });
  return true;
}

function ocClearCancelTimer(s) {
  if (s.acpCancelTimer) { clearTimeout(s.acpCancelTimer); s.acpCancelTimer = null; }
}
function ocDrainQueue(s) {
  if (!s.acpBusy && s.status !== 'working' && s.done && s.queue && s.queue.length && sessions.get(s.id) === s) {
    // 13/12 : si plusieurs messages se sont accumules en file, les regrouper en un tour coherent pour qu'OpenCode les lise tous ensemble
    const items = s.queue.splice(0);
    const direct = items.every(m => m.direct);
    const text = items.map(m => m.text).filter(Boolean).join('\n\n');
    const images = items.flatMap(m => m.images || []);
    broadcastList();
    setTimeout(() => {
      if (sessions.get(s.id) !== s) return;
      if (direct) { s.status = 'working'; s.done = false; broadcastList(); ocSend(s, text, images); }
      else send(s, text, images);
    }, 250);
  }
}

function ocOnAcp(s, o) {
  lastActivity = Date.now(); s.updated = Date.now();
  if (o.id !== undefined && !o.method) {
    const w = s.acpWait && s.acpWait.get(o.id);
    if (w) { s.acpWait.delete(o.id); if (o.error) w.reject(new Error(o.error.message || JSON.stringify(o.error))); else w.resolve(o.result); return; }
    if (s.acpOrphanPrompt && s.acpBusy && ocPromptsInFlight(s) === 0 && ((o.result && o.result.stopReason) || o.error)) {
      s.acpOrphanPrompt = false;
      ocClearCancelTimer(s);
      ocFlushStream(s);
      s.acpBusy = false; s.cxLive = null;
      if (!s.cxEnded) {
        s.cxEnded = true;
        if (o.error) cxFinish(s, true, String(o.error.message || o.error));
        else {
          const aborted = s.cxAborted || o.result.stopReason === 'cancelled';
          cxFinish(s, false, aborted ? 'Interrompu.' : '', aborted);
        }
      }
      s.cxAborted = false;
      ocDrainQueue(s);
      broadcastList();
    }
    return;
  }
  if (o.method === 'session/request_permission' && o.params) {
    const tc = o.params.toolCall || {}, rawName = tc.name || tc.title || 'outil', rawIn = tc.rawInput || tc.args || {};
    const name = ocToolName(rawName, rawIn), input = ocToolInput(rawName, rawIn);
    const mode = (typeof lockBypass === 'function' && lockBypass()) ? 'bypassPermissions' : (s.mode || 'bypassPermissions');
    const opts = Array.isArray(o.params.options) ? o.params.options : [];
    if (mode === 'bypassPermissions' && name !== 'AskUserQuestion') {
      const allow = opts.find(x => x.kind === 'allow_once') || opts[0];
      if (allow) ocWrite(s, { jsonrpc: '2.0', id: o.id, result: { outcome: { outcome: 'selected', optionId: allow.optionId } } });
      else ocWrite(s, { jsonrpc: '2.0', id: o.id, result: { outcome: { outcome: 'cancelled' } } });
      return;
    }
    ocFlushStream(s);
    const reqId = 'ocp-' + Date.now() + '-' + String(o.id);
    const req = { tool_name: name, input, description: tc.title || '', _acpId: o.id, _acpOpts: opts };
    s.perms.set(reqId, req);
    s.status = 'waiting';
    if (typeof pushOnWaiting === 'function') pushOnWaiting(s, name === 'AskUserQuestion' ? 'OpenCode te pose une question' : 'OpenCode attend ton accord');
    s.unread = true;
    emit(s, { type: 'kloni', subtype: 'perm', reqId, req: { tool_name: name, input, description: tc.title || '' } });
    return;
  }
  if (o.method === 'session/update' && o.params && o.params.update) {
    const u = o.params.update, kind = u.sessionUpdate;
    if (kind === 'agent_thought_chunk' && u.content && typeof u.content.text === 'string' && u.content.text) {
      const st = ocEnsureStream(s, 'thinking');
      st.think += u.content.text;
      emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st.openIdx, delta: { type: 'thinking_delta', thinking: u.content.text } } }, false);
      return;
    }
    if (kind === 'agent_message_chunk' && u.content && typeof u.content.text === 'string' && u.content.text) {
      const st = ocEnsureStream(s, 'text');
      st.text += u.content.text;
      emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st.openIdx, delta: { type: 'text_delta', text: u.content.text } } }, false);
      return;
    }
    if (kind === 'tool_call' || kind === 'tool_call_update') {
      ocFlushStream(s);
      const tid = String(u.toolCallId || ('oc-t-' + s.cxTurn + '-' + (++s.acpMsgSeq)));
      if (!s.acpTools) s.acpTools = new Map();
      const prev = s.acpTools.get(tid);
      const rawName = u.name || (prev && prev.rawName) || 'outil';
      const rawIn = u.rawInput || u.args || (prev && prev.rawIn) || {};
      const name = ocToolName(rawName, rawIn), input = ocToolInput(rawName, rawIn);
      const isDone = u.status === 'completed' || u.status === 'failed';
      // OpenCode envoie tool_call(pending) sans command, puis tool_call_update(in_progress) avec command -> on emet tool_use des que les args sont la (ou a la fin)
      if (!prev) {
        const ready = ocToolHasPayload(rawName, rawIn) || isDone;
        s.acpTools.set(tid, { rawName, rawIn, name, emitted: ready, done: false });
        if (ready) {
          if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name) && input.file_path) (s.touched || (s.touched = new Set())).add(String(input.file_path));
          cxEmit(s, { type: 'assistant', message: { id: tid + '-t', role: 'assistant', model: 'opencode', content: [{ type: 'tool_use', id: tid, name, input }] } });
        }
      } else if (!prev.emitted && (ocToolHasPayload(rawName, rawIn) || isDone)) {
        prev.rawName = rawName; prev.rawIn = rawIn; prev.name = name; prev.emitted = true;
        if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name) && input.file_path) (s.touched || (s.touched = new Set())).add(String(input.file_path));
        cxEmit(s, { type: 'assistant', message: { id: tid + '-t', role: 'assistant', model: 'opencode', content: [{ type: 'tool_use', id: tid, name, input }] } });
      }
      if (isDone && !s.acpTools.get(tid).done) {
        s.acpTools.get(tid).done = true;
        const out = ocToolOutput(u);
        const exitCode = u.rawOutput && u.rawOutput.metadata && typeof u.rawOutput.metadata.exit === 'number' ? u.rawOutput.metadata.exit : (u.rawOutput && typeof u.rawOutput.exit_code === 'number' ? u.rawOutput.exit_code : 0);
        const isErr = u.status === 'failed' || exitCode !== 0;
        cxEmit(s, trimEvent({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: String(out).slice(0, MAX_TOOL_RESULT), is_error: isErr }] } }));
      }
      return;
    }
    if (kind === 'usage_update' && typeof u.used === 'number') {
      s.ggCtx = { used: u.used, win: u.size || 200000 };
      broadcastList();
      return;
    }
    if (kind === 'session_info_update' && u.title && !s.renamed) {
      const t = String(u.title).replace(/\s+/g, ' ').trim().slice(0, 80);
      if (t) { s.title = t; broadcastList(); }
      return;
    }
    if (kind === 'available_commands_update' && Array.isArray(u.availableCommands)) {
      if (s.init) s.init.slash = u.availableCommands.map(c => c.name).filter(Boolean);
      return;
    }
  }
}

function ocWireProc(s, p) {
  let parts = [], errTail = '', ended = false;
  const feedLine = l => {
    if (!l.trim()) return;
    let o; try { o = JSON.parse(l); } catch (e) { return; }
    ocOnAcp(s, o);
  };
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    let start = 0, i;
    while ((i = d.indexOf('\n', start)) >= 0) {
      parts.push(d.slice(start, i));
      const l = parts.length === 1 ? parts[0] : parts.join('');
      parts = [];
      feedLine(l);
      start = i + 1;
    }
    if (start < d.length) parts.push(d.slice(start));
  });
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', d => { errTail = (errTail + d).slice(-2000); });
  p.stdin.on('error', () => { /* ferme */ });
  p.on('error', e => {
    if (s.acpWait) { for (const w of s.acpWait.values()) w.reject(e); s.acpWait.clear(); }
  });
  const onDone = code => {
    if (ended) return; ended = true;
    ocClearCancelTimer(s);
    if (parts.length) { feedLine(parts.length === 1 ? parts[0] : parts.join('')); parts = []; }
    if (s.acpProc === p) { s.acpProc = null; s.acpReady = false; }
    if (s.proc === p) s.proc = null;
    if (s.cxLive === p) s.cxLive = null;
    for (const id of s.perms.keys()) emit(s, { type: 'kloni', subtype: 'perm_done', reqId: id, decision: 'annule' });
    s.perms.clear();
    const err = new Error('opencode acp arrete (code ' + code + ') ' + errTail.replace(/\s+/g, ' ').slice(-250));
    if (s.acpWait) { for (const w of s.acpWait.values()) w.reject(err); s.acpWait.clear(); }
    // Si on est encore dans ocEnsureAcp (s.acpStarting), laisser ocSend gerer le retry automatique (ex. SQLite database is locked)
    if (s.acpBusy && !s.cxEnded && !s.acpStarting) {
      s.acpBusy = false; s.cxEnded = true;
      ocFlushStream(s);
      const aborted = !!s.cxAborted;
      cxFinish(s, !aborted, aborted ? 'Interrompu.' : err.message, aborted);
      s.cxAborted = false;
      if (aborted) ocDrainQueue(s);
    } else if (s.status === 'idle') {
      s.status = 'stopped';
    }
    broadcastList();
  };
  p.on('close', onDone);
  p.on('exit', onDone);
}

async function ocEnsureAcp(s) {
  if (s.acpProc && s.acpReady && s.codexThread) return;
  if (s.acpStarting) return s.acpStarting;
  s.acpStarting = (async () => {
    await ocRamInitAsync();
    const ocEnv = ocEnvBase();
    const rawMcp = typeof agyMcpConfig === 'function' ? agyMcpConfig(HOME, s) : { acpServers: [], initMcp: [] };
    const mcp = ocFilterMcp(rawMcp);
    const sp = ocExecSpec(OC, ['acp']);
    const p = typeof relayOn === 'function' && relayOn()
      ? relaySpawn(s, sp.cmd, sp.args, ocEnv)
      : spawn(sp.cmd, sp.args, Object.assign({ cwd: s.cwd, windowsHide: true, detached: !IS_WIN, env: ocEnv, stdio: ['pipe', 'pipe', 'pipe'] }, sp.opts));
    s.proc = p; s.acpProc = p; s.acpReady = false; s.acpSeq = 0; s.acpWait = new Map();
    s.acpAppliedModel = ''; s.acpAppliedMode = ''; s.acpAppliedEffort = ''; s.acpHasEffort = true;
    ocWireProc(s, p);
    await ocReq(s, 'initialize', { protocolVersion: 1, clientCapabilities: {} });
    if (sessions.get(s.id) !== s) { try { killTree(p); } catch (e) { /* deja ferme */ } return; }
    let res;
    if (s.codexThread) {
      try {
        res = await ocReq(s, 'session/resume', { sessionId: s.codexThread, cwd: s.cwd, mcpServers: mcp.acpServers });
      } catch (e) {
        log('opencode acp resume echec, nouvelle session', s.id, e.message);
        res = await ocReq(s, 'session/new', { cwd: s.cwd, mcpServers: mcp.acpServers });
      }
    } else {
      res = await ocReq(s, 'session/new', { cwd: s.cwd, mcpServers: mcp.acpServers });
    }
    if (sessions.get(s.id) !== s) { try { killTree(p); } catch (e) { /* deja ferme */ } return; }
    if (res && res.sessionId && s.codexThread !== res.sessionId) { s.codexThread = res.sessionId; if (s._ocHadTurn) saveOpen(); }
    // Lit les valeurs courantes retournees par session/new (evite les round-trips set_config_option redondants)
    const cfg = (res && res.configOptions) || [];
    const mOpt = cfg.find(c => c.id === 'model');
    const modeOpt = cfg.find(c => c.id === 'mode');
    const effOpt = cfg.find(c => c.id === 'effort');
    if (mOpt && mOpt.currentValue) s.acpAppliedModel = String(mOpt.currentValue);
    if (modeOpt && modeOpt.currentValue) s.acpAppliedMode = String(modeOpt.currentValue);
    if (effOpt) { s.acpHasEffort = true; if (effOpt.currentValue) s.acpAppliedEffort = String(effOpt.currentValue); }
    else s.acpHasEffort = false;
    // Profite du handshake pour rafraichir le catalogue reel de modeles OpenCode (sans ecrire sur disque si inchange)
    const opts = mOpt && mOpt.options;
    if (Array.isArray(opts) && opts.length) {
      const nextUltra = ocReadAuth().ultra || opts.some(m => /gemini|google/i.test(String(m.value || m.id || '')));
      const changed = nextUltra !== !!ocState.ultra || JSON.stringify(opts) !== JSON.stringify(ocState.models || []);
      ocState.models = opts;
      ocState.ultra = nextUltra;
      ocState.checkedAt = Date.now();
      if (changed) ocSaveState();
    }
    s.acpReady = true;
    const mode = (typeof lockBypass === 'function' && lockBypass()) ? 'bypassPermissions' : (s.mode || 'bypassPermissions');
    s.mode = mode; s.permissionMode = mode;
    s.init = { model: s.model || ocDefaultModel(), permissionMode: mode, mcp: mcp.initMcp, slash: (s.init && s.init.slash) || [], cwd: s.cwd };
    emit(s, { type: 'kloni', subtype: 'init', init: s.init }, true);
    await ocApplyConfig(s);
  })();
  try { await s.acpStarting; } finally { s.acpStarting = null; }
}

// Pre-chauffage non bloquant des l'ouverture d'une session OpenCode (/api/new) :
// pendant que l'utilisateur tape son 1er message, `opencode acp` + `session/new` + `set_config_option` terminent en arriere-plan -> 0 s de boot a l'envoi.
function ocWarmup(s) {
  if (!s || !s.opencode || !ocInstalled() || s.later || s.napped) return;
  if (typeof memFull === 'function' && memFull()) return; // memHold() sans session plantait /api/new quand la RAM etait pleine
  if (s.acpProc || s.acpStarting) return;
  ocEnsureAcp(s).catch(e => log('opencode warmup', s.id, e.message));
}

function ocInterrupt(s) {
  s.cxAborted = true;
  ocClearCancelTimer(s);
  if (s.acpProc && s.acpProc.exitCode === null && s.codexThread) {
    const p = s.acpProc, turn = s.cxTurn;
    ocWrite(s, { jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: s.codexThread } });
    s.acpCancelTimer = setTimeout(() => {
      s.acpCancelTimer = null;
      if (s.acpBusy && s.acpProc === p && s.cxTurn === turn) {
        killTree(p);
        try { if (p.stdout) p.stdout.destroy(); if (p.stderr) p.stderr.destroy(); } catch (e) { /* ferme */ }
      }
    }, 5000);
  } else if (s.proc && s.proc.exitCode === null) {
    killTree(s.proc);
  } else if (s.acpBusy || s.status === 'working' || s.status === 'starting') {
    ocFlushStream(s);
    s.acpBusy = false; s.cxLive = null; s.acpProc = null; s.acpReady = false;
    if (!s.cxEnded) { s.cxEnded = true; cxFinish(s, false, 'Interrompu.', true); }
    s.cxAborted = false;
    ocDrainQueue(s);
    broadcastList();
  }
}

async function ocSend(s, text, images) {
  if (!ocInstalled()) {
    s.cxTurn = (s.cxTurn || 0) + 1;
    cxFinish(s, true, 'OpenCode CLI non installe sur cette machine.');
    return;
  }
  if (!s.model || s.model === 'opencode' || s.model === 'codex') s.model = ocDefaultModel();
  const isFirst = !s._ocHadTurn && !s.hist;
  s._ocHadTurn = true;
  s.account = ocState.email || 'OpenCode';
  s.cxTurn = (s.cxTurn || 0) + 1; s.acpMsgSeq = 0; s.acpTools = new Map(); s.acpStream = null;
  s.cxLast = ''; s.cxEnded = false; s.cxAborted = false; s.acpBusy = true; s.acpOrphanPrompt = false;
  const myGen = (s.acpTurnGen = (s.acpTurnGen || 0) + 1);
  log('opencode', s.id, s.cwd, s.model, s.acpReady ? 'chaud ' + s.codexThread : (s.codexThread ? 'resume ' + s.codexThread : 'nouveau'));
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await ocEnsureAcp(s);
        break;
      } catch (bootErr) {
        if (attempt >= 3 || s.cxAborted) throw bootErr;
        log('opencode boot retry', s.id, 'tentative ' + (attempt + 1), bootErr.message);
        await new Promise(r => setTimeout(r, 900 * attempt));
      }
    }
    await ocApplyConfig(s);
    if (s.codexThread) saveOpen();
    s.cxLive = s.acpProc;
    const prompt = [];
    for (const im of images || []) {
      if (im && im.data && im.type) prompt.push({ type: 'image', data: im.data, mimeType: im.type });
    }
    let bodyText = text || 'Regarde les images jointes.';
    if (isFirst && !s._ocSysSent && typeof agySystemPrompt === 'function') {
      s._ocSysSent = true;
      bodyText = '[Consignes KloniDesk — à appliquer dans tes réponses]\n' + agySystemPrompt(s) + '\n\n[Demande de l’utilisateur]\n' + bodyText;
    }
    prompt.push({ type: 'text', text: bodyText });
    const r = await ocReq(s, 'session/prompt', { sessionId: s.codexThread, prompt });
    if (s.acpTurnGen !== myGen || ocPromptsInFlight(s) > 0) return;
    ocClearCancelTimer(s);
    ocFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      const aborted = s.cxAborted || (r && r.stopReason === 'cancelled');
      cxFinish(s, false, aborted ? 'Interrompu.' : '', aborted);
    }
    setTimeout(() => {
      ocRefreshStats(true);
      ocRefreshQuota(true).then(() => { if (typeof broadcastList === 'function') broadcastList(); }).catch(() => {});
    }, 2000);
  } catch (e) {
    if (s.acpTurnGen !== myGen) return;
    if (ocPromptsInFlight(s) > 0) return;
    ocClearCancelTimer(s);
    ocFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : String(e.message || e || 'erreur OpenCode'), s.cxAborted);
    }
  } finally {
    if (s.acpTurnGen === myGen && ocPromptsInFlight(s) === 0) {
      ocClearCancelTimer(s);
      s.cxAborted = false;
      ocDrainQueue(s);
      broadcastList();
    }
  }
}

async function ocInject(s, text, images) {
  if (!s.acpProc || !s.acpReady || !s.codexThread) return;
  s.acpOrphanPrompt = false; s.cxEnded = false; s.acpBusy = true;
  const myGen = (s.acpTurnGen = s.acpTurnGen || 1);
  log('opencode inject', s.id);
  try {
    const prompt = [];
    for (const im of images || []) {
      if (im && im.data && im.type) prompt.push({ type: 'image', data: im.data, mimeType: im.type });
    }
    prompt.push({ type: 'text', text: text || 'Regarde les images jointes.' });
    const r = await ocReq(s, 'session/prompt', { sessionId: s.codexThread, prompt });
    if (s.acpTurnGen !== myGen || ocPromptsInFlight(s) > 0) return;
    ocClearCancelTimer(s);
    ocFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      const aborted = s.cxAborted || (r && r.stopReason === 'cancelled');
      cxFinish(s, false, aborted ? 'Interrompu.' : '', aborted);
    }
    setTimeout(() => {
      ocRefreshStats(true);
      ocRefreshQuota(true).then(() => { if (typeof broadcastList === 'function') broadcastList(); }).catch(() => {});
    }, 2000);
  } catch (e) {
    if (s.acpTurnGen !== myGen) return;
    if (ocPromptsInFlight(s) > 0) {
      log('opencode inject refuse (autre prompt en cours) -> remis en file', s.id, String(e && e.message || e));
      (s.queue = s.queue || []).push({ text, images: images || [], direct: true, at: Date.now() });
      broadcastList();
      return;
    }
    ocClearCancelTimer(s);
    ocFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : String(e.message || e || 'erreur OpenCode'), s.cxAborted);
    }
  } finally {
    if (s.acpTurnGen === myGen && ocPromptsInFlight(s) === 0) {
      ocClearCancelTimer(s);
      s.cxAborted = false;
      ocDrainQueue(s);
      broadcastList();
    }
  }
}
