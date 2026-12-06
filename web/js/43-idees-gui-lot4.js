'use strict';
// ---------- Idees GUI lot 4 (19/11) : 21 deux sessions cote a cote · 22 tableau kanban des sessions ----------

// --- boutons dans le menu « ⋯ » (pas dans la moitie droite elle-meme) ---
if (!EMBED) {
  const menu = $('#morepop .tmenu');
  const mk = (id, txt, tip) => { const b = el('button', 'tbtn', txt); b.id = id; b.title = tip; menu.insertBefore(b, menu.firstChild); return b; };
  mk('kanbtn', '▦ Tableau des sessions', 'Les sessions en colonnes : plus tard, en cours, t’attendent, finies (glisser pour ranger)').onclick = () => openKanban();
  mk('splitbtn', '⧉ Côte à côte', 'Ouvrir une 2e session à droite de celle-ci').onclick = () => splitPicker();
}

// --- 21 : cote a cote = la meme page dans un cadre (?embed=<id>), moitie droite, barre de separation deplacable ---
// v2 (19/11, « marche pas bien ») : UN seul en-tete (celui de la page du cadre, qui porte ⇄ et ✕), garde au rechargement,
// ⇄ = vrai echange, Alt+clic dans la liste = ouvrir a droite, ouvrir a gauche la session de droite = echange,
// session de droite fermee = cote a cote ferme, moitie active soulignee, double-clic sur la separation = 50/50.
let splitId = '';
function splitOpen(id) {
  if (!id || id === cur) return;
  // 23/11 (« pas compatible ») : cote a cote et SuperChrome ne vont pas ensemble -> ouvrir le cote a cote ferme SuperChrome
  if (typeof scView !== 'undefined' && scView.classList.contains('on') && typeof scClose === 'function') { scClose(); toast('SuperChrome fermé pour le côte à côte'); }
  let w = $('#splitwrap');
  if (!w) {
    // 23/11 : la moitie droite est DANS la mise en page (juste apres #main), plus collee au bord de l'ecran :
    // avec SuperChrome a cote, elle se range entre la conversation et SuperChrome au lieu de le recouvrir.
    // Largeur = part de la zone conversation (--splitf, 0.25 a 0.75) ; la barre du haut deborde dessus de sa largeur reelle (--splitpx).
    w = el('div', ''); w.id = 'splitwrap'; w.innerHTML = '<iframe title="Session de droite"></iframe>';
    const grip = el('div', ''); grip.id = 'splitgrip'; grip.title = 'Glisser pour regler la largeur · double-clic = moitie-moitie';
    w.appendChild(grip); $('#main').after(w);
    document.body.classList.add('split');
    const setF = f => { f = Math.min(0.75, Math.max(0.25, f)); document.documentElement.style.setProperty('--splitf', f.toFixed(3)); return f; };
    const save = f => { try { localStorage.setItem('kloni.splitw', Math.round(f * 100) + 'vw'); } catch (x) { /* rien */ } };
    let curF = 0.46;
    grip.onpointerdown = e => {
      grip.setPointerCapture(e.pointerId); document.body.classList.add('spdrag');
      const L = $('#main').getBoundingClientRect().left, R = w.getBoundingClientRect().right;
      grip.onpointermove = ev => { curF = setF((R - ev.clientX) / Math.max(1, R - L)); };
      grip.onpointerup = () => { grip.onpointermove = null; document.body.classList.remove('spdrag'); save(curF); };
    };
    grip.ondblclick = () => { curF = setF(0.5); save(curF); };
    try { const s = localStorage.getItem('kloni.splitw'); if (s && parseFloat(s)) curF = setF(parseFloat(s) / 100); else setF(curF); } catch (x) { setF(curF); }
    new ResizeObserver(() => document.documentElement.style.setProperty('--splitpx', w.offsetWidth + 'px')).observe(w);
  }
  splitId = id; w.dataset.id = id;
  try { localStorage.setItem('kloni.split', id); } catch (x) { /* rien */ }
  window.kloniListSubs.clear(); // l'ancien cadre ne recoit plus la liste
  w.querySelector('iframe').src = '/?embed=' + encodeURIComponent(id) + (TOKEN ? '&t=' + encodeURIComponent(TOKEN) : '');
  sigOpen = ''; renderLive();
}
function splitClose() {
  const w = $('#splitwrap'); if (w) w.remove(); // la poignee est dedans
  window.kloniListSubs.clear();
  document.body.classList.remove('split', 'pane-r'); splitId = '';
  try { localStorage.removeItem('kloni.split'); } catch (x) { /* rien */ }
  sigOpen = ''; renderLive();
}
// echange : la session de droite passe a gauche et inversement
function splitSwap() { if (splitId) openSession(splitId); } // openSession fait l'echange (la droite prend l'ancienne gauche)
// appele par le cadre quand il change de session (Ctrl+K, reponse en un clic...) : on suit, sans recharger le cadre
function splitSync(id) { if (!splitId) return; if (id === cur) return splitClose(); splitId = id; const w = $('#splitwrap'); if (w) w.dataset.id = id; try { localStorage.setItem('kloni.split', id); } catch (x) { /* rien */ } sigOpen = ''; renderLive(); }
function splitActive(on) { document.body.classList.toggle('pane-r', !!on); }
// la liste a change : session de droite fermee ou mise « plus tard » => on ferme le cote a cote
function splitCheck() { if (!splitId || EMBED) return; const s = sessions.find(x => x.id === splitId); if (!s || s.later) splitClose(); }
function splitPicker() {
  let p = $('#splitpick'); if (p) { p.remove(); return; }
  const list = sessions.filter(s => s.id !== cur && !s.later);
  if (!list.length) return toast('Aucune autre session ouverte');
  p = el('div', ''); p.id = 'splitpick';
  p.innerHTML = '<b>Ouvrir à droite</b><small>Astuce : Alt+clic sur une session de la liste</small>' + list.map(s => '<button data-id="' + esc(s.id) + '"' + (s.id === splitId ? ' class="on"' : '') + '><span class="dot ' + esc(s.status || '') + '"></span><span dir="auto">' + esc(s.title || 'Session') + '</span></button>').join('');
  document.body.appendChild(p);
  p.onclick = e => { const b = e.target.closest('button'); if (b) { p.remove(); splitOpen(b.dataset.id); } };
  setTimeout(() => document.addEventListener('mousedown', function off(ev) { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener('mousedown', off); } }), 0);
}
if (!EMBED) {
  // Alt+clic sur une session de la liste = l'ouvrir a droite (capture : avant l'ouverture normale a gauche)
  document.addEventListener('click', e => {
    if (!e.altKey) return;
    const it = e.target.closest('#open .item[data-id]'); if (!it) return;
    e.preventDefault(); e.stopPropagation();
    if (innerWidth < 820) return toast('Côte à côte : écran trop étroit');
    splitOpen(it.dataset.id);
  }, true);
  // moitie active : la gauche quand la fenetre principale a le focus
  addEventListener('focus', () => splitActive(false));
  $('#main').addEventListener('pointerdown', () => splitActive(false), true);
  // la ligne de la session de droite est marquee dans la liste (la liste est redessinee souvent : on remarque apres chaque dessin)
  new MutationObserver(() => { const it = splitId && $('#open .item[data-id="' + CSS.escape(splitId) + '"]'); if (it && !it.classList.contains('split-sel')) it.classList.add('split-sel'); }).observe($('#open'), { childList: true });
}
// --- cote du cadre (moitie droite) : ⇄ et ✕ dans SA barre du haut, focus signale au parent ---
if (EMBED && parent !== window) {
  const P = parent;
  // barre v2 (23/11) : plus de barre du haut dans le cadre ; ⇄ et ✕ sont dans son en-tete de moitie (48-barre-du-haut-v2.js)
  addEventListener('focus', () => P.splitActive(true));
  addEventListener('pointerdown', () => P.splitActive(true), true);
}
// au demarrage : rouvrir le cote a cote d'avant le rechargement (une fois la liste recue)
if (!EMBED) {
  const want = (() => { try { return localStorage.getItem('kloni.split') || ''; } catch (x) { return ''; } })();
  if (want) { const t0 = Date.now(); const tryOpen = () => { if (cur && sessions.length) { const s = sessions.find(x => x.id === want); if (s && !s.later && want !== cur && innerWidth >= 820) splitOpen(want); else try { localStorage.removeItem('kloni.split'); } catch (x) { /* rien */ } } else if (Date.now() - t0 < 15000) setTimeout(tryOpen, 300); }; setTimeout(tryOpen, 300); }
}

