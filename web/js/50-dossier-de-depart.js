'use strict';
// ---------- Dossier de depart des nouvelles sessions (25/11/2026, l’auteur : « choisir dans quel dossier on le lance ») ----------
// Un bouton 📁 au-dessus des boutons de lancement (et le chemin cliquable de l'accueil) ouvre un petit navigateur de dossiers :
// derniers dossiers utilises, dossier parent, sous-dossiers (les depots git d'abord). Le choix est garde dans ce navigateur
// (localStorage kloni.cwd) et part avec chaque nouvelle session (Opus, Sonnet, Fable, Codex, boutons d'action).
// Le serveur n'accepte qu'un dossier SOUS le dossier des projets (devRoot) : /api/dirs ne montre rien au-dessus.
let memCwd = '';
function startCwd() {
  let c = ''; try { c = localStorage.getItem('kloni.cwd') || ''; } catch (e) { /* stockage ferme */ }
  const def = ((meta.presets || [])[0] || {}).cwd || meta.defaultCwd || '';
  return c || memCwd || def;
}
function cwdSet(p) {
  memCwd = p;
  try {
    localStorage.setItem('kloni.cwd', p);
    const rec = JSON.parse(localStorage.getItem('kloni.cwds') || '[]').filter(x => x !== p); rec.unshift(p);
    localStorage.setItem('kloni.cwds', JSON.stringify(rec.slice(0, 6)));
  } catch (e) { /* tant pis */ }
  cwdPaint();
  const lgb = document.getElementById('lg-cwd');
  if (lgb) {
    lgb.classList.add('chosen');
    lgb.title = p;
    const lbl = lgb.querySelector('.lg-cwd-lbl');
    if (lbl) { lbl.setAttribute('data-noi18n', ''); lbl.textContent = shortCwd(p); }
  }
  if (!cur) showWelcome();
  toast('Dossier de départ : ' + shortCwd(p));
}
function cwdName(p) { return (p || '').split(/[\\/]/).filter(Boolean).pop() || p; }
function cwdPaint() {
  // 03/12 (l’auteur : « le selecteur de dossier je l'utilise jamais, il prend de la place ») : plus de bouton dans la barre laterale ;
  // le dossier reste choisissable par le lien de l'accueil (.cwdlink). On retire l'ancien bouton s'il traine.
  const b = $('#cwdbtn'); if (b) b.remove();
}
async function cwdOpen(anchor, start) {
  let pop = $('#cwdpop');
  if (pop) { if (pop._close) pop._close(); else pop.remove(); return; }
  pop = el('div', '', ''); pop.id = 'cwdpop'; document.body.appendChild(pop);
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: (innerWidth - 340) / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
  pop.style.left = Math.max(8, Math.min(r.left, innerWidth - 348)) + 'px';
  if (r.bottom + 360 > innerHeight && r.top > 240) {
    pop.style.top = 'auto';
    pop.style.bottom = Math.max(12, innerHeight - r.top + 8) + 'px';
  } else {
    pop.style.bottom = 'auto';
    pop.style.top = Math.min(r.bottom + 6, Math.max(12, innerHeight - 440)) + 'px';
  }
  const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); };
  pop._close = close;
  const outside = e => { if (!pop.contains(e.target) && (!anchor || !anchor.contains(e.target))) close(); };
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } }); // Echap ferme la fenetre, PAS Claude
  let rec = []; try { rec = JSON.parse(localStorage.getItem('kloni.cwds') || '[]'); } catch (e) { /* rien */ }
  let showSeq = 0;
  const show = async p => {
    const seq = ++showSeq;
    let d;
    try { d = await api('/api/dirs' + (p ? '?p=' + encodeURIComponent(p) : '')); } catch (e) { if (seq !== showSeq) return; pop.innerHTML = '<p class="cwderr"></p>'; pop.firstChild.textContent = String(e.message || e); return; }
    if (seq !== showSeq || !pop.isConnected) return;
    const cur0 = startCwd();
    pop.innerHTML = '<div class="cwdh"><b>Dossier de départ</b><button type="button" class="cwdx" title="Fermer">✕</button></div>'
      + '<input class="cwdq" placeholder="Filtrer les dossiers…" dir="auto">'
      + '<div class="cwdpath" data-noi18n></div><div class="cwdlist"></div>'
      + '<div class="cwdf"><button type="button" class="cwdok"></button></div>';
    pop.querySelector('.cwdpath').textContent = d.dir;
    pop.querySelector('.cwdx').onclick = close;
    const ok = pop.querySelector('.cwdok'); ok.textContent = 'Démarrer ici : ' + cwdName(d.dir); ok.onclick = () => { cwdSet(d.dir); close(); };
    const list = pop.querySelector('.cwdlist');
    const row = (label, sub, cls, fn, title) => { const b = el('button', 'cwdr ' + (cls || ''), ''); b.type = 'button'; b.setAttribute('data-noi18n', ''); b.innerHTML = '<span class="n"></span><small></small>'; b.firstChild.textContent = label; b.lastChild.textContent = sub || ''; if (title) b.title = title; b.onclick = fn; list.appendChild(b); return b; };
    const paint = q => {
      list.innerHTML = ''; q = (q || '').toLowerCase();
      if (!q && !p) for (const x of rec.filter(x => x !== d.dir)) row('🕘 ' + cwdName(x), shortCwd(x), x === cur0 ? 'on' : '', () => { cwdSet(x); close(); }, 'Démarrer ici');
      if (!q && d.parent) row('↑ ' + cwdName(d.parent), 'dossier parent', 'up', () => show(d.parent));
      const subs = d.dirs.filter(x => !q || x.name.toLowerCase().includes(q));
      for (const x of subs) {
        const b = row((x.git ? '◆ ' : '▸ ') + x.name, x.git ? 'dépôt git' : '', x.path === cur0 ? 'on' : '', () => show(x.path), 'Ouvrir ce dossier (double-clic : démarrer ici)');
        b.ondblclick = () => { cwdSet(x.path); close(); };
      }
      if (!subs.length && q) { const e = el('p', 'cwdnone', 'Aucun dossier ne correspond'); list.appendChild(e); }
    };
    paint('');
    const q = pop.querySelector('.cwdq'); q.oninput = () => paint(q.value); q.onkeydown = e => { if (e.key === 'Enter') { const f = d.dirs.find(x => x.name.toLowerCase().includes(q.value.toLowerCase())); if (f) show(f.path); } };
    q.focus();
  };
  // ouvert sur le dossier qui CONTIENT le dossier actuel : on voit ses voisins (passer d'un projet a l'autre), l'actuel en surbrillance
  const c0 = startCwd(), up = c0.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]+$/, '');
  show(start === null ? '' : (start || up || c0));
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('#cwdbtn, .cwdlink');
  if (b) { e.preventDefault(); cwdOpen(b); }
});
cwdPaint();
