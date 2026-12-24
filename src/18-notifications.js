'use strict';
// ---------- Notifications sur le telephone (Web Push, sans paquet : chiffrement RFC 8291 + signature VAPID RFC 8292) ----------
// Le telephone s'abonne depuis la page (appli installee) ; KloniDesk envoie une notification quand une session
// t'attend (accord, question) ou a fini un long tour. Le service de push (Google pour Chrome) ne voit que du chiffre.
const VAPID_FILE = path.join(DATA_DIR, 'vapid.json'), PUSH_FILE = path.join(DATA_DIR, 'push.json');
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function vapid() {
  if (vapid.k) return vapid.k;
  try { vapid.k = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')); } catch (e) {
    const ec = crypto.createECDH('prime256v1'); ec.generateKeys();
    vapid.k = { pub: b64u(ec.getPublicKey()), priv: b64u(ec.getPrivateKey()) };
    fs.writeFileSync(VAPID_FILE, JSON.stringify(vapid.k), { mode: 0o600 });
  }
  return vapid.k;
}
let pushSubs = []; try { pushSubs = JSON.parse(fs.readFileSync(PUSH_FILE, 'utf8')); } catch (e) { /* aucun */ }
function savePush() { try { writeSafe(PUSH_FILE, JSON.stringify(pushSubs)); } catch (e) { log('push', e.message); } }
// Chiffrement aes128gcm d'un message pour un abonne (RFC 8291) ; asKey/salt fixes seulement pour le test de l'exemple du RFC
function pushEncrypt(payload, p256dh, authSecret, asPriv, salt) {
  const ua = unb64u(p256dh), auth = unb64u(authSecret);
  const as = crypto.createECDH('prime256v1'); if (asPriv) as.setPrivateKey(unb64u(asPriv)); else as.generateKeys();
  const asPub = as.getPublicKey(), shared = as.computeSecret(ua);
  salt = salt ? unb64u(salt) : crypto.randomBytes(16);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
}
// Signature VAPID (JWT ES256) pour le service de push de l'abonne
function vapidAuth(endpoint) {
  const k = vapid(), aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://' + (PUBLIC_HOST || 'localhost') }));
  const pub = unb64u(k.pub);
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: k.priv, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + head + '.' + body + '.' + b64u(sig) + ', k=' + k.pub;
}
async function pushSend(msg) {
  if (isChantierId(msg.id)) return; // les chantiers ne derangent jamais (02-sessions.js)
  const payload = JSON.stringify(msg);
  for (const sub of pushSubs.slice()) {
    try {
      const r = await fetch(sub.endpoint, { method: 'POST', headers: { TTL: '3600', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: vapidAuth(sub.endpoint) },
        body: pushEncrypt(payload, sub.keys.p256dh, sub.keys.auth), signal: AbortSignal.timeout(10000) });
      if (r.status === 404 || r.status === 410) { pushSubs = pushSubs.filter(x => x !== sub); savePush(); log('push', 'abonnement expire, retire'); }
      else if (!r.ok) log('push', 'refus', r.status, (await r.text()).slice(0, 200));
    } catch (e) { log('push', e.message); }
  }
}
// Quand prevenir : la session t'attend (accord / question), ou elle a fini un tour de plus de 2 min (ou dit « tu peux fermer »)
function pushOnWaiting(s, what) {
  const who = s.opencode ? 'OpenCode' : s.agy ? 'Google' : s.engine === 'codex' ? 'Codex' : 'Claude';
  const m = { title: s.title.slice(0, 60), body: what || (who + ' attend ton accord'), id: s.id, tag: 'kloni-' + s.id };
  if (pushSubs.length) pushSend(m);
  fcmSend(Object.assign({ kind: 'wait', ask: askOf(s) }, m));
}
function pushOnDone(s, startedAt, canClose, askGo) {
  const long = startedAt && Date.now() - startedAt > 120000;
  if (!canClose && !askGo && !long) return;
  const who = s.opencode ? 'OpenCode' : s.agy ? 'Google' : s.engine === 'codex' ? 'Codex' : 'Claude';
  const m = { title: s.title.slice(0, 60), body: askGo ? 'Attend ton GO' + (askGo.toLowerCase() !== 'go' ? ' (« ' + askGo + ' »)' : '') : canClose ? 'Fini : tu peux fermer' : who + ' a fini', id: s.id, tag: 'kloni-' + s.id };
  if (pushSubs.length) pushSend(m);
  const g = askGo && typeof finView === 'function' ? finView(s).go : null; // 24/12 : le bouton GO de la notification envoie la meme chose que celui de l'ecran (/goafond), plus un simple « go »
  fcmSend(Object.assign({ kind: 'done' }, g ? { go: g.text, goLabel: g.label } : {}, m));
}
// 24/12 : un tour arrete par une ERREUR ne prevenait personne (29 fois en 8 jours, tous moteurs) : telephone en poche, on croit que ca travaille encore.
// Rien si l'utilisateur a arrete lui-meme, si la reprise est deja programmee (quota) ou si le tour vient de partir sous ses yeux.
function pushOnStop(s, o, startedAt) {
  if (o.terminal_reason && /^aborted/.test(o.terminal_reason) || s.cxAborted || s.quotaTimer || s.status === 'working') return;
  if (s.clients.size && startedAt && Date.now() - startedAt < 30000) return;
  const m = { title: s.title.slice(0, 60), body: SUB_CUT_RE.test(String(o.result || '')) ? 'Abonnement Claude terminé : ouvre pour continuer sur Google' : 'Arrêtée sur une erreur : ' + String(o.result || 'raison inconnue').replace(/\s+/g, ' ').trim().slice(0, 90), id: s.id, tag: 'kloni-' + s.id };
  if (pushSubs.length) pushSend(m);
  fcmSend(Object.assign({ kind: 'done' }, m));
}

