'use strict';
// ---------- Ouverture de session fluide, instantanee, collee en bas et chargement du debut sans clignoter ----------
// Fusion propre des 4 couches (45 + 53 + 66 + 67, 09/12) : 1 seul wrapper openSession / onEv, 1 seul MutationObserver.
let openHideT = 0, pinUntil = 0, pinFree = false, moreCover = null, moreAnchor = null, moreT = 0;

function holdScroll(on) {
  scrollEl.classList.toggle('opening', !!on);
  clearTimeout(openHideT);
  if (on) openHideT = setTimeout(() => holdScroll(false), 20000);
}
function placeOverlay(box) {
  const host = scrollEl.parentNode;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const r = scrollEl.getBoundingClientRect(), p = host.getBoundingClientRect(), cs = getComputedStyle(scrollEl);
  Object.assign(box.style, {
    top: (r.top - p.top) + 'px', left: (r.left - p.left) + 'px', width: r.width + 'px', height: r.height + 'px',
    background: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : getComputedStyle(host).backgroundColor,
  });
  return host;
}

// --- Discussion ouverte depuis une recherche (24/12) : montrer le dernier passage qui contient les mots, surligne quelques secondes ---
let foundAt = null; // { q, until, more } pose par openFound (11-plus-tard-sessions-mises.js)
function foundGo() {
  const f = foundAt; if (!f) return; foundAt = null; if (Date.now() > f.until) return;
  const has = n => hasWords(n.textContent || '', f.q); // sans accents ni majuscules, dans n'importe quel ordre
  const OUTILS = '.tgroup, .tool, .note'; // la recherche ne lit que ce qui est ECRIT : un mot dans le detail replie d'une commande laissait la page en bas
  let hit = [...conv.children].reverse().find(n => !n.matches(OUTILS) && has(n));
  if (!hit) { // seule la fin d'une longue discussion est chargee : demander le debut, une fois
    const b = f.more && conv.querySelector('button.more'); if (!b) return;
    foundAt = Object.assign(f, { more: 0 }); b.click(); return;
  }
  for (let k; (k = [...hit.children].reverse().find(has));) hit = k;
  pinUntil = 0; pinStop(); followBottom = false; // sinon le prochain texte de l'IA ramenait en bas
  const t0 = Date.now(), aller = () => { if (hit.isConnected && userAt < t0) hit.scrollIntoView({ block: 'center' }); };
  aller(); for (const ms of [80, 350, 900]) setTimeout(aller, ms); // les messages hors ecran prennent leur vraie hauteur en arrivant dessus
  hit.classList.add('foundhit'); setTimeout(() => hit.classList.remove('foundhit'), 5000);
}

// --- Collage en bas pendant les premieres secondes (arrete au moindre geste utilisateur) ---
function pinApply() {
  if (pinFree || Date.now() > pinUntil) return;
  scrollEl.scrollTop = scrollEl.scrollHeight;
  const ov = document.getElementById('convsnap'); if (ov && ov.classList.contains('on')) ov.scrollTop = ov.scrollHeight;
}
function pinBottom(ms) { pinUntil = Date.now() + ms; pinFree = false; pinApply(); requestAnimationFrame(pinApply); }
const pinStop = () => { pinFree = true; };
if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(pinApply); ro.observe(conv); ro.observe(scrollEl); }
conv.addEventListener('load', pinApply, true);
scrollEl.addEventListener('wheel', pinStop, { passive: true });
scrollEl.addEventListener('touchstart', pinStop, { passive: true });
scrollEl.addEventListener('keydown', e => { if (/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End| )$/.test(e.key)) pinStop(); });
scrollEl.addEventListener('mousedown', e => { if (e.offsetX >= scrollEl.clientWidth) pinStop(); });

