'use strict';
// ---------- SUPERCHROME vu de KloniDesk : le Chrome dedie (port 9333) du serveur, regarde et pilote depuis la page ----------
// Sur serveur il tourne sur l'ecran virtuel :99 que personne ne voit : la page montre son image en direct et renvoie
// clics, defilement et frappe (pour se connecter une fois, l’auteur tape LUI-MEME son mot de passe ; Claude jamais).
const SC_PORT = 9333;
// Scripts qui lancent le Chrome dedie (superchrome.sh / .cmd) : reglage `superchromeBin` (chemin sous le dossier des projets, ou absolu).
// Non regle = pas de bouton SUPERCHROME.
const SC_BIN = CONFIG.superchromeBin ? path.resolve(DEV_ROOT, String(CONFIG.superchromeBin)) : '';
async function scTabs() {
  try { return (await (await fetch('http://127.0.0.1:' + SC_PORT + '/json', { signal: AbortSignal.timeout(2000) })).json()).filter(x => x.type === 'page'); } catch (e) { return null; }
}
// Connexion CDP GARDEE par onglet pour les gestes (clic, defilement, frappe) : avant, chaque geste refaisait /json +
// une nouvelle WebSocket (deux allers-retours de plus par toucher : SUPERCHROME « lent et coince » sur le telephone, 17/11),
// et chaque fermeture effacait la taille de page posee. Fermee apres 60 s sans geste, ou a la premiere erreur.
const scConns = new Map(); // id d'onglet -> { ws, send, seen, ready }
let scTabsCache = null, scTabsAt = 0;
async function scTabsFast() { if (scTabsCache && Date.now() - scTabsAt < 3000) return scTabsCache; scTabsCache = await scTabs(); scTabsAt = Date.now(); return scTabsCache; }
function scConnOpen(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let seq = 0; const wait = new Map();
  const c = { ws, seen: Date.now(), alive: true };
  const kill = () => { if (!c.alive) return; c.alive = false; if (scConns.get(t.id) === c) scConns.delete(t.id); for (const ok of wait.values()) ok({ error: { message: 'connexion fermee' } }); wait.clear(); try { ws.close(); } catch (e) { /* ferme */ } };
  c.ready = new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = () => { kill(); ko(new Error('onglet injoignable')); }; setTimeout(() => { kill(); ko(new Error('delai')); }, 4000); });
  ws.onclose = kill;
  ws.onmessage = m => { let o; try { o = JSON.parse(String(m.data)); } catch (e) { return; } if (o.id && wait.has(o.id)) { wait.get(o.id)(o); wait.delete(o.id); } };
  c.send = (method, params) => new Promise(ok => { if (!c.alive) return ok({ error: { message: 'connexion fermee' } }); const id = ++seq; wait.set(id, ok); try { ws.send(JSON.stringify({ id, method, params: params || {} })); } catch (e) { wait.delete(id); return ok({ error: { message: e.message } }); } setTimeout(() => { if (wait.has(id)) { wait.delete(id); ok({ error: { message: 'delai' } }); } }, 8000); });
  // une taille de page posee par cette connexion disparaitrait avec elle : on la garde tant que la taille tient
  c.idle = setInterval(() => { if (!c.sized && Date.now() - c.seen > 60000) { clearInterval(c.idle); kill(); } }, 15000);
  scConns.set(t.id, c);
  return c;
}
async function scCall(tabId, calls) {
  let c = tabId && scConns.get(tabId), t;
  if (!c || !c.alive) {
    const tabs = await scTabsFast();
    if (!tabs) throw new Error('SUPERCHROME n\'est pas lance');
    t = tabs.find(x => x.id === tabId) || tabs[0];
    if (!t) throw new Error('aucun onglet');
    c = scConns.get(t.id); if (!c || !c.alive) c = scConnOpen(t);
  }
  try { await c.ready; } catch (e) { scTabsCache = null; throw e; }
  c.seen = Date.now();
  const out = []; for (const [m, p] of calls) { if (m === 'Emulation.setDeviceMetricsOverride') c.sized = true; if (m === 'Emulation.clearDeviceMetricsOverride') c.sized = false; out.push(await c.send(m, p)); }
  return { tab: t || { id: tabId }, out };
}
const SC_KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
const scHeld = new Map(); // onglet -> nombre de flux qui tiennent la taille de la page
const scReapply = new Map(); // onglet -> fonctions qui reposent la taille du flux (apres un appel court qui l'aurait effacee)
async function scInput(b) {
  const x = Math.round(Number(b.x) || 0), y = Math.round(Number(b.y) || 0);
  if (b.kind === 'click') return scCall(b.tab, [['Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }], ['Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }], ['Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }]]);
  if (b.kind === 'scroll') return scCall(b.tab, [['Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: Math.max(-2000, Math.min(2000, Number(b.dy) || 0)) }]]);
  if (b.kind === 'text') return scCall(b.tab, [['Input.insertText', { text: String(b.text || '').slice(0, 2000) }]]);
  if (b.kind === 'key' && SC_KEYS[b.key]) { const k = SC_KEYS[b.key]; return scCall(b.tab, [['Input.dispatchKeyEvent', { type: 'rawKeyDown', key: b.key, code: b.key, windowsVirtualKeyCode: k, modifiers: Number(b.mods) & 15 }], ['Input.dispatchKeyEvent', { type: 'keyUp', key: b.key, code: b.key, windowsVirtualKeyCode: k, modifiers: Number(b.mods) & 15 }]]); } // mods : Maj = 8 (selection avec les fleches)
  if (b.kind === 'nav' && /^https?:\/\//.test(String(b.url || ''))) return scCall(b.tab, [['Page.navigate', { url: String(b.url) }]]);
  if (b.kind === 'back') return scCall(b.tab, [['Runtime.evaluate', { expression: 'history.back()' }]]);
  if (b.kind === 'forward') return scCall(b.tab, [['Runtime.evaluate', { expression: 'history.forward()' }]]);
  if (b.kind === 'reload') return scCall(b.tab, [['Page.reload', { ignoreCache: false }]]);
  // Taille de la page = taille du panneau de KloniDesk (l'image remplit le cadre, sans bandes noires)
  // Un flux qui tient deja la taille de la page (appli Android, pw/ph) : on n'y touche pas. Mesure 17/11 sur serveur : une
  // connexion courte qui pose PUIS ferme sa taille remet la page en largeur bureau (1280x813) pour TOUTES les connexions,
  // y compris celle du flux (X-Page-W passe de 400 a 1280 juste apres un appel 'size').
  if ((b.kind === 'size' || b.kind === 'unsize') && scHeld.get(String(b.tab || '')) > 0) return { held: true };
  if (b.kind === 'size' || b.kind === 'unsize') setTimeout(() => { for (const f of scReapply.get(String(b.tab || '')) || []) f(); }, 600);
  if (b.kind === 'size') {
    const w = Math.max(360, Math.min(2560, Math.round(Number(b.w) || 0))), h = Math.max(300, Math.min(1600, Math.round(Number(b.h) || 0)));
    return scCall(b.tab, [['Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: false }]]);
  }
  if (b.kind === 'unsize') return scCall(b.tab, [['Emulation.clearDeviceMetricsOverride', {}]]);
  // (la taille posee par un appel court disparait a sa fermeture et emporte celle des flux : voir scStream, qui la repose)
  // Souris en 3 temps (selection de texte au glisser, double-clic = mot, triple = ligne) : appui, deplacement, relache
  const btn = b.button === 'right' ? 'right' : 'left', cc = Math.max(1, Math.min(3, Number(b.clicks) || 1));
  if (b.kind === 'down') return scCall(b.tab, [['Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }], ['Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: btn, clickCount: cc }]]);
  if (b.kind === 'move') return scCall(b.tab, [['Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: b.pressed ? 'left' : 'none', buttons: b.pressed ? 1 : 0 }]]);
  if (b.kind === 'up') return scCall(b.tab, [['Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: btn, clickCount: cc }]]);
  // Copier : le texte selectionne dans la page (ou dans le champ actif) revient a la page KloniDesk, qui le met dans le presse-papiers
  if (b.kind === 'copy' || b.kind === 'cut') {
    const r = await scCall(b.tab, [['Runtime.evaluate', { expression: '(() => { const a = document.activeElement; if (a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|url|email|tel|number)?$/i.test(a.type))) && a.selectionEnd > a.selectionStart) return a.value.slice(a.selectionStart, a.selectionEnd); return String(getSelection()); })()', returnByValue: true }]]);
    const text = (r.out[0].result && r.out[0].result.result && r.out[0].result.result.value) || '';
    if (b.kind === 'cut' && text) await scCall(b.tab, [['Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 }], ['Input.dispatchKeyEvent', { type: 'keyUp', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 }]]);
    return { text };
  }
  // Commandes d'edition (Ctrl+A, Ctrl+Z, Ctrl+Y) : passees comme commandes de l'editeur de Chrome
  const CMD = { selectAll: 'a', undo: 'z', redo: 'y' };
  if (b.kind === 'cmd' && CMD[b.cmd]) { const k = CMD[b.cmd]; return scCall(b.tab, [['Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: 'Key' + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), modifiers: 2, commands: [b.cmd] }], ['Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: 'Key' + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), modifiers: 2 }]]); }
  throw new Error('geste inconnu');
}
// Image EN DIRECT (screencast CDP) envoyee en MJPEG : l'<img> de la page se met a jour seule, image par image,
// au lieu d'une capture toutes les 0,9 s. Chrome n'envoie une image que quand la page CHANGE ; on renvoie la
// derniere toutes les 20 s pour que Cloudflare ne coupe pas le flux.
async function scStream(req, res, tabId, maxW, maxH, pageW, pageH, quality) {
  const tabs = await scTabs();
  const t = tabs && (tabs.find(x => x.id === tabId) || tabs[0]);
  if (!t) { res.writeHead(503); res.end('SUPERCHROME n\'est pas lance'); return; }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let open = true, last = null, seq = 0;
  const B = 'kloniframe';
  res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=' + B, 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
  // X-Page-W / X-Page-H = taille de la page en pixels CSS pour CETTE image (metadonnees du screencast) : l'appli Android
  // s'en sert pour convertir un toucher en clic, quelles que soient la reduction de l'image et ses bandes noires.
  let meta = '';
  // Reseau lent (telephone, Cloudflare) : on n'empile JAMAIS les images (le retard grandissait sans fin = image « coincee »).
  // Tant que le tuyau est plein, seule la DERNIERE image attend ; elle part des qu'il se libere.
  let pend = null;
  res.on('drain', () => { if (pend) { const b = pend; pend = null; part(b); } });
  const part = buf => { if (!open) return; if (res.writableLength > 150000) { pend = buf; return; } try { res.write('--' + B + '\r\nContent-Type: image/jpeg\r\n' + meta + 'Content-Length: ' + buf.length + '\r\n\r\n'); res.write(buf); res.write('\r\n'); } catch (e) { /* parti */ } };
  const keep = setInterval(() => { if (last) part(last); }, 20000);
  let held = '', reapply = null, reTimer = null, fixAt = 0;
  const stop = () => { if (!open) return; open = false; clearInterval(reTimer); if (held && reapply && scReapply.get(held)) scReapply.get(held).delete(reapply); if (held) { const n = (scHeld.get(held) || 1) - 1; if (n > 0) scHeld.set(held, n); else scHeld.delete(held); held = ''; } clearInterval(keep); try { ws.send(JSON.stringify({ id: ++seq, method: 'Page.stopScreencast' })); } catch (e) { /* ferme */ } setTimeout(() => { try { ws.close(); } catch (e) { /* ferme */ } }, 300); try { res.end(); } catch (e) { /* fini */ }
    // la fermeture d'une connexion qui tenait une taille peut remettre la vue en largeur bureau (meme sur un AUTRE onglet,
    // ex. ancien onglet ferme apres un changement d'onglet) : les flux encore ouverts reposent la leur
    if (pageW >= 300 && pageH >= 300) for (const ms of [700, 1500]) setTimeout(() => { for (const set of scReapply.values()) for (const f of set) f(); }, ms); };
  req.on('close', stop);
  ws.onerror = stop; ws.onclose = stop;
  ws.onmessage = m => {
    let o; try { o = JSON.parse(String(m.data)); } catch (e) { return; }
    if (o.method === 'Page.screencastFrame') {
      try { ws.send(JSON.stringify({ id: ++seq, method: 'Page.screencastFrameAck', params: { sessionId: o.params.sessionId } })); } catch (e) { /* ferme */ }
      const md = o.params.metadata || {};
      // Auto-reparation : une image en largeur autre que celle demandee (taille effacee par Chrome, ex. 2,8 s apres la
      // fermeture du flux d'un AUTRE onglet, mesure serveur 17/11) -> on la repose tout de suite (au plus 1 fois / 700 ms)
      if (reapply && md.deviceWidth > 0 && Math.abs(md.deviceWidth - Math.round(pageW)) > 2 && Date.now() - fixAt > 700) { fixAt = Date.now(); reapply(); }
      if (md.deviceWidth > 0 && md.deviceHeight > 0) meta = 'X-Page-W: ' + Math.round(md.deviceWidth) + '\r\nX-Page-H: ' + Math.round(md.deviceHeight) + '\r\n';
      last = Buffer.from(o.params.data, 'base64'); part(last);
    }
  };
  ws.onopen = () => {
    ws.send(JSON.stringify({ id: ++seq, method: 'Page.enable' }));
    // Taille de page demandee par l'appli (pw/ph) : posee sur la connexion du FLUX, ouverte tant qu'on regarde. Posee par
    // une connexion courte (scInput 'size'), Chrome la retire des la fermeture (mesure telephone 17/11 : page restee en largeur
    // bureau, image a bandes noires, clics decales). Retiree d'elle-meme quand le flux se ferme.
    if (pageW >= 300 && pageH >= 300) {
      held = String(t.id); scHeld.set(held, (scHeld.get(held) || 0) + 1);
      // Course mesuree sur le telephone (17/11) : un appel court `size` parti AVANT ce flux se ferme APRES lui et efface sa taille.
      // => le flux repose sa taille apres chaque appel court, et toutes les 10 s par securite.
      reapply = () => { if (open && ws.readyState === 1) ws.send(JSON.stringify({ id: ++seq, method: 'Emulation.setDeviceMetricsOverride', params: { width: Math.min(2560, Math.round(pageW)), height: Math.min(1600, Math.round(pageH)), deviceScaleFactor: 0, mobile: false } })); };
      if (!scReapply.has(held)) scReapply.set(held, new Set()); scReapply.get(held).add(reapply);
      reTimer = setInterval(reapply, 10000);
    }
    if (pageW >= 300 && pageH >= 300) ws.send(JSON.stringify({ id: ++seq, method: 'Emulation.setDeviceMetricsOverride', params: { width: Math.min(2560, Math.round(pageW)), height: Math.min(1600, Math.round(pageH)), deviceScaleFactor: 0, mobile: false } }));
    ws.send(JSON.stringify({ id: ++seq, method: 'Page.startScreencast', params: { format: 'jpeg', quality: Math.max(30, Math.min(90, Number(quality) || 72)), maxWidth: Math.min(2560, maxW || 1600), maxHeight: Math.min(1600, maxH || 1000), everyNthFrame: 1 } }));
  };
}
// Onglets : nouveau, fermer, mettre devant (points d'entree HTTP du port de debogage)
async function scTabOp(b) {
  const base = 'http://127.0.0.1:' + SC_PORT;
  if (b.op === 'new') { const u = /^https?:\/\//.test(String(b.url || '')) ? String(b.url) : 'about:blank'; const r = await fetch(base + '/json/new?' + u, { method: 'PUT', signal: AbortSignal.timeout(5000) }); return (await r.json()).id; }
  if (!/^[A-F0-9]{8,64}$/i.test(String(b.tab || ''))) throw new Error('onglet invalide');
  if (b.op === 'close') { await fetch(base + '/json/close/' + b.tab, { signal: AbortSignal.timeout(5000) }); return b.tab; }
  if (b.op === 'activate') {
    await fetch(base + '/json/activate/' + b.tab, { signal: AbortSignal.timeout(5000) });
    // Mesure telephone (17/11, 1.6.0) : apres un changement d'onglet, la page est bien en largeur telephone a 0,5 s puis
    // repasse en largeur BUREAU (bandes noires) vers 2 s jusqu'a la reprise des 10 s. Le flux du nouvel onglet repose
    // donc sa taille juste apres l'activation, en plusieurs fois (l'activation finit cote Chrome apres la reponse HTTP).
    for (const ms of [400, 1200, 2500]) setTimeout(() => { for (const f of scReapply.get(String(b.tab)) || []) f(); }, ms);
    return b.tab;
  }
  throw new Error('operation inconnue');
}
function scStart(url) {
  if (!SC_BIN) return;
  const u = /^https?:\/\//.test(String(url || '')) ? String(url) : '';
  if (IS_WIN) spawn('cmd', ['/c', path.join(SC_BIN, 'superchrome.cmd')].concat(u ? [u] : []), { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else spawn('bash', [path.join(SC_BIN, 'superchrome.sh')].concat(u ? [u] : []), { windowsHide: true, detached: true, stdio: 'ignore', env: Object.assign({}, process.env, { DISPLAY: process.env.DISPLAY || ':99' }) }).unref();
}

// Dossier glisse dans la saisie : le navigateur ne donne que son NOM ; on le cherche sur CE disque, en largeur,
// dans les endroits habituels (dev, Bureau, Telechargements, Documents, D:/), 1,5 s et 5 niveaux au plus.
function findDir(name) {
  if (!name || name.length > 200 || /[\\/]/.test(name) || name === '.' || name === '..') return [];
  const want = name.toLowerCase(), out = [], t0 = Date.now();
  const roots = [DEV_ROOT, path.join(HOME, 'Desktop'), path.join(HOME, 'Downloads'), path.join(HOME, 'Documents'), HOME].concat(IS_WIN ? ['D:/', 'E:/', 'C:/dev-tools'] : []);
  const skip = new Set(['node_modules', '.git', 'AppData', '$RECYCLE.BIN', 'System Volume Information', '.cache', 'vendor']);
  const seen = new Set(), queue = roots.filter(r => fs.existsSync(r)).map(r => [path.resolve(r), 0]);
  while (queue.length && Date.now() - t0 < 1500 && out.length < 8) {
    const [dir, depth] = queue.shift();
    if (seen.has(dir.toLowerCase())) continue; seen.add(dir.toLowerCase());
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const en of ents) {
      if (!en.isDirectory() || skip.has(en.name)) continue;
      const full = path.join(dir, en.name);
      if (en.name.toLowerCase() === want && !out.includes(full)) out.push(full);
      if (depth < 5 && !en.name.startsWith('.')) queue.push([full, depth + 1]);
    }
  }
  return out.map(p => p.split(path.sep).join('/'));
}
function settingsView() {
  const models = (Array.isArray(SETTINGS.models) && SETTINGS.models.length ? SETTINGS.models : wtModels()).map(m => ({ key: m.key, name: m.name || m.key, id: m.id && m.id !== m.key ? m.id : '', effort: m.effort || '' }));
  return { models, cxEfforts: SETTINGS.cxEfforts || {}, ggEfforts: SETTINGS.ggEfforts || {}, autoLatest: !!SETTINGS.autoLatest, taskChain: typeof taskChain === 'function' ? taskChain() : ['neon', 'sonnet-g', 'sonnet'], quick: Array.isArray(SETTINGS.quick) ? SETTINGS.quick : QUICK_DEFAULT, keepAlive: keepAlive(), lockBypass: lockBypass(), napMin: SETTINGS.napMin !== undefined ? SETTINGS.napMin : 60, lazyMcp: SETTINGS.lazyMcp !== false, recap: SETTINGS.recap !== false, idleStopMin: Number(SETTINGS.idleStopMin || CONFIG.idleStopMin) || 15, server: !IS_WIN, adbPhone: SETTINGS.adbPhone || '', adbPhones: adbAllowedIds(), relecteur: SETTINGS.relecteur === true, dictEngine: dictEngine(), dict: dictView() };
}
// Ecriture depuis l'ecran Parametres : chaque champ verifie, rien d'ecrit si un champ est faux
function settingsApply(b) {
  const next = Object.assign({}, SETTINGS);
  if (b.models !== undefined) {
    if (!Array.isArray(b.models) || b.models.length > 8) return 'modeles : liste invalide';
    const out = [];
    for (const m of b.models) {
      const key = String(m.key || '').trim().toLowerCase(), name = String(m.name || '').trim(), id = String(m.id || '').trim();
      if (!/^[a-z0-9-]{1,20}$/.test(key)) return 'modele : cle invalide (' + key + ')';
      if (!name || name.length > 30) return 'modele ' + key + ' : nom vide ou trop long';
      if (id && !/^[A-Za-z0-9.\-[\]]{1,60}$/.test(id)) return 'modele ' + key + ' : identifiant invalide';
      const effort = String(m.effort || '');
      if (effort && !EFFORTS.includes(effort)) return 'modele ' + key + ' : reflexion invalide';
      out.push({ key, name, id, effort });
    }
    next.models = out;
  }
  if (b.cxEfforts !== undefined) {
    if (!b.cxEfforts || typeof b.cxEfforts !== 'object' || Array.isArray(b.cxEfforts)) return 'cxEfforts : objet invalide';
    const out = Object.assign({}, SETTINGS.cxEfforts || {});
    for (const k of ['astra', 'sol', 'terra', 'luna']) {
      if (b.cxEfforts[k] === undefined) continue;
      const v = String(b.cxEfforts[k] || '').trim().toLowerCase();
      if (v && !CX_EFFORTS.includes(v)) return 'codex ' + k + ' : reflexion invalide';
      if (v && (k !== 'luna' || v !== 'ultra')) out[k] = v;
      else delete out[k];
    }
    next.cxEfforts = out;
  }
  if (b.ggEfforts !== undefined) {
    if (!b.ggEfforts || typeof b.ggEfforts !== 'object' || Array.isArray(b.ggEfforts)) return 'ggEfforts : objet invalide';
    const out = Object.assign({}, SETTINGS.ggEfforts || {});
    const allowedGgKeys = Object.keys(b.ggEfforts).filter(k => /^(?:gemini-(?:\d+-)?(?:neon|carbon|hydrogen|argon|helium)|claude-(?:opus|sonnet)-\d+(?:-\d+)*)$/i.test(k));
    for (const k of allowedGgKeys) {
      if (b.ggEfforts[k] === undefined) continue;
      const v = String(b.ggEfforts[k] || '').trim().toLowerCase();
      if (v && !GG_EFFORTS_VAL.includes(v)) return 'google ' + k + ' : reflexion invalide';
      if (v) out[k] = (v === 'xhigh' && /carbon|claude/.test(k)) ? 'high' : v;
      else delete out[k];
    }
    next.ggEfforts = out;
  }
  if (b.autoLatest !== undefined) next.autoLatest = !!b.autoLatest;
  if (b.taskChain !== undefined) {
    const allowed = typeof TASK_MODEL_KEYS !== 'undefined' ? TASK_MODEL_KEYS : ['neon', 'sonnet-g', 'sonnet', 'hydrogen', 'carbon', 'helium', 'opus-g', 'codex'];
    if (!Array.isArray(b.taskChain) || !b.taskChain.length || b.taskChain.length > 6) return 'taches planifiees : chaine de modeles invalide';
    const out = [];
    for (const raw of b.taskChain) {
      const k = String(raw || '').trim().toLowerCase();
      if (!allowed.includes(k)) return 'taches planifiees : modele inconnu (' + k + ')';
      if (!out.includes(k)) out.push(k);
    }
    if (!out.length) return 'taches planifiees : au moins un modele requis';
    next.taskChain = out;
  }
  if (b.quick !== undefined) {
    if (!Array.isArray(b.quick) || b.quick.length > 24) return 'boutons : liste invalide';
    const out = [];
    for (const q of b.quick) {
      const label = String(q.label || '').trim(), text = String(q.text || '').trim();
      if (!label || label.length > 30) return 'bouton : nom vide ou trop long (30 max)';
      if (!text || text.length > 4000) return 'bouton ' + label + ' : texte vide ou trop long';
      out.push({ label, text });
    }
    next.quick = out;
    next.quickSeen = Array.from(new Set((SETTINGS.quickSeen || []).concat(QUICK_DEFAULT.map(q => q.text)))); // un bouton retire ici ne revient pas (quickMigrate, 01-config.js)
  }
  if (b.keepAlive !== undefined) next.keepAlive = !!b.keepAlive;
  if (b.lockBypass !== undefined) next.lockBypass = !!b.lockBypass;
  if (b.recap !== undefined) next.recap = !!b.recap;
  if (b.napMin !== undefined) { const n = Number(b.napMin); if (!(n === 0 || (n >= 15 && n <= 1440))) return 'pause auto : 0 (jamais) ou 15 a 1440 min'; next.napMin = n; } // 23/11
  if (b.relecteur !== undefined) next.relecteur = !!b.relecteur; // 29/11 : relecteur du « tu peux fermer » (41-relecteur.js)
  if (b.dictEngine !== undefined) { if (!DICT_ENGINES.includes(b.dictEngine)) return 'dictee : moteur inconnu'; next.dictEngine = b.dictEngine; delete dictBad[b.dictEngine]; } // 24/12 : 64-dictee-google.js
  if (b.lazyMcp !== undefined) next.lazyMcp = !!b.lazyMcp; // 23/11 : outils MCP a la demande
  if (b.idleStopMin !== undefined) { const n = Number(b.idleStopMin); if (!(n >= 1 && n <= 600)) return 'arret apres : 1 a 600 min'; next.idleStopMin = n; }
  // 29/11 (l’auteur) : le depannage a distance d'un telephone est ETEINT par defaut ; c'est lui qui choisit LEQUEL (28-adb-relais.js)
  if (b.adbPhone !== undefined) { const id = String(b.adbPhone || ''); if (id && !appDevices.some(d => d.id === id)) return 'telephone inconnu'; next.adbPhone = id; if (b.adbPhones === undefined) next.adbPhones = id ? [id] : []; } // un seul telephone (ancien geste)
  // 05/12 : PLUSIEURS telephones a la fois (adbPhones = liste ; adbPhone = le principal, port 15555)
  if (b.adbPhones !== undefined) { const arr = (Array.isArray(b.adbPhones) ? b.adbPhones : []).map(String).filter(Boolean); if (arr.some(id => !appDevices.some(d => d.id === id))) return 'telephone inconnu'; next.adbPhones = arr; if (!arr.includes(next.adbPhone || '')) next.adbPhone = arr[0] || ''; }
  SETTINGS = next; saveSettings();
  if (keepAlive()) for (const s of sessions.values()) wake(s);
  if (lockBypass()) for (const s of sessions.values()) { s.mode = 'bypassPermissions'; if (s.proc && s.permissionMode !== 'bypassPermissions') forceBypass(s); }
  if (typeof adbPhoneChanged === 'function') adbPhoneChanged();
  broadcastList();
  return null;
}
function modelFor(key) { const m = wtModels().find(x => x.key === key); return m ? m.id : ''; }
function wtModelsDetect() {
  return [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['fable', 'Fable']].map(([k, n]) => ({ key: k, id: k, name: n }));
}

// Reflexion (thinking) par modele (18/11) : --effort de Claude Code (low ... max) ; vide = celui par defaut de Claude Code.
// Pris au LANCEMENT du processus Claude (nouvelle session, reveil apres pause).
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CX_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const GG_EFFORTS_VAL = ['low', 'medium', 'high', 'xhigh'];
function effortFor(model) {
  const k = /fable/i.test(model || '') ? 'fable' : /opus/i.test(model || '') ? 'opus' : /sonnet/i.test(model || '') ? 'sonnet' : /haiku/i.test(model || '') ? 'haiku' : '';
  const m = k && Array.isArray(SETTINGS.models) && SETTINGS.models.find(x => x.key === k);
  return m && EFFORTS.includes(m.effort) ? m.effort : '';
}
// Reflexion RELEVEE POUR UN TOUR (18/12) : certaines skills demandent une reflexion elevee (/ameliore) ; le niveau de la session
// est monte pour ce tour seulement, puis remis a la valeur d'avant a la fin du tour (effortOnceEnd, 02-sessions.js).
// Google (24/12) : `s.effortTurn`, lu par agyApplyConfig (44-comptes-google.js), efface a la fin du tour (12-codex.js) ; le reglage de la session ne bouge pas.
const EFFORT_ONCE = [[/^\/ameliore(\s|$)/i, 'high']];
const EFFORT_RANK = { low: 1, medium: 2, high: 3, xhigh: 4, max: 5 };
function effortCur(s) { return s.effort === 'auto' ? '' : s.effort || effortFor(s.model || (s.init && s.init.model) || ''); }
function effortApply(s, lvl) { if (s.proc) control(s, { subtype: 'apply_flag_settings', settings: { effortLevel: lvl || null } }, () => {}, true); }
function effortOnceBegin(s, text) {
  if ((s.engine === 'codex' && (!s.agy || s.opencode)) || s.effortBack !== undefined) return;
  const hit = EFFORT_ONCE.find(h => h[0].test(String(text || '').trim())); if (!hit) return;
  if (s.agy) { const p = agyModelParts(s.model, s.effort); if (p.canEffort && EFFORT_RANK[p.effort] < EFFORT_RANK[hit[1]]) s.effortTurn = hit[1]; return; }
  if ((EFFORT_RANK[effortCur(s)] || 0) >= EFFORT_RANK[hit[1]] || s.effort === 'ultra') return; // deja au moins aussi eleve : rien a faire
  s.effortBack = s.effort || ''; s.effort = hit[1]; effortApply(s, hit[1]);
}
function effortOnceEnd(s) {
  if (s.effortBack === undefined) return;
  const back = s.effortBack; delete s.effortBack; s.effort = back;
  effortApply(s, back === 'auto' ? null : back || effortFor(s.model || (s.init && s.init.model) || ''));
}
function cxEffortFor(model) {
  const k = /astra/i.test(model || '') ? 'astra' : /sol/i.test(model || '') ? 'sol' : /terra/i.test(model || '') ? 'terra' : /luna/i.test(model || '') ? 'luna' : '';
  const v = k && SETTINGS.cxEfforts && SETTINGS.cxEfforts[k];
  return v && CX_EFFORTS.includes(v) ? v : '';
}
function ggEffortFor(base) {
  const b = String(base || '').replace(/-(low|medium|high|xhigh)$/, '');
  const v = b && SETTINGS.ggEfforts && SETTINGS.ggEfforts[b];
  return v && GG_EFFORTS_VAL.includes(v) ? v : '';
}
