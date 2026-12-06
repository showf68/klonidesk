'use strict';
// ---------- Largeurs reglables (barre laterale, panneau d'infos) et barre laterale repliable ----------
// infoGrip (declare dans 13-panneau) : la poignee du panneau d'infos survit a ses rafraichissements (renderInfo reecrit son contenu)
function paneGrip(host, varName, pref, min, max, fromRight) {
  const g = el('div', 'pgrip'); g.title = 'Glisser pour elargir / reduire (double-clic : largeur d’origine)'; host.prepend(g);
  const v = prefGet(pref, ''); if (v) document.body.style.setProperty(varName, v + 'px');
  g.addEventListener('mousedown', e => {
    e.preventDefault(); g.classList.add('on'); document.body.classList.add('pane-resizing');
    const mv = ev => { const w = fromRight ? innerWidth - ev.clientX : ev.clientX - host.getBoundingClientRect().left; document.body.style.setProperty(varName, Math.max(min, Math.min(max, w)) + 'px'); };
    const up = () => { g.classList.remove('on'); document.body.classList.remove('pane-resizing'); removeEventListener('mousemove', mv); removeEventListener('mouseup', up); prefSet(pref, String(parseInt(host.getBoundingClientRect().width))); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  });
  g.addEventListener('dblclick', () => { document.body.style.removeProperty(varName); prefSet(pref, ''); });
  return g;
}
paneGrip($('#side'), '--sidew', 'sidew', 180, 560, false);
infoGrip = paneGrip($('#info'), '--infow', 'infow', 260, 640, true);
function sideApply() { const off = prefGet('side', 'on') === 'off'; document.body.classList.toggle('side-off', off); $('#sidebtn').classList.toggle('on', off); }
$('#sidebtn').onclick = () => { prefSet('side', prefGet('side', 'on') === 'off' ? 'on' : 'off'); sideApply(); };
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); $('#sidebtn').click(); } });
sideApply();
