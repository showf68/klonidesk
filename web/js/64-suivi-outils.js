'use strict';
// ---------- Suivi des commandes en cours (03/12/2026, l’auteur : « des requetes bloquent et mettent plein de temps ; je veux voir les secondes qui passent, comprendre ce qui se passe, tuer une commande qui dure trop ») ----------
//  - chaque outil en cours affiche son chrono (orange apres 1 min, rouge apres 3 min) ;
//  - la ligne « N actions » porte le chrono de la plus longue + un bouton « Arreter » (coupe le tour : Claude Code tue la commande) ;
//  - la ligne d'etat sous la conversation dit depuis combien de temps Claude travaille et ce qu'il attend ;
//  - rien recu depuis 1 min alors que Claude « travaille » : bandeau « peut-etre bloque » avec la commande attendue et « Interrompre ».
let lastEvAt = Date.now(), turnT0 = 0, tkCur = null; // turnT0 = heure REELLE du dernier message (pas l'heure de reception : un rejeu de l'historique remettait « depuis 2 s »)
if (typeof onEv === 'function') { const _onEv = onEv; onEv = function (o) { lastEvAt = Date.now(); if (o && o.type === 'kloni' && o.subtype === 'user' && !/^\s*<task-notification>/.test(o.text || '')) { const t = o.ts ? Date.parse(o.ts) : (st && st.replaying ? NaN : Date.now()); if (!isNaN(t)) turnT0 = t; } return _onEv.apply(this, arguments); }; } // eslint-disable-line no-func-assign
function fmtDur(s) { s = Math.max(0, Math.round(s)); return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s' : Math.floor(s / 3600) + ' h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ' min'; }
function tkStop() { if (cur) { window.intAt = Date.now(); api('/api/interrupt', { id: cur }); toast('Tour interrompu : dis « continue » pour reprendre'); } }
// Arreter SEULEMENT la commande (le tour continue : Claude recoit « commande tuee » et poursuit) ; MCP / navigateur : pas de processus a tuer => propose d'interrompre le tour
function tkRunning(g) { const l = (g ? g.tools : Object.values(st.tools || {})).filter(t => !t.done && t.t0); return l.length ? l.reduce((a, b) => a.t0 < b.t0 ? a : b) : null; }
async function tkKill(g) {
  const t = tkRunning(g); if (!t) return;
  const cmd = t.e && t.e.kInp && t.e.kInp.command;
  if (t.name !== 'Bash' || !cmd) { toast('Cet outil n’est pas une commande shell : seule « Interrompre le tour » peut l’arrêter'); return; }
  const r = await api('/api/kill-tool', { id: cur, command: cmd }).catch(e => ({ error: e.message }));
  toast(r.ok ? 'Commande arrêtée : Claude continue' : (r.error || 'Impossible d’arrêter la commande'));
}
function tkTick() {
  if (!st || st.replaying || !cur) return;
  if (tkCur !== cur) { tkCur = cur; lastEvAt = Date.now(); turnT0 = 0; }
  const now = Date.now(), run = Object.values(st.tools || {}).filter(t => !t.done && t.t0);
  for (const t of run) {
    const s = (now - t.t0) / 1000, e = t.e && t.e.querySelector('.h .st'); if (!e || !e.classList.contains('run')) continue;
    e.textContent = fmtDur(s); e.classList.toggle('slow', s >= 60); e.classList.toggle('stuck', s >= 180);
  }
  for (const g of st.groups.values()) {
    const gr = g.tools.filter(t => !t.done && t.t0), gh = g.e.querySelector('.gh'); if (!gh) continue;
    let gt = gh.querySelector('.gt'), gk = gh.querySelector('.gk');
    if (!gr.length) { if (gt) gt.remove(); if (gk) gk.remove(); continue; }
    const s = (now - Math.min(...gr.map(t => t.t0))) / 1000;
    if (!gt) { gt = el('span', 'gt'); gh.appendChild(gt); }
    gt.textContent = '⏱ ' + fmtDur(s); gt.classList.toggle('slow', s >= 60); gt.classList.toggle('stuck', s >= 180);
    if (!gk) { gk = el('button', 'gk', 'Arrêter la commande'); gk.type = 'button'; gk.title = 'Tue seulement la commande qui tourne : Claude reçoit « commande tuée » et CONTINUE (pour couper tout le tour : Echap ou « Interrompre »)'; gk.onclick = ev => { ev.stopPropagation(); tkKill(g); }; gh.appendChild(gk); }
  }
  // ligne d'etat : depuis combien de temps
  const sb = $('#status');
  if (sb && st.status === 'working') {
    let sp = sb.querySelector('.stel'); if (!sp) { sp = el('span', 'stel'); sb.appendChild(sp); }
    const parts = []; if (turnT0) parts.push('depuis ' + fmtDur((now - turnT0) / 1000)); // le chrono de l'outil est deja sur la ligne « N actions » : pas de doublon ici
    sp.textContent = turnT0 && now - turnT0 >= 5000 ? ' · ' + parts.join(' · ') : '';
  } else if (sb) { const sp = sb.querySelector('.stel'); if (sp) sp.textContent = ''; }
  // bandeau « peut-etre bloque »
  let bar = $('#stuckbar'); if (!bar) { bar = el('div', ''); bar.id = 'stuckbar'; const sc = $('#scroll'); sc.after(bar); }
  const quiet = (now - lastEvAt) / 1000;
  if (st.status === 'working' && quiet >= 60) {
    const w = run.length ? run.reduce((a, b) => a.t0 < b.t0 ? a : b) : null;
    const ai = esc(typeof aiName === 'function' ? aiName() : 'Claude');
    bar.innerHTML = '<span class="sk">⚠</span><span class="sm"><b>Rien reçu depuis ' + esc(fmtDur(quiet)) + '</b> : ' + (w ? ai + ' attend « <i>' + esc(shortName(w.name)) + '</i> ' + esc(toolSummary(w.name, w.e && w.e.kInp).slice(0, 90)) + ' » (' + esc(fmtDur((now - w.t0) / 1000)) + ')' : ai + ' réfléchit ou le flux est coincé') + '. Peut-être bloqué.</span><button type="button" class="sk2" title="Tue seulement la commande, ' + ai + ' continue">Arrêter la commande</button><button type="button" class="sb" title="Coupe tout le tour">Interrompre le tour</button>';
    bar.querySelector('.sb').onclick = tkStop; bar.querySelector('.sk2').onclick = () => tkKill(null); bar.classList.add('on');
  } else bar.classList.remove('on');
}
setInterval(tkTick, 1000);
