'use strict';
// ---------- Arret propre, memoire des sessions, battement de coeur SSE, arret automatique ----------
// Claude tourne en processus ENFANT du serveur et lui parle par ses tuyaux (stdin/stdout) : arreter le serveur
// arrete donc aussi les tours en cours. On note ces sessions pour le dire dans la conversation au redemarrage.
const INTERRUPTED_FILE = path.join(DATA_DIR, 'interrupted.json');
// 23/12 : serveur FIGE deux minutes pour tout le monde (23:06:53 -> 23:08:55) : un profil CPU etait branche (SIGUSR1, port 9229) pendant une
// relance ; `process.exit` attend alors « Waiting for the debugger to disconnect » sans fin. On ferme l'inspecteur avant de sortir. Si celui qui
// est branche est lui-meme gele, close() bloque aussi : un `kill -9` de l'exterieur, 8 s plus tard (tout est deja enregistre a ce moment).
function exitNow(code) {
  try {
    const insp = require('inspector');
    if (insp.url()) {
      log('sortie : inspecteur ouvert, ferme avant de partir');
      if (!IS_WIN) spawn('sh', ['-c', 'sleep 8; kill -9 ' + process.pid + ' 2>/dev/null'], { detached: true, stdio: 'ignore' }).unref();
      insp.close();
    }
  } catch (e) { /* node sans inspecteur */ }
  process.exit(code);
}
function shutdown(keep) {
  if (typeof ccKillChild === 'function') ccKillChild();
  if (typeof sideShutdownAll === 'function') sideShutdownAll();
  // Relance (bouton rouge, mise a jour) : les relais gardent Claude vivant ; on note l'etat et on s'en va sans rien couper
  if (keep && relayOn()) {
    relayKeep = true; saveOpen(true); log('relance : ' + [...sessions.values()].filter(s => s.proc && s.proc.sock).length + ' session(s) gardee(s) par leur relais');
    // 08/12 : couper tout de suite les sockets relais (relayKeep empeche d'emettre exit) pour que tools/relay.js mette en tampon
    // chaque ligne/permission emise pendant les 300 ms d'arret au lieu de l'ecrire dans un serveur mourant.
    for (const s of sessions.values()) {
      if (s.proc && s.proc.sock && s.proc.c && !s.proc.c.destroyed) { try { s.proc.c.destroy(); } catch (e) { /* ferme */ } }
      else if (s.proc && !s.proc.sock) { try { s.proc.stdin.end(); } catch (e) { /* ferme */ } } // Codex : processus direct
    }
    // 09/12 : relance a chaud = /dev/shm reste intact et le cron */5 synchronise deja ; ne PAS lancer agy-ram-sync ici
    // (il bloquait la SD et tenait /tmp/agy-ram-sync.lock pendant le redemarrage du nouveau kloni.js).
    setTimeout(() => exitNow(0), 300);
    return;
  }
  saveOpen(true);
  if (typeof agyRamSyncNow === 'function') agyRamSyncNow(true);
  try { const busy = [...sessions.values()].filter(s => s.status === 'working' || s.status === 'waiting').map(s => s.id); if (busy.length) fs.writeFileSync(INTERRUPTED_FILE, JSON.stringify(busy)); } catch (e) { /* best effort */ }
  for (const s of sessions.values()) { try { s.proc && s.proc.stdin.end(); } catch (e) { /* ferme */ } }
  setTimeout(() => {
    for (const s of sessions.values()) killTree(s.proc);
    exitNow(0);
  }, 2500);
}

// Memoire de chaque session (processus Claude + ses enfants : MCP, outils), toutes les 30 s, pour la barre laterale
// et la proposition « Plus tard » des sessions inactives. Serveur Linux : ps ; PC Windows : non mesure.
if (!IS_WIN) setInterval(() => {
  const live = [...sessions.values()].filter(s => s.proc && s.proc.pid);
  if (!live.length) return;
  require('child_process').execFile('ps', ['-eo', 'pid=,ppid=,rss='], { encoding: 'utf8', timeout: 5000 }, (e, out) => {
    if (e) return;
    const kids = new Map(), rss = new Map();
    for (const l of String(out).trim().split('\n')) { const [p, pp, r] = l.trim().split(/\s+/).map(Number); rss.set(p, r || 0); if (!kids.has(pp)) kids.set(pp, []); kids.get(pp).push(p); }
    let changed = false;
    for (const s of live) {
      if (!s.proc || !s.proc.pid) continue; // processus rendu pendant que ps tournait (3 erreurs au journal les 17-18/11)
      let kb = 0; const st = [s.proc.pid], seen = new Set();
      while (st.length) { const p = st.pop(); if (seen.has(p)) continue; seen.add(p); kb += rss.get(p) || 0; for (const c of kids.get(p) || []) st.push(c); }
      const mb = Math.round(kb / 1024); if (Math.abs((s.ramMB || 0) - mb) >= 10) { s.ramMB = mb; changed = true; }
    }
    for (const s of sessions.values()) if (!s.proc && s.ramMB) { s.ramMB = 0; changed = true; }
    if (changed) broadcastList();
  });
}, 30000);

