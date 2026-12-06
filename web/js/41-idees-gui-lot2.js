'use strict';
// ---------- Idees GUI lot 2 (19/11) : 5 widgets de la barre d'etat · 6 tableau de bord d'accueil · 10 Ctrl+F dans la
// conversation · 13 resume des fichiers modifies · 19 nouveau message tout fait depuis la saisie ----------

// --- 5 : choisir ce qu'affiche la barre d'etat (memorise dans ce navigateur) ---
const SBW = [['branche', 'Branche git', s => /Branche git/.test(s.title)], ['ctx', 'Contexte', s => s.classList.contains('ctxsb')], ['h5', 'Quota 5 h', s => /Quota 5 heures/.test(s.title)],
  ['d7', 'Quota semaine', s => /Quota de la semaine/.test(s.title)], ['sess', 'Coût de la session', s => /Cout de cette session/.test(s.title)], ['jour', 'Coût du jour', s => s.id === 'sbday'],
  ['mcp', 'MCP', s => /^MCP/.test(s.textContent)], ['ram', 'RAM', s => /Memoire du PC/.test(s.title)]];
let sbHide = new Set(); try { sbHide = new Set(JSON.parse(localStorage.getItem('kloni.sbhide') || '[]')); } catch (e) { /* defaut */ }
function applySbWidgets() {
  const line = $('#statusline'); if (!line) return;
  for (const s of line.querySelectorAll('.sb')) { const w = SBW.find(x => x[2](s)); s.style.display = w && sbHide.has(w[0]) ? 'none' : ''; }
  if (!line.querySelector('#sbwbtn')) {
    const b = el('button', ''); b.id = 'sbwbtn'; b.type = 'button'; b.title = 'Choisir ce qu’affiche cette barre'; b.textContent = '☷';
    b.onclick = e => { e.stopPropagation(); sbWidgetsMenu(b); };
    const gear = line.querySelector('#setbtn'); line.insertBefore(b, gear || null);
  }
}
function sbWidgetsMenu(anchor) {
  let m = $('#sbwmenu'); if (m) { m.remove(); return; }
  m = el('div', ''); m.id = 'sbwmenu';
  m.innerHTML = '<b>Barre d’état</b>' + SBW.map(([k, n]) => '<label><input type="checkbox" data-k="' + k + '"' + (sbHide.has(k) ? '' : ' checked') + '> ' + n + '</label>').join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(); m.style.left = Math.max(8, r.right - 200) + 'px'; m.style.bottom = (innerHeight - r.top + 6) + 'px';
  m.onchange = e => { const k = e.target.dataset.k; if (e.target.checked) sbHide.delete(k); else sbHide.add(k); localStorage.setItem('kloni.sbhide', JSON.stringify([...sbHide])); applySbWidgets(); };
  setTimeout(() => document.addEventListener('mousedown', function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
}
{ const prev = afterStatus; afterStatus = function (d) { prev(d); applySbWidgets(); }; } // eslint-disable-line no-func-assign

// --- 6 : tableau de bord sur l'ecran d'accueil ---
function renderDash() {
  const w = $('#welcome'); if (!w || w.querySelector('#dash')) return;
  const open = sessions.filter(s => !s.later), waiting = open.filter(s => s.status === 'waiting'), working = open.filter(s => s.status === 'working' || s.status === 'starting');
  const fin = open.filter(s => s.canClose), d = typeof lastStatus !== 'undefined' && lastStatus || {};
  const money = v => typeof v === 'number' ? (v >= 100 ? Math.round(v) + ' $' : v.toFixed(2).replace('.', ',') + ' $') : '—';
  const acc = typeof accData !== 'undefined' && accData && accData.list ? accData.list.find(a => a.alias === accData.active) : null;
  const card = (n, l, cls, act) => '<div class="dc ' + (cls || '') + '"' + (act ? ' data-act="' + act + '"' : '') + '><b>' + n + '</b><span>' + l + '</span></div>';
  const recent = open.slice().sort((a, b) => (b.idleSince || b.created || 0) - (a.idleSince || a.created || 0)).slice(0, 6);
  const box = el('div', ''); box.id = 'dash';
  box.innerHTML = '<div class="drow">' + card(open.length, 'sessions ouvertes') + card(waiting.length, 't’attendent', waiting.length ? 'warn' : '', waiting.length ? 'wait' : '')
    + card(working.length, 'travaillent', working.length ? 'work' : '') + card(fin.length, 'finies (à fermer)', fin.length ? 'ok' : '')
    + card(money(d.day && d.day.usd), 'aujourd’hui', 'money') + (acc && acc.d7 ? card(acc.d7.pct + ' %', 'semaine (' + esc(acc.alias) + ')', acc.d7.pct >= 80 ? 'warn' : '') : '') + '</div>'
    + (recent.length ? '<div class="drec"><h4>Dernières sessions</h4>' + recent.map(s => '<button class="dr" data-id="' + esc(s.id) + '"><span class="dot ' + esc(s.status || '') + '"></span><span class="t" dir="auto">' + esc(s.title || 'Session') + '</span><small>' + esc(s.status === 'waiting' ? 't’attend' : s.status === 'working' ? 'travaille' : s.canClose ? 'finie' : '') + '</small></button>').join('') + '</div>' : '');
  w.appendChild(box);
  box.onclick = e => {
    const r = e.target.closest('.dr'); if (r) return openSession(r.dataset.id);
    if (e.target.closest('[data-act=wait]') && waiting[0]) openSession(waiting[0].id);
  };
}
{ const prev = showWelcome; showWelcome = function () { prev.apply(this, arguments); setTimeout(renderDash, 50); }; } // eslint-disable-line no-func-assign

// --- 10 : Ctrl+F = chercher dans la conversation ouverte (surlignage, Entree = suivant, Maj+Entree = precedent) ---
{
  const bar = el('div', ''); bar.id = 'findbar';
  bar.innerHTML = '<input placeholder="Chercher dans cette conversation…" dir="auto"><span class="fn"></span><button data-d="-1" title="Précédent (Maj+Entrée)">↑</button><button data-d="1" title="Suivant (Entrée)">↓</button><button data-x title="Fermer (Échap)">✕</button>';
  $('#main').appendChild(bar);
  const inp = bar.querySelector('input'), cnt = bar.querySelector('.fn');
  let hits = [], at = -1;
  const hiOk = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
  const clear = () => { if (hiOk) { CSS.highlights.delete('kfind'); CSS.highlights.delete('kfindcur'); } hits = []; at = -1; cnt.textContent = ''; };
  const run = () => {
    clear(); const q = inp.value.trim().toLowerCase(); if (q.length < 2) return;
    const w = document.createTreeWalker(conv, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n && hits.length < 500; n = w.nextNode()) {
      if (n.parentElement.closest('#todobar, .tool:not(.open) .b')) continue;
      const t = n.data.toLowerCase(); let i = t.indexOf(q);
      while (i >= 0 && hits.length < 500) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length); hits.push(r); i = t.indexOf(q, i + q.length); }
    }
    if (hiOk) CSS.highlights.set('kfind', new Highlight(...hits));
    cnt.textContent = hits.length ? hits.length + ' résultat(s)' : 'rien';
    if (hits.length) go(hits.length - 1); // le plus recent d'abord
  };
  const go = i => {
    if (!hits.length) return; at = (i + hits.length) % hits.length;
    if (hiOk) CSS.highlights.set('kfindcur', new Highlight(hits[at]));
    const el2 = hits[at].startContainer.parentElement; el2.scrollIntoView({ block: 'center' });
    cnt.textContent = (at + 1) + ' / ' + hits.length;
  };
  const open = () => { bar.classList.add('on'); inp.focus(); inp.select(); if (inp.value) run(); };
  const close = () => { bar.classList.remove('on'); clear(); input.focus(); };
  let tmr = null;
  inp.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(run, 180); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(at + (e.shiftKey ? -1 : 1)); } else if (e.key === 'Escape') { e.preventDefault(); close(); } });
  bar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.x !== undefined) close(); else go(at + Number(b.dataset.d)); });
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f' && cur) { e.preventDefault(); open(); } });
}

