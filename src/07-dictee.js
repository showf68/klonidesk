'use strict';
// ---------- Dictee vocale : Claude Code (voice_stream, ci-dessous) ou Google (64-dictee-google.js), au choix dans Parametres ----------
// Le jeton OAuth du CLI est lu sur CE PC et envoye UNIQUEMENT a api.anthropic.com (son emetteur).
const voices = new Map();
// 25/11 (« la dictee marche plus ») : on lisait TOUJOURS la connexion du compte principal (~/.claude). Depuis que les sessions
// tournent sur un AUTRE compte, plus personne ne renouvelle ce jeton : expire au bout de 8 h, la dictee tombait (« erreur ws », code 1006)
// jusqu'au prochain renouvellement par hasard. On prend la connexion du compte ACTIF (celle que les sessions gardent fraiche), sinon
// la premiere encore valable parmi les autres comptes, sinon un jeton longue duree (setup-token), sinon l'environnement.
function oauthToken() {
  const fresh = c => c && c.accessToken && (!c.expiresAt || c.expiresAt > Date.now() + 30000);
  try {
    const list = (ACC && ACC.list || []).filter(a => !a.pending);
    const order = list.filter(a => a.alias === ACC.active).concat(list.filter(a => a.alias !== ACC.active && a.kind !== 'token'), list.filter(a => a.alias !== ACC.active && a.kind === 'token'));
    for (const a of order) { const c = accCreds(a); if (fresh(c)) return c.accessToken; }
  } catch (e) { /* comptes illisibles : repli ci-dessous */ }
  if (CONFIG.claudeToken !== true) return null; // 06/12 : version publique, voir accCreds (src/03)
  try { return JSON.parse(fs.readFileSync(path.join(HOME, '.claude', '.credentials.json'), 'utf8')).claudeAiOauth.accessToken; } catch (e) { return process.env.CLAUDE_CODE_OAUTH_TOKEN || null; } // serveur (serveur) : jeton setup-token dans l'environnement
}
// 12/12 : vocabulaire de la dictee. `keyterms` = mots que le STT doit reconnaitre ; `fixes` = corrections apres coup (mot mal entendu -> bon mot).
// Modifiable sans toucher au code : DATA_DIR/dictee-mots.json  { "keyterms": [...], "fixes": { "haiku": "ICALL" } }
const DICT_DEFAUT = { keyterms: ['ICALL', 'KloniDesk', 'Klonimus', 'Vmail', 'CLOK', 'Asterisk', 'Metikout'], fixes: { 'haiku': 'ICALL', 'i-call': 'ICALL', 'icall': 'ICALL', 'i call': 'ICALL', 'aïe call': 'ICALL' } };
function dictVocab() {
  let u = {}; try { u = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'dictee-mots.json'), 'utf8')); } catch (e) { /* pas de fichier : defauts */ }
  return { keyterms: [].concat(DICT_DEFAUT.keyterms, Array.isArray(u.keyterms) ? u.keyterms : []).filter(x => typeof x === 'string' && x.trim()).slice(0, 50), fixes: Object.assign({}, DICT_DEFAUT.fixes, u.fixes && typeof u.fixes === 'object' ? u.fixes : {}) };
}
// « haiku » = presque toujours ICALL dans la bouche de l'utilisateur, SAUF quand il parle du modele Claude Haiku (modele, Claude, Sonnet, Opus,
// un numero de version derriere) : la, on ne touche a rien (12/12 : « je dis Haiku, tu ecris ICALL »).
const HAIKU_MODELE_AVANT = /(mod[eè]le|model|claude|sonnet|opus|anthropic|tier|petit|rapide)\s+(?:de\s+|d'|du\s+|le\s+|the\s+)?(?:\S+\s+)?$/i;
// Google ne prend aucun vocabulaire (champs context et preCursorText essayes le 24/12, sans effet) et ecrit KloniDesk comme il l'entend :
// « Clonie Desk », « Clounidesk », « Clônidèsque », « lonidesques ». Aucun mot francais, anglais ou allemand n'a cette forme.
const KLONI_ENTENDU = /(^|[^\p{L}\p{N}])[ckg]?l[oôuû]+n+[iîy]e?[ -]?d[eèé]s[ckq]\p{L}*/giu;
function dictFix(t, fixes) {
  t = t.replace(KLONI_ENTENDU, '$1KloniDesk');
  for (const k of Object.keys(fixes)) {
    if (!k.trim()) continue;
    const re = new RegExp('(^|[^\\p{L}\\p{N}])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'giu');
    t = t.replace(re, (m, a, off, whole) => {
      if (k.toLowerCase() === 'haiku') {
        const before = whole.slice(Math.max(0, off - 40), off + a.length), after = whole.slice(off + m.length, off + m.length + 8);
        if (HAIKU_MODELE_AVANT.test(before) || /^\s*(\d|4|5|v\d)/.test(after)) return m;
      }
      return a + fixes[k];
    });
  }
  return t;
}
// Une dictee : le moteur choisi (reglage dictEngine, 64) ; s'il tombe avant d'avoir ecrit un mot, l'autre reprend tout le son garde (`all`).
const DICT_KEEP = 32000 * 120; // son garde pour la reprise : 2 min au plus, jete des le premier mot ecrit
function voiceStart(lang) {
  const plan = dictPlan();
  if (!plan.length) throw new Error('Aucun moteur de dictée : connectez un compte Google ou Claude');
  const v = { id: crypto.randomBytes(8).toString('hex'), lang: /^[a-z]{2}$/.test(String(lang || '')) ? lang : 'fr', vocab: dictVocab(), plan, engine: '', ws: null, gs: null, clients: new Set(), queue: [], pending: null, wait: [], all: [], allN: 0, text: '', done: '', closed: false, t: Date.now(), last: Date.now() };
  v.send = ev => { if (typeof ev.text === 'string') ev.text = dictFix(ev.text, v.vocab.fixes); const line = 'data: ' + JSON.stringify(ev) + '\n\n'; for (const r of v.clients) { try { r.write(line); } catch (e) { /* parti */ } } v.queue.push(line); if (v.queue.length > 200) v.queue.splice(0, v.queue.length - 50); };
  v.full = () => (v.done + (v.text ? ' ' + v.text : '')).trim();
  v.say = final => { if (v.all && v.full()) { v.all = null; delete dictBad[v.engine]; } v.send(final ? { type: 'text', text: v.full(), final: true } : { type: 'text', text: v.full() }); };
  v.max = setTimeout(() => voiceStop(v), 30 * 60 * 1000); // coupe-circuit serveur a 30 min (12/12 : etait 5 min = coupure au milieu d'une longue dictee) : la page rouvre alors une nouvelle dictee toute seule (12/12), sinon le micro restait « allume » dans le vide
  v.mute = setInterval(() => { if (Date.now() - v.last > 90000) voiceStop(v); }, 15000); // onglet ferme : ne pas occuper l'unique dictee de Google
  voices.set(v.id, v);
  voiceNext(v, '');
  return v;
}
function voiceNext(v, err) {
  if (v.closed) return;
  if (v.engine && err) { if (!GD_PRIS.test(err) && err !== DICT_VIDE) dictBad[v.engine] = Date.now(); // occupe n'est pas en panne
    log('dictee', v.id, v.engine, 'en panne :', err); }
  const from = v.engine, eng = v.all && v.plan.shift(); // du texte est deja ecrit : pas de reprise au milieu, la page rouvre une dictee
  if (!eng) { if (err) v.send({ type: 'error', text: err }); return voiceEnd(v); }
  v.engine = eng;
  v.send({ type: 'engine', engine: eng, name: DICT_NOM[eng], from: from ? DICT_NOM[from] : '' });
  if (eng === 'claude') { v.pending = v.all.slice(); voiceClaude(v); }
  else { v.wait = v.all.slice(); gdLive(v).then(e => voiceNext2(v, e), e => voiceNext2(v, e.message)); }
}
function voiceNext2(v, err) { if (err) voiceNext(v, err); else voiceFin(v); }
// Fin normale mais AUCUN mot alors qu'on a parle (1,5 s et plus, pas du silence) : l'autre moteur reprend le son. Un service peut se taire au lieu de refuser.
function voiceFin(v) {
  if (!v.closed && v.all && v.plan.length && v.allN > 48000 && v.all.some(b => !gdQuiet(b))) return voiceNext(v, DICT_VIDE);
  voiceEnd(v);
}
function voiceEnd(v) {
  if (v.closed) return;
  v.closed = true; clearInterval(v.keep); clearInterval(v.mute); clearTimeout(v.max); clearTimeout(v.cap);
  if (v.gs) v.gs.end();
  log('dictee', v.id, v.engine, 'fin', v.why || '', 'morceaux', v.nChunks || 0, 'octets', v.nBytes || 0, 'texte', v.full().length);
  v.send({ type: 'end', text: v.full() });
  setTimeout(() => voices.delete(v.id), 30000);
}
function voiceClaude(v) {
  const tok = oauthToken();
  if (!tok) return voiceNext(v, 'Pas de connexion Claude sur ce serveur');
  const q = new URLSearchParams({ encoding: 'linear16', sample_rate: '16000', channels: '1', endpointing_ms: '300', utterance_end_ms: '1000', language: v.lang, use_conversation_engine: 'true' });
  for (const t of v.vocab.keyterms) q.append('keyterms', t);
  const ws = v.ws = new WebSocket(STT_URL + '?' + q, { headers: { Authorization: 'Bearer ' + tok, 'User-Agent': 'claude-cli/KloniDesk (external, cli)', 'x-app': 'cli' } });
  let err = '';
  ws.onopen = () => { for (const c of v.pending || []) ws.send(c); v.pending = null; };
  ws.onmessage = m => {
    let o; try { o = JSON.parse(String(m.data)); } catch (e) { return; }
    if (o.type === 'TranscriptText' || o.type === 'TranscriptInterim') { v.text = o.data || ''; v.say(); }
    else if (o.type === 'TranscriptEndpoint') { if (v.text) v.done = (v.done ? v.done + ' ' : '') + v.text; v.text = ''; v.say(true); if (v.ending) setTimeout(() => voiceShutClaude(v), 120); }
    else if (o.type === 'TranscriptError' || o.type === 'error') { err = o.description || o.message || o.error_code || 'erreur'; if (v.all && v.plan.length) { try { ws.close(); } catch (e) { /* ferme */ } } else v.send({ type: 'error', text: err }); }
  };
  ws.onerror = e => { const why = (e && (e.message || (e.error && e.error.message))) || ''; log('dictee', v.id, 'erreur ws', why); err = err || 'Connexion au service vocal impossible'; if (!(v.all && v.plan.length)) v.send({ type: 'error', text: err }); };
  ws.onclose = e => {
    clearInterval(v.keep); v.why = 'code ' + (e && e.code);
    if (err && v.engine === 'claude' && v.all && v.plan.length) return voiceNext(v, err);
    if (v.engine !== 'claude') return; // l'autre moteur a deja repris
    if (err) dictBad.claude = Date.now();
    voiceFin(v);
  };
  v.keep = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'KeepAlive' })); }, 8000);
  if (v.ending) voiceStopClaude(v); // reprise apres Google, micro deja coupe
}
function voiceChunk(v, buf) {
  v.nChunks = (v.nChunks || 0) + 1; v.nBytes = (v.nBytes || 0) + buf.length; v.last = Date.now();
  if (v.closed) return;
  if (v.all) { v.all.push(buf); v.allN += buf.length; while (v.allN > DICT_KEEP) v.allN -= v.all.shift().length; }
  if (v.engine === 'google') { if (!v.gs || !v.gs.push(buf)) v.wait.push(buf); }
  else if (v.ws && v.ws.readyState === 1) v.ws.send(buf); else if (v.pending) v.pending.push(buf);
}
function voiceStop(v) {
  if (v.stopping || v.closed) return;
  v.stopping = true; clearInterval(v.keep); if (v.gs) v.gs.bye = true; // la dictee suivante attend celle-ci au lieu de trouver Google occupe
  setTimeout(() => {
    v.ending = true;
    if (v.engine === 'google') { if (v.gs) v.gs.end(); } else voiceStopClaude(v);
  }, 220); // les derniers morceaux de voix encore en route
  v.cap = setTimeout(() => { if (v.engine === 'google') voiceEnd(v); }, 14000);
}
// la fermeture demandee met jusqu'a 2 s a etre confirmee par le service : on n'attend pas pour rendre le texte (24/12)
function voiceShutClaude(v) { try { v.ws.close(); } catch (e) { /* ferme */ } setTimeout(() => { if (v.engine === 'claude') voiceFin(v); }, 250); }
function voiceStopClaude(v) {
  const ws = v.ws, shut = () => voiceShutClaude(v);
  const fin = () => {
    try { ws.send(JSON.stringify({ type: 'CloseStream' })); } catch (e) { /* ferme */ }
    // 12/12 : on attend le TranscriptEndpoint (les derniers mots arrivent APRES CloseStream). Rien de provisoire en attente = 1,2 s suffisent ;
    // un texte provisoire en cours = jusqu'a 3 s. (L'ancienne fermeture a 250 ms perdait les derniers mots.)
    setTimeout(shut, v.text ? 3000 : 1200);
  };
  if (ws.readyState === 1) fin(); else ws.addEventListener('open', fin);
  setTimeout(shut, 3400);
}

