'use strict';
// ---------- PC ou se trouve l’auteur (=> Chrome utilise par Claude in Chrome) ----------
// Retenu PAR NAVIGATEUR (localStorage) : la page ouverte sur PC-A se souvient d'PC-A, meme si KloniDesk tourne sur serveur.
function myMachine() { try { return localStorage.getItem('kloni.machine') || meta.hostMachine || ''; } catch (e) { return meta.hostMachine || ''; } }
// Deux fenetres, un seul code (choix de l’auteur 17/11) : KloniDesk (ce PC) et KloniDesk Cloud (serveur) vivent chacun dans
// sa fenetre ; ce selecteur ne montre que les serveurs declares dans config.json (peers), rien par defaut.
function initServers() {
  const sel = $('#srvsel'), peers = (meta.peers || []).slice();
  if (!sel || !peers.length) return;
  sel.innerHTML = '<option value="">\u{1F4BB} ' + esc(meta.server || 'ici') + '</option>' + peers.map(p => '<option value="' + esc(p.url) + '">\u{2192} ' + esc(p.name) + '</option>').join('');
  sel.value = ''; sel.style.display = '';
  sel.onchange = () => { const v = sel.value; sel.value = ''; if (!v) return; if (v.startsWith('klonidesk:')) { location.href = v; toast('Ouverture de KloniDesk sur ce PC…'); } else location.href = v + '/'; };
}
function initMachine() {
  const sel = $('#machsel'), list = meta.machines || [], cur0 = myMachine();
  sel.innerHTML = (cur0 ? '' : '<option value="">\u{1F5A5} Quel PC ?</option>') + list.map(m => '<option value="' + esc(m) + '">\u{1F5A5} ' + esc(m) + '</option>').join('');
  sel.value = cur0;
  sel.classList.toggle('ask', !cur0);
  sel.onchange = () => {
    try { localStorage.setItem('kloni.machine', sel.value); } catch (e) { /* rien */ }
    sel.classList.toggle('ask', !sel.value);
    toast('Claude utilisera le Chrome de ' + sel.value + ' (des le prochain message)');
  };
}
