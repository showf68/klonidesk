'use strict';
// ---------- Comptes Google (abonnement AI Plus / Pro / Ultra) : jauges de quota par Antigravity CLI (`agy`) ----------
// Un compte = un dossier HOME dedie (DATA_DIR/google-homes/<id>) qui contient SON jeton agy (.gemini/antigravity-cli/antigravity-oauth-token).
// Quota : on lance agy sans aucun message (mode flux JSON, rien n'est consomme), on lit le « Language Server » local de agy
// (GetUserStatus, meme source que le panneau /quota de agy) puis on le tue. Deux familles de jauges chez Google :
//   Gemini (tous les Gemini 4 / 3.8 partagent la meme fraction) et Claude + GPT-OSS (quota separe, fenetre ~5 h).
// Connexion d'un compte de plus : `agy -p` affiche un lien Google ; la page de retour donne un CODE a coller (60 s max cote agy).
// Comptes deja connectes sur cette machine (~/.gemini/antigravity-cli/antigravity-oauth-token.<nom>) : proposes en un clic (copie du jeton).
// Pas de session KloniDesk sur agy ici : seulement comptes + jauges (+ alertes de fin de semaine non prevues).
const GG_FILE = path.join(DATA_DIR, 'google-accounts.json');
const GG_DIR = path.join(DATA_DIR, 'google-homes');
const GG_RAM_DIR = (!IS_WIN && CONFIG.googleRamDir) ? String(CONFIG.googleRamDir) : '';
const GG_RAM_SYNC = typeof __dirname !== 'undefined' ? path.join(__dirname, 'tools', 'agy-ram-sync.py') : '';
function agyRamReady(accId) {
  if (!GG_RAM_DIR) return true;
  const checkOne = name => {
    const cdir = path.join(GG_DIR, name, '.gemini', 'antigravity-cli');
    if (!fs.existsSync(cdir)) return true;
    const sdRoot = path.join(GG_DIR.replace(/[\\/]+$/, '') + '-sd', name);
    const migrated = fs.existsSync(sdRoot) || ['conversations', 'brain'].some(sub => {
      try { return fs.lstatSync(path.join(cdir, sub)).isSymbolicLink(); } catch (e) { return false; }
    });
    if (!migrated) return true;
    const ramRoot = path.join(GG_RAM_DIR, name);
    if (!fs.existsSync(path.join(ramRoot, '.ready'))) return false;
    return ['conversations', 'brain', 'log'].every(sub => {
      try {
        const exp = path.resolve(ramRoot, sub), lp = path.join(cdir, sub);
        if (!fs.existsSync(exp) || !fs.lstatSync(lp).isSymbolicLink()) return false;
        return path.resolve(cdir, fs.readlinkSync(lp)) === exp;
      } catch (e) { return false; }
    });
  };
  if (accId) return checkOne(accId);
  try {
    for (const name of fs.readdirSync(GG_DIR)) {
      if (!name || name[0] === '.') continue;
      if (!checkOne(name)) return false;
    }
    return true;
  } catch (e) { return true; }
}
// 12/12 : version NON bloquante pour les sessions (agyEnsureAcp). execFileSync figeait TOUT le serveur jusqu'a 120 s quand python3
// attendait le verrou d'une synchro en cours (18:18 UTC : « serveur fige 120663 ms », page 502, sessions « perdues »).
function agyRamInitAsync(accId) {
  if (!GG_RAM_DIR || !fs.existsSync(GG_RAM_SYNC)) return Promise.resolve();
  try { fs.mkdirSync(path.join(path.dirname(GG_RAM_DIR), 'chromium-cache-kdr'), { recursive: true }); } catch (e) { /* best effort */ }
  if (agyRamReady(accId)) return Promise.resolve();
  return new Promise(resolve => {
    try { require('child_process').execFile('python3', [GG_RAM_SYNC, 'init', GG_DIR, GG_RAM_DIR].concat(accId ? [accId] : []), { windowsHide: true, timeout: 120000 }, err => { if (err) log('google ram init', err.message); resolve(); }); }
    catch (e) { log('google ram init', e.message); resolve(); }
  });
}
function agyRamSyncNow(blocking) {
  if (!GG_RAM_DIR || !fs.existsSync(GG_RAM_SYNC)) return;
  try {
    if (blocking) execFileSync('python3', [GG_RAM_SYNC, 'sync', GG_DIR, GG_RAM_DIR], { windowsHide: true, stdio: 'ignore', timeout: 15000 });
    else spawn('python3', [GG_RAM_SYNC, 'sync', GG_DIR, GG_RAM_DIR], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
  } catch (e) { log('google ram sync', e.message); }
}
agyRamInitAsync(); // 12/12 : au demarrage aussi, jamais bloquant (le serveur restait sourd jusqu a 120 s apres chaque relance)
const GG_SRC = path.join(HOME, '.gemini', 'antigravity-cli');
const GG_TOK = path.join('.gemini', 'antigravity-cli', 'antigravity-oauth-token');
function findAgy() {
  if (CONFIG.agy) return CONFIG.agy;
  const localApp = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const cands = [path.join(HOME, '.local', 'bin', 'agy'), '/usr/local/bin/agy', '/usr/bin/agy', path.join(localApp, 'agy', 'bin', 'agy.exe'), path.join(HOME, 'AppData', 'Local', 'agy', 'bin', 'agy.exe')];
  for (const p of cands) if (fs.existsSync(p)) return p;
  try {
    const lines = execFileSync(IS_WIN ? 'where' : 'which', ['agy'], { encoding: 'utf8', timeout: 3000, windowsHide: true }).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const hit = IS_WIN ? lines.find(l => /\.exe$/i.test(l)) : lines[0];
    if (hit && fs.existsSync(hit)) return hit;
  } catch (e) { /* absent du PATH */ }
  return null;
}
let AGY = findAgy();
let GG = { list: [], active: '' };
try { const a = JSON.parse(fs.readFileSync(GG_FILE, 'utf8')); if (a && Array.isArray(a.list)) GG = Object.assign({ active: '' }, a); }
catch (e) { // 1er lancement (fichier absent) ; fichier ILLISIBLE = on reprend la copie de secours au lieu de repartir a vide (14/12)
  if (fs.existsSync(GG_FILE)) { try { const a = JSON.parse(fs.readFileSync(GG_FILE + '.bak', 'utf8')); if (a && Array.isArray(a.list)) { GG = Object.assign({ active: '' }, a); log('comptes google : fichier illisible, copie de secours reprise'); } } catch (e2) { log('comptes google : fichier illisible et pas de copie de secours'); } }
}
const GG_RATES = path.join(DATA_DIR, 'google-rates.json');
// 14/12 : un compte Google a disparu sans trace. Copie de secours avant chaque ecriture + journal (avec la pile d'appel) quand la liste RETRECIT.
let ggLastN = GG.list.length;
function ggSave() {
  try {
    if (GG.list.length < ggLastN) log('comptes google RETRECIT', ggLastN, '->', GG.list.length, String(new Error().stack).split('\n').slice(2, 5).map(x => x.trim()).join(' < '));
    ggLastN = GG.list.length;
    try { if (fs.existsSync(GG_FILE) && JSON.parse(fs.readFileSync(GG_FILE, 'utf8')).list.length) fs.copyFileSync(GG_FILE, GG_FILE + '.bak'); } catch (e) { /* pas de copie, on ecrit quand meme */ }
    writeSafe(GG_FILE, JSON.stringify(GG, null, 1));
  } catch (e) { log('comptes google', e.message); }
}
function ggGet(alias) { return GG.list.find(a => a.alias === alias); }
function ggHome(a) { return path.join(GG_DIR, a.id); }
function ggTokFile(a) { return path.join(ggHome(a), GG_TOK); }
function ggConnected(a) { try { return fs.statSync(ggTokFile(a)).size > 20; } catch (e) { return false; } }
// jetons deja presents sur la machine et pas encore ajoutes : « antigravity-oauth-token.<nom> »
function ggDiscover() {
  let names = []; try { names = fs.readdirSync(GG_SRC); } catch (e) { return []; }
  return names.map(n => (/^antigravity-oauth-token\.([\w .-]{1,24})$/.exec(n) || [])[1]).filter(n => n && !ggGet(n)).sort();
}
function ggImport(alias) {
  const src = path.join(GG_SRC, 'antigravity-oauth-token.' + alias);
  if (!ALIAS_RE.test(alias) || !fs.existsSync(src)) return null;
  const a = { alias, id: crypto.randomBytes(6).toString('hex') };
  fs.mkdirSync(path.dirname(ggTokFile(a)), { recursive: true, mode: 0o700 });
  fs.copyFileSync(src, ggTokFile(a)); fs.chmodSync(ggTokFile(a), 0o600);
  GG.list.push(a); ggSave();
  return a;
}

// ---- quota ----
const ggRates = new Map(); // alias -> { at, gem, cl, plan, email, error }
// mesures gardees sur disque : apres une relance du serveur, les jauges s'affichent TOUT DE SUITE (derniere valeur) au lieu d'attendre la 1re mesure (30/11)
try { const o = JSON.parse(fs.readFileSync(GG_RATES, 'utf8')); for (const k of Object.keys(o)) ggRates.set(k, o[k]); } catch (e) { /* aucune */ }
function ggRatesSave() { writeLater(GG_RATES, JSON.stringify(Object.fromEntries(ggRates)), 0o600); }
const ggFamily = label => /claude|gpt/i.test(label) ? 'cl' : 'gem';
function ggParse(us) {
  const cfgs = ((us.cascadeModelConfigData || {}).clientModelConfigs || []).filter(c => c.quotaInfo);
  const out = { gem: null, cl: null };
  for (const c of cfgs) {
    const k = ggFamily(c.label || ''), rem = typeof c.quotaInfo.remainingFraction === 'number' ? c.quotaInfo.remainingFraction : 0; // champ absent = bucket sature (piege connu de agy)
    const w = { pct: Math.max(0, Math.min(100, Math.round((1 - rem) * 100))), resetsAt: c.quotaInfo.resetTime ? Math.round(Date.parse(c.quotaInfo.resetTime) / 1000) : 0 };
    if (!out[k] || w.pct > out[k].pct) out[k] = w; // le pire bucket de la famille
  }
  return { gem: out.gem && { h5: out.gem, d7: null }, cl: out.cl && { h5: out.cl, d7: null }, plan: ggPlan(us), email: us.email || '' }; // repli : une seule fenetre (celle de 5 h)
}
// Resume de quota (RPC locale RetrieveUserQuotaSummary, decouvert le 30/11) : par famille, fenetre de 5 h ET plafond hebdomadaire.
// Chaque bucket : window "5h" | "weekly", remainingFraction (absent = 0 = vide), resetTime.
function ggParseSummary(resp, us) {
  const out = { gem: null, cl: null };
  for (const g of (resp && resp.groups) || []) {
    const k = /claude|gpt/i.test(g.displayName || '') ? 'cl' : 'gem', f = { h5: null, d7: null };
    for (const b of g.buckets || []) {
      const rem = typeof b.remainingFraction === 'number' ? b.remainingFraction : 0;
      const w = { pct: Math.max(0, Math.min(100, Math.round((1 - rem) * 100))), resetsAt: b.resetTime ? Math.round(Date.parse(b.resetTime) / 1000) : 0 };
      if (b.window === 'weekly') f.d7 = w; else if (b.window === '5h') f.h5 = w;
    }
    out[k] = f;
  }
  const u = us || {};
  return { gem: out.gem, cl: out.cl, plan: ggPlan(u), email: u.email || '' };
}
const ggPlan = u => String((u.userTier || {}).name || ((u.planStatus || {}).planInfo || {}).planName || '').replace(/^(Google AI|Antigravity) /, '').replace(/ Quota$/, '');
let ggBusy = false;
function ggProbe(a) {
  return new Promise(resolve => {
    const home = ggHome(a), logDir = path.join(home, '.gemini', 'antigravity-cli', 'log'), t0 = Date.now(), csrf = 'kloni-' + crypto.randomBytes(8).toString('hex');
    const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: '1', ANTIGRAVITY_CSRF_TOKEN: csrf, ANTIGRAVITY_SERVER_CSRF_TOKEN: csrf });
    let err = '', done = false, logFile = '';
    const p = spawn(AGY, ['--input-format', 'stream-json', '--output-format', 'stream-json', '--print='], { cwd: os.tmpdir(), env, windowsHide: true, detached: !IS_WIN, stdio: ['pipe', 'pipe', 'pipe'] });
    p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { err = (err + d).slice(-1000); });
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { err = (err + d).slice(-1500); }); // agy dit « compte non eligible » sur la sortie standard
    const why = () => /not eligible|Verify your account|Eligibility/i.test(err) ? { error: 'non éligible : Google demande de vérifier ce compte (téléphone) sur antigravity.google', hard: true } : /authentication/i.test(err) ? { error: 'connexion expirée : reconnecter ce compte', hard: true } : null;
    p.stdin.on('error', () => { /* agy deja parti */ });
    const fin = r => { if (done) return; done = true; clearTimeout(tm); try { p.stdin.end(); } catch (e) { /* ferme */ } killTree(p); if (logFile) { try { fs.unlinkSync(logFile); } catch (e) { /* deja efface */ } } resolve(r); };
    const tm = setTimeout(() => fin(why() || { error: 'quota illisible (delai depasse)' }), 60000);
    p.on('error', e => fin({ error: 'agy ne demarre pas : ' + e.message }));
    p.on('exit', () => { if (!done) fin(why() || { error: 'agy s’est arrete : ' + err.replace(/\s+/g, ' ').slice(-160) }); });
    (async () => {
      let port = '';
      for (let i = 0; i < 100 && !done && !port; i++) {
        await new Promise(r => setTimeout(r, 250));
        // Lectures ASYNCHRONES (05/12 : statSync gelait la boucle 4,6 s quand la SD sature)
        let files = []; try { const names = (await fs.promises.readdir(logDir)).filter(f => /^cli-.*\.log$/.test(f)); for (const f of names) { const fp = path.join(logDir, f); try { const mt = (await fs.promises.stat(fp)).mtimeMs; if (mt >= t0 - 2000) files.push({ fp, mt }); } catch (e) { /* disparu */ } } } catch (e) { /* pas encore */ }
        files.sort((x, y) => y.mt - x.mt);
        if (files[0]) { logFile = files[0].fp; try { const m = [...(await fs.promises.readFile(logFile, 'utf8')).matchAll(/port at (\d+) for HTTP/g)]; if (m.length) port = m[m.length - 1][1]; } catch (e) { /* log en ecriture */ } }
      }
      if (!port) return fin(why() || { error: 'serveur local de agy introuvable' });
      const rpc = async m => (await fetch('http://127.0.0.1:' + port + '/exa.language_server_pb.LanguageServerService/' + m, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': csrf }, body: '{}', signal: AbortSignal.timeout(8000) })).json();
      for (let i = 0; i < 25 && !done; i++) { // serveur local lent quand la machine est chargee (apres une relance) : jusqu'a ~25 s
        try {
          const j = await rpc('GetUserStatus');
          if (j && j.userStatus && (j.userStatus.cascadeModelConfigData || {}).clientModelConfigs) {
            let sum = null; try { const q = await rpc('RetrieveUserQuotaSummary'); if (q && q.response && Array.isArray(q.response.groups) && q.response.groups.length) sum = q.response; } catch (e) { /* repli */ }
            const elig = /not eligible|Verify your account/i.test(err) ? why() : null; // compte Pro mais non verifie : le quota lu ne veut rien dire (Gemini « vide »)
            return fin(elig || (sum ? ggParseSummary(sum, j.userStatus) : ggParse(j.userStatus)));
          }
          if (j && j.code === 'unauthenticated' && !/CSRF/i.test(j.message || '')) return fin({ error: 'connexion expirée : reconnecter ce compte', hard: true });
        } catch (e) { /* serveur local pas pret */ }
        await new Promise(r => setTimeout(r, 1000));
      }
      fin({ error: 'quota illisible' });
    })();
  });
}
// Modeles proposes a CE compte (`agy models`, ~1 s) : un compte non Pro n'a pas Neon ni les Claude 5.5 (erreur « invalid model selection », 30/11).
function ggModelsOf(a) {
  return new Promise(resolve => {
    const home = ggHome(a); let out = '', done = false;
    const p = spawn(AGY, ['models'], { cwd: os.tmpdir(), env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: '1', NO_COLOR: '1' }), windowsHide: true, detached: !IS_WIN, stdio: ['ignore', 'pipe', 'ignore'] });
    const fin = () => { if (done) return; done = true; clearTimeout(tm); killTree(p); const ids = out.split('\n').map(l => (/^([\w.-]+)\t/.exec(l) || [])[1]).filter(Boolean); resolve(ids.length ? ids : null); };
    const tm = setTimeout(fin, 25000);
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { out += d; }); p.on('error', fin); p.on('close', fin);
  });
}
async function ggUsage(a, force) {
  const old = ggRates.get(a.alias);
  if (!force && old && Date.now() - old.at < 10 * 60000) return old;
  if (!AGY) { const r = { at: Date.now(), error: 'agy (Antigravity CLI) n’est pas installe sur cette machine' }; ggRates.set(a.alias, r); return r; }
  if (!ggConnected(a)) { const r = { at: Date.now(), error: 'pas connecte' }; ggRates.set(a.alias, r); return r; }
  if (os.freemem() < 700 * 1048576) return old || { at: 0, error: 'mesure repoussee : peu de memoire libre' }; // agy pese ~350 Mo le temps de la mesure
  let r = await ggProbe(a);
  if (r.error && !r.hard) r = await ggProbe(a); // 2e essai (machine chargee) ; pas pour un refus net (compte non eligible, connexion expiree)
  const out = r.error ? Object.assign({}, old || {}, { at: Date.now(), error: r.error }) : Object.assign({ at: Date.now(), error: '' }, r);
  if (!r.error) { const keep = old && old.models && Date.now() - (old.modelsAt || 0) < 6 * 3600e3; if (keep) { out.models = old.models; out.modelsAt = old.modelsAt; } else { const m = await ggModelsOf(a); if (m) { out.models = m; out.modelsAt = Date.now(); } else if (old && old.models) { out.models = old.models; out.modelsAt = old.modelsAt; } } }
  ggRates.set(a.alias, out); ggRatesSave();
  if (a.auto && !a.pending && out.email) {
    const nv = String(out.email).split('@')[0].replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 24);
    if (nv && ALIAS_RE.test(nv) && !ggGet(nv)) {
      const r0 = ggRates.get(a.alias); ggRates.delete(a.alias); if (r0) ggRates.set(nv, r0);
      if (GG.active === a.alias) GG.active = nv;
      a.alias = nv; delete a.auto; ggSave(); ggRatesSave();
      log('compte google renomme d apres l e-mail', nv);
    }
  }
  if (!out.error && typeof poolJournal === 'function') { const W = f => f && (f.d7 || f.h5), SP = f => f && f.d7 ? 604800 : 18000; poolJournal('google', a.alias, 'gem', W(out.gem), SP(out.gem)); poolJournal('google', a.alias, 'cl', W(out.cl), SP(out.cl)); }
  return out;
}
// une a la fois (jamais deux agy en meme temps) ; page ouverte ou non, toutes les 15 min
// 21/12 : apres chaque tour d'une session Google, la mesure etait forcee -> un agy.exe (donc une console qui clignote sous Windows) a chaque tour.
// Maintenant : pas de nouvelle mesure si la derniere a moins de 30 min (le bouton « actualiser » et l'import restent forces).
function ggUsageSoft(a) { const old = ggRates.get(a.alias); if (old && !old.error && Date.now() - old.at < 30 * 60000) return Promise.resolve(old); return ggUsage(a, true); }
async function ggMeasureAll(force) {
  if (ggBusy) return; ggBusy = true;
  try { for (const a of GG.list.slice()) if (!a.pending) await ggUsage(a, force); } catch (e) { log('comptes google', e.message); }
  ggBusy = false;
}
const ggFresh1 = w => w ? (w.resetsAt && w.resetsAt * 1000 < Date.now() ? Object.assign({}, w, { pct: 0 }) : w) : null; // fenetre finie = repartie de zero
const ggFresh = f => f ? { h5: ggFresh1(f.h5), d7: ggFresh1(f.d7) } : null;
function ggFreeze(alias, on) {
  const a = ggGet(alias); if (!a) return { error: 'compte inconnu' };
  a.frozen = !!on;
  if (on) a.frozenAt = Date.now(); else delete a.frozenAt;
  let killed = 0;
  if (on) {
    for (const s of sessions.values()) {
      if (s.engine !== 'agy' || s.account !== alias) continue;
      if (s.proc || ['working', 'waiting', 'starting'].includes(s.status)) {
        try { if (typeof interrupt === 'function') interrupt(s); } catch (e) { /* ok */ }
        try { if (typeof stopIdle === 'function') stopIdle(s); } catch (e) { /* ok */ }
        s.status = 'stopped'; s.ramMB = 0; s.napped = true; killed++;
      }
    }
    if (GG.active === alias) {
      const nx = GG.list.find(x => x !== a && !x.pending && !x.frozen && ggConnected(x));
      GG.active = nx ? nx.alias : '';
    }
    if (typeof saveOpen === 'function') saveOpen();
    if (typeof broadcastList === 'function') broadcastList();
  }
  ggSave();
  log('compte google', on ? 'CONGELE' : 'degele', alias, killed ? '(' + killed + ' session(s) coupee(s))' : '');
  return { ok: true, frozen: a.frozen, killed, active: GG.active };
}
function ggView() {
  if (!AGY) return { available: false, list: [], discover: [] };
  if (!ggBusy && GG.list.some(a => !a.pending && !a.frozen && (!ggRates.has(a.alias) || Date.now() - ggRates.get(a.alias).at > 120 * 60000))) ggMeasureAll(false);
  const act = ggActive(), am = act && !act.frozen && (ggRates.get(act.alias) || {}).models;
  return { available: true, busy: ggBusy, active: act && !act.frozen ? act.alias : '', models: am || null, discover: ggDiscover(), list: GG.list.map(a => { const r = ggRates.get(a.alias) || {};
    return { alias: a.alias, on: !!act && !a.frozen && act.alias === a.alias, frozen: !!a.frozen || undefined, frozenAt: a.frozenAt || undefined, pending: !!a.pending, email: r.email || '', plan: r.plan || '', gem: a.frozen ? null : ggFresh(r.gem), cl: a.frozen ? null : ggFresh(r.cl), at: r.at || null, error: r.error || '' }; }) };
}
if (!process.env.KLONIDESK_NO_ALERTS && AGY) { setTimeout(() => ggMeasureAll(false), 4 * 1000); setInterval(() => ggMeasureAll(false), 120 * 60 * 1000); } // 19/12 : 15 -> 120 min, chaque lancement d'agy.exe faisait clignoter une console sous Windows ; l'ecran des quotas relance deja une mesure si > 10 min

