'use strict';
// Nouveautes de Claude Code (12/12) : fenetre jolie avec les 6 dernieres versions (bouton « Nouveautes » de l'Accueil)
async function openNouveautes(engine) {
  engine = engine || newsEngineOf(cur) || 'claude';
  let ov = document.getElementById('nouvov');
  if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'nouvov';
  ov.innerHTML = '<div class="nvbox"><header><b class="nvt">Nouveautés</b><button type="button" class="nvx" aria-label="Fermer">\u2715</button></header><div class="nvbody">Chargement\u2026</div></div>';
  document.body.appendChild(ov);
  const esc2 = e => { if (e.key === 'Escape') close(); };
  const close = () => { document.removeEventListener('keydown', esc2); ov.remove(); };
  ov.querySelector('.nvx').onclick = close; ov.onclick = e => { if (e.target === ov) close(); };
  document.addEventListener('keydown', esc2);
  let d; try { d = await api('/api/nouveautes?engine=' + encodeURIComponent(engine)); } catch (e) { d = { ok: false, error: e.message }; }
  const body = ov.querySelector('.nvbody');
  ov.querySelector('.nvt').textContent = 'Nouveautés de ' + ((d && d.name) || NEWS_NAMES[engine] || '');
  if (!d || !d.ok) { body.textContent = 'Impossible de charger les nouveautés : ' + ((d && d.error) || '?'); return; }
  const fmt = t => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');
  body.innerHTML = d.releases.map((r, i) => '<section><h4>Version ' + esc(r.v) + (i === 0 ? ' <em>la plus récente</em>' : '') + '</h4><ul>' + r.items.map(x => '<li>' + fmt(x) + '</li>').join('') + '</ul></section>').join('');
}

// Carte « Nouveautes » dans une session VIDE (12/12) : visible a l'ouverture, disparait des qu'un message arrive (le tien ou celui de Claude)
const NEWS_NAMES = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
// Moteur de la session : jamais les nouveautes d'un AUTRE programme (Google / Antigravity : pas de journal public => aucune carte)
function newsEngineOf(id) {
  const s = typeof sessions !== 'undefined' && sessions.find(x => x.id === id); if (!s) return '';
  if (s.opencode) return 'opencode'; if (s.agy) return 'google'; return s.engine === 'codex' ? 'codex' : 'claude';
}
const newsByEngine = {};
async function showNewsCard() {
  if (!cur || conv.querySelector('#newscard')) return;
  const sid = cur, eng = newsEngineOf(sid);
  if (!eng || eng === 'google') return;
  let nd = newsByEngine[eng];
  if (!nd || !nd.ok) { try { nd = newsByEngine[eng] = await api('/api/nouveautes?engine=' + eng); } catch (e) { nd = { ok: false }; } }
  if (cur !== sid || conv.children.length || !nd || !nd.ok) return; // un message est deja la : pas de carte
  const r = nd.releases[0], card = document.createElement('div'); card.id = 'newscard';
  const fmt = t => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');
  card.innerHTML = '<div class="nchd"><b>Nouveautés de ' + esc(nd.name || NEWS_NAMES[eng]) + '</b><em>version ' + esc(r.v) + '</em><button type="button" class="ncall">Tout voir</button></div><ul>' + r.items.slice(0, 5).map(x => '<li>' + fmt(x) + '</li>').join('') + '</ul>';
  card.querySelector('.ncall').onclick = () => openNouveautes(eng);
  conv.appendChild(card);
  new MutationObserver((m, ob) => { if ([...conv.children].some(c => c !== card)) { card.remove(); ob.disconnect(); } }).observe(conv, { childList: true });
}
