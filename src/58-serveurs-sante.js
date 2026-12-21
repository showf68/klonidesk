'use strict';
// ---------- Surveillance sante de la flotte de serveurs (21/12/2026) ----------
// 100 % neutre : la liste des serveurs vient de personal.json (`CONFIG.fleet`, `CONFIG.fleetDbConfig`).
// Sonde uniquement a la demande (/api/fleet) avec cache 45 s (0 impact en veille).
let fleetCache = { at: 0, data: null };
let fleetBusy = null;

function fleetFmtUptime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  if (!sec) return '';
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d > 0) return d + ' j ' + (h ? h + ' h' : '').trim();
  if (h > 0) return h + ' h ' + String(m).padStart(2, '0');
  return m + ' min';
}

function fleetLevel(ok, cpuPct, ramPct, diskPct, ageSec) {
  if (!ok) return 'err';
  if (ageSec != null && ageSec > 420) return 'err';
  if ((ramPct != null && ramPct >= 90) || (diskPct != null && diskPct >= 92)) return 'err';
  if ((ageSec != null && ageSec > 180) || (ramPct != null && ramPct >= 80) || (diskPct != null && diskPct >= 85) || (cpuPct != null && cpuPct >= 95)) return 'warn';
  return 'ok';
}

function fleetExec(bin, args, opts) {
  return new Promise(resolve => {
    const t0 = Date.now();
    let out = '', err = '', done = false;
    const cp = require('child_process').spawn(bin, args, Object.assign({ stdio: ['ignore', 'pipe', 'pipe'] }, opts || {}));
    const timer = setTimeout(() => { if (!done) { done = true; try { cp.kill('SIGKILL'); } catch (e) { } resolve({ ok: false, out, err: 'timeout', ms: Date.now() - t0 }); } }, (opts && opts.timeoutMs) || 6000);
    cp.stdout.on('data', d => { if (out.length < 16000) out += d.toString('utf8'); });
    cp.stderr.on('data', d => { if (err.length < 4000) err += d.toString('utf8'); });
    cp.on('error', e => { if (!done) { done = true; clearTimeout(timer); resolve({ ok: false, out, err: e.message, ms: Date.now() - t0 }); } });
    cp.on('close', code => { if (!done) { done = true; clearTimeout(timer); resolve({ ok: code === 0, out, err, ms: Date.now() - t0 }); } });
  });
}

async function fleetProbeLocal(spec) {
  const t0 = Date.now();
  const mv = typeof memView === 'function' ? memView() : {};
  const tot = Number(mv.totalMB || 0), avail = Number(mv.availMB || 0);
  const ramPct = tot > 0 ? Math.round(100 * (tot - avail) / tot) : null;
  const ramTxt = tot > 0 ? ((tot - avail) / 1024).toFixed(1).replace('.', ',') + ' / ' + Math.round(tot / 1024) + ' Go' : '';
  const cpus = Math.max(1, os.cpus().length);
  const load1 = Number((os.loadavg()[0] || 0).toFixed(2));
  const cpuPct = Math.min(100, Math.round((load1 / cpus) * 100));
  let diskPct = null;
  try {
    const r = await fleetExec('df', ['-P', '/'], { timeoutMs: 2500 });
    const m = r.out.split('\n')[1] && r.out.split('\n')[1].match(/\s(\d+)%\s/);
    if (m) diskPct = Number(m[1]);
  } catch (e) { }
  const ioNote = mv.ioD >= 2 && mv.ioPct >= 25 ? ('I/O ' + mv.ioPct + '% (' + mv.ioD + 'D)') : (mv.ioPct != null ? 'I/O ' + mv.ioPct + '%' : '');
  return {
    id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'home',
    ok: true, level: fleetLevel(true, cpuPct, ramPct, diskPct, 0),
    cpuPct, ramPct, ramTxt, diskPct,
    load: String(load1), uptime: fleetFmtUptime(os.uptime()),
    latencyMs: Date.now() - t0, note: ioNote,
  };
}