// Lecture ponctuelle du presse-papiers local (uniquement pendant les 60 s d'un ggLogin local sur Windows/macOS)
function readLocalClipboard() {
  if (IS_WIN) return execFileP('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw'], { timeout: 2500 }).then(s => String(s || '').trim());
  if (process.platform === 'darwin') return execFileP('pbpaste', [], { timeout: 1500 }).then(s => String(s || '').trim());
  return Promise.resolve('');
}
function extractGoogleCode(raw) {
  const s = String(raw || '').trim();
  if (!s || /\s/.test(s)) return '';
  if (/^https?:\/\//i.test(s)) {
    try { const c = new URL(s).searchParams.get('code'); if (c && /^[\w\-./~%+=:@]{12,1200}$/.test(c.trim())) return c.trim(); } catch (e) { /* non */ }
    return '';
  }
  if (/^(4\/|4%2F)[\w\-./~%+=:@]{12,1200}$/i.test(s)) return s;
  return '';
}

// ---- connexion d'un compte de plus : lien Google + code a coller ----
const ggLogins = new Map();
function ggLogin(a, watchClip) {
  const old = ggLogins.get(a.alias); if (old && !old.done) { if (old.clipWatch) clearInterval(old.clipWatch); try { killTree(old.p); } catch (e) { /* fini */ } }
  const home = ggHome(a); fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: '1', SSH_CONNECTION: '1', SSH_TTY: '1', NO_COLOR: '1' });
  // 08/12 : `agy -p ok` verifie term.isTerminal(stdin) et IGNORE completement un pipe simple (timeout 60 s).
  // On le lance dans un vrai PTY (ConPTY natif sous Windows via tools/agy-login-pty.ps1, pty Python sous Linux/macOS).
  const pyWrap = path.join(__dirname, 'tools', 'agy-login-pty.py');
  const psWrap = path.join(__dirname, 'tools', 'agy-login-pty.ps1');
  let p;
  if (IS_WIN && fs.existsSync(psWrap)) {
    p = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', psWrap, AGY], { cwd: os.tmpdir(), env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  } else if (!IS_WIN && fs.existsSync(pyWrap)) {
    p = spawn('python3', [pyWrap, AGY, '-p', 'ok'], { cwd: os.tmpdir(), env, windowsHide: true, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
  } else {
    p = spawn(AGY, ['-p', 'ok'], { cwd: os.tmpdir(), env, windowsHide: true, detached: !IS_WIN, stdio: ['pipe', 'pipe', 'pipe'] });
  }
  const L = { p, out: '', url: '', done: false, ok: false, at: Date.now(), codeSent: false, clipWatch: null };
  ggLogins.set(a.alias, L);
  if (watchClip && (IS_WIN || process.platform === 'darwin')) {
    let before = null, busy = false;
    readLocalClipboard().then(v => { before = v; });
    L.clipWatch = setInterval(async () => {
      if (L.done || L.codeSent || busy || before === null) return;
      busy = true;
      try {
        const cur = await readLocalClipboard();
        if (!L.done && !L.codeSent && cur && cur !== before) {
          const code = extractGoogleCode(cur);
          if (code) {
            L.codeSent = true;
            clearInterval(L.clipWatch); L.clipWatch = null;
            try { L.p.stdin.write(code + '\r\n'); log('compte google code detecte auto', a.alias); } catch (e) { /* agy parti */ }
          }
        }
      } catch (e) { /* ok */ }
      busy = false;
    }, 1200);
  }
  const stripVt = s => String(s).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b[@-Z\\-_]/g, '').replace(ANSI_RE, '');
  const onData = d => {
    L.out = (L.out + stripVt(d)).slice(-8000);
    if (L.url) return;
    // ConPTY / PTY peut couper une longue URL sur plusieurs lignes (avec espaces de fin de ligne) :
    // on prend le bloc depuis https://accounts.google.com/ jusqu'a « Waiting » ou ligne vide, et on retire les retours/espaces de decoupe.
    const flat = L.out.replace(/\r/g, '');
    if (!/Waiting for authentication|paste the authorization code/i.test(flat)) return;
    const idx = flat.indexOf('https://accounts.google.com/');
    if (idx < 0) return;
    const seg = flat.slice(idx).split(/\n\s*\n|Waiting for authentication|Or,\s*paste/i)[0];
    const cand = seg.replace(/\s+/g, '');
    if (/^https:\/\/accounts\.google\.com\/o\/oauth2\/auth\?/.test(cand) && /[?&]state=[A-Za-z0-9_-]{8,}/.test(cand)) L.url = cand;
  };
  p.stdout.on('data', onData); p.stderr.on('data', onData);
  p.stdin.on('error', () => { /* agy deja parti */ });
  // des que le jeton est ecrit, on arrete agy : le message « ok » de sa premiere course n'est pas envoye
  const watch = setInterval(() => { if (ggConnected(a)) { clearInterval(watch); if (L.clipWatch) { clearInterval(L.clipWatch); L.clipWatch = null; } setTimeout(() => killTree(p), 1500); } }, 500);
  p.on('exit', () => { clearInterval(watch); if (L.clipWatch) { clearInterval(L.clipWatch); L.clipWatch = null; } L.done = true; L.ok = ggConnected(a); if (L.ok) { delete a.pending; ggSave(); log('compte google connecte', a.alias); ggUsage(a, true).catch(() => {}); } else if (a.pending && ggGet(a.alias) === a) { GG.list = GG.list.filter(x => x !== a); ggSave(); try { fs.rmSync(ggHome(a), { recursive: true, force: true }); } catch (e) { /* deja parti */ } } }); // connexion abandonnee : pas de compte fantome
  p.on('error', e => { L.done = true; L.out += ' ' + e.message; clearInterval(watch); if (L.clipWatch) { clearInterval(L.clipWatch); L.clipWatch = null; } });
  return L;
}
// ---- operations de l'interface (POST /api/account, op « gg-... ») ----
async function ggOp(b, here) {
  if (!AGY) return [400, { error: 'agy (Antigravity CLI) n’est pas installe sur cette machine' }];
  const a = ggGet(b.alias);
  if (b.op === 'gg-import') { const n = ggImport(String(b.alias || '')); if (!n) return [400, { error: 'compte introuvable ou nom invalide' }]; ggUsage(n, true).catch(() => {}); return [200, { ok: true }]; }
  if (b.op === 'gg-refresh') { if (b.alias && !a) return [400, { error: 'compte inconnu' }]; if (ggBusy) return [200, { ok: true, busy: true }]; ggBusy = true; try { for (const x of (a ? [a] : GG.list.filter(y => !y.pending))) await ggUsage(x, true); } finally { ggBusy = false; } return [200, { ok: true }]; }
  if (b.op === 'gg-use') {
    if (!a || a.pending || !ggConnected(a)) return [400, { error: 'compte inconnu ou pas encore connecte' }];
    if (a.frozen) return [409, { error: 'compte congelé : dégèle-le d’abord pour l’utiliser' }];
    GG.active = a.alias; ggSave(); return [200, { ok: true }];
  }
  if (b.op === 'gg-freeze') {
    if (!a) return [400, { error: 'compte inconnu' }];
    const r = ggFreeze(a.alias, b.on !== false);
    return [r.error ? 400 : 200, r];
  }
  if (b.op === 'gg-rename') { const nv = String(b.to || '').trim(); if (!a || !ALIAS_RE.test(nv) || ggGet(nv)) return [400, { error: 'nom invalide ou deja pris' }]; const r = ggRates.get(a.alias); ggRates.delete(a.alias); if (r) ggRates.set(nv, r); if (GG.active === a.alias) GG.active = nv; a.alias = nv; ggSave(); ggRatesSave(); return [200, { ok: true }]; }
  if (b.op === 'gg-remove') {
    log('compte google retrait demande', b.alias, b.onlyPending ? '(pending)' : '');
    if (!a) return [400, { error: 'compte inconnu' }];
    if (b.onlyPending && !a.pending) return [200, { ok: true, skipped: true }];
    { const L = ggLogins.get(a.alias); if (L && !L.done) { if (L.clipWatch) { clearInterval(L.clipWatch); L.clipWatch = null; } try { killTree(L.p); } catch (e) { /* fini */ } } }
    GG.list = GG.list.filter(x => x !== a); if (GG.active === a.alias) GG.active = ''; ggSave(); ggRates.delete(a.alias); ggRatesSave();
    try { fs.rmSync(ggHome(a), { recursive: true, force: true }); } catch (e) { /* deja parti */ } // notre COPIE du jeton seulement : ~/.gemini n'est jamais touche
    return [200, { ok: true }];
  }
  if (b.op === 'gg-add') {
    let alias = String(b.alias || '').trim(), auto = false;
    if (!alias) { const pa = GG.list.find(x => x.pending && x.auto); alias = pa ? pa.alias : freeAlias('google', x => ggGet(x)); auto = true; }
    if (!ALIAS_RE.test(alias)) return [400, { error: 'nom : 1 a 24 lettres, chiffres, espace . _ -' }];
    let acc = ggGet(alias); if (acc && !acc.pending) return [400, { error: 'nom deja pris' }];
    if (!acc) { acc = { alias, id: crypto.randomBytes(6).toString('hex'), pending: true, auto }; GG.list.push(acc); ggSave(); }
    const autoClip = !!(here && (IS_WIN || process.platform === 'darwin'));
    const L = ggLogin(acc, autoClip);
    for (let i = 0; i < 80 && !L.url && !L.done; i++) await new Promise(r => setTimeout(r, 250));
    return L.url ? [200, { url: L.url, alias: acc.alias, expires: L.at + 58000, autoClip }] : [500, { error: 'pas de lien de connexion : ' + L.out.slice(-200) }];
  }
  if (b.op === 'gg-code') {
    const L = a && ggLogins.get(a.alias);
    let code = String(b.code || '').trim();
    if (/^https?:\/\//i.test(code)) {
      try { const u = new URL(code); const c = u.searchParams.get('code'); if (c) code = c.trim(); } catch (e) { /* garder tel quel */ }
    }
    if (!L || L.done) return [400, { error: 'le lien a expire (60 s) : demander un nouveau lien' }];
    if (!/^[\w\-./~%+=:@]{8,1200}$/.test(code)) return [400, { error: 'code invalide' }];
    L.codeSent = true;
    if (L.clipWatch) { clearInterval(L.clipWatch); L.clipWatch = null; }
    try { L.p.stdin.write(code + '\r\n'); } catch (e) { return [400, { error: 'agy ne repond plus' }]; }
    return [200, { ok: true }];
  }
  return [400, { error: 'operation inconnue' }];
}

