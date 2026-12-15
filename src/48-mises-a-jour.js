'use strict';
// ---------- Centre de mises a jour & outils CLI (KloniDesk, Claude Code, Codex, Antigravity / agy) ----------
// Detecte ce qui est installe, ce qui manque et ce qui a une mise a jour disponible ; permet de tout mettre a jour
// ou d'installer un outil manquant en un clic (Windows + Linux + macOS), sans jamais toucher a un depot sale.
// Routes : GET /api/updates[?fresh=1], POST /api/updates { target: klonidesk|claude|codex|agy|all, action?: install|update }.
const UPD_AGY_MANIFEST_BASE = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/';
const UPD_TTL = 5 * 60000;
let updCache = null, updCacheAt = 0, updInflight = null;
const updBusy = new Set();
const updJobs = new Map();

function updVer(out) { const m = String(out || '').match(/(\d+\.\d+\.\d+)/); return m ? m[1] : ''; }
function updCmp(a, b) {
  if (!a || !b) return 0;
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
function updExec(cmd, args, opts) {
  return new Promise(resolve => {
    const o = Object.assign({ windowsHide: true, timeout: 60000, maxBuffer: 8 * 1048576, encoding: 'utf8' }, opts || {});
    require('child_process').execFile(cmd, args || [], o, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0), out: String(stdout || ''), err: String(stderr || ''), msg: err ? err.message : '' });
    });
  });
}
function updFetchJson(url, timeoutMs) {
  return new Promise(resolve => {
    const r = require('https').get(url, { timeout: timeoutMs || 15000, headers: { Accept: 'application/json', 'User-Agent': 'KloniDesk' } }, res => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return updFetchJson(res.headers.location, timeoutMs).then(resolve);
      }
      if (res.statusCode !== 200) { res.resume(); return resolve(null); }
      let d = ''; res.setEncoding('utf8');
      res.on('data', c => { d += c; if (d.length > 4e6) r.destroy(); });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
    });
    r.on('timeout', () => { r.destroy(); resolve(null); });
    r.on('error', () => resolve(null));
  });
}
function updDownloadBuf(url, timeoutMs, redirects) {
  return new Promise((resolve, reject) => {
    if ((redirects || 0) > 5) return reject(new Error('trop de redirections'));
    const r = require('https').get(url, { timeout: timeoutMs || 180000, headers: { 'User-Agent': 'KloniDesk' } }, res => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return updDownloadBuf(res.headers.location, timeoutMs, (redirects || 0) + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const chunks = []; let total = 0;
      res.on('data', c => { total += c.length; if (total > 300 * 1048576) { r.destroy(); return reject(new Error('fichier trop gros')); } chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    r.on('timeout', () => { r.destroy(); reject(new Error('delai depasse')); });
    r.on('error', reject);
  });
}
function updDownloadFile(url, dstPath, timeoutMs, redirects) {
  return new Promise((resolve, reject) => {
    if ((redirects || 0) > 6) return reject(new Error('trop de redirections'));
    const r = require('https').get(url, { timeout: timeoutMs || 5 * 60000, headers: { 'User-Agent': 'KloniDesk' } }, res => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return updDownloadFile(res.headers.location, dstPath, timeoutMs, (redirects || 0) + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const ws = fs.createWriteStream(dstPath);
      res.pipe(ws);
      ws.on('finish', () => ws.close(() => resolve(dstPath)));
      ws.on('error', err => { try { fs.unlinkSync(dstPath); } catch (e) { /* tmp */ } reject(err); });
      res.on('error', err => { try { ws.destroy(); fs.unlinkSync(dstPath); } catch (e) { /* tmp */ } reject(err); });
    });
    r.on('timeout', () => { r.destroy(); reject(new Error('délai dépassé')); });
    r.on('error', reject);
  });
}
async function updInstallOpencodeWin() {
  const rel = await updFetchJson('https://api.github.com/repos/anomalyco/opencode/releases/latest', 20000);
  const assets = rel && Array.isArray(rel.assets) ? rel.assets : [];
  const want = process.arch === 'arm64' ? 'opencode-windows-arm64.zip' : 'opencode-windows-x64.zip';
  const asset = assets.find(a => a && a.name === want) || assets.find(a => a && /^opencode-windows-x64\.zip$/i.test(a.name));
  if (!asset || !asset.browser_download_url) return { ok: false, error: 'Archive Windows OpenCode introuvable sur GitHub (' + want + ').' };
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-oc-'));
  try {
    const zipPath = path.join(tmpDir, 'opencode.zip');
    const extDir = path.join(tmpDir, 'out');
    fs.mkdirSync(extDir, { recursive: true });
    await updDownloadFile(asset.browser_download_url, zipPath, 8 * 60000);
    const ps = 'Expand-Archive -LiteralPath \'' + zipPath.replace(/'/g, "''") + '\' -DestinationPath \'' + extDir.replace(/'/g, "''") + '\' -Force';
    const ex = await updExec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { timeout: 3 * 60000 });
    if (!ex.ok) return { ok: false, error: 'Extraction ZIP OpenCode échouée : ' + (ex.err || ex.out || ex.msg).trim().slice(-200) };
    const findExe = dir => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { const r = findExe(p); if (r) return r; }
        else if (/^opencode\.exe$/i.test(e.name)) return p;
      }
      return null;
    };
    const found = findExe(extDir);
    if (!found) return { ok: false, error: 'opencode.exe introuvable dans ' + want + '.' };
    const binDir = path.join(HOME, '.opencode', 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const dst = path.join(binDir, 'opencode.exe');
    const tmp = path.join(binDir, 'opencode.new.' + process.pid + '.exe');
    fs.copyFileSync(found, tmp);
    try { fs.renameSync(tmp, dst); } catch (e) {
      try { fs.copyFileSync(tmp, dst); fs.unlinkSync(tmp); } catch (e2) { try { fs.unlinkSync(tmp); } catch (x) { /* tmp */ } return { ok: false, error: 'Impossible de remplacer opencode.exe (fermer les sessions OpenCode en cours ?) : ' + e2.message }; }
    }
    return { ok: true, version: updVer(rel.tag_name), path: dst };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  }
}
function updAgyPlatform() {
  const p = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux';
  const a = process.arch === 'arm64' ? 'arm64' : 'amd64';
  return p + '_' + a;
}
function updNpmCmd(args, timeoutMs) {
  if (IS_WIN) return updExec(process.env.COMSPEC || 'cmd.exe', ['/d', '/s', '/c', 'npm ' + args.join(' ')], { timeout: timeoutMs || 5 * 60000 });
  return updExec('npm', args, { timeout: timeoutMs || 5 * 60000 });
}
function updRefreshBins() {
  try { CLAUDE = findClaude(); } catch (e) { /* garde */ }
  try { CODEX = findCodex(); } catch (e) { /* garde */ }
  try { AGY = findAgy(); } catch (e) { /* garde */ }
  try { if (typeof ocRefreshBin === 'function') ocRefreshBin(); else if (typeof findOpencode === 'function') OC = findOpencode(); } catch (e) { /* garde */ }
}

// ---- 1. Etat et mise a jour de KloniDesk (git ff-only sur le depot courant) ----
async function updKloniStatus(doFetch) {
  const repo = __dirname;
  const git = a => updExec('git', ['-C', repo].concat(a), { timeout: 30000, env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) });
  const frozen = /[\\/]SOFTWARES[\\/]KloniDesk$/i.test(repo);
  const inGit = await git(['rev-parse', '--is-inside-work-tree']);
  if (!inGit.ok || inGit.out.trim() !== 'true') {
    return { repo, frozen, isGit: false, branch: '', head: '', headDate: '', origin: '', behind: 0, ahead: 0, dirty: 0, serverPending: SERVER_VER !== serverVer(), canUpdate: false, busy: updBusy.has('klonidesk'), note: 'Ce dossier n’est pas un dépôt git.' };
  }
  const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
  let fetchErr = '';
  if (doFetch && branch) {
    const f = await git(['fetch', '-q', 'origin', branch]);
    if (!f.ok) fetchErr = (f.err || f.msg || 'fetch impossible').trim().split('\n')[0];
  }
  const head = (await git(['rev-parse', '--short', 'HEAD'])).out.trim();
  const headDate = (await git(['log', '-1', '--format=%cd', '--date=format:%d/%m %H:%M'])).out.trim();
  const origin = branch ? (await git(['rev-parse', '--short', 'origin/' + branch])).out.trim() : '';
  const lr = origin ? (await git(['rev-list', '--left-right', '--count', 'HEAD...origin/' + branch])).out.trim().split(/\s+/) : ['0', '0'];
  const ahead = Number(lr[0]) || 0, behind = Number(lr[1]) || 0;
  const st = (await git(['status', '--porcelain', '--untracked-files=no'])).out.trim();
  const dirty = st ? st.split('\n').length : 0;
  const serverPending = SERVER_VER !== serverVer();
  let note = '';
  if (frozen) note = 'Tourne depuis l’ancien dossier gelé SOFTWARES/KloniDesk : basculer vers le dépôt KLONIDESK.';
  else if (fetchErr) note = 'Vérification distante impossible : ' + fetchErr;
  else if (dirty > 0 && behind > 0) note = dirty + ' fichier(s) modifié(s) localement : mise à jour prudente (git merge --ff-only).';
  else if (ahead > 0 && behind > 0) note = 'Branche divergée (' + ahead + ' local / ' + behind + ' distant) : fusion manuelle nécessaire.';
  return {
    repo, frozen, isGit: true, branch, head, headDate, origin, behind, ahead, dirty,
    serverPending, canUpdate: !frozen && branch === 'main',
    busy: updBusy.has('klonidesk'), note
  };
}

async function updKloniRun() {
  if (updBusy.has('klonidesk')) return { ok: false, error: 'Mise à jour de KloniDesk déjà en cours.' };
  updBusy.add('klonidesk');
  try {
    const repo = __dirname;
    const git = a => updExec('git', ['-C', repo].concat(a), { timeout: 60000, env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) });
    const frozen = /[\\/]SOFTWARES[\\/]KloniDesk$/i.test(repo);
    if (frozen) return { ok: false, error: 'Ce KloniDesk tourne depuis l’ancien dossier gelé (SOFTWARES/KloniDesk). Il faut lancer celui de KLONIDESK.' };
    const br = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
    if (br !== 'main') return { ok: false, error: 'Branche actuelle « ' + (br || '?') + ' » (attendu : main). Rien touché.' };
    const f = await git(['fetch', '-q', 'origin', 'main']);
    if (!f.ok) return { ok: false, error: 'Impossible de contacter GitHub : ' + (f.err || f.msg).trim().slice(0, 180) };
    const oldH = (await git(['rev-parse', 'HEAD'])).out.trim();
    const newH = (await git(['rev-parse', 'origin/main'])).out.trim();
    if (!oldH || !newH) return { ok: false, error: 'Révision git illisible.' };
    if (oldH === newH) {
      // Meme commit sur disque, mais le processus tourne peut-etre encore sur l'ancien code serveur
      if (SERVER_VER !== serverVer()) {
        updCacheAt = 0;
        return { ok: true, updated: true, from: oldH.slice(0, 7), to: newH.slice(0, 7), restart: true, pageOnly: false, message: 'Nouveau code déjà sur disque : relance du serveur nécessaire.' };
      }
      updCacheAt = 0;
      return { ok: true, updated: false, from: oldH.slice(0, 7), to: newH.slice(0, 7), restart: false, pageOnly: false, message: 'KloniDesk est déjà à jour (' + oldH.slice(0, 7) + ').' };
    }
    const mg = await git(['merge', '-q', '--ff-only', 'origin/main']);
    if (!mg.ok) {
      return { ok: false, error: 'Avance rapide refusée (modifications locales ou commits non publiés) : ' + (mg.err || mg.msg).trim().slice(0, 180) };
    }
    const chg = (await git(['diff', '--name-only', oldH, newH, '--', 'kloni.js', 'src', 'tools', 'server'])).out.trim();
    const needRestart = !!chg || SERVER_VER !== serverVer();
    log('maj klonidesk', oldH.slice(0, 7), '->', newH.slice(0, 7), needRestart ? '(relance serveur)' : '(page seule)');
    updCacheAt = 0;
    return {
      ok: true, updated: true, from: oldH.slice(0, 7), to: newH.slice(0, 7),
      restart: needRestart, pageOnly: !needRestart,
      message: 'KloniDesk mis à jour : ' + oldH.slice(0, 7) + ' -> ' + newH.slice(0, 7) + (needRestart ? ' (relance du serveur…)' : ' (rechargement de la page…)')
    };
  } finally {
    updBusy.delete('klonidesk');
  }
}

// ---- 2. Detection des 3 outils CLI (Claude Code, Codex, Antigravity / agy) ----
async function updDetectClaude(fetchLatest) {
  const bin = findClaude();
  const hasFile = bin && bin !== 'claude' && fs.existsSync(bin);
  const vRes = await updExec(bin || 'claude', ['--version'], { timeout: 15000 });
  const current = vRes.ok ? updVer(vRes.out + '\n' + vRes.err) : '';
  const installed = !!(hasFile || current);
  const native = installed && /[\\/]\.local[\\/]bin[\\/]claude(\.exe)?$/i.test(bin || '');
  const isNpm = installed && /node_modules[\\/]@anthropic-ai[\\/]claude-code/i.test(bin || '');
  const method = !installed ? 'absent' : native ? 'natif' : isNpm ? 'npm' : 'autre';
  let latest = CCU && CCU.latest ? CCU.latest : '';
  if (fetchLatest || !latest) {
    const j = await updFetchJson('https://registry.npmjs.org/@anthropic-ai/claude-code/latest', 12000);
    if (j && j.version) latest = updVer(j.version) || latest;
  }
  const outdated = !!(installed && current && latest && updCmp(latest, current) > 0);
  let note = '';
  if (!installed) note = 'Requis pour lancer des sessions Claude (Opus, Sonnet, Haiku).';
  else if (CCU && CCU.bad && latest && CCU.bad.includes(latest)) note = 'Version ' + latest + ' refusée par l’essai auto : cliquer pour réessayer.';
  else if (CCU && CCU.note && outdated) note = CCU.note;
  return {
    id: 'claude', name: 'Claude Code', desc: 'Sessions Claude (Opus, Sonnet, Haiku)',
    installed, path: installed ? bin : '', method, current, latest, outdated,
    canInstall: !installed, canUpdate: installed && (native || isNpm),
    busy: updBusy.has('claude') || (typeof ccuBusy !== 'undefined' && ccuBusy), note
  };
}

async function updDetectCodex(fetchLatest) {
  const cmd = findCodex();
  let installed = false, current = '', binPath = '';
  if (cmd && cmd.length) {
    binPath = cmd[cmd.length - 1];
    const vRes = await updExec(cmd[0], cmd.slice(1).concat(['--version']), { timeout: 15000 });
    current = vRes.ok ? updVer(vRes.out + '\n' + vRes.err) : '';
    installed = !!(fs.existsSync(binPath) || current);
  }
  let latest = '';
  if (fetchLatest || !updCache) {
    const j = await updFetchJson('https://registry.npmjs.org/@openai/codex/latest', 12000);
    if (j && j.version) latest = updVer(j.version);
  } else {
    const prev = (updCache.tools || []).find(t => t.id === 'codex');
    if (prev) latest = prev.latest || '';
  }
  const outdated = !!(installed && current && latest && updCmp(latest, current) > 0);
  // Plusieurs copies de codex (ex. ~/.local/bin ET /usr/local/bin) : celle lancee par KloniDesk est la 1re ; une copie plus ancienne ailleurs = piege deja paye (13/12)
  let others = [];
  if (!IS_WIN && installed) {
    const cands = [path.join(HOME, '.local', 'bin', 'codex'), '/usr/local/bin/codex', '/usr/bin/codex'].filter(p => p !== binPath && fs.existsSync(p));
    others = (await Promise.all(cands.map(async p => { const r = await updExec(p, ['--version'], { timeout: 10000 }); return { path: p, version: r.ok ? updVer(r.out + '\n' + r.err) : '' }; }))).filter(o => o.version && o.version !== current);
  }
  return {
    id: 'codex', name: 'Codex CLI', desc: 'Sessions OpenAI / ChatGPT (Astra, Sol, Terra)',
    installed, path: binPath, method: installed ? 'npm' : 'absent', current, latest, outdated,
    canInstall: !installed, canUpdate: installed,
    busy: updBusy.has('codex'),
    note: installed ? (others.length ? 'Autre copie en ' + others.map(o => o.version + ' (' + o.path + ')').join(', ') + ' : KloniDesk lance celle-ci.' : '') : 'Requis pour ajouter un compte ChatGPT et lancer Codex.'
  };
}

async function updDetectAgy(fetchLatest) {
  const bin = findAgy();
  let installed = false, current = '';
  if (bin && fs.existsSync(bin)) {
    installed = true;
    const vRes = await updExec(bin, ['--version'], { timeout: 15000 });
    if (vRes.ok) current = updVer(vRes.out + '\n' + vRes.err);
  }
  let latest = '';
  if (fetchLatest || !updCache) {
    const m = await updFetchJson(UPD_AGY_MANIFEST_BASE + updAgyPlatform() + '.json', 12000);
    if (m && m.version) latest = updVer(m.version);
  } else {
    const prev = (updCache.tools || []).find(t => t.id === 'agy');
    if (prev) latest = prev.latest || '';
  }
  const outdated = !!(installed && current && latest && updCmp(latest, current) > 0);
  return {
    id: 'agy', name: 'Antigravity CLI (Google)', desc: 'Comptes Google, Gemini Neon / Hydrogen et Claude via Google',
    installed, path: bin || '', method: installed ? 'natif' : 'absent', current, latest, outdated,
    canInstall: !installed, canUpdate: installed,
    busy: updBusy.has('agy'),
    note: installed ? '' : 'Requis pour voir le bouton « Google · Gemini » dans Comptes.'
  };
}

async function updDetectOpencode(fetchLatest) {
  const bin = typeof ocRefreshBin === 'function' ? ocRefreshBin() : (typeof findOpencode === 'function' ? findOpencode() : null);
  let installed = false, current = '';
  if (bin && fs.existsSync(bin)) {
    installed = true;
    const sp = typeof ocExecSpec === 'function' ? ocExecSpec(bin, ['--version']) : { cmd: bin, args: ['--version'], opts: {} };
    const vRes = await updExec(sp.cmd, sp.args, Object.assign({ timeout: 15000 }, sp.opts));
    if (vRes.ok) current = updVer(vRes.out + '\n' + vRes.err);
  }
  const isNpm = !!(bin && /[\\/]npm[\\/]/i.test(bin));
  let latest = '';
  if (fetchLatest || !updCache) {
    const j = await updFetchJson('https://api.github.com/repos/anomalyco/opencode/releases/latest', 12000);
    if (j && j.tag_name) latest = updVer(j.tag_name);
  }
  if (!latest) { const prev = updCache && (updCache.tools || []).find(t => t.id === 'opencode'); if (prev) latest = prev.latest || ''; }
  const outdated = !!(installed && current && latest && updCmp(latest, current) > 0);
  return {
    id: 'opencode', name: 'OpenCode', desc: 'Google AI Ultra, DeepSeek, MiMo et modèles gratuits',
    installed, path: bin || '', method: installed ? (isNpm ? 'npm' : 'natif') : 'absent', current, latest, outdated,
    canInstall: !installed, canUpdate: installed,
    busy: updBusy.has('opencode'),
    note: installed ? (isNpm && outdated ? 'Copie npm 1.x ancienne : Mettre à jour installe le binaire natif v2+.' : '') : 'Requis pour la colonne OpenCode (quota Google AI Ultra séparé, modèles gratuits).'
  };
}

async function updView(fresh) {
  const now = Date.now();
  if (!fresh && updCache && now - updCacheAt >= UPD_TTL && !updInflight) updView(true).catch(() => {}); // perime : on rend le cache TOUT DE SUITE, la mesure se refait en fond
  if (!fresh && updCache) {
    // Mettre a jour les drapeaux busy / serverPending en direct sans refaire le reseau
    const kl = Object.assign({}, updCache.klonidesk, { busy: updBusy.has('klonidesk'), serverPending: SERVER_VER !== serverVer() });
    const tools = updCache.tools.map(t => Object.assign({}, t, { busy: updBusy.has(t.id) || (t.id === 'claude' && typeof ccuBusy !== 'undefined' && ccuBusy) }));
    return { at: updCacheAt, busy: updBusy.size > 0, klonidesk: kl, tools, models: updCache.models || null };
  }
  if (updInflight) return updInflight;
  updInflight = (async () => {
    try {
      const [klonidesk, claude, codex, agy, opencode, models] = await Promise.all([
        updKloniStatus(!!fresh || !updCache),
        updDetectClaude(true),
        updDetectCodex(true),
        updDetectAgy(true),
        updDetectOpencode(true),
        typeof modelsStatusAndUpdate === 'function' ? modelsStatusAndUpdate(false).catch(() => null) : Promise.resolve(null)
      ]);
      updCache = { klonidesk, tools: [claude, codex, agy, opencode], models };
      updCacheAt = Date.now();
      return { at: updCacheAt, busy: updBusy.size > 0, klonidesk, tools: updCache.tools, models };
    } finally { updInflight = null; }
  })();
  return updInflight;
}

// ---- 3. Installation / mise a jour des outils CLI ----
async function updInstallAgyDirect() {
  const plat = updAgyPlatform();
  const man = await updFetchJson(UPD_AGY_MANIFEST_BASE + plat + '.json', 20000);
  if (!man || !man.url || !man.sha512) return { ok: false, error: 'Manifeste Antigravity illisible (' + plat + ').' };
  const buf = await updDownloadBuf(man.url, 3 * 60000);
  const hash = crypto.createHash('sha512').update(buf).digest('hex').toLowerCase();
  if (hash !== String(man.sha512).toLowerCase()) return { ok: false, error: 'Empreinte SHA-512 invalide pour Antigravity ' + man.version + ' : installation annulée.' };
  if (IS_WIN) {
    const dir = path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'agy', 'bin');
    fs.mkdirSync(dir, { recursive: true });
    const dst = path.join(dir, 'agy.exe');
    const tmp = path.join(dir, 'agy.new.' + process.pid + '.exe');
    fs.writeFileSync(tmp, buf);
    try { fs.renameSync(tmp, dst); } catch (e) {
      try { fs.copyFileSync(tmp, dst); fs.unlinkSync(tmp); } catch (e2) { try { fs.unlinkSync(tmp); } catch (x) { /* tmp */ } return { ok: false, error: 'Impossible de remplacer agy.exe (fermer les sessions Google en cours ?) : ' + e2.message }; }
    }
    await updExec(dst, ['install'], { timeout: 60000 });
    return { ok: true, version: updVer(man.version), path: dst };
  }
  // Linux / macOS : archive tar.gz officielle ou script install.sh
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-agy-'));
  try {
    const tgz = path.join(tmpDir, 'agy.tar.gz');
    fs.writeFileSync(tgz, buf);
    const ex = await updExec('tar', ['-xzf', tgz, '-C', tmpDir], { timeout: 60000 });
    if (!ex.ok) return { ok: false, error: 'Extraction archive agy échouée : ' + (ex.err || ex.msg).trim().slice(0, 160) };
    const findBin = dir => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { const r = findBin(p); if (r) return r; }
        else if (e.name === 'agy' || (/^cli_/.test(e.name) && !e.name.endsWith('.tar.gz'))) return p;
      }
      return null;
    };
    const found = findBin(tmpDir);
    if (!found) return { ok: false, error: 'Binaire agy introuvable dans l’archive.' };
    const binDir = path.join(HOME, '.local', 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const dst = path.join(binDir, 'agy');
    const tmp = path.join(binDir, '.agy.new.' + process.pid);
    fs.copyFileSync(found, tmp);
    fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, dst);
    await updExec(dst, ['install'], { timeout: 60000 });
    return { ok: true, version: updVer(man.version), path: dst };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  }
}

