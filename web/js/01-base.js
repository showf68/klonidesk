'use strict';
// Moitie droite du « cote a cote » (19/11) : la meme page dans un cadre, ?embed=<id> = cette session, sans barre laterale (lu AVANT que l'adresse soit nettoyee du jeton)
const EMBED = new URLSearchParams(location.search).get('embed') || '';
if (EMBED) document.documentElement.classList.add('embed');
// la page parente partage sa liste de sessions avec le cadre de droite (un seul flux /api/list pour les deux)
window.kloniListSubs = new Set();
window.kloniLastList = null;
window.kloniListSub = f => { window.kloniListSubs.add(f); setTimeout(() => { if (sessions.length || window.kloniLastList) f(window.kloniLastList || { data: JSON.stringify(sessions) }); }, 0); }; // liste COMPLETE a l'abonnement (le flux n'envoie plus que des changements)
// Preferences de CE navigateur (localStorage) : utilisees des le chargement par plusieurs fichiers => ici, en premier
function prefGet(k, d) { try { return localStorage.getItem('kloni.' + k) || d; } catch (e) { return d; } }
function prefSet(k, v) { try { localStorage.setItem('kloni.' + k, v); } catch (e) { /* rien */ } }
function applyTheme() { const t = prefGet('theme', 'auto'); if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }
applyTheme();
window._KLONI_NONCE = (document.currentScript && document.currentScript.nonce) || '';
// Ouvert par le tunnel (desk.example.com) = « KloniDesk Cloud » (autre nom, autre icone, appli installable a part)
const IS_CLOUD = !/^(127\.0\.0\.1|localhost)$/.test(location.hostname);
const CF_ON = document.documentElement.dataset.cf === '1' && !/; wv\)/.test(navigator.userAgent) && !EMBED;
const APP_NAME = IS_CLOUD ? 'KloniDesk Cloud' : 'KloniDesk';
document.title = APP_NAME;
if (IS_CLOUD) document.documentElement.classList.add('cloud');
// « Installer sur ce PC » : Chrome propose l'appli (propre icone, propre bouton dans la barre des taches)
let installEv = null;
// KloniDesk du PC : PAS d'installation (l'appli installee s'ouvrirait sans jeton, et le port peut changer) ; il a deja sa fenetre
addEventListener('beforeinstallprompt', e => { e.preventDefault(); if (!IS_CLOUD) return; installEv = e; const b = document.getElementById('installbtn'); if (b) b.style.display = ''; });
addEventListener('appinstalled', () => { installEv = null; const b = document.getElementById('installbtn'); if (b) b.style.display = 'none'; });
const TOKEN = (() => {
  let t = new URLSearchParams(location.search).get('t') || '';
  try { if (t) sessionStorage.setItem('kloni.t', t); else t = sessionStorage.getItem('kloni.t') || ''; } catch (e) { /* sans stockage */ }
  if (location.search) history.replaceState(null, '', '/'); // le jeton ne reste pas dans l'adresse
  return t;
})();
const $ = s => document.querySelector(s);
// ---------- Flux en direct par UN SEUL WebSocket (19/11, « go WebSocket ») ----------
// Le Chrome de l’auteur passe par un filtre HTTPS (HTTP/1.1 => 6 connexions par site pour tous les onglets) ; chaque EventSource
// en gardait une. kSource(url) a la meme forme qu'un EventSource (onmessage, onopen, onerror, readyState, close,
// addEventListener('ping')) mais tous passent par /api/ws (hors de la limite des 6). Coupure : reconnexion seule et
// reabonnement (le serveur renvoie « reset » + l'historique, comme un flux rouvert). WebSocket impossible => EventSource.
const kHub = { ws: null, n: 0, subs: new Map(), up: false, everUp: false, fails: 0, broken: false, wait: 1000, seen: 0 };
function kHubSend(o) { try { if (kHub.ws && kHub.ws.readyState === 1) { kHub.ws.send(JSON.stringify(o)); return true; } } catch (e) { /* ferme */ } return false; }
function kHubOpen() {
  if (kHub.broken || (kHub.ws && kHub.ws.readyState <= 1)) return;
  if (CF_ON && typeof cfExpired !== 'undefined' && cfExpired) return;
  let ws;
  try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/ws?t=' + encodeURIComponent(TOKEN)); } catch (e) { kHub.broken = true; kHubFallback(); return; }
  kHub.ws = ws;
  ws.onopen = () => { kHub.up = kHub.everUp = true; kHub.fails = 0; kHub.wait = 1000; kHub.seen = Date.now(); for (const s of kHub.subs.values()) s._sub(); };
  ws.onmessage = m => {
    kHub.seen = Date.now();
    let o; try { o = JSON.parse(m.data); } catch (e) { return; }
    if (o.ev === 'res' && o.r) { const f = kReq.wait.get(o.r); if (f) { kReq.wait.delete(o.r); f(o); } return; } // reponse d'api() par le WebSocket (29/11)
    if (o.ev === 'reauth') { kHubReset('jeton Access expire sur le WebSocket'); if (typeof cfProbe === 'function') cfProbe(); return; } // 08/12 : rouvrir le WS avec le cookie frais (ou montrer #cfbar)
    if (o.ev === 'hb') { kHub.hbOk = true; const t0 = Number(o.data); if (t0 > 0) kHub.rtt = Date.now() - t0; return; } // aller-retour (gardien de sante, 29/11) // le serveur sait repondre : le battement de coeur fait foi (22/11)
    const s = kHub.subs.get(o.n); if (!s) return;
    if (o.ev === 'msg') { if (s.readyState !== 1) { s.readyState = 1; if (s.onopen) s.onopen(); } if (s.onmessage) s.onmessage({ data: o.data }); }
    else if (o.ev === 'msgs') { if (s.readyState !== 1) { s.readyState = 1; if (s.onopen) s.onopen(); } for (const x of o.d) { if (s.readyState === 2) break; if (s.onmessage) s.onmessage({ obj: x }); } } // 23/12 : evenements groupes a l'ouverture d'un fil (25-websocket.js)
    else if (o.ev === 'ping') (s._ls.ping || []).forEach(f => f({ data: o.data }));
    else if (o.ev === 'end') { s.readyState = 2; kHub.subs.delete(o.n); if (s.onerror) s.onerror(new Event('error')); }
  };
  ws.onclose = () => {
    if (kHub.ws !== ws) return;
    kHub.up = false; kHub.ws = null; kHub.fails++;
    for (const s of kHub.subs.values()) s.readyState = 0;
    if (CF_ON && kHub.fails >= 1 && typeof cfSoon === 'function') cfSoon();
    if (!kHub.everUp) { kHub.broken = true; kHubFallback(); return; } // jamais ouvert (ancien serveur, WebSocket bloque) : retour immediat aux EventSource
    if (CF_ON && typeof cfExpired !== 'undefined' && cfExpired) return;
    setTimeout(kHubOpen, kHub.wait); kHub.wait = Math.min(8000, kHub.wait * 2);
  };
}
// les abonnements en cours passent en « ferme » : le code de la page les rouvre (et kSource donne alors un vrai EventSource)
function kHubFallback() { console.warn('WebSocket indisponible : retour aux EventSource'); for (const s of [...kHub.subs.values()]) { kHub.subs.delete(s._n); s.readyState = 2; if (s.onerror) s.onerror(new Event('error')); } }
// WebSocket muet 45 s alors que le serveur envoie un « ping » toutes les 20 s par flux : on le recree
// ⛔ 22/11 (mesure sur KDC) : quand le serveur redemarre derriere Cloudflare, le WebSocket du navigateur reste « ouvert » (zombie) ; et
// ws.close() le laissait bloque en CLOSING pour toujours (onclose ne venait jamais) => plus rien n'arrivait, ecran blanc, messages
// invisibles jusqu'a F5. Remede : on ne compte plus sur onclose. kHubReset() detache le socket et en ouvre un neuf TOUT DE SUITE,
// et un battement de coeur ({op:'hb'} toutes les 10 s, reponse du serveur) detecte le zombie en ~15 s.
function kHubReset(why) {
  console.warn('WebSocket recree : ' + why);
  const old = kHub.ws; kHub.ws = null; kHub.up = false; kHub.hbAt = 0;
  if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; try { old.close(); } catch (e) { /* deja */ } }
  for (const s of kHub.subs.values()) s.readyState = 0;
  kHubOpen();
  if (typeof checkVersion === 'function') setTimeout(checkVersion, 3000); // une relance du serveur = souvent une nouvelle version : le dire vite
}
setInterval(() => {
  const ws = kHub.ws; if (!ws || kHub.broken) return;
  if (ws.readyState === 2 || ws.readyState === 3) { if (!kHub.closingAt) kHub.closingAt = Date.now(); else if (Date.now() - kHub.closingAt > 3000) { kHub.closingAt = 0; kHubReset('bloque en fermeture'); } return; }
  kHub.closingAt = 0;
  if (ws.readyState !== 1) return;
  if (kHub.hbAt && kHub.hbOk && kHub.seen < kHub.hbAt && Date.now() - kHub.hbAt > 6000) { kHubReset('battement de coeur sans réponse'); return; }
  if (kHub.subs.size && Date.now() - kHub.seen > 45000) { kHubReset('muet depuis 45 s'); return; }
  if (!kHub.hbAt || Date.now() - kHub.hbAt > 10000) { kHub.hbAt = Date.now(); kHubSend({ op: 'hb', t: kHub.hbAt, rtt: kHub.rtt || 0, v: typeof PAGE_VER === 'string' ? PAGE_VER : '' }); }
}, 2500);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !kHub.broken && !kHub.ws && kHub.subs.size) kHubOpen(); });
function kSource(url) {
  if (kHub.broken || typeof WebSocket === 'undefined') return new EventSource(url);
  const s = { readyState: 0, onmessage: null, onopen: null, onerror: null, _n: ++kHub.n, _ls: {} };
  s._sub = () => kHubSend({ op: 'sub', n: s._n, path: url });
  s.addEventListener = (k, f) => { (s._ls[k] || (s._ls[k] = [])).push(f); };
  s.close = () => { if (s.readyState === 2) return; s.readyState = 2; if (kHub.subs.get(s._n) === s) { kHub.subs.delete(s._n); kHubSend({ op: 'unsub', n: s._n }); } };
  kHub.subs.set(s._n, s);
  if (kHub.up) s._sub(); else kHubOpen();
  return s;
}
const conv = $('#conv'), scrollEl = $('#scroll'), input = $('#input');
let meta = { repos: [], defaultCwd: '' };
let sessions = [];
// nom du moteur d'une session (par defaut la session ouverte) pour les textes d'etat : Claude, Codex, Google ou OpenCode
function aiName(id) { const s = sessions.find(x => x.id === (id || cur)); return s && s.engine === 'codex' ? (s.opencode ? 'OpenCode' : s.agy ? 'Google' : 'Codex') : 'Claude'; }
let cur = null;          // id de la session affichee
let es = null;           // EventSource de la session affichee
let st = null;           // etat de rendu de la session affichee
let initInfo = null;