// Apercu d'une image pour la bulle : l'image elle-meme si legere, sinon la miniature envoyee par la page (12/12)
function imgPreview(im) { if (im.data.length < 600000) return 'data:' + im.type + ';base64,' + im.data; return typeof im.thumb === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(im.thumb) && im.thumb.length < 150000 ? im.thumb : null; }
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
// Le type annonce vient du NOM du fichier : un PNG nomme .jpg (captures, WhatsApp) faisait refuser tout le message par Google (« image header format does not match »). On lit l'image elle-meme.
const imgReal = d => d.startsWith('iVBORw0KGgo') ? 'image/png' : d.startsWith('/9j/') ? 'image/jpeg' : d.startsWith('R0lGOD') ? 'image/gif' : d.startsWith('UklGR') ? 'image/webp' : '';
const imgClean = images => (images || []).filter(im => im && typeof im.data === 'string').map(im => { const t = imgReal(im.data); return t && t !== im.type ? Object.assign({}, im, { type: t }) : im; }).filter(im => IMG_TYPES.includes(im.type)).slice(0, 10);
// Evite de couper un bloc texte/reflexion au milieu d'un mot quand un message utilisateur est envoye en plein flux :
// on transmet tout de suite au modele, et la bulle s'insere proprement a la fin du bloc courant (live + rejeu F5).
function flushPendingUserEvs(s) {
  if (!s || !s._pendingUserEvs || !s._pendingUserEvs.length) return 0;
  const list = s._pendingUserEvs.splice(0);
  for (const item of list) {
    emit(s, item.ev);
    if (item.logEv && typeof cxLogEvent === 'function') cxLogEvent(s, item.logEv);
  }
  return list.length;
}
function emitOrDeferUserEv(s, uev, withCxLog, isOpen) {
  const logEv = withCxLog ? Object.assign({}, uev, { images: [] }) : null;
  if (isOpen) {
    (s._pendingUserEvs || (s._pendingUserEvs = [])).push({ ev: uev, logEv });
    return true;
  }
  emit(s, uev);
  if (logEv && typeof cxLogEvent === 'function') cxLogEvent(s, logEv);
  return false;
}
function send(s, text, images) {
  effortOnceBegin(s, text); // reflexion relevee pour ce tour (skills EFFORT_ONCE, 10-superchrome.js)
  if (s.quotaTimer || s.quotaAt) { clearTimeout(s.quotaTimer); s.quotaTimer = null; s.quotaAt = 0; } // on a ecrit : la reprise automatique est annulee
  s.quotaHit = false;
  if (s.later) { s.later = false; s.laterAt = 0; saveOpen(); broadcastList(); }
  // Google (agy acp) en plein tour : injection directe sans interrompre (comme Claude Code).
  // 13/12 : OpenCode (opencode acp) refuse un 2e session/prompt concurrent (perte silencieuse prouvee dans opencode.db) -> passe par la file s.queue et part des la fin du tour (ou tout de suite sur « Envoyer maintenant » via session/cancel).
  if (s.engine === 'codex' && s.agy && !s.opencode && s.acpBusy && s.acpReady && s.acpProc && s.codexThread) {
    const flushFn = typeof agyFlushStream === 'function' && agyFlushStream;
    const injFn = typeof agyInject === 'function' && agyInject;
    if (injFn) {
      const isOpen = !!(s.acpStream && s.acpStream.openIdx !== null);
      if (!isOpen && flushFn && s.acpStream) flushFn(s);
      images = imgClean(images);
      s.lastUserText = text;
      const uev = { type: 'kloni', subtype: 'user', ts: new Date().toISOString(), text, images: images.map(imgPreview).filter(Boolean), nimg: images.length };
      emitOrDeferUserEv(s, uev, true, isOpen);
      injFn(s, text, images);
      return;
    }
  }
  // Codex (app-server turn/steer) en plein tour : injection directe sans interrompre (comme Claude Code et Google).
  if (s.engine === 'codex' && !s.opencode && !s.agy && typeof cxAppCanSteer === 'function' && cxAppCanSteer(s)) {
    const isOpen = !!(s.cxStream && s.cxStream.openIdx !== null);
    if (!isOpen && typeof cxAppFlushStream === 'function' && s.cxStream) cxAppFlushStream(s);
    images = imgClean(images);
    s.lastUserText = text;
    const uev = { type: 'kloni', subtype: 'user', ts: new Date().toISOString(), text, images: images.map(imgPreview).filter(Boolean), nimg: images.length };
    emitOrDeferUserEv(s, uev, true, isOpen);
    cxAppSteer(s, text, images);
    return;
  }
  // Codex (exec) ou ACP encore en demarrage : un 2e tour en parallele casserait le fil -> le message attend la fin du tour
  if (s.engine === 'codex' && ((s.agy || s.opencode) ? s.acpBusy : (s.cxApp ? s.cxBusy : (s.proc || s.cxLive)))) { (s.queue || (s.queue = [])).push({ text, images: images || [], at: Date.now() }); broadcastList(); return; }
  // 23/12 : RAM pleine = une session Google / OpenCode sans processus attend aussi (avant : garde reservee a Claude, un agy de 270 Mo partait quand meme)
  if ((s.agy || s.opencode) && !s.acpProc && !s.acpStarting && typeof memHold === 'function' && memHold(s)) { memDefer(s, text, images); return; }
  s.napped = false; // pause auto levee par un message (15-arret-et-taches.js napIdle)
  if (!s.proc) { startProcess(s); if (!s.proc && s.engine !== 'codex') { memDefer(s, text, images); return; } } // RAM pleine : le message attend
  s.lastUserText = text; // pour le fil de la session
  images = imgClean(images);
  if (s.autoTitle) { s.autoTitle = false; s.title = (text || '(image)').replace(/\s+/g, ' ').slice(0, 60); s.titleFrom = (text || '').slice(0, 1500); }
  if (s.later) { s.later = false; s.laterAt = 0; }
  s.pending = true;
  s.status = 'working';
  s.unread = false; s.done = false; s.canClose = false; s.reviewNote = ''; s.askGo = ''; s.askGoStore = false; s.askGoIci = false; s.askGoAmp = false; s.finChoices = []; s.finPick = ''; s.lastTurnAt = Date.now(); s.turnStart = Date.now();
  const uev = { type: 'kloni', subtype: 'user', ts: new Date().toISOString(), text, images: images.map(imgPreview).filter(Boolean), nimg: images.length };
  if (s.kdCarry) text = kdResumePrompt(s, text);
  if (s.engine === 'codex') { emit(s, uev); cxLogEvent(s, Object.assign({}, uev, { images: [] })); cxSend(s, text, images); return; }
  emitOrDeferUserEv(s, uev, false, !!s._clStreamOpen);
  const content = images.length
    ? images.map(im => ({ type: 'image', source: { type: 'base64', media_type: im.type, data: im.data } })).concat(text ? [{ type: 'text', text }] : [])
    : text;
  writeLine(s, { type: 'user', message: { role: 'user', content } });
}