// --- 22 : tableau kanban (colonnes calculees depuis l'etat ; glisser = ranger) ---
const KCOLS = [['later', 'Plus tard', s => s.later], ['wait', 'T’attendent', s => !s.later && s.status === 'waiting'], ['work', 'En cours', s => !s.later && (s.status === 'working' || s.status === 'starting')],
  ['idle', 'Au repos', s => !s.later && !s.canClose && !['waiting', 'working', 'starting'].includes(s.status)], ['done', 'Finies', s => !s.later && s.canClose && !['waiting', 'working', 'starting'].includes(s.status)]];
function openKanban() {
  let k = $('#kanban');
  if (!k) {
    k = el('div', ''); k.id = 'kanban'; document.body.appendChild(k);
    k.addEventListener('mousedown', e => { if (e.target === k) closeKanban(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#kanban.on')) closeKanban(); });
  }
  k.classList.add('on'); drawKanban();
  clearInterval(openKanban.t); openKanban.t = setInterval(() => { if ($('#kanban.on') && !document.body.classList.contains('kdrag')) drawKanban(); }, 4000);
}
function closeKanban() { const k = $('#kanban'); if (k) k.classList.remove('on'); clearInterval(openKanban.t); }
function drawKanban() {
  const k = $('#kanban'); if (!k) return;
  const ago2 = s => { const t = s.idleSince || s.created; return t ? ago(t) : ''; };
  k.innerHTML = '<div class="kb"><div class="kbh"><b>Tableau des sessions</b><span>glisser une carte pour la ranger · clic = ouvrir · Échap = fermer</span><button class="kbx">✕</button></div><div class="kbc">'
    + KCOLS.map(([key, name, f]) => { const L = sessions.filter(f); return '<div class="kcol k-' + key + '" data-col="' + key + '"><h4>' + name + ' <span>' + L.length + '</span></h4>'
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
