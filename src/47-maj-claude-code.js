'use strict';
// ---------- Claude Code toujours a jour, sans jamais casser KloniDesk (06/12/2026) ----------
// l’auteur : « met un truc auto qui met regulierement Claude Code a jour ». Constat du 06/12 : serveur tournait en 2.1.325 alors que
// la 2.1.337 etait sortie (12 versions, dont des correctifs Linux : fuite memoire / CPU 100 %, worktree d'une AUTRE session supprime,
// reglages perdus a l'ecriture simultanee). `autoUpdates: false` (~/.claude.json) reste : c'est KloniDesk qui decide, avec une preuve.
// Toutes les 6 h (1re fois 10 min apres le demarrage) :
//  1. derniere version publiee (registre npm de @anthropic-ai/claude-code, meme numerotation que l'installeur natif) ;
//  2. deja installee, ou deja REFUSEE par un essai : rien ;
//  3. `claude install <version>` (installeur natif : la version precedente reste dans ~/.local/share/claude/versions) ;
//  4. ESSAI comme KloniDesk pilote Claude (flux JSON bidirectionnel, Haiku, dossier vide) : init avec le bon numero, puis une
//     reponse `result/success`. Echec => retour a la version precedente (`claude install <ancienne> --force`), version notee « refusee »,
//     alerte. Les sessions en cours gardent leur binaire (Linux : fichier versionne) ; les nouvelles prennent le nouveau.
// Etat : DATA_DIR/claude-update.json, ligne dans le gardien de sante (/api/sante), journal « maj claude ». Couper : config `claudeAutoUpdate: false`.
const CCU_FILE = path.join(DATA_DIR, 'claude-update.json');
let CCU = { at: 0, from: '', to: '', ok: true, bad: [], note: '', checkedAt: 0, latest: '' };
try { CCU = Object.assign(CCU, JSON.parse(fs.readFileSync(CCU_FILE, 'utf8'))); } catch (e) { /* premier passage */ }
let ccuBusy = false;
function ccuSave() { writeLater(CCU_FILE, JSON.stringify(CCU, null, 1)); }
function ccuSaveNow() { try { fs.writeFileSync(CCU_FILE, JSON.stringify(CCU, null, 1)); } catch (e) { log('maj claude', 'etat non ecrit', e.message); } }
const ccuVer = out => (String(out || '').match(/(\d+\.\d+\.\d+)/) || [])[1] || '';
const ccuCmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
function ccuLatest() {
  return new Promise(ok => {
    const r = require('https').get('https://registry.npmjs.org/@anthropic-ai/claude-code/latest', { timeout: 20000, headers: { Accept: 'application/json' } }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => { d += c; if (d.length > 2e6) r.destroy(); });
      res.on('end', () => { try { ok(ccuVer(JSON.parse(d).version)); } catch (e) { ok(''); } });
    });
    r.on('timeout', () => r.destroy()); r.on('error', () => ok(''));
  });
}
// Essai de bout en bout, comme une vraie session KloniDesk (memes options de flux) : { ok, ms, why, version }
function ccuPickAccount() {
  if (typeof accActive !== 'function') return null;
  const act = accActive();
  const isFree = a => {
    if (!a || a.pending || a.kind === 'routerlab') return false;
    const r = typeof rateOf === 'function' ? rateOf(a.alias) : null;
    const uw = r && r.unifiedWindows;
    const h5 = uw && uw.five_hour && typeof uw.five_hour.utilization === 'number' ? uw.five_hour.utilization * 100 : 0;
    const d7 = uw && uw.seven_day && typeof uw.seven_day.utilization === 'number' ? uw.seven_day.utilization * 100 : 0;
    return h5 < 95 && d7 < 95;
  };
  if (isFree(act)) return act;
  const alt = typeof ACC !== 'undefined' && Array.isArray(ACC.list) && ACC.list.find(a => isFree(a) && (typeof accHasCreds !== 'function' || accHasCreds(a)));
  return alt || act;
}
function ccuSmoke(bin, want) {
  return new Promise(done => {
    const t0 = Date.now(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-ccu-'));
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio', '--replay-user-messages', '--model', 'haiku'];
    // 10/12 : accEnv attend le COMPTE, pas son alias (avec la chaine « yossef68e » : jeton vide -> « Not logged in » -> chaque version refusee)
    const testAcc = ccuPickAccount();
    const env = Object.assign({}, process.env, typeof accEnv === 'function' && testAcc ? accEnv(testAcc) : {}, { KLONIDESK: '1' });
    for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT']) delete env[k];
    for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
    let p; try { p = spawn(bin, args, { cwd: dir, windowsHide: true, env, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return done({ ok: false, why: 'lancement : ' + e.message }); }
    let buf = '', init = null, finished = false, err = '';
    const end = r => { if (finished) return; finished = true; clearTimeout(t); try { p.stdin.end(); } catch (e) { /* deja ferme */ } setTimeout(() => { try { p.kill(); } catch (e) { /* parti */ } try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* tmp */ } }, 1500); done(Object.assign({ ms: Date.now() - t0, version: init && init.claude_code_version || '' }, r)); };
    const t = setTimeout(() => end({ ok: false, why: 'pas de reponse en 120 s' }), 120000);
    p.stderr.on('data', d => { err = (err + d).slice(-400); });
    p.on('error', e => end({ ok: false, why: e.message }));
    p.on('exit', c => end({ ok: false, why: 'arret (code ' + c + ') ' + err.trim().slice(-200) }));
    p.stdout.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); let o; try { o = JSON.parse(line); } catch (e) { continue; }
        if (o.type === 'system' && o.subtype === 'init') init = o;
        if (o.type === 'result') {
          if (!init) return end({ ok: false, why: 'pas d’evenement init' });
          if (want && init.claude_code_version && init.claude_code_version !== want) return end({ ok: false, why: 'version lancee ' + init.claude_code_version + ' au lieu de ' + want });
          if (o.subtype === 'success' && !o.is_error) return end({ ok: true });
          const msg = String(o.result || o.subtype || '');
          // Quota plein != bug de Claude Code : init + flux stream-json + API ont bien repondu avec la bonne version
          // Abonnement fini : idem (10/12 : trois fausses alertes « version refusee » et trois retours en arriere pour un paiement en retard)
          if (/hit your.*limit|rate.?limit|quota|resets\s+\w+|overloaded|use your Claude subscription|disabled Claude subscription access/i.test(msg)) return end({ ok: true, quotaSkip: true, note: msg.slice(0, 120) });
          return end({ ok: false, why: 'reponse en erreur : ' + msg.slice(0, 160) });
        }
      }
    });
    p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: 'Reponds seulement : OK' } }) + '\n');
  });
}
function ccuAlert(text) {
  log('maj claude', text);
  try { const m = { title: 'KloniDesk : Claude Code', body: text, id: '', tag: 'kloni-ccu' }; if (typeof pushSubs !== 'undefined' && pushSubs.length) pushSend(m); if (typeof fcmSend === 'function') fcmSend(Object.assign({ kind: 'done' }, m)); } catch (e) { /* notification best effort */ }
}
// force : essai manuel (/api/claude-update {go:1}) meme si la version a ete refusee
async function claudeAutoUpdate(force) {
  if (ccuBusy || (CONFIG.claudeAutoUpdate === false && !force)) return CCU;
  if (!/[\\/]\.local[\\/]bin[\\/]claude(\.exe)?$/i.test(CLAUDE)) { CCU.note = 'installation non native (' + CLAUDE + ') : mise a jour a faire par son gestionnaire'; return CCU; }
  ccuBusy = true;
  try {
    const from = ccuVer(await execFileP(CLAUDE, ['--version'], { timeout: 30000 })), latest = await ccuLatest();
    CCU.checkedAt = Date.now(); CCU.latest = latest; CCU.current = from;
    if (!from || !latest) { CCU.note = 'version illisible (installee ' + (from || '?') + ', publiee ' + (latest || '?') + ')'; return CCU; }
    if (ccuCmp(latest, from) <= 0) { CCU.note = 'a jour (' + from + ')'; return CCU; }
    if (CCU.bad.includes(latest) && !force) { CCU.note = latest + ' refusee par l’essai : on reste en ' + from; return CCU; }
    log('maj claude', from, '->', latest, ': installation');
    CCU.pending = { from, to: latest, at: Date.now() }; ccuSaveNow(); // 06/12 : relance pendant l'installation = version jamais essayee (serveur)
    const inst = await execFileP(CLAUDE, ['install', latest], { timeout: 10 * 60000 });
    const now = ccuVer(await execFileP(CLAUDE, ['--version'], { timeout: 30000 }));
    if (inst === null || now !== latest) { CCU.note = 'installation de ' + latest + ' echouee (toujours ' + (now || '?') + ')'; log('maj claude', CCU.note); return CCU; }
    const sm = await ccuSmoke(CLAUDE, latest);
    if (sm.ok) {
      const detail = sm.quotaSkip ? 'protocole OK, quota du compte plein' : ('essai OK en ' + Math.round(sm.ms / 100) / 10 + ' s');
      Object.assign(CCU, { at: Date.now(), from, to: latest, ok: true, current: latest, note: 'mis a jour ' + from + ' -> ' + latest + ' (' + detail + ')' });
      CCU.bad = CCU.bad.filter(v => v !== latest);
      log('maj claude', CCU.note);
      return CCU;
    }
    // Echec : retour a l'ancienne version, prouve par --version
    await execFileP(CLAUDE, ['install', from, '--force'], { timeout: 10 * 60000 });
    const back = ccuVer(await execFileP(CLAUDE, ['--version'], { timeout: 30000 }));
    if (!CCU.bad.includes(latest)) CCU.bad.push(latest); CCU.bad = CCU.bad.slice(-10);
    Object.assign(CCU, { at: Date.now(), from, to: latest, ok: false, current: back, note: latest + ' refusee (' + sm.why + ') : retour en ' + (back || '?') });
    ccuAlert('Mise a jour de Claude Code ' + latest + ' annulee : l’essai a echoue (' + sm.why + '). On reste en ' + (back || from) + '.');
    return CCU;
  } catch (e) { CCU.note = 'erreur : ' + e.message; log('maj claude', e.message); return CCU; }
  finally { ccuBusy = false; delete CCU.pending; ccuSave(); }
}
function ccuHealth() {
  if (!CCU.checkedAt) return null;
  const stale = CCU.latest && CCU.current && ccuCmp(CCU.latest, CCU.current) > 0;
  return { ok: CCU.ok !== false || !stale, text: 'Claude Code ' + (CCU.current || '?') + (stale ? ' (publiée : ' + CCU.latest + ') : ' + CCU.note : ' à jour') };
}
// Reprise au demarrage (06/12, incident serveur : serveur relance entre `claude install` et l'essai) : la marque « pending » est
// encore la => on finit le travail AVANT tout le reste. Version installee = la nouvelle : essai, puis garde ou retour arriere ;
// = l'ancienne : l'installation n'a pas eu lieu, rien a faire ; autre : essai de ce qui tourne, retour a l'ancienne s'il echoue.
async function ccuRecover() {
  const pend = CCU.pending; if (!pend || ccuBusy) return CCU;
  ccuBusy = true;
  try {
    const now = ccuVer(await execFileP(CLAUDE, ['--version'], { timeout: 30000 }));
    log('maj claude', 'reprise apres relance : installation de', pend.to, 'interrompue, version actuelle', now || '?');
    if (now && now === pend.from) { CCU.note = 'installation de ' + pend.to + ' interrompue avant de changer de version : on reste en ' + now; CCU.current = now; return CCU; }
    const sm = await ccuSmoke(CLAUDE, now || undefined);
    if (sm.ok) { Object.assign(CCU, { at: Date.now(), from: pend.from, to: now, ok: true, current: now, note: 'mis a jour ' + pend.from + ' -> ' + now + ' (essai fait apres une relance, OK)' }); CCU.bad = CCU.bad.filter(v => v !== now); log('maj claude', CCU.note); return CCU; }
    await execFileP(CLAUDE, ['install', pend.from, '--force'], { timeout: 10 * 60000 });
    const back = ccuVer(await execFileP(CLAUDE, ['--version'], { timeout: 30000 }));
    if (now && !CCU.bad.includes(now)) { CCU.bad.push(now); CCU.bad = CCU.bad.slice(-10); }
    Object.assign(CCU, { at: Date.now(), from: pend.from, to: now || pend.to, ok: false, current: back, note: (now || pend.to) + ' refusee apres relance (' + sm.why + ') : retour en ' + (back || '?') });
    ccuAlert('Mise a jour de Claude Code ' + (now || pend.to) + ' annulee apres une relance : l’essai a echoue (' + sm.why + '). On reste en ' + (back || pend.from) + '.');
    return CCU;
  } catch (e) { CCU.note = 'reprise : ' + e.message; log('maj claude', CCU.note); return CCU; }
  finally { ccuBusy = false; delete CCU.pending; ccuSave(); }
}
if (!process.env.KLONIDESK_NO_CCU && CCU.pending) setTimeout(ccuRecover, 5000).unref();
if (!process.env.KLONIDESK_NO_CCU) { setTimeout(() => claudeAutoUpdate(false), 10 * 60000).unref(); setInterval(() => claudeAutoUpdate(false), 6 * 3600e3).unref(); }