async function updToolRun(id, action) {
  if (updBusy.has(id)) return { ok: false, error: 'Action déjà en cours pour ' + id + '.' };
  updBusy.add(id);
  try {
    if (id === 'claude') {
      const before = await updDetectClaude(true);
      if (action === 'install' || !before.installed) {
        log('maj outils', 'installation Claude Code');
        const r = IS_WIN
          ? await updExec('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'], { timeout: 10 * 60000 })
          : await updExec('bash', ['-lc', 'curl -fsSL https://claude.ai/install.sh | bash'], { timeout: 10 * 60000 });
        updRefreshBins();
        const after = await updDetectClaude(true);
        updCacheAt = 0;
        if (after.installed) return { ok: true, from: before.current, to: after.current, installed: true, message: 'Claude Code installé (' + (after.current || 'OK') + ').' };
        return { ok: false, error: 'Installation Claude Code échouée : ' + (r.err || r.out || r.msg).trim().slice(-220) };
      }
      if (before.method === 'natif' && typeof claudeAutoUpdate === 'function') {
        const res = await claudeAutoUpdate(true);
        updRefreshBins();
        const after = await updDetectClaude(true);
        updCacheAt = 0;
        return { ok: res.ok !== false, from: before.current, to: after.current, installed: after.installed, message: res.note || ('Claude Code : ' + (after.current || '?')) };
      }
      if (before.method === 'npm') {
        const r = await updNpmCmd(['install', '-g', '@anthropic-ai/claude-code@latest'], 8 * 60000);
        updRefreshBins();
        const after = await updDetectClaude(true);
        updCacheAt = 0;
        if (!r.ok) return { ok: false, error: 'Mise à jour npm Claude Code échouée : ' + (r.err || r.msg).trim().slice(-220) };
        return { ok: true, from: before.current, to: after.current, installed: after.installed, message: 'Claude Code mis à jour (' + (before.current || '?') + ' -> ' + (after.current || '?') + ').' };
      }
      return { ok: false, error: 'Installation Claude Code non gérée automatiquement (' + before.path + ').' };
    }

    if (id === 'codex') {
      const before = await updDetectCodex(true);
      log('maj outils', (before.installed ? 'mise a jour' : 'installation') + ' Codex CLI');
      const localPrefix = path.join(HOME, '.local');
      const preferLocal = !IS_WIN && before.path && before.path.startsWith(localPrefix + path.sep);
      let r = preferLocal
        ? await updNpmCmd(['install', '-g', '--prefix', localPrefix, '@openai/codex@latest'], 8 * 60000)
        : await updNpmCmd(['install', '-g', '@openai/codex@latest'], 8 * 60000);
      if (!r.ok && !IS_WIN && !preferLocal && /EACCES|EPERM|permission denied/i.test(r.err + '\n' + r.out + '\n' + r.msg)) {
        log('maj outils', 'Codex CLI : /usr/local non inscriptible, repli --prefix ' + localPrefix);
        try { fs.mkdirSync(path.join(localPrefix, 'bin'), { recursive: true }); } catch (e) { /* deja */ }
        r = await updNpmCmd(['install', '-g', '--prefix', localPrefix, '@openai/codex@latest'], 8 * 60000);
      }
      updRefreshBins();
      const after = await updDetectCodex(true);
      updCacheAt = 0;
      if (!r.ok) {
        const err = (r.err || r.out || r.msg).trim();
        const perm = /EACCES|EPERM|permission denied/i.test(err) ? ' (droits administrateur requis pour npm -g sur cette machine)' : '';
        return { ok: false, error: 'Codex CLI : échec npm' + perm + ' — ' + err.slice(-200) };
      }
      if (!after.installed) return { ok: false, error: 'npm terminé mais binaire codex introuvable.' };
      const changed = before.current && after.current && before.current !== after.current;
      return {
        ok: true, from: before.current, to: after.current, installed: true,
        message: !before.installed ? 'Codex CLI installé (' + (after.current || 'OK') + ').' : changed ? 'Codex CLI mis à jour : ' + before.current + ' -> ' + after.current + '.' : 'Codex CLI déjà à jour (' + (after.current || '?') + ').'
      };
    }

    if (id === 'agy') {
      const before = await updDetectAgy(true);
      log('maj outils', (before.installed ? 'mise a jour' : 'installation') + ' Antigravity CLI');
      let errNote = '';
      if (before.installed && action !== 'install') {
        const r = await updExec(before.path, ['update'], { timeout: 5 * 60000 });
        if (!r.ok) errNote = (r.err || r.out || r.msg).trim().slice(-160);
        updRefreshBins();
        const mid = await updDetectAgy(true);
        if (r.ok && (!mid.outdated || (before.current && mid.current && mid.current !== before.current))) {
          updCacheAt = 0;
          return {
            ok: true, from: before.current, to: mid.current, installed: true,
            message: before.current !== mid.current ? 'Antigravity CLI mis à jour : ' + (before.current || '?') + ' -> ' + (mid.current || '?') + '.' : 'Antigravity CLI déjà à jour (' + (mid.current || '?') + ').'
          };
        }
      }
      // Installation directe ou repli si `agy update` a echoue (manifeste officiel + empreinte SHA-512)
      const inst = await updInstallAgyDirect();
      updRefreshBins();
      const after = await updDetectAgy(true);
      updCacheAt = 0;
      if (!inst.ok) return { ok: false, error: inst.error + (errNote ? ' (agy update : ' + errNote + ')' : '') };
      if (!after.installed) return { ok: false, error: 'Antigravity téléchargé mais binaire introuvable.' };
      return {
        ok: true, from: before.current, to: after.current || inst.version, installed: true,
        message: !before.installed ? 'Antigravity CLI installé (' + (after.current || inst.version) + ') : comptes Google activés !' : 'Antigravity CLI mis à jour : ' + (before.current || '?') + ' -> ' + (after.current || inst.version) + '.'
      };
    }

    if (id === 'opencode') {
      const before = await updDetectOpencode(true);
      log('maj outils', (before.installed ? 'mise a jour' : 'installation') + ' OpenCode');
      let r = { ok: false, error: '' };
      if (IS_WIN) {
        if (before.installed && before.method === 'natif' && action !== 'install') {
          const sp = typeof ocExecSpec === 'function' ? ocExecSpec(before.path, ['upgrade']) : { cmd: before.path, args: ['upgrade'], opts: {} };
          const rUp = await updExec(sp.cmd, sp.args, Object.assign({ timeout: 8 * 60000 }, sp.opts));
          if (rUp.ok) r = rUp;
        }
        if (!r.ok) r = await updInstallOpencodeWin();
      } else if (before.installed) {
        const sp = typeof ocExecSpec === 'function' ? ocExecSpec(before.path, ['upgrade']) : { cmd: before.path, args: ['upgrade'], opts: {} };
        r = await updExec(sp.cmd, sp.args, Object.assign({ timeout: 8 * 60000 }, sp.opts));
      } else {
        r = await updExec('bash', ['-c', 'curl -fsSL https://opencode.ai/install | bash'], { timeout: 8 * 60000 });
      }
      updRefreshBins();
      const after = await updDetectOpencode(true);
      updCacheAt = 0;
      if (!r.ok && !(after.current && before.current !== after.current)) return { ok: false, error: r.error || ('OpenCode : échec — ' + (r.err || r.out || r.msg).trim().slice(-200)) };
      if (!after.installed) return { ok: false, error: 'Installation terminée mais binaire opencode introuvable.' };
      const changed = before.current && after.current && before.current !== after.current;
      return { ok: true, from: before.current, to: after.current, installed: true, message: !before.installed ? 'OpenCode installé (' + after.current + ').' : changed ? 'OpenCode mis à jour : ' + before.current + ' -> ' + after.current + '.' : 'OpenCode déjà à jour (' + (after.current || '?') + ').' };
    }

    return { ok: false, error: 'Outil inconnu : ' + id };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    updBusy.delete(id);
  }
}