// Fenetre {pct, resetsAt, elapsed} comme celle de la barre d'etat : elapsed = part du temps de la fenetre deja ecoulee
function ggStatusWin(w, span) { return w ? { pct: w.pct, resetsAt: w.resetsAt, elapsed: w.resetsAt ? Math.max(0, Math.min(100, Math.round(100 * (span - (w.resetsAt - Date.now() / 1000)) / span))) : 0 } : undefined; }
// jauges d'une session Google : celles de la FAMILLE du modele (Gemini, ou Claude + GPT-OSS) sur le compte de la session
function ggSessionGauges(s) {
  const a = ggGet(s.account) || ggActive(), r = a && ggRates.get(a.alias), f = r && ggFresh(/claude|gpt/i.test(s.model || '') ? r.cl : r.gem);
  return f ? { h5: ggStatusWin(f.h5, 5 * 3600), d7: ggStatusWin(f.d7, 7 * 86400) } : {};
}
// ---------- Sessions sur les modeles Google (Gemini 4 / Orchestrator) par `agy acp` (08/12) ----------
// Protocole ACP bidirectionnel (JSON-RPC sur stdin/stdout, comme Claude Code) :
//   - streaming temps reel des pensees (`agent_thought_chunk`) et du texte (`agent_message_chunk`),
//   - demandes de permission interactives (`session/request_permission`) + tous les modes (Tout autoriser, Modifs auto, Auto, Demander, Plan),
//   - changement a chaud du modele, du niveau de reflexion (`thought_level`) et du mode (`session/set_config_option`),
//   - consignes KloniDesk (`_meta.antigravity.systemPrompt.append` : chart, draft, suite, Tu peux fermer, narration au fur et a mesure),
//   - memes serveurs MCP que Claude (`mcpServers` + affichage dans le panneau de droite),
//   - vrais jetons + jauge de contexte (`usage_update` + `usage` en fin de tour), reprise par `session/resume` (compatible anciens fils `agy -p`).
function ggReady() { return !!AGY && GG.list.some(a => !a.pending && ggConnected(a)); }
// compte utilise par les NOUVELLES sessions Google : celui choisi (bouton « Utiliser ce compte »), sinon le premier connecte
function ggActive() { const a = ggGet(GG.active); return a && !a.pending && ggConnected(a) ? a : GG.list.find(x => !x.pending && ggConnected(x)) || null; }
// compte utilisable pour ce modele : connecte, sans refus net (non eligible, connexion expiree) et qui PROPOSE le modele (liste inconnue = on essaie)
const ggCan = (a, model) => {
  const r = ggRates.get(a.alias) || {};
  if (/non éligible|connexion expirée/.test(r.error || '')) return false;
  if (!model || !r.models) return true;
  if (r.models.includes(model)) return true;
  const base = agyModelParts(model).base;
  return r.models.some(m => m === base || m.startsWith(base + '-'));
};
function ggPick(model) {
  const ok = GG.list.filter(a => !a.pending && ggConnected(a) && ggCan(a, model)); if (!ok.length) return null;
  const act = ggActive(); if (act && GG.active && ok.includes(act)) return act;
  const load = a => { const r = ggRates.get(a.alias) || {}, v = [r.gem && r.gem.h5, r.gem && r.gem.d7, r.cl && r.cl.h5, r.cl && r.cl.d7].filter(Boolean).map(w => w.pct); return v.length ? Math.max(...v) : 50; };
  return ok.sort((a, b) => load(a) - load(b))[0];
}

