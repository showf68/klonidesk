// KloniDesk Chrome : relie ce Chrome a n'importe quel serveur KloniDesk (local ou distant/Cloud) et execute
// les outils navigateur demandes par leurs sessions (Claude de n'importe quel compte, Codex, Google).
// Transport = requetes HTTP en attente (long-poll) : mesure 06/12, depuis une extension un WebSocket n'emporte PAS le cookie
// Cloudflare Access (SameSite=Lax), un fetch si. Un seul chemin de code pour serveur distant et PC local.
import { lendTab, unlendTab, runTool, detachIdle, ToolError, setBlocked } from './tools.js';

const VERSION = chrome.runtime.getManifest().version;
const POLL_MS = 25000;
// Pages autorisees a relier l'extension (la page KloniDesk elle-meme) : tout domaine HTTPS auto-heberge, localhost, LAN ou Tailscale
const PAIR_ORIGIN = /^(https:\/\/[a-z0-9.-]+(?::\d{2,5})?|http:\/\/(127\.0\.0\.1|localhost|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)(?::\d{2,5})?)$/i;

const loops = new Map();   // url -> { stop, running }
let lastActive = Date.now();
let keepTimer = null;

// ---------- etat (popup) ----------
async function setState(url, patch) {
  const { state = {} } = await chrome.storage.session.get('state');
  state[url] = Object.assign(state[url] || {}, patch, { at: Date.now() });
  await chrome.storage.session.set({ state });
  badge();
}
async function badge() {
  const { servers = [] } = await chrome.storage.local.get('servers');
  const { state = {} } = await chrome.storage.session.get('state');
  const { paused } = await chrome.storage.local.get('paused');
  const ok = servers.filter(s => state[s.url] && state[s.url].ok).length;
  const text = paused ? '||' : !servers.length ? '?' : ok === servers.length ? '' : '!';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: paused ? '#8a7a55' : '#b4442c' });
}

// ---------- activite de l'utilisateur : KloniDesk choisit le Chrome ou il est assis ----------
chrome.idle.setDetectionInterval(60);
chrome.idle.onStateChanged.addListener(s => { if (s === 'active') lastActive = Date.now(); });
chrome.windows.onFocusChanged.addListener(w => { if (w !== chrome.windows.WINDOW_ID_NONE) lastActive = Date.now(); });
async function info() {
  const { pc = '' } = await chrome.storage.local.get('pc');
  const { paused = false } = await chrome.storage.local.get('paused');
  let idle = 'active'; try { idle = await chrome.idle.queryState(60); } catch (e) { /* rien */ }
  if (idle === 'active') lastActive = Date.now();
  let os = ''; try { os = (await chrome.runtime.getPlatformInfo()).os; } catch (e) { /* rien */ }
  return { v: VERSION, pc, os, ua: navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 160), idle, active: lastActive, paused };
}

// ---------- boucle par serveur ----------
async function call(srv, path, body, ms, extSignal) {
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), ms || 15000);
  const onExt = () => ac.abort();
  if (extSignal) { if (extSignal.aborted) ac.abort(); else extSignal.addEventListener('abort', onExt, { once: true }); }
  try {
    const r = await fetch(srv.url + path, { method: 'POST', credentials: 'include', redirect: 'manual', signal: ac.signal, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Kloni-Ext': srv.key }, body: JSON.stringify(body || {}) });
    if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) return { cf: true };
    if (r.status === 401) return { unknown: true };
    const ct = r.headers.get('content-type') || '';
    if (!r.ok) {
      let errJson = null;
      if (ct.includes('json')) { try { errJson = await r.json(); } catch (e) { /* rien */ } }
      return { http: r.status, errJson };
    }
    if (!ct.includes('json')) return { cf: true }; // page de connexion Cloudflare
    return { json: await r.json() };
  } finally {
    clearTimeout(to);
    if (extSignal) extSignal.removeEventListener('abort', onExt);
  }
}