// ---------- Appli Android : Firebase Cloud Messaging (API HTTP v1, sans paquet) ----------
// Le telephone n'a plus besoin de garder une connexion ouverte : Google reveille l'appli, qui affiche la notification
// (avec ses boutons Oui / Non / choix / continue). Cle du compte de service Firebase : DATA_DIR/fcm-sa.json (600),
// ou CONFIG.fcmServiceAccount. Absente = FCM coupe (la veille de l'appli reste le seul canal).
function fcmAccount() {
  const FCM_SA_FILE = CONFIG.fcmServiceAccount || path.join(DATA_DIR, 'fcm-sa.json');
  try { const st = fs.statSync(FCM_SA_FILE); if (!fcmAccount.k || fcmAccount.m !== st.mtimeMs) { fcmAccount.k = JSON.parse(fs.readFileSync(FCM_SA_FILE, 'utf8')); fcmAccount.m = st.mtimeMs; fcmAccount.tok = null; } } catch (e) { fcmAccount.k = null; }
  return fcmAccount.k && fcmAccount.k.private_key && fcmAccount.k.client_email && fcmAccount.k.project_id ? fcmAccount.k : null;
}
// Jeton d'acces OAuth du compte de service (JWT RS256 -> token_uri), garde 50 min
async function fcmToken(sa) {
  if (fcmAccount.tok && fcmAccount.tok.exp > Date.now()) return fcmAccount.tok.v;
  const now = Math.floor(Date.now() / 1000), aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' })), body = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud, iat: now, exp: now + 3600 }));
  const sig = b64u(crypto.sign('sha256', Buffer.from(head + '.' + body), sa.private_key));
  const r = await fetch(aud, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + body + '.' + sig, signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('jeton Google refuse : ' + r.status + ' ' + String(j.error_description || j.error || '').slice(0, 120));
  fcmAccount.tok = { v: j.access_token, exp: Date.now() + 50 * 60000 };
  return j.access_token;
}
// Message DATA seulement (l'appli fabrique elle-meme la notification et ses boutons), priorite haute (reveille le telephone)
async function fcmSend(msg) {
  if (isChantierId(msg.id)) return 0; // chantier : aucune notification
  // 12/12 : un MEME jeton sur deux fiches (appareil re-appaire) = chaque message recu DEUX fois (mesure : deux mises a jour lancees en meme temps,
  // la 2e abandonnait la 1re) => un envoi par jeton, la fiche vue le plus recemment
  const byTok = new Map();
  const only = msg.only; delete msg.only; // un seul appareil (pilotage a distance)
  for (const d of (typeof appDevices !== 'undefined' ? appDevices : [])) if (d.fcm && (!only || d.id === only)) { const o = byTok.get(d.fcm); if (!o || (d.seen || d.at || 0) > (o.seen || o.at || 0)) byTok.set(d.fcm, d); }
  const devs = [...byTok.values()];
  const sa = devs.length && fcmAccount(); if (!sa) return 0;
  const data = {}; for (const [k, v] of Object.entries(msg)) if (v != null) data[k] = typeof v === 'string' ? v : JSON.stringify(v);
  let ok = 0;
  try {
    const tok = await fcmToken(sa);
    for (const d of devs) {
      const r = await fetch('https://fcm.googleapis.com/v1/projects/' + sa.project_id + '/messages:send', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { token: d.fcm, data, android: { priority: 'high', ttl: '3600s', collapse_key: String(msg.tag || 'kloni') } } }), signal: AbortSignal.timeout(10000) });
      if (r.ok) { ok++; continue; }
      const t = await r.text();
      if (r.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(t)) { d.fcm = null; saveAppDevices(); log('fcm', 'jeton perime retire', d.name); }
      else log('fcm', 'refus', r.status, t.slice(0, 200));
    }
  } catch (e) { log('fcm', e.message); }
  return ok;
}
// L'appli donne son jeton FCM (a chaque demarrage et quand Google le change)
function appFcmSet(dev, token) {
  if (!dev || !/^[\w:-]{20,400}$/.test(String(token || ''))) return false;
  if (dev.fcm !== token) { dev.fcm = token; saveAppDevices(); log('fcm', 'jeton recu', dev.name); }
  for (const o of appDevices) if (o !== dev && o.fcm === token) { o.fcm = null; saveAppDevices(); log('fcm', 'jeton en double retire de', o.name, o.id); } // 12/12 : un jeton = une fiche
  return true;
}
// Battement Google toutes les 3 h : l'appli tient Firebase pour « vivant » seulement si un message est arrive dans les 8 h,
// sinon elle remet sa veille (un economiseur de batterie constructeur, ex. DuraSpeed MediaTek, peut jeter les messages en silence).
if (typeof setInterval === 'function') setInterval(() => { if (fcmAccount()) fcmSend({ kind: 'hello', id: '', tag: 'kloni-hello' }); }, 3 * 3600 * 1000).unref();
function fcmView() { return { configured: !!fcmAccount(), devices: (typeof appDevices !== 'undefined' ? appDevices : []).filter(d => d.fcm).length }; }