// --- Calque instantane des 12 dernieres sessions quittees ---
const _snap = !EMBED ? (() => {
  const SNAP_MAX = 12, snaps = new Map();
  const ov = el('div', ''); ov.id = 'convsnap'; const inner = el('div', 'convsnapin'); ov.appendChild(inner);
  const host = scrollEl.parentNode; host.insertBefore(ov, scrollEl.nextSibling);
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  let showing = '';
  const hide = () => { if (!showing) return; showing = ''; ov.classList.remove('on'); inner.replaceChildren(); };
  window.kSnapInfo = () => ({ cached: [...snaps.keys()], showing });
  return {
    save(prev, id) {
      if (prev && prev !== id && conv.childElementCount > 0) {
        const f = document.createDocumentFragment(); while (conv.firstChild) f.appendChild(conv.firstChild);
        snaps.delete(prev); snaps.set(prev, f); while (snaps.size > SNAP_MAX) snaps.delete(snaps.keys().next().value);
      }
      hide();
    },
    show(id, full) {
      if (!scrollEl.classList.contains('opening')) return;
      const f = !full && snaps.get(id);
      placeOverlay(ov);
      if (f) { snaps.delete(id); inner.replaceChildren(f); showing = id; ov.classList.remove('loading'); ov.classList.add('on'); ov.scrollTop = ov.scrollHeight; }
      else { inner.replaceChildren(el('div', 'snapload', 'Chargement de la conversation…')); showing = id; ov.classList.add('on', 'loading'); }
    },
    hide,
    isShowing: () => !!showing,
  };
})() : null;

new MutationObserver(() => {
  if (!scrollEl.classList.contains('opening')) {
    if (_snap && _snap.isShowing()) _snap.hide();
    pinApply(); requestAnimationFrame(pinApply);
  }
}).observe(scrollEl, { attributes: true, attributeFilter: ['class'] });

// --- « Afficher le debut de la conversation » sans clignoter ni perdre la position ---
function moreDone() { clearTimeout(moreT); moreAnchor = null; if (moreCover) { moreCover.remove(); moreCover = null; } }
function loadEarlier() {
  if (!cur || moreCover) return;
  const cover = document.createElement('div'); cover.className = 'morecover';
  Object.assign(cover.style, { position: 'absolute', overflow: 'hidden', zIndex: 5 });
  const host = placeOverlay(cover);
  const copy = conv.cloneNode(true); copy.querySelectorAll('button.more').forEach(b => { b.textContent = 'Chargement…'; });
  cover.appendChild(copy); host.appendChild(cover); cover.scrollTop = scrollEl.scrollTop; moreCover = cover;
  moreAnchor = scrollEl.scrollHeight - scrollEl.scrollTop;
  pinStop();
  moreT = setTimeout(moreDone, 12000);
  esOpen(cur, true);
}

// --- Un seul hook sur openSession et onEv ---
const _openSessionBase = openSession;
openSession = function (id, full) {
  const prev = cur;
  if (_snap) _snap.save(prev, id);
  const s = typeof sessions !== 'undefined' && sessions.find(x => x.id === id);
  holdScroll(!(s && s.empty));
  const r = _openSessionBase.apply(this, arguments);
  if (_snap) _snap.show(id, full);
  pinBottom(5000);
  setTimeout(() => { if (cur === id && scrollEl.classList.contains('opening') && typeof esRevive === 'function') esRevive('ouverture sans fin de rejeu apres 6 s'); }, 6000);
  return r;
};
const _onEvBase = onEv;
onEv = function (o) {
  const r = _onEvBase.apply(this, arguments);
  if (o && o.type === 'kloni' && o.subtype === 'replay_end') {
    if (moreCover) {
      const a = moreAnchor; pinUntil = 0;
      const fix = () => { if (a !== null) scrollEl.scrollTop = Math.max(0, scrollEl.scrollHeight - a); };
      fix(); requestAnimationFrame(() => { fix(); requestAnimationFrame(() => { fix(); moreDone(); foundGo(); }); });
    } else {
      if (scrollEl.classList.contains('opening')) {
        scrollEl.scrollTop = scrollEl.scrollHeight;
        requestAnimationFrame(() => { scrollEl.scrollTop = scrollEl.scrollHeight; holdScroll(false); });
      }
      pinBottom(3000); if (foundAt) setTimeout(foundGo, 120);
    }
  }
  return r;
};