async function execute(srv, c) {
  const { paused = false } = await chrome.storage.local.get('paused');
  let out;
  try {
    if (paused) throw new ToolError('KloniDesk Chrome est en PAUSE sur ce PC (bouton de l\'extension). Demande a l\'utilisateur de la reprendre.');
    if (c.tool === 'ask') out = await ask(c);
    else out = await runTool(c);
    if (c.input && typeof c.input.tabId === 'number' && !/^(tabs_close_mcp|close_group)$/.test(c.tool)) { const tb = await chrome.tabs.get(c.input.tabId).catch(() => null); if (tb) out.tab = { id: tb.id, url: tb.url || '', title: tb.title || '' }; }
  } catch (e) {
    out = { error: e instanceof ToolError ? e.message : 'Erreur de l\'extension : ' + (e && e.message || e) };
  }
  journal(c, out);
  for (let i = 0; i < 3; i++) {
    try { const r = await call(srv, '/api/ext/reply', { id: c.id, out }, 30000); if (r.json || r.unknown) return; } catch (e) { /* reseau : on reessaie */ }
    await new Promise(r => setTimeout(r, 1000 * (i + 1)));
  }
}

// ---------- 6. journal des actions (bouton de l'extension) : qui a fait quoi dans ce Chrome, et quand ----------
const NOJOURNAL = /^(shot_after|ask|_diag)$/;
async function journal(c, out) {
  if (NOJOURNAL.test(c.tool)) return;
  try {
    const { journal: j = [] } = await chrome.storage.local.get('journal');
    const inp = c.input || {};
    let host = ''; try { host = new URL((out && out.tab && out.tab.url) || inp.url || '').hostname; } catch (e) { /* aucun */ }
    j.push({ at: Date.now(), s: String(c.stitle || c.sid || '').slice(0, 40), t: c.tool + (inp.action && inp.action !== 'javascript_exec' ? ':' + inp.action : ''), h: host, e: out && out.error ? String(out.error).slice(0, 80) : '' });
    await chrome.storage.local.set({ journal: j.slice(-300) });
  } catch (e) { /* journal jamais bloquant */ }
}

function stopLoop(l) {
  if (!l) return;
  l.stop = true;
  if (l.ac) try { l.ac.abort(); } catch (e) { /* deja */ }
  if (l.wake) try { l.wake(); } catch (e) { /* deja */ }
}

async function loop(srv) {
  const me = { stop: false, ac: null, wake: null };
  loops.set(srv.url, me);
  let wait = 1000, probed = false;
  while (!me.stop) {
    me.ac = new AbortController();
    // 09/12 : premier contact (ou apres erreur) par /api/ext/hello (50 ms) au lieu d'attendre 25 s de long-poll en etat « connexion... »
    const ep = probed ? '/api/ext/poll' : '/api/ext/hello';
    const tmo = probed ? POLL_MS + 15000 : 10000;
    const t0 = Date.now();
    let r = null;
    try { r = await call(srv, ep, await info(), tmo, me.ac.signal); }
    catch (e) { r = { net: e.name === 'AbortError' ? 'delai' : (e.message || 'reseau') }; }
    const elapsed = Date.now() - t0;
    me.ac = null;
    if (me.stop) break;
    if (r.json && (ep === '/api/ext/poll' || r.json.ok)) {
      wait = 1000;
      const patch = { ok: true, err: '', name: r.json.name || '', browserId: r.json.browserId || '' };
      if (ep === '/api/ext/hello') patch.ms = elapsed;
      probed = true;
      await setState(srv.url, patch);
      if (me.stop || loops.get(srv.url) !== me) break;
      if (Array.isArray(r.json.blocked)) { setBlocked(r.json.blocked); chrome.storage.local.set({ blocked: r.json.blocked }); }
      for (const c of r.json.cmds || []) {
        if (me.stop || loops.get(srv.url) !== me) break;
        execute(srv, c); // en parallele : chaque session a son onglet
      }
      if (me.stop || loops.get(srv.url) !== me) break;
      if (r.json.extVersion && newer(r.json.extVersion, VERSION) && !(r.json.cmds || []).length) await maybeReload(r.json.extVersion, /^http:\/\/(127\.0\.0\.1|localhost):/.test(srv.url));
      continue;
    }
    probed = false;
    const err = r.unknown ? 'Clé refusée : ouvre KloniDesk pour relier à nouveau' : r.cf ? 'Session Google/Cloudflare expirée : ouvre ' + srv.url : r.http ? 'Erreur serveur HTTP ' + r.http : 'Serveur injoignable (' + r.net + ')';
    await setState(srv.url, { ok: false, err });
    if (r.unknown) break; // plus rien a faire tant que la page ne relie pas a nouveau
    await new Promise(res => { me.wake = res; setTimeout(res, wait); });
    me.wake = null;
    wait = Math.min(r.cf ? 30000 : 15000, wait * 2);
  }
  if (loops.get(srv.url) === me) loops.delete(srv.url);
}

