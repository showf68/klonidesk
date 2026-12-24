// Outils navigateur, memes noms et memes parametres que Claude in Chrome. Execution dans CE Chrome.
// Pilotage par chrome.debugger (protocole DevTools) : vrais clics, vraies touches, captures, console et reseau.
import { pageAgent } from './page-agent.js';
import { parseCombo, parseModifiers } from './keys.js';

const MAX_EDGE = 1568;              // cote le plus long d'une capture rendue (budget image des modeles)
const IDLE_DETACH_MS = 2 * 60000;   // debogueur rendu 2 min apres la derniere action (le bandeau « ... debogue ce navigateur » disparait ; 10 min avant le 07/12)
const dbg = new Map();              // tabId -> { console: [], net: Map, origin, lastUse, attached } (journaux gardes apres debranchement)

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Sites interdits (liste du serveur KloniDesk, Parametres) : aucune session n'agit sur un onglet de ces sites, ni n'y va
let BLOCKED = [];
export function setBlocked(list) { if (Array.isArray(list)) BLOCKED = list.map(x => String(x).toLowerCase().trim().replace(/^\*?\.?/, '')).filter(Boolean).slice(0, 500); }
export function blockedHost(u) {
  let h = ''; try { h = new URL(u).hostname.toLowerCase(); } catch (e) { return ''; }
  for (const b of BLOCKED) if (h === b || h.endsWith('.' + b)) return h;
  return '';
}
const refuseBlocked = h => fail('⛔ Site interdit aux sessions (' + h + ') : liste « Sites interdits » de KloniDesk (Parametres). Demande a l\'utilisateur de le faire lui-meme.');
const txt = t => ({ type: 'text', text: String(t) });
export class ToolError extends Error {}
const fail = m => { throw new ToolError(m); };

// ---------- debogueur ----------
function originOf(u) { try { return new URL(u).origin; } catch (e) { return ''; } }
function redact(u) {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/token|key|auth|pass|secret|sig|session|code|jwt|bearer|cred/i.test(k)) x.searchParams.set(k, 'REDACTED');
    if (x.username || x.password) { x.username = 'REDACTED'; x.password = ''; }
    return x.toString();
  } catch (e) { return String(u); }
}
function argText(a) {
  if (!a) return '';
  if (a.type === 'string') return a.value;
  if ('value' in a) { try { return typeof a.value === 'object' ? JSON.stringify(a.value) : String(a.value); } catch (e) { return String(a.value); } }
  if (a.unserializableValue) return a.unserializableValue;
  if (a.preview && a.preview.properties) return (a.description || a.className || '') + ' {' + a.preview.properties.map(p => p.name + ': ' + p.value).join(', ') + (a.preview.overflow ? ', …' : '') + '}';
  return a.description || a.className || a.type;
}
function pushCapped(arr, x, n) { arr.push(x); if (arr.length > n) arr.splice(0, arr.length - n); }

chrome.debugger.onEvent.addListener((src, method, p) => {
  const st = dbg.get(src.tabId); if (!st) return;
  if (method === 'Runtime.consoleAPICalled') {
    const top = p.stackTrace && p.stackTrace.callFrames && p.stackTrace.callFrames[0];
    pushCapped(st.console, { type: p.type, text: (p.args || []).map(argText).join(' '), at: Date.now(), src: top ? top.url + ':' + (top.lineNumber + 1) : '', origin: st.origin }, 2000);
  } else if (method === 'Runtime.exceptionThrown') {
    const d = p.exceptionDetails || {};
    pushCapped(st.console, { type: 'exception', text: (d.exception && d.exception.description) || d.text || 'exception', at: Date.now(), src: d.url ? d.url + ':' + ((d.lineNumber || 0) + 1) : '', origin: st.origin }, 2000);
  } else if (method === 'Log.entryAdded') {
    const e = p.entry || {};
    pushCapped(st.console, { type: e.level === 'warning' ? 'warn' : e.level, text: e.text, at: Date.now(), src: e.url || e.source || '', origin: st.origin }, 2000);
  } else if (method === 'Network.requestWillBeSent') {
    st.net.set(p.requestId, { url: p.request.url, method: p.request.method, type: p.type || '', at: Date.now(), status: p.redirectResponse ? p.redirectResponse.status : null, mime: '' });
    if (st.net.size > 1500) st.net.delete(st.net.keys().next().value);
  } else if (method === 'Network.responseReceived') {
    const r = st.net.get(p.requestId); if (r) { r.status = p.response.status; r.mime = p.response.mimeType || ''; r.type = p.type || r.type; }
  } else if (method === 'Network.loadingFailed') {
    const r = st.net.get(p.requestId); if (r) { r.status = p.canceled ? 'annulee' : 'echec : ' + (p.errorText || '?'); }
  } else if (method === 'Page.frameNavigated' && p.frame && !p.frame.parentId) {
    const o = originOf(p.frame.url);
    if (o && o !== st.origin) {
      st.console = st.console.filter(m => m.origin === o);
      for (const [k, r] of st.net) if (originOf(r.url) !== o && Date.now() - r.at > 15000) st.net.delete(k);
    }
    st.origin = o || st.origin;
  } else if (method === 'Page.javascriptDialogOpening') {
    // alert / confirm / prompt / « quitter la page ? » : la page est GELEE tant que personne ne repond (tout outil attendait 45 s).
    // On ne repond que si un outil vient d'agir : sinon c'est l'utilisateur qui travaille dans l'onglet, la question est pour lui.
    st.dlg = { type: p.type, message: String(p.message || '').slice(0, 300) };
    if (st.busy || Date.now() - Math.max(st.lastUse || 0, st.lastTool || 0) < 5000) answerDialog(src.tabId, st);
  } else if (method === 'Page.javascriptDialogClosed') st.dlg = null;
});
async function answerDialog(tabId, st) {
  const d = st.dlg; if (!d) return; st.dlg = null;
  const yes = d.type === 'alert' || d.type === 'beforeunload'; // une question n'est JAMAIS acceptee a la place de l'utilisateur
  try { await chrome.debugger.sendCommand({ tabId }, 'Page.handleJavaScriptDialog', { accept: yes }); } catch (e) { return; }
  if (d.type === 'beforeunload') return;
  pushCapped(st.said || (st.said = []), d.type === 'alert' ? 'Message de la page : « ' + d.message + ' »'
    : 'La page a demande : « ' + d.message + ' » ; repondu NON par prudence. Si l\'utilisateur veut vraiment cette action : javascript_tool « window.' + d.type + ' = () => ' + (d.type === 'prompt' ? '"la reponse"' : 'true') + ' », puis refais le geste.', 5);
}
// Onglets ouverts par un geste (lien target=_blank, window.open) : annonces a la session. Mesure 24/12 : Chrome les met DEVANT (l'onglet que
// l'utilisateur regardait disparait) et donne pour « ouvreur » l'onglet regarde, pas celui du clic ; seul le GROUPE dit de qui il vient.
const born = [];
chrome.tabs.onCreated.addListener(t => { pushCapped(born, { id: t.id, opener: t.openerTabId, at: Date.now() }, 50); });
chrome.debugger.onDetach.addListener(src => { const st = dbg.get(src.tabId); if (st) st.attached = false; });
chrome.tabs.onRemoved.addListener(tabId => { dbg.delete(tabId); });

