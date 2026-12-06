'use strict';
// ---------- Sante de KloniDesk dans le menu (29/11, « go tout ») ----------
// Menu ⋯ > Machine > « Santé : tout va bien » / « ⚠ Santé : N alerte(s) » ; clic = la liste des mesures du gardien
// (src/40-gardien-sante.js, GET /api/sante). Le menu range (48) est deja construit : on s'insere dans le groupe Machine.
if (!EMBED) {
  const b = el('button', 'tbtn', 'Santé'); b.id = 'santebtn'; b.title = 'Ce que le gardien de KloniDesk mesure chaque minute (mémoire, disque, téléphone, réseau)';
  const anchor = document.getElementById('dbgbtn'); if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor.nextSibling); else $('#morepop .tmenu').appendChild(b);
  const pane = el('div', 'waitpane'); pane.id = 'santepane'; document.body.appendChild(pane);
  let data = null;
  const bad = () => (data && data.checks || []).filter(c => !c.ok);
  const paint = () => { const n = bad().length; b.textContent = !data || !data.at ? 'Santé : mesure en cours' : n ? '⚠ Santé : ' + n + ' alerte' + (n > 1 ? 's' : '') : 'Santé : tout va bien'; b.classList.toggle('on', n > 0); };
  async function refresh() { try { data = await api('/api/sante'); } catch (e) { /* garde */ } paint(); }
  function show() {
    pane.replaceChildren();
    const top = el('div', 'wtop'); top.appendChild(el('b', '', 'Santé de KloniDesk')); const x = el('button', 'wb', 'Fermer'); x.onclick = () => pane.classList.remove('on'); top.appendChild(x); pane.appendChild(top);
    for (const c of (data && data.checks) || []) { const d = el('div', 'wcard ' + (c.ok ? 'w-done' : 'w-perm')); d.appendChild(el('div', 'wtext', (c.ok ? '✅ ' : '⚠️ ') + esc(c.text))); pane.appendChild(d); }
    if (data && data.at) pane.appendChild(el('div', 'wempty', 'Dernière mesure : ' + ago(data.at) + '. Une alerte part aussi sur le téléphone (au plus une fois par 12 h).'));
    pane.classList.add('on');
  }
  b.onclick = async () => { await refresh(); show(); };
  $('#morebtn').addEventListener('click', refresh);
  setInterval(() => { if (!document.hidden) refresh(); }, 120000); setTimeout(refresh, 5000);
}
