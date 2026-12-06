'use strict';
// ---------- Saisie d'un secret par une fenetre SECURISEE de la page (22/11, l’auteur) ----------
// Probleme : sur KloniDesk Cloud (serveur, sans ecran) les coffres R2 chiffres (GPG) exigent la phrase de la cle privee ; sur le PC une fenetre
// native (gpg-agent + demander_passphrase.ps1) la demande une fois puis la garde 2 h. Sur serveur aucune fenetre : « je n'ai pas de solution ».
// Solution : un « pinentry » maison (tools/pinentry-kloni) que gpg-agent lance. Il demande ICI (serveur local) ; la page (KDC, KDL) et le
// navigateur du telephone affichent une fenetre de saisie ; la phrase va de la fenetre au serveur (en memoire, jamais sur disque ni
// dans un journal ni dans la conversation) puis a gpg-agent, qui la garde 2 h comme sur le PC.
// Le pinentry s'identifie par un jeton LOCAL (DATA_DIR/pin.token, 600) ET doit arriver en local sans passer par Cloudflare ;
// la page repond avec son jeton habituel. Une demande vit 4 min ; une reponse n'est lisible qu'UNE fois.
const PIN_TOKEN_FILE = path.join(DATA_DIR, 'pin.token');
let PIN_TOKEN = '';
try { PIN_TOKEN = fs.readFileSync(PIN_TOKEN_FILE, 'utf8').trim(); } catch (e) { /* cree ci-dessous */ }
if (!/^[0-9a-f]{48}$/.test(PIN_TOKEN)) { PIN_TOKEN = crypto.randomBytes(24).toString('hex'); try { fs.writeFileSync(PIN_TOKEN_FILE, PIN_TOKEN, { mode: 0o600 }); } catch (e) { log('pin.token', e.message); } }
const pinReqs = new Map(); // id -> { id, title, prompt, desc, error, at, state: 'pending'|'done'|'cancel', value }
function pinSweep() { const now = Date.now(); for (const [id, r] of pinReqs) if (now - r.at > 4 * 60000) pinReqs.delete(id); }
setInterval(pinSweep, 30000).unref();
function pinPublic(r) { return { id: r.id, title: r.title, prompt: r.prompt, desc: r.desc, error: r.error, at: r.at, sid: r.sid || '', stitle: r.stitle || '' }; }
// 22/11 (l’auteur : « ca doit bloquer que la session en cours, pas tout le systeme ») : gpg-agent est commun, la demande ne dit pas
// quelle session l'a provoquee ; on la retrouve par sa derniere commande Bash (gpg, coffres.sh, dechiffrement) des 10 dernieres minutes.
function pinSessionGuess() {
  const now = Date.now(), re = /\bgpg\b|coffres\.sh|pinentry|--decrypt|\.gpg\b|\.pgp\b/;
  const c = [...sessions.values()].filter(s => s.lastBash && now - s.lastBash.at < 10 * 60000 && re.test(s.lastBash.cmd))
    .sort((a, b) => ((b.status === 'working') - (a.status === 'working')) || (b.lastBash.at - a.lastBash.at));
  return c[0] || null;
}
function pinPending() { pinSweep(); return [...pinReqs.values()].filter(r => r.state === 'pending').map(pinPublic); }
// Appels du pinentry (jeton local, local seulement) : renvoie true si la requete a ete traitee ici
async function pinHelper(req, res, u, readBody) {
  const tok = String(req.headers['x-kloni-pin'] || '');
  const local = req.socket.remoteAddress && /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress) && !req.headers['cf-ray'] && !req.headers['cf-connecting-ip'];
  if (!local || !tokEq(tok, PIN_TOKEN)) { res.writeHead(403); res.end('refuse'); return true; }
  if (u.pathname === '/api/pin/ask' && req.method === 'POST') {
    const b = await readBody(req), cap = (s, n) => String(s || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);
    const r = { id: crypto.randomBytes(6).toString('hex'), title: cap(b.title, 120) || 'Saisie demandee', prompt: cap(b.prompt, 120), desc: cap(b.desc, 600), error: cap(b.error, 200), at: Date.now(), state: 'pending', value: '' };
    const gs = pinSessionGuess(); if (gs) { r.sid = gs.id; r.stitle = String(gs.title || '').slice(0, 80); }
    pinReqs.set(r.id, r);
    log('saisie secrete demandee', r.id, r.title);
    try { pushSend({ title: 'KloniDesk', body: 'Saisie demandee : ' + r.title, id: '' }).catch(() => {}); } catch (e) { /* pas de notification */ }
    try { fcmSend({ kind: 'wait', title: 'Mot de passe demandé', body: 'Phrase du coffre demandée par KloniDesk', id: r.sid || '', tag: 'kloni-pin-' + r.id }).catch(() => {}); } catch (e) { /* appli Android : fenetre au prochain affichage (26/11) */ }
    json(res, 200, { id: r.id }); return true;
  }
  if (u.pathname === '/api/pin/wait' && req.method === 'GET') {
    const id = String(u.searchParams.get('id') || ''), t0 = Date.now();
    const until = t0 + Math.min(25000, Math.max(1000, Number(u.searchParams.get('ms')) || 25000));
    while (Date.now() < until) {
      const r = pinReqs.get(id);
      if (!r) { json(res, 200, { state: 'gone' }); return true; }
      if (r.state !== 'pending') { pinReqs.delete(id); json(res, 200, { state: r.state, value: r.state === 'done' ? r.value : '' }); return true; } // lue UNE fois
      await new Promise(x => setTimeout(x, 300));
      if (res.destroyed || req.destroyed) return true;
    }
    json(res, 200, { state: 'pending' }); return true;
  }
  if (u.pathname === '/api/pin/drop' && req.method === 'POST') { const b = await readBody(req); pinReqs.delete(String(b.id || '')); json(res, 200, { ok: true }); return true; }
  res.writeHead(404); res.end(); return true;
}
// Appels de la page (jeton normal) : liste des demandes en attente, reponse ou annulation
function pinPage(u, b) {
  if (u.pathname === '/api/pin/pending') return { ok: true, list: pinPending() };
  if (u.pathname === '/api/pin/answer') {
    const r = pinReqs.get(String(b.id || ''));
    if (!r || r.state !== 'pending') return { error: 'demande expiree ou deja traitee' };
    if (b.cancel) { r.state = 'cancel'; return { ok: true }; }
    const v = typeof b.value === 'string' ? b.value : '';
    if (!v || v.length > 1024) return { error: 'saisie vide ou trop longue' };
    r.state = 'done'; r.value = v; r.at = Date.now();
    return { ok: true };
  }
  return null;
}
