'use strict';
// Nouveautes de Claude Code (12/12) : fenetre jolie avec les 6 dernieres versions (bouton « Nouveautes » de l'Accueil)
async function openNouveautes() {
  let ov = document.getElementById('nouvov');
  if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'nouvov';
  ov.innerHTML = '<div class="nvbox"><header><b>Nouveautés de Claude Code</b><button type="button" class="nvx" aria-label="Fermer">\u2715</button></header><div class="nvbody">Chargement\u2026</div></div>';
  document.body.appendChild(ov);
  const esc2 = e => { if (e.key === 'Escape') close(); };
  const close = () => { document.removeEventListener('keydown', esc2); ov.remove(); };
  ov.querySelector('.nvx').onclick = close; ov.onclick = e => { if (e.target === ov) close(); };
  document.addEventListener('keydown', esc2);
  let d; try { d = await api('/api/nouveautes'); } catch (e) { d = { ok: false, error: e.message }; }
  const body = ov.querySelector('.nvbody');
  if (!d || !d.ok) { body.textContent = 'Impossible de charger les nouveautés : ' + ((d && d.error) || '?'); return; }
  const fmt = t => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');
  body.innerHTML = d.releases.map((r, i) => '<section><h4>Version ' + esc(r.v) + (i === 0 ? ' <em>la plus récente</em>' : '') + '</h4><ul>' + r.items.map(x => '<li>' + fmt(x) + '</li>').join('') + '</ul></section>').join('');
}

// Carte « Nouveautes » dans une session VIDE (12/12) : visible a l'ouverture, disparait des qu'un message arrive (le tien ou celui de Claude)
let newsData = null;
async function showNewsCard() {
  if (!cur || conv.querySelector('#newscard')) return;
  const sid = cur;
  if (!newsData || !newsData.ok) { try { newsData = await api('/api/nouveautes'); } catch (e) { newsData = { ok: false }; } }
  if (cur !== sid || conv.children.length || !newsData || !newsData.ok) return; // un message est deja la : pas de carte
  const r = newsData.releases[0], card = document.createElement('div'); card.id = 'newscard';
  const fmt = t => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');
  card.innerHTML = '<div class="nchd"><b>Nouveautés de Claude Code</b><em>version ' + esc(r.v) + '</em><button type="button" class="ncall">Tout voir</button></div><ul>' + r.items.slice(0, 5).map(x => '<li>' + fmt(x) + '</li>').join('') + '</ul>';
  card.querySelector('.ncall').onclick = () => openNouveautes();
  conv.appendChild(card);
  new MutationObserver((m, ob) => { if ([...conv.children].some(c => c !== card)) { card.remove(); ob.disconnect(); } }).observe(conv, { childList: true });
}
