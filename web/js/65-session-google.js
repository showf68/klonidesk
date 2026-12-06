'use strict';
// ---------- Connexion Google expiree (KDC / Cloudflare Access) : bandeau tout de suite, avec le bouton ----------
// 03/12 (l’auteur : « plein de fois KDC se deconnecte de Google, plus rien ne marche, je ne sais meme pas que c'est ca, je fais reload et ca me mene a la page de connexion :
// affiche direct le bouton pour se reconnecter »). Quand la session Cloudflare Access expire, les appels de la page recoivent la page de connexion de Google au lieu de JSON :
// tout echoue en silence. On interroge /cdn-cgi/access/get-identity (rend du JSON si connecte, une redirection ou 401/403 sinon) :
// a chaque echec d'appel, au retour sur l'onglet, quand le reseau revient, et toutes les 45 s. Expire => bandeau plein ecran + « Se reconnecter a Google » (le brouillon en cours est garde).
// pas dans l'appli Android (WebView « wv ») ni en cadre integre : l'appli passe par son jeton de service, pas par la session Google (evite un faux « expiree »)
const cfActive = () => window.__cfForce || (IS_CLOUD && !/; wv\)/.test(navigator.userAgent) && !(typeof EMBED !== 'undefined' && EMBED));
let cfExpired = false, cfT = 0, cfBusy = false;
async function cfProbe() {
  if (!cfActive() || cfBusy) return; cfBusy = true;
  try {
    const r = await fetch('/cdn-cgi/access/get-identity', { credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
    const json = (r.headers.get('content-type') || '').includes('json');
    const out = r.type === 'opaqueredirect' || r.status === 0 && r.type !== 'error' || r.status === 302 || r.status === 401 || r.status === 403 || (r.ok && !json);
    if (out !== cfExpired) { cfExpired = out; cfPaint(); }
  } catch (e) { /* reseau coupe : on ne sait pas, on ne dit rien (le bandeau « hors ligne » existe deja) */ }
  finally { cfBusy = false; }
}
function cfSoon() { if (!cfActive()) return; clearTimeout(cfT); cfT = setTimeout(cfProbe, 800); }
function cfPaint() {
  let b = $('#cfbar');
  if (!cfExpired) { if (b) b.remove(); document.body.classList.remove('cf-out'); return; }
  document.body.classList.add('cf-out');
  if (!b) {
    b = el('div', ''); b.id = 'cfbar'; b.setAttribute('role', 'alertdialog');
    b.innerHTML = '<div class="cfc"><div class="cfi">🔒</div><div class="cft"><b>Ta connexion Google a expiré</b><span>KloniDesk ne répond plus tant que tu ne te reconnectes pas. Ton texte en cours est gardé.</span></div><button type="button" class="cfb">Se reconnecter à Google</button></div>';
    b.querySelector('.cfb').onclick = () => { try { saveDraft(); } catch (e) { /* tant pis */ } location.href = location.pathname + '?reconnect=' + Date.now(); };
    document.body.appendChild(b);
  }
}
// echec d'un appel => on verifie tout de suite si c'est la connexion Google
if (typeof api === 'function') { const _api = api; api = async function () { try { return await _api.apply(this, arguments); } catch (e) { cfSoon(); throw e; } }; } // eslint-disable-line no-func-assign
document.addEventListener('visibilitychange', () => { if (!document.hidden) cfSoon(); });
addEventListener('online', cfSoon); addEventListener('focus', cfSoon);
setInterval(cfProbe, 45000); setTimeout(cfProbe, 4000);
