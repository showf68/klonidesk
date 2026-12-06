'use strict';
// ---------- Verification du jeton Cloudflare Access (Cf-Access-Jwt-Assertion) ----------
const ACCESS_TEAM = CONFIG.accessTeam || '';   // ex. "projet" => https://projet.cloudflareaccess.com
const ACCESS_AUD = CONFIG.accessAud || '';     // « Application Audience (AUD) Tag » de l'appli Access
const ALLOWED = (CONFIG.allowedEmails || []).map(x => String(x).toLowerCase()); // aucune adresse par defaut : acces distant ferme tant que rien n'est regle
let accessKeys = { at: 0, keys: {} };
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    require('https').get(url, { timeout: 8000 }, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}
async function accessKey(kid) {
  if (!accessKeys.keys[kid] && Date.now() - accessKeys.at > 60000) { // cles tournantes : relues au plus 1 fois / min si inconnue
    try {
      const j = await fetchJson('https://' + ACCESS_TEAM + '.cloudflareaccess.com/cdn-cgi/access/certs');
      const k = {}; for (const jwk of (j.keys || [])) { try { k[jwk.kid] = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch (e) { /* cle illisible */ } }
      accessKeys = { at: Date.now(), keys: k };
    } catch (e) { log('access certs', e.message); accessKeys.at = Date.now(); }
  }
  return accessKeys.keys[kid] || null;
}
// Jeton Access verifie (signature, emetteur, audience, date) -> son contenu, ou null. Sert au navigateur (e-mail)
// et a l'appli Android (jeton de service : `common_name`, pas d'e-mail, cf. 19-appli-android.js).
async function accessJwt(req) {
  if (!ACCESS_TEAM || !ACCESS_AUD) { log('access', 'accessTeam/accessAud absents de config.json : tunnel refuse'); return null; }
  let tok = req.headers['cf-access-jwt-assertion'] || '';
  if (!tok) { const m = String(req.headers.cookie || '').match(/(?:^|;\s*)CF_Authorization=([^;]+)/); if (m) tok = m[1]; }
  const p = String(tok).split('.');
  if (p.length !== 3) return null;
  try {
    const head = JSON.parse(Buffer.from(p[0], 'base64url').toString()), body = JSON.parse(Buffer.from(p[1], 'base64url').toString());
    if (head.alg !== 'RS256') return null;
    const key = await accessKey(head.kid); if (!key) return null;
    if (!crypto.verify('RSA-SHA256', Buffer.from(p[0] + '.' + p[1]), key, Buffer.from(p[2], 'base64url'))) return null;
    const now = Date.now() / 1000;
    if (!(body.exp > now) || (body.nbf && body.nbf > now + 60)) return null;
    if (body.iss !== 'https://' + ACCESS_TEAM + '.cloudflareaccess.com') return null;
    if (!(Array.isArray(body.aud) ? body.aud : [body.aud]).includes(ACCESS_AUD)) return null;
    return body;
  } catch (e) { return null; }
}
function accessEmailOf(body) {
  const email = String(body && body.email || '').toLowerCase();
  return email && ALLOWED.includes(email) ? email : null;
}
async function accessUser(req) { return accessEmailOf(await accessJwt(req)); }
