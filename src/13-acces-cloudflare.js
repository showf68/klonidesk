'use strict';
// ---------- Verification du jeton Cloudflare Access (Cf-Access-Jwt-Assertion) ----------
const ACCESS_TEAM = CONFIG.accessTeam || '';   // ex. "projet" => https://projet.cloudflareaccess.com
const ACCESS_AUD = CONFIG.accessAud || '';     // « Application Audience (AUD) Tag » de l'appli Access
const CF_ENABLED = !!(ACCESS_TEAM && ACCESS_AUD); // Cloudflare Access optionnel : actif sur pi6, facultatif en open source (appairage QR/jeton)
const ALLOWED = (CONFIG.allowedEmails || []).map(x => String(x).toLowerCase()); // aucune adresse par defaut : acces distant ferme tant que rien n'est regle
const EXTRA_HOSTS = new Set([].concat(CONFIG.allowedHosts || []).map(x => String(x).toLowerCase()));
function lanHostOk(host) {
  if (!CONFIG.lanBind) return false;
  return /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[\w.-]+\.local)(?::\d{2,5})?$/i.test(String(host || ''));
}
function hostAllowed(host) {
  if (!host) return false;
  if (host === '127.0.0.1:' + PORT || host === 'localhost:' + PORT) return true;
  if (PUBLIC_HOST && host === PUBLIC_HOST) return true;
  if (EXTRA_HOSTS.has(String(host).toLowerCase())) return true;
  return lanHostOk(host);
}
let accessKeys = { at: 0, keys: {}, loaded: false }, accessKeysInflight = null;
const cfCertsFile = () => (typeof DATA_DIR === 'string' && DATA_DIR) ? path.join(DATA_DIR, 'cf-certs.json') : '';
function parseJwks(j) {
  const k = {};
  for (const jwk of (j && j.keys || [])) { try { k[jwk.kid] = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch (e) { /* cle illisible */ } }
  return k;
}
const CF_CERTS_MAX_AGE = 6 * 3600000; // 6 h max sur disque ; rafraichi toutes les 1 h en memoire
function loadAccessKeysCache() {
  if (accessKeys.loaded) return;
  accessKeys.loaded = true;
  const f = cfCertsFile();
  if (!f) return;
  try {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!raw || raw.team !== ACCESS_TEAM) return;
    const savedAt = Number(raw.savedAt || 0);
    if (!savedAt || Date.now() - savedAt > CF_CERTS_MAX_AGE) return;
    const k = parseJwks(raw.jwks);
    if (Object.keys(k).length) { accessKeys.keys = k; accessKeys.at = savedAt; }
  } catch (e) { /* pas encore en cache ou ancien format */ }
}
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    require('https').get(url, { timeout: 8000 }, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}
async function accessKey(kid) {
  loadAccessKeysCache();
  const stale = Date.now() - accessKeys.at > 3600000; // rotation/retrait : relecture max 1 fois / h meme si kid connu
  const miss = !accessKeys.keys[kid] && Date.now() - accessKeys.at > 60000; // kid inconnu : relecture max 1 fois / min
  if (miss || stale) {
    if (!accessKeysInflight) {
      accessKeysInflight = (async () => {
        try {
          const j = await fetchJson('https://' + ACCESS_TEAM + '.cloudflareaccess.com/cdn-cgi/access/certs');
          const k = parseJwks(j);
          if (Object.keys(k).length) {
            const now = Date.now();
            accessKeys = { at: now, keys: k, loaded: true };
            const f = cfCertsFile();
            if (f) try { const tmp = f + '.tmp.' + process.pid; fs.writeFileSync(tmp, JSON.stringify({ team: ACCESS_TEAM, savedAt: now, jwks: j }), { mode: 0o600 }); fs.renameSync(tmp, f); } catch (e) { /* tant pis */ }
          } else {
            accessKeys.at = Date.now() - 55000; // reessayer dans 5 s si reponse vide
          }
        } catch (e) { log('access certs', e.message); accessKeys.at = Date.now() - 55000; } // erreur reseau : retry dans 5 s (pas 60 s)
        finally { accessKeysInflight = null; }
      })();
    }
    await accessKeysInflight;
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
