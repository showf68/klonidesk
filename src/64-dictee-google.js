'use strict';
// ---------- Dictee par Google (24/12/2026) : l'abonnement Google ecrit ce qui est dit, sans Claude ----------
// `agy` (Antigravity) a sa propre dictee. On lance agy SANS message (rien n'est consomme, comme la lecture des quotas, 44) et on parle a son
// petit serveur local : StreamAudioTranscription (texte en direct), SendAudioChunk (PCM 16 kHz mono), EndAudioSession. agy tient sa connexion a jour.
// Mesures du 24/12 : pret en 1,6 s, dernier mot 0,5 s apres l'arret ; francais, hebreu et anglais justes.
// ⛔ Google coupe un flux au bout de 4 min SANS prevenir (mesure : 241 s, « unavailable », derniers mots perdus) : on en change nous-memes a partir de
// 3 min, sur un silence, a 3 min 25 au plus tard.
// ⛔ Google n'accepte qu'UN flux a la fois par compte. Un flux coupe sans EndAudioSession reste compte environ 5 min : toujours finir proprement.
const GD_RPC = '/exa.language_server_pb.LanguageServerService/', GD_BPS = 32000, GD_IDLE = 30 * 60000, GD_CUT = 180000, GD_CUT_MAX = 205000;
const gd = { p: null, port: 0, csrf: '', alias: '', boot: null, idle: null, cur: null };
const DICT_VIDE = 'aucun mot écrit';
const GD_PRIS = /déjà en cours|occupée|laissée à une autre/;
const gdQuiet = b => { let m = 0; for (let i = 0; i + 1 < b.length; i += 16) { const x = Math.abs(b.readInt16LE(i)); if (x > m) m = x; } return m < 400; };
const gdSleep = ms => new Promise(r => setTimeout(r, ms));
function gdAccount() {
  const bad = a => { const r = ggRates.get(a.alias); return r && r.hard ? 1 : 0; };
  return GG.list.filter(a => !a.pending && ggConnected(a)).sort((a, b) => bad(a) - bad(b) || (b.alias === GG.active) - (a.alias === GG.active))[0] || null;
}
function gdKill() { const p = gd.p; clearTimeout(gd.idle); gd.p = null; gd.boot = null; gd.port = 0; if (p) { try { p.stdin.end(); } catch (e) { /* ferme */ } killTree(p); } }
// agy reste pret 30 min apres la derniere dictee (~300 Mo), puis s'arrete
function gdTouch() { clearTimeout(gd.idle); gd.idle = setTimeout(() => { if (gd.cur) gdTouch(); else gdKill(); }, GD_IDLE); if (gd.idle.unref) gd.idle.unref(); }
function gdBoot() {
  const a = gdAccount();
  if (!AGY || !a) return Promise.reject(new Error('aucun compte Google connecté'));
  if (gd.boot && gd.alias === a.alias) return gd.boot;
  gdKill(); gd.alias = a.alias;
  const boot = (async () => {
    await agyRamInitAsync(a.id);
    const home = ggHome(a), csrf = 'kloni-' + crypto.randomBytes(8).toString('hex'), lf = path.join(os.tmpdir(), 'kloni-dictee-' + crypto.randomBytes(6).toString('hex') + '.log');
    const env = Object.assign({}, process.env, { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: '1', ANTIGRAVITY_CSRF_TOKEN: csrf, ANTIGRAVITY_SERVER_CSRF_TOKEN: csrf });
    const p = spawn(AGY, ['--log-file', lf, '--input-format', 'stream-json', '--output-format', 'stream-json', '--print='], { cwd: os.tmpdir(), env, windowsHide: true, detached: !IS_WIN, stdio: ['pipe', 'ignore', 'ignore'] });
    let dead = ''; gd.p = p; gd.csrf = csrf;
    p.stdin.on('error', () => { /* agy deja parti */ });
    p.on('error', e => { dead = e.message; });
    p.on('exit', c => { dead = dead || 'arrêt (code ' + c + ')'; fs.promises.unlink(lf).catch(() => { /* deja efface */ }); if (gd.p === p) { gd.p = null; gd.boot = null; gd.port = 0; } });
    let port = 0;
    for (let i = 0; i < 200 && !port && !dead; i++) {
      await gdSleep(100);
      try { const m = [...(await fs.promises.readFile(lf, 'utf8')).matchAll(/port at (\d+) for HTTP/g)]; if (m.length) port = Number(m[m.length - 1][1]); } catch (e) { /* pas encore */ }
    }
    fs.promises.unlink(lf).catch(() => { /* Windows : efface a la sortie */ });
    if (!port || gd.p !== p) { killTree(p); throw new Error('agy ne répond pas' + (dead ? ' : ' + dead : '')); }
    gd.port = port; gdTouch();
  })();
  gd.boot = boot;
  boot.catch(e => { log('dictee google', e.message); if (gd.boot === boot) { gd.boot = null; gd.p = null; } });
  return boot;
}
function gdHttp(m, type, body, cb) {
  const r = http.request({ host: '127.0.0.1', port: gd.port, path: GD_RPC + m, method: 'POST', headers: { 'Content-Type': type, 'Content-Length': body.length, 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': gd.csrf } }, cb);
  r.end(body); return r;
}
function gdRpc(m, o) {
  return new Promise(resolve => {
    const r = gdHttp(m, 'application/json', Buffer.from(JSON.stringify(o)), res => { let t = ''; res.setEncoding('utf8'); res.on('data', d => { t += d; }); res.on('end', () => resolve({ code: res.statusCode, text: t })); res.on('error', () => resolve({ code: 0, text: '' })); });
    r.setTimeout(10000, () => r.destroy(new Error('delai'))); r.on('error', e => resolve({ code: 0, text: e.message }));
  });
}
// Google colle parfois deux phrases (« learning?To ») : on remet l'espace, sans toucher aux adresses ni aux sigles
const gdTidy = t => String(t || '').replace(/(\p{Ll}{2}[.?!…])(?=\p{Lu}\p{Ll})/gu, '$1 ').replace(/\s+/g, ' ').trim();
// Le texte FINAL de Google est une relecture : il retire les hesitations, mais aussi parfois des phrases entieres dites deux fois (mesure du 24/12 :
// 935 lettres deja ecrites, 219 a la fin). Un final qui perd plus du quart ne remplace pas ce qui est ecrit : on n'en prend que les derniers mots.
// ⛔ Google ecrit PHRASE PAR PHRASE : a chaque pause il envoie un `isFinal`, puis repart d'un texte VIDE pour la phrase suivante (trames brutes du 24/12 :
// 53 lettres, isFinal, puis 8). Une phrase finie est donc mise de cote (`kept`) ; sinon chaque pause effacait tout ce qui etait deja dicte.
function gdMerge(old, neu, final) {
  if (!final || old.length < 80 || neu.length >= old.length * 0.75) return neu;
  const w = old.split(' ');
  for (let n = Math.min(5, w.length); n >= 2; n--) { const k = w.slice(-n).join(' '), i = neu.lastIndexOf(k); if (i >= 0) return old + neu.slice(i + k.length); }
  return old;
}
function gdWhy(e) {
  const m = String((e && e.message) || ''), w = /reset after ([\dhms.]+)/i.exec(m);
  if (/Concurrent audio stream/i.test(m)) return 'Google n’accepte qu’une dictée à la fois' + (w ? ' (libre dans ' + w[1] + ' au plus tard)' : '');
  log('dictee google refus', e.code, m.slice(0, 300));
  if (/resource_exhausted/i.test(String(e.code) + m)) return 'limite de dictée Google atteinte' + (w ? ' (retour dans ' + w[1] + ')' : '');
  if (/unauthenticated|permission_denied/i.test(String(e.code))) return 'compte Google à reconnecter pour la dictée';
  return 'dictée Google : ' + (m || e.code || 'erreur').slice(0, 160);
}
// UN flux Google. push(son) ; end() ; done -> { err, roll } (roll = Google ferme avant nous : en rouvrir un) ; left() = son pas encore envoye
function gdStream(lang, pace, onText) { // pace : pause entre deux morceaux de 0,2 s d'un ENREGISTREMENT (0 = dictee en direct)
  const isFile = pace > 0;
  let over = false, sid = '', t0 = 0, seq = 0, q = [], pumping = false, ending = false, ended = false, roll = false, evicted = '', said = '', kept = '', req = null, guard = null, finish;
  const S = { file: !!isFile, last: Date.now(), heard: false, done: new Promise(r => { finish = r; }) };
  const fin = err => { if (over) return; over = true; clearTimeout(guard); if (gd.cur === S) gd.cur = null; if (req) req.destroy();
    if (err && !sid && gd.p && !GD_PRIS.test(err)) gdKill(); else gdTouch(); // jamais ouvert : un agy coince ne resterait pas coince, le prochain essai repart d'un neuf
    finish({ err: evicted || err || '', roll: roll || !ending, evicted: !!evicted }); };
  // fin jamais confirmee par Google : en direct on garde ce qui est ecrit, un enregistrement est a refaire (texte peut-etre tronque)
  const wait8 = () => { clearTimeout(guard); guard = setTimeout(() => fin(isFile ? 'Google n’a pas confirmé la fin' : ''), 8000); };
  const pump = async () => {
    if (pumping || !sid || over) return;
    pumping = true;
    while (q.length && !over) {
      const all = Buffer.concat(q), b = all.subarray(0, 6400); q = all.length > b.length ? [all.subarray(b.length)] : [];
      const r = await gdRpc('SendAudioChunk', { sessionId: sid, data: b.toString('base64'), sequenceNumber: ++seq });
      if (r.code !== 200) { q.unshift(b); pumping = false; return fin('envoi du son refusé (' + (r.code || r.text) + ')'); }
      if (all.length > GD_BPS) await gdSleep(pace || (all.length > 5 * GD_BPS ? 60 : 20)); // ⛔ jamais plus de 3 fois la vitesse de la voix sur la duree : a 10 fois, Google rend la moitie du texte SANS erreur (909 lettres sur 1 814)
    }
    pumping = false;
    if (ending && !ended && !over) { ended = true; wait8(); const r = await gdRpc('EndAudioSession', { sessionId: sid, lastSequenceNumber: seq }); if (r.code !== 200) fin(''); }
  };
  S.push = b => { if (over || ending) return false; S.last = Date.now(); q.push(b);
    const age = t0 && !isFile ? Date.now() - t0 : 0; if (age > GD_CUT_MAX || (age > GD_CUT && gdQuiet(b))) { roll = true; ending = true; }
    pump(); return true; };
  S.end = () => { if (ending) return; ending = true; if (!sid) guard = setTimeout(() => fin('Google ne répond pas'), 12000); pump(); };
  S.closing = () => (S.bye || ending) && !roll && !evicted; // l'utilisateur a deja coupe : il ne manque que les derniers mots
  S.evict = () => { evicted = 'place laissée à une autre dictée'; S.end(); };
  S.left = () => q.splice(0);
  const frame = o => {
    if (o.ready) { sid = o.ready.sessionId || ''; t0 = Date.now(); if (ending) clearTimeout(guard); pump(); return; }
    if (o.transcription) { S.heard = true; const fini = !!o.transcription.isFinal; said = gdMerge(said, gdTidy(o.transcription.text), fini);
      const tout = (kept + ' ' + said).trim(); if (fini) { kept = tout; said = ''; } onText(tout); if (ended) wait8(); return; }
    if (o.goAway) { roll = true; ending = true; pump(); return; } // Google annonce la fin de CE flux : on le termine proprement, l'appelant en rouvre un
    if (o.complete) return fin('');
  };
  const open = until => {
    const body = Buffer.from(JSON.stringify({ mimeType: 'audio/pcm;rate=16000', continuous: true, languageCodes: [lang], languageCodesExplicit: true })), head = Buffer.alloc(5); head.writeUInt32BE(body.length, 1);
    let buf = Buffer.alloc(0), again = false;
    const r = req = gdHttp('StreamAudioTranscription', 'application/connect+json', Buffer.concat([head, body]), res => {
      if (res.statusCode !== 200) { res.resume(); return fin('dictée Google refusée (' + res.statusCode + ')'); }
      res.on('data', d => {
        buf = Buffer.concat([buf, d]);
        while (!over && !again && buf.length >= 5) {
          const n = buf.readUInt32BE(1); if (buf.length < 5 + n) break;
          let o = null; try { o = JSON.parse(buf.subarray(5, 5 + n).toString()); } catch (e) { /* trame illisible */ } buf = buf.subarray(5 + n);
          if (!o) continue;
          // agy vient de demarrer : il dit « pas connecte » pendant une seconde, le temps de lire sa connexion
          if (o.error && !sid && /unauthenticated|unavailable/.test(o.error.code) && Date.now() < until) { again = true; r.destroy(); setTimeout(() => { if (!over) open(until); }, 250); return; }
          if (o.error) return fin(gdWhy(o.error));
          frame(o);
        }
      });
      res.on('close', () => { if (!again) fin(sid ? '' : 'dictée Google fermée'); });
      res.on('error', () => { /* close tranche */ });
    });
    r.on('error', e => { if (!again) fin('dictée Google : ' + e.message); });
  };
  (async () => {
    const old = gd.cur;
    if (old) { // un enregistrement en cours, ou un micro muet depuis 4 s (onglet ferme), cede la place ; une vraie dictee non
      if (!old.closing()) { // arret puis nouvelle dictee aussitot (24/12) : on attend la fin de la 1re (~1 s, le son est garde), au lieu de se dire occupe
        if (!old.file && Date.now() - old.last < 4000) return fin('une autre dictée Google est déjà en cours');
        if (isFile) return fin('dictée Google occupée');
        old.evict();
      }
      await Promise.race([old.done, gdSleep(9000)]);
      if (gd.cur) return fin('une autre dictée Google est déjà en cours');
    }
    gd.cur = S;
    try { await gdBoot(); } catch (e) { return fin(e.message); }
    if (!over) open(Date.now() + 12000);
  })();
  return S;
}

// ---------- Choix du moteur (reglage commun au site et a l'appli) ; l'autre prend le relais quand celui-ci tombe ----------
const DICT_ENGINES = ['claude', 'google'], DICT_NOM = { claude: 'Claude', google: 'Google' }, dictBad = {};
const dictEngine = () => DICT_ENGINES.includes(SETTINGS.dictEngine) ? SETTINGS.dictEngine : 'claude';
const dictReady = e => e === 'claude' ? !!oauthToken() : !!(AGY && gdAccount());
function dictPlan() {
  const first = dictEngine(), list = [first].concat(DICT_ENGINES.filter(e => e !== first)).filter(dictReady);
  const bad = e => dictBad[e] && Date.now() - dictBad[e] < 10 * 60000 ? 1 : 0; // en panne il y a moins de 10 min : l'autre d'abord
  return list.sort((a, b) => bad(a) - bad(b));
}
function dictView() { const a = gdAccount(); return { engine: dictEngine(), claude: dictReady('claude'), google: AGY && a ? a.alias : '' }; }

// Dictee en direct par Google : rouvre un flux quand Google ferme le sien (longue dictee), le texte deja ecrit reste. Rend '' ou la raison de l'echec.
async function gdLive(v) {
  for (let fails = 0; ;) {
    const t0 = Date.now(), S = v.gs = gdStream(v.lang, 0, t => { v.text = t; v.say(); });
    for (const b of v.wait.splice(0)) S.push(b);
    if (v.ending) S.end();
    const r = await S.done;
    v.wait = S.left().concat(v.wait); v.gs = null;
    if (v.text) { v.done = v.full(); v.text = ''; }
    if (v.closed) return '';
    if (r.evicted) return r.err;
    if (r.err && !v.done) return r.err; // rien d'ecrit : l'autre moteur reprend tout le son depuis le debut
    if (!r.err && v.ending && !v.wait.length) return '';
    if ((r.err || Date.now() - t0 < 2000) && ++fails > 3) return r.err || 'Google ferme la dictée sans arrêt';
  }
}
// Un enregistrement entier (dictee faite sans reseau) : meme reponse que sttStream (61)
async function gdFile(buf, lang, pace) {
  let text = ''; const S = gdStream(lang, pace || 60, t => { text = t; });
  for (let i = 0; i < buf.length; i += GD_BPS) S.push(buf.subarray(i, i + GD_BPS));
  S.end(); const r = await S.done;
  return { text, code: r.err || r.roll ? 0 : 1000, err: r.err || (r.roll ? 'coupé par Google' : '') };
}
