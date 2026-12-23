// Test de bout en bout de KloniDesk : lance un serveur ISOLE (dossier de donnees et port a part),
// pilote de vraies sessions Claude (Haiku, petit dossier de travail) et verifie chaque fonction.
// Usage : node test/e2e.js [dossier_de_travail]   -- cout typique : quelques centimes au tarif API.
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
// 06/12/2026 (depot public) : KloniDesk peut etre un SOUS-dossier (SOFTWARES/KloniDesk) ou la RACINE de son depot : on demande a git.
const REPO_ROOT = (() => { try { return path.resolve(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8', windowsHide: true }).trim()); } catch (e) { return path.resolve(ROOT, '..'); } })();
const WORK = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-'));
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-'));
// Reglages du serveur de test : le verrou « toujours tout autoriser » (defaut OUI depuis le 16/11) est coupe, sinon
// les tests de demande d'accord et de changement de mode ne peuvent rien demander. Le verrou a son propre test.
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false }));
const PORT = 47000 + Math.floor(Math.random() * 900);
let TOKEN = '';
let server;
let totalCost = 0;
const results = [];

function req(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: Object.assign({ 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, headers) }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => d += c);
      res.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (e) { /* texte */ } resolve({ code: res.statusCode, body: j, text: d, headers: res.headers }); });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}
// Flux SSE d'une session : garde tous les evenements, permet d'attendre une condition.
function stream(p) {
  const evs = [];
  const waiters = [];
  const r = http.get({ host: '127.0.0.1', port: PORT, path: p + (p.includes('?') ? '&' : '?') + 't=' + TOKEN }, res => {
    let buf = ''; res.setEncoding('utf8');
    res.on('data', c => {
      buf += c; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        if (!chunk.startsWith('data: ')) continue;
        const ev = JSON.parse(chunk.slice(6)); evs.push(ev);
        for (const w of waiters.slice()) if (w.pred(ev, evs)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(ev); }
      }
    });
  });
  r.on('error', () => { /* flux ferme (close) ou serveur arrete */ });
  return {
    evs, close: () => r.destroy(),
    wait(pred, ms = 120000, label = '') {
      const found = evs.find(e => pred(e, evs));
      if (found) return Promise.resolve(found);
      return new Promise((resolve, reject) => {
        const w = { pred, resolve };
        waiters.push(w);
        setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) { waiters.splice(k, 1); reject(new Error('delai depasse : ' + label)); } }, ms);
      });
    },
  };
}
const isResult = (e) => e.type === 'result';
let resultsSeen = new WeakSet();
function nextResult(sse, label) {
  const n = sse.evs.filter(isResult).length;
  return sse.wait((e, all) => isResult(e) && all.filter(isResult).length > n, 180000, label).then(e => {
    const since = e.model_usage_since_last_result || {};
    for (const m of Object.values(since)) totalCost += Number(m.costUSD) || 0;
    return e;
  });
}
async function test(name, fn) {
  // E2E_ONLY=<motif> : ne lancer que les tests dont le nom correspond (PC charge : pas toute la suite)
  if (process.env.E2E_ONLY && !new RegExp(process.env.E2E_ONLY, 'i').test(name)) return;
  const t0 = Date.now();
  try { await fn(); results.push([true, name, Date.now() - t0]); console.log('OK   ' + name); }
  catch (e) { results.push([false, name, Date.now() - t0, e.message]); console.log('ECHEC ' + name + ' : ' + e.message); }
}
// PNG uni genere sans dependance (zlib + crc32)
function makePng(w, h, rgb) {
  const zlib = require('zlib');
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function assert(c, m) { if (!c) throw new Error(m); }
// Tous les processus (pid, ppid) : pour retrouver les descendants du serveur de test
function allPids() {
  try {
    if (process.platform !== 'win32') return execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).split('\n').map(l => l.trim().split(/\s+/)).filter(a => a.length === 2).map(a => ({ pid: Number(a[0]), ppid: Number(a[1]) }));
    const j = JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress'], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 24 }) || '[]');
    return (Array.isArray(j) ? j : [j]).map(x => ({ pid: x.ProcessId, ppid: x.ParentProcessId }));
  } catch (e) { return []; }
}
function claudePids() {
  if (process.platform !== 'win32') {
    // Linux (serveur) : meme forme que la version Windows, lue dans ps
    try {
      return execFileSync('ps', ['-eo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n')
        .map(l => l.trim().split(/\s+/)).filter(a => a[2] === 'claude')
        .map(a => ({ ProcessId: Number(a[0]), ParentProcessId: Number(a[1]) }));
    } catch (e) { return []; }
  }
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | Select-Object ProcessId,ParentProcessId | ConvertTo-Json"], { encoding: 'utf8', windowsHide: true });
    const j = JSON.parse(out || '[]'); return (Array.isArray(j) ? j : [j]).filter(Boolean);
  } catch (e) { return []; }
}