// Reponse a une demande de permission : allow | always (regles proposees par Claude Code) | deny.
function answerPerm(s, reqId, decision, message, answers) {
  if (s.agy && typeof agyAnswerPerm === 'function') return agyAnswerPerm(s, reqId, decision, message, answers);
  if (s.opencode && typeof ocAnswerPerm === 'function') return ocAnswerPerm(s, reqId, decision, message, answers);
  const r = s.perms.get(reqId);
  if (!r) return false;
  s.perms.delete(reqId);
  let response;
  if (decision === 'deny') response = { behavior: 'deny', message: message || "Refuse par l'utilisateur" };
  else {
    const input = Object.assign({}, r.input || {});
    if (answers && typeof answers === 'object') input.answers = answers;
    response = { behavior: 'allow', updatedInput: input };
    if (decision === 'always' && Array.isArray(r.permission_suggestions)) response.updatedPermissions = r.permission_suggestions;
  }
  writeLine(s, { type: 'control_response', response: { subtype: 'success', request_id: reqId, response } });
  if (!s.perms.size) s.status = 'working';
  emit(s, { type: 'kloni', subtype: 'perm_done', reqId, decision, answers: answers || null });
  return true;
}

function interrupt(s) {
  if (s.engine === 'codex') return cxInterrupt(s);
  if (!s.proc) return;
  writeLine(s, { type: 'control_request', request_id: 'int-' + Date.now(), request: { subtype: 'interrupt' } });
}

