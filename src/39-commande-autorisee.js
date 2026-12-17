'use strict';
// ---------- Commande a autoriser par l’auteur (26/11/2026) ----------
// Probleme : certaines commandes sont refusees a Claude par un garde (ex. plugin de confidentialite : un script Google qui lit le
// compte la boite) avec la consigne « la personne la lance elle-meme avec ! ». Sur le telephone / KloniDesk Cloud, l’auteur n'a pas de « ! ».
// Solution : Claude DEMANDE (tools/commande-kloni, jeton LOCAL comme le pinentry de 30-saisie-secrete.js) ; la page affiche une carte
// « Commande a autoriser » (explication en francais + la commande exacte) ; RIEN ne tourne sans le clic « Autoriser » de l’auteur.
// Alors le serveur la lance (bash, compte du serveur, dossier demande, 5 min max) et rend la sortie a Claude.
// Une demande vit 10 min ; le resultat n'est lisible qu'UNE fois.
// 26/11 (l’auteur : « des que j'appuie, ca doit te donner le status direct, sans que je doive ecrire fait ») : le resultat (ou le refus)
// est LIVRE dans la session qui a demande, comme un message (en file si Claude travaille). Sauf si commande-kloni --wait l'a lu lui-meme.
const cmdReqs = new Map(); // id -> { id, why, cmd, cwd, at, state: 'pending'|'running'|'done'|'refused', rc, out, sid, stitle }
setInterval(() => { const now = Date.now(); for (const [id, r] of cmdReqs) if (now - r.at > 10 * 60000 && r.state !== 'running') cmdReqs.delete(id); }, 30000).unref();
// Mots qui detruisent ou publient : la carte le dit en rouge (l’auteur colle souvent sans lire)
const CMD_DANGER = /\brm\s+-[a-z]*r|\bdd\s+if=|\bmkfs|\bDROP\s+(TABLE|DATABASE)|\bDELETE\s+FROM|\bTRUNCATE\b|git\s+push\b[^|;&]*(--force|-f\b|:)|\bshutdown\b|\breboot\b|\bpoweroff\b|\bufw\s+(disable|reset)|iptables\s+-F|>\s*\/dev\/sd|\bchmod\s+-R\s+777|Remove-Item\b[^|;&]*-Recurse|\bFormat-Volume|\bClear-Disk|\breg(\.exe)?\s+delete|\bbcdedit|\bStop-Computer|\bRestart-Computer|Set-MpPreference[^|;&]*-Disable|\bvssadmin\s+delete/i;
function cmdPublic(r) { return { id: r.id, why: r.why, cmd: r.cmd, cwd: r.cwd, at: r.at, state: r.state, sid: r.sid || '', stitle: r.stitle || '', danger: CMD_DANGER.test(r.cmd), admin: !!r.admin }; }
function cmdSessionGuess() {
  const now = Date.now();
  const c = [...sessions.values()].filter(s => s.lastBash && now - s.lastBash.at < 5 * 60000 && /commande-kloni/.test(s.lastBash.cmd))
    .sort((a, b) => b.lastBash.at - a.lastBash.at);
  return c[0] || null;
}
function cmdDeliver(r) {
  const s = r.sid && sessions.get(r.sid);
  if (!s) { log('commande : resultat non livre (session inconnue)', r.id); return; }
  const out = String(r.out || '').trim(), tail = out.length > 6000 ? '[...]\n' + out.slice(-6000) : out;
  const text = r.state === 'refused'
    ? '[KloniDesk] ' + USER_NAME + ' a REFUSE la commande demandee (' + r.why.slice(0, 160) + ').\nCommande non lancee : ' + r.cmd.slice(0, 500)
    : '[KloniDesk] ' + USER_NAME + ' a AUTORISE la commande ; elle est terminee avec le code retour ' + r.rc + '.\nCommande : ' + r.cmd.slice(0, 500) + '\nSortie :\n```\n' + (tail || '(vide)') + '\n```\nVerifie le resultat et dis-lui en mots simples ce que ca a change.';
  if (s.status === 'working' || s.status === 'waiting' || s.status === 'starting') { (s.queue || (s.queue = [])).push({ text, images: [], at: Date.now() }); broadcastList(); }
  else send(s, text);
  log('commande : resultat livre a la session', r.id, s.id);
}
// Fin (execution ou refus) : livre a la session, sauf si commande-kloni --wait le recupere lui-meme dans les 4 s
function cmdFinish(r) {
  if (!r.wait) { cmdReqs.delete(r.id); cmdDeliver(r); return; }
  setTimeout(() => { if (cmdReqs.get(r.id) === r) { cmdReqs.delete(r.id); cmdDeliver(r); } }, 4000);
}
function cmdRun(r) {
  r.state = 'running'; r.out = '';
  const p = spawn('bash', ['-lc', r.cmd], { windowsHide: true, cwd: r.cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 5 * 60000 });
  const add = d => { if (r.out.length < 64000) r.out += d.toString('utf8'); };
  p.stdout.on('data', add); p.stderr.on('data', add);
  p.on('error', e => { if (r.state !== 'running') return; r.out += '\n[erreur de lancement] ' + e.message; r.rc = 127; r.state = 'done'; r.at = Date.now(); cmdFinish(r); });
  p.on('close', (code, sig) => { if (r.state !== 'running') return; r.rc = code === null ? 124 : code; if (sig) r.out += '\n[arrete : ' + sig + ']'; r.state = 'done'; r.at = Date.now(); log('commande autorisee terminee', r.id, 'rc', r.rc); cmdFinish(r); });
}
// Appels de tools/commande-kloni (jeton local pin.token, local seulement, jamais via Cloudflare)
async function cmdHelper(req, res, u, readBody) {
  const tok = String(req.headers['x-kloni-pin'] || '');
  const local = req.socket.remoteAddress && /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress) && !req.headers['cf-ray'] && !req.headers['cf-connecting-ip'];
  if (!local || !tokEq(tok, PIN_TOKEN)) { res.writeHead(403); res.end('refuse'); return; }
  if (u.pathname === '/api/cmdok/ask' && req.method === 'POST') {
    const b = await readBody(req), cap = (s, n) => String(s || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);
    if (String(b.cmd || '').length > 4000) return json(res, 400, { error: 'commande trop longue (4000 caracteres au plus) : la decouper' }); // 11/12 : avant, coupee en silence = script tronque lance
    const cmd = cap(b.cmd, 4000).trim(), why = cap(b.why, 600).trim();
    if (!cmd || !why) return json(res, 400, { error: 'commande et explication obligatoires' });
    let cwd = String(b.cwd || '') || os.homedir(); try { if (!fs.statSync(cwd).isDirectory()) cwd = os.homedir(); } catch (e) { cwd = os.homedir(); }
    const r = { id: crypto.randomBytes(6).toString('hex'), why, cmd, cwd, at: Date.now(), state: 'pending', rc: null, out: '', wait: b.wait === true, admin: b.admin === true };
    if (r.admin && !IS_WIN) return json(res, 400, { error: 'commande admin : Windows seulement' });
    const gs = (b.sid && sessions.get(String(b.sid))) || cmdSessionGuess(); if (gs) { r.sid = gs.id; r.stitle = String(gs.title || '').slice(0, 80); }
    cmdReqs.set(r.id, r);
    log('commande a autoriser demandee', r.id, r.stitle || '');
    try { pushSend({ title: 'KloniDesk', body: 'Commande a autoriser : ' + why.slice(0, 90), id: r.sid || '' }).catch(() => {}); } catch (e) { /* pas de notification */ }
    try { fcmSend({ kind: 'wait', title: 'Commande à autoriser', body: why.slice(0, 140), id: r.sid || '', tag: 'kloni-cmd-' + r.id }).catch(() => {}); } catch (e) { /* appli Android : carte au prochain affichage */ }
    return json(res, 200, { id: r.id });
  }
  if (u.pathname === '/api/cmdok/wait' && req.method === 'GET') {
    const id = String(u.searchParams.get('id') || ''), until = Date.now() + Math.min(25000, Math.max(1000, Number(u.searchParams.get('ms')) || 25000));
    while (Date.now() < until) {
      const r = cmdReqs.get(id);
      if (!r) return json(res, 200, { state: 'gone' });
      if (r.state === 'done' || r.state === 'refused') { cmdReqs.delete(id); return json(res, 200, { state: r.state, rc: r.rc, out: r.out }); }
      await new Promise(x => setTimeout(x, 300));
      if (res.destroyed || req.destroyed) return;
    }
    const r = cmdReqs.get(id); return json(res, 200, { state: r ? r.state : 'gone' });
  }
  res.writeHead(404); res.end();
}
// Appels de la page (jeton normal) : demandes en attente, Autoriser / Refuser
function cmdPage(u, b) {
  if (u.pathname === '/api/cmdok/pending') return { ok: true, list: [...cmdReqs.values()].filter(r => r.state === 'pending').map(cmdPublic) };
  if (u.pathname === '/api/cmdok/answer') {
    const r = cmdReqs.get(String(b.id || ''));
    if (!r || r.state !== 'pending') return { error: 'demande expiree ou deja traitee' };
    if (b.ok !== true) { r.state = 'refused'; r.at = Date.now(); log('commande refusee', r.id); cmdFinish(r); return { ok: true }; }
    log('commande AUTORISEE par ' + USER_NAME, r.id, r.cmd.slice(0, 200));
    if (r.admin) adminRun(r); else cmdRun(r);
    return { ok: true };
  }
  return null;
}