// --- 13 : en tete des Modifications, la liste des fichiers (+ / −) avec un clic pour y aller ---
{
  const prev = openChanges;
  openChanges = async function () { // eslint-disable-line no-func-assign
    await prev.apply(this, arguments);
    const body = $('#drawer .body'), boxes = [...body.querySelectorAll('.chg')]; if (boxes.length < 2) return;
    const sum = el('div', 'chgsum');
    sum.innerHTML = '<b>' + boxes.length + ' fichiers</b>' + boxes.map((b, i) => { const f = b.querySelector('.f').textContent, n = b.querySelector('.n'); return '<button data-i="' + i + '"><span class="cf">' + esc(f.split(/[\\/]/).pop()) + '</span>' + (n ? n.innerHTML : '') + '</button>'; }).join('');
    sum.onclick = e => { const x = e.target.closest('button'); if (!x) return; const b = boxes[Number(x.dataset.i)]; b.classList.remove('closed'); b.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    const note = body.querySelector('.note'); body.insertBefore(sum, note ? note.nextSibling : body.firstChild);
  };
}

// --- 19 : « + » dans les boutons rapides = enregistrer la saisie comme message tout fait ---
function quickPlus() {
  const q = $('#quick'); if (!q || q.querySelector('#qplus')) return;
  const b = el('button', ''); b.id = 'qplus'; b.type = 'button'; b.title = 'Enregistrer un message tout fait (ce qui est dans la saisie, ou un nouveau)'; b.textContent = '+';
  b.onclick = e => {
    e.stopPropagation(); let f = $('#qform'); if (f) { f.remove(); return; }
    f = el('div', ''); f.id = 'qform';
    f.innerHTML = '<b>Nouveau message tout fait</b><input class="ql" maxlength="24" placeholder="Nom du bouton (ex. Teste et prouve)"><textarea class="qt" rows="3" placeholder="Texte envoyé"></textarea><div class="qa"><button class="qc">Annuler</button><button class="qs">Enregistrer</button></div>';
    document.body.appendChild(f);
    const r = b.getBoundingClientRect(); f.style.left = Math.min(innerWidth - 330, r.left) + 'px'; f.style.bottom = (innerHeight - r.top + 8) + 'px';
    f.querySelector('.qt').value = input.value.trim(); f.querySelector('.ql').focus();
    f.querySelector('.qc').onclick = () => f.remove();
    f.querySelector('.qs').onclick = async () => {
      const label = f.querySelector('.ql').value.trim(), text = f.querySelector('.qt').value.trim();
      if (!label || !text) return toast('Nom et texte obligatoires');
      const cur2 = (serverSettings && serverSettings.quick) || [];
      const w = await api('/api/settings', { quick: cur2.concat([{ label, text }]) });
      if (w && w.error) return toast(w.error);
      serverSettings = w; renderQuick(w.quick); quickPlus(); f.remove(); toast('Bouton « ' + label + ' » ajouté');
    };
  };
  q.appendChild(b);
}
{ const prev = renderQuick; renderQuick = function (list) { prev(list); quickPlus(); }; } // eslint-disable-line no-func-assign
