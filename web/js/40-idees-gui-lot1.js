'use strict';
// ---------- Idees prises aux autres interfaces (19/11, docs/idees-gui.html), lot 1 ----------
// 3 anneau de contexte autour d'Envoyer · cout du jour en haut · 7 rail de navigation · 8 taches de Claude en direct
// 9 reflexion visible puis repliee · 11 joli / brut · 29 passer la main (/tonew) · 30 cartes de liens · 31 nettoyer le contexte

// --- 3 + cout du jour : appele a chaque rafraichissement de la barre d'etat (12-barre-detat) ---
function afterStatus(d) {
  const sb = $('#sendbtn');
  if (sb) {
    const p = d && d.ctx && d.ctx.win && d.ctx.used ? Math.round(100 * d.ctx.used / d.ctx.win) : 0;
    sb.style.setProperty('--ctxp', p + '%');
    sb.classList.toggle('ctxring', p > 0);
    sb.classList.toggle('ctxwarn', p >= 50 && p < 75); sb.classList.toggle('ctxbad', p >= 75);
    if (!sb.classList.contains('closing') && !sb.classList.contains('going')) sb.title = 'Envoyer (Entrée)' + (p ? ' — contexte utilise : ' + p + ' %' : '');
  }
  let chip = $('#daychip');
  if (!chip) {
    chip = el('button', 'tbtn', ''); chip.id = 'daychip'; chip.title = 'Depense du jour (tarif API) — clic : detail des couts';
    const top = $('#accbtn'); if (top && top.parentNode) top.parentNode.insertBefore(chip, top); else return; // barre v2 (23/11) : avec les reglages globaux, avant le compte
    chip.onclick = () => openCosts();
  }
  if (d && d.day && typeof d.day.usd === 'number') {
    const v = d.day.usd, s = v >= 100 ? Math.round(v) + ' $' : v.toFixed(2).replace('.', ',') + ' $';
    chip.innerHTML = '<span class="dlbl">Aujourd’hui</span><b>' + s + '</b>' + (typeof qsDayHtml === 'function' ? qsDayHtml() : '');
    chip.classList.toggle('stale', !!d.day.stale); chip.style.display = '';
  } else chip.style.display = 'none';
}

// --- 7 : rail de navigation (un trait par message envoye, clic = y aller) ---
{
  const rail = el('div', ''); rail.id = 'navrail'; $('#main').appendChild(rail);
  const tip = el('div', ''); tip.id = 'navtip'; $('#main').appendChild(tip);
  let last = '';
  const draw = () => {
    const sc = $('#scroll'), us = [...conv.querySelectorAll('.msg-user')].filter(x => !x.closest('#agentview'));
    const H = sc.scrollHeight || 1, key = us.length + ':' + H;
    rail.style.display = us.length >= 3 ? '' : 'none';
    if (key === last) return; last = key;
    const r = sc.getBoundingClientRect(), m = $('#main').getBoundingClientRect();
    rail.style.top = (r.top - m.top + 8) + 'px'; rail.style.height = (r.height - 16) + 'px';
    rail.innerHTML = '';
    us.forEach((u, i) => {
      const t = el('i', i === us.length - 1 ? 'last' : ''); t.style.top = (100 * u.offsetTop / H) + '%';
      t.onmouseenter = () => { tip.textContent = (u.kText || '[image]').replace(/\s+/g, ' ').slice(0, 90); tip.style.top = (t.getBoundingClientRect().top - m.top - 8) + 'px'; tip.style.display = 'block'; tip.dir = dirOf(tip.textContent); };
      t.onmouseleave = () => { tip.style.display = 'none'; };
      t.onclick = () => { u.scrollIntoView({ block: 'start', behavior: 'smooth' }); u.classList.add('flash'); setTimeout(() => u.classList.remove('flash'), 1200); };
      rail.appendChild(t);
    });
  };
  setInterval(() => { if (!document.hidden) draw(); }, 1500);
  addEventListener('resize', () => { last = ''; draw(); });
}

// --- 8 : taches de Claude (TodoWrite) epinglees en haut de la conversation ---
function todoBar(todos) {
  let b = conv.querySelector('#todobar');
  if (!b) { b = el('div', ''); b.id = 'todobar'; conv.prepend(b); b.onclick = () => b.classList.toggle('open'); }
  const done = todos.filter(t => t.status === 'completed').length, doing = todos.find(t => t.status === 'in_progress');
  b.classList.toggle('alldone', done === todos.length);
  b.innerHTML = '<div class="tbh"><b>Plan de ' + aiName() + '</b><span class="tbn">' + done + ' / ' + todos.length + '</span>'
    + '<span class="tbbar"><i style="width:' + Math.round(100 * done / Math.max(1, todos.length)) + '%"></i></span>'
    + (doing ? '<span class="tbnow">◐ ' + esc(doing.activeForm || doing.content || '') + '</span>' : '') + '<span class="tbtg">▾</span></div>'
    + '<div class="tbl">' + todos.map(t => '<div class="' + (t.status === 'completed' ? 'ok' : t.status === 'in_progress' ? 'now' : '') + '">'
      + (t.status === 'completed' ? '✔' : t.status === 'in_progress' ? '◐' : '○') + ' <span dir="auto">' + esc(t.content || '') + '</span></div>').join('') + '</div>';
}

