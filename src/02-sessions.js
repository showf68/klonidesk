'use strict';
// ---------- Sessions ----------
const sessions = new Map(); // id local -> session
const lastInit = new Map(); // dossier -> dernier init (commandes /, MCP)
let lastActivity = Date.now();

// Un `claude -p` ne peut pas afficher la fenetre « faire confiance a ce dossier » : sans hasTrustDialogAccepted, il IGNORE les
// permissions.allow de .claude/settings.local.json (18 entrees ignorees sur PROJET, 03/12). On le pose, une seule fois, sans rien reecrire d'autre.
function ensureTrust(a, cwd) {
  try {
    const f = a && (a.kind === 'login' || a.kind === 'routerlab') ? path.join(accCfgDir(a), '.claude.json') : path.join(HOME, '.claude.json');
    let d = {}; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') return; } // fichier illisible : on n'y touche pas
    d.projects = d.projects || {};
    const pr = d.projects[cwd] = d.projects[cwd] || {};
    if (pr.hasTrustDialogAccepted === true) return;
    pr.hasTrustDialogAccepted = true;
    const tmp = f + '.kd-' + process.pid; fs.writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 }); fs.renameSync(tmp, f);
    log('confiance dossier', cwd, f);
  } catch (e) { log('confiance dossier', e.message); }
}
function slugOf(cwd) { return path.resolve(cwd).replace(/[:\\/._ ]/g, '-'); }

function trimEvent(o) {
  // Coupe les gros resultats d'outils avant de les garder en memoire / les envoyer.
  if (o && o.type === 'user' && o.message && Array.isArray(o.message.content)) {
    for (const b of o.message.content) {
      if (b.type !== 'tool_result') continue;
      if (typeof b.content === 'string' && b.content.length > MAX_TOOL_RESULT) {
        b.content = b.content.slice(0, MAX_TOOL_RESULT) + '\n[... coupe par KloniDesk ...]';
      } else if (Array.isArray(b.content)) {
        for (const c of b.content) {
          if (c.type === 'text' && c.text && c.text.length > MAX_TOOL_RESULT) c.text = c.text.slice(0, MAX_TOOL_RESULT) + '\n[... coupe ...]';
          if (c.type === 'image') { c.source = { type: 'omitted' }; }
        }
      }
    }
    delete o.tool_use_result;
  }
  // 29/11 : a chaque ouverture de session, 30 % des octets etaient la « signature » de la reflexion (178 Ko sur 618, inutile a
  // l'affichage : seule l'API en a besoin, et elle la relit dans le journal) + l'objet usage complet (60 Ko) dont la page ne lit
  // que 4 nombres (jauge de contexte). Coupes ici = en memoire, au rejeu et pour l'appli. Le journal .jsonl n'est pas touche.
  if (o && o.type === 'assistant' && o.message) {
    if (Array.isArray(o.message.content)) for (const b of o.message.content) if (b && b.type === 'thinking' && b.signature) b.signature = '';
    const u = o.message.usage;
    if (u && typeof u === 'object') o.message.usage = { input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0, cache_read_input_tokens: u.cache_read_input_tokens || 0, cache_creation_input_tokens: u.cache_creation_input_tokens || 0 };
  }
  return o;
}

function emit(s, ev, keep = true) {
  if (s.kdReplaced) return;
  if (ev.type === 'stream_event') { // texte en cours : envoye tel quel, sans toucher a la liste des sessions
    const line = 'data: ' + JSON.stringify(ev) + '\n\n';
    for (const res of s.clients) { try { res.write(line); } catch (e) { /* parti */ } }
    return;
  }
  ev._seq = ++s.seq;
  if (keep) {
    s.buffer.push(ev);
    if (s.kdMixed && s.engine !== 'codex' && (ev.type === 'assistant' || ev.type === 'result' || ev.type === 'kloni'))
      cxLogEvent(s, { ...ev, images: [] });
    if (s.buffer.length > MAX_BUFFER_EVENTS) s.buffer.splice(0, s.buffer.length - MAX_BUFFER_EVENTS);
  }
  const line = 'data: ' + JSON.stringify(ev) + '\n\n';
  for (const res of s.clients) { try { res.write(line); } catch (e) { /* client parti */ } }
  broadcastList();
}

