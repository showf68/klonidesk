'use strict';
// ---------- Centre de mises a jour & outils CLI (KloniDesk, Claude Code, Codex, Antigravity / agy) ----------
// Menu ... > Page > « Mises a jour & outils » + raccourci dans Parametres + bouton direct depuis « Ajouter un compte ».
let updData = null, updRunning = new Set(), updMsgs = {}, updChecking = false, updStale = false, updAnimated = false, updTick = null;
const updStarted = {}; // cible -> heure de debut (chrono « Mise a jour… 1:23 »)
const UPD_LS = 'kloni.upd.v2';
const UPD_SPIN = '<i class="ubspin"></i>';
const UPD_NOTES = { claude: 'https://github.com/anthropics/claude-code/releases', codex: 'https://github.com/openai/codex/releases', opencode: 'https://github.com/anomalyco/opencode/releases' };
// Derniere mesure gardee dans le navigateur : la fenetre s'ouvre PLEINE tout de suite, la mesure fraiche se fait en fond
function updLoadCached() {
  try { const j = JSON.parse(localStorage.getItem(UPD_LS) || 'null'); if (j && j.tools && j.klonidesk) return j; } catch (e) { /* illisible */ }
  return null;
}
function updSaveCached() { try { if (updData) localStorage.setItem(UPD_LS, JSON.stringify(updData)); } catch (e) { /* quota */ } }
function updFmtDur(ms) { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
// Le lanceur (Astra 6.3...) lit `meta` charge au demarrage : quand le cache Codex change, il restait sur l'ancienne version
function updSyncMeta() {
  return api('/api/meta').then(mm => {
    if (!mm || mm.error) return;
    const changed = ['codexModels', 'opencodeModels', 'models', 'codex', 'opencode', 'google'].some(k => JSON.stringify(mm[k]) !== JSON.stringify(meta[k]));
    if (!changed) return;
    meta = mm;
    if (typeof refreshLaunchBar === 'function') refreshLaunchBar();
    if (typeof showWelcome === 'function' && !cur) showWelcome();
    if (typeof updateTop === 'function') updateTop();
  }).catch(() => {});
}
function updTickStart() {
  if (updTick) return;
  updTick = setInterval(() => {
    document.querySelectorAll('#updmodal .uelapsed[data-t]').forEach(e => { const t0 = updStarted[e.dataset.t]; if (t0) e.textContent = updFmtDur(Date.now() - t0); });
    const w = document.querySelector('#updmodal .usum small[data-at]');
    if (w && !updChecking) w.textContent = 'Vérifié ' + ago(Number(w.dataset.at));
    const m = document.getElementById('updmodal');
    if (!updRunning.size && (!m || !m.classList.contains('on'))) { clearInterval(updTick); updTick = null; }
  }, 1000);
}
window._updPrefetch = async function () {
  if (!updData) { updData = updLoadCached(); if (updData) updStale = true; updPaintMenuBtn(); }
  try { updData = await api('/api/updates'); updStale = false; updSaveCached(); updPaintMenuBtn(); updSyncMeta(); } catch (e) { /* hors ligne : on garde le cache */ }
};

function updCountIssues(d) {
  if (!d) return { total: 0, missing: 0, updates: 0 };
  let missing = 0, updates = 0;
  const k = d.klonidesk || {};
  if (k.behind > 0 || k.serverPending || k.frozen) updates++;
  for (const t of d.tools || []) {
    if (!t.installed) missing++;
    else if (t.outdated) updates++;
  }
  if (d.models && d.models.outdated > 0) updates += d.models.outdated;
  return { total: missing + updates, missing, updates };
}

function updPaintMenuBtn() {
  const b = document.getElementById('updbtn');
  if (!b) return;
  const c = updCountIssues(updData);
  b.classList.toggle('has-upd', c.total > 0);
  b.classList.toggle('has-miss', c.missing > 0 && c.updates === 0);
  const old = b.querySelector('.updbadge');
  if (old) old.remove();
  if (c.total > 0) b.appendChild(el('span', 'updbadge', String(c.total)));
  b.title = c.total > 0
    ? (c.updates ? c.updates + ' mise(s) à jour' : '') + (c.updates && c.missing ? ' · ' : '') + (c.missing ? c.missing + ' outil(s) manquant(s)' : '')
    : 'Mettre à jour KloniDesk et vérifier Claude Code, Codex, Antigravity et OpenCode';
}

function updEnsureModal() {
  let m = document.getElementById('updmodal');
  if (m) return m;
  m = el('div', ''); m.id = 'updmodal';
  m.innerHTML = '<div class="ucard"><div class="uhead"><h3>Mises à jour et outils</h3>'
    + '<button type="button" id="updcheck">Vérifier</button>'
    + '<button type="button" id="updall" class="uprim">Tout mettre à jour</button>'
    + '<button type="button" id="updclose" class="ux" title="Fermer">&#x2715;</button>'
    + '</div><div class="usum" id="updsum"></div><div class="ubody" id="updbody"></div></div>';
  document.body.appendChild(m);
  m.onclick = e => { if (e.target === m) m.classList.remove('on'); };
  m.querySelector('#updclose').onclick = () => m.classList.remove('on');
  m.querySelector('#updcheck').onclick = () => updRefresh(true);
  m.querySelector('#updall').onclick = () => updRunAction('all', 'update');
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && m.classList.contains('on')) { e.stopPropagation(); m.classList.remove('on'); } });
  return m;
}

