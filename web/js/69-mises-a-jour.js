'use strict';
// ---------- Centre de mises a jour & outils CLI (KloniDesk, Claude Code, Codex, Antigravity / agy) ----------
// Menu ... > Page > « Mises a jour & outils » + raccourci dans Parametres + bouton direct depuis « Ajouter un compte ».
let updData = null, updRunning = new Set(), updMsgs = {};

function updCountIssues(d) {
  if (!d) return { total: 0, missing: 0, updates: 0 };
  let missing = 0, updates = 0;
  const k = d.klonidesk || {};
  if (k.behind > 0 || k.serverPending || k.frozen) updates++;
  for (const t of d.tools || []) {
    if (!t.installed) missing++;
    else if (t.outdated) updates++;
  }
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
  if (c.total > 0) {
    const sp = el('span', 'updbadge', String(c.total));
    b.appendChild(sp);
  }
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
    + '<button type="button" id="updclose">Fermer</button>'
    + '</div><div class="ubody" id="updbody"></div></div>';
  document.body.appendChild(m);
  m.onclick = e => { if (e.target === m) m.classList.remove('on'); };
  m.querySelector('#updclose').onclick = () => m.classList.remove('on');
  m.querySelector('#updcheck').onclick = () => updRefresh(true);
  m.querySelector('#updall').onclick = () => updRunAction('all', 'update');
  return m;
}

function updRenderModal() {
  const m = updEnsureModal();
  const body = m.querySelector('#updbody');
  const allBtn = m.querySelector('#updall');
  const chkBtn = m.querySelector('#updcheck');
  const anyBusy = updRunning.size > 0 || !!(updData && updData.busy);
  chkBtn.disabled = anyBusy;
  if (!updData) {
    allBtn.disabled = true;
    body.innerHTML = '<div class="unote">Vérification de KloniDesk et des outils installés…</div>';
    return;
  }
  const k = updData.klonidesk || {};
  const tools = updData.tools || [];
  const hasUpd = (k.canUpdate && (k.behind > 0 || k.serverPending)) || tools.some(t => t.installed && t.outdated && t.canUpdate);
  allBtn.disabled = anyBusy || !hasUpd;
  allBtn.textContent = updRunning.has('all') ? 'Mise à jour…' : 'Tout mettre à jour';

  const parts = [];
  // 1. Carte KloniDesk
  const kBusy = updRunning.has('klonidesk') || k.busy;
  let kPill = '<span class="upill ok">À jour</span>';
  let kAct = 'Mettre à jour', kPrim = false;
  if (k.frozen) { kPill = '<span class="upill warn">Ancien dossier</span>'; kAct = 'Dossier gelé'; }
  else if (k.behind > 0) { kPill = '<span class="upill upd">' + k.behind + ' mise' + (k.behind > 1 ? 's' : '') + ' à jour</span>'; kPrim = true; }
  else if (k.serverPending) { kPill = '<span class="upill upd">Relance prête</span>'; kAct = 'Relancer'; kPrim = true; }
  const kVer = k.head ? 'Version locale : <strong>' + esc(k.head) + '</strong>' + (k.headDate ? ' (' + esc(k.headDate) + ')' : '') + (k.origin && k.origin !== k.head ? ' -> distante : <strong>' + esc(k.origin) + '</strong>' : '') : '';
  const kMsg = updMsgs.klonidesk;
  parts.push('<div class="uitem ukloni"><div class="utop"><div class="uinfo">'
    + '<div class="uname"><b>KloniDesk</b>' + kPill + '</div>'
    + '<div class="udesc">Interface web et serveur local</div>'
    + (kVer ? '<div class="uver">' + kVer + '</div>' : '')
    + '</div><button type="button" class="uact' + (kPrim ? ' prim' : '') + '" data-t="klonidesk" data-a="update"' + (kBusy || !k.canUpdate ? ' disabled' : '') + '>' + (kBusy ? 'Mise à jour…' : kAct) + '</button></div>'
    + (k.note ? '<div class="unote">' + esc(k.note) + '</div>' : '')
    + (kMsg ? '<div class="unote ' + (kMsg.ok ? 'ok' : 'err') + '">' + esc(kMsg.text) + '</div>' : '')
    + '</div>');

  // 2. Outils CLI
  parts.push('<div class="usec">Outils CLI sur cette machine</div>');
  for (const t of tools) {
    const tBusy = updRunning.has(t.id) || t.busy;
    let pill = '<span class="upill ok">À jour</span>';
    let actLabel = 'Mettre à jour', actName = 'update', prim = false, canAct = t.canUpdate;
    if (!t.installed) {
      pill = '<span class="upill miss">Manquant</span>';
      actLabel = 'Installer'; actName = 'install'; prim = true; canAct = t.canInstall;
    } else if (t.outdated) {
      pill = '<span class="upill upd">Mise à jour dispo</span>';
      prim = true;
    }
    const verLine = t.installed
      ? 'Installé : <strong>' + esc(t.current || '?') + '</strong>' + (t.latest ? ' · dernière : <strong>' + esc(t.latest) + '</strong>' : '') + (t.method ? ' (' + esc(t.method) + ')' : '')
      : (t.latest ? 'Dernière version disponible : <strong>' + esc(t.latest) + '</strong>' : 'Non détecté sur cette machine');
    const tMsg = updMsgs[t.id];
    parts.push('<div class="uitem"><div class="utop"><div class="uinfo">'
      + '<div class="uname"><b>' + esc(t.name) + '</b>' + pill + '</div>'
      + '<div class="udesc">' + esc(t.desc) + '</div>'
      + '<div class="uver">' + verLine + '</div>'
      + '</div><button type="button" class="uact' + (prim ? ' prim' : '') + '" data-t="' + esc(t.id) + '" data-a="' + actName + '"' + (tBusy || !canAct ? ' disabled' : '') + '>' + (tBusy ? (actName === 'install' ? 'Installation…' : 'Mise à jour…') : actLabel) + '</button></div>'
      + (t.note ? '<div class="unote">' + esc(t.note) + '</div>' : '')
      + (tMsg ? '<div class="unote ' + (tMsg.ok ? 'ok' : 'err') + '">' + esc(tMsg.text) + '</div>' : '')
      + '</div>');
  }
  if (updMsgs.all) parts.push('<div class="unote ' + (updMsgs.all.ok ? 'ok' : 'err') + '">' + esc(updMsgs.all.text) + '</div>');
  if (updData.at) parts.push('<div class="ufoot">Vérifié ' + esc(typeof ago === 'function' ? ago(updData.at) : 'à l’instant') + '</div>');

  body.innerHTML = parts.join('');
  body.querySelectorAll('.uact[data-t]').forEach(btn => {
    btn.onclick = () => updRunAction(btn.dataset.t, btn.dataset.a);
  });
}