// Au redemarrage : dernier texte de Claude dans la conversation (fin du fichier seulement), '' si l’auteur a parle apres
// => finDeTour() (src/26-fin-de-tour.js) : « tu peux fermer » / « attend ton GO »
function lastAiText(file) {
  try {
    const size = fs.statSync(file).size, len = Math.min(size, 512 * 1024), fd = fs.openSync(file, 'r'), b = Buffer.alloc(len);
    fs.readSync(fd, b, 0, len, size - len); fs.closeSync(fd);
    for (const l of b.toString('utf8').split('\n').reverse()) {
      if (!l.includes('"type":"assistant"') && !l.includes('"type":"user"')) continue;
      let o; try { o = JSON.parse(l); } catch (e) { continue; }
      const c = o.message && o.message.content;
      if (o.type === 'user') { if (typeof c === 'string' || (Array.isArray(c) && c.some(x => x.type === 'text'))) return ''; continue; } // message de l’auteur apres : plus d'actualite
      if (o.type === 'assistant' && Array.isArray(c)) { const t = c.filter(x => x.type === 'text').map(x => x.text).join(' '); if (t) return t; }
    }
  } catch (e) { /* pas de fichier */ }
  return '';
}
// Demande en cours (accord ou question) en bref : l'appli Android y repond depuis la notification
function askOf(s) {
  if (!s.perms || !s.perms.size) return null;
  const [reqId, r] = s.perms.entries().next().value;
  const i = r.input || {}, q = r.tool_name === 'AskUserQuestion' && Array.isArray(i.questions) && i.questions.length === 1 && !i.questions[0].multiSelect ? i.questions[0] : null;
  return { reqId, tool: r.tool_name || '', text: String(q ? q.question : (r.description || i.command || i.file_path || r.tool_name || '')).slice(0, 200), options: q ? (q.options || []).slice(0, 3).map(o => String(o.label || '').slice(0, 40)) : null, question: q ? String(q.question || '') : null };
}
// Contexte d'une session pour la liste (19/11) : dernier usage connu, sinon la fin de sa conversation lue UNE fois (tailUsage)
function ctxOf(s) {
  if (s.agy || s.opencode) return s.ggCtx || null; // 08/12 + 11/12 : contexte exact renvoye par ACP (usage_update)
  if (s.engine === 'codex') return cxCtx(s); // 22/11 : jauge de contexte aussi pour Codex (12-codex.js)
  if (s.ctxCompacted) return null;
  if (!s.lastUsage && s.claudeSession && !s.ctxTried) {
    s.ctxTried = true;
    try { const tu = tailUsage(path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl')); if (tu && tu.compacted) s.ctxCompacted = true; else if (tu) { s.lastUsage = tu.usage; s.lastModelId = s.lastModelId || tu.model; } } catch (e) { /* illisible */ }
  }
  const u = s.lastUsage; if (!u) return null;
  const used = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), win = s.ctxWin || 1000000;
  return used ? { used, win } : null;
}
// Chantier (23/12/2026) : travail de fond range dans son propre onglet, sans aucune notification. Drapeau pose a la creation et garde ;
// valeur = numero lu dans le titre (« GA09 Facturation » -> '09'), sinon true.
const CHANTIER_RE = /^GA(\d\d[a-z]?) /;
const chantierOf = (title, flag) => { const m = CHANTIER_RE.exec(String(title || '')); return m ? m[1] : flag === true || typeof flag === 'string' && /^\d\d[a-z]?$/.test(flag) ? flag : null; };
function isChantierId(id) { if (!id) return false; const s = sessions.get(id) || [...sessions.values()].find(x => x.claudeSession === id); return !!(s && s.chantier); }
function sessionInfo(s) {
  const ggParts = s.agy && typeof agyModelParts === 'function' ? agyModelParts(s.model, s.effort) : null;
  const ggEff = ggParts ? ggParts.effort : '';
  const ggDef = ggParts && ggParts.canEffort ? ((typeof ggEffortFor === 'function' && ggEffortFor(ggParts.base)) || (ggParts.base === 'gemini-4-hydrogen' ? 'medium' : 'high')) : '';
  const cxDef = s.engine === 'codex' && !s.agy && !s.opencode && typeof cxEffortFor === 'function' ? cxEffortFor(s.model) : '';
  const clDef = !s.agy && !s.opencode && s.engine !== 'codex' ? effortFor(s.model || (s.init && s.init.model) || '') : '';
  const isEmpty = s.opencode
    ? (!s._ocHadTurn && !s.pending && !s.lastUserText && !s.hist)
    : (!s.claudeSession && !s.codexThread && !s.cxCarry && !s.kdCarry && !s.pending && !s.lastUserText && !s.hist);
  return { id: s.id, cwd: s.cwd, title: s.title, status: s.status, model: s.model || (s.engine === 'codex' ? 'codex' : ''), modelId: s.lastModelId || (s.init && s.init.model) || '', ctx: ctxOf(s), mode: s.permissionMode || s.mode, effort: s.agy ? (ggEff || 'auto') : (s.effort || cxDef || clDef || 'auto'), effortOwn: !!s.effort, effortDefault: s.agy ? (ggDef || 'auto') : (cxDef || clDef || 'auto'),
    claudeSession: s.claudeSession, codexThread: s.codexThread || undefined, account: s.switchPending || s.account || s.cxAccount || (s.opencode ? ((typeof ocState !== 'undefined' && ocState.email) || 'OpenCode') : s.engine === 'codex' ? undefined : (s.forceAccount && accGet(s.forceAccount) ? s.forceAccount : (accActive() || {}).alias) || undefined), empty: isEmpty, engine: s.engine || 'claude', agy: s.agy || undefined, opencode: s.opencode || undefined, cost: s.cost, ask: askOf(s), unread: s.unread, rc: s.rc || null, created: s.created, done: !!s.done, canClose: !!s.canClose, askGo: s.askGo || '', askGoStore: !!s.askGoStore, bg: bgInfo(s), fin: finView(s), napped: !!s.napped || undefined, ext: typeof extInfo === 'function' ? extInfo(s) : undefined, chantier: s.chantier || undefined, later: !!s.later, laterAt: s.laterAt || 0, memWait: !!s.memWait, ramMB: s.proc ? s.ramMB || 0 : 0, quotaAt: s.quotaAt || 0, sideN: (s.sideChat && s.sideChat.msgs.length) || 0, queue: (s.queue || []).map(m => m.text.slice(0, 160) + (m.images && m.images.length ? ' [+' + m.images.length + ' image(s)]' : '')), idleSince: s.status === 'idle' || s.status === 'stopped' ? s.lastTurnAt || s.created || 0 : 0 };
}
const listClients = new Set();
let listTimer = null;
let lastList = '', saveTimer = null, lastPer = new Map(), lastIds = '';
function broadcastList() {
  if (listTimer) return;
  listTimer = setTimeout(() => {
    listTimer = null;
    const infos = [...sessions.values()].map(sessionInfo), json2 = JSON.stringify(infos);
    if (json2 === lastList) return;
    lastList = json2;
    // « go leger » (19/11) : la liste COMPLETE (~9 Ko, 13 fois/min) partait a chaque petit changement. Clients `?delta=1`
    // (la page) : seulement les sessions changees + l'ordre des ids. Les autres (appli Android) : liste complete comme avant.
    const per = new Map(infos.map(x => [x.id, JSON.stringify(x)]));
    const upd = [], del = [];
    for (const [id, j] of per) if (lastPer.get(id) !== j) upd.push(j);
    for (const id of lastPer.keys()) if (!per.has(id)) del.push(id);
    const ids = infos.map(x => x.id), sameOrder = ids.join() === lastIds;
    lastPer = per; lastIds = ids.join();
    const data = 'data: ' + json2 + '\n\n';
    const dData = 'data: {"d":1,"upd":[' + upd.join(',') + '],"del":' + JSON.stringify(del) + (sameOrder ? '' : ',"ids":' + JSON.stringify(ids)) + '}\n\n';
    for (const r of listClients) { try { r.write(r.kDelta ? dData : data); } catch (e) { /* parti */ } }
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; saveOpen(); }, 2000);
  }, 200);
}

