'use strict';
let reAumidAt = 0; // derniere pose de l'identite de fenetre (PC Windows)
// ---------- Serveur HTTP : toutes les routes (page, /web, /api/...) ----------
// Journal des ouvertures de flux SSE (19/11) : mesurer si les navigateurs se rebranchent apres une relance du serveur
// (flux mort sans fermeture derriere un intermediaire = aucune ligne pour ce navigateur apres la relance).
function sseLog(req, kind, id) { if (kind === 'list' && !req.headers['user-agent'] && /^(::ffff:)?127\.0\.0\.1$/.test(req.socket.remoteAddress || '')) return; /* 06/12 : outils locaux (restart-when-idle interroge chaque seconde) = 5 % du journal */ log('sse', kind, id, req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?', String(req.headers['user-agent'] || '').replace(/^Mozilla\/5\.0 /, '').slice(0, 40)); }
const newNonces = new Map(); // 06/12 : /api/new rejouable (nonce -> reponse, 2 min)
const server = http.createServer(async (req, res) => {
  // 03/12 : requete LENTE = journal (« requetes qui bloquent » : on sait enfin laquelle). Le flux SSE / WebSocket dure par nature : exclus.
  { const t0 = Date.now(), u0 = String(req.url || '').split('?')[0]; if (!/^\/api\/(events|list|voice\/events|ping|ext\/poll|app\/remote-(next|wait))/.test(u0) && !/^\/(web|icon)/.test(u0)) res.on('finish', () => { const ms = Date.now() - t0; if (ms >= 800) log('requete lente', req.method, u0, ms + ' ms'); }); }
  const host = req.headers.host || '';
  const okHost = hostAllowed(host);
  const origin = req.headers.origin;
  const okOrigin = !origin || origin === 'http://127.0.0.1:' + PORT || origin === 'http://localhost:' + PORT || (PUBLIC_HOST && origin === 'https://' + PUBLIC_HOST) || (CONFIG.lanBind && lanHostOk(origin.replace(/^https?:\/\//, '')))
    || (/^chrome-extension:\/\/[a-p]{32}$/.test(origin) && /^\/api\/ext\/(poll|reply|hello|models|mail-launch|sessions|lend)$/.test(String(req.url || '').split('?')[0])); // extension KloniDesk Chrome : sa propre cle (47-extension-chrome.js)
  if (!okHost || !okOrigin) { res.writeHead(403); res.end('refuse'); return; }
  const u = new URL(req.url, 'http://127.0.0.1');
  // Par le tunnel : si Cloudflare Access est configure (ex. pi6), on exige le jeton signe Cloudflare Access.
  // Sans Cloudflare Access (auto-hebergement open source), l'authentification repose sur X-Kloni-App (appairage QR/code) ou TOKEN.
  if (PUBLIC_HOST && host === PUBLIC_HOST && CF_ENABLED) {
    const jwt = await accessJwt(req), who = accessEmailOf(jwt);
    if (who) req.accessEmail = who;
    else if (appServiceOk(jwt)) req.appService = true; // appli Android : jeton de service Cloudflare (verrou 1 sur 2)
    else { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Connexion Cloudflare Access requise'); return; }
  }
  // La page elle-meme ne contient aucun secret : servie sans jeton (le jeton vit dans l'onglet, sessionStorage).
  // service worker (appli installable, notifications) : a la racine pour couvrir toute l'appli
  if (u.pathname === '/sw.js' && req.method === 'GET') { fs.readFile(path.join(WEB, 'sw.js'), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }); res.end(d); }); return; }
  if ((u.pathname === '/web/all.js' || u.pathname === '/web/all.css') && req.method === 'GET') { // page en 2 fichiers pre-compres (12-page-et-versions.js)
    let bd; try { bd = await pageBundle(); } catch (e) { res.writeHead(500); res.end(); log('bundle', e.message); return; }
    const isJs = u.pathname.endsWith('.js'), fresh = u.searchParams.get('v') === bd.ver;
    sendComp(req, res, 200, { 'Content-Type': isJs ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8', 'Cache-Control': fresh ? 'private, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' }, isJs ? bd.js : bd.css);
    return;
  }
  if (u.pathname.startsWith('/web/mod/') && req.method === 'GET') { // modules charges a la demande (09/12)
    const mm = /^\/web\/mod\/([a-z0-9-]+)\.(js|css)$/.exec(u.pathname);
    if (!mm) { res.writeHead(404); res.end(); return; }
    let bd; try { bd = await pageBundle(); } catch (e) { res.writeHead(500); res.end(); log('bundle', e.message); return; }
    const mod = bd.mods && bd.mods[mm[1]], item = mod && mod[mm[2]];
    if (!item) { res.writeHead(404); res.end(); return; }
    const fresh = u.searchParams.get('v') === bd.ver;
    sendComp(req, res, 200, { 'Content-Type': mm[2] === 'js' ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8', 'Cache-Control': fresh ? 'private, max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' }, item);
    return;
  }
  if (u.pathname.startsWith('/web/') && req.method === 'GET') {
    const rel = decodeURIComponent(u.pathname.slice(5));
    const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };
    const f = path.join(WEB, rel), type = TYPES[path.extname(f)];
    // css, js et les traductions de l'interface (i18n/<langue>.json), rien d'autre
    if (!type || !(/^(css|js)\/[\w.-]+\.(css|js)$/.test(rel) || /^i18n\/[a-z]{2}\.json$/.test(rel)) || !f.startsWith(WEB + path.sep)) { res.writeHead(404); res.end(); return; }
    fs.readFile(f, (e, data) => { if (e) { res.writeHead(404); res.end(); return; } sendRawComp(req, res, 200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }, data, 1024); });
    return;
  }
  if (u.pathname === '/fonts/noto-flags.woff2' && req.method === 'GET') {
    try { res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'max-age=2592000' }); res.end(fs.readFileSync(path.join(__dirname, 'fonts', 'noto-flags.woff2'))); } catch (e) { res.writeHead(404); res.end(); }
    return;
  }
  // Appli installable (PWA) : par le tunnel = « KloniDesk Cloud », icone bleue a nuage, identite Windows a part
  const cloud = !!(PUBLIC_HOST && host === PUBLIC_HOST);
  if (u.pathname === '/manifest.webmanifest' && req.method === 'GET') {
    const name = cloud ? 'KloniDesk Cloud' : 'KloniDesk', ic = cloud ? 'cloud-' : '';
    res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ id: cloud ? '/?app=cloud' : '/?app=local', name, short_name: name, start_url: '/', scope: '/', display: 'standalone',
      background_color: '#f4efe9', theme_color: cloud ? '#3b5bdb' : '#c4603f',
      icons: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icon.png', sizes: '256x256', type: 'image/png', purpose: 'any' }] }));
    return;
  }
  if (u.pathname === '/icon-512.png' && req.method === 'GET') {
    try { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); res.end(fs.readFileSync(path.join(__dirname, cloud ? 'klonidesk-cloud-512.png' : 'klonidesk-1024.png'))); } catch (e) { res.writeHead(404); res.end(); }
    return;
  }
  if (u.pathname === '/icon.png' && req.method === 'GET' && cloud) {
    try { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); res.end(fs.readFileSync(path.join(__dirname, 'klonidesk-cloud-256.png'))); } catch (e) { res.writeHead(404); res.end(); }
    return;
  }
  if (u.pathname === '/icon.png' && req.method === 'GET') {
    try { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); res.end(fs.readFileSync(path.join(__dirname, 'klonidesk-256.png'))); } catch (e) { res.writeHead(404); res.end(); }
    return;
  }
  // Par le tunnel (desk.example.com) : Cloudflare Access a deja verifie le compte Google et ajoute cet en-tete.
  // Seuls le tunnel et les comptes locaux joignent 127.0.0.1 (et un compte local lit deja server.json) : on donne le jeton.
  if (req.accessEmail && u.pathname === '/' && req.method === 'GET' && !u.searchParams.get('t')) {
    res.writeHead(302, { Location: '/?t=' + TOKEN, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(); return;
  }
  if (u.pathname === '/' && req.method === 'GET') {
    // PC Windows : Chrome remet SON identite a la fenetre --app quand la page se recharge (relance du serveur, bouton
    // rouge) => la fenetre retombait sous l'icone de Chrome (17/11). On repose ShowF.KloniDesk a chaque chargement.
    if (IS_WIN && !req.accessEmail && Date.now() - (reAumidAt || 0) > 15000) {
      reAumidAt = Date.now();
      const ps = path.join(__dirname, 'tools', 'aumid.ps1');
      if (fs.existsSync(ps)) spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps, '-Apply', '-WaitSec', '8'], { stdio: 'ignore', windowsHide: true }).unref();
    }
    const nonce = crypto.randomBytes(16).toString('base64');
    const html0 = fs.readFileSync(PAGE, 'utf8'), html1 = u.searchParams.get('bundle') === '0' ? stripLazyTags(html0) : bundleHtml(html0);
    const html = (cloud && CF_ENABLED) ? html1.replace('<html', '<html data-cf="1"') : html1;
    const ver = pageVer();
    // langue de depart de l'interface : reglage uiLang ou « auto » = celle du navigateur (web/js/00-i18n.js)
    const uiLang = /^(fr|en|he|es|de|it|pt|nl|ru|ar|zh|ja|ko|tr|auto)$/.test(String(CONFIG.uiLang || '')) ? CONFIG.uiLang : 'auto';
    const outHtml = html.replace(/<script(?=[ >])/g, '<script nonce="' + nonce + '"').replace(/__PAGE_VER__/g, ver).replace(/__UI_LANG__/g, uiLang);
    sendRawComp(req, res, 200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      // Seul NOTRE script (nonce) s'execute : un attribut onmouseover glisse dans une reponse ne s'executerait pas.
      'Content-Security-Policy': "default-src 'self'; script-src 'nonce-" + nonce + "'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; frame-src 'self' https: http://127.0.0.1:* http://localhost:*; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
      'X-Frame-Options': 'SAMEORIGIN', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    }, Buffer.from(outHtml), 1024);
    return;
  }
  // Appli Android : connexion Google (verrou 2) OU appairage QR/code a usage unique (open source sans Google/Cloudflare)
  if (u.pathname === '/api/app/login' && req.method === 'POST' && !req.accessEmail) { try { await appLogin(req, res); } catch (e) { json(res, 500, { error: e.message }); } return; }
  if (u.pathname === '/api/app/pair-claim' && req.method === 'POST') { try { await appPairClaim(req, res); } catch (e) { json(res, 500, { error: e.message }); } return; }
  // Saisie d'un secret : le pinentry de gpg-agent (tools/pinentry-kloni) parle ici, avec son jeton LOCAL (30-saisie-secrete.js)
  if (u.pathname.startsWith('/api/pin/') && req.headers['x-kloni-pin']) { try { await pinHelper(req, res, u, readBody); } catch (e) { if (!res.headersSent) json(res, 500, { error: e.message }); } return; }
  // Commande a autoriser : tools/commande-kloni demande ici avec le jeton LOCAL ; rien ne tourne sans le clic de l’auteur (39-commande-autorisee.js)
  if (u.pathname.startsWith('/api/cmdok/') && req.headers['x-kloni-pin']) { try { await cmdHelper(req, res, u, readBody); } catch (e) { if (!res.headersSent) json(res, 500, { error: e.message }); } return; }
  // Extension KloniDesk Chrome (cle de navigateur) et serveur MCP des sessions (local, cle de session) : 47-extension-chrome.js
  if (typeof extRoute === 'function' && u.pathname.startsWith('/api/ext/') && req.headers['x-kloni-ext']) { try { if (await extRoute(req, res, u)) return; } catch (e) { if (!res.headersSent) json(res, 500, { error: e.message }); return; } }
  if (typeof extMcpRoute === 'function' && (u.pathname.startsWith('/mcp/') || u.pathname.startsWith('/mcp-agents/'))) { try { if (await extMcpRoute(req, res, u)) return; } catch (e) { if (!res.headersSent) json(res, 500, { error: e.message }); return; } }
  let appDev = null;
  // Surveillance (cron d'projet-web) : etat du serveur avec le seul jeton de service Cloudflare, sans appareil
  if (u.pathname === '/api/health' && req.appService && !req.headers['x-kloni-app']) return json(res, 200, healthView());
  if (req.headers['x-kloni-app'] || req.appService) {
    appDev = appDevice(req);
    if (!appDev) return json(res, 401, { error: 'appareil inconnu : reconnectez-vous', relogin: true });
    req.accessEmail = req.accessEmail || appDev.email;
  } else {
    const tok = req.headers['x-kloni-token'] || u.searchParams.get('t');
    if (!tokEq(tok, TOKEN)) { res.writeHead(403); res.end('jeton invalide'); return; }
  }
  lastActivity = Date.now();
  req._authOk = true; // 62-journal-erreurs.js : au-dela d'ici, toute reponse d'erreur est journalisee
  try {
    if (u.pathname === '/api/errlog' && req.method === 'POST') return json(res, 200, { ok: true, n: errIncoming(await readBody(req)) }); // 22/12 : erreurs vues sur la page ou l'appli
    if (u.pathname.startsWith('/api/app/remote') && typeof remoteRoute === 'function' && await remoteRoute(req, res, u, appDev)) return; // 54-pilotage-appli.js
    if (u.pathname === '/api/ping') return json(res, 200, { ok: true, pid: process.pid });
    if (u.pathname === '/api/reglages/get') return json(res, 200, reglagesGet(u.searchParams.get('engine') || ''));
    if (u.pathname === '/api/maj') return json(res, 200, await newsFeed()); // 12/12 : mises a jour de tous les programmes, avec « lu »
    if (u.pathname === '/api/health') return json(res, 200, healthView());
    // Bouton « Recharger » : la page compare sa version a celle du disque ; le serveur compare le code qui tourne au disque
    if (u.pathname === '/api/version') return json(res, 200, { page: pageVer(), server: SERVER_VER, serverDisk: serverVer(), pid: process.pid });
    if (u.pathname === '/api/reload-server' && req.method === 'POST') {
      let b = {}; try { b = await readBody(req); } catch (e) { /* corps vide */ }
      const cancelFile = path.join(DATA_DIR, 'restart.cancel');
      if (b && b.cancel) {
        try { fs.writeFileSync(cancelFile, String(Date.now())); } catch (e) { /* disque */ }
        if (global._kloniReloadProcs) {
          for (const p of global._kloniReloadProcs) { try { killTree(p); } catch (e) { /* deja parti */ } }
          global._kloniReloadProcs.clear();
        }
        return json(res, 200, { ok: true, cancelled: true });
      }
      try { fs.unlinkSync(cancelFile); } catch (e) { /* absent */ }
      // relais : les sessions Claude et Google (agy acp) passent la relance sans coupure ; seul un tour Codex direct (ou sans relais) la retient
      const busy = [...sessions.values()].filter(s => s.status === 'working' && ((s.engine === 'codex' && !s.agy && !s.opencode) || !relayOn())).length;
      // force : relance TOUT DE SUITE (2e clic sur le bouton) ; sinon on attend que les sessions aient fini leur tour
      const child = spawn(process.execPath, [path.join(__dirname, 'tools', 'restart-when-idle.js')], { detached: true, stdio: 'ignore', windowsHide: true, env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA_DIR, KLONIDESK_FROM_SERVER: '1' }, (b && b.force) || !busy ? { KLONIDESK_FORCE: '1' } : {}) });
      child.unref();
      (global._kloniReloadProcs = global._kloniReloadProcs || new Set()).add(child);
      child.once('exit', () => { if (global._kloniReloadProcs) global._kloniReloadProcs.delete(child); });
      return json(res, 200, { ok: true, busy, pid: process.pid, server: SERVER_VER });
    }
    if (u.pathname === '/api/login-state') return json(res, 200, loginState()); // 37-connexion-obligatoire.js
    if (u.pathname.startsWith('/api/ext/') && typeof extPageRoute === 'function') return await extPageRoute(req, res, u); // liaison de l'extension KloniDesk Chrome
    if (u.pathname === '/api/meta') return json(res, 200, { claudeToken: CONFIG.claudeToken === true, presetMode: PRESET_MODE, server: SERVER_NAME, peers: PEERS, machines: CONFIG.machines || [], hostMachine: IS_WIN ? HOST_NAME.toUpperCase() : '', cloudUrl: String(CONFIG.cloudUrl || ''), superchrome: !!SC_BIN, mails: !!MAIL_API, userName: USER_NAME, repos: listRepos(), defaultCwd: DEFAULT_CWD, claude: CLAUDE, presets: wtPresets().map(p => ({ id: p.id, name: p.name, model: p.model, mode: p.mode, cwd: p.cwd, multi: p.multi })), google: typeof ggReady === 'function' && ggReady(), opencode: typeof ocReady === 'function' && ocReady(), opencodeModels: typeof ocModels === 'function' ? ocModels() : [], codex: !!CODEX, codexModels: CODEX ? cxModels() : [], codexDefault: CODEX ? cxDefaultModel() : '', models: wtModels(), actions: readActions() });
    if (u.pathname === '/api/sc/tabs') { const t = await scTabs(); return json(res, 200, t ? { up: true, tabs: t.map(x => ({ id: x.id, url: x.url, title: x.title })) } : { up: false, tabs: [] }); }
    if (u.pathname === '/api/sc/stream') { await scStream(req, res, u.searchParams.get('tab'), Number(u.searchParams.get('w')), Number(u.searchParams.get('h')), Number(u.searchParams.get('pw')), Number(u.searchParams.get('ph')), Number(u.searchParams.get('q'))); return; }
    if (u.pathname === '/api/sc/shot') {
      try {
        const r = await scCall(u.searchParams.get('tab'), [['Page.captureScreenshot', { format: 'jpeg', quality: 70 }]]);
        const d = r.out[0].result && r.out[0].result.data;
        if (!d) throw new Error('capture vide');
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(Buffer.from(d, 'base64'));
      } catch (e) { res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(e.message); }
      return;
    }
    if (u.pathname === '/api/app/me') return json(res, 200, appDev ? { email: appDev.email, name: appDev.name, server: SERVER_VER, host: SERVER_NAME, peers: PEERS } : { error: 'pas une appli' });
    if (u.pathname === '/api/app/uimg') { const im = appUImgGet(u.searchParams.get('h')); if (!im) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': im.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }); res.end(im.buf); return; } // 19-appli-android.js
    if (u.pathname === '/api/app/events') { const s = sessions.get(u.searchParams.get('id')); if (!s) return json(res, 404, { error: 'session inconnue' }); appEvents(req, res, s, u.searchParams.get('full') === '1', appGz(u.searchParams), u.searchParams.get('peek') === '1'); return; }
    if (u.pathname === '/api/app/update' && req.method === 'GET') return json(res, 200, await appUpdateView(u.searchParams.get('code'), appDev));
    if (u.pathname === '/api/app/apk' && req.method === 'GET') { // l'appli telecharge SA mise a jour (SelfUpdate.kt)
      let a; try { a = await appApk(); } catch (e) { return json(res, 503, { error: String(e.message || e).slice(0, 160) }); }
      res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': a.size, 'X-Apk-Sha256': a.sha, 'X-Apk-Code': String(a.code), 'Content-Disposition': 'attachment; filename="klonidesk-' + a.code + '.apk"', 'Cache-Control': 'no-store' });
      fs.createReadStream(a.file).pipe(res); return;
    }
    if (u.pathname === '/api/app/devices' && req.method === 'GET') return json(res, 200, appDevicesView());
    if (u.pathname === '/api/app/pair-create' && req.method === 'POST') {
      let b = {}; try { b = await readBody(req); } catch (e) { /* vide */ }
      return json(res, 200, appPairCreate(req, b));
    }
    if (u.pathname === '/api/machines' && req.method === 'GET' && typeof bridgeMachinesView === 'function') return json(res, 200, bridgeMachinesView());
    if (u.pathname.startsWith('/api/m/') && typeof bridgeProxyHttp === 'function') {
      const mm = /^\/api\/m\/([0-9a-f]{8,24})(\/api\/.*)$/.exec(u.pathname);
      if (!mm) return json(res, 404, { error: 'machine invalide' });
      return await bridgeProxyHttp(req, res, mm[1], mm[2] + u.search);
    }
    if (u.pathname === '/api/bridge/connect' && req.method === 'POST' && typeof bridgeClientPair === 'function') {
      let b = {}; try { b = await readBody(req); } catch (e) { return json(res, 400, { error: 'corps illisible' }); }
      try { return json(res, 200, { ok: true, bridge: await bridgeClientPair(b.url, b.code, b.name, b.cfClientId, b.cfClientSecret) }); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (u.pathname === '/api/bridge/disconnect' && req.method === 'POST' && typeof bridgeClientStop === 'function') {
      bridgeCfg = null; bridgeSaveCfg(); bridgeClientStop();
      return json(res, 200, { ok: true, bridge: bridgeClientView() });
    }
    if (u.pathname === '/api/push/key') return json(res, 200, { key: vapid().pub, subs: pushSubs.length });
    if (u.pathname === '/api/agents') { const s = sessions.get(u.searchParams.get('id')); if (!s) return json(res, 404, { error: 'session inconnue' }); const k = u.searchParams.get('agent'); return json(res, 200, k ? { detail: agDetail(s, k, 10) } : { agents: agList(s) }); }
    if (u.pathname === '/api/recap') { const s = sessions.get(u.searchParams.get('id')); return s ? json(res, 200, recapGet(s)) : json(res, 404, { error: 'session inconnue' }); }
    if (u.pathname === '/api/findpath') return json(res, 200, { paths: findDir(String(u.searchParams.get('name') || '')) });
    if (u.pathname === '/api/settings' && req.method === 'GET') return json(res, 200, settingsView());
    if (u.pathname === '/api/claude-update' && req.method === 'GET') return json(res, 200, CCU); // 47-maj-claude-code.js
    if (u.pathname === '/api/updates' && req.method === 'GET') { // 48-mises-a-jour.js
      const jid = u.searchParams.get('job');
      if (jid) return json(res, 200, updJobView(jid));
      return json(res, 200, await updView(u.searchParams.get('fresh') === '1'));
    }
    if (u.pathname === '/api/order' && req.method === 'GET') return json(res, 200, orderView()); // ordre des sessions partage (31-ordre-sessions.js)
    if (u.pathname === '/api/pin/pending') return json(res, 200, pinPage(u, {})); // fenetre de saisie de la page (30-saisie-secrete.js)
    if (u.pathname === '/api/cmdok/pending') return json(res, 200, cmdPage(u, {})); // carte « Commande a autoriser » (39-commande-autorisee.js)
    if (u.pathname === '/api/taches' && req.method === 'GET') return json(res, 200, { ok: true, tasks: tasksList(), now: Date.now() }); // 35-taches-planifiees.js
    if (u.pathname === '/api/mails') { try { return json(res, 200, Object.assign({ ok: true }, await mailsList(u.searchParams.get('n'), u.searchParams.get('label'), u.searchParams.get('fresh') === '1', u.searchParams.get('q'), u.searchParams.get('account')))); } catch (e) { return json(res, 502, { error: e.message }); } } // 29-mails.js
    if (u.pathname === '/api/mail/boxes') { return json(res, 200, { ok: true, boxes: mailBoxesView() }); }
    if (u.pathname === '/api/mail') { try { const fr = u.searchParams.get('fresh') === '1', ac = u.searchParams.get('account'), only = u.searchParams.get('only') || '', mid = u.searchParams.get('m') || '', noImg = u.searchParams.get('noimg') === '1'; return json(res, 200, Object.assign({ ok: true }, u.searchParams.get('html') === '1' ? await mailThreadHtml(u.searchParams.get('id'), fr, ac, { only, mid, noImg }) : await mailThread(u.searchParams.get('id'), fr, ac))); } catch (e) { return json(res, 502, { error: e.message }); } }
    if (u.pathname === '/api/mail/copy') { try { return json(res, 200, Object.assign({ ok: true }, await mailCopy(u.searchParams.get('id'), u.searchParams.get('m'), u.searchParams.get('account')))); } catch (e) { return json(res, 502, { error: e.message }); } }
    if (u.pathname === '/api/mail/att') { try { return json(res, 200, Object.assign({ ok: true }, await mailAttachments(u.searchParams.get('id'), u.searchParams.get('m'), u.searchParams.get('account')))); } catch (e) { return json(res, 502, { error: e.message }); } }
    if (u.pathname === '/api/fleet') { try { return json(res, 200, await fleetView(u.searchParams.get('fresh') === '1')); } catch (e) { return json(res, 502, { error: e.message }); } } // 58-serveurs-sante.js
    if (u.pathname === '/api/quota-share') return json(res, 200, quotaShare());
    if (u.pathname === '/api/conso-days') return json(res, 200, consoDays(Number(u.searchParams.get('n')) || 14));
    if (u.pathname === '/api/quick-usage') return json(res, 200, quickUsageLoad());
    if (u.pathname === '/api/mem') return json(res, 200, memView());
    if (u.pathname === '/api/mem/procs') return json(res, 200, await memProcs());
    if (u.pathname === '/api/mem/hogs') return json(res, 200, { hogs: await memHogs() });
    if (u.pathname === '/api/adb/debug' && req.method === 'POST') { // allume/eteint le debogage du telephone a la demande (28-adb-relais.js)
      let b = {}; try { b = await readBody(req); } catch (e) { /* corps vide */ }
      const sent = adbDebug(b.on !== false && b.on !== 0 && b.on !== 'off', b.minutes, b.id);
      return json(res, sent ? 200 : 409, sent ? { ok: true, on: b.on !== false && b.on !== 0 && b.on !== 'off' } : { ok: false, error: 'le telephone n est pas relie au serveur (appli ouverte ? reseau ?)' });
    }
    if (u.pathname === '/api/sante') { if (process.env.KLONIDESK_HEALTH_TEST && u.searchParams.get('test_adb')) { for (let i = 0; i < Number(u.searchParams.get('test_adb')); i++) healthAdbOpen(); healthCheck(); } return json(res, 200, santeView()); } // 40-gardien-sante.js (test_adb : seulement sous test)
    if (u.pathname === '/api/phone/shot') { // ecran du telephone (43-ecran-telephone.js)
      const why = phOk(); if (why) return json(res, 409, { error: why });
      try { const jpg = await phShot(Math.max(240, Math.min(1080, Number(u.searchParams.get('w')) || 540))); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(jpg); }
      catch (e) { json(res, 503, { error: e.message }); }
      return;
    }
    if (u.pathname === '/api/adb') return json(res, 200, adbView()); // ADB a distance (28-adb-relais.js)
    if (u.pathname === '/api/costs-kind') return json(res, 200, await costsByKind()); // 24-couts-par-type.js // garde memoire (22-garde-memoire.js)
    if (u.pathname === '/api/codex-usage') return json(res, 200, await cxView(true));
    if (u.pathname === '/api/accounts') return json(res, 200, await accountsView());
    if (u.pathname === '/api/account/gg-login') { const L = ggLogins.get(u.searchParams.get('alias')); return json(res, 200, L ? { done: L.done, ok: L.ok, tail: L.done && !L.ok ? L.out.slice(-300) : '' } : { none: true }); } // 44-comptes-google.js
    if (u.pathname === '/api/account/cx-login') {
      const alias = u.searchParams.get('alias') || '';
      const L = cxLogins.get(alias);
      const a = cxGet(alias);
      if (L && !L.done && a && cxLoginReady(a, L)) {
        cxFinishLogin(a, L);
        setTimeout(() => { try { killTree(L.p); } catch (e) { /* fini */ } }, 500);
      }
      if (!L) {
        if (a && cxAuth(a) && ((cxAuth(a).tokens && cxAuth(a).tokens.access_token) || cxAuth(a).OPENAI_API_KEY)) {
          if (a.pending) cxFinishLogin(a, null);
          return json(res, 200, { done: true, ok: true });
        }
        return json(res, 200, { none: true, done: true, ok: false, tail: 'Connexion interrompue (serveur relancé). Cliquez sur Annuler puis réessayez.' });
      }
      return json(res, 200, { url: L.url, code: L.code, done: L.done, ok: L.ok, tail: L.done && !L.ok ? L.out.slice(-400) : '' });
    }
    if (u.pathname === '/api/account/login') {
      const L = logins.get(u.searchParams.get('alias'));
      return json(res, 200, L ? { url: L.url, done: L.done, ok: L.ok, tail: L.done && !L.ok ? L.out.replace(ANSI_RE, '').slice(-400) : '' } : { none: true });
    }
    if (u.pathname === '/api/dirs') return json(res, 200, dirList(u.searchParams.get('p'))); // dossier de depart (11-sessions-du-terminal.js)
    if (u.pathname === '/api/history') return json(res, 200, await listHistoryAsync(u.searchParams.get('cwd') || DEFAULT_CWD, u.searchParams.get('limit')));
    if (u.pathname === '/api/search') return json(res, 200, await searchAll(u.searchParams.get('q')));
    if (u.pathname === '/api/archive') { const a = await archiveGet(u.searchParams.get('id')); return json(res, a ? 200 : 404, a || { error: 'resume introuvable' }); }
    if (u.pathname === '/api/live') return json(res, 200, await listLiveAsync()); // 06/12 : lecture en arriere-plan (11-sessions-du-terminal.js)
    if (u.pathname === '/api/clok/sessions') return json(res, 200, await clokListAsync(u.searchParams.get('fresh') === '1')); // 59-clok-live.js
    if (u.pathname === '/api/clok/amp') return json(res, 200, await clokAmpListAsync(u.searchParams.get('fresh') === '1')); // 59-clok-live.js
    if (u.pathname === '/api/clok/costs') return json(res, 200, await clokCostsAsync(u.searchParams.get('force') === '1')); // 59-clok-live.js
    if (u.pathname === '/api/changes') {
      const s = sessions.get(u.searchParams.get('id'));
      if (!s) return json(res, 404, { error: 'session inconnue' });
      return json(res, 200, await sessionChanges(s));
    }
    if (u.pathname === '/api/share') { // page en lecture seule, secrets masques (42-partage-lecture.js)
      const s = sessions.get(u.searchParams.get('id'));
      if (!s || !s.claudeSession) return json(res, 404, { error: 'session inconnue ou vide' });
      const html = await shareHtml(s), name = (s.title || 'session').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'session';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': "attachment; filename=\"session.html\"; filename*=UTF-8''" + encodeURIComponent(name + ' (lecture seule).html') });
      res.end(html); return;
    }
    if (u.pathname === '/api/session-text') { // texte de la conversation sans les actions (bouton « Copier le texte », 23/11)
      const s = sessions.get(u.searchParams.get('id'));
      if (!s) return json(res, 404, { error: 'session inconnue' });
      const onlyId = u.searchParams.get('only') === 'id';
      const bufText = () => {
        const out = [];
        for (const ev of (s.buffer || [])) {
          if (ev.type === 'kloni' && ev.subtype === 'user' && ev.text) out.push('--- Moi :\n' + String(ev.text).trim());
          else if (ev.type === 'assistant' && !ev.parent_tool_use_id && ev.message && Array.isArray(ev.message.content)) {
            const t = ev.message.content.filter(b => b && b.type === 'text').map(b => b.text || '').join('\n\n').trim();
            if (t) out.push('--- Assistant :\n' + t);
          }
        }
        return out.join('\n\n');
      };
      if (s.engine === 'codex') { // Codex / Google (agy) / OpenCode : journal propre, pas de fichier Claude
        const cfile = path.join(CX_LOG, s.id + '.jsonl');
        let text = '';
        if (!onlyId) text = fs.existsSync(cfile) ? await codexConversationText(cfile) : bufText();
        return json(res, 200, { sid: s.codexThread || s.id, kloniId: s.id, cwd: s.cwd, file: fs.existsSync(cfile) ? cfile : '', text });
      }
      const file = s.claudeSession ? path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl') : '';
      let text = '';
      if (!onlyId) text = file && fs.existsSync(file) ? await conversationText(file) : bufText();
      return json(res, 200, { sid: s.claudeSession || s.id, kloniId: s.id, cwd: s.cwd, file, text });
    }
    if (u.pathname === '/api/costs') return json(res, 200, await costReport(u.searchParams.get('force') === '1'));
    if (u.pathname === '/api/status') {
      const s = sessions.get(u.searchParams.get('id'));
      const sid = u.searchParams.get('sid');
      let inp;
      if (s && !s.lastUsage && !s.ctxCompacted && s.claudeSession) { const tu = tailUsage(path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl')); if (tu && tu.compacted) s.ctxCompacted = true; else if (tu) { s.lastUsage = tu.usage; s.lastModelId = s.lastModelId || tu.model; } }
      if (s) inp = statusInput({ cwd: s.cwd, sessionId: s.claudeSession, model: s.lastModelId || (s.init && s.init.model) || s.model, usage: s.lastUsage, ctxWin: s.ctxWin, cost: s.cost, account: s.account || ACC.active });
      if (s && inp) inp.compacted = !!s.ctxCompacted;
      else if (sid && UUID_RE.test(sid)) {
        const l = listLive().find(x => x.sessionId === sid);
        const cwd = l ? l.cwd : DEFAULT_CWD;
        const tu = tailUsage(path.join(PROJECTS_DIR, slugOf(cwd), sid + '.jsonl'));
        inp = statusInput({ cwd, sessionId: sid, model: tu ? tu.model : '', usage: tu ? tu.usage : null });
      } else inp = statusInput({ cwd: DEFAULT_CWD });
      const sd = statusData(inp, s && s.init ? s.init.mcp : null, s && s.account || ACC.active);
      if (inp && inp.compacted && !(s && s.lastUsage)) { sd.compacted = true; if (sd.ctx) sd.ctx.used = 0; } // apres /compact : plus l'ancien %
      // session Codex / Google / OpenCode : modele, compte, contexte, cout, MCP et quotas propres au moteur
      if (s && s.engine === 'codex' && sd && typeof sd === 'object') {
        const ocLbl = s.opencode && typeof ocModelLabel === 'function' ? ocModelLabel(s.model) : (s.model || '');
        sd.model = s.opencode
          ? ('OpenCode' + (ocLbl ? ' · ' + ocLbl : ''))
          : ((s.agy ? 'Google' : 'Codex') + (s.model && s.model !== 'codex' ? ' · ' + s.model : ''));
        sd.account = s.opencode
          ? ((typeof ocState !== 'undefined' && ocState.email) || s.account || 'OpenCode')
          : (s.account || (s.agy ? (typeof ggActive === 'function' && ggActive() || {}).alias : CX.active));
        sd.ctx = ctxOf(s) || sd.ctx; sd.engine = 'codex';
        if (s.opencode) {
          sd.opencode = true; sd.ocmodel = s.model || ''; sd.cost = s.cost || 0;
          sd.ocUltra = /^google-ai-plan\//i.test(s.model || '');
          sd.ocFree = /-free$/i.test(s.model || '') || s.model === 'opencode/big-pickle';
          if ((!sd.mcp || !sd.mcp.length) && typeof agyMcpConfig === 'function') {
            const rawMcp = agyMcpConfig(HOME, s);
            const fm = typeof ocFilterMcp === 'function' ? ocFilterMcp(rawMcp) : rawMcp;
            sd.mcp = fm.initMcp.map(x => ({ name: x.name, ok: x.status === 'connected', status: x.status }));
          }
        } else if (s.agy) {
          sd.agy = true; sd.gmodel = s.model || ''; sd.cost = s.cost || 0;
          const g = ggSessionGauges(s); sd.h5 = g.h5; sd.d7 = g.d7;
          if ((!sd.mcp || !sd.mcp.length) && typeof agyMcpConfig === 'function') {
            const acc = ggGet(s.account) || ggActive();
            if (acc) sd.mcp = agyMcpConfig(ggHome(acc), s).initMcp.map(x => ({ name: x.name, ok: x.status === 'connected', status: x.status }));
          }
        }
        else { const r = cxRates.get(sd.account) || {}, ws = (w, span) => w ? ggStatusWin({ pct: cxFresh(w).pct, resetsAt: w.resetsAt }, span) : undefined; sd.h5 = ws(r.h5, 5 * 3600); sd.d7 = ws(r.d7, 7 * 86400); }
      } // barre d'etat : quotas du moteur de la session, pas ceux de Claude
      return json(res, 200, sd);
    }
    if (u.pathname === '/api/voice/events') {
      const v = voices.get(u.searchParams.get('vid'));
      if (!v) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' }); res.write(': ok\n\n'); // en-tetes envoyes tout de suite (sinon la page attend le 1er mot)
      for (const line of v.queue) res.write(line);
      v.clients.add(res);
      req.on('close', () => v.clients.delete(res));
      return;
    }
    if (u.pathname === '/api/livefeed') {
      const sid = u.searchParams.get('sid') || '';
      const l = listLive().find(x => x.sessionId === sid);
      if (!UUID_RE.test(sid) || !l) { res.writeHead(404); res.end(); return; }
      liveFeed(req, res, l.cwd, sid); return;
    }
    if (u.pathname === '/api/clok/feed') {
      clokFeed(req, res, u.searchParams.get('id') || ''); return;
    }
    if (u.pathname === '/api/img') {
      // Apercu des images que Claude lit ou genere (chemin absolu, images bitmap seulement : pas de SVG = pas de script)
      let p = u.searchParams.get('p') || '';
      if (p.startsWith('~/')) p = path.join(HOME, p.slice(2));
      if (IS_WIN && /^\/[a-z]:[\\/]/i.test(p)) p = p.slice(1);
      if (IS_WIN && /^\/[a-z]\//i.test(p)) p = p[1] + ':' + p.slice(2); // chemin Git Bash /c/... -> C:/...
      const IMG_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
      const type = IMG_EXT[path.extname(p).toLowerCase()];
      if (!type || !path.isAbsolute(p)) { res.writeHead(404); res.end(); return; }
      fs.stat(p, (e, s) => {
        if (e || !s.isFile() || s.size > 40e6) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });
        fs.createReadStream(p).on('error', () => res.end()).pipe(res);
      });
      return;
    }
    // Ouvrir un fichier produit par Claude / Codex (PDF, document, image, son...) depuis l'appli ou la page :
    // seulement sous le dossier des depots ou les fichiers deposes, 50 Mo au plus, jamais un dossier de secrets.
    if (u.pathname === '/api/dir') return fsDirRoute(u, res); // explorateur du panneau de droite (45-explorateur-fichiers.js)
    if (u.pathname === '/api/file') {
      let p = String(u.searchParams.get('p') || '');
      if (IS_WIN && /^\/[a-z]:[\\/]/i.test(p)) p = p.slice(1);
      if (IS_WIN && /^\/[a-z]\//i.test(p)) p = p[1] + ':' + p.slice(2);
      let full = fsAllowed(p); // source unique de verite (45-explorateur-fichiers.js)
      const sent = path.isAbsolute(p) && sentCopy(path.resolve(p)); // envoye par SendUserFile : sa copie, meme si l'original est efface
      if (!full && !sent) { res.writeHead(404); res.end(); return; }
      if (!full || (sent && !fs.existsSync(full))) full = sent;
      const TYPES = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.html': 'text/plain; charset=utf-8', '.htm': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.json': 'application/json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.zip': 'application/zip', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
      fs.stat(full, (e, st) => {
        if (e || !st.isFile()) { res.writeHead(404); res.end(); return; }
        // 10/12 : un clip de 237 Mo = « Fichier introuvable » (limite 50 Mo pour TOUT). Son/video/archives/telechargement/Range sont
        // diffuses en flux (jamais charges en memoire) : plafond 20 Go ; le reste (PDF, page, texte...) garde 50 Mo, mais en 413 (pas un faux 404).
        const streamed = u.searchParams.get('dl') || req.headers.range || /\.(mp4|webm|mov|mkv|m4v|mp3|wav|m4a|ogg|opus|flac|zip|apk)$/i.test(full);
        if (st.size > (streamed ? 20e9 : 50e6)) { res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('fichier trop gros'); return; }
        // Range = avancer dans un son ou une video sans tout recharger ; dl=1 = telecharger au lieu d'afficher ; HEAD = verification avant iframe
        // raw=1 sur une page HTML : vraie page, mais dans un BAC A SABLE (origine opaque : ni jeton, ni cookies, ni KloniDesk)
        const asHtml = u.searchParams.get('raw') && /\.html?$/i.test(full);
        const base = path.basename(full);
        const disp = (u.searchParams.get('dl') ? 'attachment' : 'inline') + '; filename="' + base.replace(/[^\w.-]/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(base);
        const hd = { 'Content-Type': asHtml ? 'text/html; charset=utf-8' : TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Disposition': disp, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' };
        if (asHtml) hd['Content-Security-Policy'] = 'sandbox allow-scripts allow-popups';
        if (req.method === 'HEAD') { res.writeHead(200, Object.assign(hd, { 'Content-Length': st.size })); res.end(); return; }
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
        if (m && (m[1] || m[2])) {
          let a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
          if (a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return; }
          res.writeHead(206, Object.assign(hd, { 'Content-Range': 'bytes ' + a + '-' + b + '/' + st.size, 'Content-Length': b - a + 1 }));
          fs.createReadStream(full, { start: a, end: b }).on('error', () => res.end()).pipe(res);
          return;
        }
        res.writeHead(200, Object.assign(hd, { 'Content-Length': st.size }));
        fs.createReadStream(full).on('error', () => res.end()).pipe(res);
      });
      return;
    }
    if (u.pathname === '/api/slash') { const s = sessions.get(u.searchParams.get('id')); return json(res, 200, slashView(s || { cwd: u.searchParams.get('cwd') || '' })); } // 36-commandes-slash.js
    if (u.pathname === '/api/side') {
      const s = sessions.get(u.searchParams.get('id'));
      if (!s) return json(res, 404, { error: 'session inconnue' });
      return json(res, 200, sideView(s));
    }
    if (u.pathname === '/api/files') {
      const s = sessions.get(u.searchParams.get('id'));
      const q = (u.searchParams.get('q') || '').toLowerCase();
      if (!s) return json(res, 404, []);
      const all = await listFiles(s.cwd);
      const hits = all.filter(f => f.toLowerCase().includes(q));
      hits.sort((a, b) => (a.toLowerCase().endsWith(q) ? 0 : 1) - (b.toLowerCase().endsWith(q) ? 0 : 1) || a.length - b.length);
      return json(res, 200, hits.slice(0, 30));
    }
    if (u.pathname === '/api/pend') { // 29/11 : la page etait prevenue par 2 interrogations toutes les 2,5 s (~50 requetes/min sur 6 connexions HTTP/1.1 via un filtre HTTPS) ; flux qui ne parle qu'au changement
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
      let last = '';
      const tick = () => { let j; try { j = JSON.stringify({ pin: pinPending().map(r => r.id), cmd: [...cmdReqs.values()].filter(r => r.state === 'pending').map(r => r.id) }); } catch (e) { return; } if (j !== last) { last = j; try { res.write('data: ' + j + '\n\n'); } catch (e) { /* parti */ } } };
      tick(); const t = setInterval(tick, 1000), hb = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) { /* parti */ } }, 20000); req.on('close', () => { clearInterval(t); clearInterval(hb); }); // battement : l'appli Android tient un flux muet pour mort apres 70 s
      return;
    }
    if (u.pathname === '/api/list') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
      res.write('data: ' + JSON.stringify([...sessions.values()].map(sessionInfo)) + '\n\n');
      res.kDelta = u.searchParams.get('delta') === '1'; // la page : seulement les changements ensuite (02-sessions.js)
      listClients.add(res);
      sseLog(req, 'list', '');
      req.on('close', () => listClients.delete(res));
      return;
    }
    if (u.pathname === '/api/events') {
      let s = sessions.get(u.searchParams.get('id'));
      if (!s) { res.writeHead(404); res.end(); return; }
      // 05/12 : l'historique est lu AVANT, sans bloquer (readTranscriptAsync) ; ensuite tout le reste (reset, rejeu, tampon, abonnement) se fait d'un trait, comme avant
      let histEvs = [], gone = false; req.on('close', () => { gone = true; }); // le client peut partir pendant la lecture
      if (s.hist) { try { histEvs = await readTranscriptAsync(s.hist.cwd, s.hist.id, s.hist.size, u.searchParams.get('full') === '1' ? 16 * 1024 * 1024 : 512 * 1024, s.hist.stop); } catch (e) { log('events historique illisible', s.id, e.message); } }
      if (gone) return;
      s = sessions.get(u.searchParams.get('id'));
      if (!s) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
      res.write('data: ' + JSON.stringify({ type: 'kloni', subtype: 'reset', info: sessionInfo(s), init: initView(s) }) + '\n\n');
      let chunk = '';
      if (s.hist) {
        const full = u.searchParams.get('full') === '1'; // 29/11 : ouverture = 512 Ko de journal (avant 1 Mo : ~530 Ko a faire passer par un filtre HTTPS) ; le debut = bouton « Afficher le debut »
        for (const ev of histEvs) chunk += 'data: ' + JSON.stringify(ev) + '\n\n';
        chunk += 'data: ' + JSON.stringify({ type: 'kloni', subtype: 'history_end' }) + '\n\n';
      }
      for (const ev of s.buffer) chunk += 'data: ' + JSON.stringify(ev) + '\n\n';
      if (s.reviewNote && !s.buffer.some(ev => ev.subtype === 'review')) chunk += 'data: ' + JSON.stringify({ type: 'kloni', subtype: 'review', text: '🔎 Relecteur : ⚠️ « tu peux fermer » douteux - ' + s.reviewNote }) + '\n\n'; // avis garde (41-relecteur.js)
      res.write(chunk);
      res.write('data: ' + JSON.stringify({ type: 'kloni', subtype: 'replay_end', status: s.status, fin: { pick: s.finPick || '', close: !!s.canClose, go: s.askGo || '', store: !!s.askGoStore, ici: !!s.askGoIci, amp: !!s.askGoAmp, choices: s.finChoices || [] } }) + '\n\n');
      s.clients.add(res);
      sseLog(req, 'events', s.id);
      s.unread = false; broadcastList();
      req.on('close', () => s.clients.delete(res));
      return;
    }
    if (req.method === 'POST') {
      const b = await readBody(req);
      if (b && b._idem !== undefined && idemBegin(res, u.pathname, b)) return; // 61-hors-ligne.js : geste deja recu = meme reponse, rien n'est refait
      if (u.pathname === '/api/clok/amp/decide') { const r = await clokAmpDecide(b); return json(res, r.ok ? 200 : (r.code || 400), r); }
      if (u.pathname === '/api/clok/amp/revert') { const r = await clokAmpRevert(b); return json(res, r.ok ? 200 : (r.code || 400), r); }
      if (u.pathname === '/api/clok/stop') { const r = await clokStopRun(b); return json(res, r.ok ? 200 : (r.code || 400), r); }
      if (u.pathname === '/api/new') {
        // 06/12 : meme `nonce` = meme reponse (la page peut refaire la demande par fetch si le WebSocket tarde : jamais 2 sessions)
        const nonce = typeof b.nonce === 'string' && /^[a-z0-9]{6,40}$/.test(b.nonce) ? b.nonce : '';
        if (nonce && newNonces.has(nonce)) return json(res, 200, newNonces.get(nonce));
        const newDone = o => { if (b.chantier === true) for (const i of o.ids || [o.id]) { const c = sessions.get(i); if (c && !c.chantier) { c.chantier = true; c.renamed = true; } } saveOpen(); if (nonce) { newNonces.set(nonce, o); setTimeout(() => newNonces.delete(nonce), 120000).unref(); } return json(res, 200, o); };
        if (loginState().need) return json(res, 403, { error: 'connexion requise : ajoutez un compte Claude ou Codex', needLogin: true }); // 37-connexion-obligatoire.js
        const okDir = d => d && fs.existsSync(d) && (path.resolve(d).toLowerCase() === path.resolve(DEV_ROOT).toLowerCase() || path.resolve(d).toLowerCase().startsWith(path.resolve(DEV_ROOT).toLowerCase() + path.sep)) || (d && path.resolve(d).toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase()) && fs.existsSync(d));
        if (b.resume && !UUID_RE.test(String(b.resume))) return json(res, 400, { error: 'identifiant de session invalide' });
        let cwd = okDir(b.cwd) ? b.cwd : DEFAULT_CWD;
        let model = b.model, mode = b.mode, env = null, label = '';
        // Codex : session sans processus permanent (12-codex.js), dans le dossier du 1er profil (le depot de travail)
        if (b.resumeEngine) { // session Codex / Google fermee, rouverte depuis « Recentes » sur le meme fil (08-historique.js)
          const x = closedEngPeek(String(b.resumeEngine)); // retire de Recentes seulement apres createSession reussi (relecture /brain 10/12)
          if (!x) return json(res, 404, { error: 'session introuvable dans Recentes' });
          const s = createSession({ id: sessions.has(x.sid) ? undefined : x.sid, cwd: okDir(x.cwd) ? x.cwd : cwd, model: x.model, mode: x.mode, engine: 'codex', agy: x.agy, opencode: x.opencode, kdMixed: x.kdMixed, kdCarry: x.kdCarry, codexThread: x.cxCarry || x.kdCarry ? null : x.thread, cxCarry: x.cxCarry, cxAccount: x.account, title: x.title, autoTitle: false });
          if (x.agy || x.opencode) s.permissionMode = x.mode || 'bypassPermissions';
          if (x.effort) s.effort = x.effort; // Codex aussi lit s.effort (12-codex.js)
          closedEngTake(x.thread); saveOpen();
          return newDone({ id: s.id, ids: [s.id] });
        }
        if (b.forkOf) { // 24/12 : « Repartir d'ici » dans une session Google / Codex = copie du fil arretee avant ce message (56-reprise-discussion.js)
          const s = await kdForkBefore(sessions.get(String(b.forkOf)), String(b.before || '')); if (s.error) return json(res, 409, s);
          return newDone({ id: s.id, ids: [s.id] });
        }
        if (!b.engine && !b.resume && (b.auto || (!b.preset && !b.model)) && claudeOver()) Object.assign(b, { engine: 'agy', model: '', preset: '' }); // 12-codex.js
        if (b.engine === 'opencode') { // OpenCode CLI ACP (51-opencode.js, pilote Google AI Ultra)
          if (typeof ocReady !== 'function' || !ocReady()) return json(res, 400, { error: 'OpenCode CLI non installe sur cette machine' });
          const p0 = wtPresets()[0]; if (!b.cwd && p0 && fs.existsSync(p0.cwd)) cwd = p0.cwd;
          const oModel = (typeof b.model === 'string' && b.model) || ocDefaultModel();
          const oMode = lockBypass() ? 'bypassPermissions' : (typeof b.mode === 'string' && b.mode) || (p0 && p0.mode) || 'bypassPermissions';
          const s = createSession({ cwd, model: oModel, mode: oMode, engine: 'codex', opencode: true, title: b.title || '', autoTitle: !b.title });
          s.permissionMode = oMode;
          if (typeof b.effort === 'string' && b.effort && b.effort !== 'auto' && b.effort !== 'default') s.effort = b.effort;
          if (typeof ocWarmup === 'function') ocWarmup(s); // pre-chauffage immediat pendant que l'utilisateur tape son 1er message
          return newDone({ id: s.id, ids: [s.id] });
        }
        if (b.engine === 'agy') { // modeles Google de l'abonnement (44-comptes-google.js, agy acp)
          if (!ggReady()) return json(res, 400, { error: 'aucun compte Google connecte : ajoute-en un dans le panneau Comptes' });
          const p0 = wtPresets()[0]; if (!b.cwd && p0 && fs.existsSync(p0.cwd)) cwd = p0.cwd;
          const parts = agyModelParts(typeof b.model === 'string' ? b.model : '', typeof b.effort === 'string' ? b.effort : '');
          const gMode = lockBypass() ? 'bypassPermissions' : (typeof b.mode === 'string' && b.mode) || (p0 && p0.mode) || 'bypassPermissions';
          const s = createSession({ cwd, model: parts.slug, mode: gMode, engine: 'codex', agy: true, cxAccount: ggGet(String(b.account || '')) ? String(b.account) : null, title: b.title || '', autoTitle: !b.title });
          s.permissionMode = gMode; if (parts.canEffort) s.effort = parts.effort;
          agyWarmup(s);
          return newDone({ id: s.id, ids: [s.id] });
        }
        if (b.engine === 'codex') {
          if (!CODEX) return json(res, 400, { error: 'Codex n\u2019est pas installe sur cette machine' });
          const p0 = wtPresets()[0]; if (!b.cwd && p0 && fs.existsSync(p0.cwd)) cwd = p0.cwd;
          const s = createSession({ cwd, model: typeof b.model === 'string' ? b.model : '', engine: 'codex', cxAccount: cxGet(String(b.account || '')) ? String(b.account) : null, title: b.title || '', autoTitle: !b.title });
          return newDone({ id: s.id, ids: [s.id] });
        }
        if (b.preset) {
          const p = wtPresets().find(x => x.id === b.preset);
          if (!p) return json(res, 404, { error: 'profil inconnu' });
          model = (typeof b.model === 'string' && b.model) || p.model || modelFor(p.id); mode = p.mode; env = p.env; label = b.model ? '' : p.name; // b.model : bouton Fable (profil d'Opus) // serveur : profil sans modele => celui des reglages
          if (!b.cwd && fs.existsSync(p.cwd)) cwd = p.cwd;
        }
        const n = Math.max(1, Math.min(8, Number(b.count) || 1));
        const ids = [];
        for (let k = 0; k < n; k++) {
          const s = createSession({ cwd, model, mode, env, resume: b.resume, resumeAt: b.resumeAt, title: b.title || (label ? label + (n > 1 ? ' \u00b7 ' + (k + 1) : '') : ''), autoTitle: !b.title, lazy: n > 1 });
          if (b.account && accGet(String(b.account)) && (!ASK_FIRST.has(String(b.account)) || b.allowed === true)) s.forceAccount = String(b.account); // compte choisi (changement de fournisseur/compte en cours de discussion)
          ids.push(s.id); setTimeout(() => wake(s), 300 + k * 1500);
        }
        return newDone({ id: ids[0], ids });
      }
      if (u.pathname === '/api/claude-update') return json(res, 200, await claudeAutoUpdate(b.force === true)); // verifier / mettre a jour maintenant (47)
      if (u.pathname === '/api/updates') { // 48-mises-a-jour.js : mettre a jour KloniDesk ou installer/mettre a jour claude / codex / agy
        const t = String(b.target || ''), a = String(b.action || 'update');
        if (b.async === true) {
          const j = updStartJob(t, a);
          return json(res, j.status || 200, j.status ? { ok: false, error: j.error } : j);
        }
        if (t === 'klonidesk') return json(res, 200, await updKloniRun());
        if (t === 'all') return json(res, 200, await updAll());
        if (['claude', 'codex', 'agy', 'opencode'].includes(t)) return json(res, 200, await updToolRun(t, a === 'install' ? 'install' : 'update'));
        return json(res, 400, { ok: false, error: 'cible inconnue' });
      }
      if (u.pathname === '/api/order') return json(res, 200, orderSet(b));
      if (u.pathname === '/api/pin/answer') { const r = pinPage(u, b); return json(res, r.error ? 409 : 200, r); }
      if (u.pathname === '/api/cmdok/answer') { const r = cmdPage(u, b); return json(res, r.error ? 409 : 200, r); }
      if (u.pathname === '/api/mail/label') { try { return json(res, 200, Object.assign({ ok: true }, await mailMark(String(b.id || ''), b.done !== false, b.label, b.account))); } catch (e) { return json(res, 502, { error: e.message }); } } // « Traite » (29-mails.js)
      if (u.pathname === '/api/mail/read') { try { return json(res, 200, Object.assign({ ok: true }, await mailRead(String(b.id || ''), b.account))); } catch (e) { return json(res, 502, { error: e.message }); } } // 12/12 : lu dans Gmail
      if (u.pathname === '/api/mail/move') { try { return json(res, 200, Object.assign({ ok: true }, await mailMove(String(b.id || ''), b.from, b.to, b.account))); } catch (e) { return json(res, 502, { error: e.message }); } }
      if (u.pathname === '/api/mail/reply') { try { return json(res, 200, Object.assign({ ok: true }, await mailReply(String(b.id || ''), b))); } catch (e) { return json(res, 502, { error: e.message }); } } // 21/12 : reponse directe / brouillon
      if (u.pathname === '/api/taches') { try { return json(res, 200, Object.assign({ ok: true }, { task: taskOp(b) })); } catch (e) { return json(res, 400, { error: e.message }); } } // 35-taches-planifiees.js
      if (u.pathname === '/api/mail/ai') { try { return json(res, 200, Object.assign({ ok: true }, await mailToAI(String(b.id || ''), String(b.to || (claudeOver() ? 'neon' : 'opus')), b.note, b.account))); } catch (e) { return json(res, 502, { error: e.message }); } } // 29-mails.js
      if (u.pathname === '/api/move') {
        const sid = String(b.sid || '');
        const l = listLive().find(x => x.sessionId === sid);
        if (!UUID_RE.test(sid) || !l) return json(res, 404, { error: 'Session du terminal introuvable (deja fermee ?)' });
        if (l.status !== 'idle') return json(res, 409, { error: 'Claude travaille encore dans le terminal : attendez qu\u2019il ait fini.' });
        if (Date.now() - l.mtime < 3000) return json(res, 409, { error: 'La conversation vient de bouger : reessayez dans quelques secondes.' });
        const pi = procInfo(l.pid);
        if (pi.name !== 'claude' || !l.started || Math.abs(pi.start - l.started) > 120000) return json(res, 409, { error: 'Le processus ne correspond plus a cette session : rien n\u2019a ete ferme.' });
        killPid(l.pid);
        for (let k = 0; k < 25 && alive(l.pid); k++) await new Promise(r => setTimeout(r, 200));
        if (alive(l.pid)) return json(res, 500, { error: 'Impossible de fermer la session du terminal.' });
        log('move', sid, 'pid', l.pid);
        let mode = 'bypassPermissions';
        try { const f = path.join(PROJECTS_DIR, slugOf(l.cwd), sid + '.jsonl'), sz = fs.statSync(f).size, fd = fs.openSync(f, 'r'), len = Math.min(sz, 2 * 1024 * 1024), bb = Buffer.alloc(len); fs.readSync(fd, bb, 0, len, sz - len); fs.closeSync(fd);
          const all = [...bb.toString('utf8').matchAll(/"type":"permission-mode","permissionMode":"([a-zA-Z]+)"/g)]; if (all.length) mode = all[all.length - 1][1]; } catch (e) { /* defaut */ }
        const s = createSession({ cwd: l.cwd, resume: sid, title: l.title, fork: false, mode, autoTitle: false });
        return json(res, 200, { id: s.id });
      }
      if (u.pathname === '/api/voice/file') { try { return json(res, 200, await voiceFile(b)); } catch (e) { return json(res, e.code >= 400 ? e.code : 500, { error: e.message }); } } // 61-hors-ligne.js
      if (u.pathname === '/api/voice/start') { try { const v = voiceStart(b.lang); return json(res, 200, { vid: v.id }); } catch (e) { return json(res, 500, { error: e.message }); } }
      if (u.pathname === '/api/voice/chunk') {
        const v = voices.get(b.vid);
        if (!v) return json(res, 404, { error: 'dictee terminee' });
        if (typeof b.data === 'string') voiceChunk(v, Buffer.from(b.data, 'base64'));
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/maj/lu') return json(res, 200, newsMark(Array.isArray(b.ids) ? b.ids : (b.id ? [b.id] : []), !!b.all));
      if (u.pathname === '/api/reglages/set') { const r = reglagesSet(b.engine, b.text); return json(res, r.ok ? 200 : 400, r); }
      if (u.pathname === '/api/voice/stop') { const v = voices.get(b.vid); if (v) voiceStop(v); return json(res, 200, { ok: true }); }
      if (u.pathname === '/api/sc/tab') { try { return json(res, 200, { ok: true, id: await scTabOp(b) }); } catch (e) { return json(res, 503, { error: e.message }); } }
      if (u.pathname === '/api/push/sub') {
        const sb = b.sub || {};
        if (!/^https:\/\/[\w.-]+\//.test(String(sb.endpoint || '')) || !sb.keys || !sb.keys.p256dh || !sb.keys.auth) return json(res, 400, { error: 'abonnement invalide' });
        pushSubs = pushSubs.filter(x => x.endpoint !== sb.endpoint); pushSubs.push({ endpoint: sb.endpoint, keys: { p256dh: sb.keys.p256dh, auth: sb.keys.auth }, at: Date.now(), ua: String(req.headers['user-agent'] || '').slice(0, 120) }); savePush();
        return json(res, 200, { ok: true, subs: pushSubs.length });
      }
      if (u.pathname === '/api/phone/input') { const why = phOk(); if (why) return json(res, 409, { error: why }); try { const r = await phInput(b); return json(res, r ? 200 : 503, r ? { ok: true } : { error: 'geste refuse par le telephone' }); } catch (e) { return json(res, 503, { error: e.message }); } } // 43-ecran-telephone.js
      if (u.pathname === '/api/app/' + ATELIER.route + '-token') { if (!appDev) return json(res, 403, { error: 'reserve a l\u2019appli' }); try { return json(res, 200, await appAtelierToken(appDev, b)); } catch (e) { log('appli : jeton de mise a jour refuse pour', appDev.name, String(e.message || e).slice(0, 160)); return json(res, 409, { error: String(e.message || e).slice(0, 160) }); } }
      if (u.pathname === '/api/app/update') { if (b.why) log('appli : mise a jour par l\u2019appli impossible (' + (appDev ? appDev.name : '?') + ') :', String(b.why).slice(0, 300)); try { if (appDev && typeof adbPrimary === 'function' && adbPrimary() && adbPrimary() !== appDev.id) return json(res, 409, { error: 'mise a jour par le serveur : seulement pour le telephone principal (les outils visent celui-la)' }); /* 12/12 : la tablette lancait phone-pose.sh... sur le M5S (5 min de bandeau « Mise a jour en cours ») */ if (appDev && !adbAllowed(appDev.id)) { SETTINGS.adbPhones = adbAllowedIds().concat(appDev.id); if (!SETTINGS.adbPhone) SETTINGS.adbPhone = appDev.id; saveSettings(); adbPhoneChanged(); log('adb', 'depannage allume par le bouton Mettre a jour de', appDev.name); } return json(res, 200, Object.assign({ ok: true }, appUpdateStart())); } catch (e) { return json(res, 409, { error: e.message }); } }
      if (u.pathname === '/api/app/update-log') { log('appli : mise a jour (' + (appDev ? appDev.name : '?') + ') :', String(b.msg || '').slice(0, 300)); return json(res, 200, { ok: true }); } // 12/12 : etapes de SelfUpdate, pour savoir ce qui bloque sans adb
      if (u.pathname === '/api/app/fcm') { if (!appFcmSet(appDev, b.token)) return json(res, 400, { error: 'jeton FCM invalide ou pas une appli' }); return json(res, 200, { ok: true, fcm: fcmView() }); }
      if (u.pathname === '/api/app/fcm-test') { const n = await fcmSend(b.silent ? { kind: 'hello', id: '', tag: 'kloni-hello' } : { kind: 'test', title: 'KloniDesk', body: 'Notification de test (Firebase)', id: '', tag: 'kloni-test' }); return json(res, 200, { ok: n > 0, sent: n, fcm: fcmView() }); }
      if (u.pathname === '/api/app/devices') { if (b.op === 'revoke') return json(res, appDeviceRevoke(String(b.id || '')) ? 200 : 404, { ok: true, list: appDevicesView() }); return json(res, 400, { error: 'operation inconnue' }); }
      if (u.pathname === '/api/push/unsub') { pushSubs = pushSubs.filter(x => x.endpoint !== b.endpoint); savePush(); return json(res, 200, { ok: true }); }
      if (u.pathname === '/api/push/test') { await pushSend({ title: 'KloniDesk', body: 'Les notifications marchent sur cet appareil', id: '' }); return json(res, 200, { ok: true, subs: pushSubs.length }); }
      if (u.pathname === '/api/sc/start') { scStart(b.url); return json(res, 200, { ok: true }); }
      if (u.pathname === '/api/sc/input') { try { const out = await scInput(b); return json(res, 200, Object.assign({ ok: true }, out && out.text !== undefined ? { text: out.text } : {})); } catch (e) { return json(res, 503, { error: e.message }); } }
      if (u.pathname === '/api/settings') {
        const e = settingsApply(b);
        return e ? json(res, 400, { error: e }) : json(res, 200, settingsView());
      }
      if (u.pathname === '/api/account' && /^gg-/.test(String(b.op || ''))) { const here = !req.appService && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(req.headers.host || '')); const [code, out] = await ggOp(b, here); return json(res, code, out); } // comptes Google (44-comptes-google.js)
      if (u.pathname === '/api/account' && /^oc-/.test(String(b.op || ''))) { const here = !req.appService && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(req.headers.host || '')); const [code, out] = typeof ocOp === 'function' ? await ocOp(b, here) : [400, { error: 'OpenCode indisponible' }]; return json(res, code, out); } // OpenCode (51-opencode.js)
      if (u.pathname === '/api/account' && /^cx-/.test(String(b.op || ''))) {
        // comptes Codex : utiliser, renommer, retirer, ajouter (connexion par lien + code)
        const a = cxGet(b.alias);
        if (b.op === 'cx-use') {
          if (!a || a.pending) return json(res, 400, { error: 'compte inconnu ou pas encore connecte' });
          if (a.frozen) return json(res, 409, { error: 'compte congelé : dégèle-le d’abord pour l’utiliser' });
          CX.active = a.alias; cxSave(); return json(res, 200, { ok: true });
        }
        if (b.op === 'cx-freeze') {
          if (!a) return json(res, 400, { error: 'compte inconnu' });
          const r = cxFreeze(a.alias, b.on !== false);
          return json(res, r.error ? 400 : 200, r);
        }
        if (b.op === 'cx-rename') { const nv = String(b.to || '').trim(); if (!a || !ALIAS_RE.test(nv) || cxGet(nv)) return json(res, 400, { error: 'nom invalide ou deja pris' }); if (CX.active === a.alias) CX.active = nv; cxRates.delete(a.alias); a.alias = nv; cxSave(); return json(res, 200, { ok: true }); }
        if (b.op === 'cx-remove') { if (!a) return json(res, 400, { error: 'compte inconnu' }); if (b.onlyPending && !a.pending) { const L = cxLogins.get(a.alias); if (L && L.stage && !L.done) { try { killTree(L.p); } catch (e) { /* fini */ } } return json(res, 200, { ok: true, skipped: true }); } if (CX.list.length < 2) return json(res, 400, { error: 'dernier compte : il en faut au moins un' }); { const L = cxLogins.get(a.alias); if (L && !L.done) { try { killTree(L.p); } catch (e) { /* fini */ } } } /* connexion en cours abandonnee (22/11) */ if (CX.active === a.alias) { const nx = CX.list.find(x => x !== a && !x.pending) || CX.list.find(x => x !== a); CX.active = nx.alias; } CX.list = CX.list.filter(x => x !== a); cxSave(); try { if (a.id !== 'main') fs.rmSync(cxHome(a), { recursive: true, force: true }); /* principal = ~/.codex lui-meme : jamais efface */ } catch (e) { /* deja parti */ } return json(res, 200, { ok: true }); }
        if (b.op === 'cx-add' || b.op === 'cx-relogin') {
          if (!CODEX) return json(res, 400, { error: 'Codex n\u2019est pas installe sur cette machine' });
          const re = b.op === 'cx-relogin'; if (re && (!a || a.pending)) return json(res, 400, { error: 'compte inconnu' });
          let alias = String(b.alias || '').trim(), auto = false;
          if (!alias) { const pa = CX.list.find(x => x.pending && x.auto); alias = pa ? pa.alias : freeAlias('codex', x => cxGet(x)); auto = true; } // 22/11 : nom facultatif, renomme d'apres l'e-mail une fois connecte
          if (!ALIAS_RE.test(alias)) return json(res, 400, { error: 'nom : 1 a 24 lettres, chiffres, espace . _ -' });
          let acc = cxGet(alias); if (acc && !acc.pending && !re) return json(res, 400, { error: 'nom deja pris' });
          if (!acc) { acc = { alias, id: crypto.randomBytes(6).toString('hex'), pending: true, auto }; CX.list.push(acc); cxSave(); }
          const L = cxLogin(acc, re);
          for (let i = 0; i < 60 && !(L.url && L.code) && !L.done; i++) await new Promise(r => setTimeout(r, 250));
          const here = !req.appService && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(req.headers.host || ''));
          let copied = false;
          if (here && L.code) {
            try {
              if (IS_WIN) { execFileSync('clip.exe', [], { input: String(L.code), windowsHide: true, timeout: 2000 }); copied = true; }
              else if (process.platform === 'darwin') { execFileSync('pbcopy', [], { input: String(L.code), timeout: 2000 }); copied = true; }
            } catch (e) { /* repli navigateur */ }
          }
          return L.url ? json(res, 200, { url: L.url, code: L.code, alias: acc.alias, copied }) : json(res, 500, { error: 'pas de lien de connexion : ' + L.out.slice(-200) });
        }
        return json(res, 400, { error: 'operation inconnue' });
      }
      if (u.pathname === '/api/account') {
        const a = accGet(b.alias);
        if (b.op === 'use') {
          if (!a || a.pending) return json(res, 400, { error: 'compte inconnu ou pas encore connecte' });
          if (a.frozen) return json(res, 409, { error: 'compte congelé : dégèle-le d’abord pour l’utiliser' });
          accSwitch(a.alias); return json(res, 200, { ok: true });
        }
        if (b.op === 'freeze') {
          if (!a) return json(res, 400, { error: 'compte inconnu' });
          const r = accFreeze(a.alias, b.on !== false);
          return json(res, r.error ? 400 : 200, r);
        }
        if (b.op === 'rename') {
          const nv = String(b.to || '').trim();
          if (!a || !ALIAS_RE.test(nv) || accGet(nv)) return json(res, 400, { error: 'nom invalide ou deja pris' });
          if (rates[a.alias]) { rates[nv] = rates[a.alias]; delete rates[a.alias]; }
          for (const x of sessions.values()) if (x.account === a.alias) x.account = nv;
          if (ACC.active === a.alias) ACC.active = nv;
          a.alias = nv; saveAcc(); return json(res, 200, { ok: true });
        }
        if (b.op === 'remove') {
          if (!a) return json(res, 400, { error: 'compte inconnu' });
          if (b.onlyPending && !a.pending) return json(res, 200, { ok: true, skipped: true });
          if (ACC.list.length < 2) return json(res, 400, { error: 'dernier compte : il en faut au moins un' });
          { const L = logins.get(a.alias); if (L && !L.done) { try { killTree(L.p); } catch (e) { /* fini */ } } } // connexion en cours abandonnee (22/11)
          if (ACC.active === a.alias) { const nx = ACC.list.find(x => x !== a && !x.pending && !ASK_FIRST.has(x.alias)) || ACC.list.find(x => x !== a && !ASK_FIRST.has(x.alias)) || ACC.list.find(x => x !== a); accSwitch(nx.alias); } // bascule vers le suivant (22/11)
          const L = logins.get(a.alias); if (L && !L.done) { try { L.p.kill(); } catch (e) { /* fini */ } } logins.delete(a.alias);
          ACC.list = ACC.list.filter(x => x !== a); saveAcc();
          try { if (a.kind === 'token') fs.unlinkSync(accTokenFile(a)); else if (a.kind !== 'main') fs.rmSync(accCfgDir(a), { recursive: true, force: true }); /* principal = ~/.claude lui-meme : on ne l'efface JAMAIS, on l'oublie seulement */ } catch (e) { /* deja parti */ }
          delete rates[a.alias]; return json(res, 200, { ok: true });
        }
        if (b.op === 'reset') {
          // 25/11 : geste IRREVERSIBLE sur le compte, par une adresse non documentee pour les tiers => seulement si le reglage le permet
          if (CONFIG.allowLimitReset !== true) return json(res, 403, { error: 'remise a zero des limites desactivee (reglage allowLimitReset)' });
          // Utilise UNE reinitialisation en reserve (geste du compte, irreversible) : demande explicite dans la page (2 clics)
          if (!a || a.kind === 'token') return json(res, 400, { error: 'compte inconnu (ou jeton : pas de reserve lisible)' });
          const g = (grantsOf.get(a.alias) || []).find(x => x.id === b.grant);
          if (!g || !g.usable || !/^[A-Za-z0-9_][\w.-]*$/.test(g.id)) return json(res, 400, { error: 'reinitialisation indisponible' });
          // Garde serveur (en plus de la page) : quota de la semaine pas plein => le mot « reset » tape est exige
          const rr = rateOf(a.alias), w7 = rr && rr.unifiedWindows && rr.unifiedWindows.seven_day;
          const pct7 = w7 ? Math.round(w7.utilization * 100) : 0;
          if (pct7 < 90 && String(b.confirm || '') !== 'reset') return json(res, 400, { error: 'semaine a ' + pct7 + ' % : tapez reset pour confirmer' });
          const c = accCreds(a), org = accOrg(a);
          if (!c || !c.accessToken || !org) return json(res, 400, { error: 'connexion du compte incomplete (organisation)' });
          try {
            const r = await fetch('https://api.anthropic.com/api/organizations/' + encodeURIComponent(org) + '/reset_rate_limits', { method: 'POST', headers: { Authorization: 'Bearer ' + c.accessToken, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': CLI_UA, 'Content-Type': 'application/json' }, body: JSON.stringify({ program: 'cedar_ember', grant_id: g.id, request_id: crypto.randomUUID() }), signal: AbortSignal.timeout(15000) });
            const txt = await r.text();
            log('reinitialisation', a.alias, g.id, r.status, txt.slice(0, 300));
            await refreshUsage(a, true);
            return json(res, r.ok ? 200 : 502, r.ok ? { ok: true } : { error: 'refus ' + r.status + ' : ' + txt.slice(0, 200) });
          } catch (e) { return json(res, 502, { error: e.message }); }
        }
        if (b.op === 'code') {
          const L = logins.get(b.alias), code = String(b.code || '').trim();
          if (!L || L.done) return json(res, 400, { error: 'connexion expiree : recommencer' });
          if (!/^[A-Za-z0-9_#.-]{10,400}$/.test(code)) return json(res, 400, { error: 'code invalide' });
          L.p.stdin.write(code + (IS_WIN ? '\n' : String.fromCharCode(13))); return json(res, 200, { ok: true });
        }
        if (b.op === 'add-routerlab') { // secours RouterLab, Haiku seulement (03-comptes.js)
          if (!rlKey()) return json(res, 400, { error: 'clé RouterLab absente de cet ordinateur (' + RL_KEY_FILE + ')' });
          if (ACC.list.some(a => a.kind === 'routerlab')) return json(res, 400, { error: 'secours RouterLab déjà ajouté' });
          const acc = { alias: 'secours RouterLab', kind: 'routerlab', id: crypto.randomBytes(6).toString('hex') };
          ACC.list.push(acc); saveAcc(); return json(res, 200, { ok: true, alias: acc.alias });
        }
        let alias = String(b.alias || '').trim(), auto = false;
        if (!alias && (b.op === 'add-login' || b.op === 'add-token')) { const pa = ACC.list.find(x => x.pending && x.auto && (b.op === 'add-login') === (x.kind === 'login')); alias = pa && b.op === 'add-login' ? pa.alias : freeAlias('claude', x => accGet(x)); auto = true; } // 22/11 : nom facultatif, renomme d'apres l'e-mail une fois connecte
        if (!ALIAS_RE.test(alias)) return json(res, 400, { error: 'nom : 1 a 24 lettres, chiffres, espace . _ -' });
        if (b.op === 'add-login') {
          let acc = accGet(alias);
          if (acc && !acc.pending) return json(res, 400, { error: 'nom deja pris' });
          if (!acc) { acc = { alias, kind: 'login', id: crypto.randomBytes(6).toString('hex'), pending: true, auto }; ACC.list.push(acc); saveAcc(); }
          const L = accLogin(acc);
          // lien automatique (retour tout seul apres Autoriser) seulement si la page tourne sur CETTE machine : son localhost est le notre
          const here = !req.appService && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(req.headers.host || ''));
          for (let i = 0; i < 40 && !L.url && !L.done; i++) await new Promise(r => setTimeout(r, 250));
          for (let i = 0; i < 12 && here && L.url && !L.auto && !L.done; i++) await new Promise(r => setTimeout(r, 250)); // le faux navigateur suit de peu ; absent = lien manuel
          const url = (here && L.auto) || L.url;
          return url ? json(res, 200, { url, auto: url === L.auto, manual: L.url, alias: acc.alias }) : json(res, 500, { error: 'pas de lien de connexion' });
        }
        if (b.op === 'add-token' && CONFIG.claudeToken !== true) return json(res, 403, { error: 'comptes « jeton » desactives : KloniDesk ne garde pas de jeton Claude (reglage claudeToken)' }); // 06/12, src/03
        if (b.op === 'add-token') {
          const tok = String(b.token || '').trim();
          if (!/^sk-ant-oat01-[A-Za-z0-9_-]{20,300}$/.test(tok)) return json(res, 400, { error: 'jeton attendu : sk-ant-oat01-... (claude setup-token)' });
          if (accGet(alias)) return json(res, 400, { error: 'nom deja pris' });
          const acc = { alias, kind: 'token', id: crypto.randomBytes(6).toString('hex'), auto };
          fs.mkdirSync(ACC_DIR, { recursive: true, mode: 0o700 });
          fs.writeFileSync(accTokenFile(acc), tok, { mode: 0o600 });
          ACC.list.push(acc); saveAcc(); loginAdopt(acc); refreshUsage(acc, true).then(() => autoRename(acc)); return json(res, 200, { ok: true, alias });
        }
        return json(res, 400, { error: 'operation inconnue' });
      }
      const s = sessions.get(b.id);
      if (u.pathname === '/api/allow-retry') { if (!s) return json(res, 404, { error: 'session inconnue' }); const r = allowRetry(s, String(b.toolUseId || '')); return json(res, r.error ? 400 : 200, r); }
      if (u.pathname === '/api/mem/kill') return json(res, 200, await memKill(b.pid, b.start));
      if (u.pathname === '/api/mem/tmp') return json(res, 200, await tmpFree());
      if (u.pathname === '/api/mem-test' && process.env.KLONIDESK_MEM_TEST) { if (b.resume) SETTINGS.memResume = b.resume; if (b.hold) SETTINGS.memHold = b.hold; return json(res, 200, { ok: true }); } // test/memoire.js seulement
      if (u.pathname === '/api/quit') { json(res, 200, { ok: true }); shutdown(!!(b && b.keep)); return; }
      // 22/12 : un depot de fichier n'appartient a aucune session ; l'appli Android n'envoyait pas d'id et recevait toujours « session inconnue »
      if (!s && u.pathname !== '/api/upload-chunk' && u.pathname !== '/api/upload') return json(res, 404, { error: 'session inconnue' });
      if (u.pathname === '/api/continue-here') {
        const r = await kdContinue(s, { ...b, retry: !!b.at || b.retry === true });
        return json(res, r.ok ? 200 : 409, r);
      }
      if (u.pathname === '/api/quota-action') {
        const act = String(b.action || '');
        if (act === 'arm' || act === 'snooze') {
          if (s.status === 'working' || s.status === 'starting' || s.status === 'waiting') {
            return json(res, 409, { error: 'La session est déjà active.' });
          }
          if (!s.quotaHit && !(s.quotaAt > 0) && b.recovered !== true) {
            return json(res, 409, { error: 'Aucun quota atteint sur cette session.' });
          }
          const at = s.quotaAt > Date.now() ? s.quotaAt : quotaNextResetAt(s);
          quotaArm(s, at);
          if (act === 'snooze') {
            s.later = true; s.laterAt = Date.now();
            stopIdle(s);
            saveOpen(); broadcastList();
            emit(s, { type: 'kloni', subtype: 'quota_state', at, snoozed: true });
            return json(res, 200, { ok: true, at, snoozed: true });
          }
          saveOpen(); broadcastList();
          emit(s, { type: 'kloni', subtype: 'quota_state', at, armed: true });
          return json(res, 200, { ok: true, at, armed: true });
        }
        clearTimeout(s.quotaTimer); s.quotaTimer = null; s.quotaAt = 0;
        if (act === 'retry') { s.quotaHit = false; if (s.later) { s.later = false; s.laterAt = 0; } }
        saveOpen(); broadcastList();
        if (act === 'retry') {
          emit(s, { type: 'kloni', subtype: 'quota_state', at: 0, resumed: true });
          send(s, 'continue');
          return json(res, 200, { ok: true, retried: true });
        }
        emit(s, { type: 'kloni', subtype: 'quota_state', at: 0, canceled: true });
        return json(res, 200, { ok: true, canceled: true });
      }
      // passer le relais a l'autre moteur (Claude <-> Codex) : nouvelle session, meme dossier, contexte transmis
      if (u.pathname === '/api/handoff') {
        const to = String(b.to || '');
        if (!['codex', 'opus', 'sonnet'].includes(to)) return json(res, 400, { error: 'moteur inconnu' });
        if (to === 'codex' && !CODEX) return json(res, 400, { error: 'Codex n’est pas installe sur cette machine' });
        const ns = handoff(s, to); return json(res, 200, { id: ns.id });
      }
      if (u.pathname === '/api/upload-chunk') {
        // Gros fichier (video...) envoye par morceaux de ~1,5 Mo (10/12) : chaque morceau ecrit a sa position `off` => un morceau rejoue
        // (retry reseau) n'abime rien. Le fichier est cree au morceau 0 ; `last` rend le chemin. Plafond 20 Go, place disque verifiee.
        const upId = String(b.up || '');
        if (!/^[A-Za-z0-9_-]{8,40}$/.test(upId)) return json(res, 400, { error: 'envoi invalide' });
        const chunk = typeof b.data === 'string' ? Buffer.from(b.data, 'base64') : null;
        const off = Number(b.off), total = Number(b.total);
        if (!chunk || !Number.isSafeInteger(off) || off < 0 || !Number.isSafeInteger(total) || total <= 0 || total > 20 * 1024 ** 3 || off + chunk.length > total) return json(res, 400, { error: 'morceau invalide' });
        const ups = global.__kUps || (global.__kUps = new Map());
        let st = ups.get(upId);
        if (!st) {
          if (off !== 0) return json(res, 409, { error: 'envoi perdu (serveur relance) : recommencez' });
          const dir0 = path.join(DATA_DIR, 'uploads', new Date().toISOString().slice(0, 10));
          let dest, root = '';
          if (b.folder !== undefined) {
            const folder = String(b.folder || '');
            const parts = String(b.rel || '').split(/[\\/]+/).filter(Boolean).map(p => p.replace(/[:*?"<>|\x00-\x1f]/g, '_'));
            if (!/^[\w .()-]{1,100}$/.test(folder) || !parts.length || parts.some(p => p === '.' || p === '..' || p.length > 200)) return json(res, 400, { error: 'chemin invalide' });
            root = path.join(dir0, folder); dest = path.join(root, ...parts);
            if (!dest.startsWith(root + path.sep)) return json(res, 400, { error: 'chemin invalide' });
            fs.mkdirSync(path.dirname(dest), { recursive: true });
          } else {
            const name = String(b.name || 'fichier').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'fichier';
            fs.mkdirSync(dir0, { recursive: true });
            dest = path.join(dir0, name); let k = 1;
            while (fs.existsSync(dest)) dest = path.join(dir0, name.replace(/(\.[^.]*)?$/, m => '-' + (k++) + m));
          }
          try { const sf = fs.statfsSync(path.dirname(dest)); if (sf.bavail * sf.bsize < total * 1.1 + 512 * 1024 ** 2) return json(res, 507, { error: 'pas assez de place sur le disque de la machine' }); } catch (e) { /* statfs indisponible : on tente */ }
          fs.writeFileSync(dest, '', { mode: 0o600 });
          st = { dest, root, total, got: 0 }; ups.set(upId, st);
        }
        if (total !== st.total) return json(res, 400, { error: 'taille incoherente' });
        const fd = fs.openSync(st.dest, 'r+');
        try { fs.writeSync(fd, chunk, 0, chunk.length, off); } finally { fs.closeSync(fd); }
        st.got = Math.max(st.got, off + chunk.length); st.at = Date.now();
        if (ups.size > 8) for (const [k, v] of ups) if (Date.now() - (v.at || 0) > 6 * 3600e3) ups.delete(k);
        if (b.last) {
          const size = fs.statSync(st.dest).size;
          if (size !== st.total || st.got !== st.total) return json(res, 409, { error: 'fichier incomplet (' + size + ' / ' + st.total + ' octets)' });
          ups.delete(upId);
          return json(res, 200, { ok: true, path: st.dest.split(path.sep).join('/'), folderPath: st.root ? st.root.split(path.sep).join('/') : undefined, size });
        }
        return json(res, 200, { ok: true, got: st.got });
      }
      if (u.pathname === '/api/upload') {
        // Fichier glisse dans la saisie (PDF, Word, zip...) : depose sur la machine qui fait tourner Claude, qui le lira.
        const name = String(b.name || 'fichier').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'fichier';
        const data = typeof b.data === 'string' ? Buffer.from(b.data, 'base64') : null;
        const dir = path.join(DATA_DIR, 'uploads', new Date().toISOString().slice(0, 10));
        // DOSSIER glisse (le PC ou est l’auteur n'est pas cette machine) : recopie fichier par fichier, arborescence gardee
        if (b.folder !== undefined) {
          const folder = String(b.folder || '');
          const parts = String(b.rel || '').split(/[\\/]+/).filter(Boolean).map(p => p.replace(/[:*?"<>|\x00-\x1f]/g, '_'));
          if (!/^[\w .()-]{1,100}$/.test(folder) || !parts.length || parts.some(p => p === '.' || p === '..' || p.length > 200) || !data) return json(res, 400, { error: 'chemin invalide' });
          const root = path.join(dir, folder), dest = path.join(root, ...parts);
          if (!dest.startsWith(root + path.sep)) return json(res, 400, { error: 'chemin invalide' });
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, data, { mode: 0o600 });
          return json(res, 200, { ok: true, path: dest.split(path.sep).join('/'), folderPath: root.split(path.sep).join('/'), size: data.length });
        }
        if (!data || !data.length) return json(res, 400, { error: 'fichier vide' });
        fs.mkdirSync(dir, { recursive: true });
        let dest = path.join(dir, name), k = 1;
        while (fs.existsSync(dest)) dest = path.join(dir, name.replace(/(\.[^.]*)?$/, m => '-' + (k++) + m));
        fs.writeFileSync(dest, data, { mode: 0o600 });
        return json(res, 200, { ok: true, path: dest.split(path.sep).join('/'), size: data.length });
      }
      if (u.pathname === '/api/send') {
        if (loginState().need) return json(res, 403, { error: 'connexion requise : ajoutez un compte Claude ou Codex', needLogin: true });
        const text = String(b.text || '').trim();
        if (!text && !(b.images && b.images.length)) return json(res, 400, { error: 'vide' });
        // Idempotence (09/12) : si un retry reseau renvoie un message deja accepte pendant un gel serveur, ne jamais le doubler
        const mid = typeof b.mid === 'string' && /^[A-Za-z0-9_-]{6,48}$/.test(b.mid) ? b.mid : '';
        if (mid) {
          const seen = s._seenMids || (s._seenMids = new Map()), now = Date.now();
          if (seen.has(mid)) return json(res, 200, Object.assign({ ok: true, dedup: true }, seen.get(mid).queued ? { queued: (s.queue || []).length } : {}));
          if (seen.size > 64) for (const [k, v] of seen) if (now - v.at > 600000 || seen.size > 64) seen.delete(k);
        }
        quickHit(text); // compteur des boutons rapides (01-config.js)
        // 11/12 : « /ici [PROJET] » = recharger CETTE session dans un autre dossier (defaut : defaultProject) SANS la recommencer.
        // Claude Code ne lit commandes, CLAUDE.md, hooks et MCP que depuis le dossier de demarrage : on copie la conversation
        // dans le dossier de projets du nouveau dossier, on change le cwd, on arrete le processus ; le prochain message repart en --resume.
        { const mi = /^\/ici(?:\s+([\w.-]+))?$/i.exec(text);
          if (mi) { const r = moveSessionCwd(s, mi[1] || CONFIG.defaultProject || ''); return json(res, r.ok ? 200 : 409, r); } }
        if (/^\/side(?:\s+[\s\S]*)?$/i.test(text)) {
          return json(res, 400, { error: 'La commande /side passe par le panneau Side Chat (sans pièce jointe).' });
        }
        // Chrome du PC ou se trouve l’auteur (choisi dans la page) : fixe au demarrage, annonce si on change en cours
        const br = typeof b.browser === 'string' && /^[A-Za-z0-9 ._-]{1,30}$/.test(b.browser) ? b.browser : '';
        let note = '';
        if (br && br !== s.browser) { if (s.proc && s.browser) note = '[KloniDesk : ' + USER_NAME + ' est maintenant sur le PC ' + br + '. ' + (browserGet(br) ? 'Pour Claude in Chrome, appelle directement select_browser avec le deviceId memorise ' + browserGet(br) + '.' : 'Pour Claude in Chrome, utilise desormais le navigateur nomme ' + br + ' (list_connected_browsers puis select_browser).') + ']\n\n'; s.browser = br; }
        // En attente : Claude travaille et la page demande d'attendre la fin de son tour
        if (b.queue && (s.status === 'working' || s.status === 'waiting' || s.status === 'starting')) {
          (s.queue || (s.queue = [])).push({ text: note + text, images: b.images || [], at: Date.now() });
          if (mid) s._seenMids.set(mid, { at: Date.now(), queued: true });
          broadcastList(); return json(res, 200, { ok: true, queued: s.queue.length });
        }
        if (mid) s._seenMids.set(mid, { at: Date.now(), queued: false });
        send(s, note + text, b.images); return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/queue') {
        const q = s.queue || [];
        // Codex (app-server turn/steer) et Google (agy acp) injectent SANS interrompre ; OpenCode et ancien Codex exec interrompent proprement puis la file part aussitot
        const canSteer = !s.agy && !s.opencode && typeof cxAppCanSteer === 'function' && cxAppCanSteer(s);
        if (b.op === 'now' && s.engine === 'codex' && !s.agy && !canSteer && (s.opencode ? s.acpBusy : (s.cxApp ? s.cxBusy : (s.proc || s.cxLive)))) { if (!q.length) return json(res, 200, { ok: true, sent: 0 }); cxInterrupt(s); return json(res, 200, { ok: true, sent: 0, interrupted: q.length }); }
        if (b.op === 'now') {
          const items = q.splice(0);
          if (((s.agy && s.acpBusy) || canSteer) && items.length > 1) {
            // regrouper plusieurs messages en attente en UN seul envoi (evite les rafales concurrentes)
            send(s, items.map(m => m.text).filter(Boolean).join('\n\n'), items.flatMap(m => m.images || []));
          } else {
            for (const m of items) send(s, m.text, m.images);
          }
          broadcastList(); return json(res, 200, { ok: true, sent: items.length });
        }
        if (b.op === 'remove') { const i = Number(b.index); if (i >= 0 && i < q.length) q.splice(i, 1); broadcastList(); return json(res, 200, { ok: true }); }
        if (b.op === 'edit') { const i = Number(b.index); if (i >= 0 && i < q.length) { const m = q.splice(i, 1)[0]; broadcastList(); return json(res, 200, { ok: true, text: m.text }); } return json(res, 404, { error: 'introuvable' }); }
        return json(res, 400, { error: 'operation inconnue' });
      }
      if (s.engine === 'codex' && /^\/api\/(rc|rewind)$/.test(u.pathname)) return json(res, 409, { error: 'pas disponible pour une session Codex' });
      if (s.engine === 'codex' && u.pathname === '/api/control') {
        if (s.opencode && typeof ocControl === 'function') {
          if (b.mode && lockBypass() && b.mode !== 'bypassPermissions') return json(res, 409, { error: 'mode verrouille sur « tout autoriser » (Parametres > Sessions)' });
          if (b.effort !== undefined) { const v = String(b.effort || ''); if (v && v !== 'auto' && v !== 'default' && !EFFORTS.includes(v)) return json(res, 400, { error: 'reflexion invalide' }); }
          ocControl(s, { model: b.model, effort: b.effort, mode: b.mode });
          return json(res, 200, { ok: true });
        }
        if (s.agy && typeof agyControl === 'function') {
          if (b.mode && lockBypass() && b.mode !== 'bypassPermissions') return json(res, 409, { error: 'mode verrouille sur « tout autoriser » (Parametres > Sessions)' });
          if (b.effort !== undefined) { const v = String(b.effort || ''); if (v && v !== 'auto' && !EFFORTS.includes(v)) return json(res, 400, { error: 'reflexion invalide' }); }
          agyControl(s, { model: b.model, effort: b.effort, mode: b.mode });
          return json(res, 200, { ok: true });
        }
        if (b.model !== undefined) { s.model = String(b.model || ''); emit(s, { type: 'kloni', subtype: 'notice', text: 'Modele Codex : ' + (s.model || 'celui de la config') }); broadcastList(); }
        // reflexion Codex (19/11) : prise au prochain `codex exec` (-c model_reasoning_effort)
        if (b.effort !== undefined) { const v = String(b.effort || ''); if (v && v !== 'auto' && !EFFORTS.includes(v) && v !== 'ultra') return json(res, 400, { error: 'reflexion invalide' }); s.effort = v; saveOpen(); broadcastList(); emit(s, { type: 'kloni', subtype: 'notice', text: 'Reflexion Codex : ' + (v || 'auto') + ' (au prochain message)' }); }
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/rc') {
        if (!s) return json(res, 404, { error: 'session inconnue' });
        const on = !!b.enabled;
        s.rcOff = !on; s.rcOn = on; saveOpen(); // 06/12 : choix garde (RC eteint par defaut, voir rcWanted)
        if (!s.proc) { if (on) startProcess(s); } // au demarrage, RC s'active tout seul si rcWanted
        else enableRc(s, on, false);
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/control') {
        if (b.mode && lockBypass() && b.mode !== 'bypassPermissions') return json(res, 409, { error: 'mode verrouille sur « tout autoriser » (Parametres > Sessions)' });
        if (!s.proc) startProcess(s);
        if (b.model !== undefined) control(s, { subtype: 'set_model', model: b.model || 'default' }, r => { if (r.ok) { s.model = b.model; emit(s, { type: 'kloni', subtype: 'notice', text: 'Modele : ' + (r.data && r.data.model || b.model) }); } });
        // reflexion de CETTE session, a chaud (apply_flag_settings effortLevel ; '' = revenir au reglage du modele) ; gardee pour les relances
        if (b.effort !== undefined) {
          // 'auto' = Claude decide seul (aucun --effort) ; '' = suivre le reglage par defaut du modele (Parametres)
          if (b.effort && b.effort !== 'auto' && !EFFORTS.includes(b.effort) && !(s.engine === 'codex' && b.effort === 'ultra')) return json(res, 400, { error: 'reflexion invalide' });
          const lvl = b.effort === 'auto' ? null : b.effort || effortFor(s.model || (s.init && s.init.model) || '') || null;
          s.effort = b.effort || ''; saveOpen(); broadcastList();
          if (s.engine === 'codex') emit(s, { type: 'kloni', subtype: 'notice', text: 'Reflexion : ' + (b.effort || 'auto') + ' (au prochain message)' });
          else control(s, { subtype: 'apply_flag_settings', settings: { effortLevel: lvl } }, r => emit(s, { type: 'kloni', subtype: 'notice', text: r.ok ? 'Reflexion : ' + (lvl || 'par defaut') : 'Reflexion : prise a la prochaine relance (' + String(r.data && r.data.error || r.error || '').slice(0, 80) + ')' }), true);
        }
        if (b.mode) control(s, { subtype: 'set_permission_mode', mode: b.mode }, r => { if (r.ok) { s.mode = b.mode; s.permissionMode = b.mode; if (s.init) s.init.permissionMode = b.mode; emit(s, { type: 'kloni', subtype: 'mode', mode: b.mode }); } });
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/perm') return json(res, answerPerm(s, b.reqId, b.decision, b.message, b.answers) ? 200 : 404, { ok: true });
      if (u.pathname === '/api/interrupt') { interrupt(s); return json(res, 200, { ok: true }); }
      // Changer de compte Claude EN PLEINE discussion (03/12) : meme conversation (--resume), autre compte ; le processus s'arrete au repos
      // et repart sur le nouveau compte au prochain message (meme mecanisme que la bascule automatique sur quota plein, 12-codex.js).
      if (u.pathname === '/api/session-account') {
        if (s.engine === 'codex' && !s.agy && !s.opencode) {
          const account = String(b.account || '');
          const r = !b.retry && account === s.cxAccount ? { ok: true, same: true }
            : await kdContinue(s, { engine: 'codex', account, model: b.model || s.model || 'codex', retry: b.retry === true });
          return json(res, r.ok ? 200 : 409, r);
        }
        if (s.engine === 'codex') return json(res, 409, { error: 'session Codex ou Google : change de moteur par « Moteur de la discussion »' });
        const a = accGet(String(b.account || ''));
        if (!a || a.pending) return json(res, 404, { error: 'compte inconnu ou pas encore connecte' });
        if (ASK_FIRST.has(a.alias) && b.allowed !== true) return json(res, 409, { askFirst: true, error: 'Ce compte n’est pas à toi : il faut la permission de son propriétaire.' });
        // 03/12 : pendant un tour, on ne coupe pas Claude : le compte est NOTE et pris des la fin du tour (avant : refus « attends la fin de son tour », le clic semblait ne rien faire)
        if (s.status === 'working' || s.status === 'waiting' || s.status === 'starting') { s.forceAccount = a.alias; s.switchPending = a.alias; saveOpen(); broadcastList(); return json(res, 200, { ok: true, later: true }); }
        s.switchPending = null;
        if (a.alias === s.account && (!s.forceAccount || s.forceAccount === a.alias)) return json(res, 200, { ok: true, same: true });
        if (!s.claudeSession) { s.forceAccount = a.alias; s.account = a.alias; stopIdle(s); startProcess(s); saveOpen(); broadcastList(); return json(res, 200, { ok: true, empty: true }); } // session encore vide : on relance tout de suite sur le nouveau compte (rien a reprendre)
        s.forceAccount = a.alias; s.account = a.alias; stopIdle(s);
        emit(s, { type: 'kloni', subtype: 'notice', text: 'Compte change : la discussion continue sur ' + a.alias + ' (au prochain message).' });
        saveOpen(); broadcastList();
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/kill-tool') { const r = await new Promise(ok => killTool(s, b.command || (s.lastBash && s.lastBash.cmd), ok)); return json(res, r.ok ? 200 : 409, r); }
      if (u.pathname === '/api/later') {
        // Mettre de cote : processus eteint tout de suite (au repos) ou a la fin du tour (s'il travaille). Reactiver : relance.
        s.later = !!b.on; s.laterAt = s.later ? Date.now() : 0;
        if (s.later) { if (s.status === 'waiting') { interrupt(s); setTimeout(() => stopIdle(s), 1500); } else stopIdle(s); }
        else if (!s.proc) startProcess(s);
        saveOpen(); broadcastList();
        return json(res, 200, { ok: true });
      }
      // Mettre AU REPOS (23/11, l’auteur : « juste les mettre au repos en les laissant dans En cours ») : processus arrete,
      // la session reste dans la liste « En cours » (pas « Plus tard ») et repart au prochain message (--resume). Sert aussi a
      // ramener dans « En cours », au repos, une session mise « Plus tard » par erreur.
      if (u.pathname === '/api/nap') {
        const manual = b.manual === true;
        const busy = () => ['working', 'waiting', 'starting'].includes(s.status) || s.acpBusy || s.acpStarting || s.cxBusy || s.cxStarting;
        const blocked = () => s.queue?.length || s.memWait || s.kdSwitching || bgBusy(s);
        if (manual && blocked()) return json(res, 409, { error: 'Une tâche de fond ou un message est en attente. Pause impossible pour le moment.' });
        if (manual && busy() && b.interrupt === true && !s.napStopping) {
          const turn = s.turnStart;
          s.napStopping = true;
          try {
            interrupt(s);
            for (let i = 0; i < 60 && busy() && s.turnStart === turn; i++) await new Promise(resolve => setTimeout(resolve, 100));
          } finally { s.napStopping = false; }
          if (sessions.get(s.id) !== s || s.turnStart !== turn || blocked()) return json(res, 409, { error: 'La session a changé pendant l’arrêt.' });
        }
        if (busy()) return json(res, 409, { error: 'Session encore active, mise en pause impossible.' });
        if (manual) {
          if (s.quotaTimer || s.quotaAt) {
            clearTimeout(s.quotaTimer); s.quotaTimer = null; s.quotaAt = 0;
            emit(s, { type: 'kloni', subtype: 'quota_state', canceled: true, at: 0 });
          }
        } else { s.later = false; s.laterAt = 0; }
        s.napped = true;
        stopIdle(s);
        s.status = 'stopped'; s.ramMB = 0;
        saveOpen(); broadcastList();
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/close') {
        if (!b.force && (s.status === 'working' || s.status === 'starting') && Date.now() - (s.turnStart || 0) < 20000) {
          return json(res, 409, { ok: false, busy: true, error: 'session active (envoi en cours)' });
        }
        closeSession(s); return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/rewind') {
        if (!UUID_RE.test(String(b.uuid || ''))) return json(res, 400, { error: 'message inconnu' });
        if (!s.proc) startProcess(s);
        const r = await controlWait(s, { subtype: 'rewind_files', user_message_id: b.uuid, dry_run: !!b.dry });
        if (r.ok && !b.dry) emit(s, { type: 'kloni', subtype: 'notice', text: 'Fichiers remis comme avant ce message.' });
        return json(res, r.ok ? 200 : 409, r.ok ? Object.assign({ ok: true }, r.data || {}) : { error: (r.data && r.data.error) || 'impossible' });
      }
      if (u.pathname === '/api/rename') {
        const t = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!t) return json(res, 400, { error: 'titre vide' });
        s.title = t; s.autoTitle = false; s.renamed = true; delete s.titleFrom;
        if (s.proc) control(s, { subtype: 'rename_session', title: t, source: 'host' }, null, true);
        broadcastList();
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/read') { s.unread = false; broadcastList(); return json(res, 200, { ok: true }); }
      if (u.pathname === '/api/side/stop') return json(res, 200, sideStop(s));
      if (u.pathname === '/api/side/clear') return json(res, 200, sideClear(s));
      if (u.pathname === '/api/side/ask') {
        if (loginState().need) return json(res, 403, { error: 'connexion requise : ajoutez un compte Claude', needLogin: true });
        if (b.stream) {
          let ping = null;
          const clean = () => { if (ping) { clearInterval(ping); ping = null; } };
          const sendSse = o => {
            if (res.writableEnded || res.destroyed) return;
            try { res.write('data: ' + JSON.stringify(o) + '\n\n'); } catch (e) { /* parti */ }
          };
          const handle = sideAsk(s, b, ev => {
            if (ev.type === 'delta') sendSse({ delta: ev.delta });
            else if (ev.type === 'error') { clean(); sendSse({ error: ev.error }); if (!res.writableEnded) res.end(); }
            else if (ev.type === 'done') { clean(); sendSse({ done: true, msg: ev.msg, msgs: ev.msgs, stopped: !!ev.stopped }); if (!res.writableEnded) res.end(); }
          });
          if (handle.error) return json(res, handle.code || 400, { error: handle.error });
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
          sendSse({ user: handle.user, model: handle.model });
          ping = setInterval(() => { if (!res.writableEnded && !res.destroyed) { try { res.write(': ping\n\n'); } catch (e) { clean(); } } else clean(); }, 15000);
          res.on('close', () => { clean(); if (handle.detach) handle.detach(); });
          return;
        }
        return await new Promise(resolve => {
          let settled = false;
          const done = (code, payload) => { if (settled) return; settled = true; json(res, code, payload); resolve(); };
          const handle = sideAsk(s, b, ev => {
            if (ev.type === 'error') done(500, { error: ev.error });
            else if (ev.type === 'done') done(200, { ok: true, user: handle.user, msg: ev.msg, msgs: ev.msgs, stopped: !!ev.stopped });
          });
          if (handle.error) return done(handle.code || 400, { error: handle.error });
          res.on('close', () => { if (!settled && handle.detach) { handle.detach(); settled = true; resolve(); } });
        });
      }
    }
    res.writeHead(404); res.end();
  } catch (e) {
    log('err', e.stack);
    json(res, 500, { error: e.message });
  }
});

process.on('uncaughtException', e => { log('ERREUR', e && e.stack || e); errNote({ src: 'serveur', where: 'exception', msg: e && e.stack || e, stack: true }); });
process.on('unhandledRejection', e => { log('ERREUR promesse', e && e.stack || e); errNote({ src: 'serveur', where: 'promesse', msg: e && e.stack || e, stack: true }); });

// /ici : change le dossier de travail d'une session au repos et garde la conversation (voir /api/send)
function moveSessionCwd(s, name) {
  if (s.engine === 'codex') return { error: 'session Codex ou Google : pas de dossier a changer ici' };
  if (s.status === 'working' || s.status === 'waiting' || s.status === 'starting') return { error: 'attends la fin du tour, puis renvoie /ici' };
  if (!/^[\w.-]+$/.test(String(name || ''))) return { error: 'projet inconnu (ex. /ici monprojet)' };
  const target = path.join(DEV_ROOT, name);
  let isDir = false; try { isDir = fs.statSync(target).isDirectory(); } catch (e) { /* absent */ }
  if (!isDir) return { error: 'dossier introuvable : ' + target.split(path.sep).join('/') };
  const key = d => path.resolve(String(d)).replace(/[^a-zA-Z0-9]/g, '-');
  const was = s.cwd;
  if (key(was) === key(target)) return { ok: true, same: true };
  if (s.claudeSession) {
    const from = path.join(PROJECTS_DIR, key(was)), to = path.join(PROJECTS_DIR, key(target)), id = String(s.claudeSession);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: 'identifiant de conversation inattendu' };
    try {
      fs.mkdirSync(to, { recursive: true });
      fs.copyFileSync(path.join(from, id + '.jsonl'), path.join(to, id + '.jsonl'));
      if (fs.existsSync(path.join(from, id))) fs.cpSync(path.join(from, id), path.join(to, id), { recursive: true });
    } catch (e) { return { error: 'copie de la conversation impossible : ' + e.message }; }
  }
  s.cwd = target.split(path.sep).join('/');
  stopIdle(s);
  emit(s, { type: 'kloni', subtype: 'notice', text: 'Dossier change : ' + String(was).split(path.sep).join('/') + ' → ' + s.cwd + '. La discussion continue au prochain message, avec les commandes et outils de ce dossier.' });
  saveOpen(); broadcastList();
  return { ok: true, cwd: s.cwd };
}
