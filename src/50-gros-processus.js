'use strict';
// ---------- Gros processus du serveur (10/12/2026, pi6 sature : 7 Go de dossiers de test dans /tmp = en RAM, un ffmpeg a 5 Go) ----------
// La garde memoire (22) ne savait que mettre au repos les sessions inactives. Ici : voir les processus qui mangent la RAM,
// en tuer un a la demande (jamais automatiquement), et vider les dossiers de test de /tmp (tmpfs = RAM) que rien n'utilise.
const HOG_MIN_MB = 100, HOG_CPU_PCT = 50, HOG_NOKILL = /kloni\.js|sshd|cloudflared|systemd|php -S 127\.0\.0\.1:8082/;
// identite d'un processus = PID + date de demarrage noyau (/proc/<pid>/stat champ 22) : un PID reattribue a une autre date
function procStatInfo(pid) {
  try {
    const t = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
    const parts = t.slice(t.lastIndexOf(')') + 2).split(' ');
    return { start: +parts[19] || 0, ticks: (+parts[11] || 0) + (+parts[12] || 0) };
  } catch (e) { return { start: 0, ticks: 0 }; }
}
function procStart(pid) { return procStatInfo(pid).start; }
function procIoInfo(pid) {
  try {
    const t = fs.readFileSync('/proc/' + pid + '/io', 'utf8');
    let rB = 0, wB = 0;
    for (const l of t.split('\n')) {
      if (l.startsWith('read_bytes:')) rB = parseInt(l.slice(11), 10) || 0;
      else if (l.startsWith('write_bytes:')) wB = parseInt(l.slice(12), 10) || 0;
    }
    return { rB, wB };
  } catch (e) { return null; }
}
let procPrev = { at: 0, map: new Map() };
let procCache = { at: 0, data: null };
async function memScanProcs() {
  if (IS_WIN) return { all: [], hasDelta: false, load5: 0, load15: 0 };
  const out = await execFileP('ps', ['-eo', 'pid=,ppid=,uid=,rss=,pcpu=,etimes=,stat=,comm=,args='], { timeout: 5000 });
  if (out === null) return { all: [], hasDelta: false, load5: 0, load15: 0 };
  const me = process.getuid(), cpus = (os.cpus() || []).length || 1;
  const owner = new Map();
  for (const s of sessions.values()) {
    const info = { id: s.id, title: s.title || s.id, busy: !!(s.status === 'working' || s.status === 'starting' || s.acpBusy || s.cxBusy) };
    if (s.proc && s.proc.pid) owner.set(s.proc.pid, info);
    if (s.acpProc && s.acpProc.pid) owner.set(s.acpProc.pid, info);
    if (s.cxLive && s.cxLive.pid) owner.set(s.cxLive.pid, info);
  }
  const raw = [], ppidMap = new Map();
  for (const l of out.split('\n')) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const pid = +m[1], ppid = +m[2];
    ppidMap.set(pid, ppid);
    raw.push({ pid, ppid, uid: +m[3], mb: Math.round(+m[4] / 1024), cpu: +m[5], age: +m[6], stat: m[7], name: m[8], args: m[9].slice(0, 240) });
  }
  const sessionOf = pid => {
    let curP = pid;
    for (let i = 0; i < 5 && curP > 1; i++) {
      if (owner.has(curP)) return owner.get(curP);
      curP = ppidMap.get(curP) || 0;
    }
    return null;
  };
  const now = Date.now();
  const dt = procPrev.at ? (now - procPrev.at) / 1000 : 0;
  const hasDelta = dt >= 0.4 && dt <= 35;
  const nextMap = new Map();
  const all = [];
  for (const r of raw) {
    const stInfo = procStatInfo(r.pid);
    const io = r.uid === me ? procIoInfo(r.pid) : null;
    const prev = procPrev.map.get(r.pid);
    const same = !!(hasDelta && prev && stInfo.start && prev.start === stInfo.start);
    let cpuNow = r.cpu;
    if (same && stInfo.ticks >= prev.ticks) {
      cpuNow = Math.min(cpus * 100, Math.round(10 * ((stInfo.ticks - prev.ticks) / 100) / dt) / 10);
    }
    let ioRKBps = 0, ioWKBps = 0;
    if (same && io && prev.io) {
      ioRKBps = Math.max(0, Math.round(((io.rB - prev.io.rB) / 1024 / dt) * 10) / 10);
      ioWKBps = Math.max(0, Math.round(((io.wB - prev.io.wB) / 1024 / dt) * 10) / 10);
    }
    const ioKBps = Math.round((ioRKBps + ioWKBps) * 10) / 10;
    const ioTotalMB = io ? Math.round(((io.rB + io.wB) / 1048576) * 10) / 10 : 0;
    const isD = r.stat[0] === 'D';
    if (stInfo.start) nextMap.set(r.pid, { start: stInfo.start, ticks: stInfo.ticks, io });
    r.start = stInfo.start;
    r.cpuNow = cpuNow;
    r.ioRKBps = ioRKBps;
    r.ioWKBps = ioWKBps;
    r.ioKBps = ioKBps;
    r.ioTotalMB = ioTotalMB;
    r.isD = isD;
    const ow = sessionOf(r.pid);
    r.session = ow ? ow.title : '';
    r.sessionId = ow ? ow.id : '';
    r.sessionBusy = !!(ow && ow.busy);
    const otherUser = r.uid !== me;
    const isSys = r.pid === process.pid || r.pid === process.ppid || HOG_NOKILL.test(r.args);
    r.protect = otherUser || isSys;
    r.protWhy = isSys ? 'sys' : otherUser ? 'user' : '';
    all.push(r);
  }
  procPrev = { at: now, map: nextMap };
  let load5 = 0, load15 = 0;
  try {
    const lp = fs.readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/);
    load5 = Math.round((parseFloat(lp[1]) || 0) * 10) / 10;
    load15 = Math.round((parseFloat(lp[2]) || 0) * 10) / 10;
  } catch (e) { /* loadavg illisible */ }
  return { all, hasDelta, load5, load15 };
}
async function memProcs() {
  const now0 = Date.now();
  if (procCache.data && now0 - procCache.at < 600) return procCache.data;
  if (typeof memRead === 'function' && typeof memLast !== 'undefined') memLast = memRead();
  const snap = await memScanProcs();
  const all = snap.all;
  const ram = all.filter(r => r.mb >= 10).sort((a, b) => (b.mb - a.mb) || (b.cpuNow - a.cpuNow)).slice(0, 20);
  const io = all.filter(r => r.isD || r.ioKBps >= 0.5 || r.ioTotalMB >= 0.5)
    .sort((a, b) => (Number(b.isD) - Number(a.isD)) || (b.ioKBps - a.ioKBps) || (b.ioTotalMB - a.ioTotalMB))
    .slice(0, 20);
  const cpu = all.filter(r => r.cpuNow >= 0.2 || r.cpu >= 0.5)
    .sort((a, b) => (b.cpuNow - a.cpuNow) || (b.cpu - a.cpu) || (b.mb - a.mb))
    .slice(0, 20);
  const mv = typeof memView === 'function' ? memView() : {};
  const res = {
    ok: true,
    ts: Date.now(),
    hasDelta: snap.hasDelta,
    mem: Object.assign({}, mv, { load5: snap.load5, load15: snap.load15 }),
    ram, io, cpu
  };
  procCache = { at: res.ts, data: res };
  return res;
}
async function memHogs() {
  if (IS_WIN) return [];
  const snap = await memScanProcs();
  const sorted = snap.all.slice().sort((a, b) => b.mb - a.mb);
  const rows = [];
  for (const r of sorted) {
    const cpuHog = r.cpu >= HOG_CPU_PCT && r.age >= 120;
    if (!(r.mb >= HOG_MIN_MB && rows.length < 8) && !cpuHog) continue;
    r.cpuHog = cpuHog;
    rows.push(r); if (rows.length >= 14) break;
  }
  return rows;
}
// kill d'un PID verifie dans la table courante (re-lue ici) : SIGTERM puis SIGKILL 8 s apres (les processus en etat D ignorent SIGTERM)
async function memKill(pid, start) {
  const snap = await memScanProcs();
  const h = snap.all.find(x => x.pid === Number(pid));
  if (!h) return { ok: false, error: 'processus absent de la liste (deja parti ?)' };
  if (!h.start || h.start !== Number(start)) return { ok: false, error: 'ce n est plus le meme processus (PID reutilise) : rouvre la liste' };
  if (h.protect) return { ok: false, error: 'processus protege' };
  try { process.kill(h.pid, 'SIGTERM'); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  log('memoire', 'processus tue a la demande', h.pid, h.mb + ' Mo', h.args.slice(0, 80));
  setTimeout(() => { if (procStart(h.pid) !== h.start) return; /* parti, ou PID deja reattribue : ne jamais tuer le remplacant */ try { process.kill(h.pid, 'SIGKILL'); log('memoire', 'SIGKILL', h.pid); } catch (e) { /* parti */ } }, 8000);
  return { ok: true, pid: h.pid, mb: h.mb, name: h.name };
}
// dossiers de test de /tmp (en RAM) : meme proprietaire, > 20 min, motif connu, et cite par AUCUN processus
async function tmpFree() {
  if (IS_WIN) return { ok: true, freedMB: 0, dirs: [] };
  const ps = await execFileP('ps', ['-eo', 'args='], { timeout: 5000 }); if (ps === null) return { ok: false, error: 'ps indisponible' };
  const du = async d => { const o = await execFileP('du', ['-sm', d], { timeout: 20000 }); return o ? parseInt(o, 10) || 0 : 0; };
  const me = process.getuid(), dirs = []; let freed = 0;
  const used = []; // dossiers courants + fichiers ouverts de MES processus (un shell assis dans le dossier n'apparait pas dans ps)
  for (const p of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(p)) continue;
    try { used.push(fs.readlinkSync('/proc/' + p + '/cwd')); } catch (e) { continue; }
    try { for (const f of fs.readdirSync('/proc/' + p + '/fd')) { try { const l = fs.readlinkSync('/proc/' + p + '/fd/' + f); if (l.startsWith('/tmp/')) used.push(l); } catch (e) { /* ferme */ } } } catch (e) { /* autre */ }
  }
  for (const n of fs.readdirSync('/tmp')) {
    if (!/^(kacher_(agent|srv)_|kloni-chr-|vmp(?!-pdfjs-))/.test(n)) continue; // vmp-pdfjs-<version> = cache voulu des tests Vmail Plus
    const p = '/tmp/' + n; let st; try { st = fs.statSync(p); } catch (e) { continue; }
    if (!st.isDirectory() || st.uid !== me || Date.now() - st.mtimeMs < 20 * 60000 || ps.includes(p)) continue;
    if (used.some(u => u === p || u.startsWith(p + '/'))) continue;
    // la date du dossier ne bouge pas quand un test ecrit PLUS PROFOND (VMP-CI : 25 min) : aucun fichier touche depuis 20 min, sinon on garde
    const recent = await execFileP('find', [p, '-newermt', '-20 min', '-print', '-quit'], { timeout: 20000 });
    if (recent === null || recent.trim()) continue;
    const mb = await du(p);
    try { fs.rmSync(p, { recursive: true, force: true }); freed += mb; dirs.push(n); } catch (e) { /* suivant */ }
  }
  log('memoire', '/tmp vide', dirs.length + ' dossiers', freed + ' Mo');
  return { ok: true, freedMB: freed, dirs };
}