// Tue claude.exe ET ses enfants (serveurs MCP, shells) : p.kill() seul laisse les enfants orphelins sous Windows.
function killTree(p) {
  if (!p || p.exitCode !== null || !p.pid) return;
  killPid(p.pid);
}
function killPid(pid) {
  if (IS_WIN) { try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) { /* deja mort */ } return; }
  try { process.kill(-pid, 'SIGKILL'); } catch (e) { try { process.kill(pid, 'SIGKILL'); } catch (e2) { /* deja mort */ } }
}
// Nom et heure de demarrage d'un processus (pour ne jamais tuer un PID reutilise)
function procInfo(pid) {
  try {
    if (IS_WIN) {
      const w = execFileSync('powershell', ['-NoProfile', '-Command', "$p=Get-Process -Id " + Number(pid) + " -ErrorAction Stop; $p.ProcessName + '|' + ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds()"], { encoding: 'utf8', windowsHide: true, timeout: 8000 }).trim().split('|');
      return { name: w[0], start: Number(w[1]) };
    }
    const name = fs.readFileSync('/proc/' + Number(pid) + '/comm', 'utf8').trim();
    const ticks = Number(fs.readFileSync('/proc/' + Number(pid) + '/stat', 'utf8').split(') ')[1].split(' ')[19]);
    const boot = Number((fs.readFileSync('/proc/stat', 'utf8').match(/btime (\d+)/) || [])[1]);
    return { name, start: (boot + ticks / 100) * 1000 };
  } catch (e) { return { name: '', start: 0 }; }
}
// Libere la memoire : une session sans activite depuis 60 min rend son processus (reprise auto au prochain message).
// Reveille une session arretee (processus Claude + Remote Control), seulement en mode « sessions eveillees »
// 18/11 : plus de reveil quand la RAM depasse le seuil d'avertissement (c'est ce reveil de TOUTES les sessions qui a sature serveur)
function wake(s) { if (s.engine !== 'codex' && keepAlive() && !s.later && !s.napped && !s.proc && sessions.get(s.id) === s && !s.closing && !(typeof memLast !== 'undefined' && !IS_WIN && memLast.pct >= memCfg('warn'))) startProcess(s); }
function stopIdle(s) {
  const p = s.proc || s.acpProc || s.cxApp;
  if (!p || s.status === 'working' || s.status === 'waiting' || s.acpBusy || s.acpStarting || s.cxBusy || s.cxStarting) return;
  flushPendingUserEvs(s);
  s.proc = null; s.acpProc = null; s.acpReady = false; s.cxApp = null; s.cxAppReady = false; s.cxTurnId = null; s.status = 'stopped';
  try { p.stdin.end(); } catch (e) { /* ferme */ }
  setTimeout(() => killTree(p), 3000);
  broadcastList(); // « en pause » dans la barre laterale ; rien dans la conversation
}

