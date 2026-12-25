'use strict';
// ---------- Appli Android (KloniDesk natif, 17/11/2026) ----------
// Deux verrous, comme demande par l’auteur :
//  1. Cloudflare Access : l'appli presente un JETON DE SERVICE (CF-Access-Client-Id/Secret). Cloudflare le verifie et
//     joint son jeton signe, dont `common_name` = l'identifiant du jeton de service. On le reverifie ici (13-acces-cloudflare).
//  2. Compte Google : l'appli obtient un jeton d'identite Google (feuille native Android), le serveur le fait verifier par
//     Google (tokeninfo), exige la bonne audience (client web) et un e-mail autorise, puis rend un JETON D'APPAREIL.
//     Seule son empreinte SHA-256 est gardee (app-devices.json, 600) : revocable depuis Parametres.
// Ensuite chaque requete de l'appli porte `X-Kloni-App: <jeton d'appareil>` et vaut une page connectee.
const APP_FILE = path.join(DATA_DIR, 'app-devices.json');
const APP_SERVICE_ID = String(CONFIG.appServiceTokenId || '');          // « Client ID » du jeton de service Cloudflare
const APP_GOOGLE_AUD = [].concat(CONFIG.appGoogleAud || []).map(String); // client(s) OAuth WEB = audience des jetons Google
const GOOGLE_TOKENINFO = CONFIG.googleTokenInfo || 'https://oauth2.googleapis.com/tokeninfo';
let appDevices = [];
try { appDevices = JSON.parse(fs.readFileSync(APP_FILE, 'utf8')) || []; } catch (e) { appDevices = []; }
function saveAppDevices() { writeLater(APP_FILE, JSON.stringify(appDevices, null, 1), 0o600); } // 06/12 : sans bloquer (profil : 422 ms fige a chaque requete de l'appli)
const sha256 = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const APP_IDLE_DAYS = Math.max(1, Number(CONFIG.appIdleDays) || 30), APP_IDLE_MS = APP_IDLE_DAYS * 24 * 3600 * 1000;

// Jeton de service Cloudflare (verrou 1) : jeton Access deja verifie (signature, audience, date) par accessJwt
function appServiceOk(body) { return !!(APP_SERVICE_ID && body && body.common_name && body.common_name === APP_SERVICE_ID); }

// Jeton d'appareil (verrou 2) : rend l'appareil, ou null
function appDevice(req) {
  const t = String(req.headers['x-kloni-app'] || '');
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(t)) return null;
  const h = sha256(t);
  const d = appDevices.find(x => x.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(x.hash), Buffer.from(h)));
  if (!d) return null;
  // Expiration (audit 25/11) : un jeton d'appareil valait A VIE. Un appareil reste connecte tant qu'il sert (l'appli parle au serveur
  // plusieurs fois par jour) ; muet depuis APP_IDLE_DAYS jours (telephone perdu, vendu, appli retiree) = jeton retire, reconnexion Google.
  if (Date.now() - (d.seen || d.at || 0) > APP_IDLE_MS) { appDevices = appDevices.filter(x => x !== d); saveAppDevices(); log('appli : appareil expire (muet depuis ' + APP_IDLE_DAYS + ' j)', d.name); return null; }
  if (Date.now() - (d.seen || 0) > 60000) { d.seen = Date.now(); saveAppDevices(); }
  return d;
}

// Connexion : jeton d'identite Google -> verifie PAR GOOGLE -> jeton d'appareil
async function appLogin(req, res) {
  let b = {}; try { b = await readBody(req); } catch (e) { return json(res, 400, { error: 'corps illisible' }); }
  const idt = String(b.idToken || '');
  if (!APP_GOOGLE_AUD.length) return json(res, 503, { error: 'appli non configuree sur ce serveur (appGoogleAud)' });
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idt) || idt.length > 4096) return json(res, 400, { error: 'jeton Google invalide' });
  let info;
  try {
    const r = await fetch(GOOGLE_TOKENINFO + '?id_token=' + encodeURIComponent(idt), { signal: AbortSignal.timeout(10000) });
    info = await r.json();
    if (!r.ok) return json(res, 401, { error: 'Google refuse le jeton' });
  } catch (e) { return json(res, 502, { error: 'Google injoignable : ' + e.message }); }
  const email = String(info.email || '').toLowerCase();
  const okIss = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
  if (!okIss || !APP_GOOGLE_AUD.includes(String(info.aud)) || !(Number(info.exp) > Date.now() / 1000) || String(info.email_verified) !== 'true') {
    log('appli refus', 'aud', info.aud, 'iss', info.iss); return json(res, 401, { error: 'jeton Google refuse (audience ou date)' });
  }
  if (!ALLOWED.includes(email)) { log('appli refus compte'); return json(res, 403, { error: 'ce compte Google n’est pas autorise' }); }
  const tok = crypto.randomBytes(32).toString('base64url');
  const name = String(b.device || 'Android').replace(/[^\w .()+-]/g, '').slice(0, 60) || 'Android';
  appDevices.push({ id: crypto.randomBytes(6).toString('hex'), hash: sha256(tok), email, name, at: Date.now(), seen: Date.now() });
  saveAppDevices();
  log('appli connectee', name);
  return json(res, 200, { token: tok, email, name });
}
function appDevicesView() { return appDevices.map(d => ({ id: d.id, name: d.name, at: d.at, seen: d.seen, expires: (d.seen || d.at || 0) + APP_IDLE_MS })); }
function appDeviceRevoke(id) { const n = appDevices.length; appDevices = appDevices.filter(d => d.id !== id); saveAppDevices(); return n !== appDevices.length; }

