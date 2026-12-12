'use strict';
// Nouveautes de Claude Code (12/12) : fenetre jolie avec les 6 dernieres versions (bouton « Nouveautes » de l'Accueil)
async function openNouveautes() {
  let ov = document.getElementById('nouvov');
  if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'nouvov';
  ov.innerHTML = '<div class="nvbox"><header><b>Nouveautés de Claude Code</b><button type="button" class="nvx" aria-label="Fermer">\u2715</button></header><div class="nvbody">Chargement\u2026</div></div>';
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.querySelector('.nvx').onclick = close; ov.onclick = e => { if (e.target === ov) close(); };
  document.addEventListener('keydown', function esc2(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc2); } });
  let d; try { d = await api('/api/nouveautes'); } catch (e) { d = { ok: false, error: e.message }; }
  const body = ov.querySelector('.nvbody');
  if (!d || !d.ok) { body.textContent = 'Impossible de charger les nouveautés : ' + ((d && d.error) || '?'); return; }
  const fmt = t => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');
  body.innerHTML = d.releases.map((r, i) => '<section><h4>Version ' + esc(r.v) + (i === 0 ? ' <em>la plus récente</em>' : '') + '</h4><ul>' + r.items.map(x => '<li>' + fmt(x) + '</li>').join('') + '</ul></section>').join('');
}
