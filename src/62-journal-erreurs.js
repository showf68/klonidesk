'use strict';
// ---------- Journal de TOUTES les erreurs (22/12) : serveur, page et appli, au meme endroit ----------
// Une petite erreur affichee trois secondes sur un telephone disparaissait sans laisser de trace : impossible de la reparer ensuite.
// Tout arrive ici, dans DATA_DIR/erreurs.jsonl. Lecture et revue : `node tools/erreurs.js` (a faire a chaque reprise du sujet KloniDesk).
// ⛔ Jamais de contenu (texte de mail, de message) ni de jeton : seulement ou, quoi, combien de fois.
const ERR_FILE = path.join(DATA_DIR, 'erreurs.jsonl');
const ERR_MAX = 3 * 1024 * 1024, ERR_GROUP_MS = 10 * 60e3;
const errSeen = new Map(); // empreinte -> { at, more, o }
function errClean(s, n) {
  return String(s === undefined || s === null ? '' : s).replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\b((?:t|token|key|code|auth|secret)=)[^&\s"']+/gi, '$1***').replace(/\b(?:Bearer\s+)?(?:eyJ[\w-]{10,}[\w.-]*|sk-[\w-]{12,}|ya29\.[\w-]{10,})/g, '***')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, m => m.slice(0, 2) + '***').slice(0, n || 300);
}
function errWrite(o) {
  try { if (fs.existsSync(ERR_FILE) && fs.statSync(ERR_FILE).size > ERR_MAX) fs.renameSync(ERR_FILE, ERR_FILE + '.1'); } catch (e) { /* on ecrit quand meme */ }
  appendLater(ERR_FILE, JSON.stringify(o) + '\n');
}
// o = { src: 'serveur'|'page'|'appli', where, code, msg, ver, dev, at }. Une meme erreur en rafale = une ligne + un compteur.
function errNote(o) {
  const e = { at: Number(o.at) || Date.now(), src: errClean(o.src, 12), where: errClean(o.where, 120), code: Number(o.code) || 0, msg: errClean(o.msg, o.stack ? 1500 : 300) };
  if (o.ver) e.ver = errClean(o.ver, 30); if (o.dev) e.dev = errClean(o.dev, 60); if (o.net) e.net = errClean(o.net, 20); if (o.n > 1) e.n = Math.min(9999, Number(o.n) | 0);
  const k = e.src + '|' + e.where + '|' + e.code + '|' + e.msg.replace(/\d+/g, '#').slice(0, 160), s = errSeen.get(k), now = Date.now();
  if (s && now - s.at < ERR_GROUP_MS) { s.more += e.n || 1; return; }
  if (s && s.more) errWrite(Object.assign({}, s.o, { at: s.at, n: s.more, suite: true }));
  errSeen.set(k, { at: now, more: 0, o: e });
  if (errSeen.size > 500) errSeen.delete(errSeen.keys().next().value);
  errWrite(e);
}
function errFlush() { for (const s of errSeen.values()) if (s.more) { errWrite(Object.assign({}, s.o, { at: s.at, n: s.more, suite: true })); s.more = 0; } }
setInterval(errFlush, ERR_GROUP_MS).unref();
process.on('exit', () => { for (const s of errSeen.values()) if (s.more) { try { fs.appendFileSync(ERR_FILE, JSON.stringify(Object.assign({}, s.o, { at: s.at, n: s.more, suite: true })) + '\n'); } catch (e) { /* best effort */ } } });
// Reponses qui ne sont pas des erreurs a reparer : visiteurs sans jeton, robots, geste deja refuse a l'ecran avec sa raison (saisie invalide)
const ERR_QUIET = new Set([401]);
// appele par json() (12-page-et-versions.js) pour chaque reponse >= 400
function errOfResponse(res, code, o) {
  if (ERR_QUIET.has(code) || (code === 403 && !(res.req && res.req._authOk))) return;
  const r = res.req || {}, p = String(r.url || '').split('?')[0].replace(/\/[0-9a-f]{8,}(?=\/|$)/g, '/:id');
  if (p === '/api/errlog') return;
  if (code === 409 && /^mode verrouill/.test(o && o.error || '')) return; // reglage choisi par l'utilisateur : le refus est voulu
  const ua = String(r.headers && r.headers['user-agent'] || '');
  if (code === 404 && o && o.error === 'session inconnue' && r.method === 'GET') return; // session fermee ailleurs : l'ecran le dit deja, ce n'est pas une panne
  errNote({ src: 'serveur', where: (r.method || '') + ' ' + p, code, msg: o && (o.error && (o.error.message || (typeof o.error === 'object' ? JSON.stringify(o.error) : o.error)) || o.message) || '', dev: /Dalvik|KloniDesk/i.test(ua) ? 'appli ' + ((ua.match(/; ([^;)]+?)(?: Build|\))/) || [])[1] || '') : /Mozilla/.test(ua) ? 'page' : ua.slice(0, 20) });
}
// POST /api/errlog { items: [{ at, where, code, msg, stack, n, net }], src, ver, dev }
function errIncoming(b) { // « ResizeObserver loop » = avertissement du navigateur, rien n'est casse
  const src = b.src === 'page' ? 'page' : 'appli'; let n = 0;
  for (const i of (Array.isArray(b.items) ? b.items : []).slice(0, 200)) { if (!i || (!i.msg && !i.where)) continue; if (/^ResizeObserver loop/.test(i.msg || '')) continue; const at = Number(i.at) || 0; errNote(Object.assign({}, { where: i.where, code: i.code, msg: i.msg, stack: !!i.stack, n: i.n, net: i.net }, { src, ver: b.ver, dev: b.dev, at: at > Date.now() - 40 * 86400e3 && at < Date.now() + 86400e3 ? at : Date.now() })); n++; }
  return n;
}