// 22/11 (l’auteur : « des fois ca refuse d'envoyer : Unexpected token '<', "<!DOCTYPE"... ; si je refais Entree ca marche ») :
// pendant une relance de KDC, Cloudflare repond par SA page HTML (502/521...) : la requete n'a JAMAIS atteint le serveur, la refaire
// est sans danger. On reessaie tout seul (1, 2, 4 s) tant que la reponse est une page HTML ou une erreur reseau ; message clair sinon.
// 29/11 « go tout » : par le WebSocket quand il est sain (battement de coeur recu) et la demande petite ; sinon fetch comme avant.
const kReq = { n: 0, wait: new Map() };
function apiWs(p, body) {
  const data = body ? JSON.stringify(body) : '';
  if (!kHub.ws || kHub.ws.readyState !== 1 || !kHub.hbOk || data.length > 200000) return null;
  return new Promise((ok, ko) => {
    const r = ++kReq.n, t = setTimeout(() => { kReq.wait.delete(r); ko(new Error('ws : pas de reponse')); }, 15000);
    kReq.wait.set(r, o => { clearTimeout(t); ok(o); });
    if (!kHubSend({ op: 'req', r, method: body ? 'POST' : 'GET', path: p, body: data })) { clearTimeout(t); kReq.wait.delete(r); ko(new Error('ws ferme')); }
  });
}
async function api(p, body) {
  const w = apiWs(p, body);
  if (w) {
    // ⛔ un POST parti par le WebSocket n'est JAMAIS rejoue par fetch (il a pu agir : message envoye en double) ; un GET, si.
    // Exception sure : reauth = refuse par accessJwt AVANT la route (aucun effet), on retente une fois par HTTP (cookie frais).
    let o = null; try { o = await w; } catch (e) { if (body && e.message !== 'ws ferme') throw new Error('serveur sans reponse (la demande a peut-etre abouti)'); }
    if (o) {
      if (o.reauth) { kHubReset('reauth ws'); if (typeof cfProbe === 'function') cfProbe(); return apiHttp(p, body); }
      try { return JSON.parse(o.body); } catch (e) { if (body) throw new Error('réponse illisible (' + o.code + ')'); }
    }
  }
  return apiHttp(p, body);
}
// 06/12 (« ca attend longtemps pour ouvrir une session ») : nouvelle session = demande REJOUABLE (jeton `nonce` : le serveur rend la
// meme session au 2e essai, jamais deux). Par le WebSocket d'abord ; sans reponse en 4 s (WebSocket coince derriere un gros envoi,
// ou « zombie » pas encore detecte), on la refait par fetch au lieu d'attendre 15 s. Duree mesuree -> journal « perf » (58-mesure-reelle.js).
async function apiNew(body) {
  const t0 = performance.now(), b = Object.assign({ nonce: Date.now().toString(36) + Math.random().toString(36).slice(2, 10) }, body);
  let via = 'http', r = null;
  const w = apiWs('/api/new', b);
  if (w) {
    const o = await Promise.race([w.catch(() => null), new Promise(ok => setTimeout(() => ok(null), 4000))]);
    if (o && o.reauth) { kHubReset('reauth ws'); if (typeof cfProbe === 'function') cfProbe(); }
    else if (o) { try { r = JSON.parse(o.body); via = 'ws'; } catch (e) { r = null; } }
    if (!r) via = 'ws>http';
  }
  if (!r) r = await apiHttp('/api/new', b);
  if (typeof kPerf !== 'undefined') { kPerf.nw = kPerf.nw || []; kPerf.nw.push({ ms: Math.round(performance.now() - t0), via }); if (kPerf.nw.length > 20) kPerf.nw.shift(); }
  return r;
}
async function apiHttp(p, body) {
  const opt = { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: body ? JSON.stringify(body) : undefined, redirect: CF_ON ? 'manual' : 'follow' };
  for (let k = 0; ; k++) {
    let r, txt;
    try { r = await fetch(p, opt); }
    catch (e) {
      if (CF_ON && typeof cfProbe === 'function') cfProbe();
      if (CF_ON && typeof cfExpired !== 'undefined' && cfExpired) throw new Error('Connexion Google expirée — cliquez sur Se reconnecter');
      if (k < 3) { await new Promise(x => setTimeout(x, 1000 << k)); continue; }
      throw new Error('serveur injoignable (relance en cours ?)');
    }
    if (CF_ON && (r.type === 'opaqueredirect' || (r.status === 0 && r.type !== 'error') || r.status === 302)) {
      if (typeof cfMarkExpired === 'function') cfMarkExpired(); else if (typeof cfProbe === 'function') cfProbe();
      throw new Error('Connexion Google expirée — cliquez sur Se reconnecter');
    }
    try { txt = await r.text(); }
    catch (e) { if (k < 3) { await new Promise(x => setTimeout(x, 1000 << k)); continue; } throw new Error('serveur injoignable (relance en cours ?)'); }
    try { return JSON.parse(txt); }
    catch (e) {
      const html = /^\s*</.test(txt); // page de Cloudflare (serveur en relance) ou de connexion
      if (html && k < 3) { await new Promise(x => setTimeout(x, 1000 << k)); continue; }
      if (r.status === 403 && /Connexion Cloudflare Access/i.test(txt)) { if (typeof cfMarkExpired === 'function') cfMarkExpired(); else if (typeof cfProbe === 'function') cfProbe(); throw new Error('Connexion Google expirée (403) — rechargez la page'); }
      if (r.status === 403 && /jeton invalide/i.test(txt)) throw new Error('Jeton expiré (serveur relancé) — rechargez la page');
      throw new Error(html ? 'KloniDesk redemarre (' + r.status + '), reessaie dans quelques secondes' : 'réponse illisible (' + r.status + ')');
    }
  }
}
// 22/12 : aucune erreur ne se perd. Tout message d'erreur affiche et toute exception de la page partent au journal du serveur
// (src/62-journal-erreurs.js), regroupes ; serveur injoignable = garde en memoire et renvoye plus tard.
const kErrs = [];
function kErr(where, msg, stack) {
  if (!msg && !where) return;
  const l = kErrs[kErrs.length - 1];
  if (l && l.msg === msg && l.where === where) { l.n++; return; }
  if (kErrs.length < 100) kErrs.push({ at: Date.now(), where, msg: String(msg).slice(0, stack ? 1500 : 300), stack: !!stack, n: 1 });
  clearTimeout(kErr.t); kErr.t = setTimeout(kErrSend, 4000);
}
async function kErrSend() {
  if (!kErrs.length) return;
  const items = kErrs.splice(0);
  try {
    const r = await fetch('/api/errlog', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: JSON.stringify({ src: 'page', dev: (navigator.userAgent.match(/\(([^)]+)\)/) || [])[1] || '', items }) });
    if (!r.ok && r.status !== 404) throw new Error(String(r.status));
  } catch (e) { kErrs.unshift(...items.slice(-60)); clearTimeout(kErr.t); kErr.t = setTimeout(kErrSend, 60000); }
}
addEventListener('error', e => { if (e.message) kErr('page ' + String(e.filename || '').split('?')[0].split('/').pop() + ':' + (e.lineno || 0), e.error && e.error.stack || e.message, true); });
addEventListener('unhandledrejection', e => { const r = e.reason; if (r && r.name === 'AbortError') return; kErr('page promesse', r && (r.stack || r.message) || r, true); });
const K_ERR_RE = /erreur|impossible|[eé]chec|injoignable|expir|refus|illisible|introuvable|inconnu|r[eé]essaie/i;
function toast(t) { if (K_ERR_RE.test(String(t))) kErr('page message', t); const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function ago(ms) {
  const d = (Date.now() - ms) / 1000;
  if (d < 60) return "a l'instant"; if (d < 3600) return Math.floor(d / 60) + ' min';
  if (d < 86400) return Math.floor(d / 3600) + ' h';
  return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
const shortCwd = c => (c || '').replace(/^C:[\\/]dev[\\/]/i, '');

// 29/11 : demandes en attente (saisie secrete, commande a autoriser) poussees par le serveur au changement, plus d'interrogation toutes les 2,5 s
const kPend = { fns: [], src: null, ok: false };
function kPendOn(fn) {
  kPend.fns.push(fn);
  if (kPend.src) return;
  const go = () => { try { kPend.src = kSource('/api/pend?t=' + encodeURIComponent(TOKEN)); } catch (e) { kPend.src = null; return; }
    kPend.src.onmessage = () => { kPend.ok = true; kPend.fns.forEach(f => { try { f(); } catch (e) { /* suivant */ } }); };
    kPend.src.onerror = () => { kPend.ok = false; try { kPend.src.close(); } catch (e) { /* deja */ } kPend.src = null; setTimeout(go, 5000); }; };
  setTimeout(go, 1500);
}

// ---------- Chargeur de modules a la demande (09/12, Lot 1 Perf) ----------
// Les panneaux secondaires ne sont telecharges, parses et executes qu'au 1er clic (cache immutable ?v=ver, brotli/gzip).
const _lazyP = new Map(), _lazyCss = new Set();
function kloniLazy(mod, hasCss) {
  if (hasCss && !_lazyCss.has(mod)) {
    _lazyCss.add(mod);
    const ver = (document.querySelector('meta[name="kloni-ver"]') || {}).content || '';
    const l = document.createElement('link'); l.rel = 'stylesheet';
    l.href = '/web/mod/' + mod + '.css' + (ver ? '?v=' + encodeURIComponent(ver) : '');
    document.head.appendChild(l);
  }
  if (_lazyP.has(mod)) return _lazyP.get(mod);
  const ver = (document.querySelector('meta[name="kloni-ver"]') || {}).content || '';
  const p = new Promise((ok, ko) => {
    const s = document.createElement('script');
    const n = window._KLONI_NONCE || (document.querySelector('script[nonce]') || {}).nonce || '';
    if (n) s.nonce = n;
    s.src = '/web/mod/' + mod + '.js' + (ver ? '?v=' + encodeURIComponent(ver) : '');
    s.onload = () => ok(true);
    s.onerror = () => { _lazyP.delete(mod); ko(new Error('module ' + mod)); };
    document.body.appendChild(s);
  });
  _lazyP.set(mod, p);
  return p;
}
function usd(v) { v = v || 0; return (v >= 100 ? Math.round(v).toLocaleString('fr-FR') : v.toFixed(2).replace('.', ',')) + ' $'; }
function optsSet(box, v, onChange) { box.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === v); b.onclick = () => { box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); onChange(b.dataset.v); }; }); }
async function rewindMenu(b, btn) { await kloniLazy('rewind'); return window._rewindMenu(b, btn); }
async function openChanges() { await kloniLazy('changes'); return window._openChanges(); }
async function openCosts(force) { await kloniLazy('costs'); return window._openCosts(force); }
async function openPalette() { await kloniLazy('palette'); return window._openPalette(); }
let _setMountSeq = 0, _pendingSetTab = null;
function unmountInlineSettings() {
  _setMountSeq++;
  const host = document.getElementById('settings'), card = document.getElementById('setcard');
  if (host && card && card.parentNode !== host) { card.classList.remove('inline'); host.appendChild(card); }
}
async function mountInlineSettings(tab) {
  const wp = document.getElementById('wprefs'), host = document.getElementById('settings'), card = document.getElementById('setcard');
  if (!wp || !host || !card) return;
  const targetTab = tab || _pendingSetTab || undefined;
  _pendingSetTab = null;
  const seq = ++_setMountSeq;
  await kloniLazy('settings');
  if (seq !== _setMountSeq || !wp.isConnected || (typeof homeTab !== 'undefined' && homeTab !== 'prefs')) return;
  if (card.parentNode !== wp) {
    card.classList.add('inline');
    wp.innerHTML = '';
    wp.appendChild(card);
  }
  host.classList.remove('on');
  if (typeof window._initSettings === 'function') window._initSettings(targetTab);
  if (typeof kextPaint === 'function') kextPaint();
  if (typeof kextBlockedPaint === 'function') kextBlockedPaint();
}
async function openSettings(tab) {
  if (typeof EMBED === 'undefined' || !EMBED) {
    if (typeof goHome === 'function') {
      _pendingSetTab = tab || 'general';
      if (!document.getElementById('welcome')) { goHome(false, 'prefs'); return; }
      if (typeof switchHomeTab === 'function') { switchHomeTab('prefs'); return; }
      await mountInlineSettings(_pendingSetTab);
      return;
    }
  }
  await kloniLazy('settings');
  return window._openSettings(tab);
}
async function openTasks() { await kloniLazy('tasks', true); return window._openTasks(); }
async function openKanban() { await kloniLazy('kanban'); return window._openKanban(); }
async function openUpdatesPanel(id) { await kloniLazy('updates', true); return window._openUpdatesPanel(id); }
// Prechauffage (module + feuille de style + derniere mesure) quelques secondes apres le demarrage : la fenetre « Mises a jour » s'ouvre deja pleine
setTimeout(() => { kloniLazy('updates', true).then(() => window._updPrefetch && window._updPrefetch()).catch(() => {}); }, 4000);
function fpActive() { return document.body.classList.contains('fp-on'); }
async function openFilePane(raw, kind) { await kloniLazy('files'); return window._openFilePane(raw, kind); }
async function openSideChat(opts) { await kloniLazy('side-chat', true); return window._openSideChat(opts); }
function scClose() { if (window._scClose) return window._scClose(); }
{
  const scb = $('#scbtn'); if (scb) scb.onclick = async () => { await kloniLazy('superchrome'); if (window._scToggle) return window._scToggle(); };
  const chgb = $('#chgbtn'); if (chgb) chgb.onclick = () => $('#drawer').classList.contains('on') ? $('#drawer').classList.remove('on') : openChanges();
  const chgx = $('#chgx'); if (chgx) chgx.onclick = () => $('#drawer').classList.remove('on');
  const chgr = $('#chgref'); if (chgr) chgr.onclick = openChanges;
  const oupd = $('#openupd'); if (oupd) oupd.onclick = () => { const st = $('#settings'); if (st) st.classList.remove('on'); openUpdatesPanel(); };
  const apk = $('#apkdl'); if (apk) apk.onclick = () => { location.href = '/api/app/apk?t=' + encodeURIComponent(TOKEN); };
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a.flink'); if (!a) return; e.preventDefault(); e.stopPropagation(); openFilePane(a.dataset.fp); }, true);
  // Connexion obligatoire : ne charge 51-connexion-obligatoire + son CSS QUE si le serveur demande une connexion
  api('/api/login-state').then(st => {
    let keep = false; try { keep = sessionStorage.getItem('kloni.onboarding') === '1'; } catch (e) { /* stockage ferme */ }
    if (st && (st.need || keep)) kloniLazy('login-gate', true).then(() => window._loginGateShow && window._loginGateShow(st));
  }).catch(() => {});
}
