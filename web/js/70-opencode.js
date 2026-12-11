'use strict';
// ---------- OpenCode CLI (`opencode acp`) : carte panneau Comptes + flux OAuth Google AI Ultra (11/12/2026) ----------
function ocHtml(oc) {
  if (!oc || !oc.available) return '';
  const ms = Array.isArray(oc.models) ? oc.models : [];
  const names = ms.slice(0, 4).map(m => m.label || m.name || m.id).join(' · ');
  let h = accFam('OpenCode', 'google', '<button class="ocrefresh" title="Actualiser les modèles OpenCode">&#8635;</button>');
  h += '<div class="acc ocx' + (oc.ultra ? ' on' : '') + '" data-a="opencode"><div class="hd">'
    + '<span class="nm">OpenCode' + (oc.email ? '<small>' + esc(oc.email) + '</small>' : '') + '</span>'
    + '<span class="tag">' + (oc.ultra ? 'Google AI Ultra actif' : 'Ultra non connecté') + '</span></div>'
    + '<div class="meta">' + (oc.ultra ? 'Quota bonus mensuel Ultra (séparé d’Antigravity · reconnexion tous les 7 j)' : 'Connecte ton compte Google AI Ultra perso (ravyhelg) pour débloquer Neon / Carbon / Hydrogen en quota séparé') + (names ? ' · Modèles : ' + esc(names) : '') + '</div>'
    + '<button type="button" class="use-b oc-conn">' + (oc.ultra ? 'Reconnecter Google AI Ultra' : 'Connecter Google AI Ultra') + '</button></div>';
  h += '</div></section>';
  return h;
}

function ocForm() {
  const f = typeof accFormEl === 'function' ? accFormEl() : $('#accform');
  if (!f) return;
  const seq = typeof accFormSeq !== 'undefined' ? ++accFormSeq : 0;
  const alive = () => typeof accFormSeq === 'undefined' || seq === accFormSeq;
  f.dataset.prov = 'opencode';
  f.classList.add('on');
  const spin = typeof ACC_SPIN !== 'undefined' ? ACC_SPIN : '<span class="acc-spin" aria-hidden="true"></span>';
  const gLogo = typeof PROVIDER_LOGOS !== 'undefined' && PROVIDER_LOGOS.google ? PROVIDER_LOGOS.google : 'G';
  f.innerHTML = '<div class="msg acc-wait">' + spin + '<span>Préparation de la connexion Google AI Ultra (OpenCode)…</span></div>';
  const msg = (h, err) => { if (!alive()) return; const m = f.querySelector('.msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.innerHTML = h; } };
  const close = () => { if (typeof accFormSeq !== 'undefined' && seq === accFormSeq) accFormSeq++; f.classList.remove('on'); delete f.dataset.prov; f.innerHTML = ''; };
  const w = typeof preOpen === 'function' ? preOpen() : null;
  (async () => {
    const r = await api('/api/account', { op: 'oc-add' }).catch(e => ({ error: e.message || 'erreur réseau' }));
    if (!alive()) { try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } if (r && r.id) api('/api/account', { op: 'oc-cancel', id: r.id }).catch(() => {}); return; }
    if (r.error) { if (w) w.close(); f.innerHTML = '<div class="row"><button id="acccancel">Fermer</button></div><div class="msg err"></div>'; f.querySelector('#acccancel').onclick = close; return msg(esc(r.error), true); }
    const lid = r.id, opened = typeof goTo === 'function' ? goTo(w, r.url) : false;
    f.innerHTML = '<div class="acc-box">'
      + '<div class="acc-head"><span class="acc-head-ico">' + gLogo + '</span><div class="acc-head-txt"><b class="acc-title">Google AI Ultra via OpenCode</b><small>Quota mensuel bonus séparé d’Antigravity</small></div></div>'
      + '<div class="acc-steps">'
      + '<div class="acc-step"><span class="acc-num">1</span><div>' + (opened ? 'Dans l’onglet Google ouvert, choisis ton compte <b>Google AI Ultra</b> (<code>ravyhelg</code>) puis <b>Continuer</b>.' : '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">Ouvre la page Google</a>, choisis ton compte <b>Google AI Ultra</b> puis <b>Continuer</b>.') + '</div></div>'
      + '<div class="acc-step"><span class="acc-num">2</span><div>Quand le navigateur affiche l’erreur <code>http://127.0.0.1:…</code>, <b>copie toute la barre d’adresse</b> et colle-la ci-dessous (Ctrl+V).</div></div>'
      + '</div>'
      + '<div><input id="occode" autocomplete="off" spellcheck="false" placeholder="Colle ici http://127.0.0.1:…/oauth2callback?code=…"></div>'
      + '<div class="msg"></div>'
      + '<div class="acc-status"><span class="acc-status-l">' + spin + '<span>En attente du lien de retour…</span></span>'
      + '<span class="acc-status-r"><a class="acc-reopen" href="' + esc(r.url) + '" target="_blank" rel="noopener">Rouvrir Google</a><button type="button" id="acccancel" class="acc-cancel">Annuler</button></span></div>'
      + '</div>';
    const inp = f.querySelector('#occode');
    let sent = false;
    const submitUrl = async raw => {
      const v = String(raw || '').trim();
      if (sent || !alive() || v.length < 12) return;
      sent = true; if (inp) inp.disabled = true;
      msg('Validation auprès de Google…', false);
      const res = await api('/api/account', { op: 'oc-code', id: lid, code: v }).catch(e => ({ error: e.message }));
      if (!alive()) return;
      if (res.error) { sent = false; if (inp) inp.disabled = false; return msg(esc(res.error), true); }
      toast('Google AI Ultra connecté dans OpenCode !');
      close();
      if (typeof loadAcc === 'function') await loadAcc();
    };
    if (inp) {
      inp.addEventListener('paste', () => setTimeout(() => submitUrl(inp.value), 30));
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); submitUrl(inp.value); } });
      inp.focus();
    }
    f.querySelector('#acccancel').onclick = async () => { close(); try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } api('/api/account', { op: 'oc-cancel', id: lid }).catch(() => {}); };
  })();
}

document.addEventListener('click', async e => {
  const ref = e.target.closest && e.target.closest('.ocrefresh');
  if (ref) {
    e.stopPropagation();
    ref.disabled = true;
    const r = await api('/api/account', { op: 'oc-refresh' }).catch(err => ({ error: err.message }));
    ref.disabled = false;
    if (r.error) toast(r.error); else toast('Modèles OpenCode actualisés');
    if (typeof loadAcc === 'function') loadAcc();
    return;
  }
  const btn = e.target.closest && e.target.closest('.oc-conn');
  if (btn) { e.stopPropagation(); ocForm(); }
});
