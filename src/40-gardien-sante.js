'use strict';
// ---------- Gardien de sante (29/11, « go tout ») ----------
// Le 29/11 on a decouvert a la main : telephones qui se chassaient 8 109 fois en 6 h, frein memoire (423 k), requetes lentes.
// Le gardien mesure chaque minute et NE PREVIENT (telephone + navigateur) que pour ce que l’auteur seul peut regler ou ce qui
// casse le travail ; chaque alerte au plus une fois par 12 h. Il n'agit jamais (il rapporte). Idee : agent-os « Health watcher ».
// Etat lisible : GET /api/sante -> { at, checks: [{ key, ok, text, value }] } (menu ⋯ > Machine > Sante). ⛔ /api/health et
// healthView() existent deja (19-appli-android.js, surveillance du service) : ne pas les reutiliser.
const HEALTH = { at: 0, checks: [], lag: [], rtt: [], adbOpens: [], sent: {}, lastOom: null };
// boucle du serveur figee : retard d'un minuteur de 1 s
let healthTick = performance.now(); // monotone : une remise a l'heure de la machine n'est pas un gel (22/12)
setInterval(() => { const now = performance.now(); HEALTH.lag.push(Math.max(0, Math.round(now - healthTick - 1000))); if (HEALTH.lag.length > 120) HEALTH.lag.shift(); healthTick = now; }, 1000).unref();
function healthRtt(ms) { const v = Number(ms); if (v > 0 && v < 60000) { HEALTH.rtt.push({ at: Date.now(), v }); if (HEALTH.rtt.length > 300) HEALTH.rtt.shift(); } }
function healthAdbOpen() { HEALTH.adbOpens.push(Date.now()); if (HEALTH.adbOpens.length > 500) HEALTH.adbOpens.shift(); }
function healthMed(a) { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
function healthCheck() {
  const out = [], now = Date.now(), add = (key, ok, text, value) => out.push({ key, ok, text, value });
  try { const m = memRead(); const pct = m.pct; if (!m.totalMB) throw new Error('mesure vide'); add('ram', pct < 90, pct < 90 ? 'Mémoire : ' + pct + ' % utilisée' : 'Mémoire presque pleine (' + pct + ' %) : mets « Plus tard » ou ferme des sessions finies', pct); } catch (e) { /* Windows sans meminfo */ }
  if (!IS_WIN) {
    try {
      const cg = fs.readFileSync('/proc/self/cgroup', 'utf8').trim().split(':').pop();
      const ev = fs.readFileSync(path.join('/sys/fs/cgroup', cg, 'memory.events'), 'utf8'), oom = Number((ev.match(/^oom_kill (\d+)/m) || [])[1] || 0);
      if (HEALTH.lastOom === null) HEALTH.lastOom = oom;
      add('oom', oom <= HEALTH.lastOom, oom <= HEALTH.lastOom ? 'Aucune session tuée faute de mémoire' : (oom - HEALTH.lastOom) + ' session(s) tuée(s) faute de mémoire', oom);
    } catch (e) { /* pas de cgroup lisible */ }
    for (const [key, dir, lim, label] of [['disque', '/', 90, 'Disque'], ['tmp', os.tmpdir(), 80, 'Dossier temporaire (en mémoire)']]) {
      try { const st = fs.statfsSync(dir), pct = Math.round(100 * (1 - st.bavail / st.blocks)); add(key, pct < lim, label + ' : ' + pct + ' %' + (pct < lim ? '' : ' (presque plein)'), pct); } catch (e) { /* statfs indisponible */ }
    }
  }
  const lag = Math.max(0, ...HEALTH.lag.slice(-60));
  add('lag', lag < 3000, lag < 3000 ? 'Serveur réactif (pire retard : ' + lag + ' ms)' : 'Serveur figé ' + (lag / 1000).toFixed(1) + ' s dans la dernière minute', lag);
  const opens = HEALTH.adbOpens.filter(t => now - t < 10 * 60000).length;
  add('adb', opens < 20, opens < 20 ? 'Téléphone relié : stable' : 'Téléphone : ' + opens + ' reconnexions en 10 min (il boucle)', opens);
  const rtt = HEALTH.rtt.filter(x => now - x.at < 15 * 60000).map(x => x.v), med = healthMed(rtt);
  if (rtt.length >= 5) add('reseau', med < 800, 'Réseau du navigateur : ' + med + ' ms par aller-retour' + (med < 800 ? (med > 150 ? ' (un filtre HTTPS ralentit)' : '') : ' (très lent)'), med);
  try { const pg = wsPagesView(), old = pg.filter(p => !p.current).length; if (pg.length) add('pages', old === 0, old ? old + ' onglet(s) KloniDesk sur une ancienne version (bouton rouge ou F5 une fois)' : 'Onglets ouverts : tous à jour (' + pg.length + ')', old); } catch (e) { /* sans WebSocket */ }
  try { const c = typeof ccuHealth === 'function' && ccuHealth(); if (c) add('claude', c.ok, c.text, 0); } catch (e) { /* 47 absent */ } // 06/12 : version de Claude Code (47-maj-claude-code.js)
  HEALTH.checks = out; HEALTH.at = now;
  for (const c of out) {
    if (c.ok) continue;
    const last = HEALTH.sent[c.key] || 0; if (now - last < 12 * 3600e3) continue;
    HEALTH.sent[c.key] = now; log('sante', c.key, c.text);
    const m = { title: 'KloniDesk : santé', body: c.text, id: '', tag: 'kloni-sante-' + c.key };
    try { if (pushSubs.length) pushSend(m); fcmSend(Object.assign({ kind: 'done' }, m)); } catch (e) { log('sante push', e.message); }
  }
  if (out.some(c => c.key === 'oom' && !c.ok)) { const o = out.find(c => c.key === 'oom'); HEALTH.lastOom = o.value; }
}
function santeView() { return { at: HEALTH.at, checks: HEALTH.checks }; }
if (!process.env.KLONIDESK_NO_HEALTH) { setTimeout(healthCheck, process.env.KLONIDESK_HEALTH_TEST ? 1500 : 20000).unref(); setInterval(healthCheck, 60000).unref(); }