// Mise a jour : KloniDesk a une version plus recente de l'extension sur son disque => on se recharge (une extension « non
// empaquetee » relit alors ses fichiers). Le KloniDesk de CE PC (127.0.0.1) lit le MEME dossier que Chrome : on le croit (essai toutes
// les 10 min) ; celui de serveur peut etre en avance sur le dossier du PC (pas encore tire) : 1 essai par version et par heure.
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function maybeReload(v, local) {
  const { reloadTry = {} } = await chrome.storage.local.get('reloadTry');
  if (Date.now() - (reloadTry[v] || 0) < (local ? 10 * 60000 : 3600000)) return;
  reloadTry[v] = Date.now(); await chrome.storage.local.set({ reloadTry });
  if (chrome.runtime.getManifest().update_url) return; // version du Store : Chrome la met a jour lui-meme
  chrome.runtime.reload();
}

async function ensureLoops() {
  const { servers = [] } = await chrome.storage.local.get('servers');
  for (const [url, l] of loops) if (!servers.some(s => s.url === url)) { stopLoop(l); loops.delete(url); }
  for (const s of servers) if (!loops.has(s.url)) loop(s);
  // garde le service worker en vie tant qu'une boucle tourne (un appel d'API d'extension remet son compteur a zero)
  if (servers.length && !keepTimer) keepTimer = setInterval(() => { chrome.runtime.getPlatformInfo(); }, 20000);
  if (!servers.length && keepTimer) { clearInterval(keepTimer); keepTimer = null; }
  badge();
}

// ---------- « switch_browser » : demande a l'utilisateur dans CE Chrome ----------
const asks = new Map();
async function ask(c) {
  const id = 'ask-' + c.id;
  await chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/icon-128.png', title: 'KloniDesk : utiliser ce Chrome ?', message: (c.input && c.input.text) || 'Une session KloniDesk veut piloter ce navigateur.', buttons: [{ title: 'Utiliser ce Chrome' }, { title: 'Non' }], requireInteraction: true, priority: 2 });
  return new Promise(resolve => {
    const t = setTimeout(() => { asks.delete(id); chrome.notifications.clear(id); resolve({ content: [{ type: 'text', text: 'pas de reponse' }], answer: 'timeout' }); }, 115000);
    asks.set(id, ok => { clearTimeout(t); asks.delete(id); chrome.notifications.clear(id); resolve({ content: [{ type: 'text', text: ok ? 'oui' : 'non' }], answer: ok ? 'yes' : 'no' }); });
  });
}
chrome.notifications.onButtonClicked.addListener((id, i) => { const f = asks.get(id); if (f) f(i === 0); });
chrome.notifications.onClicked.addListener(id => { const f = asks.get(id); if (f) f(true); });
chrome.notifications.onClosed.addListener((id, byUser) => { const f = asks.get(id); if (f && byUser) f(false); });