// ---------- Commande ADMIN Windows (10/12/2026, GO l’auteur : « bouton Admin, avec carte de confirmation ») ----------
// Carte « Commande admin a autoriser » (clic obligatoire), PUIS la fenetre Windows « Autoriser ? » (UAC) a CHAQUE commande.
// ⛔ Pas de tache planifiee « RunLevel Highest » permanente (1re version, retiree le meme soir apres /brain, Codex + Gemini P0) :
// le dossier des jobs est ecrivable par le compte, donc TOUT programme du compte (une session IA comprise) pouvait s'elever
// sans carte ni UAC (mesure : job depose a la main -> IsInRole(Administrator)=True). Seule l'UAC (bureau securise) est une vraie garde.
// conhost --headless : aucune fenetre console pour le PowerShell eleve.
// Mode ADMIN = AUCUN fichier (relectures /brain 11/12, Gemini Neon puis Codex Astra) : le script approuve sur la carte voyage
// ENTIER dans la commande que Windows eleve (-EncodedCommand, visible dans « Afficher les details » de l'invite UAC) ; le
// processus eleve le lance dans un PowerShell enfant (chemins absolus de System32) et renvoie sortie + code par un TUBE nomme
// aleatoire ouvert par KloniDesk. Rien n'est lu, ecrit ni efface en administrateur dans un dossier de l'utilisateur
// (ni substitution du script pendant l'invite, ni ecriture redirigee par jonction / lien vers un fichier systeme).
// ⚠️ PowerShell ignore la casse des variables : jamais $Rc et $rc ensemble (bug vecu le 10/12).
const ADMIN_MAX_ENC = 30000; // ligne de commande Windows <= 32 767 caracteres
function adminRunner(jobText, pipeName, mark) {
  const jb = Buffer.from(jobText, 'utf8').toString('base64');
  return [
    "$ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8",
    '$code = 1; $o = ""',
    'try {',
    "  $j = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + jb + "'))",
    '  $e = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($j))',
    "  $ps = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\\v1.0\\powershell.exe'",
    '  $o = & $ps -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $e 2>&1 | Out-String',
    '  $code = $LASTEXITCODE',
    '} catch { $o += ($_ | Out-String) }',
    "$c = New-Object IO.Pipes.NamedPipeClientStream('.', '" + pipeName + "', [IO.Pipes.PipeDirection]::Out)",
    '$c.Connect(15000)',
    "$b = [Text.Encoding]::UTF8.GetBytes($o + \"`n\" + '" + mark + "' + $code)",
    '$c.Write($b, 0, $b.Length); $c.Flush(); $c.Dispose()',
    'exit $code'
  ].join('\r\n');
}
async function adminRun(r) {
  r.state = 'running'; r.out = '';
  const done = (rc, out) => { if (r.state !== 'running') return; r.rc = rc; r.out = out; r.state = 'done'; r.at = Date.now(); log('commande ADMIN terminee', r.id, 'rc', rc); cmdFinish(r); };
  let server = null;
  try {
    const crypto = require('crypto'), net = require('net');
    // dossier absent = ERREUR (sinon le script continuait en administrateur dans System32)
    const jobText = '$ProgressPreference = "SilentlyContinue"\r\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\r\n$ErrorActionPreference = "Stop"\r\n' + (r.cwd ? "Set-Location -LiteralPath '" + r.cwd.replace(/'/g, "''") + "'\r\n" : '') + r.cmd;
    const pipeName = 'kloni-admin-' + crypto.randomBytes(16).toString('hex'), mark = '__KLONI_RC_' + crypto.randomBytes(8).toString('hex') + '__=';
    const enc = Buffer.from(adminRunner(jobText, pipeName, mark), 'utf16le').toString('base64');
    if (enc.length > ADMIN_MAX_ENC) return done(127, 'Commande trop longue pour le mode admin (script plus court requis) : la decouper.');
    let got = null; const chunks = [];
    const gotP = new Promise(resolve => {
      server = net.createServer(sock => { // 1re connexion seulement
        server.close(); sock.on('data', d => chunks.push(d)); sock.on('end', () => { got = Buffer.concat(chunks).toString('utf8'); resolve(); }); sock.on('error', () => resolve());
      });
      server.on('error', () => resolve());
    });
    await new Promise((ok, ko) => { server.once('listening', ok); server.once('error', ko); server.listen('\\\\.\\pipe\\' + pipeName); });
    const direct = process.env.KLONIDESK_ADMIN_TRIGGER === 'direct'; // test : meme runner, sans UAC (impossible a cliquer dans un test)
    const ps = direct
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc]
      : ['-NoProfile', '-Command', "try { $s = [Environment]::SystemDirectory; $p = Start-Process -FilePath (Join-Path $s 'conhost.exe') -Verb RunAs -Wait -PassThru -ArgumentList '--headless',(Join-Path $s 'WindowsPowerShell\\v1.0\\powershell.exe'),'-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','" + enc + "'; exit $p.ExitCode } catch { exit 1223 }"];
    log('commande ADMIN lancee (fenetre Windows « Autoriser ? »)', r.id);
    const code = await new Promise(resolve => { const p = spawn('powershell.exe', ps, { windowsHide: true, stdio: 'ignore' }); p.on('error', () => resolve(127)); p.on('close', c => resolve(c)); });
    await Promise.race([gotP, new Promise(res => setTimeout(res, 3000))]); // le tube se ferme juste avant la sortie du processus
    try { server.close(); } catch (e) { /* deja */ }
    if (got === null) return done(code === 1223 ? 126 : 124, code === 1223 ? 'La fenetre Windows « Autoriser ? » a ete refusee ou fermee : rien n\'a ete lance.' : 'Pas de resultat (code ' + code + ') : la commande n\'a pas tourne.');
    const i = got.lastIndexOf(mark), rc = i >= 0 ? parseInt(got.slice(i + mark.length), 10) : NaN;
    const o = (i >= 0 ? got.slice(0, i) : got).replace(/\r?\n$/, '');
    done(Number.isFinite(rc) ? rc : 1, o.slice(-64000));
  } catch (e) { try { if (server) server.close(); } catch (e2) { /* deja */ } done(127, '[erreur] ' + e.message); }
}
