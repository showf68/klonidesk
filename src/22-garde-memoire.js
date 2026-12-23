'use strict';
// ---------- Garde memoire du serveur (18/11, serveur bloque a 99 % de RAM : plus de SSH, sessions qui ne chargent plus) ----------
// Cause : en mode « sessions eveillees » (serveur), wake() relancait CHAQUE minute un Claude pour TOUTES les sessions
// ouvertes -> autant de processus vivants que de sessions. Remedes :
//  1) >= 70 % : avertissement clair (bandeau de la page + notification telephone) ; plus de reveil automatique.
//  2) >= 85 % : les sessions EN COURS continuent ; une session sans processus (nouvelle, en pause) ATTEND : son message
//     est garde et part tout seul quand la RAM redescend sous 80 % (une session a la fois, la plus ancienne d'abord).
//  3) >= 88 % : on rend la memoire des sessions AU REPOS (arret du processus, reprise transparente au prochain message),
//     la plus anciennement utilisee d'abord, jusqu'a repasser sous 80 %.
const MEMDEF = { warn: 70, hold: 85, shed: 88, resume: 80 };
const memCfg = k => Number(SETTINGS['mem' + k[0].toUpperCase() + k.slice(1)]) || MEMDEF[k];
let ioPrev = null;
function ioRead() {
  const cpus = (os.cpus() || []).length || 1;
  if (IS_WIN) return { ioPct: null, ioD: 0, load1: 0, cpuPct: null, cpus };
  let ioPct = null, ioD = 0, load1 = 0, cpuPct = null;
  try {
    const l = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0] || '';
    const v = l.trim().split(/\s+/).slice(1).map(Number);
    if (v.length >= 5) {
      const total = v.reduce((a, b) => a + (b || 0), 0);
      const idle = v[3] || 0;
      const wait = v[4] || 0;
      if (ioPrev && total > ioPrev.total) {
        const dTot = total - ioPrev.total;
        ioPct = Math.round(100 * (wait - ioPrev.wait) / dTot);
        cpuPct = Math.max(0, Math.min(100, Math.round(100 * (dTot - (idle - ioPrev.idle) - (wait - ioPrev.wait)) / dTot)));
      }
      ioPrev = { total, wait, idle };
    }
  } catch (e) { /* /proc/stat illisible */ }
  try {
    for (const name of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue;
      try {
        const s = fs.readFileSync('/proc/' + name + '/stat', 'utf8');
        const idx = s.lastIndexOf(') ');
        if (idx >= 0 && s[idx + 2] === 'D') ioD++;
      } catch (e) { /* processus parti */ }
    }
  } catch (e) { /* /proc illisible */ }
  try {
    const l1 = parseFloat((fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0] || '0'));
    if (isFinite(l1)) load1 = Math.round(l1 * 10) / 10;
  } catch (e) { /* loadavg illisible */ }
  if (cpuPct === null) cpuPct = Math.max(0, Math.min(100, Math.round((load1 / cpus) * 100)));
  return { ioPct, ioD, load1, cpuPct, cpus };
}
function memRead() {
  if (IS_WIN) { const t = os.totalmem(), f = os.freemem(); return { pct: Math.round(100 * (t - f) / t), availMB: Math.round(f / 1048576), totalMB: Math.round(t / 1048576), swapPct: 0, ioPct: null, ioD: 0, load1: 0, cpuPct: null, cpus: (os.cpus() || []).length || 1 }; }
  try {
    const m = {}; for (const l of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) { const x = l.match(/^(\w+):\s+(\d+)/); if (x) m[x[1]] = +x[2]; }
    const total = m.MemTotal || 1, avail = m.MemAvailable != null ? m.MemAvailable : m.MemFree;
    return Object.assign({ pct: Math.round(100 * (total - avail) / total), availMB: Math.round(avail / 1024), totalMB: Math.round(total / 1024), swapPct: m.SwapTotal ? Math.round(100 * (m.SwapTotal - m.SwapFree) / m.SwapTotal) : 0 }, ioRead());
  } catch (e) { return { pct: 0, availMB: 0, totalMB: 0, swapPct: 0, ioPct: null, ioD: 0, load1: 0, cpuPct: null, cpus: (os.cpus() || []).length || 1 }; }
}
let memLast = memRead(), memLevelSent = 0;
const memWaitQ = [];
function memFull() { return (!IS_WIN || !!process.env.KLONIDESK_MEM_TEST) && memLast.pct >= memCfg('hold'); }
// Disque ou vit KloniDesk (23/12 : l'alerte disait « carte SD » alors que le serveur est sur un SSD)
let diskKindC;
function diskKind() {
  if (diskKindC === undefined) { diskKindC = ''; try { const m = fs.readFileSync('/proc/mounts', 'utf8').match(/^(\/dev\/\S+) \/ /m); if (m) diskKindC = /mmcblk/.test(m[1]) ? 'sd' : /nvme|sd[a-z]/.test(m[1]) ? 'ssd' : ''; } catch (e) { /* inconnu */ } }
  return diskKindC;
}
function memView() {
  return Object.assign({}, memLast, { host: os.hostname(), disk: diskKind(), server: !IS_WIN, warn: memCfg('warn'), hold: memCfg('hold'), waiting: memWaitQ.filter(id => sessions.has(id)).length,
    running: [...sessions.values()].filter(s => s.proc).length });
}
// appele par startProcess : true = ne pas lancer maintenant (la session est mise en file)
function memHold(s) {
  if (!memFull() || s.memForce) return false;
  if (!s.memWait) {
    s.memWait = true; if (!memWaitQ.includes(s.id)) memWaitQ.push(s.id);
    emit(s, { type: 'kloni', subtype: 'notice', text: '⏳ Memoire du serveur a ' + memLast.pct + ' % : cette session attend. Les sessions en cours continuent ; elle demarrera toute seule des que la RAM redescend sous ' + memCfg('resume') + ' %.' });
    log('memoire', memLast.pct + '% : session en attente', s.id);
  }
  s.status = 'stopped'; broadcastList();
  return true;
}
// message envoye a une session qui attend la memoire : garde dans sa file, part a la reprise
function memDefer(s, text, images) {
  (s.queue || (s.queue = [])).push({ text, images: images || [], at: Date.now() });
  if (s.later) { s.later = false; s.laterAt = 0; }
  saveOpen(); broadcastList();
}
function memNotify(level) {
  const t = { 1: 'RAM a ' + memLast.pct + ' % : attention, ferme ou mets « Plus tard » les sessions finies.', 2: 'RAM a ' + memLast.pct + ' % : les nouvelles sessions ATTENDENT (celles en cours continuent).', 3: 'RAM a ' + memLast.pct + ' % : critique, KloniDesk rend la memoire des sessions au repos.' }[level];
  log('memoire', t);
  const m = { title: 'KloniDesk : memoire du serveur', body: t, id: '', tag: 'kloni-mem' };
  if (pushSubs.length) pushSend(m);
  fcmSend(Object.assign({ kind: 'done' }, m));
}
function memTick() {
  memLast = memRead();
  if (IS_WIN && !process.env.KLONIDESK_MEM_TEST) return;
  const pct = memLast.pct;
  // 1) avertissements : une fois par palier montant (70 / 85 / 95), re-arme quand on redescend de 5 points
  const lvl = pct >= 95 ? 3 : pct >= memCfg('hold') ? 2 : pct >= memCfg('warn') ? 1 : 0;
  if (lvl > memLevelSent) { memLevelSent = lvl; memNotify(lvl); }
  else if (lvl < memLevelSent && pct < ({ 1: memCfg('warn'), 2: memCfg('hold'), 3: 95 }[memLevelSent]) - 5) memLevelSent = lvl;
  // 2) liberer : sessions au repos (Claude ET Google agy acp), la plus anciennement utilisee d'abord (une par passage).
  // Aussi declenche si le swap est sature (>= 85 % avec RAM >= warn, ou >= 90 % avec RAM >= 60 % pour inactives > 5 min).
  // Note : sous Linux, du swap froid peut rester > 90 % meme avec 9 Go de RAM libre -> toujours verifier pct >= 60.
  const swapHard = memLast.swapPct >= 90 && pct >= 60;
  if (pct >= memCfg('shed') || (memLast.swapPct >= 85 && pct >= memCfg('warn')) || swapHard) {
    const minAge = (pct >= memCfg('shed') || (memLast.swapPct >= 85 && pct >= memCfg('warn'))) ? 0 : 5 * 60000;
    const now = Date.now();
    const idle = [...sessions.values()].filter(s => (s.proc || s.acpProc) && (s.engine !== 'codex' || s.agy || s.opencode) && s.status !== 'working' && s.status !== 'waiting' && !s.pending && !s.acpBusy && !s.acpStarting && !(s.perms && s.perms.size) && !bgBusy(s)
      && (!minAge || now - (s.updated || s.lastTurnAt || 0) > minAge)) // agent de fond : ne pas le tuer
      .sort((a, b) => (a.clients.size - b.clients.size) || ((a.updated || 0) - (b.updated || 0)));
    if (idle[0]) { log('memoire', pct + '% (swap ' + memLast.swapPct + '%) : processus rendu', idle[0].id, idle[0].title); stopIdle(idle[0]); }
  }
  // 3) reprendre : une session en attente a la fois, sous le seuil de reprise
  // messages restes en file sans processus (ex. apres une relance du serveur) : meme chemin que l'attente memoire
  for (const s of sessions.values()) if (!s.proc && (s.engine !== 'codex' || ((s.agy || s.opencode) && !s.acpBusy && !s.acpStarting && !s.quotaAt)) && s.queue && s.queue.length && s.status !== 'working' && !memWaitQ.includes(s.id)) { s.memWait = true; memWaitQ.push(s.id); }
  if (pct < memCfg('resume')) {
    while (memWaitQ.length && !sessions.has(memWaitQ[0])) memWaitQ.shift();
    const id = memWaitQ.shift(), s = id && sessions.get(id);
    if (s) {
      s.memWait = false; log('memoire', pct + '% : reprise', s.id);
      if (s.queue && s.queue.length) { const m = s.queue.shift(); send(s, m.text, m.images); }
      else if (!s.proc && keepAlive() && !s.later && !s.napped) startProcess(s); // pas les sessions en pause auto
      broadcastList();
    }
  }
}
// 4) Chromium de test ORPHELINS (19/11 : 21 navigateurs sans fenetre, 6 Go de RAM, lances par des tests Mon Projet
// qui ont plante avant chrome.kill()). Cible etroite : parent mort (ppid 1), --headless, profil sous /tmp, ouvert depuis
// plus de 2 h. Jamais SUPERCHROME (profil dans ~/.local), jamais le Chromium d'un MCP vivant (son parent existe).
// 06/12/2026 (serveur sature, charge 28) : 3 Chromium de tests KloniDesk (/tmp/kloni-chr-*) orphelins en etat D, sourds a
// SIGTERM, jamais ramasses (2 h d'attente, SIGTERM seul, profil kloni-chr non nettoye). Maintenant : 15 min pour un profil
// kloni-chr (aucun test ne dure autant ; les autres gardent 2 h), puis SIGKILL 8 s apres le SIGTERM, du GROUPE entier s'il
// ne contient QUE du Chromium (zygote, rendus, crashpad survivent au chef), sinon du processus seul.
async function reapOrphanChromes() {
  if (IS_WIN) return;
  const out = await execFileP('ps', ['-eo', 'pid=,ppid=,pgid=,etimes=,args='], { timeout: 5000 }); if (out === null) return;
  const procs = [];
  for (const l of out.split('\n')) { const m = l.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/); if (m) procs.push({ pid: +m[1], ppid: +m[2], pgid: +m[3], age: +m[4], args: m[5] }); }
  const hits = [];
  for (const p of procs) {
    if (p.ppid !== 1 || !/chrom/i.test(p.args) || !/--headless/.test(p.args) || /--type=/.test(p.args)) continue;
    const dirs = [...p.args.matchAll(/--user-data-dir=(\/tmp\/[^\s]+)/g)].map(x => x[1]);
    if (!dirs.length) continue;
    const own = dirs.some(d => /^\/tmp\/kloni-chr-/.test(d));
    if (p.age < (Number(process.env.KLONIDESK_REAP_AGE) || (own ? 900 : 7200))) continue;
    const grp = procs.filter(x => x.pgid === p.pgid);
    hits.push({ pid: p.pid, pgid: p.pgid > 1 && grp.every(x => /chrom|crashpad/i.test(x.args)) ? p.pgid : 0, dirs });
  }
  for (const h of hits) {
    try { process.kill(h.pid, 'SIGTERM'); } catch (e) { continue; }
    log('memoire', 'Chromium de test orphelin ferme', h.pid, h.pgid ? 'groupe ' + h.pgid : 'seul', h.dirs.join(' '));
    setTimeout(() => {
      let alive = true; try { process.kill(h.pid, 0); } catch (e) { alive = false; }
      if (h.pgid || alive) { try { process.kill(h.pgid ? -h.pgid : h.pid, 'SIGKILL'); if (alive) log('memoire', 'Chromium orphelin sourd a SIGTERM : SIGKILL', h.pid); } catch (e) { /* deja parti */ } }
      // profil de test (dans /tmp = en RAM) supprime quand le processus est bien parti
      setTimeout(() => { try { process.kill(h.pid, 0); return; } catch (e) { /* parti */ } for (const d of h.dirs) if (/^\/tmp\/(vmp|tmp\.|kloni-chr-)[^/]*(\/ud)?$/.test(d)) try { fs.rmSync(d, { recursive: true, force: true }); } catch (x) { /* suivant */ } }, 3000);
    }, 8000);
  }
}
setInterval(reapOrphanChromes, 10 * 60000); setTimeout(reapOrphanChromes, 60000);
setInterval(memTick, 10000);
