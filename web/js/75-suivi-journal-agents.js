'use strict';
// ---------- Panneau d'un sous-agent : journal reel + consigne + arret (17/12/2026) ----------
// Complete 05-sous-agents-outil-agent.js : les evenements du flux ne montrent pas toujours le travail d'un agent d'arriere-plan ;
// /api/agents lit son journal sur le serveur (queue seulement). Cadence 5 s tant que le panneau est ouvert et l'agent actif.
// Limite : Claude Code ne permet pas d'ecrire dans un sous-agent depuis l'exterieur. « Envoyer une consigne » et « Arreter » sont
// donc un message au principal, qui les execute (SendMessage / TaskStop). Rien n'est simule.
let agLive = { timer: 0, data: null, key: '' };
const agAgo = s => s < 90 ? s + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h';
async function agPoll() {
  const v = $('#agentview'), a = st && agentOpen && st.agents.get(agentOpen);
  if (!v.classList.contains('on') || !a) return agStopPoll();
  try {
    const r = await api('/api/agents?id=' + encodeURIComponent(cur) + '&agent=' + encodeURIComponent(a.id));
    if (agentOpen !== a.id) return;
    agLive.data = r && r.detail; agRenderLive(a);
  } catch (e) { /* serveur occupe : au prochain tour */ }
  if (agentBusy(a) && (!agLive.data || !agLive.data.agent.done)) agLive.timer = setTimeout(agPoll, 5000); else agLive.timer = 0;
}
function agStopPoll() { clearTimeout(agLive.timer); agLive.timer = 0; }
function agRenderLive(a) {
  const box = $('#aglive'), d = agLive.data;
  if (!d) { box.innerHTML = ''; return; }
  const ag = d.agent;
  const isStopped = !!(ag.stopped || a.status === 'stop');
  const isFailed = !isStopped && !!(ag.failed || a.status === 'err');
  const isFinished = !isStopped && !isFailed && !!(ag.finished || a.status === 'ok');
  const isDone = isStopped || isFailed || isFinished || !!ag.done;
  const isSilent = !isDone && !!d.silent;
  const foot = $('#agfoot'); if (foot && isDone) foot.style.display = 'none';
  const lbl = isStopped ? 'Journal : arr\u00eat\u00e9' : isFailed ? 'Journal : \u00e9chec' : isFinished ? 'Journal : fini'
    : isSilent ? '\u26a0 Aucune activit\u00e9 depuis ' + agAgo(ag.ageS) + ' (bloqu\u00e9 ?)' : 'Journal : \u00e9criture il y a ' + agAgo(ag.ageS);
  let h = '<div class="aglv' + (isSilent ? ' warn' : '') + '">' + lbl
    + ' \u00b7 ' + (d.cut ? '\u2265 ' : '') + d.tools + (d.tools > 1 ? ' outils' : ' outil') + '</div>';
  if (d.written.length) h += '<div class="aglw" dir="ltr">' + esc(d.written.map(f => f.split('/').pop()).join(', ')) + '</div>';
  for (const r of d.rows.slice(-8)) h += '<div class="agtool" dir="auto">' + (r.k === 'tool' ? '<b>' + esc(shortName(r.name)) + '</b> ' : '<i>dit</i> ') + esc(r.text) + '</div>';
  box.innerHTML = h;
}
// Message au principal : consigne ou arret, a relayer. Texte sans ambiguite, l'agent est nomme par son id de journal.
function agSendMain(kind, a, txt) {
  const id = agLive.data ? agLive.data.agent.id : '', who = (a.desc || a.type || 'agent') + (id ? ' (id ' + id + ')' : '');
  const body = kind === 'stop' ? 'Arr\u00eate le sous-agent \u00ab ' + who + ' \u00bb maintenant avec TaskStop (id de la t\u00e2che = ' + (id || a.id) + '), puis dis-moi ce qu\u2019il avait fait.'
    : 'Consigne pour le sous-agent \u00ab ' + who + ' \u00bb : ' + txt + '\nTransmets-la lui tout de suite avec SendMessage {to: "' + (id || a.id) + '"} (sans attendre la fin de ton tour), puis confirme-moi.';
  return api('/api/send', { id: cur, text: body, browser: myMachine() });
}
function agWire() {
  const v = $('#agentview'); if (!v || v.dataset.wired) return; v.dataset.wired = '1';
  $('#agsend').onclick = async () => {
    const a = st.agents.get(agentOpen), t = $('#agtxt'), txt = t.value.trim(); if (!a || !txt) return;
    try { await agSendMain('nudge', a, txt); t.value = ''; toast('Consigne transmise au principal (il la relaie \u00e0 l\u2019agent)'); } catch (e) { toast('Envoi impossible : ' + e.message); }
  };
  $('#agstop').onclick = async () => {
    const a = st.agents.get(agentOpen); if (!a) return;
    if ($('#agstop').dataset.arm !== '1') { $('#agstop').dataset.arm = '1'; $('#agstop').textContent = 'Confirmer l\u2019arr\u00eat'; setTimeout(() => { $('#agstop').dataset.arm = ''; $('#agstop').textContent = 'Arr\u00eater'; }, 4000); return; }
    $('#agstop').dataset.arm = ''; $('#agstop').textContent = 'Arr\u00eater';
    try { await agSendMain('stop', a); toast('Arr\u00eat demand\u00e9 au principal'); } catch (e) { toast('Envoi impossible : ' + e.message); }
  };
}
// ouverture / fermeture du panneau : on se branche sur la fonction existante
if (typeof renderAgentView === 'function') {
  const _rav = renderAgentView;
  renderAgentView = function () { // eslint-disable-line no-func-assign
    _rav.apply(this, arguments); agWire();
    const a = st.agents.get(agentOpen), foot = $('#agfoot'); if (!a) return;
    foot.style.display = agentBusy(a) ? '' : 'none';
    if (agLive.key !== a.id) { agStopPoll(); agLive.key = a.id; agLive.data = null; $('#aglive').innerHTML = ''; }
    if (!agLive.timer) { agLive.timer = setTimeout(agPoll, 0); } // la classe « on » est posee APRES renderAgentView par le clic : on attend
  };
  $('#agx').addEventListener('click', agStopPoll);
}