async function attach(tabId) {
  const st0 = dbg.get(tabId);
  if (st0 && st0.attached) { st0.lastUse = Date.now(); return st0; }
  const t = await tabOf(tabId);
  if (/^(chrome|edge|about|chrome-extension|devtools|view-source):/i.test(t.url || '') && !/^about:blank/.test(t.url || '') || /chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(t.url || ''))
    fail('Chrome interdit aux extensions de piloter cette page (' + (t.url || '').slice(0, 60) + '). Navigue d\'abord vers un site web.');
  try { await chrome.debugger.attach({ tabId }, '1.3'); }
  catch (e) {
    if (/already attached/i.test(e.message)) { try { await chrome.debugger.detach({ tabId }); await chrome.debugger.attach({ tabId }, '1.3'); } catch (e2) { fail('Un autre outil de debogage tient deja cet onglet (DevTools ?) : ' + e2.message); } }
    else fail('Impossible de piloter cet onglet : ' + e.message);
  }
  const st = st0 || { console: [], net: new Map(), origin: originOf(t.url) }; // rebranche : on garde ce qui a ete note avant
  st.lastUse = Date.now(); st.attached = true;
  dbg.set(tabId, st);
  for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) { try { await chrome.debugger.sendCommand({ tabId }, m); } catch (e) { /* page speciale */ } }
  // Mesure 06/12 (PC-A, Windows) : fenetre de la session RECOUVERTE par celle de l'utilisateur => chaque clic de souris attendait ~5 s
  // (touches et saisie : 50-110 ms). La page croit etre au premier plan avec le focus emule ; et les clics n'attendent plus l'accuse
  // au-dela de MOUSE_ACK_MS (voir mouse()).
  try { await chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true }); st.focusEmu = true; } catch (e) { /* ancien Chrome */ }
  return st;
}
async function cdp(tabId, method, params, timeoutMs) {
  await attach(tabId);
  const p = chrome.debugger.sendCommand({ tabId }, method, params || {});
  if (!timeoutMs) return p;
  let to; const t = new Promise((_, rej) => { to = setTimeout(() => rej(new ToolError(method + ' : pas de reponse en ' + Math.round(timeoutMs / 1000) + ' s')), timeoutMs); });
  try { return await Promise.race([p, t]); } finally { clearTimeout(to); }
}
/** Rend le debogueur des onglets inactifs (appele par l'alarme) */
export async function detachIdle() {
  for (const [tabId, st] of dbg) if (st.attached && Date.now() - st.lastUse > IDLE_DETACH_MS) { st.attached = false; try { await chrome.debugger.detach({ tabId }); } catch (e) { /* deja parti */ } }
}

// ---------- onglets et groupe de la session ----------
async function tabOf(tabId) {
  if (typeof tabId !== 'number' || !Number.isInteger(tabId)) fail('tabId manquant ou invalide : appelle d\'abord tabs_context_mcp.');
  try { return await chrome.tabs.get(tabId); } catch (e) { fail('Onglet ' + tabId + ' introuvable (ferme ?) : appelle tabs_context_mcp pour la liste a jour.'); }
}
async function groups() { const { groups = {} } = await chrome.storage.session.get('groups'); return groups; }
async function saveGroup(sid, g) { const all = await groups(); if (g) all[sid] = g; else delete all[sid]; await chrome.storage.session.set({ groups: all }); }
async function groupOf(sid) {
  const g = (await groups())[sid]; if (!g) return null;
  try { await chrome.tabGroups.get(g.groupId); return g; } catch (e) { await saveGroup(sid, null); return null; }
}
function groupTitle(stitle) { const t = String(stitle || 'session').replace(/\s+/g, ' ').trim(); return 'Kloni · ' + (t.length > 22 ? t.slice(0, 21) + '…' : t); }
// Ou ouvrir les onglets d'une session (reglage du bouton de l'extension, chrome.storage.local placement) :
//  'same'   (defaut, l’auteur 06/12 : « je veux dans la meme fenetre que mon chrome deja ouvert ») : groupe « Kloni · ... » dans SA
//           fenetre, onglet en arriere-plan (l'onglet qu'il regarde ne change pas) ;
//  'window' : une fenetre a part (comme Claude in Chrome), sans lui prendre le clavier.
async function placement() { const { placement: p = 'same' } = await chrome.storage.local.get('placement'); return p === 'window' ? 'window' : 'same'; }
async function userWindow() {
  try { const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }); if (w && w.type === 'normal' && !w.incognito) return w; } catch (e) { /* aucune */ }
  const all = (await chrome.windows.getAll({ windowTypes: ['normal'] })).filter(w => !w.incognito);
  return all[0] || null;
}
async function createGroup(sid, stitle) {
  let tabId, windowId;
  const w = (await placement()) === 'same' ? await userWindow() : null;
  if (w) { const t = await chrome.tabs.create({ windowId: w.id, url: 'about:blank', active: false }); tabId = t.id; windowId = w.id; }
  else { const win = await chrome.windows.create({ url: 'about:blank', focused: false, width: 1280, height: 860 }); tabId = win.tabs[0].id; windowId = win.id; }
  const groupId = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId } });
  await chrome.tabGroups.update(groupId, { title: groupTitle(stitle), color: 'orange', collapsed: false });
  const g = { groupId, windowId, fresh: tabId };
  await saveGroup(sid, g);
  try { await attach(tabId); } catch (e) { /* rien */ }
  return g;
}
async function groupTabs(g) { return (await chrome.tabs.query({ groupId: g.groupId })).sort((a, b) => a.index - b.index); }
function tabsJson(g, tabs, lent) {
  const list = tabs.map(t => ({ tabId: t.id, title: t.title || '', url: t.url || t.pendingUrl || '', active: t.active || undefined }));
  if (lent && !tabs.some(t => t.id === lent.id)) list.push({ tabId: lent.id, title: lent.title || '', url: lent.url || '', lent: true, note: 'onglet CONFIE par l\'utilisateur (deja connecte) : travaille dessus, ne le ferme pas (tabs_close_mcp le rend seulement)' });
  return JSON.stringify({ tabGroupId: g ? g.groupId : null, availableTabs: list }, null, 1);
}
// ---------- Onglet confie par l'utilisateur (popup : « Donner cet onglet a une session ») ----------
// La session travaille dans l'onglet DEJA ouvert et connecte de l'utilisateur, au lieu d'en ouvrir un neuf (plus de reconnexion, codes SMS...).
async function lentMap() { const { lent = {} } = await chrome.storage.session.get('lent'); return lent; }
async function setLent(sid, tabId) { const l = await lentMap(); if (tabId == null) delete l[sid]; else l[sid] = tabId; await chrome.storage.session.set({ lent: l }); }
async function lentTab(sid) { const id = (await lentMap())[sid]; if (id == null) return null; try { return await chrome.tabs.get(id); } catch (e) { await setLent(sid, null); return null; } }
export async function lendTab(sid, tabId) { await tabOf(tabId); await setLent(sid, tabId); }
export async function unlendTab(sid) { await setLent(sid, null); }