// --- 9 : reflexion visible pendant qu'elle se fait, puis repliee « Reflexion · 12 s » ---
function thinkStart(key) {
  const e = el('div', 'think live'); e.innerHTML = '<div class="thh"><span class="spin"></span> <b>' + aiName() + ' réfléchit…</b></div><div class="tht" dir="auto"></div>';
  e.querySelector('.thh').onclick = () => e.classList.toggle('open');
  stick(() => conv.appendChild(e));
  (st.thinks || (st.thinks = {}))[key] = { e, t0: Date.now(), text: '' };
}
function thinkDelta(key, txt) { const k = st.thinks && st.thinks[key]; if (!k) return; k.text += txt; const t = k.e.querySelector('.tht'); t.textContent = k.text.slice(-4000); }
function thinkEnd(key) {
  const k = st.thinks && st.thinks[key]; if (!k || !k.e.classList.contains('live')) return;
  const s = Math.max(1, Math.round((Date.now() - k.t0) / 1000));
  // 19/11 : sans texte (Claude n'envoie souvent que la duree), le bloc « Reflexion » repliee etait un bouton VIDE => on le retire
  if (!k.text.trim()) { k.e.remove(); delete st.thinks[key]; return; }
  k.e.classList.remove('live');
  k.e.querySelector('.thh').innerHTML = '🧠 <b>Réflexion</b> · ' + s + ' s <span class="thv">▾ voir</span>';
}
function thinkReplay(text) { // conversation rechargee : bloc deja replie
  if (!text || !text.trim()) return;
  const e = el('div', 'think'); e.innerHTML = '<div class="thh">🧠 <b>Réflexion</b> <span class="thv">▾ voir</span></div><div class="tht" dir="auto"></div>';
  e.querySelector('.tht').textContent = text.slice(0, 20000); e.querySelector('.thh').onclick = () => e.classList.toggle('open');
  stick(() => conv.appendChild(e));
}

// --- 11 : joli / brut sur le resultat d'une action ---
function rawToggle(t, txt) {
  const out = t.e.querySelector('.out'); if (!out || out.querySelector('.rawtg')) return;
  const b = el('button', 'rawtg', 'Brut'); b.type = 'button'; b.title = 'Voir la sortie brute complete (et l’entree de l’outil)';
  const lbl = out.querySelector('.lbl'); if (lbl) lbl.appendChild(b); else out.prepend(b);
  let raw = null;
  b.onclick = ev => {
    ev.stopPropagation();
    if (!raw) { raw = el('pre', 'rawview'); raw.textContent = 'ENTREE\n' + JSON.stringify(t.input || {}, null, 2) + '\n\nSORTIE\n' + (txt.length > 60000 ? txt.slice(0, 60000) + '\n[...]' : txt); out.appendChild(raw); }
    const on = !out.classList.contains('raw'); out.classList.toggle('raw', on); b.textContent = on ? 'Joli' : 'Brut';
  };
}

// --- 30 : liens GitHub / Gmail en cartes ---
function richLinks(root) {
  for (const a of root.querySelectorAll('a[href]')) {
    if (a.classList.contains('rlink')) continue;
    const h = a.getAttribute('href'); let m, ic = '', t = '', s = '';
    if ((m = h.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/))) { ic = '🔀'; t = 'PR #' + m[2]; s = m[1]; }
    else if ((m = h.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)/))) { ic = '🐞'; t = 'Ticket #' + m[2]; s = m[1]; }
    else if ((m = h.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/commit\/([0-9a-f]{7,40})/))) { ic = '📌'; t = 'Commit ' + m[2].slice(0, 7); s = m[1]; }
    else if ((m = h.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)/))) { ic = '⚙️'; t = 'CI #' + m[2]; s = m[1]; }
    else if ((m = h.match(/^https:\/\/mail\.google\.com\/.*#[^/]+\/([0-9a-zA-Z]{12,})/))) { ic = '✉️'; t = 'Fil Gmail'; s = m[1].slice(0, 16); }
    else continue;
    a.classList.add('rlink');
    a.innerHTML = '<span class="rli">' + ic + '</span><span class="rlt"><b>' + esc(t) + '</b><small>' + esc(s) + '</small></span>';
    a.target = '_blank'; a.rel = 'noopener';
  }
}

// --- 29 / 31 : boutons de la jauge de contexte (Compacter existait) ---
$('#statusline').addEventListener('click', async e => {
  const b = e.target.closest('.xbtn'); if (!b || !cur) return;
  e.stopPropagation(); b.disabled = true;
  const text = b.dataset.cmd === 'tonew' ? '/tonew'
    : '/compact Garde TOUT ce qui compte : la demande, les decisions, le code ecrit, les fichiers touches, ce qui reste a faire. Jette les longues sorties de commandes, les journaux, les traces d’erreur déjà resolues et les fichiers lus en entier.';
  const r = await api('/api/send', { id: cur, text, browser: myMachine() });
  toast(r && r.ok ? (b.dataset.cmd === 'tonew' ? 'Passage de main demandé (/tonew)' : 'Nettoyage demandé (compactage ciblé)') : 'Non envoyé : ' + ((r && r.error) || '?'));
}, true);
