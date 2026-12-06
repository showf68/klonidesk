'use strict';
// ---------- SUPERCHROME au repos (26/11/2026, l’auteur : « faut un truc auto qui ferme si pas utilise depuis x ») ----------
// Sur le serveur (serveur), le Chrome dedie restait ouvert des jours : 9 onglets oublies, ~3,9 Go de RAM, swap plein.
// On le ferme apres `superchromeIdleMin` minutes (defaut 30 ; 0 = jamais) sans AUCUNE connexion sur son port 9333 :
// le flux et les gestes de la page, les `cdp.mjs` des sessions et les taches planifiees passent TOUS par ce port,
// et la page n'interroge la liste des onglets que si le panneau SUPERCHROME est ouvert et visible.
// Le profil reste sur disque (connexions Google / Store gardees). Relance a la demande : bouton « Demarrer » de la
// page, ou `superchrome.sh` (la fiche du skill le lance quand /json/version ne repond pas).
// PC Windows : jamais (c'est une fenetre que l’auteur voit).
// Essai (test/superchrome-repos.js, Chrome a part sur un autre port) : KLONIDESK_SC_IDLE_MIN (minutes, decimales
// permises), KLONIDESK_SC_IDLE_TICK (ms), KLONIDESK_SC_PROFILE ; journal « superchrome ».
const SC_PROFILE = process.env.KLONIDESK_SC_PROFILE || path.join(os.homedir(), '.local', 'share', 'superchrome'); // variable = essai seulement
function scIdleMs() {
  const env = process.env.KLONIDESK_SC_IDLE_MIN, v = env !== undefined ? Number(env) : CONFIG.superchromeIdleMin;
  if (v === 0) return 0;
  return (Number(v) > 0 ? Number(v) : 30) * 60000;
}
// Connexions etablies dont le port LOCAL est 9333 (= clients du Chrome dedie). -1 = mesure impossible.
async function scPilotConns() {
  const out = await execFileP('ss', ['-Htn', 'state', 'established', '( sport = :' + SC_PORT + ' )'], { timeout: 5000 });
  return out === null ? -1 : out.split('\n').filter(x => x.trim()).length;
}
// Processus principal du Chrome dedie (pas ses sous-processus --type=...), par son profil.
async function scMainPids() {
  const out = await execFileP('ps', ['-eo', 'pid=,args='], { timeout: 5000 }); if (out === null) return [];
  const pids = [];
  for (const l of out.split('\n')) {
    const m = l.match(/^\s*(\d+)\s+(.*)$/); if (!m) continue;
    if (/chrom/i.test(m[2]) && m[2].includes('--user-data-dir=' + SC_PROFILE) && !/--type=/.test(m[2])) pids.push(+m[1]);
  }
  return pids;
}
// Fermeture propre (Browser.close : Chrome enregistre profil et cookies), puis SIGTERM si toujours la apres 20 s.
async function scShutdown(why) {
  // Onglets fermes D'ABORD : sinon Chrome les ROUVRE au prochain lancement (mesure 26/11 : relance 1 min apres la
  // fermeture = les memes 9 onglets et la meme RAM). Leurs adresses vont au journal ; les connexions (cookies) restent.
  try {
    const tabs = (await (await fetch('http://127.0.0.1:' + SC_PORT + '/json', { signal: AbortSignal.timeout(3000) })).json()).filter(x => x.type === 'page');
    for (const t of tabs) { log('superchrome', 'onglet ferme au repos', String(t.url).slice(0, 200)); try { await fetch('http://127.0.0.1:' + SC_PORT + '/json/close/' + t.id, { signal: AbortSignal.timeout(3000) }); } catch (e) { /* suivant */ } }
  } catch (e) { /* plus de reponse */ }
  let url = '';
  try { url = (await (await fetch('http://127.0.0.1:' + SC_PORT + '/json/version', { signal: AbortSignal.timeout(2000) })).json()).webSocketDebuggerUrl; } catch (e) { /* plus de reponse */ }
  if (url) await new Promise(ok => {
    let ws; try { ws = new WebSocket(url); } catch (e) { return ok(); }
    const end = () => { try { ws.close(); } catch (e) { /* ferme */ } ok(); };
    ws.onopen = () => { try { ws.send(JSON.stringify({ id: 1, method: 'Browser.close' })); } catch (e) { end(); } };
    ws.onmessage = end; ws.onerror = end; ws.onclose = end; setTimeout(end, 5000);
  });
  log('superchrome', 'ferme au repos', why);
  setTimeout(async () => {
    for (const pid of await scMainPids()) { try { process.kill(pid, 'SIGTERM'); log('superchrome', 'SIGTERM', pid); } catch (e) { /* parti */ } }
  }, 20000);
}
let scIdleSince = 0, scIdleBusy = false;
async function scIdleTick() {
  if ((IS_WIN && !process.env.KLONIDESK_SC_IDLE_MIN) || scIdleBusy) return;
  const limit = scIdleMs(); if (!limit) return;
  scIdleBusy = true;
  try {
    // « lance ? » par les processus, PAS par HTTP : un fetch vers /json/version laisse une connexion keep-alive
    // ouverte ~4 s, que `ss` compterait aussitot comme une utilisation (il ne serait jamais ferme).
    if (!(await scMainPids()).length) { scIdleSince = 0; return; }
    const n = await scPilotConns();
    if (n !== 0) { scIdleSince = 0; return; } // utilise, ou mesure impossible (-1) : on ne ferme rien
    if (!scIdleSince) { scIdleSince = Date.now(); return; }
    if (Date.now() - scIdleSince >= limit) { scIdleSince = 0; await scShutdown('aucune connexion depuis ' + Math.round(limit / 60000) + ' min'); }
  } finally { scIdleBusy = false; }
}
setInterval(scIdleTick, Number(process.env.KLONIDESK_SC_IDLE_TICK) || 60000);