// Decoupage modele Google / niveau de reflexion : ex. « gemini-4-neon-high » -> { base: 'gemini-4-neon', effort: 'high', canEffort: true }
// Orchestrator n'a pas de thought_level reglable ; Carbon n'a pas xhigh (repli sur high).
const AGY_EFFORTS = {
  'gemini-4-neon': ['low', 'medium', 'high', 'xhigh'],
  'gemini-4-carbon': ['low', 'medium', 'high'],
  'gemini-4-hydrogen': ['low', 'medium', 'high', 'xhigh'],
  'gemini-helium': ['low', 'medium', 'high', 'xhigh'],
  'claude-opus-5-5': ['low', 'medium', 'high'],
  'claude-sonnet-5-5': ['low', 'medium', 'high'],
};
function agyAllowedEfforts(base) {
  if (AGY_EFFORTS[base]) return AGY_EFFORTS[base];
  if (/^claude-(?:opus|sonnet)-\d+(?:-\d+)*$/i.test(base)) return ['low', 'medium', 'high'];
  if (/^gemini-(?:\d+-)?carbon/i.test(base)) return ['low', 'medium', 'high'];
  if (/^gemini-(?:\d+-)?(?:neon|hydrogen|argon|helium)/i.test(base)) return ['low', 'medium', 'high', 'xhigh'];
  return null;
}
function agyModelParts(model, effortOverride) {
  const raw = /^[\w.-]{3,60}$/.test(model || '') && !/^codex$/i.test(model) ? model : 'gemini-4-neon-high';
  const m = raw.match(/^(gemini-(?:\d+-)?(?:neon|carbon|hydrogen|argon|helium)|claude-(?:opus|sonnet)-\d+(?:-\d+)*)-(low|medium|high|xhigh)$/);
  const base = m ? m[1] : raw;
  const allowed = agyAllowedEfforts(base);
  const savedDef = typeof ggEffortFor === 'function' ? ggEffortFor(base) : '';
  let eff = effortOverride && effortOverride !== 'auto' ? effortOverride : (savedDef || (m ? m[2] : (base === 'gemini-4-hydrogen' ? 'medium' : 'high')));
  if (allowed) {
    if (eff === 'max') eff = allowed[allowed.length - 1];
    if (!allowed.includes(eff)) eff = allowed.includes('high') ? 'high' : allowed[allowed.length - 1];
  } else eff = '';
  return { base, effort: eff, canEffort: !!allowed, slug: allowed ? base + '-' + eff : base };
}
// Mode KloniDesk -> mode ACP d'Antigravity. 23/12 : « tout autoriser » passait par le mode « auto » d'agy, qui IMPOSE son bac a sable
// (disque en lecture seule hors du dossier, ssh refuse « Bad owner or permissions », git-safe impossible) : 605 commandes perdues en 8 jours.
// Maintenant : processus lance avec --dangerously-skip-permissions (agySkip), sans bac a sable, comme Claude. Les crochets (.agents/hooks.json)
// et les regles « deny » bloquent toujours. L'option vaut pour tout le processus : changer de mode le relance au message suivant.
const agyMode = s => (typeof lockBypass === 'function' && lockBypass()) ? 'bypassPermissions' : (s.mode || 'bypassPermissions');
const agySkip = s => agyMode(s) === 'bypassPermissions';
const AGY_MODE_MAP = { bypassPermissions: 'accept-edits', acceptEdits: 'accept-edits', auto: 'auto', default: 'default', plan: 'plan' };

const GG_TOOLS = {
  run_command: 'Bash', write_to_file: 'Write', write_file: 'Write',
  replace_file_content: 'Edit', multi_replace_file_content: 'Edit', edit_file: 'Edit', sed_file: 'Edit', notebook_edit: 'NotebookEdit',
  view_file: 'Read', read_file: 'Read', grep_search: 'Grep', find_by_name: 'Glob', list_dir: 'Glob',
  search_web: 'WebSearch', read_url_content: 'WebFetch', update_steps: 'TodoWrite', ask_question: 'AskUserQuestion',
  manage_task: 'Tâche de fond', schedule: 'Minuterie', invoke_subagent: 'Sous-agent', // 23/12 : noms lisibles (1 100 lignes « manage_task {…} » en 10 jours)
};
function ggToolName(name, p) {
  p = p || {};
  if (name === 'call_mcp_tool' && p.ServerName && p.ToolName) return 'mcp__' + p.ServerName + '__' + p.ToolName;
  return GG_TOOLS[name] || name || 'outil';
}
// Questions a choix d'agy ({question, options: ['A', 'B'], is_multi_select}) -> forme de Claude Code ({question, options: [{label}], multiSelect})
function ggQuestions(list) {
  return list.map(q => ({ question: String((q && q.question) || ''), multiSelect: !!(q && (q.is_multi_select || q.multiSelect)), options: ((q && q.options) || []).map(o => typeof o === 'string' ? { label: o } : { label: String((o && (o.label || o.title)) || ''), description: (o && o.description) || undefined }) }));
}
function ggToolInput(name, p) {
  p = p || {};
  if (name === 'run_command') return { command: String(p.CommandLine || p.command || '').slice(0, 4000) };
  if (/^(write_to_file|write_file|replace_file_content|multi_replace_file_content|edit_file|sed_file|view_file|read_file)$/.test(name)) {
    const out = { file_path: String(p.Path || p.TargetFile || p.AbsolutePath || p.file_path || p.path || '') };
    // 23/12 : avant / apres affiches comme pour Claude (seul le nom du fichier arrivait a l'ecran)
    const cut = v => { const t = String(v); return t.length > 20000 ? t.slice(0, 20000) + '\n[... coupe par KloniDesk ...]' : t; };
    if (GG_TOOLS[name] === 'Edit') {
      const list = Array.isArray(p.Edits) && p.Edits.length ? p.Edits : [p];
      const olds = list.map(e => e && (e.Target ?? e.TargetContent)).filter(v => typeof v === 'string'), news = list.map(e => e && (e.Replacement ?? e.ReplacementContent)).filter(v => typeof v === 'string');
      if (olds.length || news.length) { out.old_string = cut(olds.join('\n[...]\n')); out.new_string = cut(news.join('\n[...]\n')); }
    } else if (GG_TOOLS[name] === 'Write') {
      const c = p.Content ?? p.CodeContent ?? p.content; if (typeof c === 'string') out.content = cut(c);
    }
    return out;
  }
  if (name === 'ask_question' && Array.isArray(p.questions)) return { questions: ggQuestions(p.questions) };
  if (name === 'grep_search') return { pattern: String(p.Query || p.query || ''), path: String(p.SearchPath || p.path || '') };
  if (name === 'search_web') return { query: String(p.query || p.Query || '') };
  if (name === 'call_mcp_tool') return p.Arguments || p;
  if (name === 'manage_task') return Object.assign({ description: ({ status: 'où en est la tâche', kill: 'arrêt de la tâche', list: 'liste des tâches', send_input: 'réponse à la tâche' }[p.Action] || String(p.Action || '')) + (p.TaskId ? ' ' + String(p.TaskId).split('/').pop() : '') }, p);
  if (name === 'schedule') return Object.assign({ description: (p.DurationSeconds ? 'dans ' + (p.DurationSeconds < 120 ? p.DurationSeconds + ' s' : Math.round(p.DurationSeconds / 60) + ' min') : String(p.CronExpression || '')) + ' : ' + String(p.Prompt || '').slice(0, 200) }, p);
  if (name === 'invoke_subagent') return Object.assign({ description: [p.Role || p.TypeName, String(p.Prompt || '').slice(0, 200)].filter(Boolean).join(' : ') }, p);
  if (name === 'update_steps' && Array.isArray(p.steps)) {
    return { todos: p.steps.map(x => ({ content: String(x.title || ''), status: x.status === 'done' ? 'completed' : x.status === 'in_progress' ? 'in_progress' : 'pending' })) };
  }
  return p;
}
function ggToolOutput(u) {
  const ro = u.rawOutput;
  if (typeof ro === 'string') return ro;
  if (ro && typeof ro === 'object') {
    if (typeof ro.output === 'string') return ro.output;
    if (typeof ro.content === 'string') return ro.content;
    if (typeof ro.error === 'string') return ro.error;
    try { return JSON.stringify(ro); } catch (e) { /* ignore */ }
  }
  if (Array.isArray(u.content)) {
    const t = u.content.map(c => c && c.content && typeof c.content.text === 'string' ? c.content.text : (c && typeof c.text === 'string' ? c.text : '')).filter(Boolean).join('\n');
    if (t) return t;
  }
  return 'fait';
}

