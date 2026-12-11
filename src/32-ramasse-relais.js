'use strict';
// ---------- Memoire de KDC (22/11, l’auteur : « Memoire du serveur 71 %, 13 sessions ont un processus ouvert : pourquoi ? mesure bien ») ----------
// Mesure serveur 22/11 : chaque session au repos garde son processus (mode « sessions eveillees » du serveur) : Claude ~250 Mo + ses MCP
// (navigateur Playwright, MySQL, Gmail, banque) ~300 Mo = 550 a 770 Mo PAR SESSION ; 12 sessions = ~8 Go. Et deux relais ORPHELINS :
// leur session etait fermee mais le relais (tools/relay.js) et son Claude vivaient encore, l'un depuis 3,3 jours.
// 1) Relais orphelins : un relais dont la session n'existe plus (ou qui n'est plus celui de sa session) depuis plus de 10 min est
//    arrete par son propre canal ({kill:1} : il tue Claude et ses MCP puis se ferme) ; un canal mort (fichier .sock reste) est efface.
// 2) Au-dessus du seuil d'avertissement (70 %), une session AU REPOS depuis plus de 90 min, que personne ne regarde, rend son processus
//    (reprise transparente au prochain message) ; une par passage de 2 min. Le seuil dur (88 %) de 22-garde-memoire.js reste.
const REAP_RELAY_AGE = 10 * 60000, LONG_IDLE = 90 * 60000;
function reapOrphanRelays() {
  if (IS_WIN || relayKeep) return;
  let names = []; try { names = fs.readdirSync(RELAY_DIR).filter(n => n.endsWith('.sock')); } catch (e) { return; }
  const used = new Set([...sessions.values()].map(s => s.proc && s.proc.sock).filter(Boolean));
  for (const n of names) {
    const f = path.join(RELAY_DIR, n);
    if (used.has(f)) continue;
    let st; try { st = fs.statSync(f); } catch (e) { continue; }
    if (Date.now() - st.mtimeMs < REAP_RELAY_AGE) continue; // relais en train de naitre ou de se rebrancher
    const c = net.connect(f);
    c.on('connect', () => { c.write(JSON.stringify({ kill: 1 }) + '\n'); log('memoire', 'relais orphelin arrete', n); setTimeout(() => { try { c.destroy(); } catch (e) { /* ferme */ } }, 3000); });
    c.on('error', () => { try { fs.unlinkSync(f); } catch (e) { /* deja parti */ } }); // personne n'ecoute : fichier de canal reste
  }
}
function shedLongIdle() {
  if (IS_WIN && !process.env.KLONIDESK_MEM_TEST) return;
  if (memLast.pct < memCfg('warn')) return;
  const now = Date.now();
  const idle = [...sessions.values()].filter(s => (s.proc || s.acpProc) && (s.engine !== 'codex' || s.agy || s.opencode) && s.status === 'idle' && !s.pending && !s.acpBusy && !s.acpStarting && !(s.perms && s.perms.size) && !bgBusy(s)
    && !(s.clients && s.clients.size) && now - (s.updated || s.lastTurnAt || 0) > LONG_IDLE)
    .sort((a, b) => (a.updated || 0) - (b.updated || 0));
  if (idle[0]) { log('memoire', memLast.pct + '% : session au repos depuis ' + Math.round((now - (idle[0].updated || 0)) / 60000) + ' min, processus rendu', idle[0].id, idle[0].title); stopIdle(idle[0]); broadcastList(); }
}
setInterval(reapOrphanRelays, 10 * 60000); setTimeout(reapOrphanRelays, 90 * 1000);
setInterval(shedLongIdle, 2 * 60000);
