'use strict';
// ---------- Mises a jour de tous les programmes (12/12) ----------
// Claude / Codex / Gemini / OpenCode melanges, chacun sa couleur, en francais ; un « v » (lu) par mise a jour : une fois lue elle ne revient plus ;
// plus rien de non lu = plus aucune carte jusqu'a la prochaine mise a jour.
let majData = null, majTry = 0;
async function majLoad(force) {
  if (!majData || force || !majData.ok) { try { majData = await api('/api/maj'); } catch (e) { majData = { ok: false, updates: [], unread: 0 }; } }
  return majData;
}
function majFmt(t) {
  const code = [];
  let s = esc(String(t || '')).replace(/`([^`\n]+)`/g, (_, c) => { code.push('<code>' + c + '</code>'); return '\x00C' + (code.length - 1) + '\x00'; });
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)<>]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/\*\*((?:(?!\*\*).)+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(\[«'—–-])\*([^*\s][^*\n]*?[^*\s]|[^*\s])\*(?=[\s.,;:!?)\]»'—–-]|$)/g, '$1<em>$2</em>');
  return s.replace(/\x00C(\d+)\x00/g, (_, i) => code[+i]);
}
function majRow(u, opts) {
  const row = document.createElement('div'); row.className = 'nw nw-' + u.engine + (u.read ? ' read' : '');
  const show = (opts && opts.n) || 3, rest = Math.max(0, u.items.length - show), extra = u.more > 0 ? u.more : 0;
  const extHtml = extra ? (u.url
    ? '<a class="nwext" href="' + esc(u.url) + '" target="_blank" rel="noopener noreferrer">et ' + extra + ' autre' + (extra > 1 ? 's' : '') + ' sur la note complète \u2197</a>'
    : '<span class="nwext">et ' + extra + ' autre' + (extra > 1 ? 's' : '') + ' dans le journal complet</span>') : '';
  row.innerHTML = '<div class="nwh"><span class="nwtag">' + esc(u.label) + '\u00a0:</span><b>' + esc(u.v) + '</b>' + (u.date ? '<span class="nwd">' + esc(u.date) + '</span>' : '')
    + (u.fr ? '' : '<span class="nwtr" title="Traduction en cours">traduction\u2026</span>')
    + (u.read ? '<span class="nwok">lu \u2713</span>' : '<button type="button" class="nwv" title="Marquer comme lu : ne plus afficher">\u2713 lu</button>') + '</div>'
    + (u.title ? '<div class="nwt">' + majFmt(u.title) + '</div>' : '')
    + '<ul>' + u.items.map((x, i) => '<li' + (i >= show ? ' class="nwx" hidden' : '') + '>' + majFmt(x) + '</li>').join('') + '</ul>'
    + (rest > 0 || extra ? '<div class="nwf">'
      + (rest > 0 ? '<button type="button" class="nwmore">voir ' + (rest > 1 ? 'les ' + rest + ' autres' : '1 autre') + '</button>' : '')
      + (extra ? '<span class="nwextw"' + (rest > 0 ? ' hidden' : '') + '>' + extHtml + '</span>' : '')
      + '</div>' : '');
  const mb = row.querySelector('.nwmore'); if (mb) mb.onclick = () => { row.querySelectorAll('.nwx').forEach(li => li.hidden = false); const ew = row.querySelector('.nwextw'); if (ew) ew.hidden = false; mb.remove(); };
  const vb = row.querySelector('.nwv'); if (vb) vb.onclick = async () => { vb.disabled = true; try { await api('/api/maj/lu', { id: u.id }); } catch (e) { vb.disabled = false; return; } u.read = true; if (majData) majData.unread = Math.max(0, majData.updates.filter(x => !x.read).length); row.remove(); if (opts && opts.onRead) opts.onRead(u); };
  return row;
}
// Carte dans une session VIDE : seulement les mises a jour NON LUES (tous programmes), disparait au 1er message ou quand tout est lu
async function showNewsCard() {
  if (!cur || conv.querySelector('#newscard')) return;
  const sid = cur, d = await majLoad();
  if (cur !== sid || conv.children.length || !d.ok) return;
  const ups = d.updates.filter(u => !u.read); if (!ups.length) return;
  const card = document.createElement('div'); card.id = 'newscard';
  card.innerHTML = '<div class="nchd"><b>Mises à jour à lire</b><em class="ncn"></em><button type="button" class="ncall">Tout marquer comme lu</button></div><div class="ncrows"></div>';
  const rows = card.querySelector('.ncrows'), cnt = card.querySelector('.ncn');
  const left = () => { const n = rows.querySelectorAll('.nw').length; cnt.textContent = n + ' non lue' + (n > 1 ? 's' : ''); if (!n) card.remove(); };
  ups.forEach(u => rows.appendChild(majRow(u, { onRead: left }))); left();
  card.querySelector('.ncall').onclick = async () => { try { await api('/api/maj/lu', { ids: ups.map(u => u.id) }); } catch (e) { return; } ups.forEach(u => u.read = true); card.remove(); };
  conv.appendChild(card);
  new MutationObserver((m, ob) => { if ([...conv.children].some(c => c !== card)) { card.remove(); ob.disconnect(); } }).observe(conv, { childList: true });
  if (ups.some(u => !u.fr) && majTry++ < 4) setTimeout(async () => { // traductions arrivees : on remplace par la version francaise
    if (!document.body.contains(card)) return; const nd = await majLoad(true); if (!nd.ok) return;
    const un = nd.updates.filter(u => !u.read); if (un.every(u => u.fr) || un.some(u => u.fr)) { card.remove(); majTry = 4; showNewsCard(); }
  }, 12000);
}
// Fenetre complete (bouton « Nouveautes » de l'Accueil) : non lues d'abord, puis les lues
async function openNouveautes() {
  let ov = document.getElementById('nouvov'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'nouvov';
  ov.innerHTML = '<div class="nvbox"><header><b class="nvt">Mises à jour</b><button type="button" class="nvall">Tout marquer comme lu</button><button type="button" class="nvx" aria-label="Fermer">\u2715</button></header><div class="nvbody">Chargement\u2026</div></div>';
  document.body.appendChild(ov);
  const esc2 = e => { if (e.key === 'Escape') close(); };
  const close = () => { document.removeEventListener('keydown', esc2); ov.remove(); };
  ov.querySelector('.nvx').onclick = close; ov.onclick = e => { if (e.target === ov) close(); }; document.addEventListener('keydown', esc2);
  const body = ov.querySelector('.nvbody'), d = await majLoad(true);
  if (!d.ok) { body.textContent = 'Impossible de charger les mises à jour.'; return; }
  const draw = () => {
    body.innerHTML = ''; const un = d.updates.filter(u => !u.read), rd = d.updates.filter(u => u.read);
    if (!un.length) body.insertAdjacentHTML('beforeend', '<p class="nvnone">\u2713 Tout est lu. Rien de nouveau tant qu’un programme ne publie pas de mise à jour.</p>');
    un.forEach(u => body.appendChild(majRow(u, { n: 5, onRead: () => draw() })));
    if (rd.length) { body.insertAdjacentHTML('beforeend', '<h4 class="nvh">Déjà lues</h4>'); rd.forEach(u => body.appendChild(majRow(u, { n: 3 }))); }
  };
  draw();
  ov.querySelector('.nvall').onclick = async () => { try { await api('/api/maj/lu', { all: true }); } catch (e) { return; } d.updates.forEach(u => u.read = true); draw(); };
}
