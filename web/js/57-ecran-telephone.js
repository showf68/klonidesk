'use strict';
// ---------- Ecran du telephone dans la page (29/11, « go tout ») ----------
// Menu ⋯ > Machine > « Écran du téléphone » (seulement si un telephone est relie) : l'ecran ~1 image/s ; toucher = clic,
// glisser = defiler ; Retour / Accueil / Apps. Serveur : src/43-ecran-telephone.js (adb par le tunnel du telephone).
if (!EMBED) {
  const b = el('button', 'tbtn', 'Écran du téléphone'); b.id = 'phscrbtn'; b.title = 'Voir et piloter au doigt l’écran du téléphone relié';
  const anchor = document.getElementById('dbgbtn'); if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor); else $('#morepop .tmenu').appendChild(b);
  const pane = el('div', 'phpane'); pane.id = 'phpane';
  pane.innerHTML = '<div class="phtop"><b>Écran du téléphone</b><span class="phst"></span><button class="wb phx">Fermer</button></div><div class="phwrap"><img class="phimg" alt=""></div>'
    + '<div class="phbar"><button class="wb" data-k="back">◀ Retour</button><button class="wb" data-k="home">● Accueil</button><button class="wb" data-k="recent">▢ Apps</button></div>';
  document.body.appendChild(pane);
  const img = pane.querySelector('.phimg'), stEl = pane.querySelector('.phst');
  let open = false, url = '';
  const say = t => { stEl.textContent = t || ''; };
  async function loop() {
    while (open) {
      const t0 = Date.now();
      try {
        const r = await fetch('/api/phone/shot?w=540', { headers: { 'X-Kloni-Token': TOKEN }, cache: 'no-store' });
        if (r.ok) { const u2 = URL.createObjectURL(await r.blob()); img.src = u2; if (url) URL.revokeObjectURL(url); url = u2; say(''); }
        else { const j = await r.json().catch(() => ({})); say(j.error || ('erreur ' + r.status)); await new Promise(x => setTimeout(x, 3000)); }
      } catch (e) { say('serveur injoignable'); await new Promise(x => setTimeout(x, 3000)); }
      await new Promise(x => setTimeout(x, Math.max(150, 900 - (Date.now() - t0))));
    }
  }
  const send = async o => { try { const r = await api('/api/phone/input', o); if (r && r.error) say(r.error); } catch (e) { say(e.message); } };
  let down = null;
  img.addEventListener('pointerdown', e => { e.preventDefault(); const r = img.getBoundingClientRect(); down = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, t: Date.now() }; });
  img.addEventListener('pointerup', e => {
    if (!down) return; const r = img.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, d = down; down = null;
    if (Math.hypot(x - d.x, y - d.y) < 0.03) send({ op: 'tap', x, y }); else send({ op: 'swipe', x1: d.x, y1: d.y, x2: x, y2: y, ms: Math.min(800, Date.now() - d.t) });
  });
  img.addEventListener('dragstart', e => e.preventDefault());
  pane.querySelectorAll('[data-k]').forEach(k => { k.onclick = () => send({ op: 'key', key: k.dataset.k }); });
  pane.querySelector('.phx').onclick = () => { open = false; pane.classList.remove('on'); };
  b.onclick = () => { if (open) return; open = true; pane.classList.add('on'); say('connexion…'); loop(); };
  // visible seulement si un telephone est relie (reglage adbPhone)
  $('#morebtn').addEventListener('click', async () => { try { const s = await api('/api/settings'); b.style.display = s.adbPhone ? '' : 'none'; } catch (e) { /* garde */ } });
  b.style.display = 'none';
}
