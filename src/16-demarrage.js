'use strict';
// ---------- Demarrage : reutilise un serveur deja lance ----------
function tryExisting() {
  return new Promise(resolve => {
    let st; try { st = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { return resolve(null); }
    if (!st.pid || !alive(st.pid)) return resolve(null);
    const r = http.get({ host: '127.0.0.1', port: st.port, path: '/api/ping', headers: { 'x-kloni-token': st.token }, timeout: 1500 }, res => {
      res.resume(); resolve(res.statusCode === 200 ? st : null);
    });
    r.on('error', () => resolve(null));
    r.on('timeout', () => { r.destroy(); resolve(null); });
  });
}

(async () => {
  const noOpen = process.argv.includes('--no-open');
  const existing = await tryExisting();
  if (existing) {
    if (!noOpen) openWindow('http://127.0.0.1:' + existing.port + '/?t=' + existing.token);
    process.exit(0);
  }
  let wanted = Number((process.argv.find(a => a.startsWith('--port=')) || '').split('=')[1]) || Number(CONFIG.port) || (previous && previous.port) || 0;
  const bindHost = CONFIG.lanBind ? '0.0.0.0' : '127.0.0.1';
  server.on('error', e => {
    if (e.code === 'EADDRINUSE' && wanted) { log('port pris, port libre'); wanted = 0; server.listen(0, bindHost); return; }
    log('listen', e.message); console.error('KloniDesk : ' + e.message); process.exit(1);
  });
  // Arret par le systeme (systemctl stop, fermeture de session Windows) = arret COMPLET : Claude et ses relais aussi
  process.on('SIGTERM', () => shutdown(false));
  server.on('listening', () => {
    restoreOpen();
    try {
      for (const id of JSON.parse(fs.readFileSync(INTERRUPTED_FILE, 'utf8'))) { const s = sessions.get(id); if (s) { s.unread = true; emit(s, { type: 'kloni', subtype: 'error_note', text: 'KloniDesk a ete relance pendant que Claude travaillait : ce tour a ete interrompu (la conversation est intacte). Ecrivez « continue » pour qu\'il reprenne.' }); } }
      fs.unlinkSync(INTERRUPTED_FILE);
    } catch (e) { /* aucune */ }
    if (keepAlive()) [...sessions.values()].forEach((s, i) => setTimeout(() => wake(s), 1500 + i * 2500)); // reveil echelonne
    PORT = server.address().port;
    fs.writeFileSync(STATE_FILE, JSON.stringify({ port: PORT, token: TOKEN, pid: process.pid }), { mode: 0o600 });
    try { fs.chmodSync(STATE_FILE, 0o600); } catch (e) { /* Windows : sans effet */ } // le jeton ne se lit que par ce compte, meme si le dossier change de droits (audit 25/11)
    const url = 'http://127.0.0.1:' + PORT + '/?t=' + TOKEN;
    log('ecoute', url.replace(TOKEN, '***'), 'claude=' + CLAUDE);
    // Veille de l'identite de la fenetre (icone KloniDesk, pas celle de Chrome) : une seule, meme apres relance du serveur
    if (IS_WIN && !noOpen) { const aw = path.join(__dirname, 'tools', 'aumid.ps1'); if (fs.existsSync(aw)) spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', aw, '-Watch'], { stdio: 'ignore', windowsHide: true }).unref(); } // 06/12 : PAS detached (powershell detache sort en 80 ms : aucune veille, icone de Chrome)
    console.log('KloniDesk : http://127.0.0.1:' + PORT);
    setTimeout(() => { try { pageBundle(); } catch (e) { /* pre-chauffage best effort */ } }, 150).unref();
    if (!noOpen && !(previous && previous.port === PORT && process.argv.includes('--restart'))) openWindow(url);
  });
  server.listen(wanted, bindHost);
})();
