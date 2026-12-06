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
const GG_SRC = path.join(HOME, '.gemini', 'antigravity-cli');
const GG_TOK = path.join('.gemini', 'antigravity-cli', 'antigravity-oauth-token');
function findAgy() {
  if (CONFIG.agy) return CONFIG.agy;
  for (const p of [path.join(HOME, '.local', 'bin', 'agy'), '/usr/local/bin/agy', '/usr/bin/agy', path.join(HOME, 'AppData', 'Local', 'agy', 'bin', 'agy.exe')]) if (fs.existsSync(p)) return p;
  return null;
}
const AGY = findAgy();
let GG = { list: [], active: '' };
try { const a = JSON.parse(fs.readFileSync(GG_FILE, 'utf8')); if (a && Array.isArray(a.list)) GG = Object.assign({ active: '' }, a); } catch (e) { /* 1er lancement */ }
const GG_RATES = path.join(DATA_DIR, 'google-rates.json');
function ggSave() { try { fs.writeFileSync(GG_FILE, JSON.stringify(GG, null, 1), { mode: 0o600 }); } catch (e) { log('comptes google', e.message); } }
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
    const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, ANTIGRAVITY_CSRF_TOKEN: csrf, ANTIGRAVITY_SERVER_CSRF_TOKEN: csrf });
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
    const p = spawn(AGY, ['models'], { cwd: os.tmpdir(), env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, NO_COLOR: '1' }), windowsHide: true, detached: !IS_WIN, stdio: ['ignore', 'pipe', 'ignore'] });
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
  if (!out.error && typeof poolJournal === 'function') { const W = f => f && (f.d7 || f.h5), SP = f => f && f.d7 ? 604800 : 18000; poolJournal('google', a.alias, 'gem', W(out.gem), SP(out.gem)); poolJournal('google', a.alias, 'cl', W(out.cl), SP(out.cl)); }
  return out;
}
// une a la fois (jamais deux agy en meme temps) ; page ouverte ou non, toutes les 15 min
async function ggMeasureAll(force) {
  if (ggBusy) return; ggBusy = true;
  try { for (const a of GG.list.slice()) if (!a.pending) await ggUsage(a, force); } catch (e) { log('comptes google', e.message); }
  ggBusy = false;
}
const ggFresh1 = w => w ? (w.resetsAt && w.resetsAt * 1000 < Date.now() ? Object.assign({}, w, { pct: 0 }) : w) : null; // fenetre finie = repartie de zero
const ggFresh = f => f ? { h5: ggFresh1(f.h5), d7: ggFresh1(f.d7) } : null;
function ggView() {
  if (!AGY) return { available: false, list: [], discover: [] };
  if (!ggBusy && GG.list.some(a => !a.pending && (!ggRates.has(a.alias) || Date.now() - ggRates.get(a.alias).at > 10 * 60000))) ggMeasureAll(false); // donnees absentes ou perimees : mesure en arriere-plan
  const act = ggActive(), am = act && (ggRates.get(act.alias) || {}).models;
  return { available: true, busy: ggBusy, active: act ? act.alias : '', models: am || null, /* modeles du compte ACTIF : les boutons de lancement n'en montrent pas d'autres (liste inconnue = null) */ discover: ggDiscover(), list: GG.list.map(a => { const r = ggRates.get(a.alias) || {};
    return { alias: a.alias, on: !!act && act.alias === a.alias, pending: !!a.pending, email: r.email || '', plan: r.plan || '', gem: ggFresh(r.gem), cl: ggFresh(r.cl), at: r.at || null, error: r.error || '' }; }) };
}
if (!process.env.KLONIDESK_NO_ALERTS && AGY) { setTimeout(() => ggMeasureAll(false), 4 * 1000); setInterval(() => ggMeasureAll(false), 15 * 60 * 1000); }

