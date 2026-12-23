'use strict';
// ---------- Retour en arriere ----------
function closeMenus() { document.querySelectorAll('.rwmenu').forEach(x => x.remove()); }
addEventListener('click', e => { if (!e.target.closest('.rwmenu')) closeMenus(); });
window._rewindMenu = function (bubble, btn) {
  closeMenus();
  const so = sessions.find(x => x.id === cur);
  if (!so) { toast('Seulement dans une session KloniDesk'); return; }
  const m = el('div', 'rwmenu');
  const r = btn.getBoundingClientRect();
  m.style.left = Math.max(8, r.left) + 'px'; m.style.top = (r.bottom + 4) + 'px';
  const bFiles = el('button', '', 'Annuler les modifications de fichiers<small>Remet les fichiers comme juste avant ce message (la conversation reste)</small>');
  const bConv = el('button', '', 'Repartir d\u2019ici<small>Nouvelle copie de la conversation, arrêtée avant ce message, que vous pouvez modifier</small>');
  if (so.engine !== 'codex') m.appendChild(bFiles); // points de sauvegarde des fichiers : Claude Code seulement
  m.appendChild(bConv); document.body.appendChild(m);
  bFiles.onclick = async ev => {
    ev.stopPropagation();
    const uuid = bubble.dataset.uuid;
    if (!uuid) { toast('Ce message n\u2019a pas encore d\u2019identifiant (attendez la réponse)'); return; }
    if (!bFiles.classList.contains('armed')) {
      const r2 = await api('/api/rewind', { id: cur, uuid, dry: true });
      if (r2.error || r2.canRewind === false) { toast('Impossible : ' + (r2.error || 'aucun point de sauvegarde pour ce message')); return; }
      const n = (r2.filesChanged || []).length;
      bFiles.classList.add('armed');
      bFiles.innerHTML = 'Confirmer : remettre ' + (n ? n + ' fichier(s)' : 'les fichiers') + '<small>' + esc((r2.filesChanged || []).slice(0, 4).join(', ')) + '</small>';
      return;
    }
    const r3 = await api('/api/rewind', { id: cur, uuid });
    closeMenus(); toast(r3.ok ? 'Fichiers remis comme avant ce message' : 'Echec : ' + (r3.error || '?'));
  };
  bConv.onclick = async ev => {
    ev.stopPropagation(); closeMenus();
    const text = bubble.kText || '';
    const prev = bubble.dataset.prev;
    const body = so.engine === 'codex' ? { forkOf: so.id, before: bubble.dataset.ts || '' } : so.claudeSession && prev ? { cwd: so.cwd, resume: so.claudeSession, resumeAt: prev, model: so.model, title: so.title + ' (reprise)' } : { cwd: so.cwd, model: so.model, mode: 'bypassPermissions' };
    const r4 = await api('/api/new', body);
    if (!r4.id) { toast('Echec : ' + (r4.error || '?')); return; }
    openSession(r4.id);
    input.value = text; autosize(); input.focus();
    toast('Copie creee avant ce message : modifiez-le puis Entrée');
  };
}
