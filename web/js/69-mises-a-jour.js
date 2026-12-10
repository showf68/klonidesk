'use strict';
// ---------- Centre de mises a jour & outils CLI (KloniDesk, Claude Code, Codex, Antigravity / agy) ----------
// Menu ... > Page > « Mises a jour & outils » + raccourci dans Parametres + bouton direct depuis « Ajouter un compte ».
let updData = null, updRunning = new Set(), updMsgs = {}, updChecking = false;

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
    : 'Mettre à jour KloniDesk et vérifier Claude Code, Codex et Antigravity';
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
  if (id === 'agy') return '<span class="uico ic-agy">' + (L && L.google ? L.google : 'G') + '</span>';
  return '<span class="uico">?</span>';
}

function updRenderModal() {
  const m = updEnsureModal();
  const body = m.querySelector('#updbody');
  const sum = m.querySelector('#updsum');
  const allBtn = m.querySelector('#updall');
  const chkBtn = m.querySelector('#updcheck');
  const anyBusy = updRunning.size > 0 || !!(updData && updData.busy);
  chkBtn.disabled = anyBusy || updChecking;
  chkBtn.textContent = updChecking ? 'Vérification…' : 'Vérifier';
  if (!updData) {
    allBtn.disabled = true;
    sum.className = 'usum warn';
    sum.innerHTML = '<span>Vérification de KloniDesk et des outils installés…</span>';
    body.innerHTML = '';
    return;
  }
  const k = updData.klonidesk || {};
  const tools = updData.tools || [];
  const cnt = updCountIssues(updData);
  const hasUpd = (k.canUpdate && (k.behind > 0 || k.serverPending)) || tools.some(t => t.installed && t.outdated && t.canUpdate) || !!(updData.models && updData.models.outdated > 0);
  allBtn.disabled = anyBusy || !hasUpd;
  allBtn.style.display = hasUpd || updRunning.has('all') ? '' : 'none';
  allBtn.textContent = updRunning.has('all') ? 'Mise à jour…' : 'Tout mettre à jour';

  const when = updData.at ? 'Vérifié ' + (typeof ago === 'function' ? ago(updData.at) : 'à l’instant') : '';
  if (cnt.total === 0) {
    sum.className = 'usum';
    sum.innerHTML = '<span>Tout est installé et à jour</span><small>' + esc(when) + '</small>';
  } else {
    const bits = [];
    if (cnt.updates) bits.push(cnt.updates + ' mise' + (cnt.updates > 1 ? 's' : '') + ' à jour disponible' + (cnt.updates > 1 ? 's' : ''));
    if (cnt.missing) bits.push(cnt.missing + ' outil' + (cnt.missing > 1 ? 's' : '') + ' manquant' + (cnt.missing > 1 ? 's' : ''));
    sum.className = 'usum ' + (cnt.missing && !cnt.updates ? 'miss' : 'warn');
    sum.innerHTML = '<span>' + esc(bits.join(' · ')) + '</span><small>' + esc(when) + '</small>';
  }

  const parts = [];
  // 1. Carte KloniDesk
  const kBusy = updRunning.has('klonidesk') || k.busy;
  let kPill = '<span class="upill ok">À jour</span>';
  let kAct = 'Vérifier / MAJ', kPrim = false, kShowBtn = true;
  if (k.frozen) { kPill = '<span class="upill warn">Ancien dossier</span>'; kAct = 'Dossier gelé'; }
  else if (k.behind > 0) { kPill = '<span class="upill upd">' + k.behind + ' mise' + (k.behind > 1 ? 's' : '') + ' à jour</span>'; kAct = 'Mettre à jour'; kPrim = true; }
  else if (k.serverPending) { kPill = '<span class="upill upd">Relance prête</span>'; kAct = 'Relancer'; kPrim = true; }
  else { kAct = 'Mettre à jour'; kShowBtn = true; }
  const kVer = k.head
    ? '<strong>' + esc(k.head) + '</strong>' + (k.headDate ? '<span>(' + esc(k.headDate) + ')</span>' : '') + (k.origin && k.origin !== k.head ? '<span>→</span><span class="unew">' + esc(k.origin) + '</span>' : '')
    : '';
  const kMsg = updMsgs.klonidesk;
  parts.push('<div class="uitem ukloni' + (kBusy ? ' busy' : '') + '"><div class="utop">'
    + updIconHtml('klonidesk')
    + '<div class="uinfo"><div class="uname"><b>KloniDesk</b>' + kPill + '</div>'
    + '<div class="udesc">Interface web et serveur local</div>'
    + (kVer ? '<div class="uver">' + kVer + '</div>' : '')
    + '</div>'
    + (kShowBtn ? '<button type="button" class="uact' + (kPrim ? ' prim' : '') + '" data-t="klonidesk" data-a="update"' + (kBusy || !k.canUpdate ? ' disabled' : '') + '>' + (kBusy ? 'Mise à jour…' : kAct) + '</button>' : '')
    + '</div>'
    + (k.note ? '<div class="unote">' + esc(k.note) + '</div>' : '')
    + (kMsg ? '<div class="unote ' + (kMsg.ok ? 'ok' : 'err') + '">' + esc(kMsg.text) + '</div>' : '')
    + '</div>');

  // 2. Outils CLI
  parts.push('<div class="ucol"><div class="usec">Outils CLI sur cette machine</div>');
  for (const t of tools) {
    const tBusy = updRunning.has(t.id) || t.busy;
    let pill = '<span class="upill ok">À jour</span>';
    let rightHtml = '';
    if (!t.installed) {
      pill = '<span class="upill miss">Manquant</span>';
      rightHtml = '<button type="button" class="uact prim" data-t="' + esc(t.id) + '" data-a="install"' + (tBusy || !t.canInstall ? ' disabled' : '') + '>' + (tBusy ? 'Installation…' : 'Installer') + '</button>';
    } else if (t.outdated) {
      pill = '<span class="upill upd">Mise à jour</span>';
      rightHtml = '<button type="button" class="uact prim" data-t="' + esc(t.id) + '" data-a="update"' + (tBusy || !t.canUpdate ? ' disabled' : '') + '>' + (tBusy ? 'Mise à jour…' : 'Mettre à jour') + '</button>';
    } else if (tBusy) {
      rightHtml = '<button type="button" class="uact" disabled>En cours…</button>';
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
    + (mBusy ? 'Vérification…' : (mod && mod.outdated > 0 ? 'Mettre à jour les modèles' : 'Vérifier & mettre à jour')) + '</button></div>');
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
        + '<div class="umchips">' + rows + '</div>'
        + '</div></div></div>');
    }
  }
  if (mMsg) parts.push('<div class="unote ' + (mMsg.ok ? 'ok' : 'err') + '">' + esc(mMsg.text) + '</div>');
  parts.push('</div>'); // fin colonne Modèles
  if (updMsgs.all) parts.push('<div class="unote ' + (updMsgs.all.ok ? 'ok' : 'err') + '">' + esc(updMsgs.all.text) + '</div>');

  body.innerHTML = parts.join('');
  body.querySelectorAll('.uact[data-t]').forEach(btn => {
    btn.onclick = () => updRunAction(btn.dataset.t, btn.dataset.a);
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
  updChecking = true;
  const m0 = document.getElementById('updmodal');
  if (m0 && m0.classList.contains('on')) updRenderModal();
  try {
    updData = await api('/api/updates' + (fresh ? '?fresh=1' : ''));
    if (updMsgs.all && updMsgs.all.refreshErr) delete updMsgs.all;
  } catch (e) {
    if ((!updData || fresh) && (!updMsgs.all || updMsgs.all.refreshErr)) updMsgs.all = { ok: false, refreshErr: true, text: 'Vérification impossible : ' + (e && e.message ? e.message : 'erreur réseau') };
  } finally {
    updChecking = false;
  }
  updPaintMenuBtn();
  const m = document.getElementById('updmodal');
  if (m && m.classList.contains('on')) updRenderModal();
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
  delete updMsgs[target];
  updRenderModal();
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
  const m = updEnsureModal();
  m.classList.add('on');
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
