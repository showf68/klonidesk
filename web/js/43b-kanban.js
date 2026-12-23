'use strict';
// ---------- Tableau kanban des sessions (extrait de 43-idees-gui-lot4.js pour chargement a la demande, 09/12) ----------
const KCOLS = [['later', 'Plus tard', s => s.later], ['wait', 'T’attendent', s => !s.later && s.status === 'waiting'], ['work', 'En cours', s => !s.later && (s.status === 'working' || s.status === 'starting')],
  ['idle', 'Au repos', s => !s.later && !s.canClose && !['waiting', 'working', 'starting'].includes(s.status)], ['done', 'Finies', s => !s.later && s.canClose && !['waiting', 'working', 'starting'].includes(s.status)]];
window._openKanban = function () {
  let k = $('#kanban');
  if (!k) {
    k = el('div', ''); k.id = 'kanban'; document.body.appendChild(k);
    k.addEventListener('mousedown', e => { if (e.target === k) closeKanban(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#kanban.on')) closeKanban(); });
  }
  k.classList.add('on'); drawKanban();
  clearInterval(window._openKanban.t); window._openKanban.t = setInterval(() => { if ($('#kanban.on') && !document.body.classList.contains('kdrag')) drawKanban(); }, 4000);
};
function closeKanban() { const k = $('#kanban'); if (k) k.classList.remove('on'); clearInterval(window._openKanban.t); }
function drawKanban() {
  const k = $('#kanban'); if (!k) return;
  const ago2 = s => { const t = s.idleSince || s.created; return t ? ago(t) : ''; };
  k.innerHTML = '<div class="kb"><div class="kbh"><b>Tableau des sessions</b><span>glisser une carte pour la ranger · clic = ouvrir · Échap = fermer</span><button class="kbx">✕</button></div><div class="kbc">'
    + KCOLS.map(([key, name, f]) => { const L = sessions.filter(s => (s.later || !s.chantier) && f(s)); return '<div class="kcol k-' + key + '" data-col="' + key + '"><h4>' + name + ' <span>' + L.length + '</span></h4>'
      + L.map(s => '<div class="kcard" draggable="true" data-id="' + esc(s.id) + '"><b dir="auto">' + esc(s.title || 'Session') + '</b><small>' + esc(((s.model || '').match(/fable|opus|sonnet|haiku|codex|gpt[\w.-]*/i) || [''])[0]) + (ago2(s) ? ' · ' + esc(ago2(s)) : '') + '</small></div>').join('') + '</div>'; }).join('') + '</div></div>';
  k.querySelector('.kbx').onclick = closeKanban;
  k.querySelectorAll('.kcard').forEach(c => {
    c.onclick = () => { closeKanban(); openSession(c.dataset.id); };
    c.ondragstart = e => { e.dataTransfer.setData('text/kloni-sess', c.dataset.id); document.body.classList.add('kdrag'); };
    c.ondragend = () => document.body.classList.remove('kdrag');
  });
  k.querySelectorAll('.kcol').forEach(col => {
    col.ondragover = e => { if (e.dataTransfer.types.includes('text/kloni-sess')) { e.preventDefault(); col.classList.add('over'); } };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = async e => {
      e.preventDefault(); col.classList.remove('over'); document.body.classList.remove('kdrag');
      const id = e.dataTransfer.getData('text/kloni-sess'), s = sessions.find(x => x.id === id); if (!s) return;
      const to = col.dataset.col;
      if (to === 'later' && s.status === 'waiting') { toast('« ' + s.title + ' » attend ta réponse : la mettre « plus tard » l’interromprait. Réponds-lui d’abord.'); setTimeout(drawKanban, 300); return; }
      if (to === 'later' && !s.later) { await api('/api/later', { id, on: true }); toast('« ' + s.title + ' » : plus tard'); }
      else if (to !== 'later' && s.later) { await api('/api/later', { id, on: false }); toast('« ' + s.title + ' » : réveillée'); }
      else if (to === 'done') toast('Fermer une session : bouton Fermer de sa ligne (rien n’est fermé tout seul)');
      setTimeout(drawKanban, 600);
    };
  });
}
