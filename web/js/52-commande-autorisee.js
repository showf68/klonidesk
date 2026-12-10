'use strict';
// ---------- Carte « Commande a autoriser » (26/11/2026) : demande de Claude, lancee SEULEMENT apres le clic de l’auteur ----------
// Serveur : src/39-commande-autorisee.js. Meme place et meme style que la fenetre de saisie securisee (46-saisie-secrete.js) :
// carte en bas a droite dans la session qui demande, pastille si la demande vient d'une autre session. L'explication en francais
// d'abord (il lit l'explication, pas la commande), la commande exacte dessous ; en rouge si elle supprime ou publie.
if (!EMBED) {
  let shown = '', mode = '', busy = false, req = null;
  const close = () => { const m = $('#cmdokmodal'); if (m) m.remove(); shown = ''; mode = ''; };
  function render(r) {
    const mine = !r.sid || r.sid === cur, want = mine ? 'card' : 'chip';
    if (shown === r.id && mode === want) return;
    close(); shown = r.id; mode = want; req = r;
    const m = el('div', ''); m.id = 'cmdokmodal'; m.className = 'pinlike';
    if (!mine) {
      m.innerHTML = '<button type="button" class="pinchip"><span>\u{1F6E1}\u{FE0F}</span><b>Commande à autoriser</b><small></small></button>';
      m.querySelector('small').textContent = r.stitle ? '« ' + r.stitle + ' » · ouvrir' : 'ouvrir';
      m.querySelector('button').onclick = () => { if (r.sid && sessions.some(s => s.id === r.sid)) openSession(r.sid); setTimeout(poll, 300); };
      document.body.appendChild(m);
      return;
    }
    m.innerHTML = '<div class="pinbox"><div class="pinh"><span>\u{1F6E1}\u{FE0F}</span><b>Commande à autoriser</b></div>'
      + '<div class="cmdwhy"></div><div class="pine"></div><pre class="cmdtxt"></pre>'
      + '<div class="pinr"><button type="button" class="pinno">Refuser</button><button type="button" class="pinok">Autoriser</button></div></div>';
    m.querySelector('.cmdwhy').textContent = r.why;
    m.querySelector('.cmdtxt').textContent = r.cmd;
    m.querySelector('.pine').textContent = (r.admin ? '\u{1F511} En ADMINISTRATEUR Windows' + (r.adminReady ? '. ' : ' : Windows va demander la permission une seule fois pour ce PC. ') : '') + (r.danger ? '⛔ Attention : cette commande supprime ou publie quelque chose.' : '');
    if (r.admin) m.querySelector('.pinh b').textContent = 'Commande admin à autoriser';
    const answer = async (ok) => {
      if (busy) return; busy = true;
      try { const x = await api('/api/cmdok/answer', { id: r.id, ok }); if (x.error) toast(x.error); else toast(ok ? 'Commande lancée' : 'Commande refusée'); }
      catch (e) { toast('Echec : ' + e.message); }
      busy = false; close();
    };
    m.querySelector('.pinok').onclick = () => answer(true);
    m.querySelector('.pinno').onclick = () => answer(false);
    m.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') answer(false); });
    document.body.appendChild(m);
  }
  async function poll() {
    if (document.hidden || busy) return;
    try {
      const x = await api('/api/cmdok/pending'); const list = (x && x.list) || [];
      if (!list.length) { if (shown) close(); return; }
      render(list[0]);
    } catch (e) { /* serveur en relance */ }
  }
  kPendOn(poll); setInterval(() => { if (!kPend.ok) poll(); }, 2500); setInterval(poll, 30000); document.addEventListener('visibilitychange', poll);
  const _openCmd = openSession;
  openSession = function () { const r = _openCmd.apply(this, arguments); if (req && shown) setTimeout(() => render(req), 50); return r; };
}
