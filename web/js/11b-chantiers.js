'use strict';
// ---------- Onglet « Chantiers » (23/12/2026, l’auteur : « pour ne pas que ça m'embrouille dans les trucs en cours ») ----------
// Travaux de fond (drapeau `chantier` donne par le serveur, 02-sessions.js) : seulement ici, jamais dans « En cours », ni dans ses
// compteurs, ni dans les raccourcis de session suivante, ni en notification. Onglet visible tant qu'un chantier est ouvert.
let chantierOrder = [], sigChantier = '';
function curChantier() { const s = sessions.find(x => x.id === cur); return !!(s && s.chantier && !s.later); }
function chantierDur(ms) { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }
// [rang, classe, texte] : au travail d'abord, puis ce qui est arrete, puis les finis
function chantierState(s) {
  if (s.quotaAt > Date.now()) return [2, 'quota', 'Quota · reprend ' + new Date(s.quotaAt).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })];
  if (s.memWait) return [2, 'quota', '⏳ Attend la RAM du serveur'];
  if (s.status === 'working' || s.status === 'starting') return [0, 'work', 'Travaille…'];
  if (s.bg) return [0, 'work', bgText(s.bg)];
  if (s.status === 'waiting') return [1, 'wait', 'T’attend'];
  if (s.canClose) return [4, 'done', 'Fini'];
  return [3, 'pause', 'En pause'];
}
function renderChantiers() {
  const tab = $('#tabChantier'), box = $('#chantier'); if (!tab || !box) return;
  const all = sessions.filter(s => s.chantier && !s.later && !closing.has(s.id));
  const q = ($('#qg').value || '').trim().toLowerCase();
  const sig = JSON.stringify([all, cur, q, Math.floor(Date.now() / 60000)]);
  if (sig === sigChantier) return;
  sigChantier = sig;
  tab.style.display = all.length ? '' : 'none';
  $('#sidetabs').classList.toggle('five', !!all.length);
  if (!all.length && sideTab === 'chantier') setSideTab('open', false);
  sectCount('#cChantier', all.length);
  const num = s => typeof s.chantier === 'string' ? s.chantier : '';
  const rows = all.map(s => ({ s, st: chantierState(s), n: num(s) })).sort((a, b) => a.st[0] - b.st[0] || (a.n || 'z').localeCompare(b.n || 'z') || a.s.created - b.s.created);
  chantierOrder = rows.map(r => r.s.id);
  box.innerHTML = '';
  if (!all.length) return;
  const nb = k => rows.filter(r => k.includes(r.st[1])).length, work = nb(['work']), done = nb(['done']), stop = nb(['quota', 'pause', 'wait']);
  const part = (n, c) => n ? '<i class="' + c + '" style="flex:' + n + '"></i>' : '';
  box.appendChild(el('div', 'gsum', '<div class="gsl"><span class="work">' + work + ' au travail</span>' + (stop ? '<span class="stop">' + stop + ' à l’arrêt</span>' : '') + '<span class="done">' + done + (done > 1 ? ' finis' : ' fini') + '</span></div><div class="gbar">' + part(done, 'done') + part(work, 'work') + part(stop, 'stop') + '</div>'));
  let shown = 0;
  for (const { s, st, n } of rows) {
    const title = String(s.title || '').replace(/^GA\d\d[a-z]? +/, '');
    if (q && !(n + ' ' + title).toLowerCase().includes(q)) continue;
    shown++;
    const end = st[1] === 'work' ? Date.now() : s.idleSince || Date.now();
    const it = itemEl({ title, metaHtml: '<span class="stx ' + st[1] + '">' + esc(st[2]) + '</span>' + ctxRing(s), dot: 'none', sel: s.id === cur, onclick: () => {
      if (s.id === cur) { scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' }); return; }
      openSession(s.id);
    }, extra: '<span class="when" title="Durée du chantier">' + esc(chantierDur(end - (s.created || end))) + '</span><button class="lt" title="Plus tard : mettre de côté en bas (éteinte, sans mémoire)">' + LATER_ICO + '</button><button class="x" title="Fermer la session">✕</button>' });
    it.classList.add('g-' + st[1]); it.dataset.id = s.id;
    it.prepend(el('span', 'gnum', esc(n || '•')));
    it.title = title + '\n' + [modelOf(s), s.effort, s.ramMB ? s.ramMB + ' Mo' : ''].filter(Boolean).join(' · ');
    it.querySelector('.lt').onclick = ev => { ev.stopPropagation(); setLater(s.id, true); };
    it.querySelector('.x').onclick = ev => {
      ev.stopPropagation(); const x = ev.currentTarget;
      if (!x.classList.contains('armed')) { x.classList.add('armed'); x.textContent = 'Fermer ?'; setTimeout(() => { x.classList.remove('armed'); x.textContent = '✕'; }, 3000); return; }
      closeLater([s.id], true);
    };
    box.appendChild(it);
  }
  if (!shown) box.appendChild(el('div', 'empty', 'Aucun resultat'));
}
$('#qg').addEventListener('input', () => renderChantiers());
setInterval(() => { if (!document.hidden && sideTab === 'chantier') renderChantiers(); }, 30000); // les durees avancent
