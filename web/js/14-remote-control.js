'use strict';
// ---------- Remote Control ----------
$('#rcbtn').onclick = async () => {
  if (!cur) { toast('Remote Control : ouvrez d\u2019abord une session KloniDesk'); return; }
  const s = sessions.find(x => x.id === cur) || {};
  if (s.rc && s.rc.url && !$('#rcbtn').dataset.armed) {
    $('#rcbtn').dataset.armed = '1'; setTimeout(() => delete $('#rcbtn').dataset.armed, 3000);
    window.open(s.rc.url, '_blank'); toast('Ouvert sur claude.ai \u2014 recliquez RC pour le couper'); return;
  }
  await api('/api/rc', { id: cur, enabled: !s.rc });
  toast(s.rc ? 'Remote Control coupe' : 'Activation de Remote Control\u2026');
};

// Notifications : suivies sur la liste des sessions (toutes les sessions, pas seulement celle affichee)
let prevStatus = {};
function notifyChanges() {
  const on = prefGet('notif', 'off') === 'on' && 'Notification' in window && Notification.permission === 'granted';
  for (const s of sessions) {
    const was = prevStatus[s.id];
    if (on && !s.chantier && (document.hidden || s.id !== cur) && was && was !== s.status) {
      if (s.status === 'waiting') new Notification('Accord demande', { body: s.title, tag: 'kloni-' + s.id }).onclick = () => { focus(); openSession(s.id); };
      else if (was === 'working' && s.status === 'idle') new Notification((s.opencode ? 'OpenCode' : s.agy ? 'Google' : s.engine === 'codex' ? 'Codex' : 'Claude') + ' a fini', { body: s.title, tag: 'kloni-' + s.id }).onclick = () => { focus(); openSession(s.id); };
    }
    prevStatus[s.id] = s.status;
  }
}

// Maj enfoncee = boutons « fermer » visibles au survol
addEventListener('keydown', e => { if (e.key === 'Shift') document.body.classList.add('shift'); });
addEventListener('keyup', e => { if (e.key === 'Shift') document.body.classList.remove('shift'); });
addEventListener('blur', () => document.body.classList.remove('shift'));