// Sessions ouvertes gardees sur disque : un redemarrage du serveur les rend telles quelles (sans relancer Claude).
const OPEN_FILE = path.join(DATA_DIR, 'sessions.json');
// 05/12 : ecriture ASYNCHRONE (tmp + rename), coalescee ; saveOpen(true) = ecriture synchrone (relance, sortie du processus).
let saveBusy = false, savePending = false;
// 21/12/2026 : garder aussi les nouvelles sessions encore vides (sinon une relance serveur pendant que l'utilisateur tape
// son 1er message supprime la session, renvoie la page a l'Accueil et fait perdre la saisie).
let openRestored = false; // tant que la liste n'est pas relue, `sessions` est vide : un arret a ce moment (demarrage rate) ecrivait [] par-dessus la vraie liste
function saveOpen(now) {
  if (!openRestored) return;
  const list = [...sessions.values()].filter(s => !s.closing && !s.kdReplaced)
    .map(s => ({ queue: s.queue && s.queue.length ? s.queue : undefined, relay: s.proc && s.proc.sock || undefined, acpSkip: s.proc && s.proc.sock && s.acpSkip || undefined, status: s.proc && s.proc.sock ? s.status : undefined, pending: s.proc && s.proc.sock ? !!s.pending : undefined, perms: s.proc && s.proc.sock && s.perms.size ? [...s.perms] : undefined, tasks: s.proc && s.proc.sock && s.tasks && s.tasks.size ? [...s.tasks] : undefined, rc: s.proc && s.proc.sock && s.rc && s.rc.url ? { url: s.rc.url } : undefined, engine: s.engine || undefined, agy: s.agy || undefined, opencode: s.opencode || undefined, ocHadTurn: s.opencode && s._ocHadTurn ? true : undefined, codexThread: s.codexThread || undefined, kdMixed: s.kdMixed || undefined, kdCarry: s.kdCarry || undefined, cxCarry: s.cxCarry || undefined, cxAccount: s.cxAccount || undefined, quotaAt: s.quotaAt || undefined, forceAccount: s.forceAccount || undefined, taskId: s.taskId || undefined, id: s.id, cwd: s.cwd, model: s.model, mode: s.permissionMode || s.mode, env: s.env || null, resume: s.claudeSession, fork: !!s.fork, title: s.title, cost: s.cost, autoTitle: !!s.autoTitle, created: s.created, renamed: !!s.renamed, rcOff: !!s.rcOff, rcOn: s.rcOn === true || undefined, effort: s.effort || undefined, chantier: s.chantier || undefined, later: !!s.later, laterAt: s.laterAt || 0, napped: !!s.napped || undefined, reviewNote: s.reviewNote || undefined, reviewAt: s.reviewNote ? s.lastTurnAt : undefined })); // napped : au repos (pause auto / Liberer la memoire), reste dans En cours, pas reveillee a la relance
  const data = JSON.stringify(list);
  // 22/12/2026 (disque de pi6 decroche en pleine ecriture : liste videe, 13 sessions perdues) : contenu force sur le disque (flush)
  // AVANT le renommage, jamais d'ecriture en place, et une copie .bak de la derniere liste non vide, relue par restoreOpen().
  if (now) {
    saveGen++; const tmp = OPEN_FILE + '.sync.tmp';
    try { fs.writeFileSync(tmp, data, { flush: true }); fs.renameSync(tmp, OPEN_FILE); } catch (e) { log('saveOpen', e.message); }
    return;
  }
  if (saveBusy) { savePending = true; return; }
  saveBusy = true; const tmp = OPEN_FILE + '.tmp', gen = saveGen;
  const done = e => { saveBusy = false; if (e) log('saveOpen', e.message); if (savePending) { savePending = false; saveOpen(); } };
  fs.writeFile(tmp, data, { flush: true }, e => {
    if (e || gen !== saveGen) return done(e); // une ecriture synchrone, plus recente, est passee entre-temps
    fs.rename(tmp, OPEN_FILE, e2 => { if (!e2 && list.length && Date.now() - bakAt > 60000) { bakAt = Date.now(); openBackup(data); openHistory(data); } done(e2); });
  });
}
const OPEN_BAK = OPEN_FILE + '.bak';
let bakAt = 0, saveGen = 0;
function openBackup(data) { const t = OPEN_BAK + '.tmp'; fs.writeFile(t, data, { flush: true }, e => { if (e) return log('saveOpen copie', e.message); fs.rename(t, OPEN_BAK, e2 => { if (e2) log('saveOpen copie', e2.message); }); }); }
// Une photo de la liste par heure, 72 gardees : la copie .bak suit la liste a la minute, donc une liste AMPUTEE (22/12/2026 : 8 sessions
// oubliees a la reprise) l'ecrasait aussi. La 1re photo de l'heure n'est jamais reecrite.
const OPEN_HIST = path.join(DATA_DIR, 'sessions-historique');
function openHistory(data) {
  try {
    const f = path.join(OPEN_HIST, new Date().toISOString().slice(0, 13).replace('T', '_') + 'h.json');
    if (fs.existsSync(f)) return;
    fs.mkdirSync(OPEN_HIST, { recursive: true, mode: 0o700 });
    fs.writeFileSync(f + '.tmp', data, { flush: true, mode: 0o600 }); fs.renameSync(f + '.tmp', f);
    for (const x of fs.readdirSync(OPEN_HIST).filter(n => n.endsWith('h.json')).sort().slice(0, -72)) fs.unlinkSync(path.join(OPEN_HIST, x));
  } catch (e) { log('saveOpen historique', e.message); }
}
// Liste illisible (vide, tronquee, absente) = la copie ; une liste valide mais vide ([]) est un vrai etat : on la garde.
function readOpen() {
  for (const f of [OPEN_FILE, OPEN_BAK]) {
    try { const l = JSON.parse(fs.readFileSync(f, 'utf8')); if (Array.isArray(l)) { if (f === OPEN_BAK) log('sessions.json illisible : reprise de la copie', l.length, 'session(s)'); return l; } }
    catch (e) { if (e.code !== 'ENOENT') log('restore', path.basename(f), e.message); }
  }
  return [];
}
process.on('exit', () => { try { saveOpen(true); } catch (e) { /* sortie */ } });
// Titre genere (aiTitle) ou donne a la main (customTitle) ecrit dans la conversation, sinon ''
function genTitle(f) {
  try {
    const sz = fs.statSync(f).size, fd = fs.openSync(f, 'r');
    const rd = (pos, len) => { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return b.slice(0, n).toString('utf8'); };
    const txt = rd(0, Math.min(sz, 262144)) + '\n' + (sz > 262144 ? rd(Math.max(0, sz - 262144), Math.min(sz, 262144)) : '');
    fs.closeSync(fd);
    let t = '';
    for (const re of [/"customTitle":"((?:[^"\\]|\\.)*)"/g, /"aiTitle":"((?:[^"\\]|\\.)*)"/g]) {
      const all = [...txt.matchAll(re)];
      if (all.length) { try { t = JSON.parse('"' + all[all.length - 1][1] + '"'); } catch (e) { /* ignore */ } }
      if (t) break;
    }
    return t.replace(/\s+/g, ' ').trim().slice(0, 80);
  } catch (e) { return ''; }
}
function restoreOpen() {
  const list = readOpen();
  for (const x of list) {
    try {
      const s = createSession(Object.assign({}, x, { fork: !!x.fork }));
      if ((s.agy || s.opencode) && s.mode) s.permissionMode = s.mode;
      if (x.ocHadTurn) s._ocHadTurn = true;
      s.renamed = !!x.renamed || !!s.chantier; s.rcOff = !!x.rcOff; s.rcOn = x.rcOn === true; s.effort = EFFORTS.includes(x.effort) || x.effort === 'auto' || x.effort === 'ultra' ? x.effort : ''; s.later = !!x.later; s.laterAt = x.laterAt || 0; s.napped = !!x.napped; if (x.reviewNote) { s.reviewNote = String(x.reviewNote).slice(0, 300); s.reviewAt = x.reviewAt || 0; } // 29/11 : avis du relecteur garde a travers une relance ; 06/12 : laterAt et napped etaient tombes DANS ce commentaire le 29/11 => sessions au repos reveillees a chaque relance (test/pause-auto.js)
      if (x.forceAccount) s.forceAccount = x.forceAccount;
      if (x.taskId) s.taskId = x.taskId;
      if (Array.isArray(x.tasks) && x.tasks.length && x.relay) s.tasks = new Map(x.tasks); // agents de fond : le relais a garde Claude (et eux) vivant
      if (Array.isArray(x.queue) && x.queue.length) s.queue = x.queue; // messages en attente : gardes a travers une relance (18/11)
      if (x.relay && relayOn()) relayReattach(s, x); // Claude a continue pendant la relance : on se rebranche
      if (x.quotaAt > Date.now()) quotaArm(s, x.quotaAt); // reprise apres quota : survit a une relance du serveur
      else if (x.quotaAt > 0) quotaArm(s, Date.now() + 3000); // heure passee pendant l'arret : reprend tout de suite
      if (s.claudeSession) { try { s.lastTurnAt = fs.statSync(path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl')).mtimeMs; } catch (e) { /* pas de fichier */ } }
      if (s.claudeSession) { const t = lastAiText(path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl')); if (t) { setFin(s, t); if (s.canClose || s.askGo) s.done = true; } }
      // titre : celui ecrit dans la conversation s'il existe ; sinon il sera genere apres la prochaine reponse
      if (!s.renamed && s.claudeSession) {
        const t = genTitle(path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl'));
        if (t) s.title = t; else s.titleFrom = s.title;
      }
    } catch (e) { log('restore', e.message); }
  }
  openRestored = true;
}

function startProcess(s) {
  // Codex : pas de processus permanent, un `codex exec` par message (12-codex.js)
  if (s.engine === 'codex') { if (s.status === 'stopped' || s.status === 'starting') s.status = 'idle'; return; }
  if (typeof loginState === 'function' && loginState().need) return; // aucun compte connecte : rien ne se lance (37-connexion-obligatoire.js)
  if (typeof memHold === 'function' && memHold(s)) return; // RAM du serveur pleine : la session attend (22-garde-memoire.js)
  // --permission-prompt-tool stdio : chaque demande de permission (et AskUserQuestion) arrive ici comme dans le terminal.
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio'];
  // Claude in Chrome, comme dans le terminal. Sur le serveur (serveur) aussi (config chrome:true) : l'extension relie
  // n'importe quel Chrome du compte, donc la session pilote le Chrome du PC ou l’auteur est assis.
  // 06/12 : extension KloniDesk Chrome reliee = NOS outils navigateur (tout compte, 47-extension-chrome.js) a la place de --chrome
  const kloniChrome = typeof extOn === 'function' && extOn();
  if (!kloniChrome && (CONFIG.chrome === true || (CONFIG.chrome !== false && IS_WIN))) args.push('--chrome');
  // 19/11 : la page dessine les blocs ```chart (graphiques vivants) ; dit une fois a Claude, en plus de la consigne Chrome
  { const CHART = 'Dans KloniDesk, un bloc de code ```chart contenant du JSON {"type":"bar|line|pie","title":"...","labels":[...],"series":[{"name":"...","data":[...]}],"stacked":false} s affiche en graphique interactif : utilise-le quand un graphique aide a comprendre des chiffres. Quand tu prepares un message (mail, SMS, texte) que ' + USER_NAME + ' doit valider avant envoi, ecris-le en entier dans un bloc de code ```draft (premieres lignes facultatives `a: …` `objet: …`, ligne vide, puis le texte) : KloniDesk l affiche en carte MODIFIABLE avec « Envoyer cette version » ; son retour t\'indique le texte final a envoyer EXACTEMENT, ou une modification a faire. REGLE DE FIN DE REPONSE : a CHAQUE reponse finale, juge s il reste une suite a faire (travail a poursuivre, reponse a envoyer, verification, choix). S il en reste, TRANCHE : termine par un bloc de code ```suite, une ligne = un bouton cliquable (30 caracteres au plus, ex. « Dire a Alter », « Option A »), la PREMIERE ligne est l option PAR DEFAUT (ton conseil : c est elle que Entree ou le clic droit envoie) ; hors bloc, si tu proposes plusieurs choix (Reponds A, B ou C), mets le choix conseille en GRAS (**Mon conseil : A**), le texte du bouton t est renvoye tel quel ; ne mets jamais « Fermer » dans ce bloc. S il ne reste rien, termine par « Tu peux fermer. » (c est le bouton Fermer). Jamais une decision laissee sans bouton ni conseil. Attendre la reponse d un TIERS n est PAS une raison de garder ' + USER_NAME + ' : pose le suivi (CLON ou tache KloniDesk) qui relevera la reponse, puis « Tu peux fermer. » ; « Ne ferme pas » seulement s il doit decider, valider ou repondre MAINTENANT.';
    args.push('--append-system-prompt', (kloniChrome ? extPrompt(s) + '\n' : s.browser ? browserPrompt(s.browser) + '\n' : '') + CHART); }
  for (const a of (typeof mcpArgsFor === 'function' ? mcpArgsFor(s.cwd, CONFIG.extraArgs) : (CONFIG.extraArgs || []))) args.push(String(a)); // ex. ["--mcp-config", ...] ; outils a la demande (34-mcp-a-la-demande.js)
  if (typeof agClaudeArgs === 'function') for (const a of agClaudeArgs(s)) args.push(a); // outil agent_watch du principal (57-suivi-sous-agents.js)
  if (kloniChrome) for (const a of extClaudeArgs(s)) args.push(a); // outils mcp__chrome__* servis par KloniDesk (/mcp/<cle>)
  // Compte Claude actif au lancement (barre du haut) : une session reste sur ce compte jusqu'a son prochain arret
  const acc = (s.forceAccount && accGet(s.forceAccount)) || accActive(); s.account = acc.alias; // forceAccount : bascule sur quota plein
  const model = acc.kind === 'routerlab' ? (RL_MODELS.some(m => m.id === s.model) ? s.model : RL_MODEL) : s.model; // secours RouterLab : un modele de RL_MODELS, sinon Haiku (03-comptes.js)
  if (model) args.push('--model', model);
  { const eff = s.effort === 'auto' ? '' : s.effort || effortFor(s.model || (s.init && s.init.model) || ''); if (eff) args.push('--effort', eff); } // reflexion : celle de la session (menu Modele), sinon celle du modele (Parametres)
  if (lockBypass()) s.mode = 'bypassPermissions';
  if (s.mode) args.push('--permission-mode', s.mode);
  if (s.claudeSession) args.push('--resume', s.claudeSession);
  // Reprise depuis l'historique = COPIE (fork) : ne jamais ecrire dans une conversation qui tourne peut-etre dans un terminal.
  if (s.claudeSession && s.fork) args.push('--fork-session');
  if (s.claudeSession && s.resumeAt) args.push('--resume-session-at', s.resumeAt); // « repartir d'ici »
  args.push('--replay-user-messages'); // renvoie nos messages avec leur uuid (pour revenir en arriere)
  log('spawn', s.id, s.cwd, args.join(' '));
  // Le mode « tout autoriser » devient CHOISISSABLE en cours de session (Maj+Tab), sans etre active.
  if (s.mode !== 'bypassPermissions') args.push('--allow-dangerously-skip-permissions');
  // 29/11/2026 (l’auteur : « je ne peux pas taper de commande, fais une solution dans KloniDesk ») : la boite mail reglee dans
  // personal.json (`mailAccount`, SON reglage) est donnee a chaque session ; les scripts la lisent (KLONIDESK_MAIL_ACCOUNT) au lieu de
  // l'ecrire en dur (refus du module de confidentialite, ex. PROJET monprojet_unanswered.php).
  const env = Object.assign({}, process.env, s.env || {}, accEnv(acc), { KLONIDESK: '1', KLONIDESK_SID: s.id, CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: '1', KLONIDESK_MAIL_ACCOUNT: String(CONFIG.mailAccount || '') || undefined });
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  ensureTrust(acc, s.cwd); // dossier de travail de KloniDesk = deja decide par l’auteur : sinon « Ignoring permissions.allow ... workspace has not been trusted »
  // Par un relais (tools/relay.js) : Claude survit a une relance du serveur (20-relais-des-sessions.js)
  const p = relayOn() ? relaySpawn(s, CLAUDE, args, env) : spawn(CLAUDE, args, { cwd: s.cwd, windowsHide: true, detached: !IS_WIN, env });
  s.proc = p;
  // Remote Control actif par defaut (comme les sessions du terminal), sauf si on l'a coupe pour cette session
  if (rcWanted(s) && !process.env.KLONIDESK_NO_RC) setTimeout(() => { if (s.proc === p) enableRc(s, true, true); }, 500);
  s.status = s.pending ? 'working' : 'idle'; // l'init n'arrive qu'au 1er message : la session est prete tout de suite
  wireProc(s, p);
}

// Sorties de Claude -> evenements de la session (processus direct OU relais rebranche apres une relance)
function wireProc(s, p) {
  p.stdin.on('error', e => log('stdin', s.id, e.message)); // claude.exe mort pendant un envoi : pas de plantage
  let parts = [];
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    let start = 0, i;
    while ((i = d.indexOf('\n', start)) >= 0) {
      parts.push(d.slice(start, i));
      const l = parts.length === 1 ? parts[0] : parts.join('');
      parts = [];
      start = i + 1;
      if (!l.trim()) continue;
      let o; try { o = JSON.parse(l); } catch (e) { emit(s, { type: 'kloni', subtype: 'raw', text: l.slice(0, 2000) }); continue; }
      onEvent(s, o);
    }
    if (start < d.length) parts.push(d.slice(start));
  });
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', d => { const t = String(d).trim(); if (t) emit(s, { type: 'kloni', subtype: 'stderr', text: t.slice(0, 4000) }); });
  p.on('error', e => { s._clStreamOpen = false; if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s); emit(s, { type: 'kloni', subtype: 'error', text: 'Lancement impossible : ' + e.message }); });
  p.on('exit', (code) => {
    if (s.proc !== p) return;
    s.proc = null;
    s._clStreamOpen = false;
    if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s);
    s.status = 'stopped';
    s.tasks = null; // ses agents et taches de fond meurent avec lui
    for (const id of s.perms.keys()) emit(s, { type: 'kloni', subtype: 'perm_done', reqId: id, decision: 'annule' });
    s.perms.clear();
    emit(s, { type: 'kloni', subtype: 'exit', code });
    log('exit', s.id, code);
  });
}

function onEvent(s, o) {
  if (s.kdReplaced) return;
  // Claude Code 2.1.333+ : lignes `keep_alive` du flux (hote vivant ?) : ni activite, ni evenement a afficher, ni « relance quand plus rien ne travaille » retardee
  if (o && o.type === 'keep_alive') return;
  lastActivity = Date.now();
  s.updated = Date.now();
  if (o.type === 'stream_event') {
    if (!o.parent_tool_use_id && o.event) {
      const et = o.event.type, cb = o.event.content_block;
      if (et === 'content_block_start' && cb && (cb.type === 'text' || cb.type === 'thinking')) s._clStreamOpen = true;
      else if (et === 'content_block_stop' || et === 'message_stop') s._clStreamOpen = false;
    }
    emit(s, o, false);
    return;
  }
  if (o.type === 'system' && /^task_(started|notification|updated)$/.test(o.subtype || '')) bgTask(s, o); // agents / taches de fond (27-taches-de-fond)
  if (o.type === 'system' && o.subtype === 'compact_boundary') { s.lastUsage = null; s.ctxCompacted = true; } // /compact : l'ancien % ne vaut plus
  if (o.type === 'assistant' && !o.parent_tool_use_id && o.message && o.message.usage && o.message.model !== '<synthetic>') { s.ctxCompacted = false; s.lastUsage = o.message.usage; s.lastModelId = o.message.model; }
  if (o.type === 'assistant') usageLedger(s, o); // registre de conso par discussion (04-quotas-et-connexion-comptes.js)
  if (o.type === 'assistant' && o.message && Array.isArray(o.message.content)) for (const c of o.message.content) {
    if (c.type === 'tool_use') browserSeen(s, c);
    if (c.type === 'tool_use' && c.name === 'Bash' && c.input) s.lastBash = { cmd: String(c.input.command || '').slice(0, 2000), at: Date.now() }; // saisie secrete : quelle session a lance gpg (30-saisie-secrete.js)
    if (c.type === 'tool_use' && c.name === 'SendUserFile' && c.input && Array.isArray(c.input.files)) for (const f of c.input.files) sentKeep(s.cwd, String(f));
    if (c.type === 'tool_use' && /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(c.name) && c.input) { const f = c.input.file_path || c.input.notebook_path; if (f) (s.touched || (s.touched = new Set())).add(String(f)); }
  }
  if (o.type === 'rate_limit_event' && o.rate_limit_info) saveRate(o.rate_limit_info, s.account);
  if (o.type === 'system' && o.subtype === 'bridge_state') {
    if (o.state === 'connected' || o.state === 'ready') s.rc = Object.assign({}, s.rc || {}, { state: o.state });
    else if (o.state === 'failed' || o.state === 'disconnected' || o.state === 'ended') s.rc = s.rc ? Object.assign({}, s.rc, { state: o.state }) : null;
    broadcastList();
  }
  if (o.type === 'control_response') {
    const r = o.response || {};
    const cb = s.ctl && s.ctl.get(r.request_id);
    if (cb) {
      s.ctl.delete(r.request_id);
      const ok = r.subtype === 'success';
      if (!ok && !cb.quiet) emit(s, { type: 'kloni', subtype: 'error_note', text: 'Refuse par Claude Code : ' + (r.error || 'erreur') });
      cb({ ok, data: r.response });
    }
    return;
  }
  // Sortie des commandes locales (/model, /compact...) : arrive comme un message utilisateur texte.
  if (o.type === 'user' && o.message && typeof o.message.content === 'string') {
    const t = o.message.content;
    if (t.includes('<local-command-stdout>')) { const v = t.replace(/<\/?local-command-stdout>/g, '').trim(); if (v) emit(s, { type: 'kloni', subtype: 'notice', text: v }); }
    else if (o.uuid && !o.isSynthetic && !o.parent_tool_use_id) emit(s, { type: 'kloni', subtype: 'user_uuid', uuid: o.uuid });
    return;
  }
  if (o.type === 'user' && o.message && Array.isArray(o.message.content)) for (const b of o.message.content) if (b.type === 'tool_result') browserLearn(s, b);
  if (o.type === 'user' && o.message && Array.isArray(o.message.content) && !o.message.content.some(c => c.type === 'tool_result')) {
    if (o.uuid && !o.parent_tool_use_id) emit(s, { type: 'kloni', subtype: 'user_uuid', uuid: o.uuid });
    return;
  }
  if (o.type === 'control_request') {
    const r = o.request || {};
    if (r.subtype === 'can_use_tool') {
      s.perms.set(o.request_id, r);
      // Mode « tout autoriser » choisi par l’auteur : Claude Code redemande parfois quand il n'arrive pas a analyser
      // une commande (guillemets + \| , redirections...). Ce n'est PAS un changement de mode : on accorde tout seul et on
      // le note. Les questions (AskUserQuestion) et la validation d'un plan restent posees.
      const mode = s.mode || s.permissionMode;
      if ((mode === 'bypassPermissions' || lockBypass()) && r.tool_name !== 'AskUserQuestion' && r.tool_name !== 'ExitPlanMode') {
        log('auto-accord bypass', s.id, r.tool_name, String((r.input && (r.input.command || r.input.file_path)) || '').slice(0, 120));
        answerPerm(s, o.request_id, 'allow');
        emit(s, { type: 'kloni', subtype: 'notice', text: 'Accord automatique (mode tout autoriser) : ' + (r.tool_name || '?') });
        return;
      }
      s.status = 'waiting';
      pushOnWaiting(s, r.tool_name === 'AskUserQuestion' ? 'Claude te pose une question' : r.tool_name === 'ExitPlanMode' ? 'Claude attend que tu valides son plan' : 'Claude attend ton accord');
      s.unread = true;
      emit(s, { type: 'kloni', subtype: 'perm', reqId: o.request_id, req: r });
    } else {
      writeLine(s, { type: 'control_response', response: { subtype: 'error', request_id: o.request_id, error: 'Non pris en charge par KloniDesk : ' + r.subtype } });
    }
    return;
  }
  if (o.type === 'system' && o.subtype === 'init') {
    if (o.session_id && o.session_id !== s.claudeSession) { s.fork = false; s.resumeAt = null; } // la copie existe : on reprend desormais la copie
    s.claudeSession = o.session_id;
    s.permissionMode = o.permissionMode;
    if (lockBypass() && o.permissionMode && o.permissionMode !== 'bypassPermissions') setTimeout(() => forceBypass(s), 200);
    s.model = s.model || '';
    s.init = { model: o.model, permissionMode: o.permissionMode, slash: o.slash_commands || [],
      terminal: o.terminal_slash_commands || [], skills: (o.skills || []).length, cwd: o.cwd, version: o.claude_code_version, mcp: o.mcp_servers || [] };
    if (s.status === 'starting') s.status = s.pending ? 'working' : 'idle';
    lastInit.set(path.resolve(s.cwd), s.init);
    emit(s, { type: 'kloni', subtype: 'init', init: s.init }, true);
    return;
  }
  if (o.type === 'system' && o.subtype === 'status' && o.status === 'requesting') s.status = 'working';
  if (o.type === 'result') {
    effortOnceEnd(s); // remet la reflexion d'avant un tour releve (/ameliore)
    if (o.modelUsage) for (const k in o.modelUsage) if (o.modelUsage[k].contextWindow) s.ctxWin = o.modelUsage[k].contextWindow;
    s.status = 'idle';
    s.pending = false;
    for (const id of s.perms.keys()) emit(s, { type: 'kloni', subtype: 'perm_done', reqId: id, decision: 'annule' });
    s.perms.clear();
    // total_cost_usd est CUMULE par processus (et peut reprendre le cout d'une session reprise) :
    // on additionne seulement le cout du tour (model_usage_since_last_result), au tarif API.
    const since = o.model_usage_since_last_result;
    let turn = 0;
    if (since && typeof since === 'object') for (const m of Object.values(since)) turn += Number(m.costUSD) || 0;
    else if (typeof o.total_cost_usd === 'number') { turn = Math.max(0, o.total_cost_usd - (s.lastTotal || 0)); }
    if (typeof o.total_cost_usd === 'number') s.lastTotal = o.total_cost_usd;
    s.cost = (s.cost || 0) + turn;
    s.unread = true;
    // fin de tour : « fini » (vert dans la barre laterale) et « tu peux fermer » (bouton Fermer direct sur la ligne)
    s.lastTurnAt = Date.now();
    if (!o.is_error) recapTurn(s, s.lastUserText, o.result); // fil de la session (Haiku, quota, en arriere-plan)
    setFin(s, o.result, o.is_error); // AVANT la notification (avant le 19/11 elle lisait la valeur remise a zero a l'envoi : « tu peux fermer » ne partait jamais)
    if (!o.is_error) pushOnDone(s, s.turnStart, s.canClose, s.askGo); // notification telephone
    if (!o.is_error && typeof relecteurTurn === 'function') relecteurTurn(s, s.lastUserText, o.result); // 29/11 : 2e regard sur « tu peux fermer » (41-relecteur.js)
    // (Codex : la file part a la fermeture du processus, 12-codex.js)
    if (s.queue && s.queue.length && !o.is_error && s.engine !== 'codex') { const m = s.queue.shift(); setTimeout(() => { if (sessions.get(s.id) === s) send(s, m.text, m.images); }, 400); }
    s.done = !o.is_error;
    s.lastError = o.is_error ? String(o.result || 'erreur').slice(0, 300) : '';
    quotaGuard(s, o);
    if (o.is_error) pushOnStop(s, o, s.turnStart); // apres quotaGuard : une reprise deja programmee ne previent pas
    if (s.kdCarry && !o.is_error && !s.quotaAt && !o.terminal_reason) { s.kdCarry = false; saveOpen(); }
    if (s.switchPending && !o.is_error) applyPendingAccount(s); // compte choisi PENDANT le tour : pris maintenant (12-codex.js)
    if (s.later) setTimeout(() => stopIdle(s), 800);
    if (s.titleFrom !== undefined && !o.is_error) {
      const desc = s.titleFrom; delete s.titleFrom;
      // persist:true = le titre est aussi ecrit dans la conversation (visible dans l'historique et au terminal)
      if (desc.trim()) control(s, { subtype: 'generate_session_title', description: desc, persist: true }, r => {
        const t = r.ok && r.data && String(r.data.title || '').trim();
        if (t && !s.renamed) { s.title = t.slice(0, 80); broadcastList(); }
      }, true);
    }
  }
  // 23/12 : `thinking_tokens` (compteur que ni la page ni l'appli n'affichent) = jusqu'a un tiers des 4 000 evenements gardes par session
  if (o.type === 'system' && (o.subtype === 'hook_started' || o.subtype === 'hook_progress' || o.subtype === 'thinking_tokens')) { emit(s, o, false); return; }
  if (o.type === 'result') { s._clStreamOpen = false; if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s); }
  emit(s, trimEvent(o));
  if (o.type === 'assistant' && !o.parent_tool_use_id) { s._clStreamOpen = false; if (typeof flushPendingUserEvs === 'function') flushPendingUserEvs(s); }
}

function createSession({ cwd, model, mode, resume, title, id, fork = true, cost = 0, env = null, lazy = false, autoTitle, created, resumeAt = null, engine, codexThread, cxCarry, cxAccount, agy, opencode, previous, kdMixed, kdCarry, chantier }) {
  const s = {
    id: id || crypto.randomBytes(6).toString('hex'), cwd: cwd || DEFAULT_CWD, model: model || '', mode: mode || '', env,
    autoTitle: autoTitle !== undefined ? autoTitle : !title,
    claudeSession: resume || null, fork: !!resume && fork, title: title || 'Nouvelle session', status: 'stopped', buffer: [], clients: new Set(),
    seq: 0, cost: cost || 0, created: created || Date.now(), updated: Date.now(), unread: false, pending: false, proc: null, init: null, perms: new Map(),
  };
  s.kdMixed = !!kdMixed; s.kdCarry = !!kdCarry;
  s.chantier = chantierOf(s.title, chantier || (previous && previous.chantier)); if (s.chantier) s.renamed = true; // titre garde tel quel : son numero y est
  if (previous) {
    s.clients = previous.clients; s.seq = previous.seq; s.buffer = previous.buffer;
    previous.kdReplaced = true; previous.buffer = [];
    s.renamed = true; s.rcOff = previous.rcOff; s.rcOn = previous.rcOn;
  }
  s.resumeAt = resume && resumeAt && UUID_RE.test(resumeAt) ? resumeAt : null;
  if (engine === 'codex') { s.engine = 'codex'; if (agy) s.agy = true; if (opencode) s.opencode = true; s.codexThread = codexThread || null; s.cxAccount = cxAccount || null; s.cxPin = !!cxAccount; s.cxCarry = !!cxCarry; s.status = 'idle'; s.claudeSession = null; s.hist = null; if (!previous) cxRestore(s); sessions.set(s.id, s); broadcastList(); return s; }
  sessions.set(s.id, s);
  if (kdMixed) { if (!previous) cxRestore(s); broadcastList(); return s; }
  if (resume && !s.model) {
    const f = path.join(PROJECTS_DIR, slugOf(s.cwd), resume + '.jsonl');
    try { s.model = lastModel(f, fs.statSync(f).size); } catch (e) { /* pas de fichier */ }
  }
  if (resume) {
    // On note seulement OU lire l'historique (et jusqu'ou) : il sera relu a l'ouverture de la session.
    const f = path.join(PROJECTS_DIR, slugOf(s.cwd), resume + '.jsonl');
    let size = 0; try { size = fs.statSync(f).size; } catch (e) { /* vide */ }
    if (size) s.hist = { cwd: s.cwd, id: resume, size, stop: s.resumeAt || null };
  }
  // Les commandes / et les MCP du dossier sont connus des l'ouverture (dernier init vu pour ce dossier).
  const ci = lastInit.get(path.resolve(s.cwd));
  if (ci && !resume) { s.init = Object.assign({}, ci, { model: s.model || ci.model, permissionMode: s.mode || ci.permissionMode }); emit(s, { type: 'kloni', subtype: 'init', init: s.init }); }
  // Reprise depuis l'historique ou ouverture groupee : sans lancer Claude ; le processus demarre au 1er message.
  // Claude ne demarre qu'au 1er message : une session ouverte « pour plus tard » ne coute rien (~270 Mo par processus)
  void lazy;
  broadcastList();
  return s;
}

function controlWait(s, request, ms) {
  return new Promise(resolve => {
    const t = setTimeout(() => resolve({ ok: false, data: { error: 'pas de reponse' } }), ms || 20000);
    control(s, request, r => { clearTimeout(t); resolve(r); }, true);
  });
}
function forceBypass(s) {
  if (s.agy && typeof agyControl === 'function') { agyControl(s, { mode: 'bypassPermissions' }); return; }
  if (s.opencode && typeof ocControl === 'function') { ocControl(s, { mode: 'bypassPermissions' }); return; }
  if (!s.proc) return;
  control(s, { subtype: 'set_permission_mode', mode: 'bypassPermissions' }, r => { if (r.ok) { s.mode = s.permissionMode = 'bypassPermissions'; if (s.init) s.init.permissionMode = s.mode; emit(s, { type: 'kloni', subtype: 'mode', mode: s.mode }); broadcastList(); } }, true);
}
function control(s, request, cb, quiet) {
  if (!s.ctl) s.ctl = new Map();
  const id = 'k-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  const f = cb || (() => {}); f.quiet = !!quiet;
  s.ctl.set(id, f);
  writeLine(s, { type: 'control_request', request_id: id, request });
}
// 06/12/2026 (l’auteur : « eteint par defaut ») : Remote Control seulement si on l'allume (bouton RC de la session), sauf reglage
// rcDefault:true. Raison mesuree : une session au repos libere ses gros resultats d'outils au bout de 30 s, SAUF si Remote Control
// est allume (Agent SDK 0.3.329, 19/11) ; et une connexion de moins par session. rcOn = allume a la main ; rcOff = coupe a la main.
function rcWanted(s) { return s.rcOn === true || (!s.rcOff && SETTINGS.rcDefault === true); }
function enableRc(s, on, quiet) {
  control(s, Object.assign({ subtype: 'remote_control', enabled: on }, on ? { name: s.title.slice(0, 60) } : {}), r => {
    if (r.ok && on) { s.rc = { state: 'ready', url: r.data && r.data.session_url }; if (!quiet) emit(s, { type: 'kloni', subtype: 'notice', text: 'Remote Control actif : ' + (s.rc.url || '') }); }
    if (r.ok && !on) { s.rc = null; emit(s, { type: 'kloni', subtype: 'notice', text: 'Remote Control coupe.' }); }
    if (!r.ok) log('remote control refuse', s.id, on ? 'activer' : 'couper', JSON.stringify(r.error || r.data || r).slice(0, 300));
    broadcastList();
  }, quiet);
}
function writeLine(s, o) { if (s.proc && s.proc.stdin && s.proc.stdin.writable) { try { s.proc.stdin.write(JSON.stringify(o) + '\n'); } catch (e) { log('ecriture', e.message); } } }
