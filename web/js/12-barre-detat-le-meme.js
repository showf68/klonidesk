'use strict';
// ---------- Barre d'etat (le meme script que celui du terminal) ----------
async function refreshStatus() {
  const q = cur ? 'id=' + cur : liveSid ? 'sid=' + liveSid : '';
  let d; try { d = await api('/api/status?' + q); } catch (e) { return; }
  renderStatus(d);
}
// « go leger » (19/11) : toutes les 6 s seulement si la session travaille (ou une session du terminal suivie en direct) ;
// au repos toutes les 30 s. Un changement d'etat de la session affichee la rafraichit aussitot (33-demarrage, onList).
let statusAt = 0;
const _refreshStatus = refreshStatus;
refreshStatus = async function () { statusAt = Date.now(); return _refreshStatus(); };
setInterval(() => {
  if (document.hidden) return;
  const me = sessions.find(x => x.id === cur), busy = !!liveSid || !!(me && ['working', 'waiting', 'starting'].includes(me.status));
  if (busy || Date.now() - statusAt >= 30000) refreshStatus();
}, 6000);
function lvl(p, warn, bad) { return p >= bad ? 'bad' : p >= warn ? 'mid' : ''; }
// Couleur du quota selon le rythme : utilise plus vite que le temps ecoule = orange / rouge (comme la barre du terminal)
function pace(w) { const r = w.elapsed > 2 ? w.pct / w.elapsed : 0; return w.pct >= 90 || r > 1.8 ? 'bad' : r > 1.2 ? 'mid' : ''; }
function bar(p, cls) { return '<span class="bar"><i class="' + cls + '" style="width:' + Math.max(3, Math.min(100, p)) + '%"></i></span>'; }
function renderStatus(d) {
  if (!d) return;
  const it = [];
  const fmt$ = v => v >= 100 ? Math.round(v) + ' $' : v.toFixed(2).replace('.', ',') + ' $';
  const when = t => new Date(t * 1000).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  if (d.git && d.git.branch) it.push('<span class="sb" title="Branche git ; \u00ab a publier \u00bb = commits pas encore sur GitHub (meme compteur que le terminal ; plus de diff git en boucle, il ralentissait le PC)">\u2387 <b>' + esc(d.git.branch) + '</b>' + (d.git.pub != null ? ' a publier <b class="' + (d.git.pub >= 30 ? 'r' : d.git.pub >= 10 ? '' : 'g') + '">' + d.git.pub + '</b>' : '') + gitBehindHtml(d.git) + '</span>');
  if (d.ctx && d.ctx.win && d.ctx.used) { const p = Math.round(100 * d.ctx.used / d.ctx.win); it.push('<span class="sb ctxsb ' + (p >= 75 ? 'bad' : p >= 50 ? 'warn' : '') + '" title="Contexte : ' + Math.round(d.ctx.used / 1000) + 'k / ' + Math.round(d.ctx.win / 1000) + 'k jetons">Contexte ' + bar(p, lvl(p, 50, 75)) + ' <b>' + p + ' %</b>' + (p >= 60 && cur ? '<button class="cbtn" title="Compacter la session (/compact)">Compacter</button><button class="xbtn" data-cmd="clean" title="Compactage cible : garde decisions et code, jette journaux et longues sorties">Nettoyer</button><button class="xbtn" data-cmd="tonew" title="Resume court + nouvelle session propre (/tonew)">Passer la main</button>' : '') + '</span>'); }
  else if (d.compacted) it.push('<span class="sb" title="Le contexte réel sera mesuré à la prochaine réponse de Claude">Contexte <b>compacté</b></span>');
  if (d.h5) { const c = pace(d.h5); it.push('<span class="sb ' + (c === 'bad' ? 'bad' : c === 'mid' ? 'warn' : '') + '" title="Quota 5 heures : ' + d.h5.pct + ' % utilise pour ' + d.h5.elapsed + ' % du temps ecoule. Remise a zero ' + when(d.h5.resetsAt) + '">5 h ' + bar(d.h5.pct, c) + ' <b>' + d.h5.pct + ' %</b></span>'); }
  if (d.d7) { const c = pace(d.d7); it.push('<span class="sb ' + (c === 'bad' ? 'bad' : c === 'mid' ? 'warn' : '') + '" title="Quota de la semaine : ' + d.d7.pct + ' % utilise pour ' + d.d7.elapsed + ' % du temps ecoule. Remise a zero ' + when(d.d7.resetsAt) + '">7 j ' + bar(d.d7.pct, c) + ' <b>' + d.d7.pct + ' %</b></span>'); }
  if (cur) it.push('<span class="sb" title="Cout de cette session au tarif API">Session <b>' + fmt$(d.cost || 0) + '</b></span>');
  if (d.day) it.push('<span class="sb click ' + (d.day.stale ? 'warn' : '') + '" id="sbday" title="' + esc(d.day.text) + (d.day.stale ? ' (chiffre ancien)' : '') + ' \u2014 clic : detail des couts">Jour <b>' + fmt$(d.day.usd) + '</b></span>');
  if (d.mcp && d.mcp.length) { const bad = d.mcp.filter(x => !x.ok); it.push('<span class="sb ' + (bad.length ? 'bad' : '') + '" title="' + esc(d.mcp.map(x => x.name + ' : ' + x.status).join('\n')) + '">MCP <b>' + (d.mcp.length - bad.length) + '/' + d.mcp.length + '</b></span>'); }
  it.push('<span class="sb ' + (d.ram >= 85 ? 'bad' : d.ram >= 70 ? 'warn' : '') + '" title="Mémoire du PC utilisee">RAM <b>' + d.ram + ' %</b></span>');
  it.push('<button id="setbtn" title="Paramètres" aria-label="Paramètres">\u2699</button>');
  it.push('<button id="helpbtn" aria-label="Raccourcis">?<span id="helpbox"><b>Raccourcis</b><br><kbd>Entrée</kbd>envoyer \u00b7 <kbd>Maj+Entrée</kbd>ligne<br><kbd>Espace</kbd>maintenu : dicter<br><kbd>@</kbd>fichier \u00b7 <kbd>/</kbd>commandes \u00b7 <kbd>\u2191</kbd>dernier message<br><kbd>Maj+Tab</kbd>mode de permissions<br><kbd>Échap</kbd>interrompre Claude<br><kbd>Alt+\u2193\u2191</kbd>session suivante \u00b7 <kbd>Alt+1..9</kbd><br><kbd>Alt+O</kbd>/<kbd>Alt+S</kbd>nouvel Opus / Sonnet<br><kbd>Ctrl+K</kbd>rechercher</span></button>');
  $('#statusline').innerHTML = it.join('');
  $('#setbtn').onclick = openSettings;
  lastStatus = d; renderInfo();
  if (typeof afterStatus === 'function') afterStatus(d); // 40-idees-gui-lot1
  const sd = $('#sbday'); if (sd) sd.onclick = () => openCosts();
}
// Contexte >= 75 % : « Compacter » au survol de la jauge -> /compact dans la session (18/11)
$('#statusline').addEventListener('click', async e => {
  const b = e.target.closest('.cbtn'); if (!b || !cur) return;
  e.stopPropagation(); b.disabled = true; b.textContent = 'Compactage…';
  const r = await api('/api/send', { id: cur, text: '/compact', browser: myMachine() });
  toast(r && r.ok ? 'Compactage demande' : 'Non envoyé : ' + ((r && r.error) || '?'));
});

// Retard git (23/11) : commits de GitHub pas encore sur ce PC ; clic = « /pull » prepare dans la saisie (jamais lance tout seul)
function gitBehindHtml(g) {
  if (!g || !g.behind) return '';
  const vu = g.fetchAt ? new Date(g.fetchAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '?';
  return ' · <span class="gbehind" title="' + g.behind + ' commits sur GitHub ne sont pas encore sur ce PC (verifie aupres de GitHub a ' + vu + ') : les sessions peuvent lire du code ancien. Clic : preparer /pull pour rattraper.">en retard <b>' + g.behind + '</b></span>';
}
document.addEventListener('click', e => {
  if (!e.target.closest('#statusline .gbehind')) return;
  input.value = '/pull'; input.dispatchEvent(new Event('input')); input.focus(); toast('« /pull » prêt dans la saisie : Entrée pour rattraper GitHub');
});