// Arreter UNE commande shell d'une session sans interrompre le tour (03/12, l’auteur : « si je stoppe une commande ca dit error_during_execution, je voulais que ca continue,
// que ca arrete juste la commande ») : on tue le shell de l'outil Bash (et ses enfants) ; Claude Code rend alors « commande tuee » au modele, qui CONTINUE.
// Securite : seulement un descendant du processus Claude de CETTE session ; commande reperee par un morceau de son texte (guillemets ignores) ; jamais un serveur MCP.
function killTool(s, command, cb) {
  if (IS_WIN || !s.proc || !s.proc.pid) return cb({ error: 'pas disponible (session arretee ou PC Windows)' });
  const root = s.proc.pid, clean = t => String(t || '').replace(/['"\\]/g, '').replace(/\s+/g, ' ').trim();
  const snip = clean(String(command || '').split('\n')[0]).slice(0, 36);
  if (snip.length < 6) return cb({ error: 'commande inconnue' });
  require('child_process').execFile('ps', ['-eo', 'pid=,ppid=,etimes=,args='], { encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1048576 }, (e, out) => {
    if (e) return cb({ error: 'ps a echoue' });
    const rows = new Map(), kids = new Map();
    for (const l of String(out).split('\n')) { const m = l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/); if (!m) continue; const r = { pid: +m[1], ppid: +m[2], age: +m[3], args: m[4] }; rows.set(r.pid, r); (kids.get(r.ppid) || kids.set(r.ppid, []).get(r.ppid)).push(r.pid); }
    const desc = [], st = [root], seen = new Set();
    while (st.length) { const p = st.pop(); if (seen.has(p)) continue; seen.add(p); for (const c of kids.get(p) || []) { desc.push(rows.get(c)); st.push(c); } }
    const shells = desc.filter(r => /^(\S*\/)?(ba)?sh\b/.test(r.args) && clean(r.args).includes(snip) && !/\bmcp\b/i.test(r.args));
    if (!shells.length) return cb({ error: 'commande introuvable (outil MCP, navigateur ou deja finie) : seule « Interrompre le tour » agit' });
    const target = shells.sort((a, b) => a.age - b.age)[0], tree = [], q2 = [target.pid];
    while (q2.length) { const p = q2.pop(); tree.push(p); for (const c of kids.get(p) || []) q2.push(c); }
    for (const p of tree.reverse()) { try { process.kill(p, 'SIGTERM'); } catch (x) { /* deja parti */ } }
    setTimeout(() => { for (const p of tree) { try { process.kill(p, 0); process.kill(p, 'SIGKILL'); } catch (x) { /* mort */ } } }, 3000);
    log('kill-tool', s.id, 'shell', target.pid, tree.length + ' processus');
    cb({ ok: true, killed: tree.length });
  });
}

// Detecteur de GEL du serveur (03/12 : des requetes locales ont expire a 5 s sans rien au journal) : la boucle d'evenements est mesuree chaque seconde ;
// plus de 1,5 s de retard = ligne « serveur fige » (heure + duree) pour retrouver ce qui bloquait (recherche, calcul, disque...).
// Horloge MONOTONE (22/12) : au demarrage du Pi, la mise a l'heure par le reseau (+42 min) etait annoncee « fige 2516 s ».
{ let lastTick = performance.now(); setInterval(() => { const now = performance.now(), lag = Math.round(now - lastTick - 1000); lastTick = now; if (lag > 1500) log('serveur fige', lag + ' ms (boucle d\u2019evenements bloquee)'); }, 1000); }

// Battement de coeur des flux SSE : sans octet pendant ~60 s, Cloudflare (desk.example.com) coupe le flux ;
// le navigateur se reconnecte et la page redessine toute la conversation (« tout saute »). Mesure 16/11 :
// journal cloudflared « stream canceled » sur /api/events et /api/list toutes les ~60 s. Un commentaire SSE suffit.
setInterval(() => {
  const all = [...listClients];
  for (const s of sessions.values()) all.push(...s.clients);
  // + evenement nomme « ping » (19/11) : la page le VOIT (un commentaire est invisible en JS) et rouvre un flux muet depuis 50 s ;
  // une ancienne page l'ignore (seul onmessage est branche chez elle).
  // 22/12 : l'appli Android (jusqu'a 1.56) lisait ce « data: {} » comme une liste, echouait et rouvrait tout le flux TOUTES LES 20 S (3 300 fois en
  // 8 jours). Elle ne recoit que le commentaire.
  for (const r of all) { try { r.write(r.req && r.req.headers['x-kloni-app'] ? ': ping\n\n' : ': ping\nevent: ping\ndata: {}\n\n'); } catch (e) { /* parti */ } }
}, 20000);

// Arret automatique : aucune fenetre ouverte et aucune session au travail depuis 30 min.
setInterval(() => {
  if (keepAlive()) { napIdle(); for (const s of sessions.values()) wake(s); return; } // serveur : sessions eveillees (RC joignable) SAUF celles en pause auto (napIdle)
  const idleMs = (Number(SETTINGS.idleStopMin || CONFIG.idleStopMin) || 15) * 60 * 1000; // reprise au message suivant : meme conversation, cache encore chaud
  for (const s of sessions.values()) if (s.proc && s.status !== 'working' && s.status !== 'waiting' && !bgBusy(s) && !s.clients.size && Date.now() - s.updated > idleMs) stopIdle(s);
  for (const s of sessions.values()) if (s.proc && s.status === 'idle' && !bgBusy(s) && Date.now() - s.updated > 4 * idleMs) stopIdle(s); // meme affichee, pas indefiniment
  const busy = [...sessions.values()].some(s => s.status === 'working' || s.status === 'waiting' || bgBusy(s));
  const clients = listClients.size + [...sessions.values()].reduce((n, s) => n + s.clients.size, 0);
  // PC joignable par un tunnel (publicHost) : jamais d arret automatique
  if (!PUBLIC_HOST && !busy && clients === 0 && Date.now() - lastActivity > IDLE_EXIT_MS) { log('arret auto (inactif)'); shutdown(); }
}, 60000);

// ---------- PC : meme code que serveur, mis a jour tout seul ----------
// serveur avance son depot par un minuteur (server/auto-update.sh). Sur un PC, c'est KloniDesk lui-meme qui le fait :
// toutes les 5 min, avance RAPIDE seulement du depot qui contient kloni.js (jamais de fusion, jamais d'ecrasement : un
// changement local ou un commit pas encore publie = on ne touche a rien). Page : relue a chaque chargement (bouton rouge).
// Code serveur change : relance quand plus aucune session ne travaille (tools/restart-when-idle.js, meme port, meme jeton).
function pcAutoUpdate() {
  if (!IS_WIN || CONFIG.autoUpdate === false || pcAutoUpdate.busy) return;
  pcAutoUpdate.busy = true;
  // 06/12 : git lance DEPUIS le dossier de kloni.js (chemins relatifs a lui) : marche dans SOFTWARES/KloniDesk comme a la racine du depot public.
  const repo = __dirname, git = (args) => new Promise(ok => require('child_process').execFile('git', ['-C', repo].concat(args), { windowsHide: true, timeout: 60000 }, (e, out) => ok(e ? null : String(out).trim())));
  (async () => {
    try {
      if (await git(['rev-parse', '--abbrev-ref', 'HEAD']) !== 'main') return;
      if ((await git(['fetch', '-q', 'origin', 'main'])) === null) return;
      const oldH = await git(['rev-parse', 'HEAD']), newH = await git(['rev-parse', 'origin/main']);
      if (!oldH || !newH || oldH === newH) return;
      if ((await git(['merge', '-q', '--ff-only', 'origin/main'])) === null) { log('maj auto', 'avance rapide impossible (changement local) : rien touche'); return; }
      const afterH = await git(['rev-parse', 'HEAD']);
      if (!afterH || afterH === oldH) return; // 09/12 : HEAD deja en avance sur origin/main -> merge reussit ("Already up to date") sans bouger HEAD : ne jamais relancer en boucle
      const chg = (await git(['diff', '--name-only', oldH, afterH, '--', 'kloni.js', 'src', 'tools'])) || '';
      log('maj auto', oldH.slice(0, 7), '->', afterH.slice(0, 7));
      if (chg && !(typeof updBusy !== 'undefined' && updBusy.size > 0)) spawn(process.execPath, [path.join(__dirname, 'tools', 'restart-when-idle.js')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } catch (e) { log('maj auto', e.message); } finally { pcAutoUpdate.busy = false; }
  })();
}
setTimeout(pcAutoUpdate, 60000);
setInterval(pcAutoUpdate, 5 * 60000);

// ---------- Code serveur COMMITE sur place : relance quand plus rien ne travaille (06/12, « relance auto apres mise a jour ») ----------
// Trou mesure : sur serveur, les sessions commitent DANS le depot qui fait tourner KloniDesk ; apres leur push, le minuteur
// (server/auto-update.sh) voit HEAD = origin/main et ne relance rien : l'ancien code tournait jusqu'a une relance a la main.
// Toutes les 2 min : HEAD a change depuis le demarrage, ce changement touche le code serveur, ET aucun fichier serveur n'est en
// cours de modification (git status propre : jamais le travail a moitie fait d'une autre session) => restart-when-idle (une fois).
let startHead = '', localRestartAsked = false;
async function localCodeRestart() {
  if (localRestartAsked || CONFIG.autoUpdate === false) return;
  if ((typeof ccuBusy !== 'undefined' && ccuBusy) || (typeof updBusy !== 'undefined' && updBusy.size > 0)) return; // 06/12+08/12 : ne pas relancer pendant une install/maj CLI en cours
  const repo = __dirname, git = args => execFileP('git', ['-C', repo].concat(args), { timeout: 30000 }).then(o => o === null ? null : o.trim());
  const head = await git(['rev-parse', 'HEAD']); if (!head) return;
  if (!startHead) { startHead = head; return; }
  if (head === startHead) return;
  const paths = ['kloni.js', 'src', 'tools', 'server'];
  const changed = await git(['diff', '--name-only', startHead, head, '--'].concat(paths)); if (!changed) return; // rien de serveur (page seule : F5 suffit)
  const dirty = await git(['status', '--porcelain', '--'].concat(paths)); if (dirty === null || dirty) return;   // une session modifie encore : on attend
  localRestartAsked = true;
  log('maj locale', startHead.slice(0, 7), '->', head.slice(0, 7), ': relance quand plus rien ne travaille');
  spawn(process.execPath, [path.join(__dirname, 'tools', 'restart-when-idle.js')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
setTimeout(localCodeRestart, 5000);
setInterval(localCodeRestart, 2 * 60000);

// ---------- Pause automatique des sessions silencieuses (23/11, l’auteur : « une session en silence depuis un moment se met en pause ») ----------
// Sur le serveur (keepAlive), toutes les sessions restaient eveillees (~0,8 Go chacune). Apres SETTINGS.napMin minutes (60 par defaut,
// 0 = jamais) sans activite, le processus Claude s'arrete ; la session RESTE dans « En cours » et repart au prochain message
// (--resume, meme conversation). 60 min = duree du cache de Claude : au-dela, reprendre ne coute pas plus que continuer.
// Jamais : session au travail, qui attend une reponse, tache de fond en cours, Remote Control actif, session en favori.
function napIdle() {
  // 06/12 : 20 min par defaut sur un serveur (serveur : 17 processus vivants = 4,75 Go). Sans surcout : le cache de Claude est chez
  // Anthropic (cle = debut de la conversation) ; une reprise dans l'heure le relit comme si la session avait continue. Cout : ~3 s
  // de relance au message suivant. Ce bloc n'avait rien libere jusqu'ici : Remote Control (allume partout) l'en empechait.
  const min = SETTINGS.napMin !== undefined ? Number(SETTINGS.napMin) : (IS_WIN ? 60 : 20);
  if (!(min > 0)) return;
  const pins = new Set(Array.isArray(SETTINGS.sessPins) ? SETTINGS.sessPins : []);
  for (const s of sessions.values()) {
    if (!s.proc || s.later || s.napped || s.status === 'working' || s.status === 'waiting' || s.status === 'starting') continue;
    if (typeof bgBusy === 'function' && bgBusy(s)) continue;
    // 06/12 soir : seulement si Remote Control est VOULU (bouton RC, ou rcDefault). Les processus lances avant le passage a « RC eteint
    // par defaut » gardaient leur RC automatique : la pause ne les touchait jamais (serveur : 0 pause en 25 min, 18 processus vivants).
    if (s.rc && (s.rc.state === 'ready' || s.rc.state === 'connected') && rcWanted(s)) continue;
    if (pins.has(s.claudeSession || s.id)) continue;
    if (Date.now() - (s.updated || 0) < min * 60000) continue;
    s.napped = true; log('pause auto ' + s.id + ' (' + Math.round((Date.now() - s.updated) / 60000) + ' min sans activite)');
    stopIdle(s);
  }
}
