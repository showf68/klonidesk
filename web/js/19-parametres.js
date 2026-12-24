'use strict';
// ---------- Parametres (refonte 2 colonnes a onglets 09/12/2026) ----------
const SET_META = {
  general: ['Général', 'Langue, apparence, dictée et espace de travail'],
  models: ['Modèles', 'Versions automatiques, chaînes de tâches et niveau de réflexion'],
  sessions: ['Sessions & Chrome', 'Permissions, extension Chrome, sécurité et mise en veille'],
  quick: ['Boutons rapides', 'Raccourcis de texte affichés au-dessus de la zone de saisie'],
  remote: ['Cloud & Mobile', 'Notifications push, appairage, pont Cloud et appli Android'],
};
const setRoot = () => document.getElementById('setcard') || $('#settings');
function setSwitchTab(name) {
  const box = setRoot(); if (!box) return;
  const k = SET_META[name] ? name : 'general';
  box.querySelectorAll('.set-tab').forEach(b => {
    const on = b.dataset.tab === k;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  box.querySelectorAll('.set-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === k));
  const [t, s] = SET_META[k];
  const ht = $('#set-pane-title'), hs = $('#set-pane-sub');
  if (ht) ht.textContent = t;
  if (hs) hs.textContent = s;
  const body = box.querySelector('.set-body'); if (body) body.scrollTop = 0;
}
function syncSetExtras() {
  const fv = $('#set-fs-val'), topPct = $('#fspct');
  if (fv && topPct) fv.textContent = topPct.textContent || '100 %';
  const cp = $('#set-cwd-path'), cb = $('#set-cwd-btn');
  if (typeof startCwd === 'function') {
    const curDir = startCwd();
    if (cp && curDir) cp.textContent = curDir;
    if (cb && curDir) cb.textContent = String(curDir).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'Choisir…';
  }
}
window._initSettings = function (tab) {
  const box = setRoot(); if (!box) return;
  const vals = { lang: prefGet('lang', 'fr'), theme: prefGet('theme', 'auto'), notif: prefGet('notif', 'off'), info: prefGet('info', 'on') };
  if (tab) setSwitchTab(tab);
  fillServerSettings();
  syncSetExtras();
  box.querySelectorAll('.opts[data-k]').forEach(o => o.querySelectorAll('button').forEach(b => {
    b.classList.toggle('on', b.dataset.v === vals[o.dataset.k]);
    b.onclick = () => {
      prefSet(o.dataset.k, b.dataset.v);
      o.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      if (o.dataset.k === 'lang') voiceLang = b.dataset.v;
      if (o.dataset.k === 'theme') applyTheme();
      if (o.dataset.k === 'info') applyInfo();
      if (o.dataset.k === 'notif' && b.dataset.v === 'on' && 'Notification' in window && Notification.permission !== 'granted') Notification.requestPermission();
    };
  }));
  const fm = $('#set-fs-minus'), fv = $('#set-fs-val'), fp = $('#set-fs-plus');
  if (fm) fm.onclick = () => { const b = $('#fsminus'); if (b) b.click(); setTimeout(syncSetExtras, 30); };
  if (fv) fv.onclick = () => { const b = $('#fsval'); if (b) b.click(); setTimeout(syncSetExtras, 30); };
  if (fp) fp.onclick = () => { const b = $('#fsplus'); if (b) b.click(); setTimeout(syncSetExtras, 30); };
  const cb = $('#set-cwd-btn');
  if (cb) cb.onclick = () => { if (typeof cwdOpen === 'function') cwdOpen(cb); };
};
window._openSettings = function (tab) {
  window._initSettings(tab);
  const box = $('#settings');
  if (box) box.classList.add('on');
};
$('#settings').onclick = e => { if (e.target.id === 'settings' || e.target.closest('.close')) $('#settings').classList.remove('on'); };
setRoot().querySelectorAll('.set-tab').forEach(b => { b.onclick = () => setSwitchTab(b.dataset.tab); });
{
  const ab = $('#setaccbtn');
  if (ab) ab.onclick = () => {
    const st = $('#settings'); if (st) st.classList.remove('on');
    if (document.getElementById('welcome') && typeof switchHomeTab === 'function') return switchHomeTab('accounts');
    if (typeof openAccountsHub === 'function') openAccountsHub();
  };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#settings.on')) { e.stopPropagation(); $('#settings').classList.remove('on'); } });
// Reglages du SERVEUR (communs a tous les appareils) : modeles, boutons rapides, sessions eveillees
let setDraft = null;
async function fillServerSettings() {
  $('#setmsg').textContent = ''; $('#setmsg').className = '';
  try { serverSettings = await api('/api/settings'); } catch (e) { $('#setmsg').textContent = 'Serveur injoignable'; return; }
  setDraft = JSON.parse(JSON.stringify(serverSettings));
  optsSet($('#setlatest'), setDraft.autoLatest ? '1' : '0', v => { setDraft.autoLatest = v === '1'; drawModels(); });
  if ($('#settaskchain')) {
    const chain = Array.isArray(setDraft.taskChain) && setDraft.taskChain.length ? setDraft.taskChain : ['neon', 'sonnet-g', 'sonnet'];
    setDraft.taskChain = chain;
    optsSet($('#settaskchain'), chain.join(','), v => { setDraft.taskChain = v.split(',').filter(Boolean); });
  }
  drawDict(serverSettings);
  optsSet($('#setbypass'), setDraft.lockBypass ? '1' : '0', v => { setDraft.lockBypass = v === '1'; });
  optsSet($('#setrecap'), setDraft.recap ? '1' : '0', v => { setDraft.recap = v === '1'; });
  optsSet($('#setkeep'), setDraft.keepAlive ? '1' : '0', v => { setDraft.keepAlive = v === '1'; $('#setidlerow').style.opacity = setDraft.keepAlive ? .45 : 1; });
  $('#setidlerow').style.opacity = setDraft.keepAlive ? .45 : 1;
  $('#setidle').value = setDraft.idleStopMin; $('#setidle').oninput = () => { setDraft.idleStopMin = Number($('#setidle').value); };
  drawModels(); drawQuick();
  fillMachinesBridge();
}
// Moteur de la dictee (24/12) : enregistre tout de suite, commun au site et a l'appli
function drawDict(s) {
  const box = $('#set-dict'), sub = $('#set-dict-sub'); if (!box || !s || !s.dict) return;
  optsSet(box, s.dictEngine, async v => {
    const r = await api('/api/settings', { dictEngine: v }).catch(e => ({ error: e.message }));
    if (r.error) toast('Non enregistr\u00e9 : ' + r.error); else { serverSettings = r; toast('Dict\u00e9e : ' + (v === 'google' ? 'Google' : 'Claude')); }
    drawDict(r.error ? s : r);
  });
  const miss = !s.dict.google ? 'Google : aucun compte connect\u00e9' : !s.dict.claude ? 'Claude : connexion finie, Google \u00e9crit tout' : '';
  sub.textContent = miss || 'Site et appli. Si l\u2019un tombe, l\u2019autre prend le relais';
}
async function fillMachinesBridge() {
  const stEl = $('#bridgest'), btn = $('#bridgebtn');
  if (!stEl || !btn) return;
  try {
    const m = await api('/api/machines');
    const b = m && m.bridgeClient, list = (m && m.machines) || [];
    if (b && b.configured) {
      stEl.textContent = (b.connected ? 'Connecté à ' : 'En attente de ') + b.url + (b.error ? ' · ' + b.error : '');
      btn.textContent = 'Délier';
      btn.onclick = async () => { await api('/api/bridge/disconnect', {}); toast('PC délié du Cloud'); fillMachinesBridge(); };
    } else {
      stEl.textContent = list.length ? list.length + ' PC local(aux) relié(s) : ' + list.map(x => x.name).join(', ') : 'Pont WebSocket sortant : piloter ce PC depuis le téléphone sans ouvrir de port';
      btn.textContent = 'Relier à un Cloud';
      btn.onclick = async () => {
        const box = $('#bridgerow'); if (box.querySelector('.brform')) return;
        const f = el('div', 'brform', '<input class="bru" placeholder="https://mon-klonidesk.example.com" style="width:100%;margin:6px 0 4px"><input class="brc" placeholder="Code PC généré sur le Cloud" style="width:100%;margin-bottom:6px"><button type="button" class="brgo">Relier</button>');
        box.appendChild(f);
        f.querySelector('.brgo').onclick = async () => {
          const url = f.querySelector('.bru').value.trim(), code = f.querySelector('.brc').value.trim();
          const r = await api('/api/bridge/connect', { url, code });
          if (r && r.error) return toast('Échec : ' + r.error);
          f.remove(); toast('PC relié au Cloud'); fillMachinesBridge();
        };
      };
    }
  } catch (e) { /* optionnel */ }
}
async function runPairCreate(kind) {
  const info = $('#pairinfo');
  const r = await api('/api/app/pair-create', { kind });
  if (!r || !r.code) return toast('Impossible de générer un code');
  if (info) info.innerHTML = 'Code (10 min, usage unique) : <b style="user-select:all;font-family:var(--mono)">' + esc(r.code) + '</b> · Adresse : <code style="user-select:all">' + esc(r.url) + '</code>';
  try { await navigator.clipboard.writeText(r.code); toast('Code copié : ' + r.code); } catch (e) { toast('Code prêt : ' + r.code); }
}
{ const pa = $('#pairapp'); if (pa) pa.onclick = () => runPairCreate('app'); const pp = $('#pairpc'); if (pp) pp.onclick = () => runPairCreate('bridge'); }
function drawModels() {
  const box = $('#setmodels');
  box.innerHTML = '<div class="mrow mhead"><span>Famille</span><span>Nom affiché</span><span>Identifiant exact' + (setDraft.autoLatest ? ' (ignoré : dernière version)' : '') + '</span><span>Réflexion</span></div>';
  setDraft.models.forEach(m => {
    const r = el('div', 'mrow');
    r.innerHTML = '<b>' + esc(m.key) + '</b><input class="mn" maxlength="30"><input class="mi" maxlength="60" placeholder="vide = dernière version (' + esc(m.key) + ')"><select class="me" title="Réflexion (thinking) de ce modèle : prise au lancement de chaque session"><option value="">Par défaut</option><option value="low">Basse</option><option value="medium">Moyenne</option><option value="high">Haute</option><option value="xhigh">Tres haute</option><option value="max">Max</option></select>';
    const n = r.querySelector('.mn'), i = r.querySelector('.mi');
    n.value = m.name; i.value = m.id || ''; i.disabled = setDraft.autoLatest;
    n.oninput = () => { m.name = n.value; }; i.oninput = () => { m.id = i.value.trim(); };
    const ef = r.querySelector('.me'); ef.value = m.effort || ''; ef.onchange = () => { m.effort = ef.value; };
    box.appendChild(r);
  });
}
function drawQuick() {
  const box = $('#setquick'); box.innerHTML = '';
  setDraft.quick.forEach((q, k) => {
    const r = el('div', 'qrow');
    r.innerHTML = '<input class="ql" maxlength="30" placeholder="Nom du bouton"><textarea class="qt" placeholder="Texte envoyé (ex. /doc, ou une consigne)"></textarea><span class="qb"><button title="Monter">&#8593;</button><button title="Descendre">&#8595;</button><button title="Supprimer">&#10005;</button></span>';
    const l = r.querySelector('.ql'), t = r.querySelector('.qt'), [up, dn, rm] = r.querySelectorAll('.qb button');
    l.value = q.label; t.value = q.text;
    l.oninput = () => { q.label = l.value; }; t.oninput = () => { q.text = t.value; };
    up.onclick = () => { if (k) { setDraft.quick.splice(k - 1, 0, setDraft.quick.splice(k, 1)[0]); drawQuick(); } };
    dn.onclick = () => { if (k < setDraft.quick.length - 1) { setDraft.quick.splice(k + 1, 0, setDraft.quick.splice(k, 1)[0]); drawQuick(); } };
    rm.onclick = () => { setDraft.quick.splice(k, 1); drawQuick(); };
    box.appendChild(r);
  });
}
$('#qadd').onclick = () => { if (!setDraft) return; setDraft.quick.push({ label: '', text: '' }); drawQuick(); const ls = $('#setquick').querySelectorAll('.ql'); ls[ls.length - 1].focus(); };
$('#qreset').onclick = () => { if (!setDraft) return; setDraft.quick = ['oucaenest', 'goafond', 'ameliore', 'jepeuxfermer', 'doc', 'design', 'chepa', 'brain', 'reexplique', 'tonew', 'notifyme'].map(k => ({ label: '/' + k, text: '/' + k })); setDraft.quick.unshift({ label: 'continue', text: 'continue' }, { label: 'alors ?', text: 'alors?' }); drawQuick(); };
$('#setsave').onclick = async () => {
  if (!setDraft) return;
  const m = $('#setmsg');
  const quick = setDraft.quick.map(q => ({ label: q.label.trim(), text: q.text.trim() })).filter(q => q.label || q.text);
  const r = await api('/api/settings', { models: setDraft.models, autoLatest: setDraft.autoLatest, taskChain: setDraft.taskChain, quick, keepAlive: setDraft.keepAlive, lockBypass: setDraft.lockBypass, recap: setDraft.recap, idleStopMin: setDraft.idleStopMin });
  if (r.error) { m.textContent = r.error; m.className = 'err'; return; }
  serverSettings = r; setDraft = JSON.parse(JSON.stringify(r)); drawQuick();
  renderQuick(r.quick);
  try {
    meta = await api('/api/meta');
    if (cur) updateTop();
    const wp = document.querySelector('#welcome .wperm');
    if (wp) { const byp = !!(((meta.presets || [])[0] || {}).mode === 'bypassPermissions'); wp.classList.toggle('on', byp); wp.textContent = byp ? 'Tout autorisé' : 'Validation manuelle'; }
  } catch (e) { /* plus tard */ }
  m.textContent = 'Enregistré'; m.className = ''; toast('Paramètres enregistrés');
};