// Consignes KloniDesk + rythme de narration pour agy acp (identiques a Claude Code dans 02-sessions.js)
function agySystemPrompt(s) {
  const kloniChrome = typeof extOn === 'function' && extOn();
  const base = 'Dans KloniDesk, un bloc de code ```chart contenant du JSON {"type":"bar|line|pie","title":"...","labels":[...],"series":[{"name":"...","data":[...]}],"stacked":false} s affiche en graphique interactif : utilise-le quand un graphique aide a comprendre des chiffres. Quand tu prepares un message (mail, SMS, texte) que ' + USER_NAME + ' doit valider avant envoi, ecris-le en entier dans un bloc de code ```draft (premieres lignes facultatives `a: …` `objet: …`, ligne vide, puis le texte) : KloniDesk l affiche en carte MODIFIABLE avec « Envoyer cette version » ; son retour t\'indique le texte final a envoyer EXACTEMENT, ou une modification a faire. REGLE DE FIN DE REPONSE : a CHAQUE reponse finale, juge s il reste une suite a faire (travail a poursuivre, reponse a envoyer, verification, choix). S il en reste, TRANCHE : termine par un bloc de code ```suite, une ligne = un bouton cliquable (30 caracteres au plus, ex. « Dire a Alter », « Option A »), la PREMIERE ligne est l option PAR DEFAUT (ton conseil : c est elle que Entree ou le clic droit envoie) ; hors bloc, si tu proposes plusieurs choix (Reponds A, B ou C), mets le choix conseille en GRAS (**Mon conseil : A**), le texte du bouton t est renvoye tel quel ; ne mets jamais « Fermer » dans ce bloc. S il ne reste rien, termine par « Tu peux fermer. » (c est le bouton Fermer). Jamais une decision laissee sans bouton ni conseil. Attendre la reponse d un TIERS n est PAS une raison de garder ' + USER_NAME + ' : pose le suivi (CLON ou tache KloniDesk) qui relevera la reponse, puis « Tu peux fermer. » ; « Ne ferme pas » seulement s il doit decider, valider ou repondre MAINTENANT.';
  const pace = 'CONSIGNE DE RYTHME DANS LE CHAT : explique toujours brievement au fur et a mesure en francais (1 a 2 phrases courtes avant un groupe d outils ou apres un constat important) ce que tu cherches, ce que tu viens de trouver et ce que tu vas faire ensuite, comme le fait Claude Code — ne reste jamais silencieux pendant des dizaines d actions. N ecris PAS de liens [fichier](file:///...) partout pour chaque fichier technique ou bootstrap : cite simplement les noms en `code` comme Claude Code, et ne mets un lien de fichier que si l utilisateur doit vraiment ouvrir un document.';
  return (kloniChrome && typeof extPrompt === 'function' ? extPrompt(s) + '\n' : '') + base + '\n' + pace;
}

// Memes MCP que Claude Code (<cwd>/.mcp.json + CONFIG.extraArgs --mcp-config + ~/.claude.json + extension Chrome)
// Retourne { acpServers (ceux a ajouter par session/new, hors doublons deja dans mcp_config.json du compte), initMcp (tous les serveurs affiches dans le panneau de droite) }
function agyMcpConfig(home, s) {
  const existing = new Set();
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, '.gemini', 'config', 'mcp_config.json'), 'utf8'));
    for (const n of Object.keys((j && j.mcpServers) || {})) existing.add(n);
  } catch (e) { /* aucun */ }
  const servers = {}, srcOf = {};
  const take = f => {
    if (typeof readMcp !== 'function') return;
    for (const [n, v] of Object.entries(readMcp(f))) { servers[n] = v; srcOf[n] = f; }
  };
  try {
    const cj = JSON.parse(fs.readFileSync(path.join(HOME, '.claude.json'), 'utf8'));
    if (cj && cj.mcpServers && typeof cj.mcpServers === 'object') for (const [n, v] of Object.entries(cj.mcpServers)) { servers[n] = v; srcOf[n] = path.join(HOME, '.claude.json'); }
  } catch (e) { /* aucun */ }
  if (s.cwd) take(path.join(s.cwd, '.mcp.json'));
  const extra = (CONFIG.extraArgs || []).map(String);
  for (let i = 0; i < extra.length; i++) if (extra[i] === '--mcp-config' && i + 1 < extra.length) take(extra[++i]);
  const kloniChrome = typeof extOn === 'function' && extOn();
  const acpServers = [], allNames = new Set(existing);
  const py = typeof lazyPython === 'function' ? lazyPython() : '';
  const lazyOk = typeof SETTINGS !== 'undefined' && SETTINGS.lazyMcp !== false && !!py && typeof LAZY_SHIM === 'string' && fs.existsSync(LAZY_SHIM);
  const toHeaders = h => Object.entries(h || {}).map(([name, value]) => ({ name: String(name), value: String(value) }));
  const toEnv = e => Object.entries(e || {}).map(([name, value]) => ({ name: String(name), value: mcpExpandEnv(value) })); // ${VAR:-defaut} : sinon la formule part telle quelle (Access denied mcp_user, 11/12/2026)
  for (const [name, v] of Object.entries(servers)) {
    if (!v || typeof v !== 'object') continue;
    allNames.add(name);
    if (existing.has(name)) continue; // deja configure dans mcp_config.json de ce compte Google (evite collision)
    if (v.url && (!v.command || v.type === 'http' || v.type === 'sse')) {
      acpServers.push({ type: 'http', name, url: String(v.url), headers: toHeaders(v.headers) });
      continue;
    }
    if (!v.command) continue;
    const h = typeof hubEntryFor === 'function' ? hubEntryFor(name, v, srcOf[name], s.cwd) : null;
    if (h && h.url) { acpServers.push({ type: 'http', name, url: h.url, headers: [] }); continue; }
    // Sur Linux, un .mcp.json Windows (.cmd) avec .claude/mcp/agy-launch.js -> on passe par agy-launch.js
    const agyLauncher = s.cwd && path.join(s.cwd, '.claude', 'mcp', 'agy-launch.js');
    if (!IS_WIN && /\.cmd$/i.test(String(v.command)) && agyLauncher && fs.existsSync(agyLauncher) && (name === 'mysql' || name === 'gmail')) {
      acpServers.push({ name, command: process.execPath, args: [agyLauncher, name], env: [] });
      continue;
    }
    if (lazyOk) {
      acpServers.push({ name, command: py, args: [LAZY_SHIM, '--name', name, '--idle', String(typeof lazyIdle === 'function' ? lazyIdle(name) : 600), '--', String(v.command), ...(v.args || []).map(String)], env: toEnv(v.env) });
    } else {
      acpServers.push({ name, command: String(v.command), args: (v.args || []).map(String), env: toEnv(v.env) });
    }
  }
  if (kloniChrome) {
    allNames.add('chrome');
    if (!existing.has('chrome')) {
      acpServers.push({ type: 'http', name: 'chrome', url: extMcpUrl(s), headers: [{ name: 'Authorization', value: 'Bearer ' + extMcpKey(s) }] });
    }
  }
  const initMcp = [...allNames].map(name => ({ name, status: 'connected' }));
  return { acpServers, initMcp };
}

// Ecriture JSON-RPC vers le processus `agy acp` de la session
function agyWrite(s, obj) {
  if (!s.acpProc || !s.acpProc.stdin || !s.acpProc.stdin.writable) return false;
  try { s.acpProc.stdin.write(JSON.stringify(obj) + '\n'); return true; } catch (e) { log('google acp write', s.id, e.message); return false; }
}
function agyPromptsInFlight(s) {
  let n = 0;
  if (s.acpWait) for (const w of s.acpWait.values()) if (w.method === 'session/prompt') n++;
  return n;
}
// Seul session/prompt peut durer : toute autre requete sans reponse en 3 min = agy bloque (avant : « travaille… » pour toujours)
const AGY_REQ_MS = 180000;
function agyReq(s, method, params) {
  return new Promise((resolve, reject) => {
    const id = ++s.acpSeq, wait = s.acpWait;
    let tm = null;
    const end = f => v => { clearTimeout(tm); f(v); };
    if (method !== 'session/prompt') tm = setTimeout(() => { if (wait.delete(id)) reject(new Error('Google (agy) ne repond pas : ' + method)); }, AGY_REQ_MS);
    wait.set(id, { resolve: end(resolve), reject: end(reject), method });
    if (!agyWrite(s, { jsonrpc: '2.0', id, method, params })) { wait.delete(id); end(reject)(new Error('agy acp ferme')); }
  });
}

// Fermeture du bloc texte/reflexion streame en cours -> journalise dans s.buffer + disque (meme id => pas de doublon a l'ecran)
function agyFlushStream(s) {
  const st = s.acpStream;
  if (!st) { if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s); return; }
  if (st.openIdx !== null) { emit(s, { type: 'stream_event', event: { type: 'content_block_stop', index: st.openIdx } }, false); st.openIdx = null; st.openKind = ''; }
  const content = [];
  if (st.think && st.think.trim()) content.push({ type: 'thinking', thinking: st.think });
  if (st.text && st.text.trim()) { content.push({ type: 'text', text: st.text }); s.cxLast = st.text; }
  if (content.length) cxEmit(s, { type: 'assistant', message: { id: st.mid, role: 'assistant', model: 'google', content } });
  s.acpStream = null;
  if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s);
}
function agyEnsureStream(s, kind) {
  let st = s.acpStream;
  if (st && st.openKind && st.openKind !== kind && s._pendingUserEvs && s._pendingUserEvs.length) {
    agyFlushStream(s);
    st = null;
  }
  if (!st) {
    s.acpMsgSeq = (s.acpMsgSeq || 0) + 1;
    const mid = 'gg-' + s.id + '-' + s.cxTurn + '-m' + s.acpMsgSeq;
    st = s.acpStream = { mid, nextIdx: 0, openIdx: null, openKind: '', think: '', text: '' };
    emit(s, { type: 'stream_event', event: { type: 'message_start', message: { id: mid, role: 'assistant', model: 'google', content: [] } } }, false);
  }
  if (st.openKind !== kind) {
    if (st.openIdx !== null) emit(s, { type: 'stream_event', event: { type: 'content_block_stop', index: st.openIdx } }, false);
    const idx = st.nextIdx++;
    st.openIdx = idx; st.openKind = kind;
    emit(s, { type: 'stream_event', event: { type: 'content_block_start', index: idx, content_block: kind === 'thinking' ? { type: 'thinking', thinking: '' } : { type: 'text', text: '' } } }, false);
  }
  return st;
}