function closeSession(s) {
  flushPendingUserEvs(s);
  // 12/12 : journal de TOUTES les fermetures (moteur, a-t-elle un journal/fil a rouvrir ?) : « une session a disparu de Recentes » devient verifiable
  try { fs.appendFileSync(path.join(DATA_DIR, 'closed-log.jsonl'), JSON.stringify({ at: new Date().toISOString(), id: s.id, engine: s.engine || 'claude', title: (s.title || '').slice(0, 80), cwd: s.cwd, status: s.status, claudeSession: s.claudeSession || null, codexThread: s.codexThread || null, agy: !!s.agy, opencode: !!s.opencode, reopenable: !!(s.claudeSession || s.codexThread) }) + '\n'); } catch (e) { /* journal facultatif */ }
  if (typeof closedEngRemember === 'function') { try { closedEngRemember(s); } catch (e) { /* jamais bloquant */ } } // Codex / Google : reste dans « Recentes » (08-historique.js)
  if (typeof extSessionClosed === 'function') { try { extSessionClosed(s); } catch (e) { /* jamais bloquant */ } } // ses onglets Chrome partent aussi (47-extension-chrome.js)
  if (typeof sideSessionClosed === 'function') { try { sideSessionClosed(s); } catch (e) { /* jamais bloquant */ } } // Side Chat isole (60-side-chat.js)
  if (s.proc) { try { s.proc.stdin.end(); } catch (e) { /* deja ferme */ } const p = s.proc; setTimeout(() => killTree(p), 3000); }
  for (const r of s.clients) { try { r.end(); } catch (e) { /* parti */ } }
  sessions.delete(s.id);
  broadcastList();
}