async function updAll() {
  if (updBusy.has('all')) return { ok: false, error: 'Mise à jour globale déjà en cours.' };
  updBusy.add('all');
  try {
    const st = await updView(true);
    const results = [];
    let restart = false, pageOnly = false;
    for (const t of st.tools) {
      if (t.installed && t.outdated && t.canUpdate) {
        const r = await updToolRun(t.id, 'update');
        results.push(Object.assign({ target: t.id, name: t.name }, r));
      }
    }
    if (st.models && st.models.outdated > 0 && typeof modelsStatusAndUpdate === 'function') {
      const m = await modelsStatusAndUpdate(true);
      const up = (m && m.updated) || [];
      results.push({ target: 'models', name: 'Modèles IA', ok: true, message: up.length ? up.join(', ') : 'À jour' });
    }
    if (st.klonidesk.canUpdate && (st.klonidesk.behind > 0 || st.klonidesk.serverPending)) {
      const r = await updKloniRun();
      results.push(Object.assign({ target: 'klonidesk', name: 'KloniDesk' }, r));
      if (r.ok && r.restart) restart = true;
      if (r.ok && r.pageOnly) pageOnly = true;
    }
    updCacheAt = 0;
    const ok = results.every(r => r.ok);
    const msg = !results.length ? 'Tout est déjà à jour.' : results.map(r => r.name + ' : ' + (r.message || r.error)).join(' · ');
    return { ok, results, restart, pageOnly, message: msg };
  } finally {
    updBusy.delete('all');
  }
}