// Faux « tokeninfo » de Google pour l'appli Android : un jeton accepte, un jeton d'une autre appli (mauvaise audience)
const fakeGoogle = http.createServer((q, r) => {
  const t = new URL(q.url, 'http://x').searchParams.get('id_token');
  const base = { iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email_verified: 'true' };
  const body = t === 'bon.jeton.google' ? Object.assign(base, { aud: 'aud-test', email: 'proprio@example.com' })
    : t === 'autre.appli.google' ? Object.assign(base, { aud: 'aud-autre', email: 'proprio@example.com' })
    : t === 'intrus.compte.google' ? Object.assign(base, { aud: 'aud-test', email: 'intrus@example.com' }) : null;
  r.writeHead(body ? 200 : 400, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(body || { error: 'invalid_token' }));
});
(async () => {
  console.log('Dossier de travail : ' + WORK);
  await new Promise(ok => fakeGoogle.listen(0, '127.0.0.1', ok));
  fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify(Object.assign({ devRoot: path.dirname(REPO_ROOT), appGoogleAud: ['aud-test'], allowedEmails: ['proprio@example.com'], googleTokenInfo: 'http://127.0.0.1:' + fakeGoogle.address().port + '/tokeninfo' }, process.env.KLONIDESK_TEST_CLAUDE ? { claude: process.env.KLONIDESK_TEST_CLAUDE } : {}))); // 06/12 : KLONIDESK_TEST_CLAUDE=<binaire> essaie une version candidate de Claude Code
  server = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_CCU: '1', KLONIDESK_LOGIN_GATE: process.env.KLONIDESK_LOGIN_GATE || 'off' }), windowsHide: true });
  server.stderr.on('data', d => process.stderr.write('[serveur] ' + d));
  for (let i = 0; i < 50 && !TOKEN; i++) { await new Promise(r => setTimeout(r, 200)); try { TOKEN = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')).token; } catch (e) { /* pas encore */ } }
  assert(TOKEN, 'serveur non demarre');

  await test('securite : sans jeton / mauvais Host / mauvaise Origin = 403', async () => {
    const a = await req('GET', '/api/ping', null, { 'X-Kloni-Token': 'x' });
    const b = await req('GET', '/api/ping', null, { Host: 'evil.com:' + PORT });
    const c = await req('POST', '/api/new', {}, { Origin: 'http://evil.com' });
    const d = await req('GET', '/api/ping');
    assert(a.code === 403 && b.code === 403 && c.code === 403 && d.code === 200, [a.code, b.code, c.code, d.code].join(','));
  });

  await test('page (web/js) et serveur (src) decoupes : chaque fichier valide, aucun appel au chargement vers un fichier suivant', async () => {
    let out = '';
    try { for (const d of ['web/js', 'src']) out += execFileSync(process.execPath, [path.join(ROOT, 'tools', 'check-page.js'), path.join(ROOT, d)], { encoding: 'utf8' }); } catch (e) { out = String(e.stdout || e.message); throw new Error(out.trim().split('\n').slice(-3).join(' | ')); }
    assert((out.match(/page OK/g) || []).length === 2, out);
  });

  await test('appli Android : connexion Google verifiee (audience, compte), jeton d appareil, retrait', async () => {
    const noTok = { 'X-Kloni-Token': '' };
    const a = await req('POST', '/api/app/login', { idToken: 'autre.appli.google' }, noTok);
    const b = await req('POST', '/api/app/login', { idToken: 'intrus.compte.google' }, noTok);
    const c = await req('POST', '/api/app/login', { idToken: 'faux.jeton.google' }, noTok);
    assert(a.code === 401 && b.code === 403 && c.code === 401, 'refus attendus : ' + [a.code, b.code, c.code]);
    const ok = await req('POST', '/api/app/login', { idToken: 'bon.jeton.google', device: 'Telephone test' }, noTok);
    assert(ok.code === 200 && ok.body.token && ok.body.token.length >= 40, 'connexion : ' + ok.text);
    const app = { 'X-Kloni-Token': '', 'X-Kloni-App': ok.body.token };
    const p = await req('GET', '/api/ping', null, app), me = await req('GET', '/api/app/me', null, app);
    const bad = await req('GET', '/api/ping', null, { 'X-Kloni-Token': '', 'X-Kloni-App': 'x'.repeat(43) });
    assert(p.code === 200 && me.body.email === 'proprio@example.com' && bad.code === 401, 'acces appli : ' + [p.code, me.text, bad.code]);
    const devs = await req('GET', '/api/app/devices');
    assert(devs.body.length === 1 && !devs.body[0].hash, 'liste des appareils (sans empreinte) : ' + devs.text);
    const ev404 = await req('GET', '/api/app/events?id=inconnu', null, app);
    assert(ev404.code === 404, 'flux appli session inconnue : ' + ev404.code);
    await req('POST', '/api/app/devices', { op: 'revoke', id: devs.body[0].id });
    const after = await req('GET', '/api/ping', null, app);
    assert(after.code === 401 && JSON.parse(after.text).relogin, 'apres retrait : ' + after.code);
    const raw = fs.readFileSync(path.join(DATA, 'app-devices.json'), 'utf8');
    assert(!raw.includes(ok.body.token), 'le jeton en clair ne doit pas etre sur disque');
  });

  await test('notifications appli : Firebase (FCM v1) jeton signe, message data, jeton perime retire', async () => {
    const vm = require('vm');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-fcm-'));
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    fs.writeFileSync(path.join(dir, 'fcm-sa.json'), JSON.stringify({ project_id: 'proj-test', client_email: 'sa@proj-test.iam', token_uri: 'https://jeton.test/token', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
    const calls = [];
    const fetch = async (url, o) => {
      calls.push({ url, o });
      if (url === 'https://jeton.test/token') {
        const jwt = decodeURIComponent(String(o.body).split('assertion=')[1]).split('.');
        const okSig = crypto.verify('sha256', Buffer.from(jwt[0] + '.' + jwt[1]), publicKey, Buffer.from(jwt[2], 'base64url'));
        const claims = JSON.parse(Buffer.from(jwt[1], 'base64url'));
        if (!okSig || claims.iss !== 'sa@proj-test.iam' || !/firebase\.messaging/.test(claims.scope)) return { ok: false, status: 400, json: async () => ({ error: 'bad' }) };
        return { ok: true, status: 200, json: async () => ({ access_token: 'acces-123' }) };
      }
      const b = JSON.parse(o.body);
      if (b.message.token === 'perime') return { ok: false, status: 404, text: async () => '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}' };
      return { ok: true, status: 200, text: async () => '{}' };
    };
    const ctx = { require, Buffer, URL, crypto, fs, path, fetch, AbortSignal, DATA_DIR: dir, CONFIG: {}, log: () => {}, writeLater: (f, d) => fs.writeFileSync(f, d), appendLater: (f, d) => fs.appendFileSync(f, d), ALLOWED: [], PUBLIC_HOST: '', isChantierId: () => false };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '18-notifications.js'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'src', '19-appli-android.js'), 'utf8')
      + '\nappDevices.push({ id: "a", name: "bon", hash: "x" }, { id: "b", name: "vieux", hash: "y" }); this.devs = appDevices;', ctx);
    assert(ctx.appFcmSet(ctx.devs[0], 'jeton-fcm-valide:APA91b-abcdefghijkl') && ctx.appFcmSet(ctx.devs[1], 'perime-mais-assez-long-0123456789'), 'enregistrement des jetons');
    ctx.devs[1].fcm = 'perime';
    assert(!ctx.appFcmSet(ctx.devs[0], 'x y'), 'jeton mal forme refuse');
    const n = await ctx.fcmSend({ kind: 'wait', title: 'Session', body: 'Claude attend', id: 's1', ask: { reqId: 'r1', options: ['A', 'B'] } });
    const sends = calls.filter(c => c.url.includes('/messages:send'));
    assert(n === 1 && sends.length === 2, 'envois : ' + n + ' / ' + sends.length);
    assert(sends[0].url === 'https://fcm.googleapis.com/v1/projects/proj-test/messages:send' && sends[0].o.headers.Authorization === 'Bearer acces-123', 'adresse et jeton : ' + sends[0].url);
    const m = JSON.parse(sends[0].o.body).message;
    assert(m.android.priority === 'high' && !m.notification && m.data.kind === 'wait' && JSON.parse(m.data.ask).reqId === 'r1' && typeof m.data.id === 'string', 'message data : ' + JSON.stringify(m));
    assert(ctx.devs[1].fcm === null && ctx.fcmView().devices === 1 && ctx.fcmView().configured, 'jeton perime retire : ' + JSON.stringify(ctx.fcmView()));
    await ctx.fcmSend({ kind: 'done', title: 'S', body: 'fini', id: 's1' });
    assert(calls.filter(c => c.url === 'https://jeton.test/token').length === 1, 'jeton d acces reutilise (une seule demande)');
  });

  await test('appli Android : evenements bruts -> elements prets a afficher', async () => {
    const vm = require('vm');
    const ctx = { require, Buffer, URL, crypto, fs, path, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-app-')), CONFIG: {}, log: () => {}, writeLater: (f, d) => fs.writeFileSync(f, d), ALLOWED: [] };
    Object.assign(ctx, require(path.join(ROOT, 'web', 'js', '00-fin-de-tour.js'))); // finDeTour, goText, replyChoices : la regle partagee que le serveur charge (26-fin-de-tour.js)
    vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '19-appli-android.js'), 'utf8'), ctx);
    const st = { streamed: new Set(), cur: null }, it = o => ctx.appItems(o, st);
    const u = it({ type: 'kloni', subtype: 'user', text: 'bonjour' })[0];
    const s1 = it({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } });
    const d = it({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Salut' } } })[0];
    const fin = it({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Salut' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls', description: 'Lister' } }] } });
    const hist = it({ type: 'assistant', message: { id: 'm0', content: [{ type: 'text', text: 'Ancien' }] } })[0];
    const tr = it({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a\nb' }] } })[0];
    const pm = it({ type: 'kloni', subtype: 'perm', reqId: 'r1', req: { tool_name: 'AskUserQuestion', input: { questions: [{ question: 'Q ?', options: [{ label: 'A' }, { label: 'B' }] }] } } })[0];
    const rs = it({ type: 'result', result: 'Fini, tu peux fermer.' });
    assert(u.k === 'user' && u.text === 'bonjour' && s1[0].k === 'status' && d.k === 'ai' && d.add === 'Salut', 'debut : ' + JSON.stringify([u, s1, d]));
    assert(fin.length === 1 && fin[0].k === 'tool' && fin[0].sum === 'Lister — ls', 'texte deja recu en direct non double : ' + JSON.stringify(fin));
    assert(hist.k === 'ai' && hist.text === 'Ancien' && tr.k === 'tres' && tr.out === 'a\nb', 'historique / resultat : ' + JSON.stringify([hist, tr]));
    assert(pm.k === 'perm' && pm.questions[0].options.length === 2 && rs[0].k === 'result' && rs[0].canClose, 'question / fin : ' + JSON.stringify([pm, rs]));
    // 20/11 : bouton GO et reponses proposees calcules par le serveur (meme regle que la page)
    const go = it({ type: 'result', result: "Plan pret. J'attends ton GO.\n\nSinon reponds « supprime » ou « garde »." });
    assert(go[0].fin && go[0].fin.go && /^(go|\/goafond)/i.test(go[0].fin.go.text) && go[0].fin.choices.includes('garde') && go[0].fin.choices.includes('supprime') && !go[0].fin.close, 'fin GO + reponses : ' + JSON.stringify(go[0]));
    assert(rs[0].fin && rs[0].fin.close && rs[0].fin.go === null, 'fin Fermer : ' + JSON.stringify(rs[0].fin));
    // 25/11 : commandes « / » avec description (36-commandes-slash.js) : a l'ouverture (reset) et au demarrage de Claude (init)
    ctx.process = process; vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '36-commandes-slash.js'), 'utf8'), ctx);
    const sk = path.join(ctx.DATA_DIR, 'proj', '.claude'); fs.mkdirSync(path.join(sk, 'commands'), { recursive: true }); fs.mkdirSync(path.join(sk, 'skills', 'beau'), { recursive: true });
    fs.writeFileSync(path.join(sk, 'commands', 'vite.md'), '# Skill: Vite - Confirmation rapide\n\nTexte');
    fs.writeFileSync(path.join(sk, 'skills', 'beau', 'SKILL.md'), '---\nname: beau\ndescription: "Un beau skill"\n---\n# Beau');
    const cwd = path.join(ctx.DATA_DIR, 'proj');
    const rsl = it({ type: 'kloni', subtype: 'reset', info: {}, slash: ctx.slashView({ cwd }) });
    const ini = it({ type: 'kloni', subtype: 'init', init: { cwd, slash: ['vite', 'beau', 'compact'], terminal: ['compact'] } })[0];
    const g = (l, n) => (l.find(x => x.n === n) || {});
    assert(rsl[1] && rsl[1].k === 'slash' && g(rsl[1].list, 'vite').d === 'Confirmation rapide' && g(rsl[1].list, 'beau').d === 'Un beau skill' && g(rsl[1].list, 'compact').d, 'slash sans init : ' + JSON.stringify(rsl));
    assert(ini.k === 'slash' && ini.list.length === 4 && g(ini.list, 'side').n && g(ini.list, 'compact').t === 1 && !g(ini.list, 'vite').t, 'slash apres init : ' + JSON.stringify(ini));
  });

  // Codex (OpenAI) : seulement avec E2E_CODEX=1 (consomme un peu du quota Codex). Un tour avec une commande, puis la reprise du fil.
  if (process.env.E2E_CODEX) await test('codex : session, commande traduite en outil, reponse, reprise du fil', async () => {
    const n = await req('POST', '/api/new', { engine: 'codex', cwd: WORK });
    assert(n.body && n.body.id, 'creation : ' + n.text);
    const sse = stream('/api/events?id=' + n.body.id);
    await req('POST', '/api/send', { id: n.body.id, text: "Lance la commande 'echo kloni-e2e' puis reponds en un mot : le mot affiche." });
    const r1 = await nextResult(sse, 'codex tour 1');
    const tool = sse.evs.find(e => e.type === 'assistant' && e.message.content[0].type === 'tool_use');
    assert(!r1.is_error && /kloni-e2e/.test(r1.result) && tool, 'tour 1 : ' + JSON.stringify(r1).slice(0, 200));
    await req('POST', '/api/send', { id: n.body.id, text: 'Quel mot venais-tu de me donner ? Un mot.' });
    const r2 = await nextResult(sse, 'codex tour 2');
    assert(!r2.is_error && /kloni-e2e/.test(r2.result), 'reprise du fil : ' + JSON.stringify(r2).slice(0, 200));
    sse.close(); await req('POST', '/api/close', { id: n.body.id });
  });

  await test('outils : recherche dans les conversations, fichier ouvrable, fichier refuse hors depots / secrets, etat du serveur', async () => {
    const r = await req('GET', '/api/search?q=kl');
    assert(r.code === 200 && Array.isArray(r.body), 'recherche : ' + r.code);
    const tooShort = await req('GET', '/api/search?q=k');
    assert(Array.isArray(tooShort.body) && tooShort.body.length === 0, 'recherche trop courte');
    const okFile = await req('GET', '/api/file?p=' + encodeURIComponent(path.join(ROOT, 'README.md')));
    const outside = await req('GET', '/api/file?p=' + encodeURIComponent(path.join(os.homedir(), '.ssh', 'id_rsa')));
    const gitCfg = await req('GET', '/api/file?p=' + encodeURIComponent(path.join(REPO_ROOT, '.git', 'config')));
    assert(okFile.code === 200 && /KloniDesk/i.test(okFile.text), 'fichier du depot : ' + okFile.code);
    assert(outside.code === 404 && gitCfg.code === 404, 'refus attendus : ' + [outside.code, gitCfg.code]);
    // lecture partielle (avancer dans un son / une video) et telechargement
    const part = await req('GET', '/api/file?p=' + encodeURIComponent(path.join(ROOT, 'README.md')) + '&dl=1', null, { Range: 'bytes=0-9' });
    assert(part.code === 206 && part.text.length === 10 && /^bytes 0-9\//.test(part.headers['content-range'] || '') && /^attachment/.test(part.headers['content-disposition'] || ''), 'Range / dl : ' + part.code + ' ' + JSON.stringify(part.headers || {}).slice(0, 160));
    // page HTML : servie en texte par defaut ; raw=1 = vraie page mais dans un bac a sable (CSP sandbox, origine opaque)
    const hf = path.join(WORK, 'kloni-page.html'); fs.writeFileSync(hf, '<h1>ok</h1>');
    const hText = await req('GET', '/api/file?p=' + encodeURIComponent(hf)), hRaw = await req('GET', '/api/file?p=' + encodeURIComponent(hf) + '&raw=1');
    assert(/^text\/plain/.test(hText.headers['content-type']) && /^text\/html/.test(hRaw.headers['content-type']) && /sandbox/.test(hRaw.headers['content-security-policy'] || ''), 'html : ' + hText.headers['content-type'] + ' / ' + hRaw.headers['content-type'] + ' / ' + hRaw.headers['content-security-policy']);
    const h = await req('GET', '/api/health');
    assert(h.body && h.body.ok === true && typeof h.body.busy === 'number', 'etat : ' + h.text);
  });

  await test('notifications : chiffrement identique a l\'exemple du RFC 8291, signature VAPID verifiable', async () => {
    const vm = require('vm');
    const ctx = { require, Buffer, URL, crypto, fs, path, DATA_DIR: os.tmpdir(), log: () => {}, PUBLIC_HOST: '', fetch, AbortSignal };
    vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '18-notifications.js'), 'utf8'), ctx);
    const out = ctx.pushEncrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'DGv6ra1nlYgDCS1FRnbzlw');
    assert(out.toString('base64url') === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', 'chiffrement different du RFC');
    const [, t, k] = ctx.vapidAuth('https://fcm.googleapis.com/fcm/send/x').match(/^vapid t=([^,]+), k=(.+)$/);
    const [h, b, sg] = t.split('.'), pub = Buffer.from(k, 'base64url');
    const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
    assert(crypto.verify('sha256', Buffer.from(h + '.' + b), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url')), 'signature VAPID invalide');
  });

  await test('securite : page sans secret, CSP a nonce (aucun script injecte), chemins refuses', async () => {
    const raw = (p, headers) => new Promise(resolve => http.get({ host: '127.0.0.1', port: PORT, path: p, headers }, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { r.body = d; resolve(r); }); }));
    const r1 = await raw('/', {});
    const csp = r1.headers['content-security-policy'] || '';
    const nonce = (csp.match(/'nonce-([^']+)'/) || [])[1];
    assert(r1.statusCode === 200 && nonce && !/script-src[^;]*unsafe-inline/.test(csp) && /frame-ancestors 'self'/.test(csp) && !/frame-ancestors[^;]*(\*|https:)/.test(csp), 'CSP : ' + csp);
    const tags = r1.body.match(/<script\b[^>]*>/g) || [];
    assert(tags.length >= 1 && tags.every(t => t.includes('nonce="' + nonce + '"')) && !r1.body.includes(TOKEN), 'page : script sans nonce ou jeton present');
    // les fichiers de la page (web/js, web/css) sont servis ; un chemin hors de web/ ne l'est pas
    const js1 = tags[0].match(/src="([^"?]+)/)[1];
    const r3 = await raw(js1, {});
    assert(r3.statusCode === 200 && /javascript/.test(r3.headers['content-type'] || '') && !r3.body.includes(TOKEN), 'script de la page : ' + r3.statusCode);
    const r4 = await raw('/web/js/..%2F..%2Fkloni.js', {});
    assert(r4.statusCode === 404, 'chemin hors de web/ servi : ' + r4.statusCode);
    const r2 = await raw('/api/ping', {});
    assert(r2.statusCode === 403, 'API sans jeton acceptee');
    const t1 = await req('POST', '/api/new', { resume: '../../secrets', cwd: WORK });
    assert(t1.code === 400, 'reprise avec chemin accepte : ' + t1.code);
    const t2 = await req('GET', '/api/livefeed?sid=..%2F..%2Fx');
    assert(t2.code === 404, 'vue en direct avec chemin : ' + t2.code);
  });

  const r1 = await req('POST', '/api/new', { cwd: WORK, model: 'haiku', mode: 'default' });
  const id = r1.body.id;
  const sse = stream('/api/events?id=' + id);

  await test('multi-tours dans un seul processus (memoire du tour precedent)', async () => {
    await req('POST', '/api/send', { id, text: 'Retiens le mot ZEBRE. Reponds juste OK.' });
    await nextResult(sse, 'tour 1');
    await req('POST', '/api/send', { id, text: 'Quel mot devais-tu retenir ? Un seul mot.' });
    const e = await nextResult(sse, 'tour 2');
    assert(/ZEBRE/i.test(e.result || ''), 'reponse : ' + e.result);
  });

  await test('titre genere par Claude Code apres la 1re reponse (comme dans le terminal)', async () => {
    let title = '';
    for (let i = 0; i < 20 && (!title || /^Retiens/.test(title)); i++) {
      await new Promise(x => setTimeout(x, 1000));
      title = await new Promise(resolve => { const s2 = stream('/api/list'); s2.wait(() => true, 5000).then(e => { s2.close(); resolve((e.find(x => x.id === id) || {}).title || ''); }); });
    }
    assert(title && !/^Retiens/.test(title), 'titre : ' + title);
    console.log('      « ' + title + ' »');
  });

  await test('serveurs MCP et commandes / annonces par init', async () => {
    const init = sse.evs.filter(e => e.type === 'kloni' && e.subtype === 'init').pop();
    assert(init && Array.isArray(init.init.slash) && init.init.slash.length > 0, 'pas de commandes /');
    assert(Array.isArray(init.init.mcp), 'pas de liste MCP');
  });

  await test('permission : refus puis accord (fichier cree seulement apres accord)', async () => {
    const f = path.join(WORK, 'kloni-perm.txt'); try { fs.unlinkSync(f); } catch (e) { /* absent */ }
    await req('POST', '/api/send', { id, text: 'Cree avec Write le fichier ' + f.replace(/\\/g, '/') + ' contenant OK. Si c est refuse, reessaie exactement une fois.' });
    const p1 = await sse.wait(e => e.subtype === 'perm', 120000, 'demande 1');
    assert(!fs.existsSync(f), 'fichier cree avant accord');
    await req('POST', '/api/perm', { id, reqId: p1.reqId, decision: 'deny', message: 'pas maintenant' });
    const p2 = await sse.wait(e => e.subtype === 'perm' && e.reqId !== p1.reqId, 120000, 'demande 2');
    await req('POST', '/api/perm', { id, reqId: p2.reqId, decision: 'allow' });
    await nextResult(sse, 'fin permission');
    assert(fs.existsSync(f), 'fichier absent apres accord');
  });

  await test('question AskUserQuestion : la reponse choisie arrive a Claude', async () => {
    await req('POST', '/api/send', { id, text: 'Pose-moi une question avec AskUserQuestion sur ma couleur preferee (options Rouge, Vert), puis repete juste ma reponse.' });
    const q = await sse.wait(e => e.subtype === 'perm' && e.req.tool_name === 'AskUserQuestion', 120000, 'question');
    const qq = q.req.input.questions[0];
    await req('POST', '/api/perm', { id, reqId: q.reqId, decision: 'allow', answers: { [qq.question]: 'Vert' } });
    const e = await nextResult(sse, 'fin question');
    assert(/vert/i.test(e.result || ''), 'reponse : ' + e.result);
  });

  await test('image collee : Claude voit la couleur', async () => {
    const png = makePng(64, 64, [220, 20, 20]);
    await req('POST', '/api/send', { id, text: 'De quelle couleur est cette image ? Un mot en francais.', images: [{ type: 'image/png', data: png.toString('base64') }] });
    const e = await nextResult(sse, 'image');
    assert(/rouge/i.test(e.result || ''), 'reponse : ' + e.result);
  });

  await test('changer de mode en direct (plan) sans relancer', async () => {
    await req('POST', '/api/control', { id, mode: 'plan' });
    await sse.wait(e => e.subtype === 'mode' && e.mode === 'plan', 30000, 'mode');
    await req('POST', '/api/control', { id, mode: 'default' });
    await sse.wait(e => e.subtype === 'mode' && e.mode === 'default', 30000, 'mode retour');
  });

  await test('commande /context (sortie affichee comme message)', async () => {
    await req('POST', '/api/send', { id, text: '/context' });
    const e = await nextResult(sse, 'context');
    assert(/context/i.test(e.result || ''), 'reponse : ' + String(e.result).slice(0, 80));
  });

  await test('interruption propre (Stop) puis la session repond encore', async () => {
    await req('POST', '/api/send', { id, text: 'Ecris un poeme de 200 lignes sur la mer.' });
    await sse.wait((e, all) => e.type === 'stream_event' && e.event.type === 'content_block_delta', 120000, 'debut ecriture');
    await req('POST', '/api/interrupt', { id });
    const e = await nextResult(sse, 'interruption');
    assert(e.terminal_reason === 'aborted_streaming' || e.subtype !== 'success', 'pas interrompu : ' + e.terminal_reason);
    await req('POST', '/api/send', { id, text: 'Reponds juste: ENCORE' });
    const e2 = await nextResult(sse, 'apres interruption');
    assert(/ENCORE/.test(e2.result || ''), 'reponse : ' + e2.result);
  });

  await test('cout par tour coherent (pas de cumul gonfle)', async () => {
    const list = await new Promise(resolve => { const s2 = stream('/api/list'); s2.wait(() => true, 5000).then(e => { s2.close(); resolve(e); }); });
    const me = list.find(x => x.id === id);
    assert(me && me.cost > 0 && Math.abs(me.cost - totalCost) < 0.005, 'serveur ' + (me && me.cost) + ' / tours ' + totalCost);
  });

  const lastInit = sse.evs.filter(e => e.subtype === 'init').pop(); // absent quand E2E_ONLY a saute les tours Claude
  const claudeSession = lastInit && lastInit.init && (await new Promise(resolve => { const s2 = stream('/api/list'); s2.wait(() => true, 5000).then(e => { s2.close(); resolve(e.find(x => x.id === id).claudeSession); }); }));

  await test('modifications de la session : le fichier ecrit apparait avec son diff', async () => {
    const r = await req('GET', '/api/changes?id=' + id);
    const f = (r.body.files || []).find(x => /kloni-perm\.txt$/.test(x.file));
    assert(f, 'fichier absent : ' + JSON.stringify(r.body).slice(0, 200));
  });

  await test('retour en arriere des fichiers (rewind) : le fichier revient a son etat', async () => {
    const f = path.join(WORK, 'kloni-rw.txt'); try { fs.unlinkSync(f); } catch (e) { /* absent */ }
    await req('POST', '/api/control', { id, mode: 'bypassPermissions' });
    await sse.wait(e => e.subtype === 'mode' && e.mode === 'bypassPermissions', 30000, 'mode bypass');
    await req('POST', '/api/send', { id, text: 'Cree avec Write le fichier ' + f.replace(/\\/g, '/') + ' contenant AAA. Rien d autre.' });
    await nextResult(sse, 'ecriture AAA');
    const nU = sse.evs.filter(e => e.subtype === 'user_uuid').length;
    await req('POST', '/api/send', { id, text: 'Remplace avec Write le contenu de ' + f.replace(/\\/g, '/') + ' par BBB. Rien d autre.' });
    const u = await sse.wait((e, all) => e.subtype === 'user_uuid' && all.filter(x => x.subtype === 'user_uuid').length > nU, 60000, 'uuid du message');
    await nextResult(sse, 'ecriture BBB');
    assert(fs.readFileSync(f, 'utf8').trim() === 'BBB', 'avant : ' + fs.readFileSync(f, 'utf8'));
    const dry = await req('POST', '/api/rewind', { id, uuid: u.uuid, dry: true });
    assert(dry.code === 200 && dry.body.canRewind !== false, 'essai : ' + JSON.stringify(dry.body));
    const r = await req('POST', '/api/rewind', { id, uuid: u.uuid });
    assert(r.code === 200, 'retour : ' + JSON.stringify(r.body));
    assert(fs.readFileSync(f, 'utf8').trim() === 'AAA', 'apres : ' + fs.readFileSync(f, 'utf8'));
    await req('POST', '/api/control', { id, mode: 'default' });
  });

  await test('couts : rapport par jour et par session (ccusage)', async () => {
    const r = await req('GET', '/api/costs');
    assert(r.body && r.body.ok && Array.isArray(r.body.daily) && r.body.daily.length > 0, 'couts : ' + JSON.stringify(r.body).slice(0, 160));
  });

  await test('fermeture : processus claude et ses enfants arretes', async () => {
    // Claude est lance par un relais (tools/relay.js, 17/11) : on prend les claude DESCENDANTS du serveur (enfant ou petit-enfant)
    const tree = allPids(), kids = new Set([server.pid]);
    for (let k = 0; k < 3; k++) for (const x of tree) if (kids.has(x.ppid)) kids.add(x.pid);
    const before = claudePids().filter(p => kids.has(p.ParentProcessId)).map(p => p.ProcessId);
    assert(before.length >= 1, 'aucun processus enfant trouve');
    await req('POST', '/api/close', { id });
    await new Promise(r => setTimeout(r, 4500));
    const still = claudePids().filter(p => before.includes(p.ProcessId));
    assert(!still.length, 'encore vivant : ' + still.map(p => p.ProcessId).join(','));
  });
  sse.close();

  await test('reprise depuis l\'historique = copie : contexte garde, original intact', async () => {
    const file = path.join(os.homedir(), '.claude', 'projects', path.resolve(WORK).replace(/[:\\/._ ]/g, '-'), claudeSession + '.jsonl');
    assert(fs.existsSync(file), 'transcript introuvable ' + file);
    const md5 = () => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
    const h0 = md5();
    const r = await req('POST', '/api/new', { cwd: WORK, resume: claudeSession, model: 'haiku' });
    const s2 = stream('/api/events?id=' + r.body.id + '&full=1'); // 06/12 : historique ENTIER (l'ouverture n'en montre que la fin : 512 Ko ; journal de test dans PROJET = 630 Ko)
    await s2.wait(e => e.subtype === 'replay_end', 10000, 'replay');
    assert(s2.evs.some(e => e.subtype === 'user' && /ZEBRE/.test(e.text || '')), 'historique non relu');
    await req('POST', '/api/send', { id: r.body.id, text: 'Quel mot devais-tu retenir au debut ? Un mot.' });
    const e = await nextResult(s2, 'reprise');
    assert(/ZEBRE/i.test(e.result || ''), 'reponse : ' + e.result);
    assert(md5() === h0, 'le fichier d\'origine a change');
    await req('POST', '/api/close', { id: r.body.id }); s2.close();
  });

  await test('repartir d\'ici : copie arretee avant un message (resume-session-at)', async () => {
    const r0 = await req('POST', '/api/new', { cwd: WORK, resume: claudeSession, model: 'haiku' });
    const s0 = stream('/api/events?id=' + r0.body.id + '&full=1'); // 06/12 : la VRAIE 1re reponse, meme si le journal depasse la fenetre d'ouverture
    await s0.wait(e => e.subtype === 'replay_end', 10000, 'replay');
    const firstAsst = s0.evs.find(e => e.type === 'assistant' && e.uuid);
    s0.close(); await req('POST', '/api/close', { id: r0.body.id });
    assert(firstAsst, 'pas d uuid de reponse dans l historique');
    const r = await req('POST', '/api/new', { cwd: WORK, resume: claudeSession, resumeAt: firstAsst.uuid, model: 'haiku' });
    const s2 = stream('/api/events?id=' + r.body.id);
    await s2.wait(e => e.subtype === 'replay_end', 10000, 'replay copie');
    const users = s2.evs.filter(e => e.subtype === 'user').length;
    assert(users === 1, 'messages relus dans la copie : ' + users);
    await req('POST', '/api/send', { id: r.body.id, text: 'Quel mot devais-tu retenir ? Un seul mot.' });
    const e = await nextResult(s2, 'copie');
    assert(/ZEBRE/i.test(e.result || ''), 'reponse : ' + e.result); // le debut est garde ; la coupe est verifiee juste au-dessus
    await req('POST', '/api/close', { id: r.body.id }); s2.close();
  });

  await test('sessions vivantes du terminal detectees (sans nos propres processus)', async () => {
    const l = await req('GET', '/api/live');
    assert(Array.isArray(l.body), 'pas de liste');
    for (const x of l.body) assert(/^[0-9a-f-]{36}$/.test(x.sessionId) && x.pid, 'entree invalide');
    console.log('      ' + l.body.length + ' session(s) de terminal vue(s)');
    if (l.body.length) {
      const s3 = stream('/api/livefeed?sid=' + l.body[l.body.length - 1].sessionId);
      await s3.wait(e => e.subtype === 'replay_end', 20000, 'vue en direct');
      s3.close();
    }
    const bad = await req('GET', '/api/livefeed?sid=../../etc');
    assert(bad.code === 404, 'chemin non valide accepte');
  });

  await test('profils Windows Terminal : seulement Opus et Sonnet, mode de depart selon la configuration', async () => {
    const m = await req('GET', '/api/meta');
    const ps = m.body.presets || [];
    assert(ps.length >= 2 && ps.every(p => /^(Opus|Sonnet)/.test(p.name)), 'profils : ' + ps.map(p => p.name).join(','));
    // 06/12 : « tout autoriser » seulement si lockBypassDefault (auteur) ; version publique : Claude demande son accord (default)
    assert(m.body.presetMode && ps.every(p => p.mode === m.body.presetMode), 'mode des profils ' + ps.map(p => p.mode).join(',') + ' au lieu de ' + m.body.presetMode);
    console.log('      ' + ps.map(p => p.name + ' x' + p.multi + ' ' + p.cwd).join(' | '));
  });

  await test('ouverture groupee x5 sans lancer Claude (processus au 1er message)', async () => {
    const m = await req('GET', '/api/meta');
    const before = claudePids().filter(p => p.ParentProcessId === server.pid).length;
    const r = await req('POST', '/api/new', { preset: m.body.presets[0].id, count: 5, cwd: WORK });
    assert(r.body.ids && r.body.ids.length === 5, 'ids : ' + JSON.stringify(r.body));
    await new Promise(x => setTimeout(x, 1500));
    const after = claudePids().filter(p => p.ParentProcessId === server.pid).length;
    assert(after <= before, 'processus lances : ' + (after - before));
    for (const id2 of r.body.ids) await req('POST', '/api/close', { id: id2 });
  });

  await test('barre d\'etat : le script du terminal rend du HTML', async () => {
    const r = await req('GET', '/api/status');
    assert(r.body && typeof r.body.ram === 'number' && r.body.git && 'branch' in r.body.git, 'donnees : ' + JSON.stringify(r.body).slice(0, 160));
  });

  await test('dictee : STT de Claude sur un audio de test', async () => {
    const wav = process.env.KLONI_TEST_WAV || path.join(__dirname, 'fixtures', 'dictee-fr.wav'); // « Bonjour, ceci est un essai de dictee pour KloniDesk » (voix de synthese)
    if (!wav || !fs.existsSync(wav)) { console.log('      (saute : KLONI_TEST_WAV absent)'); return; }
    const meta = await req('GET', '/api/meta');
    if (!meta.body.claudeToken) { const v0 = await req('POST', '/api/voice/start', { lang: 'fr' }); assert(!v0.body.vid, 'dictee lancee SANS claudeToken (le jeton a ete lu)'); console.log('      (version publique : dictee coupee sans claudeToken, verifie)'); return; } // 06/12, src/03
    const pcm = fs.readFileSync(wav).slice(44);
    const v = await req('POST', '/api/voice/start', { lang: 'fr' });
    assert(v.body.vid, 'demarrage : ' + JSON.stringify(v.body));
    const sv = stream('/api/voice/events?vid=' + v.body.vid);
    for (let i = 0; i < pcm.length; i += 4800) { await req('POST', '/api/voice/chunk', { vid: v.body.vid, data: pcm.slice(i, i + 4800).toString('base64') }); await new Promise(x => setTimeout(x, 140)); }
    await req('POST', '/api/voice/stop', { vid: v.body.vid });
    const end = await sv.wait(e => e.type === 'end', 20000, 'fin dictee');
    sv.close();
    assert(/essai/i.test(end.text || ''), 'texte : ' + end.text);
    console.log('      « ' + end.text + ' »');
  });

  await test('message en attente : envoye pendant le travail, il part tout seul a la fin du tour', async () => {
    const r = await req('POST', '/api/new', { cwd: WORK, model: 'haiku' });
    const sq = stream('/api/events?id=' + r.body.id);
    await req('POST', '/api/send', { id: r.body.id, text: 'Ecris les nombres de 1 a 40 separes par des virgules, rien d autre.' });
    await new Promise(x => setTimeout(x, 300));
    const q = await req('POST', '/api/send', { id: r.body.id, text: 'Reponds seulement le mot GIRAFE.', queue: true });
    assert(q.body.queued === 1, 'pas mis en attente : ' + JSON.stringify(q.body));
    const e1 = await nextResult(sq, 'tour 1');
    assert(/40/.test(e1.result || ''), 'tour 1 : ' + e1.result);
    const e2 = await nextResult(sq, 'message en attente');
    assert(/GIRAFE/i.test(e2.result || ''), 'tour 2 : ' + e2.result);
    sq.close(); await req('POST', '/api/close', { id: r.body.id });
  });

  await test('fil de la session : apres un tour, Haiku resume l\'etape et « ou on en est »', async () => {
    const r = await req('POST', '/api/new', { cwd: WORK, model: 'haiku' });
    const sf = stream('/api/events?id=' + r.body.id);
    await req('POST', '/api/send', { id: r.body.id, text: 'Donne-moi la capitale de la France, un mot.' });
    await nextResult(sf, 'tour');
    let rc = null;
    for (let i = 0; i < 40 && !(rc && rc.steps && rc.steps.length); i++) { await new Promise(x => setTimeout(x, 1500)); rc = (await req('GET', '/api/recap?id=' + r.body.id)).body; }
    assert(rc && rc.steps.length === 1 && rc.ou, 'fil : ' + JSON.stringify(rc));
    console.log('      etape : « ' + rc.steps[0].etape + ' » ; cout ' + (rc.cost || 0).toFixed(5) + ' $');
    totalCost += rc.cost || 0;
    sf.close(); await req('POST', '/api/close', { id: r.body.id });
  });

  await test('verrou « toujours tout autoriser » : changement de mode refuse, puis libre une fois coupe', async () => {
    const r = await req('POST', '/api/new', { cwd: WORK, model: 'haiku' });
    const on = await req('POST', '/api/settings', { lockBypass: true });
    assert(on.body.lockBypass === true, 'reglage non pris : ' + JSON.stringify(on.body));
    const refus = await req('POST', '/api/control', { id: r.body.id, mode: 'acceptEdits' });
    assert(refus.code === 409, 'attendu 409, recu ' + refus.code);
    const off = await req('POST', '/api/settings', { lockBypass: false });
    assert(off.body.lockBypass === false, 'verrou non coupe');
    await req('POST', '/api/close', { id: r.body.id });
  });

  await test('completion @fichier (git ls-files)', async () => {
    const r = await req('POST', '/api/new', { cwd: REPO_ROOT.replace(/\\/g, '/'), model: 'haiku' });
    const f = await req('GET', '/api/files?id=' + r.body.id + '&q=kloni.js');
    await req('POST', '/api/close', { id: r.body.id });
    assert(Array.isArray(f.body) && f.body.some(x => /kloni\.js$/.test(x)), 'reponse : ' + JSON.stringify(f.body).slice(0, 120));
  });

  await req('POST', '/api/quit', {});
  const ok = results.filter(r => r[0]).length;
  console.log('\n' + ok + '/' + results.length + ' tests reussis. Cout des tours Claude : ' + totalCost.toFixed(4) + ' $ (tarif API).');
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* rien */ }
  process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); try { server.kill(); } catch (x) { /* rien */ } process.exit(2); });
