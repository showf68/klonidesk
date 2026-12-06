'use strict';
// ---------- Mesure de ce que vit l’auteur (29/11) ----------
// « toujours tres lent » alors que les mesures faites dans un onglet neuf etaient bonnes : on mesure DANS SA page.
// Chaque changement de session (clic -> conversation visible), chaque ouverture de nouvelle session, et les blocages de la page
// (taches > 200 ms : PerformanceObserver longtask). Envoye au serveur avec le battement de coeur (journal « perf »). Aucun contenu.
const kPerf = { sw: [], lt: 0, ltMax: 0, ltMs: 0 };
try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration > 200) { kPerf.lt++; kPerf.ltMs += e.duration; kPerf.ltMax = Math.max(kPerf.ltMax, Math.round(e.duration)); } }).observe({ type: 'longtask', buffered: false }); } catch (e) { /* navigateur sans longtask */ }
{
  const _openPerf = openSession;
  openSession = function (id, full) {
    const t0 = performance.now(), snap = !!(window.kSnapInfo && kSnapInfo().cached.includes(id));
    const r = _openPerf.apply(this, arguments);
    let n = 0; const tick = () => { n++; const op = scrollEl.classList.contains('opening'); const ov = document.getElementById('convsnap'); const vis = !op || (ov && ov.classList.contains('on') && !ov.classList.contains('loading'));
      if (!op || n > 400) { kPerf.sw.push({ id: String(id).slice(0, 6), ms: Math.round(performance.now() - t0), snap, nodes: conv.childElementCount }); if (kPerf.sw.length > 30) kPerf.sw.shift(); return; }
      requestAnimationFrame(tick); void vis; };
    requestAnimationFrame(tick);
    return r;
  };
}
setInterval(() => {
  if (!kPerf.sw.length && !kPerf.lt && !(kPerf.nw && kPerf.nw.length)) return;
  const msg = { op: 'perf', nw: (kPerf.nw || []).splice(0), sw: kPerf.sw.splice(0), lt: kPerf.lt, ltMax: kPerf.ltMax, ltMs: Math.round(kPerf.ltMs), sess: typeof sessions !== 'undefined' ? sessions.length : 0, vis: !document.hidden };
  kPerf.lt = 0; kPerf.ltMax = 0; kPerf.ltMs = 0;
  kHubSend(msg);
}, 30000);
