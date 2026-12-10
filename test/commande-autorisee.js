'use strict';
// Test « Commande a autoriser » (src/39-commande-autorisee.js + tools/commande-kloni), serveur isole.
// Temoins : autorise -> sortie + code rendus ; refuse -> RIEN n'a tourne (fichier temoin absent) ; sans jeton local -> 403 ;
// mot destructeur -> danger:true ; admin (Windows) -> carte admin, sortie + code rendus, refus = rien lance.  Usage : node test/commande-autorisee.js
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 47000 + Math.floor(Math.random() * 900);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-data-')), WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-work-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fail = 0;
const ok = (n, c, d) => { console.log((c ? 'OK    ' : 'ECHEC ') + n + (d ? ' : ' + d : '')); if (!c) fail++; };
function req(method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || { 'X-Kloni-Token': TOKEN }, data ? { 'Content-Length': data.length } : {}) }, res => {
      let s = ''; res.on('data', c => s += c); res.on('end', () => resolve({ code: res.statusCode, body: s }));
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
function ask(cmd, why, nowait, admin) {
  const f = path.join(WORK, 'c' + Math.random().toString(36).slice(2) + '.txt'); fs.writeFileSync(f, cmd);
  const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'commande-kloni'), '--why', why, '--cwd', WORK, '--file', f].concat(nowait ? [] : ['--wait'], admin ? ['--admin'] : []), { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA }) });
  let out = ''; p.stdout.on('data', d => out += d);
  return new Promise(resolve => p.on('close', rc => resolve({ rc, out })));
}
async function pending() { for (let i = 0; i < 40; i++) { const x = JSON.parse((await req('GET', '/api/cmdok/pending')).body); if (x.list && x.list.length) return x.list[0]; await sleep(150); } return null; }
(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--restart', '--port=' + PORT], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_ADMIN_TRIGGER: 'direct' }) });
  for (let i = 0; i < 80 && !TOKEN; i++) { await sleep(250); try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* pas encore */ } }
  try {
    // 1. autorisee : sortie et code retour rendus
    let job = ask('echo bonjour-$((40+2)); exit 7', 'Test : dire bonjour');
    let p = await pending();
    ok('carte en attente', p && p.why === 'Test : dire bonjour' && /echo bonjour/.test(p.cmd) && p.danger === false, p && p.cmd);
    await req('POST', '/api/cmdok/answer', { id: p.id, ok: true });
    let r = await job; ok('autorisee -> sortie rendue', r.out.trim() === 'bonjour-42', r.out.trim()); ok('autorisee -> code retour 7', r.rc === 7, String(r.rc));
    // 2. refusee : rien ne tourne
    const marker = path.join(WORK, 'temoin');
    job = ask('touch ' + marker, 'Test : ne doit pas tourner');
    p = await pending(); await req('POST', '/api/cmdok/answer', { id: p.id, ok: false });
    r = await job; ok('refusee -> code 3', r.rc === 3, String(r.rc)); ok('refusee -> commande NON lancee', !fs.existsSync(marker));
    // 3. mot destructeur signale
    job = ask('rm -rf ' + path.join(WORK, 'rien'), 'Test : danger');
    p = await pending(); ok('rm -rf -> danger signale', p && p.danger === true);
    await req('POST', '/api/cmdok/answer', { id: p.id, ok: false }); await job;
    // 4. sans --wait : la main revient tout de suite, le resultat est LIVRE par le serveur (ici session inconnue -> journal)
    const t0 = Date.now(); job = ask('echo livre', 'Test : livraison', true); r = await job;
    ok('sans --wait -> rend la main tout de suite', r.rc === 0 && Date.now() - t0 < 5000 && /arrivera tout seul/.test(r.out), r.out.trim());
    p = await pending(); await req('POST', '/api/cmdok/answer', { id: p.id, ok: true });
    let logged = false; for (let i = 0; i < 30 && !logged; i++) { await sleep(200); try { logged = /resultat (livre|non livre)/.test(fs.readFileSync(path.join(DATA, 'kloni.log'), 'utf8')); } catch (e) { /* pas encore */ } }
    ok('sans --wait -> livraison tentee par le serveur', logged);
    // 6. admin (Windows) : meme carte, PowerShell par le runner de la tache (ici lance direct, pas d'UAC dans un test)
    if (process.platform === 'win32') {
      job = ask('Write-Output "admin-$(40+2)"; exit 5', 'Test : admin', false, true);
      p = await pending(); ok('admin -> carte marquee admin', p && p.admin === true, JSON.stringify(p && { admin: p.admin }));
      await req('POST', '/api/cmdok/answer', { id: p.id, ok: true });
      r = await job; ok('admin -> sortie rendue', r.out.trim() === 'admin-42', r.out.trim()); ok('admin -> code retour 5', r.rc === 5, String(r.rc));
      const am = path.join(WORK, 'temoin-admin');
      job = ask("New-Item -ItemType File -Path '" + am + "'", 'Test : admin refuse', false, true);
      p = await pending(); await req('POST', '/api/cmdok/answer', { id: p.id, ok: false });
      r = await job; ok('admin refuse -> code 3 et rien lance', r.rc === 3 && !fs.existsSync(am), String(r.rc));
    }
    // 7. admin durci (/brain 10/12) : erreur PowerShell = code 1 (pas de faux succes), dossier absent = ERREUR (jamais System32), alerte rouge PowerShell
    if (process.platform === 'win32') {
      job = ask('Get-Item C:/inexistant_test_xyz; Write-Output apres', 'Test : erreur cmdlet', false, true);
      p = await pending(); await req('POST', '/api/cmdok/answer', { id: p.id, ok: true });
      r = await job; ok('admin erreur cmdlet -> code 1, arret', r.rc === 1 && !/^apres\r?$/m.test(r.out), String(r.rc));
      const f2 = path.join(WORK, 'c-cwd.txt'); fs.writeFileSync(f2, '(Get-Location).Path');
      const p2 = spawn(process.execPath, [path.join(ROOT, 'tools', 'commande-kloni'), '--why', 'Test : dossier absent', '--cwd', path.join(WORK, 'absent'), '--file', f2, '--wait', '--admin'], { env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA }) });
      let o2 = ''; p2.stdout.on('data', d => o2 += d); const j2 = new Promise(res2 => p2.on('close', rc => res2({ rc, out: o2 })));
      p = await pending(); await req('POST', '/api/cmdok/answer', { id: p.id, ok: true });
      r = await j2; ok('admin dossier inconnu -> pas lance ailleurs (cwd par defaut = maison)', r.rc === 0 && !/System32/i.test(r.out), r.out.trim());
      job = ask('Remove-Item -Recurse C:/rien_xyz', 'Test : danger PS', false, true);
      p = await pending(); ok('admin Remove-Item -Recurse -> danger signale', p && p.danger === true);
      await req('POST', '/api/cmdok/answer', { id: p.id, ok: false }); await job;
      job = ask('Write-Output original #KD_TAMPER_TEST', 'Test : script remplace pendant l invite', false, true);
      p = await pending(); await req('POST', '/api/cmdok/answer', { id: p.id, ok: true });
      r = await job; ok('admin script modifie apres le clic -> code 125, rien lance', r.rc === 125 && !/^(original|TAMPERED)\r?$/m.test(r.out), r.rc + ' ' + r.out.trim().slice(0, 80));
      job = ask('Write-Output $PSCommandPath', 'Test : copie verifiee lancee puis effacee', false, true);
      p = await pending(); await req('POST', '/api/cmdok/answer', { id: p.id, ok: true });
      r = await job; const ran = r.out.trim().split(/\r?\n/).pop();
      ok('admin -> lance la COPIE verifiee (Windows\\Temp), pas le fichier du dossier admin', /\\Temp\\kd-admin-[0-9a-f]{32}\.ps1$/i.test(ran), ran);
      ok('admin -> copie effacee apres usage', !!ran && !fs.existsSync(ran), ran);
      const left = fs.existsSync(path.join(DATA, 'admin')) ? fs.readdirSync(path.join(DATA, 'admin')) : [];
      ok('admin -> aucun fichier laisse dans admin/', left.length === 0, left.join(','));
    }
    // 5. sans jeton local : refuse
    const x = await req('POST', '/api/cmdok/ask', { why: 'x', cmd: 'id' }, { 'X-Kloni-Pin': 'faux' });
    ok('jeton local faux -> 403', x.code === 403, String(x.code));
    const y = await req('POST', '/api/cmdok/answer', { id: 'inexistant', ok: true });
    ok('reponse a une demande inconnue -> 409', y.code === 409, String(y.code));
  } finally { srv.kill(); await sleep(300); for (const d of [DATA, WORK]) try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* deja */ } } // 29/11 : sur serveur /tmp = RAM, le test y laissait ses dossiers
  console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK'); process.exit(fail ? 1 : 0);
})();
