'use strict';
// ---------- Connexion Google expiree (KDC / Cloudflare Access) : bandeau tout de suite, avec le bouton ----------
// 03/12 + 09/12 : quand la session Cloudflare Access expire, /cdn-cgi/access/get-identity renvoie HTTP 400
// ({"err":"app token is invalid"} ou {"err":"no app token set"}) et /api/* renvoie HTTP 302 vers *.cloudflareaccess.com
// (que fetch suivait et bloquait en CORS -> 7 s de gel + faux « serveur injoignable »).
// Desormais : apiHttp passe en redirect:'manual' (detection 0 ms sur opaqueredirect) ET cfProbe teste 400/401/403/302 + JSON.err.
// actif UNIQUEMENT quand le serveur utilise Cloudflare Access (data-cf="1" pose par 14-routes-http.js) ; jamais en local, LAN, Android WebView ou embed
const cfActive = () => window.__cfForce || (document.documentElement.dataset.cf === '1' && !/; wv\)/.test(navigator.userAgent) && !(typeof EMBED !== 'undefined' && EMBED));
let cfExpired = false, cfT = 0, cfBusy = false, cfEpoch = 0;
const cfChan = typeof BroadcastChannel === 'function' ? (() => { try { return new BroadcastChannel('kloni-cf'); } catch (e) { return null; } })() : null;
if (cfChan) cfChan.onmessage = e => { if (e.data === 'ok' && cfExpired) cfProbe(); };

function cfSet(out) {
  const prev = cfExpired;
  if (out === prev) return;
  cfExpired = out;
  cfPaint();
  if (!out && prev) {
    if (cfChan) try { cfChan.postMessage('ok'); } catch (e) { /* tant pis */ }
    if (typeof kHub !== 'undefined' && !kHub.ws && !kHub.broken && kHub.subs.size && typeof kHubOpen === 'function') {
      kHub.fails = 0; kHub.wait = 1000; kHubOpen();
    }
  }
}

function cfMarkExpired() {
  if (!cfActive()) return;
  cfEpoch++;
  cfSet(true);
}

async function cfProbe() {
  if (!cfActive() || cfBusy) return;
  cfBusy = true;
  const ep = cfEpoch;
  try {
    const r = await fetch('/cdn-cgi/access/get-identity', { credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
    if (r.status >= 500) return; // erreur serveur transitoire : ne pas afficher faux « expiree »
    const json = (r.headers.get('content-type') || '').includes('json');
    let out = r.type === 'opaqueredirect' || (r.status === 0 && r.type !== 'error') || r.status === 302 || r.status === 400 || r.status === 401 || r.status === 403 || (r.ok && !json);
    let valid = false;
    if (!out && r.ok && json) {
      const d = await r.json().catch(() => null);
      if (!d || d.err || (!d.email && !d.user_uuid && !d.common_name)) out = true;
      else valid = true;
    }
    if (out) {
      cfEpoch++;
      cfSet(true);
    } else if (valid && ep === cfEpoch) {
      cfSet(false);
      if (cfChan) try { cfChan.postMessage('ok'); } catch (e) { /* tant pis */ }
    }
  } catch (e) { /* reseau coupe : on ne sait pas, on ne dit rien (le bandeau « hors ligne » existe deja) */ }
  finally { cfBusy = false; }
}
function cfSoon() { if (!cfActive()) return; clearTimeout(cfT); cfT = setTimeout(cfProbe, 300); }
function cfPaint() {
  let b = $('#cfbar');
  if (!cfExpired) { if (b) b.remove(); document.body.classList.remove('cf-out'); return; }
  document.body.classList.add('cf-out');
  if (!b) {
    b = el('div', ''); b.id = 'cfbar'; b.setAttribute('role', 'alertdialog');
    b.innerHTML = '<div class="cfc"><div class="cfi">🔒</div><div class="cft"><b>Ta connexion Google a expiré</b><span>La session Cloudflare Access a expiré. Reconnecte-toi pour reprendre — ton texte en cours et ta session sont gardés.</span></div><button type="button" class="cfb">Se reconnecter à Google</button><button type="button" class="cfb2">Déjà reconnecté dans un autre onglet · Vérifier</button></div>';
    b.querySelector('.cfb').onclick = () => { try { saveDraft(); } catch (e) { /* tant pis */ } location.href = location.pathname + '?reconnect=' + Date.now(); };
    b.querySelector('.cfb2').onclick = async () => {
      await cfProbe();
      if (cfExpired && typeof toast === 'function') toast('Session Google toujours expirée — clique sur Se reconnecter');
    };
    document.body.appendChild(b);
  }
}
// echec d'un appel => on verifie tout de suite si c'est la connexion Google
if (typeof api === 'function') { const _api = api; api = async function () { try { return await _api.apply(this, arguments); } catch (e) { cfSoon(); throw e; } }; } // eslint-disable-line no-func-assign
document.addEventListener('visibilitychange', () => { if (!document.hidden) cfSoon(); });
addEventListener('online', cfSoon); addEventListener('focus', cfSoon);
setInterval(cfProbe, 45000); setTimeout(cfProbe, 4000);