async function openDataUrl(tabId, url) {
  const m = /^data:([^,;]*)((?:;[^,;]*)*?)(;base64)?,(.*)$/is.exec(url);
  if (!m) fail('adresse data: illisible');
  const mime = (m[1] || 'text/plain').toLowerCase();
  let body; try { body = m[3] ? atob(m[4]) : decodeURIComponent(m[4]); } catch (e) { fail('adresse data: mal encodee'); }
  if (m[3]) body = new TextDecoder().decode(Uint8Array.from(body, c => c.charCodeAt(0))); // octets UTF-8 -> texte
  const html = mime === 'text/html' ? body : /^image\//.test(mime) ? '<img src="' + url.replace(/"/g, '%22') + '">' : '<pre>' + body.replace(/[<&]/g, c => c === '<' ? '&lt;' : '&amp;') + '</pre>';
  await chrome.tabs.update(tabId, { url: 'about:blank' });
  await waitLoad(tabId, 10000);
  const r = await cdp(tabId, 'Runtime.evaluate', { expression: 'document.open();document.write(' + JSON.stringify(html) + ');document.close();true', awaitPromise: false, returnByValue: true }, 15000);
  if (r && r.exceptionDetails) fail('Contenu data: : ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
}
// Attente du chargement : « complete », OU au-dela de 8 s une page deja LISIBLE (DOM pret : readyState interactive) — mesure 06/12,
// une navigation reelle a pris 18,6 s a attendre la fin de toutes les images/publicites d'une page deja utilisable.
// Page de connexion / code ? (mot de passe visible, champ code a usage unique) : KloniDesk previent l'utilisateur
async function loginCheck(tabId) {
  try { const r = await agent(tabId, 'loginCheck'); return r && (r.password || r.otp) ? r : null; } catch (e) { return null; }
}
async function waitLoad(tabId, ms) {
  const t0 = Date.now();
  await sleep(250);
  while (Date.now() - t0 < ms) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) return null;
    if (t.status === 'complete') return t;
    if (Date.now() - t0 > 8000) {
      let rs = ''; try { const r = await chrome.scripting.executeScript({ target: { tabId }, func: () => document.readyState }); rs = r[0] && r[0].result; } catch (e) { /* pas encore de document */ }
      if (rs === 'interactive' || rs === 'complete') return t;
    }
    await sleep(200);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

// ---------- page : agent injecte ----------
const AGENT_MS = 25000;
async function agent(tabId, op, args) {
  await tabOf(tabId);
  let r;
  let v;
  { const st = dbg.get(tabId); if (st && st.dlg) await answerDialog(tabId, st); }
  try {
    let to; const late = new Promise((_, rej) => { to = setTimeout(() => rej(new ToolError('La page ne repond pas depuis ' + AGENT_MS / 1000 + ' s (calcul en cours, ou boite de dialogue ouverte) : reessaie, ou recharge-la avec navigate.')), op === 'setFiles' || op === 'dropFiles' ? 80000 : AGENT_MS); });
    try { r = await Promise.race([chrome.scripting.executeScript({ target: { tabId }, func: pageAgent, args: [op, args || {}], world: 'ISOLATED' }), late]); } finally { clearTimeout(to); }
    v = r && r[0] && r[0].result;
  } catch (e) {
    if (e instanceof ToolError) throw e;
    // Mesure 06/12 (PC-C) : une page ouverte depuis une adresse data: (about:blank ecrit par l'extension) herite de l'ORIGINE de
    // l'extension => « Cannot access contents of url chrome-extension://... ». Le protocole DevTools, lui, peut y executer l'agent.
    let ev;
    try { ev = await cdp(tabId, 'Runtime.evaluate', { expression: '(' + pageAgent.toString() + ')(' + JSON.stringify(op) + ',' + JSON.stringify(args || {}) + ')', returnByValue: true, awaitPromise: true }, 30000); }
    catch (e2) { fail('Page inaccessible (' + e.message + '). Page Chrome interne ou en cours de chargement ?'); }
    if (ev.exceptionDetails) fail('Page inaccessible : ' + ((ev.exceptionDetails.exception && ev.exceptionDetails.exception.description) || ev.exceptionDetails.text));
    v = ev.result && ev.result.value;
  }
  if (!v) fail('Pas de reponse de la page (en cours de chargement ?)');
  if (v.error) fail(v.error);
  return v;
}

// ---------- capture ----------
function b64OfBuf(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
// Onglet en arriere-plan : Chrome n'y affiche plus rien, et Page.captureScreenshot attend une image qui ne vient parfois jamais (mesure
// 24/12 : une capture sur deux bloquee en vraie fenetre, jusqu'a 15 s sur les Chrome de l'utilisateur, la suivante en 60 ms ; 400 captures
// reelles : 3,3 s en mediane). Un flux d'image minuscule ouvert PENDANT le geste fait produire les images : 50 ms a chaque fois.
async function withFrames(tabId, fn) {
  const st = await attach(tabId);
  st.cast = (st.cast || 0) + 1;
  if (st.cast === 1) { try { await cdp(tabId, 'Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 16, maxHeight: 16, everyNthFrame: 1000 }, 3000); } catch (e) { /* page speciale : comme avant */ } }
  try { return await fn(); }
  finally { if (--st.cast === 0 && st.attached) chrome.debugger.sendCommand({ tabId }, 'Page.stopScreencast').catch(() => {}); }
}
const SHOT_LATE_MS = 1500;
function snap(tabId, params) {
  return withFrames(tabId, async () => {
    const one = () => cdp(tabId, 'Page.captureScreenshot', params, 15000);
    const p1 = one(); let to;
    const r = await Promise.race([p1, new Promise(ok => { to = setTimeout(() => ok(null), SHOT_LATE_MS); })]); clearTimeout(to);
    return r || Promise.any([p1, one()]).catch(e => { throw (e.errors && e.errors[0]) || e; }); // la 2e demande debloque la 1re
  });
}
async function capture(tabId, region, scale) {
  const m = await cdp(tabId, 'Page.getLayoutMetrics', {}, 8000);
  const vv = m.cssVisualViewport || m.visualViewport;
  const vw = Math.round(vv.clientWidth), vh = Math.round(vv.clientHeight);
  let rx = 0, ry = 0, rw = vw, rh = vh;
  if (region) {
    if (!Array.isArray(region) || region.length !== 4) fail('region = [x0, y0, x1, y1]');
    let [x0, y0, x1, y1] = region.map(Number);
    x0 = Math.max(0, Math.min(vw, x0)); x1 = Math.max(0, Math.min(vw, x1)); y0 = Math.max(0, Math.min(vh, y0)); y1 = Math.max(0, Math.min(vh, y1));
    if (x1 - x0 < 2 || y1 - y0 < 2) fail('region vide ou hors de la fenetre (' + vw + 'x' + vh + ')');
    rx = x0; ry = y0; rw = x1 - x0; rh = y1 - y0;
  }
  const shot = { format: 'jpeg', quality: 85, clip: { x: vv.pageX + rx, y: vv.pageY + ry, width: rw, height: rh, scale: 1 }, captureBeyondViewport: false };
  let r;
  try { r = await snap(tabId, shot); }
  catch (e) {
    // fenetre cachee / reduite : Chrome ne dessine plus la page. On la montre SANS lui donner le clavier, puis on reessaie.
    const t = await tabOf(tabId);
    try { const w = await chrome.windows.get(t.windowId); if (w.state === 'minimized') await chrome.windows.update(t.windowId, { state: 'normal', focused: false }); } catch (e2) { /* rien */ }
    // fenetre a part : on peut montrer l'onglet ; dans la fenetre de l'utilisateur, JAMAIS lui changer l'onglet qu'il regarde
    if (!t.active && (await placement()) === 'window') await chrome.tabs.update(tabId, { active: true });
    r = await snap(tabId, shot);
  }
  // taille rendue : cadre CSS (1 px image = 1 px CSS) borne a MAX_EDGE ; zoom = agrandi jusqu'a 4x pour voir les details
  let k = region ? Math.min(4, MAX_EDGE / Math.max(rw, rh)) : Math.min(1, MAX_EDGE / Math.max(rw, rh));
  const s = Math.max(0.1, Math.min(1, Number(scale) || 1)); k *= s;
  const W = Math.max(1, Math.round(rw * k)), H = Math.max(1, Math.round(rh * k));
  const blob = await (await fetch('data:image/jpeg;base64,' + r.data)).blob();
  const bmp = await createImageBitmap(blob);
  let data = r.data;
  if (bmp.width !== W || bmp.height !== H) {
    const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, W, H);
    data = b64OfBuf(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer());
  }
  bmp.close && bmp.close();
  return { data, W, H, vw, vh, rx, ry, rw, rh, k };
}

// ---------- souris / clavier ----------
const MOUSE_ACK_MS = 600;
// Evenement souris. Mode 'await' = attendre l'accuse de Chrome (ancien comportement) ; sinon on attend au plus MOUSE_ACK_MS :
// l'evenement est deja parti, seul l'accuse traine quand la fenetre est recouverte (Windows). Duree reelle de l'accuse notee (diagnostic).
// Brain 10/12 : element REELLEMENT actif (shadow DOM et iframes du meme site traverses) : mot de passe / code a usage unique => 'password' ;
// iframe d'un AUTRE site (illisible : peut etre un champ de paiement ou de connexion) => 'frame'. Sert a refuser la saisie au clavier.
// Champ actif = mot de passe / code ? (Brain 2, 10/12, relecteur Google) : verification depuis le monde ISOLE de l'extension (la page ne
// peut pas tromper activeElement), Shadow DOM FERME compris (chrome.dom.openOrClosedShadowRoot), et dans les cadres d'autres sites : un
// chat de support (textarea) reste PERMIS, seul un vrai champ mot de passe / code est refuse. Repli : l'ancienne verification par CDP.
function protFrameProbe() {
  const sr = e => { if (e.shadowRoot) return e.shadowRoot; try { return chrome.dom && chrome.dom.openOrClosedShadowRoot ? chrome.dom.openOrClosedShadowRoot(e) : null; } catch (x) { return null; } };
  let e = document.activeElement, n = 0;
  while (e && n++ < 32) {
    const r = sr(e); if (r && r.activeElement) { e = r.activeElement; continue; }
    const t = (e.localName || '').toLowerCase();
    if (t === 'iframe' || t === 'frame' || t === 'object' || t === 'embed') { let cd = null; try { cd = e.contentDocument; } catch (x) { /* autre site */ } if (!cd) return 'iframe'; e = cd.activeElement; continue; } // <object>/<embed> creent aussi un sous-cadre (Brain 2)
    break;
  }
  if (!e) return '';
  return (e.localName || '').toLowerCase() === 'input' && (String(e.type || '').toLowerCase() === 'password' || /one-time-code|current-password|new-password/i.test(e.getAttribute('autocomplete') || '')) ? 'password' : ''; // « oeil » : type=text mais autocomplete=current-password
}
async function activeProtectionCdp(tabId) {
  const r = await cdp(tabId, 'Runtime.evaluate', { expression: `(() => { let e = document.activeElement, n = 0; while (e) { if (n++ >= 32) return 'unknown'; if (e.shadowRoot && e.shadowRoot.activeElement) { e = e.shadowRoot.activeElement; continue; } if (e.tagName === 'IFRAME' || e.tagName === 'FRAME' || e.tagName === 'OBJECT' || e.tagName === 'EMBED') { let cd = null; try { cd = e.contentDocument; } catch (x) { /* autre site */ } if (!cd) return ''; e = cd.activeElement; continue; } break; } if (!e) return ''; return e.tagName === 'INPUT' && (e.type === 'password' || /one-time-code|current-password|new-password/i.test(e.getAttribute('autocomplete') || '')) ? 'password' : ''; })()`, returnByValue: true }, 8000).catch(() => null);
  return r && r.result && typeof r.result.value === 'string' ? r.result.value : 'unknown'; // echec de la verification = REFUS (jamais « tout va bien »)
}
async function activeProtection(tabId) {
  let res = null;
  try { res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: 'ISOLATED', func: protFrameProbe }); } catch (e) { res = null; }
  if (!Array.isArray(res) || !res.length) return activeProtectionCdp(tabId); // page non injectable (data:, about:blank vide...) : ancienne verification
  const top = res.find(x => x.frameId === 0);
  if (!top || typeof top.result !== 'string') return activeProtectionCdp(tabId);
  if (top.result !== 'iframe') return top.result;
  // le curseur est dans un cadre d'un AUTRE site : refus seulement si un de ces cadres a un mot de passe / code actif (chat, widgets = permis)
  return res.some(x => x.frameId !== 0 && x.result === 'password') ? 'password' : '';
}
const PROT_MSG = { password: 'Refuse : le champ actif est un mot de passe ou un code a usage unique. Seul l\'utilisateur les saisit (KloniDesk l\'a prevenu) : attends qu\'il ait fini.', frame: 'Refuse : le champ actif est dans un cadre qui ressemble a une connexion ou un paiement (autre site) : saisie a faire par l\'utilisateur.', unknown: 'Refuse : impossible de verifier que le champ actif n\'est pas un mot de passe (reessaie ; sinon saisie a faire par l\'utilisateur).' };
async function mouse(tabId, type, x, y, extra, mode) {
  await attach(tabId);
  const t0 = Date.now();
  const p = chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', Object.assign({ type, x, y, button: 'none', pointerType: 'mouse' }, extra || {}));
  const st = dbg.get(tabId);
  p.then(() => { if (st) { st.lastAck = Date.now() - t0; st.acks = (st.acks || []).concat(st.lastAck).slice(-20); } }, () => {});
  if (mode === 'await') { await p; return; }
  let to, err = null;
  await Promise.race([p.catch(e => { err = e; }), new Promise(r => { to = setTimeout(r, MOUSE_ACK_MS); })]);
  clearTimeout(to);
  if (err) throw new ToolError('Souris : ' + err.message);
}
async function pointFor(tabId, inp, what) {
  if (inp.ref) { const p = await agent(tabId, 'point', { ref: inp.ref }); return [p.x, p.y, p]; }
  if (Array.isArray(inp.coordinate) && inp.coordinate.length === 2) return [Number(inp.coordinate[0]), Number(inp.coordinate[1])];
  fail((what || 'Cette action') + ' demande coordinate [x, y] ou ref.');
}
async function click(tabId, x, y, button, count, mods, mode) {
  await mouse(tabId, 'mouseMoved', x, y, { modifiers: mods }, mode);
  for (let i = 1; i <= count; i++) {
    await mouse(tabId, 'mousePressed', x, y, { button, clickCount: i, buttons: button === 'right' ? 2 : 1, modifiers: mods }, mode);
    await mouse(tabId, 'mouseReleased', x, y, { button, clickCount: i, buttons: 0, modifiers: mods }, mode);
  }
}
async function key(tabId, combo) {
  const k = parseCombo(combo);
  const base = { modifiers: k.modifiers, key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode };
  await cdp(tabId, 'Input.dispatchKeyEvent', Object.assign({ type: k.text ? 'keyDown' : 'rawKeyDown', text: k.text, unmodifiedText: k.text, commands: k.commands }, base), 10000);
  await cdp(tabId, 'Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base), 10000);
}

// Liste deroulante faite maison (div / bouton role=combobox) : l'ouvrir par un vrai clic, attendre ses choix, cliquer le bon
async function pickFromList(tabId, ref, value) {
  let o = await agent(tabId, 'option', { ref, value });
  if (o.x == null) {
    const p = await agent(tabId, 'point', { ref }); await click(tabId, p.x, p.y, 'left', 1, 0);
    for (let i = 0; i < 12 && o.x == null; i++) { await sleep(200); o = await agent(tabId, 'option', { ref, value }); }
  }
  if (o.x == null) fail(o.n ? 'Choix « ' + value + ' » absent de cette liste (elle est ouverte). Choix visibles : ' + o.seen + (o.n > 40 ? '… Tape au clavier pour filtrer.' : '') : 'Liste faite maison : ouverte par un clic, mais aucun choix reconnu. Prends une capture et clique le choix.');
  await click(tabId, o.x, o.y, 'left', 1, 0); await sleep(200);
  return { text: 'Choisi « ' + o.name + ' » dans ' + ref + (o.cov ? ' (⚠️ choix recouvert par ' + o.cov + ' : verifie)' : '') };
}

// ---------- l'outil computer ----------
async function computer(inp, ctx) {
  const tabId = inp.tabId; await tabOf(tabId);
  const a = inp.action;
  const mods = inp.modifiers ? parseModifiers(inp.modifiers) : 0;
  switch (a) {
    case 'screenshot': case 'zoom': {
      const c = await capture(tabId, a === 'zoom' ? (inp.region || fail('zoom demande region [x0, y0, x1, y1]')) : null, inp.scale);
      const t = await chrome.tabs.get(tabId);
      const note = a === 'zoom'
        ? 'Zoom sur la zone ' + c.rx + ',' + c.ry + ' -> ' + (c.rx + c.rw) + ',' + (c.ry + c.rh) + ' (image ' + c.W + 'x' + c.H + '). Pour cliquer, reste dans le cadre de la fenetre ' + c.vw + 'x' + c.vh + '.'
        : 'Capture de l\'onglet ' + tabId + ' (' + (t.url || '').slice(0, 120) + ') : fenetre ' + c.vw + 'x' + c.vh + ' px' + (Math.abs(c.k - 1) > 0.01 ? ', image reduite a ' + c.W + 'x' + c.H + ' : donne TOUJOURS les coordonnees dans le cadre ' + c.vw + 'x' + c.vh + ' (multiplie par ' + (1 / c.k).toFixed(3) + ').' : ' (1 px image = 1 px de coordonnees).');
      return { content: [txt(note), { type: 'image', data: c.data, mimeType: 'image/jpeg' }], shot: true };
    }
    case 'left_click': case 'right_click': case 'double_click': case 'triple_click': {
      const [x, y, pt] = await pointFor(tabId, inp, a);
      const t0 = Date.now(), mode = inp._clickMode || 'race';
      if (mode === 'nofocus') { try { await cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false }); } catch (e) { /* rien */ } }
      if (mode === 'js') await agent(tabId, 'jsClick', { x, y, count: a === 'double_click' ? 2 : a === 'triple_click' ? 3 : 1, button: a === 'right_click' ? 2 : 0 });
      else await click(tabId, x, y, a === 'right_click' ? 'right' : 'left', a === 'double_click' ? 2 : a === 'triple_click' ? 3 : 1, mods, mode === 'nofocus' ? 'race' : mode);
      if (mode === 'nofocus') { try { await cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (e) { /* rien */ } }
      ctx.ms = Date.now() - t0;
      ctx.frame = { kind: 'click', x, y, label: a.replace('_', ' ') };
      return { content: [txt((a === 'left_click' ? 'Clic' : a === 'right_click' ? 'Clic droit' : a === 'double_click' ? 'Double-clic' : 'Triple-clic') + ' en (' + Math.round(x) + ', ' + Math.round(y) + ')' + (inp.ref ? ' sur ' + inp.ref : '') + (inp._clickMode ? ' [' + inp._clickMode + ' ' + ctx.ms + ' ms]' : '')
        + (pt && pt.cov ? '\n⚠️ Element RECOUVERT : c\'est ' + pt.cov + ' qui a recu le clic. Ferme ou deplace ce qui le cache, puis recommence.' : pt && pt.warn ? '\n⚠️ ' + pt.warn : ''))] };
    }
    case 'hover': {
      const [x, y] = await pointFor(tabId, inp, 'hover');
      await mouse(tabId, 'mouseMoved', x, y, { modifiers: mods });
      const tb = await chrome.tabs.get(tabId); if (!tb.active) { try { await agent(tabId, 'hover', { x, y }); } catch (e) { /* page sans agent */ } } // onglet en arriere-plan : survol de secours
      return { content: [txt('Souris sur (' + Math.round(x) + ', ' + Math.round(y) + ')')] };
    }
    case 'left_click_drag': {
      const s = inp.start_coordinate, e = inp.coordinate;
      if (!Array.isArray(s) || !Array.isArray(e)) fail('left_click_drag demande start_coordinate et coordinate');
      await mouse(tabId, 'mouseMoved', s[0], s[1]);
      await mouse(tabId, 'mousePressed', s[0], s[1], { button: 'left', clickCount: 1, buttons: 1, modifiers: mods });
      for (let i = 1; i <= 12; i++) { await mouse(tabId, 'mouseMoved', s[0] + (e[0] - s[0]) * i / 12, s[1] + (e[1] - s[1]) * i / 12, { button: 'left', buttons: 1, modifiers: mods }); await sleep(16); }
      await mouse(tabId, 'mouseReleased', e[0], e[1], { button: 'left', clickCount: 1, buttons: 0, modifiers: mods });
      ctx.frame = { kind: 'drag', x: e[0], y: e[1], x0: s[0], y0: s[1], label: 'glisser' };
      return { content: [txt('Glisse de (' + s[0] + ', ' + s[1] + ') a (' + e[0] + ', ' + e[1] + ')')] };
    }
    case 'type': {
      if (typeof inp.text !== 'string') fail('type demande text');
      { const pr = await activeProtection(tabId); if (pr) fail(PROT_MSG[pr]); } // jamais dans un mot de passe / code (cadres d'autres sites permis depuis 1.0.20)
      await cdp(tabId, 'Input.insertText', { text: inp.text }, 20000);
      ctx.frame = { kind: 'type', label: 'saisie' };
      return { content: [txt('Tape ' + inp.text.length + ' caractere(s)')] };
    }
    case 'key': {
      if (!inp.text) fail('key demande text (ex. "Enter", "ctrl+a", "Tab Tab")');
      const seq = String(inp.text).trim().split(/\s+/);
      const n = Math.max(1, Math.min(100, Number(inp.repeat) || 1));
      const writes = k => { if (/^(ctrl|control|cmd|meta|command)\+v$|^shift\+insert$/i.test(k)) return true; try { return !!parseCombo(k).text; } catch (e) { return false; } }; // touche qui ECRIT un caractere (pas Entree, Tab, ctrl+a...) ; COLLER ecrit aussi (Brain 2)
      // controle AVANT CHAQUE touche qui ecrit (Brain 2, 10/12) : « Tab 1 2 3 » deplacait le curseur dans un mot de passe apres un controle unique
      for (let r = 0; r < n; r++) for (const k of seq) { if (writes(k)) { const pr = await activeProtection(tabId); if (pr) fail(PROT_MSG[pr]); } try { await key(tabId, k); } catch (e) { fail(e.message); } }
      ctx.frame = { kind: 'key', label: inp.text };
      return { content: [txt('Touche(s) ' + seq.join(' ') + (n > 1 ? ' x' + n : ''))] };
    }
    case 'scroll': {
      const dir = inp.scroll_direction; if (!/^(up|down|left|right)$/.test(dir || '')) fail('scroll demande scroll_direction up|down|left|right');
      let x, y;
      if (inp.coordinate || inp.ref) [x, y] = await pointFor(tabId, inp, 'scroll');
      else { const i = await agent(tabId, 'info'); x = Math.round(i.w / 2); y = Math.round(i.h / 2); }
      const n = Math.max(1, Math.min(10, Number(inp.scroll_amount) || 3)) * 100;
      await agent(tabId, 'scrollMark', { x, y }).catch(() => null);
      let d = null;
      await withFrames(tabId, async () => {
        await mouse(tabId, 'mouseWheel', x, y, { deltaX: dir === 'left' ? -n : dir === 'right' ? n : 0, deltaY: dir === 'up' ? -n : dir === 'down' ? n : 0, modifiers: mods });
        await sleep(300); // defilement anime
        d = await agent(tabId, 'scrollDelta').catch(() => null);
      });
      ctx.frame = { kind: 'scroll', label: 'defile ' + dir };
      return { content: [txt('Defile ' + dir + ' en (' + x + ', ' + y + ')' + (d ? ' : ' + d.text : ''))] };
    }
    case 'scroll_to': {
      if (!inp.ref) fail('scroll_to demande ref');
      const p = await agent(tabId, 'scrollTo', { ref: inp.ref });
      return { content: [txt(inp.ref + ' amene a l\'ecran, centre en (' + p.x + ', ' + p.y + ')')] };
    }
    case 'wait': {
      const d = Math.max(0, Math.min(10, Number(inp.duration) || 1));
      await sleep(d * 1000);
      return { content: [txt('Attendu ' + d + ' s')] };
    }
    default: fail('action inconnue : ' + a);
  }
}

// ---------- console / reseau ----------
function readConsole(st, inp, url) {
  let re = null; if (inp.pattern) { try { re = new RegExp(inp.pattern, 'i'); } catch (e) { fail('pattern invalide : ' + e.message); } }
  const o = originOf(url);
  let list = st.console.filter(m => !o || m.origin === o || !m.origin);
  if (inp.onlyErrors) list = list.filter(m => /error|exception|assert/.test(m.type));
  if (re) list = list.filter(m => re.test(m.text) || re.test(m.type));
  const lim = Math.max(1, Math.min(2000, Number(inp.limit) || 100));
  const total = list.length; list = list.slice(-lim);
  if (inp.clear) st.console = [];
  if (!list.length) return 'Aucun message' + (re ? ' pour « ' + inp.pattern + ' »' : '') + ' (journal depuis que KloniDesk suit cet onglet, domaine ' + (o || '?') + ').';
  return (total > list.length ? '[' + list.length + ' derniers sur ' + total + ']\n' : '') + list.map(m => '[' + new Date(m.at).toISOString().slice(11, 19) + '] ' + m.type.toUpperCase() + ' ' + String(m.text).slice(0, 2000) + (m.src ? '  (' + m.src.slice(-120) + ')' : '')).join('\n');
}
function readNet(st, inp) {
  let list = [...st.net.values()];
  if (inp.urlPattern) list = list.filter(r => redact(r.url).includes(inp.urlPattern));
  const lim = Math.max(1, Math.min(2000, Number(inp.limit) || 100));
  const total = list.length; list = list.slice(-lim);
  if (inp.clear) st.net.clear();
  if (!list.length) return 'Aucune requete' + (inp.urlPattern ? ' contenant « ' + inp.urlPattern + ' »' : '') + ' (depuis que KloniDesk suit cet onglet).';
  return (total > list.length ? '[' + list.length + ' dernieres sur ' + total + ']\n' : '') + list.map(r => r.method + ' ' + (r.status == null ? '…' : r.status) + ' ' + (r.type || '') + ' ' + redact(r.url).slice(0, 500) + (r.mime ? ' [' + r.mime + ']' : '')).join('\n');
}

// ---------- point d'entree : un appel d'outil venu de KloniDesk ----------
// cmd = { tool, input, sid, stitle } -> { content: [...] } ; erreur = ToolError (message clair pour le modele)
// Enveloppe : ce que la page a dit (boites de dialogue) et les onglets qu'elle a ouverts s'ajoutent a la reponse de l'outil
export async function runTool(cmd) {
  const id = cmd.input && cmd.input.tabId, gestes = /^(computer|javascript_tool|form_input)$/.test(cmd.tool) && Number.isInteger(id), t0 = Date.now();
  let front = null, grp = -1;
  if (gestes) { const tb = await chrome.tabs.get(id).catch(() => null); if (tb) grp = tb.groupId; if (tb && !tb.active) front = (await chrome.tabs.query({ active: true, windowId: tb.windowId }))[0] || null; }
  const st0 = dbg.get(id); if (st0) st0.busy = (st0.busy || 0) + 1;
  const extras = async () => {
    const st = dbg.get(id), out = [];
    if (st0) st0.busy--;
    if (st) { st.lastTool = Date.now(); if (st.said && st.said.length) out.push(...st.said.splice(0).map(x => '⚠️ ' + x)); }
    if (gestes) for (const b of born.filter(x => x.at >= t0)) {
      const n = await chrome.tabs.get(b.id).catch(() => null); if (!n || !(b.opener === id || (grp !== -1 && n.groupId === grp))) continue;
      born.splice(born.indexOf(b), 1);
      if (front && n.active && n.windowId === front.windowId) await chrome.tabs.update(front.id, { active: true }).catch(() => {}); // l'onglet que l'utilisateur regarde ne change pas
      out.push('Nouvel onglet ' + n.id + ' ouvert par ce geste : ' + (n.pendingUrl || n.url || '').slice(0, 200) + ' (travaille dedans avec ce tabId)');
    }
    return out.length ? '\n' + out.join('\n') : '';
  };
  let r;
  try { r = await runOne(cmd); } catch (e) { const x = await extras(); if (x && e instanceof ToolError) e.message += x; throw e; }
  const x = await extras();
  if (x) { const c = (r.content || []).find(y => y.type === 'text'); if (c) c.text += x; else (r.content || (r.content = [])).push(txt(x.trim())); }
  return r;
}
async function runOne(cmd) {
  const inp = cmd.input || {}, sid = String(cmd.sid || 'default'), ctx = {};
  if (typeof inp.tabId === 'number' && !/^(tabs_close_mcp|close_group|show_tab|navigate)$/.test(cmd.tool)) { const tb = await chrome.tabs.get(inp.tabId).catch(() => null); const h = tb && blockedHost(tb.url || tb.pendingUrl || ''); if (h) refuseBlocked(h); }
  switch (cmd.tool) {
    case 'tabs_context_mcp': {
      let g = await groupOf(sid); const lt = await lentTab(sid);
      if (!g && lt) return { content: [txt(tabsJson(null, [], lt))] }; // onglet confie : pas besoin d'en ouvrir un
      if (!g) {
        if (!inp.createIfEmpty) return { content: [txt('Aucun groupe d\'onglets pour cette session. Appelle tabs_context_mcp avec createIfEmpty: true, ou tabs_create_mcp.')] };
        g = await createGroup(sid, cmd.stitle);
      }
      const tabs = await groupTabs(g);
      return { content: [txt(tabsJson(g, tabs, lt))] };
    }
    case 'tabs_create_mcp': {
      let g = await groupOf(sid);
      if (!g) { g = await createGroup(sid, cmd.stitle); const t = await chrome.tabs.get(g.fresh); return { content: [txt('Nouvel onglet ' + t.id + ' (groupe neuf de la session).\n' + tabsJson(g, await groupTabs(g)))] }; }
      const t = await chrome.tabs.create({ windowId: g.windowId, url: 'about:blank', active: (await placement()) === 'window' });
      await chrome.tabs.group({ tabIds: [t.id], groupId: g.groupId });
      try { await attach(t.id); } catch (e) { /* rien */ }
      return { content: [txt('Nouvel onglet ' + t.id + '.\n' + tabsJson(g, await groupTabs(g)))] };
    }
    case 'tabs_close_mcp': {
      const t = await tabOf(inp.tabId);
      if ((await lentMap())[sid] === t.id) { await setLent(sid, null); return { content: [txt('Onglet ' + t.id + ' rendu a l\'utilisateur (il reste ouvert chez lui).')] }; }
      await chrome.tabs.remove(t.id);
      dbg.delete(t.id);
      const g = await groupOf(sid);
      return { content: [txt('Onglet ' + t.id + ' ferme.' + (g ? '\n' + tabsJson(g, await groupTabs(g)) : ' Le groupe de la session est vide (Chrome l\'a retire).'))] };
    }
    case 'navigate': {
      let url = String(inp.url || '').trim(); if (!url) fail('url manquante');
      let tabId = inp.tabId, extra = '';
      if (tabId == null) {
        if (/^(back|forward)$/i.test(url)) fail('tabId obligatoire pour back / forward');
        let g = await groupOf(sid); if (!g) g = await createGroup(sid, cmd.stitle);
        const tabs = await groupTabs(g); tabId = tabs[0].id; extra = '\n' + tabsJson(g, tabs);
      }
      await tabOf(tabId);
      if (/^back$/i.test(url)) await chrome.tabs.goBack(tabId);
      else if (/^forward$/i.test(url)) await chrome.tabs.goForward(tabId);
      else {
        if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
        if (/^javascript:/i.test(url)) fail('javascript: interdit dans navigate : utilise javascript_tool');
        { const h = blockedHost(url); if (h) refuseBlocked(h); }
        // data: : Chrome refuse qu'une extension y envoie un onglet, par tabs.update (l'onglet reste sur about:blank) comme par le
        // protocole DevTools (net::ERR_ABORTED), mesure 06/12. => page vierge, puis on y ECRIT le contenu (scripts compris).
        if (/^data:/i.test(url)) await openDataUrl(tabId, url);
        else { try { await attach(tabId); } catch (e) { /* page interne : pas de journal */ } await chrome.tabs.update(tabId, { url }); }
      }
      const t = await waitLoad(tabId, 30000);
      { const h = t && blockedHost(t.url || ''); if (h) { await chrome.tabs.update(tabId, { url: 'about:blank' }).catch(() => {}); refuseBlocked(h + ', atteint par redirection'); } }
      ctx.frame = { kind: 'nav', label: 'aller a ' + (t ? t.url : url).slice(0, 60) };
      ctx.login = await loginCheck(tabId);
      return { content: [txt('Onglet ' + tabId + ' : ' + (t ? t.url : url) + (t && t.title ? '\nTitre : ' + t.title : '') + (t && t.status !== 'complete' ? '\n(encore en chargement)' : '') + extra)], ctx };
    }
    case 'computer': {
      const r = await computer(inp, ctx); r.ctx = ctx;
      if (/click|key/.test(inp.action || '')) { await sleep(400); ctx.login = await loginCheck(inp.tabId); }
      return r;
    }
    case 'show_tab': { // « montre-moi » : l'onglet passe devant, sa fenetre aussi (seulement a la demande de l'utilisateur)
      const t = await tabOf(inp.tabId);
      await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true, drawAttention: true });
      return { content: [txt('Onglet ' + t.id + ' affiche a l\'utilisateur (' + (t.title || t.url || '').slice(0, 80) + ')')] };
    }
    case 'downloads_list': { // 1. fichiers telecharges depuis le debut de la session (date en ms)
      const since = Number(inp.since) || Date.now() - 3600000;
      const items = (await chrome.downloads.search({ orderBy: ['-startTime'], limit: 40 })).filter(d => Date.parse(d.startTime) >= since - 5000);
      return { content: [txt(items.length ? JSON.stringify(items.map(d => ({ id: d.id, nom: (d.filename || '').split(/[\\/]/).pop(), etat: d.state, octets: d.fileSize || d.totalBytes || d.bytesReceived, type: d.mime, depuis: redact(d.finalUrl || d.url).slice(0, 200), heure: d.startTime })), null, 1) : 'Aucun telechargement depuis le debut de la session.')] };
    }
    case 'download_get': { // 1. contenu d'un telechargement, pour KloniDesk (25 Mo max)
      const [d] = await chrome.downloads.search({ id: Number(inp.id) });
      if (!d) fail('Telechargement ' + inp.id + ' introuvable : downloads action list');
      if (d.state !== 'complete') fail('Telechargement ' + inp.id + ' pas fini (' + d.state + ')');
      // Brain 10/12 : une session ne relit QUE les fichiers telecharges depuis son debut (l'historique du profil n'est pas a elle)
      if (Number.isFinite(Number(inp.since)) && Date.parse(d.startTime) < Number(inp.since) - 5000) fail('Ce telechargement date d\'avant le debut de la session : il n\'est pas accessible (downloads action list ne montre que ceux de la session).');
      if ((d.fileSize || d.totalBytes || 0) > 25 * 1024 * 1024) fail('Fichier trop gros (' + Math.round((d.fileSize || d.totalBytes) / 1048576) + ' Mo, 25 Mo max) : refuse avant lecture');
      const name = (d.filename || 'fichier').split(/[\\/]/).pop();
      const tries = [];
      const src = d.finalUrl || d.url;
      if (!/^blob:/i.test(src)) tries.push(src);
      if (d.filename) { const pth = d.filename.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:'); tries.push(pth.startsWith('/') ? 'file://' + pth : 'file:///' + pth); }
      let buf = null; const why = [];
      for (const u of tries) {
        const disk = u.startsWith('file:');
        try {
          const r = await fetch(u, { credentials: 'include', cache: 'no-store' });
          if (!r.ok && !disk) { why.push('lien ' + r.status); continue; }
          // lecture par morceaux : arret des que 25 Mo sont depasses (un flux sans taille annoncee ne remplit pas la memoire)
          const rd = r.body && r.body.getReader ? r.body.getReader() : null; let b;
          if (rd) { const parts = []; let n = 0; for (;;) { const { value, done } = await rd.read(); if (done) break; n += value.byteLength; if (n > 25 * 1024 * 1024) { try { await rd.cancel(); } catch (e2) { /* rien */ } fail('Fichier trop gros (> 25 Mo) : lecture arretee'); } parts.push(value); } const all = new Uint8Array(n); let o = 0; for (const x of parts) { all.set(x, o); o += x.byteLength; } b = all.buffer; }
          else b = await r.arrayBuffer();
          if (d.fileSize > 0 && b.byteLength !== d.fileSize && !disk) { why.push('lien : ' + b.byteLength + ' octets au lieu de ' + d.fileSize); continue; }
          buf = b; break;
        } catch (e) { why.push((disk ? 'disque' : 'lien') + ' : ' + e.message); }
      }
      if (!buf) fail('Impossible de relire « ' + name + ' » (' + why.join(' ; ') + '). Si le lien etait a usage unique : dans chrome://extensions, KloniDesk Chrome → Details → « Autoriser l\'acces aux URL de fichier ».');
      if (buf.byteLength > 25 * 1024 * 1024) fail('Fichier trop gros (' + Math.round(buf.byteLength / 1048576) + ' Mo, 25 Mo max)');
      return { content: [txt('ok')], file: { name, mime: d.mime || 'application/octet-stream', b64: b64OfBuf(buf) } };
    }
    case 'read_page': { const r = await agent(inp.tabId, 'read', inp); return { content: [txt(r.text)] }; }
    case 'find': { if (!inp.query) fail('query manquante'); const r = await agent(inp.tabId, 'find', { query: inp.query }); return { content: [txt(r.text)] }; }
    case 'form_input': { if (!inp.ref) fail('ref manquante'); let r = await agent(inp.tabId, 'formInput', { ref: inp.ref, value: inp.value }); if (r.list) r = await pickFromList(inp.tabId, inp.ref, inp.value); ctx.frame = { kind: 'type', label: 'formulaire' }; return { content: [txt(r.text)], ctx }; }
    case 'get_page_text': { const r = await agent(inp.tabId, 'text'); return { content: [txt(r.text)] }; }
    case 'javascript_tool': {
      if (typeof inp.text !== 'string' || !inp.text.trim()) fail('text (le code) manquant');
      await tabOf(inp.tabId);
      const run = code => cdp(inp.tabId, 'Runtime.evaluate', { expression: code, replMode: true, awaitPromise: true, returnByValue: true, userGesture: true, allowUnsafeEvalBlockedByCSP: true, timeout: 30000 }, 35000);
      let r;
      try {
        r = await run(inp.text);
        // nom deja pris par la page (let m, top...) : refuse AVANT d'executer la moindre ligne (ni pile, ni promesse) => meme code dans un bloc, ou ses noms sont a lui
        const x = r.exceptionDetails;
        if (x && !x.stackTrace && x.exception && x.exception.className === 'SyntaxError' && /^SyntaxError: Identifier '[^']+' has already been declared\s*$/.test(x.exception.description || '')) r = await run('{\n' + inp.text + '\n}');
      } catch (e) {
        if (/pas de reponse en/.test(e.message)) fail('Le script n\'a pas fini en 35 s ; il CONTINUE peut-etre dans la page. Coupe les attentes en plusieurs appels (computer wait entre deux).');
        if (!/navigated or closed|context was destroyed|Cannot find context|Promise was collected/i.test(e.message)) throw e;
        const t = await waitLoad(inp.tabId, 15000); if (!t) fail('L\'onglet s\'est ferme pendant le script.');
        { const h = blockedHost(t.url || ''); if (h) { await chrome.tabs.update(inp.tabId, { url: 'about:blank' }).catch(() => {}); refuseBlocked(h + ', atteint par le script'); } }
        return { content: [txt('La page a change pendant le script (il s\'est arrete la, sans valeur a rendre).\nOnglet ' + inp.tabId + ' : ' + t.url + (t.title ? '\nTitre : ' + t.title : ''))], ctx };
      }
      if (r.exceptionDetails) { const d = r.exceptionDetails; fail('Erreur JavaScript : ' + ((d.exception && d.exception.description) || d.text || 'exception')); }
      const v = r.result || {};
      let out;
      if (v.type === 'undefined') out = 'undefined';
      else if ('value' in v) { try { out = typeof v.value === 'string' ? v.value : JSON.stringify(v.value, null, 1); } catch (e) { out = String(v.value); } }
      else out = v.description || v.unserializableValue || v.type;
      out = String(out); if (out.length > 60000) out = out.slice(0, 60000) + '\n[… tronque : ' + out.length + ' caracteres]';
      return { content: [txt(out)] };
    }
    case 'read_console_messages': { const t = await tabOf(inp.tabId); const st = await attach(t.id); return { content: [txt(readConsole(st, inp, t.url))] }; }
    case 'read_network_requests': { const t = await tabOf(inp.tabId); const st = await attach(t.id); return { content: [txt(readNet(st, inp))] }; }
    case 'resize_window': {
      const t = await tabOf(inp.tabId);
      const w = Math.round(Number(inp.width)), h = Math.round(Number(inp.height));
      if (!(w >= 200 && h >= 200)) fail('width / height invalides');
      // onglet dans la fenetre de l'utilisateur : on ne touche JAMAIS a sa fenetre, on emule la taille de la page de cet onglet
      if ((await placement()) === 'same' || !(await chrome.tabs.query({ windowId: t.windowId })).every(x => x.groupId === t.groupId)) {
        await cdp(t.id, 'Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: false }, 10000); // mobile:false = largeur de mise en page = largeur demandee, comme une vraie fenetre (mobile:true mettrait 980 px sans balise viewport)
        return { content: [txt('Page de l\'onglet ' + t.id + ' affichee en ' + w + 'x' + h + ' (emulation : la fenetre de l\'utilisateur ne bouge pas' + ')')] };
      }
      await chrome.windows.update(t.windowId, { state: 'normal' });
      const win = await chrome.windows.update(t.windowId, { width: w, height: h });
      return { content: [txt('Fenetre ' + win.width + 'x' + win.height)] };
    }
    case 'set_files': { // file_upload / upload_image : fichiers lus par KloniDesk, poses ici
      const r = inp.ref ? await agent(inp.tabId, 'setFiles', { ref: inp.ref, files: inp.files }) : await agent(inp.tabId, 'dropFiles', { x: inp.coordinate[0], y: inp.coordinate[1], files: inp.files });
      return { content: [txt(r.text)] };
    }
    case 'download': { // gif_creator export : GIF fabrique par KloniDesk, enregistre dans les Telechargements de ce PC
      const id = await chrome.downloads.download({ url: 'data:' + (inp.mime || 'application/octet-stream') + ';base64,' + inp.b64, filename: String(inp.filename || 'klonidesk.gif').replace(/[\\/:*?"<>|]/g, '_'), saveAs: false });
      return { content: [txt('Telechargement lance (id ' + id + ') : ' + inp.filename)] };
    }
    case 'close_group': { // session fermee dans KloniDesk : ses onglets (et sa fenetre, si elle n'a plus rien) partent
      await setLent(sid, null); // l'onglet confie n'est JAMAIS ferme : seulement rendu
      const g = await groupOf(sid); if (!g) return { content: [txt('aucun groupe')] };
      const tabs = await groupTabs(g); for (const t of tabs) dbg.delete(t.id);
      if (tabs.length) await chrome.tabs.remove(tabs.map(t => t.id));
      await saveGroup(sid, null);
      return { content: [txt(tabs.length + ' onglet(s) ferme(s)')] };
    }
    case '_diag': { // diagnostic (pas un outil des modeles) : etat de l'onglet, de sa fenetre, accuses de souris
      const t = await tabOf(inp.tabId); const w = await chrome.windows.get(t.windowId); const st = dbg.get(t.id) || {};
      let vis = null; try { const r = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => [document.visibilityState, document.hasFocus()] }); vis = r[0].result; } catch (e) { vis = String(e.message); }
      const lf = await chrome.windows.getLastFocused().catch(() => null);
      return { content: [txt(JSON.stringify({ v: chrome.runtime.getManifest().version, url: t.url, active: t.active, win: { state: w.state, focused: w.focused, top: w.top, left: w.left, width: w.width, height: w.height }, lastFocusedWin: lf && lf.id === w.id ? 'celle-ci' : 'une autre', vis, focusEmu: !!st.focusEmu, lastAck: st.lastAck, acks: st.acks || [] }))] };
    }
    case 'shot_after': { // image d'enregistrement GIF apres une action
      const c = await capture(inp.tabId, null, 0.6);
      return { content: [{ type: 'image', data: c.data, mimeType: 'image/jpeg' }], W: c.W, H: c.H, k: c.k };
    }
    default: fail('outil inconnu : ' + cmd.tool);
  }
}