const SSH_PROBE_CMD = [
  "awk '/MemTotal/{t=$2}/MemAvailable/{a=$2}END{if(t>0)printf \"M=%d/%d\\n\",(t-a)/1024,t/1024}' /proc/meminfo",
  "df -P / | awk 'NR==2{gsub(/%/,\"\",$5);printf \"D=%s\\n\",$5}'",
  "awk '{printf \"L=%s\\n\",$1}' /proc/loadavg",
  "nproc | awk '{printf \"C=%s\\n\",$1}'",
  "awk '{printf \"U=%d\\n\",$1}' /proc/uptime",
  "(docker ps -q 2>/dev/null || sudo -n docker ps -q 2>/dev/null) | wc -l | awk '{printf \"K=%s\\n\",$1}'",
].join('; ');

async function fleetProbeSsh(spec) {
  const args = ['-n', '-o', 'ConnectTimeout=4', '-o', 'StrictHostKeyChecking=no'];
  const env = Object.assign({}, process.env);
  if (spec.askpass) {
    env.DISPLAY = ':0';
    env.SSH_ASKPASS = spec.askpass;
    env.SSH_ASKPASS_REQUIRE = 'force';
  } else {
    args.push('-o', 'BatchMode=yes');
  }
  if (spec.key) args.push('-i', spec.key);
  if (spec.port) args.push('-p', String(spec.port));
  args.push(spec.host, SSH_PROBE_CMD);
  const r = await fleetExec('ssh', args, { env, timeoutMs: 6500 });
  if (!r.ok) {
    return {
      id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod',
      ok: false, level: 'err', latencyMs: r.ms,
      note: (r.err || 'injoignable').trim().split('\n')[0].slice(0, 70),
    };
  }
  const kv = {};
  for (const line of r.out.split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  let ramPct = null, ramTxt = '';
  if (kv.M && kv.M.includes('/')) {
    const [u, t] = kv.M.split('/').map(Number);
    if (t > 0) {
      ramPct = Math.max(0, Math.min(100, Math.round((u / t) * 100)));
      ramTxt = (u / 1024).toFixed(1).replace('.', ',') + ' / ' + (t / 1024).toFixed(t < 2048 ? 1 : 0).replace('.', ',') + ' Go';
    }
  }
  const diskPct = kv.D ? Number(kv.D) : null;
  const load1 = kv.L ? Number(kv.L) : null;
  const cores = Math.max(1, Number(kv.C) || 1);
  const cpuPct = load1 != null ? Math.min(100, Math.round((load1 / cores) * 100)) : null;
  const containers = kv.K ? Number(kv.K) : 0;
  return {
    id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod',
    ok: true, level: fleetLevel(true, cpuPct, ramPct, diskPct, 0),
    cpuPct, ramPct, ramTxt, diskPct,
    load: load1 != null ? load1.toFixed(1) : '',
    uptime: kv.U ? fleetFmtUptime(Number(kv.U)) : '',
    containers, latencyMs: r.ms,
    note: containers > 0 ? (containers + ' conteneur' + (containers > 1 ? 's' : '')) : '',
  };
}

async function fleetQueryMysqlHealth() {
  const cfgPath = String(CONFIG.fleetDbConfig || '');
  if (!cfgPath || !fs.existsSync(cfgPath)) return { ok: false, error: 'config DB absente' };
  const phpCode = `
    require_once ${JSON.stringify(cfgPath)};
    $t0 = microtime(true);
    try {
      $pdo = new PDO('mysql:host='.DB_HOST.';port='.DB_PORT.';dbname=LOGS;charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_TIMEOUT => 3, PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
      $ms = (int)round((microtime(true) - $t0) * 1000);
      $rows = $pdo->query("SELECT h.server_name, h.calls_ast1, h.calls_ast2, h.cpu_load_1_min, h.ram_usage, h.ram_total, h.disk_usage_percentage, TIMESTAMPDIFF(SECOND, h.date, NOW()) AS age_sec FROM LOGS.SERVERS_HEALTH h INNER JOIN (SELECT server_name, MAX(id) AS mid FROM LOGS.SERVERS_HEALTH WHERE date >= NOW() - INTERVAL 1 DAY GROUP BY server_name) m ON h.id = m.mid")->fetchAll(PDO::FETCH_ASSOC);
      $st = [];
      foreach ($pdo->query("SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Uptime','Max_used_connections')") as $r) $st[$r[0]] = (int)$r[1];
      echo json_encode(['ok' => true, 'ms' => $ms, 'db' => $st, 'rows' => $rows]);
    } catch (Throwable $e) {
      echo json_encode(['ok' => false, 'error' => substr($e->getMessage(), 0, 120)]);
    }
  `;
  const r = await fleetExec('php', ['-r', phpCode], { timeoutMs: 6000 });
  if (!r.ok || !r.out.trim()) return { ok: false, error: r.err || 'php/mysql indisponible' };
  try { return JSON.parse(r.out.trim()); } catch (e) { return { ok: false, error: 'json invalide' }; }
}

async function fleetView(fresh) {
  const specs = Array.isArray(CONFIG.fleet) ? CONFIG.fleet : [];
  if (!specs.length) return { ok: true, at: Date.now(), summary: { up: 0, total: 0, warn: 0, down: 0, calls: 0 }, servers: [] };
  if (!fresh && fleetCache.data && Date.now() - fleetCache.at < 45000) return fleetCache.data;
  if (fleetBusy) return fleetBusy;
  fleetBusy = (async () => {
    const needMysql = specs.some(s => s.type === 'mysql-health' || s.type === 'mysql-db');
    const mysqlPromise = needMysql ? fleetQueryMysqlHealth() : Promise.resolve(null);
    const probes = specs.map(async spec => {
      if (spec.type === 'local') return fleetProbeLocal(spec);
      if (spec.type === 'ssh') return fleetProbeSsh(spec);
      const mq = await mysqlPromise;
      if (spec.type === 'mysql-db') {
        if (!mq || !mq.ok) {
          return { id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod', ok: false, level: 'err', note: (mq && mq.error) || 'MySQL injoignable' };
        }
        const th = Number(mq.db && mq.db.Threads_connected || 0);
        const up = Number(mq.db && mq.db.Uptime || 0);
        return {
          id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod',
          ok: true, level: mq.ms > 400 ? 'warn' : 'ok',
          latencyMs: mq.ms, uptime: fleetFmtUptime(up),
          note: th + ' connexions actives · ' + mq.ms + ' ms',
        };
      }
      if (spec.type === 'mysql-health') {
        if (!mq || !mq.ok) {
          return { id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod', ok: false, level: 'err', note: 'base indisponible' };
        }
        const pref = String(spec.prefix || '').toUpperCase();
        const row = (mq.rows || []).find(x => String(x.server_name || '').toUpperCase().startsWith(pref));
        if (!row) {
          return { id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod', ok: false, level: 'err', note: 'aucun heartbeat (24 h)' };
        }
        const age = Math.max(0, Number(row.age_sec) || 0);
        const alive = age <= 420;
        const cIn = Number(row.calls_ast2) || 0, cOut = Number(row.calls_ast1) || 0;
        const cpuPct = row.cpu_load_1_min != null ? Math.min(100, Math.round(Number(row.cpu_load_1_min))) : null;
        const rUsed = Number(row.ram_usage) || 0, rTot = Number(row.ram_total) || 0;
        const ramPct = rTot > 0 ? Math.min(100, Math.round((rUsed / rTot) * 100)) : null;
        const ramTxt = rTot > 0 ? rUsed.toFixed(1).replace('.', ',') + ' / ' + rTot.toFixed(1).replace('.', ',') + ' Go' : '';
        const diskPct = row.disk_usage_percentage != null ? Math.round(Number(row.disk_usage_percentage)) : null;
        const ageTxt = age < 60 ? (age + ' s') : (Math.floor(age / 60) + ' min');
        return {
          id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod',
          ok: alive, level: fleetLevel(alive, cpuPct, ramPct, diskPct, age),
          cpuPct, ramPct, ramTxt, diskPct,
          calls: cIn + cOut, callsIn: cIn, callsOut: cOut,
          note: alive ? ('vu il y a ' + ageTxt) : ('hors ligne depuis ' + ageTxt),
        };
      }
      return { id: spec.id, name: spec.name, role: spec.role || '', group: spec.group || 'prod', ok: false, level: 'err', note: 'type inconnu' };
    });
    const servers = await Promise.all(probes);
    const core = servers.filter(s => s.group !== 'clients');
    const summary = {
      up: core.filter(s => s.ok).length,
      total: core.length,
      warn: core.filter(s => s.level === 'warn').length,
      down: core.filter(s => !s.ok || s.level === 'err').length,
      calls: servers.reduce((a, s) => a + (Number(s.calls) || 0), 0),
    };
    const data = { ok: true, at: Date.now(), summary, servers };
    fleetCache = { at: Date.now(), data };
    return data;
  })();
  try { return await fleetBusy; } finally { fleetBusy = null; }
}
