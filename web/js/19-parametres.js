'use strict';
// ---------- Parametres ----------
function openSettings() {
  const box = $('#settings');
  const vals = { lang: prefGet('lang', 'fr'), theme: prefGet('theme', 'auto'), notif: prefGet('notif', 'off'), info: prefGet('info', 'on') };
  fillServerSettings();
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
  box.classList.add('on');
}
$('#settings').onclick = e => { if (e.target.id === 'settings' || e.target.classList.contains('close')) $('#settings').classList.remove('on'); };
// Reglages du SERVEUR (communs a tous les appareils) : modeles, boutons rapides, sessions eveillees
let setDraft = null;
function optsSet(box, v, onChange) { box.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === v); b.onclick = () => { box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); onChange(b.dataset.v); }; }); }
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
  optsSet($('#setbypass'), setDraft.lockBypass ? '1' : '0', v => { setDraft.lockBypass = v === '1'; });
  optsSet($('#setrecap'), setDraft.recap ? '1' : '0', v => { setDraft.recap = v === '1'; });
  optsSet($('#setkeep'), setDraft.keepAlive ? '1' : '0', v => { setDraft.keepAlive = v === '1'; $('#setidlerow').style.opacity = setDraft.keepAlive ? .45 : 1; });
  $('#setidlerow').style.opacity = setDraft.keepAlive ? .45 : 1;
  $('#setidle').value = setDraft.idleStopMin; $('#setidle').oninput = () => { setDraft.idleStopMin = Number($('#setidle').value); };
  drawModels(); drawQuick();
}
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
$('#qadd').onclick = () => { setDraft.quick.push({ label: '', text: '' }); drawQuick(); const ls = $('#setquick').querySelectorAll('.ql'); ls[ls.length - 1].focus(); };
$('#qreset').onclick = () => { setDraft.quick = ['oucaenest', 'goafond', 'jepeuxfermer', 'doc', 'design', 'chepa', 'brain', 'reexplique', 'tonew', 'notifyme'].map(k => ({ label: '/' + k, text: '/' + k })); setDraft.quick.unshift({ label: 'continue', text: 'continue' }, { label: 'alors ?', text: 'alors?' }); drawQuick(); };
$('#setsave').onclick = async () => {
  const m = $('#setmsg');
  const quick = setDraft.quick.map(q => ({ label: q.label.trim(), text: q.text.trim() })).filter(q => q.label || q.text);
  const r = await api('/api/settings', { models: setDraft.models, autoLatest: setDraft.autoLatest, taskChain: setDraft.taskChain, quick, keepAlive: setDraft.keepAlive, lockBypass: setDraft.lockBypass, recap: setDraft.recap, idleStopMin: setDraft.idleStopMin });
  if (r.error) { m.textContent = r.error; m.className = 'err'; return; }
  serverSettings = r; setDraft = JSON.parse(JSON.stringify(r)); drawQuick();
  renderQuick(r.quick);
  try { meta = await api('/api/meta'); if (cur) updateTop(); } catch (e) { /* plus tard */ }
  m.textContent = 'Enregistré'; m.className = ''; toast('Paramètres enregistrés');
};
applyTheme();

$('#apkdl').onclick = () => { location.href = '/api/app/apk?t=' + encodeURIComponent(TOKEN); }; // APK de la derniere version (03/12) : installation manuelle possible depuis le navigateur du telephone