// Applique modele / reflexion / mode sur une session `agy acp` vivante
async function agyApplyConfig(s) {
  if (!s.acpReady || !s.codexThread) return;
  const parts = agyModelParts(s.model, s.effortTurn || s.effort);
  const mode = agyMode(s);
  s.mode = mode; s.permissionMode = mode;
  const acpMode = AGY_MODE_MAP[mode] || 'default';
  try {
    if (s.acpAppliedModel !== parts.base) {
      await agyReq(s, 'session/set_config_option', { sessionId: s.codexThread, configId: 'model', value: parts.base });
      s.acpAppliedModel = parts.base;
    }
    if (parts.canEffort && parts.effort && s.acpAppliedEffort !== parts.effort) {
      await agyReq(s, 'session/set_config_option', { sessionId: s.codexThread, configId: 'thought_level', value: parts.effort });
      s.acpAppliedEffort = parts.effort;
    }
    if (s.acpAppliedMode !== acpMode) {
      await agyReq(s, 'session/set_config_option', { sessionId: s.codexThread, configId: 'mode', value: acpMode });
      s.acpAppliedMode = acpMode;
    }
  } catch (e) { log('google acp config', s.id, e.message); }
}

function agyControl(s, changes) {
  if (changes.model !== undefined) {
    const parts = agyModelParts(changes.model, s.effort);
    s.model = parts.slug;
    if (parts.canEffort && !s.effort) s.effort = parts.effort;
    emit(s, { type: 'kloni', subtype: 'notice', text: 'Modèle Google : ' + s.model });
  }
  if (changes.effort !== undefined) {
    const v = String(changes.effort || '');
    s.effort = v;
    const parts = agyModelParts(s.model, v);
    if (parts.canEffort) s.model = parts.slug;
    emit(s, { type: 'kloni', subtype: 'notice', text: 'Réflexion Google : ' + (parts.effort || v || 'auto') });
  }
  if (changes.mode !== undefined) {
    s.mode = changes.mode; s.permissionMode = changes.mode;
    if (s.init) s.init.permissionMode = changes.mode;
    emit(s, { type: 'kloni', subtype: 'mode', mode: changes.mode });
  }
  saveOpen(); broadcastList();
  if (s.acpReady) agyApplyConfig(s).catch(() => {});
}

// Question native d'agy (`elicitation/create`, 23/12) : formulaire q1, q1_other, q2... -> questions de la page et de l'appli, puis retour.
// `answers` = { texte de la question : 'choix 1, choix 2, texte libre' } ; un choix repart par son numero (const), le reste dans qN_other.
function agyFormQuestions(props) {
  return Object.keys(props || {}).filter(k => !/_other$/.test(k)).map(k => {
    const p = props[k] || {}, multi = p.type === 'array', opts = (multi ? (p.items || {}).anyOf : p.oneOf) || [];
    return { question: String(p.title || p.description || k), multiSelect: multi, options: opts.map(o => ({ label: String(o.title || o.const), description: o.description || undefined })) };
  });
}
function agyFormContent(props, answers) {
  const out = {};
  for (const k of Object.keys(props || {}).filter(x => !/_other$/.test(x))) {
    const p = props[k] || {}, multi = p.type === 'array', opts = ((multi ? (p.items || {}).anyOf : p.oneOf) || []).map(o => ({ v: o.const, t: String(o.title || o.const) }));
    let rest = String((answers || {})[String(p.title || p.description || k)] || '').trim();
    const picks = [];
    for (;;) { // libelle le plus long d'abord : un libelle peut contenir une virgule
      const o = opts.filter(x => !picks.includes(x.v) && (rest === x.t || rest.startsWith(x.t + ', '))).sort((a, b) => b.t.length - a.t.length)[0];
      if (!o || (!multi && picks.length)) break;
      picks.push(o.v); rest = rest.slice(o.t.length).replace(/^, /, '');
    }
    if (picks.length) out[k] = multi ? picks : picks[0];
    if (rest) { if (props[k + '_other']) out[k + '_other'] = rest; else if (!opts.length) out[k] = rest; }
  }
  return out;
}

// Reponse utilisateur a une demande de permission ACP (appelee par answerPerm dans 07-dictee.js)
function agyAnswerPerm(s, reqId, decision, message, answers) {
  const r = s.perms.get(reqId);
  if (!r || !r._acpId) return false;
  s.perms.delete(reqId);
  if (r._acpForm) {
    agyWrite(s, { jsonrpc: '2.0', id: r._acpId, result: decision === 'deny' ? { action: 'decline' } : { action: 'accept', content: agyFormContent(r._acpForm, answers) } });
    if (!s.perms.size) { s.status = 'working'; broadcastList(); }
    emit(s, { type: 'kloni', subtype: 'perm_done', reqId, decision, answers: answers || null });
    return true;
  }
  const opts = r._acpOpts || [];
  let pick = null;
  if (decision === 'deny') pick = opts.find(x => x.kind === 'reject_once' || x.kind === 'reject_always') || opts[opts.length - 1];
  else if (decision === 'always') pick = opts.find(x => x.kind === 'allow_always') || opts.find(x => x.kind === 'allow_once') || opts[0];
  else pick = opts.find(x => x.kind === 'allow_once') || opts[0];
  if (pick) agyWrite(s, { jsonrpc: '2.0', id: r._acpId, result: { outcome: { outcome: 'selected', optionId: pick.optionId } } });
  else agyWrite(s, { jsonrpc: '2.0', id: r._acpId, result: { outcome: { outcome: 'cancelled' } } });
  if (!s.perms.size) { s.status = 'working'; broadcastList(); }
  emit(s, { type: 'kloni', subtype: 'perm_done', reqId, decision, answers: answers || null });
  return true;
}

// Traitement d'une ligne JSON-RPC recue de `agy acp`
function agyOnAcp(s, o) {
  lastActivity = Date.now(); s.updated = Date.now();
  // Reponse a une de nos requetes (initialize, session/new, session/resume, session/set_config_option, session/prompt)
  if (o.id !== undefined && !o.method) {
    const w = s.acpWait && s.acpWait.get(o.id);
    if (w) { s.acpWait.delete(o.id); if (o.error) w.reject(new Error(o.error.message || JSON.stringify(o.error))); else w.resolve(o.result); return; }
    // Reponse d'un tour lance AVANT une relance du serveur (rebranche par le relais) : on conclut le tour proprement
    // 11/12 : JAMAIS si un nouveau session/prompt a deja ete injecte depuis la relance (acpOrphanPrompt=false ou acpWait non vide),
    // sinon l'ancien prompt clos en 19 ms par agy acp terminait prematurement le tour en cours (prouve sur 00c61b / 56b45d).
    if (s.acpOrphanPrompt && s.acpBusy && agyPromptsInFlight(s) === 0 && ((o.result && o.result.stopReason) || o.error)) {
      s.acpOrphanPrompt = false;
      agyClearCancelTimer(s);
      agyFlushStream(s);
      s.acpBusy = false; s.cxLive = null;
      if (!s.cxEnded) {
        s.cxEnded = true;
        if (o.error) cxFinish(s, true, String(o.error.message || o.error));
        else {
          const aborted = s.cxAborted || o.result.stopReason === 'cancelled';
          if (typeof consoGoogle === 'function') consoGoogle(s, s.ggPromptChars || 0, String(s.cxLast || '').length, o.result.usage);
          cxFinish(s, false, aborted ? 'Interrompu.' : '', aborted);
          const a2 = ggGet(s.cxAccount); if (a2) ggUsageSoft(a2).then(() => broadcastList()).catch(() => {});
        }
      }
      s.cxAborted = false;
      agyDrainQueue(s);
      broadcastList();
    }
    return;
  }
  // Demande de permission venant d'Antigravity
  if (o.method === 'session/request_permission' && o.params) {
    const tc = o.params.toolCall || {}, rawName = tc.name || 'outil', rawIn = tc.rawInput || tc.args || {};
    const name = ggToolName(rawName, rawIn), input = ggToolInput(rawName, rawIn);
    const mode = agyMode(s);
    const opts = Array.isArray(o.params.options) ? o.params.options : [];
    if (mode === 'bypassPermissions' && name !== 'AskUserQuestion') {
      const allow = opts.find(x => x.kind === 'allow_once') || opts[0];
      if (allow) agyWrite(s, { jsonrpc: '2.0', id: o.id, result: { outcome: { outcome: 'selected', optionId: allow.optionId } } });
      else { log('google acp perm sans option', s.id, name); agyWrite(s, { jsonrpc: '2.0', id: o.id, result: { outcome: { outcome: 'cancelled' } } }); }
      return;
    }
    agyFlushStream(s);
    const reqId = 'acp-' + Date.now() + '-' + String(o.id);
    const req = { tool_name: name, input, description: tc.title || '', _acpId: o.id, _acpOpts: opts };
    s.perms.set(reqId, req);
    s.status = 'waiting';
    if (typeof pushOnWaiting === 'function') pushOnWaiting(s, name === 'AskUserQuestion' ? 'Google te pose une question' : 'Google attend ton accord');
    s.unread = true;
    emit(s, { type: 'kloni', subtype: 'perm', reqId, req: { tool_name: name, input, description: tc.title || '' } });
    return;
  }
  // Question a choix : carte dans la page et dans l'appli, le tour attend la reponse (comme AskUserQuestion de Claude)
  if (o.method === 'elicitation/create' && o.params) {
    const props = (o.params.requestedSchema || {}).properties || {}, questions = agyFormQuestions(props);
    if (!questions.length) { agyWrite(s, { jsonrpc: '2.0', id: o.id, result: { action: 'cancel' } }); return; }
    agyFlushStream(s);
    const reqId = 'acp-' + Date.now() + '-' + String(o.id);
    s.perms.set(reqId, { tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: o.params.toolCallId, _acpId: o.id, _acpForm: props });
    s.status = 'waiting'; s.unread = true;
    if (typeof pushOnWaiting === 'function') pushOnWaiting(s, 'Google te pose une question');
    emit(s, { type: 'kloni', subtype: 'perm', reqId, req: { tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: o.params.toolCallId } });
    return;
  }
  // Mises a jour de session en streaming
  if (o.method === 'session/update' && o.params && o.params.update) {
    const u = o.params.update, kind = u.sessionUpdate;
    if (kind === 'agent_thought_chunk' && u.content && typeof u.content.text === 'string' && u.content.text) {
      const st = agyEnsureStream(s, 'thinking');
      st.think += u.content.text;
      emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st.openIdx, delta: { type: 'thinking_delta', thinking: u.content.text } } }, false);
      return;
    }
    if (kind === 'agent_message_chunk' && u.content && typeof u.content.text === 'string' && u.content.text) {
      const st = agyEnsureStream(s, 'text');
      st.text += u.content.text;
      emit(s, { type: 'stream_event', event: { type: 'content_block_delta', index: st.openIdx, delta: { type: 'text_delta', text: u.content.text } } }, false);
      return;
    }
    if (kind === 'tool_call' || kind === 'tool_call_update') {
      agyFlushStream(s);
      const tid = String(u.toolCallId || ('gg-t-' + s.cxTurn + '-' + (++s.acpMsgSeq)));
      const rawName = u.name || (s.acpTools && s.acpTools.get(tid) && s.acpTools.get(tid).rawName) || 'outil';
      const rawIn = u.rawInput || u.args || (s.acpTools && s.acpTools.get(tid) && s.acpTools.get(tid).rawIn) || {};
      const name = ggToolName(rawName, rawIn), input = ggToolInput(rawName, rawIn);
      if (!s.acpTools) s.acpTools = new Map();
      if (!s.acpTools.has(tid)) {
        s.acpTools.set(tid, { rawName, rawIn, name, done: false });
        if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name) && input.file_path) (s.touched || (s.touched = new Set())).add(String(input.file_path));
        cxEmit(s, { type: 'assistant', message: { id: tid + '-t', role: 'assistant', model: 'google', content: [{ type: 'tool_use', id: tid, name, input }] } });
      }
      if ((u.status === 'completed' || u.status === 'failed') && !s.acpTools.get(tid).done) {
        s.acpTools.get(tid).done = true;
        const out = ggToolOutput(u);
        const isErr = u.status === 'failed' || (u.rawOutput && typeof u.rawOutput.exit_code === 'number' && u.rawOutput.exit_code !== 0) || /exited with code [1-9]/.test(out);
        cxEmit(s, trimEvent({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: String(out).slice(0, MAX_TOOL_RESULT), is_error: isErr }] } }));
      }
      return;
    }
    if (kind === 'usage_update' && typeof u.used === 'number') {
      s.ggCtx = { used: u.used, win: u.size || 1048576 };
      broadcastList();
      return;
    }
    if (kind === 'session_info_update' && u.title && !s.renamed) {
      const t = String(u.title).replace(/\s+/g, ' ').trim().slice(0, 80);
      if (t) { s.title = t; broadcastList(); }
      return;
    }
    if (kind === 'available_commands_update' && Array.isArray(u.availableCommands)) {
      s.acpCmds = u.availableCommands.map(c => c.name).filter(Boolean); if (s.init) s.init.slash = slashNames(s);
      return;
    }
  }
  if (o.id !== undefined && o.method) {
    log('google acp req non geree', s.id, o.method, JSON.stringify(o.params || {}).slice(0, 300));
    agyWrite(s, { jsonrpc: '2.0', id: o.id, error: { code: -32601, message: 'Non pris en charge par KloniDesk : ' + o.method } }); // sans reponse, agy attendait pour toujours
  }
}