function updIconHtml(id) {
  const L = typeof PROVIDER_LOGOS !== 'undefined' ? PROVIDER_LOGOS : null;
  if (id === 'klonidesk') return '<span class="uico ic-kloni"><img src="/icon-512.png" alt="" style="width:100%;height:100%;border-radius:10px;display:block"></span>';
  if (id === 'claude') return '<span class="uico ic-claude">' + (L && L.claude ? L.claude : 'A') + '</span>';
  if (id === 'codex') return '<span class="uico ic-codex">' + (L && L.codex ? L.codex : 'O') + '</span>';
  if (id === 'opencode') return '<span class="uico ic-opencode">' + (L && L.opencode ? L.opencode : 'OC') + '</span>';
  if (id === 'agy') return '<span class="uico ic-agy">' + (L && L.google ? L.google : 'G') + '</span>';
  return '<span class="uico">?</span>';
}

function updSkelCard(big) {
  return '<div class="uitem uskel"><div class="utop"><span class="uico sk"></span><div class="uinfo"><div class="sk sk-l1"></div><div class="sk sk-l2"></div>' + (big ? '<div class="sk sk-l3"></div>' : '') + '</div><span class="sk sk-btn"></span></div></div>';
}
function updSkeleton() {
  return updSkelCard(true)
    + '<div class="ucol"><div class="usec">Outils CLI sur cette machine</div>' + updSkelCard(true) + updSkelCard(true) + updSkelCard(true) + updSkelCard(true) + '</div>'
    + '<div class="ucol"><div class="usec">Modèles IA (dernières versions)</div>' + updSkelCard(false) + updSkelCard(false) + updSkelCard(false) + '</div>';
}

