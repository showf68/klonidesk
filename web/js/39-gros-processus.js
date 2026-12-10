'use strict';
// ---------- Gros processus du serveur (10/12/2026) : complete le bandeau memoire (38) ----------
async function memHogsOpen() {
  const box = $('#memhogs'); if (!box) return;
  if (box.dataset.open === '1') { box.dataset.open = ''; box.innerHTML = ''; return; }
  let r; try { r = await api('/api/mem/hogs'); } catch (e) { return toast('Liste indisponible'); }
  box.dataset.open = '1';
  const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); // args d'un processus = texte hostile possible (attribut title)
  box.innerHTML = (r.hogs || []).map(h => '<div class="hog"><b>' + h.mb + ' Mo</b><i>' + Math.round(h.cpu) + ' % CPU · ' + Math.round(h.age / 60) + ' min' + (h.stat[0] === 'D' ? ' · bloqué (D)' : '') + (h.cpuHog ? ' · gros CPU (moyenne depuis son lancement)' : '') + '</i>'
    + '<code title="' + esc(h.args) + '">' + esc((h.session ? '[' + h.session + '] ' : '') + h.args.slice(0, 90)) + '</code>'
    + (h.protect ? '<em>protégé</em>' : '<button data-pid="' + h.pid + '" data-start="' + h.start + '">Tuer</button>') + '</div>').join('') || '<div class="hog">Aucun processus au-dessus de 100 Mo ni gros mangeur de CPU.</div>';
  box.querySelectorAll('button[data-pid]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { const k = await api('/api/mem/kill', { pid: +b.dataset.pid, start: +b.dataset.start }); toast(k.ok ? 'Arrêt demandé (' + k.mb + ' Mo) : la liste se met à jour' : 'Refusé : ' + k.error); } catch (e) { toast('Échec'); }
    box.dataset.open = ''; setTimeout(() => { memPoll(); memHogsOpen(); }, 2500);
  });
}
async function memTmpFree() {
  try { const r = await api('/api/mem/tmp', {}); toast(r.ok ? (r.dirs.length ? r.dirs.length + ' dossier(s) de test supprimé(s) : ' + r.freedMB + ' Mo rendus' : 'Rien à vider dans /tmp') : 'Échec : ' + r.error); } catch (e) { toast('Échec'); }
  setTimeout(memPoll, 2000);
}
