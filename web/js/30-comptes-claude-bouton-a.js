'use strict';
// ---------- Comptes Claude : bouton a cote du choix de modele + panneau des quotas ----------
let accData = null, accOpen = null, accFormSeq = 0; // accOpen : 'c:alias' (Claude) ou 'x:alias' (Codex) = fiche detaillee ouverte
const accPanel = document.createElement('div'); accPanel.id = 'accpanel'; document.body.appendChild(accPanel);
const accModal = document.createElement('div');
accModal.id = 'accmodal';
accModal.setAttribute('role', 'dialog');
accModal.setAttribute('aria-modal', 'true');
accModal.setAttribute('aria-labelledby', 'accdlg-ttl');
accModal.innerHTML = '<div class="accdlg">'
  + '<header class="accdlg-hd"><b id="accdlg-ttl">Connecter un compte</b><button type="button" class="accdlg-x" title="Fermer" aria-label="Fermer">&#10005;</button></header>'
  + '<div id="accform"></div>'
  + '</div>';
document.body.appendChild(accModal);
function closeAccModal(force) {
  const f = accModal.querySelector('#accform');
  const cancel = !force && f && f.querySelector('#acccancel');
  if (cancel && f.querySelector('.acc-status')) { cancel.click(); return; }
  if (typeof accFormSeq !== 'undefined') accFormSeq++;
  accModal.classList.remove('on');
  if (f) { f.classList.remove('on'); delete f.dataset.prov; f.innerHTML = ''; }
}
accModal.querySelector('.accdlg-x').onclick = () => closeAccModal(false);
accModal.addEventListener('mousedown', e => {
  if (e.target === accModal && !accModal.querySelector('.acc-status')) closeAccModal(true);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && accModal.classList.contains('on')) { e.stopPropagation(); closeAccModal(false); }
});
function accWhen(sec) {
  if (!sec) return '';
  const d = new Date(sec * 1000), ms = d - Date.now();
  if (ms <= 0) return 'reinitialise';
  if (ms < 24 * 3600e3) { const h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60e3); return 'reinit. dans ' + (h ? h + ' h ' + String(m).padStart(2, '0') : m + ' min'); }
  if (ms > 6 * 86400e3) return 'reinit. ' + d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return 'reinit. ' + d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
function accAgo(t) { if (!t) return 'jamais mesure'; const m = Math.round((Date.now() - t) / 60e3); return 'mesure ' + (m < 1 ? 'a l’instant' : m < 60 ? 'il y a ' + m + ' min' : 'il y a ' + Math.round(m / 60) + ' h'); }
// Jauge ronde (comme l'extension Claude Usage) : anneau en degrade vert / orange / rouge, % au centre
const RING = 2 * Math.PI * 44;
// sub : texte sous le % (defaut = heure de remise a zero) ; seuils : orange / rouge (defaut 70 / 90)
function accRing(lbl, w, sub, warn, bad, short) {
  const p = w ? Math.max(0, Math.min(100, w.pct)) : 0, c = !w ? 'none' : p >= (bad || 90) ? 'high' : p >= (warn || 70) ? 'med' : 'low';
  const rs = sub !== undefined ? sub : w && w.resetsAt ? accWhen(w.resetsAt).replace(/^reinit\. /, '') : '';
  // 05/12 (l’auteur : « le reset de la 7 j, pas de la 5 h ») : la remise a zero de la SEMAINE (ou du Mois OpenCode) s'affiche en petit sous la jauge : « jeu 09h », « 1 janv. », ou « 4h17 »
  const is7 = /7 j$|^Mois$/i.test(lbl);
  const short7 = t => { const d = new Date(t * 1000), ms = d - Date.now(); if (!(ms > 0)) return 'reset'; if (ms < 24 * 3600e3) { const h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60e3); return h ? h + 'h' + String(m).padStart(2, '0') : m + 'min'; } if (ms > 6 * 86400e3) return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); const mm = d.getMinutes(); return d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '') + ' ' + d.getHours() + 'h' + (mm ? String(mm).padStart(2, '0') : ''); };
  const rsl = is7 ? (w && w.resetsAt ? short7(w.resetsAt) : '') : /5 h$/.test(lbl) ? '' : String(rs || '').replace(/^dans /, ''); // liste compacte (30/11)
  return '<div class="ring' + (is7 ? ' w7' : '') + '" title="' + esc(lbl + (rs ? ' : remise a zero ' + rs : '')) + '"><div class="rw"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="44"/><circle class="in" cx="50" cy="50" r="37"/>' + (w ? '<circle class="pg ' + c + '" cx="50" cy="50" r="44" stroke-dasharray="' + RING.toFixed(2) + '" stroke-dashoffset="' + (RING * (1 - p / 100)).toFixed(2) + '"/>' : '') + '</svg>'
    + '<div class="ct"><b class="' + c + '">' + (w ? p + '%' : '?') + '</b><small>' + esc(lbl) + '</small></div></div><div class="lb">' + esc(rs || ' ') + '</div><span class="rl"><b>' + esc(short || lbl) + '</b><em>' + esc(rsl || (w || is7 || /5 h$/.test(lbl) ? '' : 'pas mesuré')) + '</em></span></div>';
}
function accGrants(a) {
  if (a.kind === 'token' || !a.grants || !a.grants.length) return '';
  // Fin de validite en temps restant : « 24 j » / « 11 h 05 »
  const left = t => { const ms = Date.parse(t) - Date.now(); if (!(ms > 0)) return 'expiree'; const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4); return d ? d + ' j ' + h + ' h' : h + ' h ' + String(m).padStart(2, '0'); };
  return '<div class="grants">' + a.grants.map(g => {
    const what = g.fable ? 'Reset Fable' : g.clears.includes('seven_day') ? 'Reset complet' : 'Reset 5 h';
    const why = g.usable ? '' : g.why === 'blocked_seven_day' ? 'bloque tant que la semaine est pleine' : 'pas utilisable maintenant';
    const tip = g.label + ' — expire dans ' + left(g.endsAt) + (why ? ' — ' + why : '');
    return '<button class="gbtn' + (g.usable ? ' use-g' : ' off') + '" data-g="' + esc(g.id) + '" data-what="' + esc(what) + '" title="' + esc(tip) + '"' + (g.usable ? '' : ' disabled') + '><i>&#8635;</i>' + what + (g.left > 1 ? ' x' + g.left : '') + ' <small>' + left(g.endsAt) + '</small></button>';
  }).join('') + '</div>';
}
// 05/12 « frise claire » : liste = pastilles a mini-barres (5 h / 7 j) rangees dans une famille a dos colore ; fiche (clic) = grands anneaux
function accFam(label, who, extra) { return '<section class="accfam" style="--c:var(--pc-' + who + ')"><div class="sp"><b>' + esc(label) + '</b>' + (extra || '') + '</div><div class="accgrid">'; }
function accMini(rows) {
  return '<div class="mini' + (rows.length === 1 ? ' solo' : '') + '">' + rows.map(([l, w]) => { const p = w ? Math.max(0, Math.min(100, w.pct)) : null, c = p === null ? 'x' : p >= 90 ? 'hi' : p >= 70 ? 'md' : 'lo', t = w && w.resetsAt ? accWhen(w.resetsAt) : '';
    return '<div class="m ' + c + '" title="' + esc(l + (t ? ' : ' + t : '')) + '"><span>' + esc(l.replace(' ', '')) + '</span><div class="bar"><i style="width:' + (p === null ? 0 : p) + '%"></i></div><em>' + (p === null ? '?' : p + '%') + '</em></div>'; }).join('') + '</div>';
}
// Vrais logos SVG des 3 fournisseurs (partages entre panneau Comptes et ecran de bienvenue)
const PROVIDER_LOGOS = {
  claude: '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M17.3 3.5 13.7 10l5.9-3.9 1.2 1.8-6.4 3.4 7.1.3v2.1l-7.1-.3 6.2 3.7-1.1 1.8-5.9-4.1 3.3 6.6-1.9 1-3.1-6.9-1.9 7.1-2.1-.6 2.1-6.9-5.1 5.3-1.5-1.5 5.4-5-6.9 1.8-.6-2.1 7.1-1.6-6.7-3.4 1-1.9 6.6 3.6-3.9-6.2 1.8-1.1 3.7 6.3.6-7.3h2.1l-.5 7.3 4.3-6.1 1.7 1.3z"/></svg>',
  codex: '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.51 2.9 5.98 5.98 0 0 0 4.5 2.01 6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.73-7.07zM13.26 22.43a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.8.8 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5zM3.6 18.3a4.47 4.47 0 0 1-.54-3.01l.14.08 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06l-4.84 2.79a4.5 4.5 0 0 1-6.13-1.64zM2.34 7.9a4.49 4.49 0 0 1 2.37-1.97V11.6a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9zm16.6 3.85-5.84-3.38 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.68 8.1v-5.67a.79.79 0 0 0-.4-.68zm2.01-3.02-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66zM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08-4.78 2.76a.8.8 0 0 0-.39.68zm1.1-2.37 2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5z"/></svg>',
  google: '<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M12 1.5C12.8 7.2 16.8 11.2 22.5 12c-5.7.8-9.7 4.8-10.5 10.5C11.2 16.8 7.2 12.8 1.5 12 7.2 11.2 11.2 7.2 12 1.5z"/></svg>',
  opencode: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M8 9.5 11.5 12 8 14.5"/><path d="M13.5 14.5H16.5"/></svg>',
};
const ACC_SPIN = '<span class="acc-spin" aria-hidden="true"></span>';
const ACC_COPY_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ACC_CHECK_SVG = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>';