// ---- connexion d'un compte de plus : lien Google + code a coller ----
const ggLogins = new Map();
function ggLogin(a) {
  const old = ggLogins.get(a.alias); if (old && !old.done) { try { killTree(old.p); } catch (e) { /* fini */ } }
  const home = ggHome(a); fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, NO_COLOR: '1' });
  const p = spawn(AGY, ['-p', 'ok'], { cwd: os.tmpdir(), env, windowsHide: true, detached: !IS_WIN, stdio: ['pipe', 'pipe', 'pipe'] });
  const L = { p, out: '', url: '', done: false, ok: false, at: Date.now() };
  ggLogins.set(a.alias, L);
  const onData = d => { L.out = (L.out + String(d).replace(ANSI_RE, '')).slice(-8000); const u = L.out.match(/https:\/\/accounts\.google\.com\/\S+/); if (u && !L.url) L.url = u[0]; };
  p.stdout.on('data', onData); p.stderr.on('data', onData);
  p.stdin.on('error', () => { /* agy deja parti */ });
  // des que le jeton est ecrit, on arrete agy : le message « ok » de sa premiere course n'est pas envoye
  const watch = setInterval(() => { if (ggConnected(a)) { clearInterval(watch); setTimeout(() => killTree(p), 1500); } }, 500);
  p.on('exit', () => { clearInterval(watch); L.done = true; L.ok = ggConnected(a); if (L.ok) { delete a.pending; ggSave(); log('compte google connecte', a.alias); ggUsage(a, true).catch(() => {}); } else if (a.pending && ggGet(a.alias) === a) { GG.list = GG.list.filter(x => x !== a); ggSave(); try { fs.rmSync(ggHome(a), { recursive: true, force: true }); } catch (e) { /* deja parti */ } } }); // connexion abandonnee : pas de compte fantome
  p.on('error', e => { L.done = true; L.out += ' ' + e.message; clearInterval(watch); });
  return L;
}
// ---- operations de l'interface (POST /api/account, op « gg-... ») ----
async function ggOp(b) {
  if (!AGY) return [400, { error: 'agy (Antigravity CLI) n’est pas installe sur cette machine' }];
  const a = ggGet(b.alias);
  if (b.op === 'gg-import') { const n = ggImport(String(b.alias || '')); if (!n) return [400, { error: 'compte introuvable ou nom invalide' }]; ggUsage(n, true).catch(() => {}); return [200, { ok: true }]; }
  if (b.op === 'gg-refresh') { if (b.alias && !a) return [400, { error: 'compte inconnu' }]; if (ggBusy) return [200, { ok: true, busy: true }]; ggBusy = true; try { for (const x of (a ? [a] : GG.list.filter(y => !y.pending))) await ggUsage(x, true); } finally { ggBusy = false; } return [200, { ok: true }]; }
  if (b.op === 'gg-use') { if (!a || a.pending || !ggConnected(a)) return [400, { error: 'compte inconnu ou pas encore connecte' }]; GG.active = a.alias; ggSave(); return [200, { ok: true }]; }
  if (b.op === 'gg-rename') { const nv = String(b.to || '').trim(); if (!a || !ALIAS_RE.test(nv) || ggGet(nv)) return [400, { error: 'nom invalide ou deja pris' }]; const r = ggRates.get(a.alias); ggRates.delete(a.alias); if (r) ggRates.set(nv, r); if (GG.active === a.alias) GG.active = nv; a.alias = nv; ggSave(); ggRatesSave(); return [200, { ok: true }]; }
  if (b.op === 'gg-remove') {
    if (!a) return [400, { error: 'compte inconnu' }];
    { const L = ggLogins.get(a.alias); if (L && !L.done) { try { killTree(L.p); } catch (e) { /* fini */ } } }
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
    const L = ggLogin(acc);
    for (let i = 0; i < 40 && !L.url && !L.done; i++) await new Promise(r => setTimeout(r, 250));
    return L.url ? [200, { url: L.url, alias: acc.alias, expires: L.at + 58000 }] : [500, { error: 'pas de lien de connexion : ' + L.out.slice(-200) }];
  }
  if (b.op === 'gg-code') {
    const L = a && ggLogins.get(a.alias); const code = String(b.code || '').trim();
    if (!L || L.done) return [400, { error: 'le lien a expire (60 s) : demander un nouveau lien' }];
    if (!/^[\w\-./~%]{8,600}$/.test(code)) return [400, { error: 'code invalide' }];
    try { L.p.stdin.write(code + '\n'); } catch (e) { return [400, { error: 'agy ne repond plus' }]; }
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
// ---------- Sessions sur les modeles Google (Gemini 4, Claude et GPT-OSS de l'abonnement) par `agy -p` (30/11) ----------
// Meme principe que Codex (12-codex.js) : chaque message = un `agy -p --output-format stream-json`, reprise par `--conversation <id>`
// (stockee dans s.codexThread), tout autorise. Les evenements d'agy sont traduits dans la forme de ceux de Claude : page, appli et
// notifications marchent sans rien savoir de Google. La session est `engine:'codex'` + `agy:true` (file d'attente, interruption, liste : deja gerees).
// Le compte (HOME) est choisi a la creation : le moins entame, puis garde (la conversation vit dans son HOME).
function ggReady() { return !!AGY && GG.list.some(a => !a.pending && ggConnected(a)); }
// compte utilise par les NOUVELLES sessions Google : celui choisi (bouton « Utiliser ce compte »), sinon le premier connecte
function ggActive() { const a = ggGet(GG.active); return a && !a.pending && ggConnected(a) ? a : GG.list.find(x => !x.pending && ggConnected(x)) || null; }
// compte utilisable pour ce modele : connecte, sans refus net (non eligible, connexion expiree) et qui PROPOSE le modele (liste inconnue = on essaie)
const ggCan = (a, model) => { const r = ggRates.get(a.alias) || {}; return !/non éligible|connexion expirée/.test(r.error || '') && (!model || !r.models || r.models.includes(model)); };
function ggPick(model) {
  const ok = GG.list.filter(a => !a.pending && ggConnected(a) && ggCan(a, model)); if (!ok.length) return null;
  const act = ggActive(); if (act && GG.active && ok.includes(act)) return act;
  const load = a => { const r = ggRates.get(a.alias) || {}, v = [r.gem && r.gem.h5, r.gem && r.gem.d7, r.cl && r.cl.h5, r.cl && r.cl.d7].filter(Boolean).map(w => w.pct); return v.length ? Math.max(...v) : 50; };
  return ok.sort((a, b) => load(a) - load(b))[0];
}
const GG_TOOLS = { run_command: 'Bash', write_to_file: 'Write', replace_file_content: 'Edit', multi_replace_file_content: 'Edit', view_file: 'Read', grep_search: 'Grep', find_by_name: 'Glob', list_dir: 'Glob', search_web: 'WebSearch', read_url_content: 'WebFetch' };
function ggToolInput(name, p) {
  p = p || {};
  if (name === 'run_command') return { command: String(p.CommandLine || p.command || '').slice(0, 4000) };
  if (/^(write_to_file|replace_file_content|multi_replace_file_content|view_file)$/.test(name)) return { file_path: String(p.TargetFile || p.AbsolutePath || p.file_path || p.path || '') };
  if (name === 'grep_search') return { pattern: String(p.Query || p.query || ''), path: String(p.SearchPath || p.path || '') };
  return p;
}
function agyOnLine(s, o) {
  lastActivity = Date.now(); s.updated = Date.now();
  if (o.event === 'init' && o.conversation_id) { if (s.codexThread !== o.conversation_id) { s.codexThread = o.conversation_id; saveOpen(); } s.status = 'working'; broadcastList(); return; }
  if (o.event === 'step_update' && o.step_update) {
    const u = o.step_update, mid = 'gg-' + s.id + '-' + s.cxTurn + '-' + u.step_index;
    if (u.conversation_id && s.codexThread !== u.conversation_id) { s.codexThread = u.conversation_id; saveOpen(); }
    if (u.step_type === 'agent_response') {
      if (typeof u.text_delta === 'string') { const prev = s.ggText && s.ggText.idx === u.step_index ? s.ggText.t : ''; s.ggText = { idx: u.step_index, t: prev + u.text_delta }; }
      if (u.state === 'DONE' && s.ggText && s.ggText.idx === u.step_index) { const t = s.ggText.t.trim(); s.ggText = null; if (t) { s.cxLast = t; cxEmit(s, { type: 'assistant', message: { id: mid, role: 'assistant', model: 'google', content: [{ type: 'text', text: t }] } }); } }
      return;
    }
    if (u.step_type === 'tool') {
      const name = GG_TOOLS[u.tool_name] || u.tool_name || 'outil', info = u.tool_info || {};
      if (!s.cxTools.has(u.step_index)) { s.cxTools.add(u.step_index); cxEmit(s, { type: 'assistant', message: { id: mid + '-t', role: 'assistant', model: 'google', content: [{ type: 'tool_use', id: mid, name, input: ggToolInput(u.tool_name, info.parameters) }] } }); }
      if (u.state === 'DONE') cxEmit(s, trimEvent({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: mid, content: String(info.output !== undefined ? info.output : 'fait').slice(0, MAX_TOOL_RESULT), is_error: /exited with code [1-9]/.test(String(info.output || '')) }] } }));
    }
    return;
  }
  if (o.event === 'result' && o.result) {
    if (s.cxEnded) return; s.cxEnded = true;
    const r = o.result, err = r.status !== 'SUCCESS';
    if (!err && typeof consoGoogle === 'function') consoGoogle(s, s.ggPromptChars || 0, String(s.cxLast || '').length);
    cxFinish(s, err, err ? String(r.error || r.response || 'erreur Google') : '');
    const acc = ggGet(s.cxAccount); if (acc) ggUsage(acc, true).then(() => broadcastList()).catch(() => {});
  }
}
function agySend(s, text, images) {
  const want = /^[\w.-]{3,60}$/.test(s.model || '') && !/^codex$/i.test(s.model) ? s.model : 'gemini-4-neon-high';
  const acc = ((s.codexThread || s.cxPin) && s.cxAccount && ggGet(s.cxAccount)) || ggPick(want);
  if (!AGY || !acc || !ggConnected(acc)) { s.cxTurn = (s.cxTurn || 0) + 1; cxFinish(s, true, GG.list.some(x => ggConnected(x)) ? 'Aucun compte Google ne propose le modele ' + want + ' (compte non Pro, non eligible ou connexion expiree) : voir le panneau Comptes' : 'Aucun compte Google connecte : ajoute-en un dans le panneau Comptes'); return; }
  s.account = acc.alias; if (!s.codexThread) s.cxAccount = acc.alias;
  s.cxTurn = (s.cxTurn || 0) + 1; s.cxTools = new Set(); s.cxLast = ''; s.cxEnded = false; s.cxAborted = false; s.ggText = null;
  const model = want;
  s.ggPromptChars = String(text || '').length;
  const tmp = []; let prompt = text || 'Regarde les images jointes.';
  for (const im of images || []) { try { const f = path.join(os.tmpdir(), 'kloni-gg-' + crypto.randomBytes(5).toString('hex') + '.' + (im.type.split('/')[1] || 'png')); fs.writeFileSync(f, Buffer.from(im.data, 'base64')); tmp.push(f); prompt += '\n\n[Image jointe : ' + f + ']'; } catch (e) { /* image illisible */ } }
  const args = ['-p', prompt, '--model', model, '--output-format', 'stream-json', '--dangerously-skip-permissions'].concat(s.codexThread ? ['--conversation', s.codexThread] : []);
  log('google', s.id, s.cwd, model, (s.codexThread ? 'resume ' + s.codexThread : 'nouveau'), 'compte', acc.alias);
  const ggEnv = Object.assign({}, process.env, { HOME: ggHome(acc), USERPROFILE: ggHome(acc), NO_COLOR: '1' });
  if (typeof extOn === 'function' && extOn()) extAgyPrepare(ggHome(acc), s, ggEnv); // 06/12 : outils navigateur de l'extension KloniDesk Chrome (pont tools/chrome-mcp.js)
  const p = spawn(AGY, args, { cwd: s.cwd, windowsHide: true, detached: !IS_WIN, env: ggEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  s.proc = p; s.cxLive = p;
  const turn = s.cxTurn; let buf = '', errTail = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim() || s.cxTurn !== turn) continue; let o; try { o = JSON.parse(l); } catch (e) { continue; } agyOnLine(s, o); } });
  p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { errTail = (errTail + d).slice(-2000); });
  p.on('error', e => { if (s.proc === p) s.proc = null; if (s.cxTurn === turn && !s.cxEnded) { s.cxEnded = true; cxFinish(s, true, 'Lancement de agy impossible : ' + e.message); } });
  p.on('close', code => {
    if (buf.trim()) { try { agyOnLine(s, JSON.parse(buf)); } catch (e) { /* fin tronquee */ } buf = ''; }
    for (const f of tmp) { try { fs.unlinkSync(f); } catch (e) { /* deja parti */ } }
    if (s.proc === p) s.proc = null;
    if (s.cxLive === p) s.cxLive = null;
    if (s.cxTurn === turn && !s.cxEnded) { s.cxEnded = true; cxFinish(s, !s.cxAborted, s.cxAborted ? 'Interrompu.' : 'agy s’est arrete (code ' + code + ') ' + errTail.replace(/\s+/g, ' ').slice(-300), s.cxAborted); }
    if (s.cxTurn === turn) s.cxAborted = false;
    if (!s.cxLive && !s.proc && s.status !== 'working' && s.done && s.queue && s.queue.length && sessions.get(s.id) === s) { const m = s.queue.shift(); send(s, m.text, m.images); }
    broadcastList();
  });
}