// ---------- Mise a jour de l'appli DEPUIS l'appli (25/11, l’auteur : « un bouton en haut pour mettre a jour ; j'appuie, ca allume le
// debogage, ca fait l'atelier et ca installe, sans que j'aie a te le demander ») ----------
// La CI depose l'APK sur la branche `klonidesk-apk` avec VERSION (« <code> <nom> »). L'appli donne son code : plus petit = bouton.
// L'appui lance tools/phone-pose.sh sur CE serveur (debogage a distance, verrous d'installation leves par autorisation signee,
// installation, verrous reposes). Possible seulement la ou ces outils existent (serveur) ; une seule mise a jour a la fois.
const APP_UPD_LOG = path.join(DATA_DIR, 'app-update.log');
let appUpd = { at: 0, v: null }, appUpdState = { running: false, ok: null, endedAt: 0 };
// 03/12 (l’auteur : « le plus autonome possible ; si serveur doit s'y connecter, un petit message dans l'appli demande l'autorisation et ca le fait tout seul ») :
//  - une nouvelle version = notification Firebase « Autoriser la mise a jour ? » (kind:'update') ; l'appli la telecharge (/api/app/apk) et l'installe ELLE-MEME ;
//  - telephone arme (ATELIER, no_install_apps) : l'appli demande ici un jeton signe, ouvre la fenetre d'installation par diffusion locale (MAJ_OUVRIR), installe, la nouvelle version repose les verrous (MAJ_FERMER) ;
//  - garde-fous du jeton : appli connectee ET c'est LE telephone du tunnel (reglage adbPhone), version = la derniere publiee, mise a jour proposee a CET appareil depuis moins de 15 min, un jeton par minute, journal.
const appUpdAsked = new Map(), appTokAt = new Map();
let appPushedCode = 0; try { appPushedCode = Number(fs.readFileSync(path.join(DATA_DIR, 'app-update-pushed.txt'), 'utf8')) || 0; } catch (e) { /* jamais pousse */ }
// 06/12 (depot unique) : l'atelier (appli de blocage + jeton de mise a jour du telephone) est propre a l'auteur : dossier, coffre et nom de la
// route viennent de personal.json (« atelier »), valeurs neutres sinon. Les outils prives (scripts du telephone) sont cherches dans le dossier
// perso designe par config.json (personalDir), sinon a cote du code ; le depot qui porte la branche `klonidesk-apk` aussi (apkRepo).
const ATELIER = Object.assign({ dir: 'ATELIER', conf: '/var/conf/atelier', route: 'atelier' }, (typeof CONFIG !== 'undefined' && CONFIG.atelier) || {});
function appTool(name) { return personalFile(path.join('tools', name)) || path.join(__dirname, 'tools', name); }
function apkRepo() { return CONFIG.apkRepo || CONFIG.personalDir || path.join(__dirname, '..'); } // a l'appel seulement (les tests chargent ce module sans __dirname)
async function appAtelierToken(dev, b) {
  if (!dev) throw new Error('reserve a l\u2019appli');
  if (adbAllowedIds().length && !adbAllowed(dev.id)) throw new Error('appareil non autorise');
  // 25/12 : « Mettre a jour mes applis » (menu de l'appli) : meme fenetre, courte et refermee par le telephone, pour les mises a jour du Play Store.
  // Demande par un humain sur SON telephone autorise ; la liste des appareils autorises doit exister (jamais « tout le monde » ici).
  if (b.quoi === 'applis') { if (!adbAllowed(dev.id)) throw new Error('appareil non autorise'); }
  else {
    const L = await appLatest(); if (!L || Number(b.code) !== L.code) throw new Error('version inconnue');
    if (!(appUpdAsked.get(dev.id) > Date.now() - 15 * 60000)) throw new Error('aucune mise a jour proposee a cet appareil recemment');
  }
  const k = String(b.k || ''); if (!/^[A-Za-z0-9_+\/=.:-]{8,200}$/.test(k)) throw new Error('identifiant invalide');
  if (Date.now() - (appTokAt.get(dev.id) || 0) < 60000) throw new Error('trop rapproche : reessaie dans une minute');
  appTokAt.set(dev.id, Date.now());
  const pem = ATELIER.conf + '/liberation-privee.pem', php = path.join(DEV_ROOT, ATELIER.dir, 'tools', 'signer-jeton.php');
  if (!fs.existsSync(pem) || !fs.existsSync(php)) throw new Error('signature indisponible sur ce serveur');
  const grant = 'maj-' + new Date().toISOString().replace(/\D/g, '').slice(0, 12);
  const sig = await new Promise((ok, ko) => require('child_process').execFile('php', [php, 'RELEASE', k, grant, pem], { windowsHide: true, timeout: 15000 }, (e, out) => e ? ko(new Error('signature refusee')) : ok(String(out).trim())));
  if (!sig) throw new Error('signature vide');
  log('appli : jeton de mise a jour ' + ATELIER.dir + ' signe pour', dev.name, grant, b.quoi === 'applis' ? '(ses applis)' : '');
  return { g: grant, sig };
}
function appUpdTools() { return !IS_WIN && fs.existsSync(appTool('phone-pose.sh')) && fs.existsSync(path.join(HOME, 'bin', 'phone')) && fs.existsSync(path.join(DEV_ROOT, ATELIER.dir, 'tools', 'atelier.sh')); }
function appGit(args) { return new Promise(r => require('child_process').execFile('git', ['-C', apkRepo()].concat(args), { windowsHide: true, timeout: 30000 }, (e, out) => r(e ? null : String(out).trim()))); }
// 23/12 : l'appli n'attend plus le `git fetch` (jusqu'a 16 s mesurees) : derniere version connue tout de suite, verification derriere
async function appLatest() {
  if (Date.now() - appUpd.at < 5 * 60000) return appUpd.v;
  appUpd.at = Date.now();
  const job = appLatestLook();
  if (appUpd.v) { job.catch(() => {}); return appUpd.v; }
  return job;
}
async function appLatestLook() {
  await appGit(['fetch', '-q', 'origin', 'klonidesk-apk']);
  const m = /^(\d+)\s+(\S+)/.exec((await appGit(['show', 'origin/klonidesk-apk:VERSION'])) || '');
  appUpd.v = m ? { code: +m[1], name: m[2].slice(0, 20) } : null;
  // nouvelle version jamais annoncee : demande d'autorisation sur le telephone (notification Firebase), une seule fois par version
  if (appUpd.v && appUpd.v.code > appPushedCode && typeof fcmSend === 'function') { const c = appUpd.v.code; appPushedCode = c; try { fs.writeFileSync(path.join(DATA_DIR, 'app-update-pushed.txt'), String(c)); } catch (e) { /* disque */ } for (const d of appDevices) appUpdAsked.set(d.id, Date.now()); /* 12/12 : la notification VAUT proposition (avant : jeton refuse « aucune mise a jour proposee » => repli adb qui exige le Wi-Fi) */ fcmSend({ kind: 'update', code: String(c), name: appUpd.v.name, tag: 'kloni-update' }).then(n => log('appli : nouvelle version ' + appUpd.v.name + ' annoncee a ' + n + ' appareil(s)')); }
  return appUpd.v;
}
// 12/12 : verifier SEUL toutes les 10 min (avant : seulement quand une appli ouverte interrogeait => appli fermee = nouvelle version jamais annoncee)
if (typeof setInterval === 'function' && !process.env.KLONI_TEST) setTimeout(() => { appLatest().catch(() => {}); setInterval(() => appLatest().catch(() => {}), 10 * 60000).unref(); }, 60000).unref();
async function appUpdateView(code, dev) {
  const possible = appUpdTools(), L = await appLatest(); // 03/12 : la derniere version est connue MEME sans outils adb (mise a jour par l'appli elle-meme, /api/app/apk)
  let step = '';
  if (appUpdState.running || Date.now() - appUpdState.endedAt < 180000) { try { step = (fs.readFileSync(APP_UPD_LOG, 'utf8').replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').filter(x => x.trim()).pop() || '').trim().slice(0, 160); } catch (e) { /* pas encore de journal */ } }
  if (dev && L && Number(code) > 0 && L.code > Number(code)) appUpdAsked.set(dev.id, Date.now()); // cet appareil a VU qu'une mise a jour existe (condition du jeton)
  return { possible, self: !!L, latest: L, available: !!(L && Number(code) > 0 && L.code > Number(code)), running: appUpdState.running, ok: appUpdState.ok, step };
}
// 03/12 (l’auteur : « debrouille-toi, trouve une solution » apres le constat : un redemarrage du telephone fait perdre adb, donc la mise a jour a distance) :
// l'appli peut se mettre a jour ELLE-MEME sans adb. Le serveur sert ici l'APK de la branche `klonidesk-apk`, empreinte SHA-256 verifiee comme `phone update`.
let appApkCache = { code: 0, file: '', sha: '', size: 0 };
async function appApk() {
  const L = await appLatest(); if (!L) throw new Error('aucune version publiee');
  if (appApkCache.code === L.code && fs.existsSync(appApkCache.file)) return appApkCache;
  const buf = await new Promise((ok, ko) => require('child_process').execFile('git', ['-C', apkRepo(), 'show', 'origin/klonidesk-apk:klonidesk.apk'], { windowsHide: true, encoding: 'buffer', maxBuffer: 64 * 1048576, timeout: 60000 }, (e, out) => e ? ko(e) : ok(out)));
  const want = String((await appGit(['show', 'origin/klonidesk-apk:SHA256'])) || '').trim().split(/\s+/)[0], got = crypto.createHash('sha256').update(buf).digest('hex');
  if (!want || want !== got) throw new Error('empreinte differente : APK refuse');
  const dir = path.join(DATA_DIR, 'apk'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'klonidesk-' + L.code + '.apk'); fs.writeFileSync(file, buf);
  appApkCache = { code: L.code, file, sha: got, size: buf.length };
  return appApkCache;
}
function appUpdateStart() {
  if (!appUpdTools()) throw new Error('mise a jour a distance indisponible sur ce serveur');
  if (appUpdState.running) return { started: false, running: true };
  const out = fs.openSync(APP_UPD_LOG, 'w');
  const p = spawn('bash', [appTool('phone-pose.sh'), '--attendre', '2'], { windowsHide: true, detached: true, stdio: ['ignore', out, out], env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA_DIR }) });
  fs.closeSync(out);
  appUpdState = { running: true, ok: null, endedAt: 0 };
  p.on('exit', c => { appUpdState = { running: false, ok: c === 0, endedAt: Date.now() }; appUpd.at = 0; log('appli : mise a jour terminee, code', c); });
  p.on('error', e => { appUpdState = { running: false, ok: false, endedAt: Date.now() }; log('appli : mise a jour', e.message); });
  p.unref(); log('appli : mise a jour lancee');
  return { started: true };
}

// ---------- Flux de conversation ALLEGE pour l'appli ----------
// La page web recoit les evenements bruts de Claude Code (jusqu'a 1 Mo d'historique). L'appli recoit des elements
// deja prets a afficher (k = user | ai | tool | tres | note | perm | pdone | status | result | ...), une ligne chacun.
function appToolSum(name, inp) {
  inp = inp || {};
  let s = String(inp.description || inp.command || inp.file_path || inp.path || inp.pattern || inp.query || inp.url || inp.skill || inp.prompt || inp.subject || '');
  if ((name === 'Read' || name === 'Edit' || name === 'Write') && inp.file_path) s = inp.file_path;
  if ((name === 'Bash' || name === 'PowerShell') && inp.command) s = inp.description ? inp.description + ' — ' + inp.command : inp.command;
  return s.replace(/\s+/g, ' ').slice(0, 300);
}
// ---------- Images et fichiers dans la conversation de l'appli (24/11, l’auteur : « voir les images dans le chat et la
// previsualisation des fichiers comme sur PC ») : memes regles que la page (web/js/07 imgPaths, 36 FILE_RE). ----------
const APP_IMG_Q_RE = /[`"']((?:(?<![A-Za-z0-9])[A-Za-z]:[\\/]|\/)[^`"'\n<>|*?]+?\.(?:png|jpe?g|gif|webp))[`"']/gi;
const APP_IMG_RE = /(?:(?<![A-Za-z0-9])[A-Za-z]:[\\/]|(?<![\w.:\/])\/)[^\s"'`<>|*?()\[\]]+?\.(?:png|jpe?g|gif|webp)(?!\w)/gi;
function appImgPaths(text) {
  const out = []; const add = p => { p = p.replace(/\\\\/g, '\\'); if (/(?:^|[\\/])kloni-(?:gg|cx)-[0-9a-f]+\.|[\\/]\.user_uploaded[\\/]/i.test(p)) return; if (!out.some(x => x === p || x.includes(p))) out.push(p); };
  for (const m of String(text || '').matchAll(APP_IMG_Q_RE)) add(m[1]);
  for (const m of String(text || '').matchAll(APP_IMG_RE)) add(m[0]);
  return out.slice(0, 12);
}
// Images ENVOYEES dans un message (data: base64) : gardees en memoire (au plus 40 Mo) et servies par /api/app/uimg?h= ;
// l'element « user » ne porte que leurs adresses (le flux reste leger).
const appUImgs = new Map(); let appUImgBytes = 0;
function appUImgPut(src) {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/s.exec(String(src || '')); if (!m) return '';
  const h = crypto.createHash('sha1').update(m[2]).digest('hex').slice(0, 20);
  if (!appUImgs.has(h)) {
    const buf = Buffer.from(m[2], 'base64'); appUImgs.set(h, { type: m[1], buf }); appUImgBytes += buf.length;
    while (appUImgBytes > 40 * 1024 * 1024 && appUImgs.size > 1) { const [k, v] = appUImgs.entries().next().value; appUImgs.delete(k); appUImgBytes -= v.buf.length; }
  }
  return '/api/app/uimg?h=' + h;
}
function appUImgGet(h) { return appUImgs.get(String(h || '')) || null; }
function appShort(n) { n = String(n || '?'); return n.startsWith('mcp__') ? n.split('__').slice(1).join(' › ') : n; }
function appResText(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(x => x.type === 'text' ? x.text : '[' + x.type + ']').join('\n');
  return JSON.stringify(c);
}
function appPermTitle(r) {
  const n = r.tool_name || '?';
  if (n === 'Bash' || n === 'PowerShell') return 'Executer une commande';
  if (n === 'Write') return 'Creer / ecraser un fichier';
  if (n === 'Edit' || n === 'MultiEdit' || n === 'NotebookEdit') return 'Modifier un fichier';
  if (n === 'ExitPlanMode') return 'Valider le plan et passer a l’action';
  return 'Utiliser ' + appShort(r.display_name || n);
}
function appPermBody(r) {
  const i = r.input || {};
  if (r.tool_name === 'ExitPlanMode' && i.plan) return String(i.plan).slice(0, 20000);
  if (r.tool_name === 'Edit' && i.old_string != null) return (i.file_path || '') + '\n--- avant\n' + String(i.old_string).slice(0, 4000) + '\n+++ apres\n' + String(i.new_string || '').slice(0, 4000);
  if (r.tool_name === 'Write' && i.content != null) return (i.file_path || '') + '\n' + String(i.content).slice(0, 4000);
  if (i.command) return String(i.command).slice(0, 6000);
  return JSON.stringify(i, null, 1).slice(0, 6000);
}
// Un evenement brut -> 0..n elements de l'appli. `st` = etat de CETTE connexion (messages deja recus en direct...)
const APP_GOOGLE_START_ERR = /^(?:agy acp arrete \(code -1\)|relais injoignable\s*:)/i;
function appQuotaLimitText(value, error = false) {
  const text = String(value || "").trim().replace(/^(?:Codex|Erreur|Error)\s*:\s*/i, "");
  if (error && APP_GOOGLE_START_ERR.test(text)) return text.slice(0, 300);
  const credit = /^(?:your (?:workspace|account) is )?(?:out of credits|insufficient credits|credit balance is too low)\b/i;
  const limit = /^(?:\u26a0\ufe0f?\s*)?(?:you['\u2019]ve hit your (?:weekly |usage |session |5.hour )?limit|individual quota reached|quota reached|usage limit|rate.?limit|limit reached|resource_exhausted|capacity.?exhausted)(?:$|[ .\xb7,:(—-])/i;
  const failure = /out of credits|insufficient[_ ](?:credits|quota)|credit balance is too low|usage limit|rate.?limit|limit reached|weekly limit|quota|resource_exhausted|too many requests|\b429\b|exceeded.*limit|capacity.*exhausted/i;
  return ((error && failure.test(text)) || (text.length < 400 && (limit.test(text) || credit.test(text)))) ? text.slice(0, 300) : "";
}
function appItems(o, st) {
  const out = [];
  if (!o || typeof o !== 'object') return out;
  if (o.type === 'kloni') {
    switch (o.subtype) {
      case 'reset': st.quotaShown = false; st.quotaLimit = ''; out.push({ k: 'reset', info: o.info }); if (o.slash) out.push({ k: 'slash', list: o.slash }); break;
      case 'init': if (o.init) out.push({ k: 'slash', list: slashView({ cwd: o.init.cwd, init: o.init }) }); break; // 36-commandes-slash.js
      case 'replay_end': out.push({ k: 'replay_end', status: o.status, fin: o.fin || null }); break;
      case 'history_end': out.push({ k: 'sep' }); break;
      case 'more': out.push({ k: 'more' }); break;
      case 'user':
        if (/^\s*<task-notification>/.test(o.text || '')) {
          const g = k => ((String(o.text).match(new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>')) || [])[1] || '').trim();
          const tid = g('tool-use-id'), sum = g('summary'), st2 = g('status') || 'completed';
          if (tid) out.push({ k: 'agent', id: tid, sub: 'task_notification', status: st2, summary: sum.slice(0, 1000) });
          out.push({ k: 'note', text: 'Tache de fond terminee : ' + sum.slice(0, 300) }); break;
        }
        st.quotaShown = false; st.quotaLimit = ''; out.push({ k: 'user', text: String(o.text || '').slice(0, 20000), nimg: o.nimg || (o.images || []).length || 0, ts: o.ts ? Date.parse(o.ts) || 0 : 0, imgs: (o.images || []).map(appUImgPut).filter(Boolean).slice(0, 8), uuid: o.uuid || '' }); break; // heure d'envoi (23/11), vignettes (24/11)
      case 'user_uuid': if (o.uuid) out.push({ k: 'uuid', uuid: String(o.uuid) }); break; // uuid du dernier message envoye (retour en arriere, 12/12)
      // message d'une AUTRE session (23/11) : carte « en attente » puis « lu » (meme cle), comme la page
      case 'peer': out.push({ k: 'peer', key: String(o.key || ''), from: String(o.from || ''), text: String(o.text || '').slice(0, 6000), state: o.state === 'lu' ? 'lu' : 'attente', ts: o.ts ? Date.parse(o.ts) || 0 : 0 }); break;
      case 'perm': {
        const r = o.req || {}, i = r.input || {};
        const p = { k: 'perm', reqId: o.reqId, tool: r.tool_name || '', title: appPermTitle(r), desc: String(r.description || ''), body: appPermBody(r), always: Array.isArray(r.permission_suggestions) && r.permission_suggestions.length > 0 };
        if (r.tool_name === 'AskUserQuestion' && Array.isArray(i.questions)) p.questions = i.questions.map(q => ({ question: String(q.question || ''), multi: !!q.multiSelect, options: (q.options || []).map(x => ({ label: String(x.label || ''), description: String(x.description || '') })) }));
        out.push(p); break;
      }
      case 'perm_done': out.push({ k: 'pdone', reqId: o.reqId, decision: o.decision, answers: o.answers || null }); break;
      case 'notice': case 'raw': { const ql = o.subtype === 'notice' ? appQuotaLimitText(o.text) : ''; if (ql) st.quotaLimit = ql; out.push({ k: 'note', text: String(o.text || '').slice(0, 2000) }); break; }
      case 'quota': st.quotaShown = true; st.quotaLimit = ''; out.push({ k: 'quota', at: Number(o.at || 0), engine: String(o.engine || ''), account: String(o.account || ''), model: String(o.model || ''), msg: String(o.msg || '').slice(0, 400), recovered: !!o.recovered }); break;
      case 'quota_state': out.push({ k: 'quota_state', at: Number(o.at || 0), canceled: !!o.canceled, resumed: !!o.resumed, armed: !!o.armed, snoozed: !!o.snoozed }); break;
      case 'error_note': case 'error': out.push({ k: 'note', lvl: 'err', text: String(o.text || '').slice(0, 2000) }); break;
      case 'stderr': if (String(o.text || '').trim()) out.push({ k: 'note', lvl: 'warn', text: String(o.text).slice(0, 1000) }); break;
      case 'exit': out.push({ k: 'note', lvl: o.code ? 'warn' : '', text: 'Processus Claude termine (code ' + o.code + '). Le prochain message le relance.' }); out.push({ k: 'status', working: false }); break;
      case 'mode': out.push({ k: 'note', text: 'Mode : ' + o.mode }); break;
      case 'recap': out.push({ k: 'recap' }); break;
    }
    return out;
  }
  if (o.type === 'stream_event') {
    if (o.parent_tool_use_id) return out;
    const e = o.event || {}, who = st.ai || 'Claude';
    if (e.type === 'message_start') { st.cur = e.message && e.message.id; if (st.cur) st.streamed.add(st.cur); out.push({ k: 'status', working: true, text: who + ' écrit…' }); }
    else if (!st.cur) return out;
    else if (e.type === 'content_block_start' && e.content_block) {
      const cb = e.content_block;
      if (cb.type === 'tool_use') out.push({ k: 'tool', id: cb.id, name: appShort(cb.name), sum: '' }, { k: 'status', working: true, text: 'Outil : ' + appShort(cb.name) });
      else if (cb.type === 'thinking') out.push({ k: 'status', working: true, text: who + ' réfléchit…' });
    } else if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') out.push({ k: 'ai', key: st.cur + ':' + e.index, add: e.delta.text });
    return out;
  }
  if (o.type === 'assistant' && o.message) {
    if (o.parent_tool_use_id) {
      for (const c of (o.message.content || [])) {
        if (c.type === 'tool_use') out.push({ k: 'sub', parent: o.parent_tool_use_id, name: appShort(c.name), text: appShort(c.name) + '  ' + appToolSum(c.name, c.input) });
        else if (c.type === 'text' && c.text && c.text.trim()) out.push({ k: 'subtxt', parent: o.parent_tool_use_id, text: c.text.trim().slice(0, 2000) });
      }
      return out;
    }
    const live = st.streamed.has(o.message.id);
    (o.message.content || []).forEach((c, idx) => {
      if (c.type === 'text' && !live && c.text.trim()) out.push({ k: 'ai', key: o.message.id + ':' + idx + ':' + c.text.length, text: c.text });
      else if (c.type === 'tool_use') {
        const t = { k: 'tool', id: c.id, name: appShort(c.name), sum: appToolSum(c.name, c.input) };
        if (c.name === 'Agent' || c.name === 'Task' || c.name === 'subagent') {
          const inp = c.input || {};
          t.agent = true;
          t.atype = String(inp.subagent_type || inp.agent || inp.name || '').slice(0, 60);
          t.desc = String(inp.description || '').slice(0, 120);
          if (inp.prompt) t.prompt = String(inp.prompt).slice(0, 4000);
        }
        const im = appImgPaths(JSON.stringify(c.input || {})); if (im.length) t.imgs = im; // image lue / ecrite / capturee
        if (c.name === 'SendUserFile' && c.input && Array.isArray(c.input.files)) t.files = c.input.files.map(String).slice(0, 8); // fichier envoye
        out.push(t);
      }
    });
    return out;
  }
  if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
    if (o.parent_tool_use_id) {
      for (const b of o.message.content) if (b.type === 'tool_result') { const t = appResText(b.content); if (t.trim()) out.push({ k: 'subres', parent: o.parent_tool_use_id, err: !!b.is_error, text: t.slice(0, 1200) }); }
      return out;
    }
    for (const b of o.message.content) if (b.type === 'tool_result') { const t = appResText(b.content); const r = { k: 'tres', id: b.tool_use_id, err: !!b.is_error, out: t.slice(0, 1500), more: t.length > 1500 }; const im = b.is_error ? [] : appImgPaths(t); if (im.length) r.imgs = im; out.push(r); }
    return out;
  }
  if (o.type === 'system') {
    if (o.subtype === 'compact_boundary') out.push({ k: 'note', text: 'Conversation compactee.' });
    else if (o.subtype === 'api_retry') out.push({ k: 'status', working: true, text: 'Nouvel essai API (' + o.attempt + '/' + o.max_retries + ')…' });
    else if (/^task_(started|progress|notification|updated)$/.test(o.subtype || '') && (o.tool_use_id || o.task_id)) {
      out.push({
        k: 'agent', id: String(o.tool_use_id || o.task_id), sub: o.subtype,
        desc: String(o.description || '').slice(0, 120), atype: String(o.subagent_type || '').slice(0, 60),
        bg: !!(o.is_backgrounded || (o.patch && o.patch.is_backgrounded)),
        status: String(o.status || (o.patch && o.patch.status) || ''),
        tools: (o.usage && o.usage.tool_uses) || 0, ms: (o.usage && o.usage.duration_ms) || 0,
        last: o.last_tool_name ? appShort(o.last_tool_name) : '',
        summary: String(o.summary || '').slice(0, 1000),
        isAgent: !!(o.subagent_type || o.task_type === 'local_agent'),
      });
    }
    return out;
  }
  if (o.type === 'result') {
    if (o.terminal_reason === 'aborted_streaming') st.quotaLimit = '';
    else st.quotaLimit = appQuotaLimitText(o.result, o.is_error) || (!o.result && st.quotaLimit) || '';
    if (o.is_error && o.terminal_reason !== 'aborted_streaming') out.push({ k: 'note', lvl: 'err', text: 'Erreur : ' + String(o.result || o.subtype || '').slice(0, 500) });
    if (o.terminal_reason === 'aborted_streaming') out.push({ k: 'note', text: 'Interrompu.' });
    { const f = o.is_error ? { close: false, go: null } : finDeTour(o.result || ''); const g = f.go ? { send: f.go.send, label: f.go.label, store: !!f.go.store, ici: !!f.go.ici, amp: !!f.go.amp } : null; out.push({ k: 'result', canClose: f.close, askGo: f.go ? f.go.send : '', fin: { close: f.close, go: g ? { label: g.label, text: goText(g, !!(st.slash && st.slash.includes('goafond'))), store: g.store } : null, choices: o.is_error ? [] : replyChoices(o.result || '').filter(c => !g || c.toLowerCase() !== g.send.toLowerCase()) }, cost: o.total_cost_usd || 0 }); }
    out.push({ k: 'status', working: false });
    return out;
  }
  return out;
}
// SSE de l'appli : meme source que /api/events (historique + tampon + direct), elements allegés
// gz (22/12, reseau faible) : flux compresse par NOUS et decode par l'appli (pas de Content-Encoding : un intermediaire le retirerait ou le
// mettrait en tampon). peek : la conversation pour la garder sur le telephone, sans suivre le direct ni marquer la session comme lue.
// ⛔ gz=1 (applis 1.57.0 et 1.57.1) : leur lecteur gardait la fin du flux jusqu'aux ~8 Ko suivants (« réfléchit… » fige, reponse visible
// seulement apres le message suivant) -> compresse pour une copie (peek, qui se termine), JAMAIS pour le direct. gz=2 = lecteur corrige.
function appGz(q) { const g = q.get('gz'); return g === '2' || (g === '1' && q.get('peek') === '1'); }
async function appEvents(req, res, s, full, gz, peek) {
  // 23/12 : historique lu SANS arreter le serveur (jusqu'a 8 Mo), comme /api/events ; tout le reste se fait d'un trait ensuite
  let histEvs = [], gone = false; req.on('close', () => { gone = true; });
  if (s.hist) { try { histEvs = await readTranscriptAsync(s.hist.cwd, s.hist.id, s.hist.size, full ? 8 * 1024 * 1024 : 512 * 1024, s.hist.stop); } catch (e) { log('appli : historique illisible', s.id, e.message); } }
  if (gone) return;
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive', ...(gz ? { 'X-Kloni-Gz': '1' } : {}) });
  const z = gz ? zlib.createGzip({ level: 6 }) : null;
  if (z) { z.on('data', c => { try { res.write(c); } catch (e) { /* parti */ } }); z.on('end', () => { try { res.end(); } catch (e) { /* parti */ } }); z.on('error', () => { /* ferme */ }); }
  const out = t => { if (z) { z.write(t); z.flush(zlib.constants.Z_SYNC_FLUSH); } else res.write(t); };
  const fin = () => { if (z) z.end(); else res.end(); };
  const st = { streamed: new Set(), cur: null, ai: s.opencode ? 'OpenCode' : s.agy ? 'Google' : s.engine === 'codex' ? 'Codex' : 'Claude' };
  const put = o => { let c = ''; for (const it of appItems(o, st)) c += 'data: ' + JSON.stringify(it) + '\n\n'; return c; };
  const head = put({ type: 'kloni', subtype: 'reset', info: sessionInfo(s), slash: slashView(s) });
  const parts = [];
  if (s.hist) {
    for (const ev of histEvs) parts.push(put(ev));
    parts.push(put({ type: 'kloni', subtype: 'history_end' }));
  }
  for (const ev of s.buffer) parts.push(put(ev));
  // Ouverture RAPIDE (18/11) : mesure serveur = jusqu'a 4 Mo / 3 000 evenements a l'ouverture d'une longue session (historique +
  // tampon depuis le demarrage du serveur) -> plusieurs secondes de chargement sur le telephone. Sans « full », on n'envoie que
  // la FIN (~250 Ko) precedee de « Afficher le debut » (chat.loadAll() redemande avec full=1).
  let body = parts.join('');
  if (!full && body.length > 260000) {
    let n = 0, i = parts.length;
    while (i > 0 && n + parts[i - 1].length < 250000) n += parts[--i].length;
    body = put({ type: 'kloni', subtype: 'more' }) + parts.slice(i).join('');
  }
  st.slash = (s.init && s.init.slash) || [];
  const recQuota = (!st.quotaShown && st.quotaLimit) ? put({ type: 'kloni', subtype: 'quota', at: s.quotaAt || 0, engine: s.agy ? 'agy' : s.opencode ? 'opencode' : (s.engine || 'claude'), account: s.account || '', model: s.modelId || s.model || '', msg: st.quotaLimit, recovered: true }) : '';
  out(head + body + recQuota + put({ type: 'kloni', subtype: 'replay_end', status: s.status, fin: finView(s) }));
  if (peek) { fin(); return; }
  // le direct passe par le meme ensemble de clients que la page : on enveloppe write() pour traduire
  const w = { write: line => { try { const m = /^data: (.*)\n\n$/s.exec(line); if (!m) return; const c = put(JSON.parse(m[1])); if (c) out(c); } catch (e) { /* ligne non JSON */ } }, appClient: true, end: () => { try { fin(); } catch (e) { /* parti */ } } };
  s.clients.add(w);
  s.unread = false; broadcastList();
  const ping = setInterval(() => { try { out(': ping\n\n'); } catch (e) { /* parti */ } }, 20000);
  req.on('close', () => { clearInterval(ping); s.clients.delete(w); if (z) z.close(); });
}

// ---------- Etat du serveur pour la surveillance (projet-web, toutes les 10 min) ----------
// Code sur le disque different de celui qui tourne = relance en attente (les sessions travaillent) : depuis quand.
let pendingSince = 0;
function healthView() {
  const disk = serverVer(), pending = disk !== SERVER_VER;
  if (pending && !pendingSince) pendingSince = Date.now(); else if (!pending) pendingSince = 0;
  const all = [...sessions.values()];
  return { ok: true, server: SERVER_VER, disk, pendingSince, busy: all.filter(s => s.status === 'working' || s.status === 'waiting').length, sessions: all.length, uptime: Math.round(process.uptime()), fcm: fcmView(), adb: { connected: adbView().connected, since: adbView().since } };
}