function renderAcc() {
  const d = accData; if (!d) return;
  const act = d.list.find(a => a.alias === d.active) || d.list[0];
  $('#accname').textContent = act ? act.alias : 'compte';
  const top = act && Math.max(act.h5 ? act.h5.pct : 0, act.d7 ? act.d7.pct : 0);
  $('#accbtn').classList.toggle('hot', top >= 70 && top < 90); $('#accbtn').classList.toggle('full', top >= 90);
  // alertes (21-alertes-comptes.js) : semaine qui finit avec du quota, abonnement qui se renouvelle / finit
  const alerts = d.alerts || [];
  $('#accbtn').classList.toggle('alert', alerts.length > 0);
  $('#accbtn').title = alerts.length ? alerts.map(x => x.text).join(String.fromCharCode(10)) : 'Compte Claude actif : quotas des comptes, changer de compte en un clic';
  if (!accPanel.classList.contains('on')) return;
  if (accPanel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // ne pas effacer une saisie
  if (accPanel.querySelector('#accform.on')) return; // ajout de compte en cours : ne pas effacer le formulaire (22/11)
  if (accPanel.querySelector('.gconf')) return; // confirmation de reinitialisation ouverte : ne pas l'effacer
  // Claude puis Codex puis Gemini : uniquement les familles qui ont au moins un compte connecte
  let h = '<div class="acctop"><b>Comptes &amp; quotas</b><span class="acctop-b"><button type="button" id="accref-top" title="Actualiser les quotas">&#8635;</button><button type="button" id="accadd-top" class="prim" title="Gérer et connecter des comptes dans Accueil">Accueil → Comptes</button></span></div>';
  if (alerts.length) h += '<div class="accalerts">' + alerts.map(x => '<div class="al-' + x.kind + '">' + esc(x.text) + '</div>').join('') + '</div>';
  const gClaudeCards = typeof ggClaudeCardsHtml === 'function' ? ggClaudeCardsHtml(d.google) : '';
  if (d.list.length || gClaudeCards) {
    h += accFam('Claude', 'claude'); // bandeau CLAUDE continu sur Anthropic + Claude via Google
    for (const a of d.list) {
      const on = a.alias === d.active && !(typeof ggViaActive === 'function' && ggViaActive(d.google));
      const fr = !!a.frozen;
      h += '<div class="acc' + (on ? ' on' : '') + (fr ? ' frozen' : '') + '" data-a="' + esc(a.alias) + '" style="' + (fr ? 'opacity:.65;' : '') + '"><div class="hd"><span class="nm">' + esc(a.alias) + (a.email ? '<small>' + esc(a.email) + '</small>' : '') + '</span>'
        + '<span class="tag">' + (fr ? 'gelé' : a.pending ? 'connexion en cours' : on ? 'actif' : a.kind === 'token' ? 'jeton' : a.kind === 'routerlab' ? 'secours payant' : 'utiliser') + '</span>'
        + '<button class="ic ren-b" title="Renommer">&#9998;</button>' + '</div>'
        + (a.pending ? '' : '<div style="display:flex;gap:6px;margin-top:4px">' + (on || fr ? '' : '<button class="use-b">Utiliser ce compte</button>') + '<button type="button" class="frz-b" style="background:transparent;border:1px solid var(--warn,#d97706);color:var(--warn,#d97706);border-radius:8px;padding:4px 9px;font-size:12px;font-weight:600;cursor:pointer">' + (fr ? 'Dégeler' : 'Congeler') + '</button></div>')
        + (a.kind === 'routerlab' ? '' : accMini([...(a.h5 || !a.d7 ? [['5 h', a.h5]] : []), ['7 j', a.d7]])) + (a.kind === 'routerlab' ? rlCreditHtml(a.credit) : '<div class="bd"><div class="rings">' + (a.h5 || !a.d7 ? accRing('5 h', a.h5) : '') + accRing('7 j', a.d7) + '</div>' + accGrants(a) + '</div>')
        + '<div class="meta">' + accAgo(a.at) + (a.stale ? ' · ⚠ mesure ancienne' : '') + (a.usageErr ? ' · erreur API ' + esc(String(a.usageErr)) : '') + (a.sub && (a.sub.plan || a.sub.endAt || a.sub.canceled) ? (a.sub.plan ? ' · ' + esc(a.sub.plan) : '') + (a.sub.status && a.sub.status !== 'active' ? ' (' + esc(a.sub.status) + ')' : a.sub.canceled && a.sub.endAt ? ' · résilié (fin le ' + new Date(a.sub.endAt).toLocaleDateString('fr-FR') + ')' : a.sub.endAt ? ' · fin ' + new Date(a.sub.endAt).toLocaleDateString('fr-FR') : a.sub.canceled ? ' · résiliation programmée' : a.sub.renewAt ? ' · renouvellement ' + new Date(a.sub.renewAt).toLocaleDateString('fr-FR') : '') : '') + (a.sessions ? ' · ' + a.sessions + ' session(s) ouverte(s) dessus' : '') + (a.kind === 'token' ? ' · jeton : pas de Claude in Chrome' : '') + (a.kind === 'routerlab' ? 'RouterLab, payé à l’usage · Haiku seulement · pas de Claude in Chrome · à n’utiliser que si tous les quotas sont pleins' : '') + '</div></div>';
    }
    h += gClaudeCards;
    h += '</div></section>';
  }
  h += cxHtml(d.codex) + (typeof ggHtml === 'function' ? ggHtml(d.google) : '') + (typeof ocHtml === 'function' ? ocHtml(d.opencode) : '') + '<div class="add one"><button id="accadd"><span class="pl">→</span><b>Gérer / connecter dans Accueil</b><small>Claude, Codex, Google ou OpenCode</small></button></div>';
  accPanel.innerHTML = h;
  // Liste = noms + petites jauges ; clic sur un compte = sa fiche (e-mail, grandes jauges, reinitialisations, utiliser / renommer / retirer)
  const open = accOpen && [...accPanel.querySelectorAll('.acc')].find(c => (c.classList.contains('ocx') ? 'oc:' : c.classList.contains('cx') ? 'x:' : c.classList.contains('gxc') ? 'gc:' : c.classList.contains('gx') ? 'g:' : 'c:') + c.dataset.a === accOpen);
  accPanel.classList.toggle('detail', !!open);
  if (open) { open.classList.add('open'); const b = el('button', 'accback', '\u2190 Comptes'); accPanel.prepend(b); } else accOpen = null;
}
// 26/11 : secours RouterLab = credit restant (dollars de credit RouterLab) a la place des jauges
function rlCreditHtml(c) {
  const f = v => v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!c || c.left === undefined) return '<div class="bd rlcredit"><b>Crédit : mesure en cours…</b></div>';
  return '<div class="bd rlcredit" title="Dépensé ' + f(c.spent) + ' $ sur ' + f(c.total) + ' $ achetés (mesuré par RouterLab, avec quelques minutes de retard)"><b>≈ ' + f(c.left) + ' $</b><small>de crédit restant sur ' + f(c.total) + ' $</small></div>';
}
async function loadAcc() {
  try {
    const was = codexPaid(), wasRl = rlActive(), wasGg = JSON.stringify((accData && accData.google && accData.google.models) || null), wasGgOn = !!(typeof meta !== 'undefined' && meta && meta.google), wasOc = JSON.stringify((typeof meta !== 'undefined' && meta && meta.opencodeModels) || null);
    accData = await api('/api/accounts');
    const nowGgOn = !!(accData && accData.google && accData.google.available && (accData.google.list || []).some(a => !a.pending));
    if (typeof meta !== 'undefined' && meta && nowGgOn !== wasGgOn) meta.google = nowGgOn;
    if (typeof meta !== 'undefined' && meta && accData && accData.opencode) { meta.opencode = !!accData.opencode.available; meta.opencodeModels = accData.opencode.models || []; }
    renderAcc();
    if (typeof renderInfo === 'function') renderInfo();
    const we = document.getElementById('weng'); if (we && typeof welcomeEnginesHtml === 'function') { we.innerHTML = welcomeEnginesHtml(); bindWelcomeEngines(we); }
    const wl = document.getElementById('wlaunch'); if (wl && !cur && typeof launchHtml === 'function') { wl.innerHTML = launchHtml(true); bindLaunch(wl); bindWelcomeEngines(wl); }
    const wa = document.getElementById('waccounts'); if (wa && !cur && typeof welcomeAccountsHtml === 'function') { wa.innerHTML = welcomeAccountsHtml(); bindWelcomeEngines(wa); }
    if (typeof syncWelcomeQuotas === 'function') syncWelcomeQuotas();
    if ((codexPaid() !== was || rlActive() !== wasRl || nowGgOn !== wasGgOn || JSON.stringify((accData.google && accData.google.models) || null) !== wasGg || JSON.stringify((meta && meta.opencodeModels) || null) !== wasOc) && $('#launch')) { $('#launch').innerHTML = launchHtml(false); bindLaunch($('#launch')); } // ligne Codex payant / Google / OpenCode
  } catch (e) { /* hors ligne */ }
}
$('#accbtn').onclick = e => { e.stopPropagation(); accOpen = null; accPanel.classList.toggle('on'); if (accPanel.classList.contains('on')) { renderAcc(); loadAcc(); } };
document.addEventListener('mousedown', e => { if (accPanel.classList.contains('on') && !accPanel.contains(e.target) && !$('#accbtn').contains(e.target)) accPanel.classList.remove('on'); });
setInterval(() => { if (!document.hidden) loadAcc(); }, 60000); setTimeout(loadAcc, 1500);
// ---------- Ajouter un compte (22/11, « plus facilement ») : un bouton, 2 gros choix, plus de nom a taper ----------
// Le nom est facultatif : « claude 2 » / « codex 2 » puis, une fois connecte, le debut de l'e-mail (renomme par le serveur).
// Le lien s'ouvre TOUT SEUL dans un nouvel onglet ; le code colle est valide tout seul (plus de bouton « Valider »).
function openAccountsHub(focusProv) {
  accOpen = null;
  accPanel.classList.remove('on');
  const titles = {
    claude: 'Connecter un compte Claude',
    codex: 'Connecter un compte ChatGPT / Codex',
    google: 'Connecter un compte Google (Gemini)',
    opencode: 'Connecter Google AI Ultra (OpenCode)',
  };
  const ttl = accModal.querySelector('#accdlg-ttl');
  if (ttl) ttl.textContent = titles[focusProv] || 'Connecter un compte IA';
  accModal.classList.add('on');
  const d0 = accData || { list: [] };
  if (focusProv === 'opencode' && typeof ocForm === 'function') { ocForm(); return; }
  if (focusProv === 'codex' && (!d0.codex || d0.codex.available !== false) && typeof cxForm === 'function') { cxForm(); return; }
  if (focusProv === 'google' && d0.google && d0.google.available && !(d0.google.discover && d0.google.discover.length) && typeof ggForm === 'function') { ggForm(); return; }
  accChooser(focusProv);
}
function accChooser(focusProv) {
  const f = accFormEl();
  if (!f) { closeAccModal(true); if (typeof goHome === 'function') goHome(false, 'accounts'); return; }
  f.classList.add('on'); delete f.dataset.prov; const d0 = accData || { list: [] };
  const hasRl = d0.list.some(a => a.kind === 'routerlab'), hasG = d0.google && d0.google.available, hasCx = !d0.codex || d0.codex.available !== false;
  const hasCl = !(typeof meta !== 'undefined' && meta && meta.claude === false);
  const gDisc = (hasG && d0.google.discover && d0.google.discover.length)
    ? d0.google.discover.map(n => '<button class="gimp" data-a="' + esc(n) + '" title="Importer ce compte Google déjà présent sur la machine">+ ' + esc(n) + '</button>').join('')
    : '';
  // 05/12 + 09/12 : un bloc symetrique par FOURNISSEUR (Claude, Codex, Gemini) avec install CLI 1 clic si absent
  const prov = (cls, logo, name, what, main, alts) => '<section class="prov ' + cls + '"><header><i class="pv">' + logo + '</i><div><b>' + name + '</b><small>' + what + '</small></div></header>'
    + '<div class="po">' + main + (alts ? '<span class="pa">' + alts + '</span>' : '') + '</div></section>';
  const showAll = !focusProv || !/^(claude|codex|google|opencode)$/.test(focusProv);
  f.innerHTML = '<div class="provs">'
    + (showAll || focusProv === 'claude' ? (hasCl
      ? prov('p-claude', PROVIDER_LOGOS.claude, 'Anthropic \u00b7 Claude', 'Fable, Opus, Sonnet \u2014 abonnement claude.ai', '<button id="acc-c" class="main">Se connecter avec claude.ai</button>',
        '<button id="acc-t" title="Avance : jeton claude setup-token">Coller un jeton</button>' + (hasRl ? '' : '<button id="acc-r" title="Claude Code par RouterLab, payé à l’usage, Haiku seulement">Secours RouterLab</button>'))
      : prov('p-claude', PROVIDER_LOGOS.claude, 'Anthropic \u00b7 Claude', 'Claude Code CLI manquant sur cette machine', '<button id="acc-c-inst" class="main">Installer Claude Code</button>',
        '<button id="acc-t" title="Avance : jeton claude setup-token">Coller un jeton</button>')) : '')
    + (showAll || focusProv === 'codex' ? (hasCx
      ? prov('p-codex', PROVIDER_LOGOS.codex, 'OpenAI \u00b7 Codex', 'Astra, Sol, Terra \u2014 compte ChatGPT', '<button id="acc-x" class="main">Se connecter avec ChatGPT</button>', '')
      : prov('p-codex', PROVIDER_LOGOS.codex, 'OpenAI \u00b7 Codex', 'Codex CLI manquant sur cette machine', '<button id="acc-x-inst" class="main">Installer Codex</button>', '')) : '')
    + (showAll || focusProv === 'google' ? (hasG
      ? prov('p-google', PROVIDER_LOGOS.google, 'Google \u00b7 Gemini', 'Neon, Hydrogen, et Claude Opus / Sonnet 5.5 \u2014 AI Pro ou Ultra', '<button id="acc-g" class="main">Se connecter avec Google</button>', gDisc)
      : prov('p-google', PROVIDER_LOGOS.google, 'Google \u00b7 Gemini', 'Antigravity (agy) manquant sur cette machine', '<button id="acc-g-inst" class="main">Installer Antigravity</button>', '')) : '')
    + ((showAll || focusProv === 'opencode') && d0.opencode && d0.opencode.available
      ? prov('p-opencode', PROVIDER_LOGOS.opencode, 'OpenCode \u00b7 Pilote Ultra', 'Quota mensuel bonus séparé (Neon, Carbon, Hydrogen)', '<button id="acc-oc" class="main">Connecter Google AI Ultra</button>', '')
      : '')
    + '</div><div class="row">' + (showAll ? '' : '<button type="button" id="accallprovs">Tous les moteurs</button>') + '<button type="button" id="acccancel">Annuler</button></div>';
  f.querySelector('#acccancel').onclick = () => closeAccModal(true);
  { const ap = f.querySelector('#accallprovs'); if (ap) ap.onclick = () => { const t = accModal.querySelector('#accdlg-ttl'); if (t) t.textContent = 'Connecter un compte IA'; accChooser(); }; }
  { const ocb = f.querySelector('#acc-oc'); if (ocb && typeof ocForm === 'function') ocb.onclick = () => ocForm(); }
  { const cb = f.querySelector('#acc-c'); if (cb) cb.onclick = () => accForm('login'); }
  { const ci = f.querySelector('#acc-c-inst'); if (ci) ci.onclick = () => { closeAccModal(true); if (typeof openUpdatesPanel === 'function') openUpdatesPanel('claude'); }; }
  { const xb = f.querySelector('#acc-x'); if (xb) xb.onclick = () => cxForm(); }
  { const xi = f.querySelector('#acc-x-inst'); if (xi) xi.onclick = () => { closeAccModal(true); if (typeof openUpdatesPanel === 'function') openUpdatesPanel('codex'); }; }
  { const gb = f.querySelector('#acc-g'); if (gb) gb.onclick = () => ggForm(); }
  { const gi = f.querySelector('#acc-g-inst'); if (gi) gi.onclick = () => { closeAccModal(true); if (typeof openUpdatesPanel === 'function') openUpdatesPanel('agy'); }; }
  { const tb = f.querySelector('#acc-t'); if (tb) tb.onclick = () => accForm('token'); }
  f.querySelectorAll('.gimp').forEach(gi => {
    gi.onclick = async () => {
      gi.disabled = true;
      const r = await api('/api/account', { op: 'gg-import', alias: gi.dataset.a });
      if (r.error) { gi.disabled = false; return toast(r.error); }
      toast('Compte Google ajouté : ' + gi.dataset.a + ' (mesure du quota en cours)');
      closeAccModal(true);
      await loadAcc(); setTimeout(loadAcc, 2500);
    };
  });
  const rb = f.querySelector('#acc-r'); if (rb) rb.onclick = async () => { const r = await api('/api/account', { op: 'add-routerlab' }); if (r.error) return toast(r.error); toast('Secours RouterLab ajouté (Haiku, payé à l’usage) : « Utiliser ce compte » quand tous les quotas sont pleins'); closeAccModal(true); loadAcc(); };
  f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
// ouvre l'onglet tout de suite (pendant le clic : sinon le navigateur bloque la fenetre), l'adresse arrive apres
function preOpen() { try { const w = window.open('about:blank', '_blank'); if (w) { w.document.title = 'Connexion…'; } return w; } catch (e) { return null; } }
function goTo(w, url) { try { if (w && !w.closed) { w.location.href = url; return true; } } catch (e) { /* bloque */ } return false; }
function accFormEl() {
  return (typeof loginGateOn !== 'undefined' && loginGateOn && document.querySelector('#logingate #accform'))
    || (typeof accModal !== 'undefined' && accModal.querySelector('#accform'))
    || $('#accform');
}
function accForm(kind) {
  const f = accFormEl(); if (!f) return;
  const seq = ++accFormSeq;
  f.dataset.prov = 'claude';
  f.classList.add('on');
  f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const msg = (t, err) => { if (seq !== accFormSeq) return; const m = f.querySelector('.msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.innerHTML = t; } };
  const close = () => {
    if (seq === accFormSeq) accFormSeq++;
    f.classList.remove('on'); delete f.dataset.prov; f.innerHTML = '';
    if (typeof accModal !== 'undefined' && accModal.contains(f)) accModal.classList.remove('on');
  };
  const back = '<div class="row"><button id="acccancel">Annuler</button></div><div class="msg"></div>';
  if (kind === 'token') {
    f.innerHTML = '<div class="msg">Copie le jeton de <b>claude setup-token</b> (<code>sk-ant-oat01-…</code>) puis clique sur <b>Coller</b>.</div>'
      + '<div class="paste-wrap"><button type="button" id="acctokpaste" class="paste-btn"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="4" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>Coller</button></div>'
      + '<div id="acctokfb" style="display:none"><input id="acctok" type="password" autocomplete="off" placeholder="Ctrl+V"></div>' + back;
    f.querySelector('#acccancel').onclick = close;
    const pbtn = f.querySelector('#acctokpaste'), inp = f.querySelector('#acctok'), fb = f.querySelector('#acctokfb');
    const go = async raw => {
      const v = String(raw || '').trim();
      if (!/^sk-ant-oat01-/.test(v)) return msg('Le presse-papiers ne contient pas un jeton Claude (sk-ant-oat01-…).', true);
      pbtn.disabled = true; inp.disabled = true; pbtn.textContent = 'Envoi…';
      const r = await api('/api/account', { op: 'add-token', token: v });
      if (r.error) { pbtn.disabled = false; inp.disabled = false; pbtn.textContent = 'Coller'; return msg(esc(r.error), true); }
      toast('Compte ajouté : ' + r.alias); close(); loadAcc();
    };
    pbtn.onclick = async () => {
      try { await go(await navigator.clipboard.readText()); } catch (e) { fb.style.display = 'block'; inp.focus(); msg('Presse-papiers bloqué : fais Ctrl+V ci-dessous.', true); }
    };
    inp.addEventListener('paste', () => setTimeout(() => go(inp.value), 50)); inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') go(inp.value); };
    return;
  }
  const w = preOpen();
  f.innerHTML = '<div class="msg acc-wait">' + ACC_SPIN + '<span>Préparation de la connexion Claude…</span></div>';
  (async () => {
    const post = typeof apiHttp === 'function' ? apiHttp : api;
    const r = await post('/api/account', { op: 'add-login' }).catch(e => ({ error: e.message || 'erreur réseau' }));
    if (seq !== accFormSeq) { try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } if (r && r.alias) api('/api/account', { op: 'remove', alias: r.alias, onlyPending: true }).catch(() => {}); return; }
    if (r.error) { if (w) w.close(); f.innerHTML = back; f.querySelector('#acccancel').onclick = close; return msg(esc(r.error), true); }
    const alias = r.alias, opened = goTo(w, r.url);
    const cancelLogin = async () => { close(); try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } await api('/api/account', { op: 'remove', alias, onlyPending: true }).catch(() => {}); loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); };
    // 25/11 : lien AUTOMATIQUE (page sur la meme machine) = apres « Autoriser », claude.ai rend la main au CLI tout seul :
    // rien a copier ; on attend la fin de la connexion, puis on ferme l'onglet ouvert et on revient ici.
    if (r.auto) {
      f.innerHTML = '<div class="acc-box">'
        + '<div class="acc-head"><span class="acc-head-ico">' + PROVIDER_LOGOS.claude + '</span><div class="acc-head-txt"><b class="acc-title">Connexion à Claude</b><small>'
        + (opened ? 'Choisissez votre compte dans l’onglet ouvert puis cliquez sur Autoriser.' : 'Ouvrez la page claude.ai ci-dessous puis cliquez sur Autoriser.')
        + '</small></div></div>'
        + '<div class="acc-status"><span class="acc-status-l">' + ACC_SPIN + '<span>En attente de votre connexion sur claude.ai…</span></span>'
        + '<span class="acc-status-r"><a class="acc-reopen" href="' + esc(r.url) + '" target="_blank" rel="noopener">' + (opened ? 'Rouvrir la page' : 'Ouvrir claude.ai') + '</a><button type="button" id="acccancel" class="acc-cancel">Annuler</button></span></div>'
        + '</div>';
      f.querySelector('#acccancel').onclick = cancelLogin;
      for (let i = 0; i < 900 && seq === accFormSeq && f.classList.contains('on'); i++) {
        await new Promise(res => setTimeout(res, 1000));
        if (seq !== accFormSeq) return;
        const st = await api('/api/account/login?alias=' + encodeURIComponent(alias)).catch(() => ({}));
        if (seq !== accFormSeq) return;
        if (!st.done) continue;
        if (st.ok) { try { if (w && !w.closed) w.close(); } catch (e) { /* deja ferme */ } try { window.focus(); } catch (e) { /* refuse */ } toast('Compte Claude connecté'); close(); loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); return; }
        f.innerHTML = '<div class="msg err">Échec de la connexion : ' + esc(st.tail || '?') + '</div>' + back; f.querySelector('#acccancel').onclick = cancelLogin; return;
      }
      if (seq === accFormSeq && f.classList.contains('on')) {
        f.innerHTML = '<div class="msg err">Délai de connexion dépassé. Cliquez sur Annuler puis réessayez.</div>' + back; f.querySelector('#acccancel').onclick = cancelLogin;
      }
      return;
    }
    f.innerHTML = '<div class="msg">' + (opened ? '1. La page de connexion Claude s’est ouverte dans un nouvel onglet : choisis le <b>bon compte</b> (en haut à droite de claude.ai), autorise et copie le code.' : '1. <a href="' + esc(r.url) + '" target="_blank" rel="noopener">Ouvrir la page de connexion Claude</a>, choisir le <b>bon compte</b>, autoriser et copier le code.') + '<br>2. Reviens ici et clique sur <b>Coller</b>.</div>'
      + '<div class="paste-wrap"><button type="button" id="accpaste" class="paste-btn"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="4" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>Coller</button></div>'
      + '<div id="acccodefb" style="display:none"><input id="acccode" autocomplete="off" placeholder="Ctrl+V" style="margin-top:8px"></div>' + back;
    f.querySelector('#acccancel').onclick = cancelLogin;
    const pbtn = f.querySelector('#accpaste'), inp = f.querySelector('#acccode'), fb = f.querySelector('#acccodefb'); let busy = false;
    const go = async raw => {
      const v = String(raw || '').trim();
      if (busy) return;
      if (v.length < 10) return msg('Presse-papiers vide ou code trop court : copie d’abord le code Claude puis clique Coller.', true);
      busy = true; pbtn.disabled = true; inp.disabled = true; pbtn.textContent = 'Vérification…'; msg('<span class="acc-wait">' + ACC_SPIN + '<span>Vérification en cours…</span></span>');
      const c = await api('/api/account', { op: 'code', alias, code: v });
      if (c.error) { busy = false; pbtn.disabled = false; inp.disabled = false; pbtn.textContent = 'Coller'; return msg(esc(c.error), true); }
      for (let i = 0; i < 40; i++) {
        await new Promise(res => setTimeout(res, 1000));
        const st = await api('/api/account/login?alias=' + encodeURIComponent(alias));
        if (st.done) {
          if (st.ok) { toast('Compte Claude connecté'); close(); loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); return; }
          busy = false; pbtn.disabled = false; inp.disabled = false; pbtn.textContent = 'Coller'; return msg('Échec de la connexion : ' + esc(st.tail || '?') + '<br>Recommence : ferme ce cadre et clique « Ajouter un compte ».', true);
        }
      }
      busy = false; pbtn.disabled = false; inp.disabled = false; pbtn.textContent = 'Coller'; msg('Toujours en attente : vérifie le code', true);
    };
    pbtn.onclick = async () => {
      try { await go(await navigator.clipboard.readText()); } catch (e) { fb.style.display = 'block'; inp.focus(); msg('Presse-papiers bloqué : fais Ctrl+V ci-dessous.', true); }
    };
    inp.addEventListener('paste', () => setTimeout(() => go(inp.value), 60)); inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') go(inp.value); };
  })();
}
// 22/11 : « Supprimer » n'apparait QUE quand on edite un compte (crayon). mousedown annule le blur : sinon le champ valide
// (done) et la fiche se redessine avant que le clic n'arrive au bouton.
function addDel(nm, inp) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'ic del-b'; b.title = 'Supprimer ce compte de KloniDesk'; b.style.cssText = 'color:var(--err);font-size:13px;font-weight:600;padding:3px 8px'; b.innerHTML = '&#10005; Supprimer';
  b.onmousedown = ev => ev.preventDefault();
  const hd = nm.closest('.hd'); const row = document.createElement('div'); row.className = 'delrow'; row.style.cssText = 'text-align:right;margin:4px 0 0'; row.appendChild(b); hd.after(row); // sur sa ligne : le champ du nom prend toute la largeur de l'en-tete
}
accPanel.addEventListener('click', async e => {
  const t = e.target.closest('.use-g') || e.target, card = t.closest('.acc'), alias = card && card.dataset.a;
  if (t.closest('.accback')) { accOpen = null; return renderAcc(); }
  // 26/11 (« si je clique sur un compte ca ne fait plus rien ») : le formulaire d'ajout reste ouvert => renderAcc ne redessine
  // plus rien. Un clic sur une carte le referme d'abord.
  if (card) { const fo = $('#accform.on'); if (fo) { fo.classList.remove('on'); fo.innerHTML = ''; } }
  if (card && !accPanel.classList.contains('detail')) { accOpen = (card.classList.contains('ocx') ? 'oc:' : card.classList.contains('cx') ? 'x:' : card.classList.contains('gxc') ? 'gc:' : card.classList.contains('gx') ? 'g:' : 'c:') + alias; return renderAcc(); }
  if (t.closest('#accadd') || t.closest('#accadd-top')) { accPanel.classList.remove('on'); if (typeof goHome === 'function') return goHome(false, 'accounts'); return openAccountsHub(); }
  if (t.closest('#accref-top')) {
    toast('Actualisation des quotas…');
    if (accData && accData.opencode && accData.opencode.ultra) api('/api/account', { op: 'oc-refresh', quotaOnly: true }).catch(() => {}).finally(() => loadAcc());
    else loadAcc();
    return;
  }
  { const gi = t.closest('.gimp'); if (gi) { gi.disabled = true; const r = await api('/api/account', { op: 'gg-import', alias: gi.dataset.a }); if (r.error) toast(r.error); else toast('Compte Google ajouté : ' + gi.dataset.a + ' (mesure du quota en cours)'); await loadAcc(); setTimeout(loadAcc, 2500); return; } }
  { const gr = t.closest('.grefresh'); if (gr) return ggRefresh(gr); }
  if (t.closest('#accform')) return; // les boutons du formulaire d'ajout ont leurs propres gestes
  const ggCard = t.closest('.acc.gx');
  if (ggCard) return ggClick(t, ggCard);
  const cxCard = t.closest('.acc.cx');
  if (cxCard) return cxClick(t, cxCard);
  if (t.classList.contains('use-g')) {
    // Utiliser une reinitialisation en reserve = geste IRREVERSIBLE du compte. Double confirmation :
    // 1) « Utiliser » ouvre un encadre, 2) « Confirmer ». Et s'il reste du quota (semaine < 90 %), il faut en plus
    // taper le mot reset (de peur d'un clic par erreur qui gaspillerait la reinitialisation).
    const acc = (accData.list || []).find(x => x.alias === alias) || {};
    const d7 = acc.d7 ? acc.d7.pct : 0, needWord = d7 < 90;
    const gr = t.closest('.gbtn'), box = el('div', 'gconf');
    box.innerHTML = '<b>Utiliser maintenant : ' + esc(t.dataset.what) + ' ?</b><br>Irreversible : elle ne reviendra pas.'
      + (needWord ? '<br>Il reste du quota (semaine a ' + d7 + ' %). Tapez <b>reset</b> pour confirmer :<input autocomplete="off" spellcheck="false" placeholder="reset">' : '')
      + '<div class="row2"><button class="no">Annuler</button><button class="ok"' + (needWord ? ' disabled' : '') + '>Confirmer</button></div>';
    gr.replaceWith(box);
    const ok = box.querySelector('.ok'), inp = box.querySelector('input');
    if (inp) { inp.focus(); inp.oninput = () => { ok.disabled = inp.value.trim().toLowerCase() !== 'reset'; }; inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter' && !ok.disabled) ok.click(); }; }
    box.querySelector('.no').onclick = ev => { ev.stopPropagation(); box.replaceWith(gr); };
    ok.onclick = async ev => {
      ev.stopPropagation(); ok.disabled = true; ok.textContent = '…';
      const r = await api('/api/account', { op: 'reset', alias, grant: t.dataset.g, confirm: inp ? inp.value.trim().toLowerCase() : 'ok' });
      toast(r.error ? 'Echec : ' + r.error : 'Limites remises a zero sur ' + alias); document.activeElement.blur(); loadAcc();
    };
    return;
  }
  if (t.closest('.gconf')) return;
  if (!card) return;
  if (t.classList.contains('ren-b')) {
    const nm = card.querySelector('.nm'); nm.innerHTML = '<input class="ren" maxlength="24" value="' + esc(alias) + '">';
    const inp = nm.querySelector('input'); inp.focus(); inp.select();
    addDel(nm, inp);
    const done = async ok => { inp.onblur = null; if (ok && inp.value.trim() && inp.value.trim() !== alias) { const r = await api('/api/account', { op: 'rename', alias, to: inp.value.trim() }); if (r.error) toast(r.error); } inp.blur(); loadAcc(); };
    inp.onkeydown = ev => { if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); ev.stopPropagation(); };
    inp.onblur = () => done(true);
    return;
  }
  if (t.classList.contains('del-b')) {
    if (!t.classList.contains('armed')) { t.classList.add('armed'); t.textContent = 'Supprimer ?'; setTimeout(() => { t.classList.remove('armed'); t.innerHTML = '&#10005; Supprimer'; }, 3000); return; }
    { const ri = card.querySelector('input.ren'); if (ri) ri.onblur = null; } /* le champ du nom ouvert bloque le redessin du panneau (loadAcc) : on le lache */ const r = await api('/api/account', { op: 'remove', alias }); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); if (r.error) toast(r.error); else { toast('Compte supprimé : ' + alias); accOpen = null; } return loadAcc(); // fiche fermee : le compte n'existe plus (un 2e clic donnait « compte inconnu »)
  }
  if (t.classList.contains('frz-b')) {
    const on = !card.classList.contains('frozen');
    const r = await api('/api/account', { op: 'freeze', alias, on });
    if (r.error) return toast(r.error);
    toast(on ? ('Compte congelé : ' + alias + (r.killed ? ' (' + r.killed + ' session(s) coupée(s))' : '')) : ('Compte dégelé : ' + alias));
    return loadAcc();
  }
  if (t.tagName === 'INPUT' || (card.classList.contains('on') && !(typeof ggViaActive === 'function' && ggViaActive(accData.google))) || !t.closest('.use-b')) return;
  const r = await api('/api/account', { op: 'use', alias });
  if (r.error) return toast(r.error);
  if (typeof setClaudeVia === 'function') setClaudeVia('anthropic');
  toast('Compte actif : ' + alias + ' (les sessions au repos repartent dessus au prochain message)');
  loadAcc(); setTimeout(refreshStatus, 400);
});

