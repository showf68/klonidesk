'use strict';
// ---------- Memoire du serveur (18/11) : bandeau clair des 70 %, rouge a 85 % (nouvelles sessions en attente) ----------
let ioBadN = 0; // mesures de suite (15 s) avec le disque charge : une rafale de quelques secondes n'est pas une panne
let memInfo = null; // derniere mesure (panneau de droite : jauge RAM)
function memSig(d) { return d ? d.pct + ':' + d.ioPct + ':' + d.ioD + ':' + d.load1 + ':' + d.cpuPct : ''; }
async function memPoll() {
  let d; try { d = await api('/api/mem'); } catch (e) { return; }
  const was = memSig(memInfo); memInfo = d; window.kloniMem = d; if (was !== memSig(d)) renderInfo(); // tout de suite (19/11 : la jauge RAM arrivait en retard)
  const b = $('#membar'); if (!b || !d || !d.server) { if (b) b.style.display = 'none'; return; }
  const ioNow = (typeof d.ioPct === 'number' && d.ioPct >= 40) || (d.ioD || 0) >= 5;
  ioBadN = ioNow ? ioBadN + 1 : 0; const ioBad = ioBadN >= 4; // 4 mesures = 45 s au moins
  const memHi = d.pct >= d.warn || (d.swapPct >= 85 && d.pct >= 60);
  if (!memHi && !ioBad) { b.style.display = 'none'; return; }
  const hg = $('#memhogs'); if (hg && hg.dataset.open === '1') return; // liste des gros processus ouverte : ne pas la refermer
  if (!memHi && ioBad) {
    b.className = 'red';
    b.innerHTML = '<b>⛔ Disque saturé : ' + (typeof d.ioPct === 'number' ? d.ioPct + ' % I/O' : 'I/O élevé') + ' · ' + (d.ioD || 0) + ' bloqué(s)</b>'
      + '<span>Charge ' + Number(d.load1 || 0).toFixed(1).replace('.', ',') + ' — la RAM est normale (' + d.pct + ' %), c\u2019est ' + (d.disk === 'sd' ? 'la carte SD' : d.disk === 'ssd' ? 'le SSD' : 'le disque') + ' qui ralentit.</span>'
      + '<button id="memhogsbtn" title="Liste les processus les plus lourds">Voir les gros processus</button>'
      + '<button id="memtmpbtn" title="Supprime les dossiers de test de /tmp (en RAM) que plus rien n utilise">Vider /tmp</button><div id="memhogs" style="flex-basis:100%"></div>';
    b.style.display = '';
    $('#memhogsbtn').onclick = () => typeof openResModal === 'function' ? openResModal('io') : memHogsOpen(); $('#memtmpbtn').onclick = memTmpFree;
    return;
  }
  const red = d.pct >= d.hold;
  b.className = red ? 'red' : 'warn';
  b.innerHTML = '<b>' + (red ? '⛔' : '⚠️') + ' Mémoire du serveur : ' + d.pct + ' %</b>'
    + '<span>' + (red ? 'Les sessions en cours continuent ; les nouvelles attendent que la RAM redescende' + (d.waiting ? ' (' + d.waiting + ' en attente)' : '') + '.'
      : d.running + ' sessions ont un processus ouvert. Les mettre au repos libère la mémoire ; elles restent dans « En cours » et repartent à ton prochain message.') + '</span>'
    + '<button id="memlater" title="Arrête le processus des sessions inactives ; elles RESTENT dans « En cours » et repartent à ton prochain message">Mettre au repos les sessions inactives</button>'
    + '<button id="memhogsbtn" title="Liste les processus qui mangent le plus de RAM ; tu choisis lesquels tuer">Voir les gros processus</button>'
    + '<button id="memtmpbtn" title="Supprime les dossiers de test de /tmp (en RAM) que plus rien n utilise">Vider /tmp</button><div id="memhogs" style="flex-basis:100%"></div>';
  b.style.display = '';
  $('#memlater').onclick = memFree; $('#memhogsbtn').onclick = () => typeof openResModal === 'function' ? openResModal('ram') : memHogsOpen(); $('#memtmpbtn').onclick = memTmpFree;
}
async function memFree() {
  {
    const idle = sessions.filter(s => !s.later && s.status !== 'working' && s.status !== 'waiting' && (s.engine !== 'codex' || s.agy || s.opencode) && (s.ramMB || 0) > 0);
    if (!idle.length) return toast('Aucune session au repos avec un processus ouvert');
    // 23/11 : AU REPOS (elles restent dans « En cours »), plus « Plus tard » qui les sortait de la liste
    for (const s of idle) { try { await api('/api/nap', { id: s.id }); } catch (e) { /* suivante */ } }
    toast(idle.length + ' session(s) mise(s) au repos (toujours dans « En cours ») : mémoire rendue'); setTimeout(memPoll, 3000);
  }
}
// « go leger » (19/11) : le cadre de droite (cote a cote) lit la mesure de la page parente au lieu de la redemander
if (EMBED && parent !== window) setInterval(() => { try { const d = parent.kloniMem; if (d && memSig(memInfo) !== memSig(d)) { memInfo = d; renderInfo(); } } catch (e) { /* parent parti */ } }, 5000);
else { setInterval(() => { if (!document.hidden) memPoll(); }, 15000); memPoll(); }