async function updRefresh(fresh) {
  try {
    updData = await api('/api/updates' + (fresh ? '?fresh=1' : ''));
  } catch (e) {
    if (!updData) updMsgs.all = { ok: false, text: 'Impossible de vérifier les mises à jour.' };
  }
  updPaintMenuBtn();
  const m = document.getElementById('updmodal');
  if (m && m.classList.contains('on')) updRenderModal();
}

async function updRunAction(target, action) {
  if (updRunning.has(target)) return;
  updRunning.add(target);
  delete updMsgs[target];
  updRenderModal();
  try {
    const r = await api('/api/updates', { target, action });
    updMsgs[target] = { ok: !!(r && r.ok), text: (r && (r.message || r.error)) || 'Terminé.' };
    if (r && r.ok) {
      if (typeof toast === 'function') toast(r.message || 'Mise à jour effectuée');
      if (target !== 'klonidesk' && typeof loadAcc === 'function') loadAcc();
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

async function openUpdatesPanel(autoInstallId) {
  const m = updEnsureModal();
  m.classList.add('on');
  updRenderModal();
  await updRefresh(true);
  if (autoInstallId && updData) {
    const t = (updData.tools || []).find(x => x.id === autoInstallId);
    if (t && !t.installed && t.canInstall) updRunAction(autoInstallId, 'install');
  }
}

if (!EMBED) {
  const menu = $('#morepop .tmenu');
  if (menu) {
    const b = el('button', 'tbtn', 'Mises à jour & outils');
    b.id = 'updbtn';
    b.title = 'Mettre à jour KloniDesk et vérifier Claude Code, Codex et Antigravity';
    b.onclick = () => {
      document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open'));
      openUpdatesPanel();
    };
    menu.appendChild(b);
  }
  const setBtn = document.getElementById('openupd');
  if (setBtn) setBtn.onclick = () => {
    const st = document.getElementById('settings');
    if (st) st.classList.remove('on');
    openUpdatesPanel();
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const m = document.getElementById('updmodal');
      if (m && m.classList.contains('on')) m.classList.remove('on');
    }
  });
  setTimeout(() => updRefresh(false), 8000);
  setInterval(() => { if (!document.hidden) updRefresh(false); }, 15 * 60000);
}