// ---- 4. Execution asynchrone par tache (evite les delais WS 15 s / wsReq 30 s / Cloudflare 100 s sur npm install) ----
function updStartJob(target, action) {
  if (!['klonidesk', 'claude', 'codex', 'agy', 'opencode', 'models', 'all'].includes(target)) return { ok: false, status: 400, error: 'cible inconnue' };
  if (updBusy.has('all') || updBusy.has(target) || (target === 'all' && updBusy.size > 0)) {
    return { ok: false, status: 200, error: 'Une mise à jour est déjà en cours.' };
  }
  const act = action === 'install' ? 'install' : 'update';
  const id = crypto.randomBytes(8).toString('hex');
  const job = { id, target, action: act, status: 'running', startedAt: Date.now(), doneAt: 0, result: null };
  updJobs.set(id, job);
  if (updJobs.size > 20) { const first = updJobs.keys().next().value; if (first && first !== id) updJobs.delete(first); }
  (async () => {
    try {
      if (target === 'models') {
        updBusy.add('models');
        try {
          const m = typeof modelsStatusAndUpdate === 'function' ? await modelsStatusAndUpdate(true) : null;
          updCacheAt = 0;
          const up = (m && m.updated) || [];
          job.result = { ok: true, models: m, message: up.length ? 'Modèles vérifiés et mis à jour : ' + up.join(', ') + '.' : 'Tous les modèles sont déjà sur leur dernière version.' };
        } finally { updBusy.delete('models'); }
      } else {
        job.result = target === 'klonidesk' ? await updKloniRun()
          : target === 'all' ? await updAll()
          : await updToolRun(target, act);
      }
    } catch (e) {
      job.result = { ok: false, error: e.message };
    } finally {
      job.status = 'done';
      job.doneAt = Date.now();
    }
  })();
  return { ok: true, started: true, jobId: id };
}

function updJobView(id) {
  const j = updJobs.get(String(id || ''));
  if (!j) return { ok: false, error: 'tache inconnue' };
  return { ok: true, id: j.id, target: j.target, action: j.action, status: j.status, startedAt: j.startedAt, doneAt: j.doneAt, result: j.result };
}

// Prechauffage : le cache est pret quand la fenetre s'ouvre (plus de modale vide qui se remplit apres coup)
setTimeout(() => { updView(true).catch(() => {}); }, 8000).unref();