function updRenderModal() {
  const m = updEnsureModal();
  const body = m.querySelector('#updbody');
  const sum = m.querySelector('#updsum');
  const allBtn = m.querySelector('#updall');
  const chkBtn = m.querySelector('#updcheck');
  const anyBusy = updRunning.size > 0 || !!(updData && updData.busy);
  chkBtn.disabled = anyBusy || updChecking;
  chkBtn.innerHTML = updChecking ? UPD_SPIN + 'Vérification…' : 'Vérifier';
  if (!updData) {
    allBtn.disabled = true;
    sum.className = 'usum warn';
    sum.innerHTML = '<i class="uspin"></i><span>Vérification de KloniDesk et des outils installés…</span>';
    body.innerHTML = updSkeleton();
    return;
  }
  const k = updData.klonidesk || {};
  const tools = updData.tools || [];
  const cnt = updCountIssues(updData);
  const hasUpd = (k.canUpdate && (k.behind > 0 || k.serverPending)) || tools.some(t => t.installed && t.outdated && t.canUpdate) || !!(updData.models && updData.models.outdated > 0);
  allBtn.disabled = anyBusy || !hasUpd;
  allBtn.style.display = hasUpd || updRunning.has('all') ? '' : 'none';
  allBtn.innerHTML = updRunning.has('all') ? UPD_SPIN + 'Mise à jour…' : 'Tout mettre à jour' + (cnt.updates > 1 ? ' (' + cnt.updates + ')' : '');

  const whenTxt = updChecking ? 'Mesure en cours…' : (updData.at ? 'Vérifié ' + (typeof ago === 'function' ? ago(updData.at) : 'à l’instant') : '');
  const when = '<small data-at="' + (updData.at || 0) + '">' + esc(whenTxt) + '</small>';
  const spin = updChecking ? '<i class="uspin"></i>' : '';
  if (cnt.total === 0) {
    sum.className = 'usum';
    sum.innerHTML = spin + '<span>Tout est installé et à jour</span>' + when;
  } else {
    const bits = [];
    if (cnt.updates) bits.push(cnt.updates + ' mise' + (cnt.updates > 1 ? 's' : '') + ' à jour disponible' + (cnt.updates > 1 ? 's' : ''));
    if (cnt.missing) bits.push(cnt.missing + ' outil' + (cnt.missing > 1 ? 's' : '') + ' manquant' + (cnt.missing > 1 ? 's' : ''));
    sum.className = 'usum ' + (cnt.missing && !cnt.updates ? 'miss' : 'warn');
    sum.innerHTML = spin + '<span>' + esc(bits.join(' · ')) + '</span>' + when;
  }

  const parts = [];
  // 1. Carte KloniDesk
  const kBusy = updRunning.has('klonidesk') || k.busy;
  let kPill = '<span class="upill ok">À jour</span>';
  let kAct = 'Vérifier / MAJ', kPrim = false, kShowBtn = true;
  if (k.frozen) { kPill = '<span class="upill warn">Ancien dossier</span>'; kAct = 'Dossier gelé'; }
  else if (k.behind > 0) { kPill = '<span class="upill upd">' + k.behind + ' mise' + (k.behind > 1 ? 's' : '') + ' à jour</span>'; kAct = 'Mettre à jour'; kPrim = true; }
  else if (k.serverPending) { kPill = '<span class="upill upd">Relance prête</span>'; kAct = 'Relancer'; kPrim = true; }
  else { kAct = 'Rechercher'; kShowBtn = true; }
  const kNeeds = !k.frozen && (k.behind > 0 || k.serverPending);
  const kVer = k.head
    ? '<strong>' + esc(k.head) + '</strong>' + (k.headDate ? '<span>(' + esc(k.headDate) + ')</span>' : '') + (k.behind > 0 && k.origin && k.origin !== k.head ? '<span>→</span><span class="unew">' + esc(k.origin) + '</span>' : '')
    : '';
  const kMsg = updMsgs.klonidesk;
  parts.push('<div class="uitem ukloni' + (kNeeds ? ' needs' : '') + (kBusy ? ' busy' : '') + '"><div class="utop">'
    + updIconHtml('klonidesk')
    + '<div class="uinfo"><div class="uname"><b>KloniDesk</b>' + kPill + '</div>'
    + '<div class="udesc">Interface web et serveur local</div>'
    + (kVer ? '<div class="uver">' + kVer + '</div>' : '')
    + '</div>'
    + (kShowBtn ? '<button type="button" class="uact' + (kPrim ? ' prim' : '') + '" data-t="klonidesk" data-a="' + (kNeeds ? 'update' : 'check') + '"' + (kBusy || (kNeeds && !k.canUpdate) || (!kNeeds && updChecking) ? ' disabled' : '') + '>' + (kBusy ? UPD_SPIN + 'Mise à jour…<span class="uelapsed" data-t="klonidesk"></span>' : (!kNeeds && updChecking ? UPD_SPIN + 'Recherche…' : kAct)) + '</button>' : '')
    + '</div>'
    + (k.note ? '<div class="unote">' + esc(k.note) + '</div>' : '')
    + (kMsg ? '<div class="unote ' + (kMsg.ok ? 'ok' : 'err') + '">' + esc(kMsg.text) + '</div>' : '')
    + '</div>');

  // 2. Outils CLI
  parts.push('<div class="ucol"><div class="usec">Outils CLI sur cette machine</div>');
  for (const t of tools) {
    const tBusy = updRunning.has(t.id) || t.busy;
    let pill = tBusy ? '<span class="upill upd">En cours</span>' : '<span class="upill ok">À jour</span>';
    let rightHtml = '';
    if (!t.installed) {
      pill = '<span class="upill miss">Manquant</span>';
      rightHtml = '<button type="button" class="uact prim" data-t="' + esc(t.id) + '" data-a="install"' + (tBusy || !t.canInstall ? ' disabled' : '') + '>' + (tBusy ? UPD_SPIN + 'Installation…<span class="uelapsed" data-t="' + esc(t.id) + '"></span>' : 'Installer') + '</button>';
    } else if (t.outdated) {
      pill = '<span class="upill upd">Mise à jour</span>';
      rightHtml = '<button type="button" class="uact prim" data-t="' + esc(t.id) + '" data-a="update"' + (tBusy || !t.canUpdate ? ' disabled' : '') + '>' + (tBusy ? UPD_SPIN + 'Mise à jour…<span class="uelapsed" data-t="' + esc(t.id) + '"></span>' : 'Mettre à jour') + '</button>';
    } else if (tBusy) {
      rightHtml = '<button type="button" class="uact" disabled>' + UPD_SPIN + 'Mise à jour…<span class="uelapsed" data-t="' + esc(t.id) + '"></span></button>';
    } else {
      rightHtml = '<span class="uoktag">&#10003; À jour</span>';
    }
    const verLine = t.installed
      ? '<strong>' + esc(t.current || '?') + '</strong>'
        + (t.outdated && t.latest ? '<span>→</span><span class="unew">' + esc(t.latest) + '</span>' : '')
        + (t.method ? '<span class="umeth">' + esc(t.method) + '</span>' : '')
      : (t.latest ? '<span>Disponible :</span><strong>' + esc(t.latest) + '</strong>' : '<span>Non détecté sur cette machine</span>');
    const tMsg = updMsgs[t.id];
    const openAccBtn = tMsg && tMsg.ok && tMsg.justInstalled && (t.id === 'agy' || t.id === 'codex')
      ? '<button type="button" class="ulink" data-openacc="' + esc(t.id) + '">Ajouter un compte</button>'
      : '';
    parts.push('<div class="uitem' + (!t.installed ? ' miss' : '') + (tBusy ? ' busy' : '') + '"' + (t.path ? ' title="' + esc(t.path) + '"' : '') + '><div class="utop">'
      + updIconHtml(t.id)
      + '<div class="uinfo"><div class="uname"><b>' + esc(t.name) + '</b>' + pill + '</div>'
      + '<div class="udesc">' + esc(t.desc) + '</div>'
      + '<div class="uver">' + verLine + '</div>'
      + '</div>' + rightHtml + '</div>'
      + (tBusy ? '<div class="unote slow">Les installations npm peuvent durer plusieurs minutes sur cette machine : tu peux fermer la fenêtre, ça continue.</div>' : '')
      + ((t.installed && t.path) || UPD_NOTES[t.id] ? '<div class="ufoot">'
        + (t.installed && t.path ? '<button type="button" class="umini" data-copy="' + esc(t.path) + '" title="Copier le chemin">' + esc(t.path.replace(/^\/home\/[^/]+/, '~')) + '</button>' : '')
        + (UPD_NOTES[t.id] ? '<a class="umini" href="' + UPD_NOTES[t.id] + '" target="_blank" rel="noopener">Notes de version ↗</a>' : '')
        + '</div>' : '')
      + (t.note ? '<div class="unote">' + esc(t.note) + '</div>' : '')
      + (tMsg ? '<div class="unote ' + (tMsg.ok ? 'ok' : 'err') + '"><span>' + esc(tMsg.text) + '</span>' + openAccBtn + '</div>' : '')
      + '</div>');
  }
  parts.push('</div>'); // fin colonne Outils CLI (deux colonnes : Outils | Modèles)
  // 3. Modèles IA (dernières versions par fournisseur)
  const mod = updData.models;
  const mBusy = updRunning.has('models');
  const mMsg = updMsgs.models;
  parts.push('<div class="ucol"><div class="usec umodhead"><span>Modèles IA (dernières versions)</span>'
    + '<button type="button" class="uact umodbtn' + (mod && mod.outdated > 0 ? ' prim' : '') + '" data-t="models" data-a="update"' + (mBusy || anyBusy ? ' disabled' : '') + '>'
    + (mBusy ? UPD_SPIN + 'Vérification…' : (mod && mod.outdated > 0 ? 'Mettre à jour les modèles' : 'Vérifier & mettre à jour')) + '</button></div>');
  if (mod && Array.isArray(mod.providers)) {
    for (const p of mod.providers) {
      const pOut = (p.items || []).filter(x => x.outdated).length;
      const pill = pOut > 0 ? '<span class="upill upd">' + pOut + ' MAJ</span>'
        : p.status === 'error' ? '<span class="upill miss">Erreur</span>'
        : p.status === 'unverified' ? '<span class="upill">Non vérifié</span>'
        : '<span class="upill ok">À jour</span>';
      const rows = (p.items || []).map(x => '<span class="umchip' + (x.outdated ? ' upd' : '') + '" title="' + esc(x.current + (x.outdated && x.latest ? ' → ' + x.latest : '')) + '">'
        + '<b>' + esc(x.label) + '</b>'
        + '<code>' + esc(x.current) + '</code>'
        + (x.outdated && x.latest ? '<em>→ ' + esc(x.latest) + '</em>' : '')
        + '</span>').join('');
      parts.push('<div class="uitem umod' + (mBusy ? ' busy' : '') + '"><div class="utop">'
        + updIconHtml(p.id)
        + '<div class="uinfo"><div class="uname"><b>' + esc(p.name) + '</b>' + pill + '</div>'
        + (p.note ? '<div class="udesc">' + esc(p.note) + '</div>' : '')
        + '</div></div>'
        + '<div class="umchips">' + rows + '</div></div>');
    }
  }
  if (mMsg) parts.push('<div class="unote ' + (mMsg.ok ? 'ok' : 'err') + '">' + esc(mMsg.text) + '</div>');
  parts.push('</div>'); // fin colonne Modèles
  if (updMsgs.all) parts.push('<div class="unote ' + (updMsgs.all.ok ? 'ok' : 'err') + '">' + esc(updMsgs.all.text) + '</div>');

  body.innerHTML = parts.join('');
  if (!updAnimated) { updAnimated = true; body.classList.add('uenter'); setTimeout(() => body.classList.remove('uenter'), 700); }
  body.querySelectorAll('.umini[data-copy]').forEach(b => { b.onclick = () => { try { navigator.clipboard.writeText(b.dataset.copy); if (typeof toast === 'function') toast('Chemin copié'); } catch (e) { /* presse-papiers refuse */ } }; });
  if (updRunning.size || (updData && updData.busy)) updTickStart();
  body.querySelectorAll('.uact[data-t]').forEach(btn => {
    btn.onclick = () => btn.dataset.a === 'check' ? updRefresh(true) : updRunAction(btn.dataset.t, btn.dataset.a);
  });
  body.querySelectorAll('.ulink[data-openacc]').forEach(btn => {
    btn.onclick = () => {
      m.classList.remove('on');
      const ab = document.getElementById('accbtn');
      if (ab) ab.click();
      setTimeout(() => { if (typeof accChooser === 'function') accChooser(); }, 180);
    };
  });
}