// ---------- liaison par la page KloniDesk (0 saisie, tout domaine HTTPS / local / LAN / Tailscale) ----------
// ---------- Brain 10/12 : un NOUVEAU serveur doit etre autorise par un clic sur une notification de Chrome ----------
// Mesure : le pont universel (kd-bridge.js) s'active sur toute page portant <meta name="kloni-ver"> et PAIR_ORIGIN accepte tout domaine HTTPS :
// n'importe quel site aurait pu s'inscrire comme « serveur KloniDesk » (sa propre /api/ext/hello dit oui) puis piloter ce Chrome. Un serveur deja
// relie (meme origine) se re-relie sans rien demander ; un autre exige le bouton « Autoriser » (une page ne peut pas cliquer une notification).
const pairAsks = new Map(), pendingPair = new Map();
chrome.notifications.onButtonClicked.addListener((id, i) => { const f = pairAsks.get(id); if (f) f(i === 0); });
chrome.notifications.onClosed.addListener((id) => { const f = pairAsks.get(id); if (f) f(false); });
async function requestPairApproval(origin, msg) {
  const last = pendingPair.get(origin) || 0;
  if (Date.now() - last < 120000) return { pending: true, error: 'Autorisation deja demandee : clique « Autoriser » dans la notification de Chrome.' };
  { const { lastPairPrompt = 0 } = await chrome.storage.session.get('lastPairPrompt'); // une seule demande a la fois, 30 s d'ecart, meme apres un sommeil du worker
    if (pairAsks.size > 0 || Date.now() - lastPairPrompt < 30000) return { pending: true, error: 'Une autre demande d\'autorisation est en cours : attends quelques secondes.' };
    await chrome.storage.session.set({ lastPairPrompt: Date.now() }); }
  pendingPair.set(origin, Date.now());
  const id = 'pair-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  try { chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/icon-128.png', title: 'KloniDesk : autoriser ce serveur ?', message: origin + ' demande a piloter ce Chrome. N\'autorise que TON KloniDesk.', buttons: [{ title: 'Autoriser' }, { title: 'Refuser' }], requireInteraction: true, priority: 2 }, () => { void chrome.runtime.lastError; }); } catch (e) { pendingPair.delete(origin); return { error: 'notification impossible : ' + e.message }; } // pas d'await : la creation peut ne jamais rendre la main (Chrome sans bureau)
  pairAsks.set(id, async (ok) => {
    pairAsks.delete(id); pendingPair.delete(origin); try { chrome.notifications.clear(id); } catch (e) { /* rien */ }
    if (!ok) return;
    const { trustedOrigins = [] } = await chrome.storage.local.get('trustedOrigins');
    await chrome.storage.local.set({ trustedOrigins: [...new Set([...trustedOrigins, origin])].slice(-20) });
    try { await handlePageMsg(msg, origin); } catch (e) { /* la page recommencera */ }
  });
  setTimeout(() => { if (pairAsks.delete(id)) { pendingPair.delete(origin); try { chrome.notifications.clear(id); } catch (e) { /* rien */ } } }, 120000);
  return { pending: true, error: 'Autorise la liaison dans la notification de Chrome (bouton « Autoriser »).' };
}
async function handlePageMsg(msg, origin) {
  if (!PAIR_ORIGIN.test(origin)) return { error: 'origine refusee' };
  const { servers = [] } = await chrome.storage.local.get('servers');
  const { state = {} } = await chrome.storage.session.get('state');
  const knownOrigin = servers.some(x => x.url === origin);
  if (msg && msg.op === 'hello') {
    if (!knownOrigin && !(msg.serverId && servers.some(x => x.serverId === msg.serverId))) return { ok: true, version: VERSION, paired: false, sameUrl: false, browserId: '', connected: false, pc: '' }; // site inconnu : aucune info sur ce Chrome
    const s = servers.find(x => x.url === origin) || (msg.serverId && servers.find(x => x.serverId === msg.serverId));
    const { pc = '' } = await chrome.storage.local.get('pc');
    return { ok: true, version: VERSION, paired: !!s, sameUrl: !!(s && s.url === origin), browserId: s ? s.browserId : '', connected: !!(s && state[s.url] && state[s.url].ok), pc };
  }
  if (msg && msg.op === 'pair') {
    if (!/^[0-9a-f]{64}$/.test(String(msg.key || ''))) return { error: 'cle invalide' };
    { const { trustedOrigins = [] } = await chrome.storage.local.get('trustedOrigins');
      if (!servers.some(x => x.url === origin) && !trustedOrigins.includes(origin)) return await requestPairApproval(origin, msg); }
    // verifie la cle aupres du serveur AVANT de la garder : seule une vraie page KloniDesk a pu la creer
    const probe = { url: origin, key: msg.key };
    let r = null; try { r = await call(probe, '/api/ext/hello', await info(), 15000); } catch (e) { r = { net: e.message }; }
    if (!r || !r.json || !r.json.ok) return { error: 'le serveur ne reconnait pas la cle' + (r && r.cf ? ' (Cloudflare)' : '') };
    const keep = servers.filter(x => x.url !== origin && !(msg.serverId && x.serverId === msg.serverId));
    keep.push({ url: origin, key: msg.key, serverId: String(msg.serverId || ''), browserId: String(r.json.browserId || ''), name: String(r.json.name || ''), at: Date.now() });
    const upd = { servers: keep };
    if (msg.pc && /^[A-Za-z0-9 ._-]{1,30}$/.test(msg.pc)) upd.pc = msg.pc;
    await chrome.storage.local.set(upd);
    for (const [url, l] of loops) if (url === origin || !keep.some(s => s.url === url)) { stopLoop(l); loops.delete(url); }
    await ensureLoops();
    return { ok: true, browserId: r.json.browserId };
  }
  if (msg && (msg.op === 'pc' || msg.op === 'kick') && !knownOrigin) return { error: 'serveur non relie' }; // seuls les serveurs relies touchent au PC / relancent la liaison
  if (msg && msg.op === 'pc' && /^[A-Za-z0-9 ._-]{1,30}$/.test(String(msg.pc || ''))) { await chrome.storage.local.set({ pc: msg.pc }); return { ok: true }; }
  if (msg && msg.op === 'kick') { await ensureLoops(); return { ok: true }; }
  return { error: 'op inconnue' };
}
chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
  handlePageMsg(msg, origin).then(sendResponse).catch(e => sendResponse({ error: e.message }));
  return true;
});

