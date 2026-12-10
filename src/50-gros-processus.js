'use strict';
// ---------- Gros processus du serveur (10/12/2026, pi6 sature : 7 Go de dossiers de test dans /tmp = en RAM, un ffmpeg a 5 Go) ----------
// La garde memoire (22) ne savait que mettre au repos les sessions inactives. Ici : voir les processus qui mangent la RAM,
// en tuer un a la demande (jamais automatiquement), et vider les dossiers de test de /tmp (tmpfs = RAM) que rien n'utilise.
const HOG_MIN_MB = 100, HOG_CPU_PCT = 50, HOG_NOKILL = /kloni\.js|sshd|cloudflared|systemd|php -S 127\.0\.0\.1:8082/;
// identite d'un processus = PID + date de demarrage noyau (/proc/<pid>/stat champ 22) : un PID reattribue a une autre date
function procStart(pid) { try { const t = fs.readFileSync('/proc/' + pid + '/stat', 'utf8'); return +t.slice(t.lastIndexOf(')') + 2).split(' ')[19] || 0; } catch (e) { return 0; } }
async function memHogs() {
  if (IS_WIN) return [];
  const out = await execFileP('ps', ['-eo', 'pid=,ppid=,uid=,rss=,pcpu=,etimes=,stat=,args=', '--sort=-rss'], { timeout: 5000 }); if (out === null) return [];
  const me = process.getuid(), owner = new Map();
  for (const s of sessions.values()) { if (s.proc && s.proc.pid) owner.set(s.proc.pid, s.title || s.id); if (s.acpProc && s.acpProc.pid) owner.set(s.acpProc.pid, s.title || s.id); }
  const rows = [];
  for (const l of out.split('\n')) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(.*)$/); if (!m) continue;
    const r = { pid: +m[1], ppid: +m[2], uid: +m[3], mb: Math.round(+m[4] / 1024), cpu: +m[5], age: +m[6], stat: m[7], args: m[8].slice(0, 220) };
    // gros en RAM (8 premiers), OU qui mange du CPU depuis > 10 min meme petit (boucle d'attente folle : bash 2 Mo a 94 % CPU pendant 6 h, 10/12)
    const cpuHog = r.cpu >= HOG_CPU_PCT && r.age >= 120;
    if (!(r.mb >= HOG_MIN_MB && rows.length < 8) && !cpuHog) continue;
    r.session = owner.get(r.pid) || ''; r.cpuHog = cpuHog; r.start = procStart(r.pid);
    r.protect = r.uid !== me || r.pid === process.pid || r.pid === process.ppid || HOG_NOKILL.test(r.args);
    rows.push(r); if (rows.length >= 14) break;
  }
  return rows;
}
// kill d'un PID de la liste courante seulement (re-lue ici) : SIGTERM puis SIGKILL 8 s apres (les processus en etat D ignorent SIGTERM)
async function memKill(pid, start) {
  const h = (await memHogs()).find(x => x.pid === Number(pid));
  if (!h) return { ok: false, error: 'processus absent de la liste (deja parti ?)' };
  if (!h.start || h.start !== Number(start)) return { ok: false, error: 'ce n est plus le meme processus (PID reutilise) : rouvre la liste' };
  if (h.protect) return { ok: false, error: 'processus protege' };
  try { process.kill(h.pid, 'SIGTERM'); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  log('memoire', 'processus tue a la demande', h.pid, h.mb + ' Mo', h.args.slice(0, 80));
  setTimeout(() => { if (procStart(h.pid) !== h.start) return; /* parti, ou PID deja reattribue : ne jamais tuer le remplacant */ try { process.kill(h.pid, 'SIGKILL'); log('memoire', 'SIGKILL', h.pid); } catch (e) { /* parti */ } }, 8000);
  return { ok: true, pid: h.pid, mb: h.mb };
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