// Branche les flux stdout/stderr/exit d'un processus `agy acp` (direct OU relais rebranche apres relance serveur)
function agyWireProc(s, p) {
  let parts = [], errTail = '', ended = false;
  const feedLine = l => {
    if (!l.trim()) return;
    let o; try { o = JSON.parse(l); } catch (e) { return; }
    agyOnAcp(s, o);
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
  p.stdin.on('error', () => { /* agy deja parti */ });
  p.on('error', e => {
    if (s.acpWait) { for (const w of s.acpWait.values()) w.reject(e); s.acpWait.clear(); }
  });
  const onDone = code => {
    if (ended) return; ended = true;
    if (p._kdDropped) return; // remplace expres (changement de mode, demarrage rate) : le tour en cours appartient au suivant
    agyClearCancelTimer(s);
    if (parts.length) { feedLine(parts.length === 1 ? parts[0] : parts.join('')); parts = []; }
    if (s.acpProc === p) { s.acpProc = null; s.acpReady = false; }
    if (s.proc === p) s.proc = null;
    if (s.cxLive === p) s.cxLive = null;
    for (const id of s.perms.keys()) emit(s, { type: 'kloni', subtype: 'perm_done', reqId: id, decision: 'annule' });
    s.perms.clear();
    const err = new Error('agy acp arrete (code ' + code + ') ' + errTail.replace(/\s+/g, ' ').slice(-250));
    if (s.acpWait) { for (const w of s.acpWait.values()) w.reject(err); s.acpWait.clear(); }
    if (s.acpBusy && !s.cxEnded) {
      s.acpBusy = false; s.cxEnded = true;
      agyFlushStream(s);
      const aborted = !!s.cxAborted;
      cxFinish(s, !aborted, aborted ? 'Interrompu.' : err.message, aborted);
      s.cxAborted = false;
      if (aborted) agyDrainQueue(s);
    } else if (s.status === 'idle') {
      s.status = 'stopped';
    }
    broadcastList();
  };
  p.on('close', onDone);
  p.on('exit', onDone);
}

// Demarre (ou reutilise) le processus `agy acp` de la session (par le relais quand actif : survit aux relances du serveur)
function agyDropProc(s) {
  const p = s.acpProc; if (!p) return Promise.resolve();
  p._kdDropped = true; s.acpProc = null; s.acpReady = false; if (s.proc === p) s.proc = null; if (s.cxLive === p) s.cxLive = null;
  return new Promise(resolve => {
    const t1 = setTimeout(() => killTree(p), 2500), t2 = setTimeout(resolve, 5000);
    p.on('exit', () => { clearTimeout(t1); clearTimeout(t2); resolve(); });
    try { p.stdin.end(); } catch (e) { killTree(p); }
  });
}
async function agyEnsureAcp(s, acc, warm) {
  if (s.acpStarting) { await s.acpStarting.catch(e => { if (!warm && !s.acpWarming) throw e; }); if (warm) return; } // un prechauffage rate ne fait pas echouer le 1er message
  if (s.acpProc && s.acpReady && s.acpNew && !s.codexThread && s.acpAcc === acc.id) { s.codexThread = s.acpNew; saveOpen(); } // fil prepare a l'ouverture (agyWarmup)
  s.acpNew = '';
  if (s.acpProc && s.acpReady && s.codexThread && !!s.acpSkip === agySkip(s)) return;
  s.acpWarming = !!warm;
  s.acpStarting = (async () => {
    if (s.acpProc) await agyDropProc(s); // autre mode : meme discussion, nouveau processus
    const skip = agySkip(s);
    const home = ggHome(acc);
    await agyRamInitAsync(acc.id);
    try {
      const sf = path.join(home, '.gemini', 'antigravity-cli', 'settings.json');
      let sj = {}; try { sj = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') sj = null; }
      if (sj) {
        let ch = false;
        for (const [k, v] of [['allowNonWorkspaceAccess', true], ['artifactReviewPolicy', 'always-proceed'], ['queuedMessages', 'send-immediately']]) {
          if (sj[k] === undefined) { sj[k] = v; ch = true; }
        }
        if (ch) { fs.mkdirSync(path.dirname(sf), { recursive: true, mode: 0o700 }); fs.writeFileSync(sf, JSON.stringify(sj, null, 2) + '\n', { mode: 0o600 }); }
      }
    } catch (e) { /* reglages best effort */ }
    const ggEnv = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: '1', NO_COLOR: '1' });
    if (!IS_WIN) {
      const ggCache = path.join(os.tmpdir(), 'kloni-ram', 'gg-cache-' + acc.id);
      try { fs.mkdirSync(ggCache, { recursive: true }); ggEnv.XDG_CACHE_HOME = ggCache; } catch (e) { /* best effort */ }
    }
    if (!IS_WIN) Object.assign(ggEnv, { BASH_ENV: path.join(__dirname, 'tools', 'agy-bash-env.sh'), KD_REAL_HOME: HOME, KD_GG_HOME: home, SHLVL: process.env.SHLVL > 1 ? process.env.SHLVL : '1' }); // les commandes retrouvent le vrai HOME (SHLVL : un bash de 1er niveau branche sur une socket ignore BASH_ENV)
    if (typeof extOn === 'function' && extOn()) extAgyPrepare(home, s, ggEnv);
    const { acpServers, initMcp } = agyMcpConfig(home, s);
    const acpArgs = skip ? ['acp', '--dangerously-skip-permissions'] : ['acp'];
    const p = typeof relayOn === 'function' && relayOn()
      ? relaySpawn(s, AGY, acpArgs, ggEnv)
      : spawn(AGY, acpArgs, { cwd: s.cwd, windowsHide: true, detached: !IS_WIN, env: ggEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    s.proc = p; s.acpProc = p; s.acpSkip = skip; s.acpReady = false; s.acpSeq = 0; s.acpWait = new Map();
    s.acpAppliedModel = ''; s.acpAppliedEffort = ''; s.acpAppliedMode = '';
    agyWireProc(s, p);
    await agyReq(s, 'initialize', { protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } } });
    const sysMeta = { antigravity: { systemPrompt: { append: agySystemPrompt(s) } } };
    let res;
    if (s.codexThread) {
      const resume = () => agyReq(s, 'session/resume', { sessionId: s.codexThread, cwd: s.cwd, mcpServers: acpServers, _meta: sysMeta });
      try {
        res = await resume().catch(async e => { if (s.acpProc !== p) throw e; log('google acp resume, 2e essai', s.id, e.message); await new Promise(r => setTimeout(r, 1500)); return resume(); });
      } catch (e) {
        if (s.acpProc !== p) throw e; // agy est mort : l'erreur s'affiche, le fil reste intact pour le prochain message
        log('google acp resume echec, nouvelle session', s.id, e.message);
        res = await agyReq(s, 'session/new', { cwd: s.cwd, mcpServers: acpServers, _meta: sysMeta });
        s.acpLost = true; // fil illisible chez Google : agySend redonne la discussion (avant le 23/12 elle etait perdue sans un mot)
      }
    } else {
      res = await agyReq(s, 'session/new', { cwd: s.cwd, mcpServers: acpServers, _meta: sysMeta });
    }
    s.acpAcc = acc.id;
    if (warm) s.acpNew = res && res.sessionId || ''; // la session reste « vide » tant que rien n'est envoye
    else if (res && res.sessionId && s.codexThread !== res.sessionId) { s.codexThread = res.sessionId; saveOpen(); }
    s.acpReady = true;
    const mode = agyMode(s);
    s.mode = mode; s.permissionMode = mode;
    s.init = { model: s.model, permissionMode: mode, mcp: initMcp, slash: slashNames(s), cwd: s.cwd };
    emit(s, { type: 'kloni', subtype: 'init', init: s.init }, true);
    await agyApplyConfig(s);
  })();
  try { await s.acpStarting; }
  catch (e) { if (s.acpProc && !s.acpReady) agyDropProc(s); throw e; } // demarrage rate : ne pas laisser un agy orphelin
  finally { s.acpStarting = null; }
}