// ---------- serveur distant (KDC) pour le bouton Gmail ----------
// Choix de l'utilisateur dans le menu du bouton Gmail (22/12) : gmailServer = url du KloniDesk vise ; sinon le distant relie, sinon le 1er
async function pickRemoteServer() {
  const { servers = [], gmailServer = '' } = await chrome.storage.local.get(['servers', 'gmailServer']);
  const { state = {} } = await chrome.storage.session.get('state');
  const chosen = gmailServer && servers.find(s => s.url === gmailServer);
  if (chosen) return { srv: chosen, connected: !!(state[chosen.url] && state[chosen.url].ok) };
  const remotes = servers.filter(s => /^https:\/\//.test(s.url));
  const pool = remotes.length ? remotes : servers;
  const ok = pool.find(s => state[s.url] && state[s.url].ok);
  const srv = ok || pool[0] || null;
  return { srv, connected: !!(srv && state[srv.url] && state[srv.url].ok) };
}
function extErrText(r, url) {
  if (!r) return 'Serveur KloniDesk injoignable';
  if (r.cf) return 'Session Cloudflare expirée : ouvre ' + url + ' une fois';
  if (r.unknown) return 'Extension non reliée : ouvre ' + url + ' une fois';
  if (r.http) return 'Erreur serveur HTTP ' + r.http;
  return 'Serveur injoignable' + (r.net ? ' (' + r.net + ')' : '');
}
async function fetchRemoteModels(srv) {
  let r = null;
  try { r = await call(srv, '/api/ext/models', {}, 12000); } catch (e) { r = { net: e.message }; }
  if (r && r.json && r.json.ok) {
    const cache = { at: Date.now(), url: srv.url, data: r.json };
    await chrome.storage.local.set({ gmailModelsCache: cache });
    return { ok: true, url: srv.url, data: r.json };
  }
  const jErr = (r && r.errJson) || (r && r.json) || null;
  return { ok: false, url: srv.url, cf: !!(r && r.cf), error: (jErr && jErr.error) || extErrText(r, srv.url) };
}

// ---------- popup & bouton Gmail ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg && msg.__kdBridge && sender && sender.tab && sender.tab.url) {
      if (sender.frameId) return sendResponse({ error: 'sous-cadre refuse' }); // Brain 2 (Codex) : seul le document principal parle au pont
      let origin = ''; try { origin = new URL(sender.origin || sender.tab.url).origin; } catch (e) { /* url invalide */ }
      return sendResponse(await handlePageMsg(msg, origin));
    }
    { const fromExt = !!(sender && sender.url && sender.url.startsWith(chrome.runtime.getURL('')));
      const fromGmail = !!(sender && !sender.frameId && sender.tab && /^https:\/\/mail\.google\.com\//.test(sender.tab.url || '') && (!sender.origin || sender.origin === 'https://mail.google.com')); // Brain 2 : document principal de Gmail seulement
      // Brain 10/12 : un message hors extension n'atteint JAMAIS les ordres de gestion ; gmail_* seulement depuis Gmail
      if (!fromExt && !(fromGmail && /^gmail_/.test(String(msg && msg.op || '')))) return sendResponse({ ok: false, error: 'refuse (appel hors extension)' }); }
    if (msg.op === 'gmail_init') {
      const { srv, connected } = await pickRemoteServer();
      const { gmailModel = null, gmailModelsCache = null } = await chrome.storage.local.get(['gmailModel', 'gmailModelsCache']);
      const saved = gmailModel && gmailModel.key ? gmailModel : { key: 'opus', label: 'Opus', tier: 2, engine: 'claude', model: 'opus', account: '' };
      const freshCache = gmailModelsCache && srv && gmailModelsCache.url === srv.url ? gmailModelsCache : null;
      if (srv && (!freshCache || Date.now() - (freshCache.at || 0) > 2 * 60000)) fetchRemoteModels(srv).catch(() => {});
      return sendResponse({ ok: true, server: srv ? { url: srv.url, name: srv.name || new URL(srv.url).host, connected } : null, saved, models: freshCache ? freshCache.data : null });
    }
    if (msg.op === 'gmail_servers') {   // liste des KloniDesk relies, pour choisir ou partent les mails
      const { servers = [] } = await chrome.storage.local.get('servers');
      const { state = {} } = await chrome.storage.session.get('state');
      const { srv } = await pickRemoteServer();
      return sendResponse({ ok: true, list: servers.map(s => ({ url: s.url, name: s.name || '', local: !/^https:\/\//.test(s.url), connected: !!(state[s.url] && state[s.url].ok), cur: !!(srv && srv.url === s.url) })) });
    }
    if (msg.op === 'gmail_set_server') {
      const { servers = [] } = await chrome.storage.local.get('servers');
      const s = servers.find(x => x.url === msg.url);
      if (!s) return sendResponse({ ok: false, error: 'KloniDesk inconnu' });
      await chrome.storage.local.set({ gmailServer: s.url });
      await chrome.storage.local.remove('gmailModelsCache');   // les modeles dependent du KloniDesk vise
      const { state = {} } = await chrome.storage.session.get('state');
      return sendResponse({ ok: true, server: { url: s.url, name: s.name || new URL(s.url).host, connected: !!(state[s.url] && state[s.url].ok) } });
    }
    if (msg.op === 'gmail_models') {
      const { srv } = await pickRemoteServer();
      if (!srv) return sendResponse({ ok: false, error: 'Aucun serveur KloniDesk relié : ouvre KloniDesk une fois dans ce Chrome.' });
      return sendResponse(await fetchRemoteModels(srv));
    }
    if (msg.op === 'gmail_save_model') {
      const m = msg.model && typeof msg.model === 'object' ? {
        key: String(msg.model.key || 'opus').slice(0, 60),
        label: String(msg.model.label || 'Opus').slice(0, 30),
        tier: Number(msg.model.tier) || 2,
        engine: String(msg.model.engine || 'claude').slice(0, 20),
        model: String(msg.model.model || '').slice(0, 80),
        preset: String(msg.model.preset || '').slice(0, 80),
        account: String(msg.model.account || '').slice(0, 60),
      } : null;
      if (!m) return sendResponse({ ok: false, error: 'modele invalide' });
      await chrome.storage.local.set({ gmailModel: m });
      return sendResponse({ ok: true, saved: m });
    }
    if (msg.op === 'gmail_launch') {
      const { srv } = await pickRemoteServer();
      if (!srv) return sendResponse({ ok: false, error: 'Aucun serveur KloniDesk relié : ouvre KloniDesk une fois dans ce Chrome.' });
      let r = null;
      try { r = await call(srv, '/api/ext/mail-launch', msg.payload || {}, 30000); } catch (e) { r = { net: e.message }; }
      if (r && r.json && r.json.ok) return sendResponse(Object.assign({ ok: true, serverUrl: srv.url }, r.json));
      const jErr = (r && r.errJson) || (r && r.json) || null;
      const err = (jErr && jErr.error) || extErrText(r, srv.url);
      return sendResponse({ ok: false, error: err, needText: !!(jErr && jErr.needText), cf: !!(r && r.cf), serverUrl: srv.url });
    }
    if (msg.op === 'gmail_open') {
      const { srv } = await pickRemoteServer();
      const base = String(msg.url || (srv && srv.url) || '').replace(/\/+$/, '');
      if (!base) return sendResponse({ ok: false, error: 'serveur inconnu' });
      const target = msg.id ? base + '/#s=' + encodeURIComponent(String(msg.id)) : base + '/';
      const tabs = await chrome.tabs.query({ url: base + '/*' });
      if (tabs.length) {
        const tb = tabs[0];
        await chrome.tabs.update(tb.id, { url: target, active: true });
        if (tb.windowId) await chrome.windows.update(tb.windowId, { focused: true }).catch(() => {});
      } else {
        await chrome.tabs.create({ url: target, active: true });
      }
      return sendResponse({ ok: true });
    }
    if (msg.op === 'sessions_list') { // popup : sessions des KloniDesk relies, pour leur confier l'onglet courant
      const { servers = [] } = await chrome.storage.local.get('servers');
      const { state = {} } = await chrome.storage.session.get('state');
      const out = [];
      for (const s of servers) {
        if (!(state[s.url] && state[s.url].ok)) continue;
        try { const r = await call(s, '/api/ext/sessions', {}, 10000); if (r.json && Array.isArray(r.json.sessions)) out.push({ srv: s.url, sessions: r.json.sessions }); } catch (e) { /* injoignable */ }
      }
      return sendResponse({ ok: true, servers: out });
    }
    if (msg.op === 'lend' && typeof msg.tabId === 'number' && msg.sid && msg.srv) {
      const { servers = [] } = await chrome.storage.local.get('servers');
      const s = servers.find(x => x.url === msg.srv); if (!s) return sendResponse({ ok: false, error: 'serveur inconnu' });
      let tb; try { tb = await chrome.tabs.get(msg.tabId); } catch (e) { return sendResponse({ ok: false, error: 'onglet introuvable' }); }
      if (!/^https?:/i.test(tb.url || '')) return sendResponse({ ok: false, error: 'seulement une page web (http/https)' });
      await lendTab(String(msg.sid), tb.id); // d'abord ici (le serveur annonce a la session SEULEMENT si le pret existe vraiment)
      let r; try { r = await call(s, '/api/ext/lend', { sid: String(msg.sid), tabId: tb.id, url: tb.url, title: tb.title || '', text: String(msg.text || '').slice(0, 600) }, 15000); } catch (e) { await unlendTab(String(msg.sid)); return sendResponse({ ok: false, error: 'serveur injoignable' }); }
      if (!(r.json && r.json.ok)) { await unlendTab(String(msg.sid)); return sendResponse({ ok: false, error: (r.errJson && r.errJson.error) || (r.json && r.json.error) || 'refuse' }); }
      return sendResponse({ ok: true, title: r.json.title || '' });
    }
    if (msg.op === 'status') {
      const { servers = [] } = await chrome.storage.local.get('servers');
      const { state = {} } = await chrome.storage.session.get('state');
      const { pc = '', paused = false, placement = 'same', blocked = [] } = await chrome.storage.local.get(['pc', 'paused', 'placement', 'blocked']);
      const { groups = {} } = await chrome.storage.session.get('groups');
      const { journal: jr = [] } = await chrome.storage.local.get('journal');
      const activeGroups = [];
      const managedIds = new Set(Object.values(groups).map(g => g && g.groupId).filter(id => typeof id === 'number'));
      try {
        const tg = await chrome.tabGroups.query({});
        for (const g of tg) {
          if (!managedIds.has(g.id)) continue;
          const tabs = await chrome.tabs.query({ groupId: g.id }).catch(() => []);
          if (!tabs.length) continue;
          activeGroups.push({ groupId: g.id, title: (g.title || '').replace(/^Kloni\s*·\s*/i, ''), count: tabs.length, windowId: g.windowId, firstTabId: tabs[0].id });
        }
      } catch (e) { /* tabGroups indispo */ }
      return sendResponse({
        journal: jr.slice(-50).reverse(), version: VERSION, pc, paused, placement,
        groups: activeGroups.length || Object.keys(groups).length, activeGroups,
        blockedCount: Array.isArray(blocked) ? blocked.length : 0,
        servers: servers.map(s => ({ url: s.url, name: s.name, state: state[s.url] || {} }))
      });
    }
    if (msg.op === 'set_pc') {
      const v = String(msg.pc || '').trim();
      if (!/^[A-Za-z0-9 ._-]{1,30}$/.test(v)) return sendResponse({ ok: false, error: 'Nom invalide' });
      await chrome.storage.local.set({ pc: v });
      for (const [, l] of loops) stopLoop(l);
      loops.clear();
      await ensureLoops();
      return sendResponse({ ok: true, pc: v });
    }
    if (msg.op === 'focus_group' && typeof msg.tabId === 'number') {
      try {
        const tb = await chrome.tabs.update(msg.tabId, { active: true });
        if (tb && tb.windowId) await chrome.windows.update(tb.windowId, { focused: true }).catch(() => {});
        return sendResponse({ ok: true });
      } catch (e) { return sendResponse({ ok: false, error: e.message }); }
    }
    if (msg.op === 'close_group' && typeof msg.groupId === 'number') {
      try {
        const { groups = {} } = await chrome.storage.session.get('groups');
        const managedEntries = Object.entries(groups).filter(([, g]) => g && g.groupId === msg.groupId);
        if (!managedEntries.length) return sendResponse({ ok: false, error: 'Groupe non géré par KloniDesk' });
        const tabs = await chrome.tabs.query({ groupId: msg.groupId });
        if (tabs.length) await chrome.tabs.remove(tabs.map(t => t.id));
        for (const [sid] of managedEntries) delete groups[sid];
        await chrome.storage.session.set({ groups });
        return sendResponse({ ok: true });
      } catch (e) { return sendResponse({ ok: false, error: e.message }); }
    }
    if (msg.op === 'pause') { await chrome.storage.local.set({ paused: !!msg.paused }); badge(); return sendResponse({ ok: true }); }
    if (msg.op === 'forget') {
      const l = loops.get(msg.url); if (l) { stopLoop(l); loops.delete(msg.url); }
      for (const [nid] of [...pairAsks]) { pairAsks.delete(nid); try { chrome.notifications.clear(nid); } catch (e) { /* rien */ } } pendingPair.clear(); // oublier = plus aucune demande d'autorisation en attente
      const { servers = [] } = await chrome.storage.local.get('servers');
      await chrome.storage.local.set({ servers: servers.filter(s => s.url !== msg.url) });
      { const { trustedOrigins = [] } = await chrome.storage.local.get('trustedOrigins'); await chrome.storage.local.set({ trustedOrigins: trustedOrigins.filter(o => o !== msg.url) }); } // oublier = il faudra RE-autoriser
      const { state = {} } = await chrome.storage.session.get('state');
      delete state[msg.url];
      await chrome.storage.session.set({ state });
      await ensureLoops(); return sendResponse({ ok: true });
    }
    if (msg.op === 'retry') {
      for (const [, l] of loops) stopLoop(l);
      loops.clear();
      await ensureLoops();
      injectOpenKloniTabs().catch(() => {});
      return sendResponse({ ok: true });
    }
    if (msg.op === 'scan') {
      const n = await injectOpenKloniTabs();
      return sendResponse({ ok: true, count: n });
    }
    if (msg.op === 'clear_journal') {
      await chrome.storage.local.set({ journal: [] });
      return sendResponse({ ok: true });
    }
    if (msg.op === 'open_srv' && msg.url) {
      const base = String(msg.url).replace(/\/+$/, '');
      const tabs = await chrome.tabs.query({ url: base + '/*' });
      if (tabs.length) {
        const tb = tabs[0];
        await chrome.tabs.update(tb.id, { active: true });
        if (tb.windowId) await chrome.windows.update(tb.windowId, { focused: true }).catch(() => {});
      } else {
        await chrome.tabs.create({ url: base + '/', active: true });
      }
      return sendResponse({ ok: true });
    }
    sendResponse({ error: 'op inconnue' });
  })().catch(e => sendResponse({ error: e.message }));
  return true;
});

// ---------- reinjection Gmail + onglets KloniDesk deja ouverts (evite F5 apres chargement/MAJ) ----------
async function injectOpenGmailTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://mail.google.com/*' });
    for (const tb of tabs) if (tb.id) chrome.scripting.executeScript({ target: { tabId: tb.id }, files: ['gmail-kd.js'] }).catch(() => {});
  } catch (e) { /* aucun onglet */ }
}
async function injectOpenKloniTabs() {
  let n = 0;
  try {
    const tabs = await chrome.tabs.query({});
    for (const tb of tabs) {
      if (!tb.id || !tb.url || !/^https?:\/\//.test(tb.url)) continue;
      let origin = ''; try { origin = new URL(tb.url).origin; } catch (e) { continue; }
      if (!PAIR_ORIGIN.test(origin)) continue;
      try {
        const res = await chrome.scripting.executeScript({
          target: { tabId: tb.id },
          func: () => !!document.querySelector('meta[name="kloni-ver"]')
        });
        if (res && res[0] && res[0].result) {
          n++;
          await chrome.scripting.executeScript({ target: { tabId: tb.id }, files: ['kd-bridge.js'] }).catch(() => {});
        }
      } catch (e) { /* onglet protege */ }
    }
  } catch (e) { /* rien */ }
  return n;
}

// ---------- reveil ----------
chrome.alarms.create('kloni', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'kloni') { ensureLoops(); detachIdle(); } });
chrome.runtime.onStartup.addListener(() => { ensureLoops(); injectOpenKloniTabs(); });
chrome.runtime.onInstalled.addListener(() => { ensureLoops(); injectOpenGmailTabs(); injectOpenKloniTabs(); });
chrome.storage.local.get('blocked').then(({ blocked }) => setBlocked(blocked || []));
ensureLoops();