// ---------- Comptes Codex (OpenAI) : meme carte, memes jauges rondes, clic = compte des prochaines sessions Codex ----------
function cxHtml(c) {
  if (!c || !c.available || !(c.list || []).length) return '';
  let h = accFam('Codex', 'codex');
  for (const a of c.list) {
    const on = a.alias === c.active;
    const fr = !!a.frozen;
    h += '<div class="acc cx' + (on ? ' on' : '') + (fr ? ' frozen' : '') + '" data-a="' + esc(a.alias) + '" style="' + (fr ? 'opacity:.65;' : '') + '"><div class="hd"><span class="nm">' + esc(a.alias) + (a.email ? '<small>' + esc(a.email) + (a.plan ? ' \u00b7 ' + esc(a.plan) : '') + '</small>' : '') + '</span>'
      + '<span class="tag">' + (fr ? 'gelé' : a.pending ? 'connexion en cours' : on ? 'actif' : 'utiliser') + '</span>'
      + '<button class="ic ren-b" title="Renommer">&#9998;</button>' + '</div>'
      + (a.pending ? '' : '<div style="display:flex;gap:6px;margin-top:4px">' + (a.revoked ? '<button class="use-b relog-b">Reconnecter ce compte</button>' : on || fr ? '' : '<button class="use-b">Utiliser ce compte</button>') + '<button type="button" class="frz-b" style="background:transparent;border:1px solid var(--warn,#d97706);color:var(--warn,#d97706);border-radius:8px;padding:4px 9px;font-size:12px;font-weight:600;cursor:pointer">' + (fr ? 'Dégeler' : 'Congeler') + '</button></div>')
      + accMini([...(a.h5 || !a.d7 ? [['5 h', a.h5]] : []), ['7 j', a.d7]]) + '<div class="bd"><div class="rings">' + (a.h5 || !a.d7 ? accRing('5 h', a.h5) : '') + accRing('7 j', a.d7) + '</div></div>' // forfait sans fenetre de 5 h : une seule jauge
      + '<div class="meta">' + (a.error ? esc(a.error) : accAgo(a.at)) + (a.sub && a.sub.until && a.sub.plan && a.sub.plan !== 'free' ? ' · abonnement jusqu’au ' + new Date(a.sub.until).toLocaleDateString('fr-FR') : '') + (a.sessions ? ' \u00b7 ' + a.sessions + ' session(s) au travail' : '') + '</div></div>';
  }
  return h + '</div></section>';
}
async function cxClick(t, card) {
  const alias = card.dataset.a;
  if (t.closest('.relog-b')) return cxForm(alias);
  if (t.classList.contains('ren-b')) {
    const nm = card.querySelector('.nm'); nm.innerHTML = '<input class="ren" maxlength="24" value="' + esc(alias) + '">';
    const inp = nm.querySelector('input'); inp.focus(); inp.select();
    addDel(nm, inp);
    const done = async ok => { inp.onblur = null; if (ok && inp.value.trim() && inp.value.trim() !== alias) { const r = await api('/api/account', { op: 'cx-rename', alias, to: inp.value.trim() }); if (r.error) toast(r.error); } inp.blur(); loadAcc(); };
    inp.onkeydown = ev => { if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); ev.stopPropagation(); };
    inp.onblur = () => done(true);
    return;
  }
  if (t.classList.contains('del-b')) {
    if (!t.classList.contains('armed')) { t.classList.add('armed'); t.textContent = 'Supprimer ?'; setTimeout(() => { t.classList.remove('armed'); t.innerHTML = '&#10005; Supprimer'; }, 3000); return; }
    { const ri = card.querySelector('input.ren'); if (ri) ri.onblur = null; } /* le champ du nom ouvert bloque le redessin du panneau (loadAcc) : on le lache */ const r = await api('/api/account', { op: 'cx-remove', alias }); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); if (r.error) toast(r.error); else { toast('Compte supprimé : ' + alias); accOpen = null; } return loadAcc(); // fiche fermee : le compte n'existe plus (un 2e clic donnait « compte inconnu »)
  }
  if (t.classList.contains('frz-b')) {
    const on = !card.classList.contains('frozen');
    const r = await api('/api/account', { op: 'cx-freeze', alias, on });
    if (r.error) return toast(r.error);
    toast(on ? ('Compte Codex congelé : ' + alias + (r.killed ? ' (' + r.killed + ' session(s) coupée(s))' : '')) : ('Compte Codex dégelé : ' + alias));
    return loadAcc();
  }
  if (t.tagName === 'INPUT' || card.classList.contains('on') || !t.closest('.use-b')) return;
  const r = await api('/api/account', { op: 'cx-use', alias });
  if (r.error) return toast(r.error);
  toast('Compte Codex actif : ' + alias + ' (prochain message des sessions Codex)'); loadAcc();
}
function cxForm(relogin) { // relogin = nom d'un compte coupe par OpenAI, a reconnecter sur place
  const f = accFormEl(); if (!f) return;
  const seq = ++accFormSeq;
  f.dataset.prov = 'codex';
  f.classList.add('on');
  f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const w = preOpen();
  const close = () => {
    if (seq === accFormSeq) accFormSeq++;
    f.classList.remove('on'); delete f.dataset.prov; f.innerHTML = '';
    if (typeof accModal !== 'undefined' && accModal.contains(f)) accModal.classList.remove('on');
  };
  f.innerHTML = '<div class="msg acc-wait">' + ACC_SPIN + '<span>Préparation du code ChatGPT / Codex…</span></div>';
  const msg = (h, err) => { if (seq !== accFormSeq) return; const m = f.querySelector('.msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.innerHTML = h; } };
  (async () => {
    const post = typeof apiHttp === 'function' ? apiHttp : api;
    const r = await post('/api/account', relogin ? { op: 'cx-relogin', alias: relogin } : { op: 'cx-add' }).catch(e => ({ error: e.message || 'erreur réseau' }));
    if (seq !== accFormSeq) { try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } if (r && r.alias) api('/api/account', { op: 'cx-remove', alias: r.alias, onlyPending: true }).catch(() => {}); return; }
    if (r.error) { if (w) w.close(); f.innerHTML = '<div class="row"><button id="acccancel">Fermer</button></div><div class="msg err"></div>'; f.querySelector('#acccancel').onclick = close; return msg(esc(r.error), true); }
    const alias = r.alias, code = String(r.code || '').trim();
    const cancelCx = async () => { close(); try { if (w && !w.closed) w.close(); } catch (e) { /* ok */ } await api('/api/account', { op: 'cx-remove', alias, onlyPending: true }).catch(() => {}); loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); };
    const writeClip = async text => {
      if (!text) return false;
      try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fallback */ }
      try {
        const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        document.body.appendChild(ta); ta.focus(); ta.select();
        const ok = document.execCommand('copy'); ta.remove();
        return !!ok;
      } catch (e) { return false; }
    };
    const autoCopied = !!r.copied || await writeClip(code);
    const opened = goTo(w, r.url);
    if (seq !== accFormSeq) return;
    f.innerHTML = '<div class="acc-box">'
      + '<div class="acc-head"><span class="acc-head-ico">' + PROVIDER_LOGOS.codex + '</span><div class="acc-head-txt"><b class="acc-title">Connexion à Codex (ChatGPT)</b><small>'
      + (autoCopied ? 'Code déjà copié dans votre presse-papiers — collez-le (Ctrl+V) dans l’onglet OpenAI' : 'Copiez le code ci-dessous et collez-le dans l’onglet OpenAI')
      + '</small></div></div>'
      + '<div class="acc-steps">'
      + '<div class="acc-step"><span class="acc-num">1</span><div>' + (opened ? 'Dans l’onglet OpenAI ouvert, connectez-vous avec votre <b>compte ChatGPT</b>.' : '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">Ouvrez la page OpenAI</a> et connectez-vous avec votre <b>compte ChatGPT</b>.') + '</div></div>'
      + '<div class="acc-step"><span class="acc-num">2</span><div>' + (autoCopied ? 'Faites simplement <b>Ctrl+V</b> (code déjà copié) :' : 'Copiez puis collez ce code sur OpenAI :') + '</div></div>'
      + '</div>'
      + '<div class="acc-code-bar"><span class="acc-code-val" data-noi18n>' + esc(code || '?') + '</span>'
      + '<button type="button" id="cxcopy" class="acc-copy-btn' + (autoCopied ? ' copied' : '') + '">' + (autoCopied ? ACC_CHECK_SVG + '<span>Copié !</span>' : ACC_COPY_SVG + '<span>Copier</span>') + '</button></div>'
      + '<div class="msg"></div>'
      + '<div class="acc-status"><span class="acc-status-l">' + ACC_SPIN + '<span>En attente de votre connexion…</span></span>'
      + '<span class="acc-status-r"><a class="acc-reopen" href="' + esc(r.url) + '" target="_blank" rel="noopener">Rouvrir OpenAI</a><button type="button" id="acccancel" class="acc-cancel">Annuler</button></span></div>'
      + '</div>';
    f.querySelector('#acccancel').onclick = cancelCx;
    const cbtn = f.querySelector('#cxcopy');
    let copyT = 0;
    const markCopied = () => {
      if (!cbtn) return;
      clearTimeout(copyT);
      cbtn.classList.add('copied');
      cbtn.innerHTML = ACC_CHECK_SVG + '<span>Copié !</span>';
      copyT = setTimeout(() => { if (cbtn.isConnected) { cbtn.classList.remove('copied'); cbtn.innerHTML = ACC_COPY_SVG + '<span>Copier</span>'; } }, 2600);
    };
    if (cbtn) cbtn.onclick = async () => {
      if (await writeClip(code)) { markCopied(); toast('Code copié : ' + code); }
      else toast('Sélectionnez le code pour le copier');
    };
    for (let i = 0; i < 180 && seq === accFormSeq && f.classList.contains('on'); i++) {
      await new Promise(res => setTimeout(res, 2000));
      if (seq !== accFormSeq) return;
      const get = typeof apiHttp === 'function' ? apiHttp : api;
      const st = await get('/api/account/cx-login?alias=' + encodeURIComponent(alias)).catch(() => ({}));
      if (seq !== accFormSeq) return;
      if (st.done) { if (st.ok) { try { if (w && !w.closed) w.close(); } catch (e) { /* deja ferme */ } toast('Compte Codex connecté'); close(); loadAcc(); if (typeof loginGateCheck === 'function') loginGateCheck(); return; } return msg('Échec de la connexion : ' + esc(st.tail || '?'), true); }
      if (st.none) return msg('Connexion interrompue : cliquez sur Annuler puis réessayez.', true);
    }
    if (seq === accFormSeq && f.classList.contains('on')) msg('Délai de connexion dépassé. Cliquez sur Annuler puis réessayez.', true);
  })();
}