// 23/12 : nouvelle session Google = agy et son fil prepares pendant que l'utilisateur tape (2 s de moins au 1er message ; Claude et OpenCode le faisaient deja)
function agyWarmup(s) {
  if (!s || !s.agy || s.codexThread || s.acpProc || s.acpStarting || s.later || s.napped || !AGY) return;
  if (typeof memFull === 'function' && memFull()) return; // memHold() sans session plantait /api/new quand la RAM etait pleine
  const acc = (s.cxAccount && ggGet(s.cxAccount)) || ggPick(agyModelParts(s.model, s.effort).slug);
  if (!acc || !ggConnected(acc)) return;
  agyEnsureAcp(s, acc, true).catch(e => log('google prechauffage', s.id, e.message));
}

function agyClearCancelTimer(s) {
  if (s.acpCancelTimer) { clearTimeout(s.acpCancelTimer); s.acpCancelTimer = null; }
}
function agyDrainQueue(s) {
  if (!s.acpBusy && s.status !== 'working' && s.done && s.queue && s.queue.length && sessions.get(s.id) === s) {
    const m = s.queue.shift();
    setTimeout(() => {
      if (sessions.get(s.id) !== s) return;
      if (m.direct) { s.status = 'working'; s.done = false; broadcastList(); agySend(s, m.text, m.images); }
      else send(s, m.text, m.images);
    }, 250);
  }
}
// 08/12 : si agy acp est bloque sur une permission/question (ex. perdue pendant une relance ou carte ouverte ignoree)
// et refuse un nouveau session/prompt, on annule proprement le prompt bloque (session/cancel) et on renvoie le message sans erreur.
function agyRecoverBlockedPrompt(s, text, images) {
  if (s._agyPermRecover) return false;
  s._agyPermRecover = true;
  log('google acp permission orpheline -> session/cancel + renvoi', s.id);
  for (const id of [...s.perms.keys()]) agyAnswerPerm(s, id, 'deny');
  s.acpTurnGen = (s.acpTurnGen || 0) + 1;
  s.acpOrphanPrompt = false;
  if (s.acpWait) {
    for (const [wid, w] of [...s.acpWait.entries()]) {
      if (w.method === 'session/prompt') { s.acpWait.delete(wid); try { w.resolve(null); } catch (e) { /* ignore */ } }
    }
  }
  s.acpActivePromptId = 0;
  s.acpBusy = true; s.cxEnded = false; s.status = 'working'; s.done = false;
  (s.queue = s.queue || []).unshift({ text, images, direct: true });
  agyInterrupt(s);
  broadcastList();
  return true;
}
function agyInterrupt(s) {
  s.cxAborted = true;
  agyClearCancelTimer(s);
  if (s.acpProc && s.codexThread) {
    const p = s.acpProc, turn = s.cxTurn;
    agyWrite(s, { jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: s.codexThread } });
    // Ne tuer le processus que si le MEME tour (cxTurn) est encore bloque 5 s apres session/cancel (jamais un nouveau tour lance entre-temps)
    s.acpCancelTimer = setTimeout(() => {
      s.acpCancelTimer = null;
      if (s.acpBusy && s.acpProc === p && s.cxTurn === turn) killTree(p);
    }, 5000);
  } else if (s.proc) killTree(s.proc);
}

// 23/12 : agy coupe EN SILENCE un message au-dela de ~190 Ko (« <truncated 82719 bytes> » mesure avec un collage de 274 Ko ; Claude le lit
// en entier). Gros collage = texte entier dans un fichier que la session lit ; le debut et la fin restent dans le message (la consigne y est).
const AGY_TEXT_MAX = 120000;
function agyPrompt(s, text, images) {
  const prompt = [];
  for (const im of images || []) if (im && im.data && im.type) prompt.push({ type: 'image', data: im.data, mimeType: im.type });
  let t = slashExpand(s, text) || 'Regarde les images jointes.'; // 36-commandes-slash.js
  if (Buffer.byteLength(t) > AGY_TEXT_MAX) {
    try {
      const dir = path.join(DATA_DIR, 'uploads', new Date().toISOString().slice(0, 10)); fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'message-' + s.id + '-' + Date.now().toString(36) + '.txt'); fs.writeFileSync(file, t, { mode: 0o600 });
      t = t.slice(0, 20000) + '\n\n[KloniDesk : ce message est long (' + t.length + ' caracteres). Le TEXTE ENTIER est dans le fichier ' + JSON.stringify(file) +
        ' : lis-le en entier, par sections, avant de repondre. Ici : seulement son debut et sa fin.]\n\n' + t.slice(-10000);
    } catch (e) { log('google gros message', s.id, e.message); }
  }
  prompt.push({ type: 'text', text: t });
  return prompt;
}
async function agySend(s, text, images) {
  const parts = agyModelParts(s.model, s.effort);
  s.model = parts.slug;
  if (parts.canEffort && !s.effort) s.effort = parts.effort;
  const acc = ((s.codexThread || s.cxPin) && s.cxAccount && ggGet(s.cxAccount)) || ggPick(parts.slug);
  if (!AGY || !acc || !ggConnected(acc)) {
    s.cxTurn = (s.cxTurn || 0) + 1;
    cxFinish(s, true, GG.list.some(x => ggConnected(x)) ? 'Aucun compte Google ne propose le modèle ' + parts.slug + ' (compte non Pro, non éligible ou connexion expirée) : voir le panneau Comptes' : 'Aucun compte Google connecté : ajoute-en un dans le panneau Comptes');
    return;
  }
  s.account = acc.alias; if (!s.codexThread) s.cxAccount = acc.alias;
  s.cxTurn = (s.cxTurn || 0) + 1; s.acpMsgSeq = 0; s.acpTools = new Map(); s.acpStream = null;
  s.cxLast = ''; s.cxEnded = false; s.cxAborted = false; s.acpBusy = true; s.acpOrphanPrompt = false;
  s.ggPromptChars = String(text || '').length;
  const myGen = (s.acpTurnGen = (s.acpTurnGen || 0) + 1);
  const myPromptId = (s.acpPromptSeq = (s.acpPromptSeq || 0) + 1);
  s.acpActivePromptId = myPromptId;
  log('google', s.id, s.cwd, parts.slug, (s.codexThread ? 'resume ' + s.codexThread : 'nouveau'), 'compte', acc.alias);
  try {
    await agyEnsureAcp(s, acc);
    await agyApplyConfig(s);
    s.cxLive = s.acpProc;
    if (s.acpLost) {
      s.acpLost = false;
      if (!s.kdCarry) {
        try { await kdExportDiscussion(s); text = kdResumePrompt(s, text); emit(s, { type: 'kloni', subtype: 'notice', text: 'Google n’a pas pu rouvrir son fil : la discussion lui est redonnée.' }); }
        catch (e) { log('google acp reprise du fil', s.id, e.message); }
      }
    }
    const r = await agyReq(s, 'session/prompt', { sessionId: s.codexThread, prompt: agyPrompt(s, text, images) });
    // 11/12 : on conclut seulement quand PLUS AUCUN session/prompt n'est en vol (agy acp peut resoudre hors ordre en rafale)
    if (s.acpTurnGen !== myGen || agyPromptsInFlight(s) > 0) return;
    s._agyPermRecover = false;
    agyClearCancelTimer(s);
    agyFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      const aborted = s.cxAborted || (r && r.stopReason === 'cancelled');
      if (typeof consoGoogle === 'function') consoGoogle(s, s.ggPromptChars || 0, String(s.cxLast || '').length, r && r.usage);
      if (!aborted && /^\s*\/compact\b/.test(text || '') && !String(s.cxLast || '').trim()) emit(s, { type: 'kloni', subtype: 'notice', text: 'Conversation résumée : la mémoire de la session est allégée.' });
      cxFinish(s, false, aborted ? 'Interrompu.' : '', aborted);
      const a2 = ggGet(s.cxAccount); if (a2) ggUsageSoft(a2).then(() => broadcastList()).catch(() => {});
    }
  } catch (e) {
    if (s.acpTurnGen !== myGen) return;
    if (/waiting for a permission or question answer/i.test(String(e && e.message || e)) && agyRecoverBlockedPrompt(s, text, images)) return;
    if (agyPromptsInFlight(s) > 0) { log('google prompt erreur (autre prompt en cours)', s.id, String(e && e.message || e)); return; }
    s._agyPermRecover = false;
    agyClearCancelTimer(s);
    agyFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : String(e.message || e || 'erreur Google'), s.cxAborted);
    }
  } finally {
    if (s.acpTurnGen === myGen && agyPromptsInFlight(s) === 0) {
      agyClearCancelTimer(s);
      s.cxAborted = false;
      agyDrainQueue(s);
      broadcastList();
    }
  }
}

// 08/12 : injection directe en plein tour sur agy acp (sans session/cancel !) — agy acp accepte un nouveau session/prompt
// pendant un tour actif, clôt l'ancien prompt avec end_turn et poursuit le travail avec les deux consignes.
async function agyInject(s, text, images) {
  if (!s.acpProc || !s.acpReady || !s.codexThread) return;
  if (s.perms && s.perms.size && agyRecoverBlockedPrompt(s, text, images)) return;
  s.acpOrphanPrompt = false; s.cxEnded = false; s.acpBusy = true;
  const myGen = (s.acpTurnGen = s.acpTurnGen || 1);
  const myPromptId = (s.acpPromptSeq = (s.acpPromptSeq || 0) + 1);
  s.acpActivePromptId = myPromptId;
  s.ggPromptChars = (s.ggPromptChars || 0) + String(text || '').length;
  log('google inject', s.id, 'prompt', myPromptId);
  try {
    const r = await agyReq(s, 'session/prompt', { sessionId: s.codexThread, prompt: agyPrompt(s, text, images) });
    if (s.acpTurnGen !== myGen || agyPromptsInFlight(s) > 0) return;
    s._agyPermRecover = false;
    agyClearCancelTimer(s);
    agyFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      const aborted = s.cxAborted || (r && r.stopReason === 'cancelled');
      if (typeof consoGoogle === 'function') consoGoogle(s, s.ggPromptChars || 0, String(s.cxLast || '').length, r && r.usage);
      cxFinish(s, false, aborted ? 'Interrompu.' : '', aborted);
      const a2 = ggGet(s.cxAccount); if (a2) ggUsageSoft(a2).then(() => broadcastList()).catch(() => {});
    }
  } catch (e) {
    if (s.acpTurnGen !== myGen) return;
    if (/waiting for a permission or question answer/i.test(String(e && e.message || e)) && agyRecoverBlockedPrompt(s, text, images)) return;
    if (agyPromptsInFlight(s) > 0) {
      log('google inject erreur (autre prompt en cours) -> remis en file', s.id, String(e && e.message || e));
      (s.queue = s.queue || []).push({ text, images: images || [], direct: true, at: Date.now() });
      broadcastList();
      return;
    }
    s._agyPermRecover = false;
    agyClearCancelTimer(s);
    agyFlushStream(s);
    s.acpBusy = false; s.cxLive = null;
    if (!s.cxEnded) {
      s.cxEnded = true;
      cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : String(e.message || e || 'erreur Google'), s.cxAborted);
    }
  } finally {
    if (s.acpTurnGen === myGen && agyPromptsInFlight(s) === 0) {
      agyClearCancelTimer(s);
      s.cxAborted = false;
      agyDrainQueue(s);
      broadcastList();
    }
  }
}