async function updRefresh(fresh) {
  if (updChecking) return;
  updChecking = true;
  const m0 = document.getElementById('updmodal');
  const paint = () => { updPaintMenuBtn(); const m = document.getElementById('updmodal'); if (m && m.classList.contains('on')) updRenderModal(); };
  if (m0 && m0.classList.contains('on')) updRenderModal();
  try {
    // 1) reponse immediate du serveur (cache) : la fenetre se remplit sans attendre le reseau
    if (!updData || updStale) {
      try { const q = await api('/api/updates'); if (q && q.tools) { updData = q; updStale = false; paint(); } } catch (e) { /* on tente la mesure fraiche */ }
    }
    // 2) mesure fraiche en fond
    if (fresh) updData = await api('/api/updates?fresh=1');
    updStale = false;
    updSaveCached();
    if (updMsgs.all && updMsgs.all.refreshErr) delete updMsgs.all;
  } catch (e) {
    if ((!updData || fresh) && (!updMsgs.all || updMsgs.all.refreshErr)) updMsgs.all = { ok: false, refreshErr: true, text: 'Vérification impossible : ' + (e && e.message ? e.message : 'erreur réseau') };
  } finally {
    updChecking = false;
  }
  paint();
  updSyncMeta();
}

async function updPollJob(jobId) {
  const deadline = Date.now() + 12 * 60000;
  let errs = 0;
  while (Date.now() < deadline) {
    await new Promise(x => setTimeout(x, 1500));
    try {
      const j = await api('/api/updates?job=' + encodeURIComponent(jobId));
      errs = 0;
      if (!j || j.ok === false) return { ok: false, error: (j && j.error) || 'Suivi de la mise à jour interrompu.' };
      if (j.status === 'done') return j.result || { ok: false, error: 'Résultat manquant.' };
    } catch (e) {
      if (++errs >= 6) throw e;
    }
  }
  return { ok: false, error: 'Délai dépassé (12 min).' };
}

async function updRunAction(target, action) {
  if (updRunning.has(target)) return;
  updRunning.add(target);
  updStarted[target] = Date.now();
  delete updMsgs[target];
  updRenderModal();
  updTickStart();
  try {
    const start = await api('/api/updates', { target, action, async: true });
    const r = start && start.started && start.jobId ? await updPollJob(start.jobId) : start;
    updMsgs[target] = { ok: !!(r && r.ok), text: (r && (r.message || r.error)) || 'Terminé.', justInstalled: action === 'install' };
    if (r && r.ok) {
      if (typeof toast === 'function') toast(r.message || 'Mise à jour effectuée');
      if (target !== 'klonidesk' && typeof loadAcc === 'function') loadAcc();
      if (target === 'models') {
        api('/api/meta').then(mm => {
          if (mm && !mm.error) {
            meta = mm;
            if (typeof refreshLaunchBar === 'function') refreshLaunchBar();
            if (typeof showWelcome === 'function' && !cur) showWelcome();
            if (typeof updateTop === 'function') updateTop();
          }
        }).catch(() => {});
      }
      if (r.restart && typeof reloadServer === 'function') {
        const m = document.getElementById('updmodal');
        if (m) m.classList.remove('on');
        reloadServer(false);
        return;
      }
      if (r.pageOnly) {
        if (typeof saveDraft === 'function') saveDraft();
        if (typeof rlBanner === 'function') rlBanner('KloniDesk mis à jour : rechargement de la page…', true);
        setTimeout(() => location.reload(), 600);
        return;
      }
    } else if (typeof toast === 'function') {
      toast((r && r.error) || 'Échec de la mise à jour');
    }
  } catch (e) {
    updMsgs[target] = { ok: false, text: 'Erreur réseau : ' + e.message };
  } finally {
    updRunning.delete(target);
    await updRefresh(true);
  }
}

window._openUpdatesPanel = async function (autoInstallId) {
  // la feuille de style charge en parallele du script : on l'attend (max 1,5 s) pour ne jamais montrer une fenetre nue
  const lk = document.querySelector('link[href*="/web/mod/updates.css"]');
  if (lk && !lk.sheet) await new Promise(r => { lk.addEventListener('load', r, { once: true }); lk.addEventListener('error', r, { once: true }); setTimeout(r, 1500); });
  const m = updEnsureModal();
  if (!updData) { updData = updLoadCached(); if (updData) updStale = true; }
  m.classList.add('on');
  updTickStart();
  updRenderModal();
  await updRefresh(true);
  if (autoInstallId && updData) {
    const t = (updData.tools || []).find(x => x.id === autoInstallId);
    if (t && !t.installed && t.canInstall) updRunAction(autoInstallId, 'install');
  }
};

if (!EMBED) {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const m = document.getElementById('updmodal');
      if (m && m.classList.contains('on')) m.classList.remove('on');
    }
  });
}
