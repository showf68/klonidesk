'use strict';
// ---------- Relais des sessions : Claude survit a une relance du serveur (17/11, GO l’auteur) ----------
// Avant : Claude etait un processus ENFANT du serveur, parlant par ses tuyaux ; relancer le serveur (bouton rouge,
// mise a jour) coupait les tours en cours ET les questions en attente. Maintenant tools/relay.js lance Claude et
// garde ses tuyaux ; le serveur s'y branche par un canal local. RelayProc imite un ChildProcess (stdin, stdout,
// stderr, pid, exitCode, 'exit', 'error') : le reste du code ne voit pas la difference.
// CONFIG.relay === false : ancien fonctionnement (processus enfant direct).
const net = require('net'), { EventEmitter } = require('events');
const RELAY_DIR = path.join(DATA_DIR, 'relays');
let relayKeep = false; // relance pour mise a jour en cours : les relais restent, on ne signale aucune fin de session
const relayOn = () => CONFIG.relay !== false;
function relayPath(id) {
  if (IS_WIN) return '\\\\.\\pipe\\klonidesk-' + crypto.createHash('sha1').update(DATA_DIR).digest('hex').slice(0, 8) + '-' + id;
  return path.join(RELAY_DIR, id + '.sock');
}
class RelayProc extends EventEmitter {
  constructor(sock) {
    super();
    this.sock = sock; this.pid = 0; this.exitCode = null; this.c = null; this.ready = false; this.q = [];
    const self = this, mk = () => Object.assign(new EventEmitter(), { setEncoding() {} });
    this.stdout = mk(); this.stderr = mk();
    this.stdin = Object.assign(new EventEmitter(), {
      get writable() { return self.exitCode === null; },
      write(d) { self.send({ i: String(d) }); return true; },
      end() { self.send({ end: 1 }); },
    });
  }
  send(m) { const l = JSON.stringify(m) + '\n'; if (this.ready && this.c && !this.c.destroyed) this.c.write(l); else this.q.push(l); }
  kill() { this.send({ kill: 1 }); }
  // Se brancher au relais (essais pendant `ms` : le relais neuf met un instant a ouvrir son canal)
  attach(ms) {
    const t0 = Date.now();
    const go = () => {
      const c = net.connect(this.sock); let parts = [];
      c.setEncoding('utf8');
      c.on('data', d => {
        let start = 0, i;
        while ((i = d.indexOf('\n', start)) >= 0) {
          parts.push(d.slice(start, i));
          const l = parts.length === 1 ? parts[0] : parts.join('');
          parts = [];
          start = i + 1;
          if (!l) continue;
          let m; try { m = JSON.parse(l); } catch (e) { continue; }
          if (m.pid !== undefined) { this.pid = m.pid; if (!this.ready) { this.ready = true; this.c = c; const q = this.q; this.q = []; for (const x of q) c.write(x); this.emit('attached'); } }
          if (m.o !== undefined) this.stdout.emit('data', m.o);
          if (m.e !== undefined) this.stderr.emit('data', m.e);
          if (m.x !== undefined && this.exitCode === null) { this.exitCode = m.x; this.emit('exit', m.x); }
        }
        if (start < d.length) parts.push(d.slice(start));
      });
      c.on('error', e => {
        if (this.ready) return;
        if (Date.now() - t0 < ms) setTimeout(go, 250);
        else { this.exitCode = -1; this.emit('error', new Error('relais injoignable : ' + e.message)); this.emit('exit', -1); }
      });
      c.on('close', () => {
        if (!this.ready || this.c !== c || this.exitCode !== null || relayKeep) return;
        this.exitCode = -2; this.emit('exit', null); // relais perdu (tue a la main...) : la session s'arrete proprement
      });
    };
    go();
    return this;
  }
}
// Lancer Claude par un relais neuf
function relaySpawn(s, cmd, args, env) {
  fs.mkdirSync(RELAY_DIR, { recursive: true });
  const sock = relayPath(s.id + '-' + Date.now().toString(36));
  const spec = path.join(RELAY_DIR, s.id + '-' + crypto.randomBytes(4).toString('hex') + '.json');
  fs.writeFileSync(spec, JSON.stringify({ cmd, args, cwd: s.cwd, env }), { mode: 0o600 }); // jetons du compte : efface par le relais
  spawn(process.execPath, [path.join(__dirname, 'tools', 'relay.js'), sock, spec], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  // Un lancement simultané de plusieurs moteurs peut retarder la création du socket.
  // Les reconnexions à un ancien relais gardent leur délai court.
  return new RelayProc(sock).attach(45000);
}
// Relance du serveur : rebrancher une session dont le relais tourne encore (sauvee dans sessions.json)
function relayReattach(s, x) {
  const p = new RelayProc(x.relay);
  s.proc = p; s.status = x.status === 'working' || x.status === 'waiting' ? x.status : 'idle'; s.pending = !!x.pending;
  if ((s.agy && typeof agyWireProc === 'function') || (s.opencode && typeof ocWireProc === 'function')) {
    s.acpProc = p; s.acpReady = true; s.acpSkip = !!x.acpSkip; s.acpSeq = 1000; s.acpWait = new Map();
    s.cxTurn = s.cxTurn || 1; s.acpMsgSeq = s.acpMsgSeq || 0;
    s.acpBusy = s.status === 'working' || s.status === 'waiting';
    s.acpOrphanPrompt = s.acpBusy; // un prompt lance AVANT la relance tourne peut-etre encore (id inconnu de acpWait)
    if (s.acpBusy) s.cxLive = p;
    if (s.opencode) ocWireProc(s, p); else agyWireProc(s, p);
  } else wireProc(s, p);
  p.once('attached', () => {
    log('relais rebranche', s.id, x.relay);
    // questions / accords en attente : remis tels quels (la page et l'appli les reaffichent)
    for (const [id, req] of x.perms || []) { s.perms.set(id, req); emit(s, { type: 'kloni', subtype: 'perm', reqId: id, req }); }
    if (s.perms.size) s.status = 'waiting';
    // Remote Control (19/11) : l'etat n'etait pas garde => apres chaque relance du serveur la page affichait « RC coupe »
    // et rien ne le rallumait. On reprend l'adresse gardee ; sinon (ancienne sauvegarde) on le rallume, sauf si coupe expres.
    if (!s.agy && !s.opencode) {
      if (x.rc && x.rc.url) s.rc = { state: 'ready', url: x.rc.url };
      else if (rcWanted(s) && !process.env.KLONIDESK_NO_RC) setTimeout(() => { if (s.proc === p && !s.rc) enableRc(s, true, true); }, 800);
    }
    broadcastList();
  });
  p.on('error', () => { if (x.status === 'working' || x.status === 'waiting') emit(s, { type: 'kloni', subtype: 'error_note', text: 'KloniDesk a ete relance et cette session n’a pas pu etre reprise : ecris « continue ».' }); });
  p.attach(3000);
}

// ---------- Fichiers envoyes par Claude (outil SendUserFile) : une COPIE gardee pour les ecouter / voir ensuite ----------
// Mesure 17/11 : un son envoye depuis /tmp, puis efface par Claude (« j'ai supprime les copies temporaires ») => plus rien
// a lire. On copie au moment de l'envoi (50 Mo max), index DATA_DIR/sent/index.json (500 derniers), /api/file sert la copie.
const SENT_DIR = path.join(DATA_DIR, 'sent'), SENT_INDEX = path.join(SENT_DIR, 'index.json');
let sentIdx = null;
function sentLoad() { if (!sentIdx) { try { sentIdx = JSON.parse(fs.readFileSync(SENT_INDEX, 'utf8')); } catch (e) { sentIdx = {}; } } return sentIdx; }
function sentKeep(cwd, f) {
  try {
    const full = path.resolve(cwd || DEFAULT_CWD, f), st = fs.statSync(full);
    if (!st.isFile() || st.size > 50e6 || /[\\/](\.git|\.ssh|conf|secrets?|\.env)([\\/]|$)/i.test(full)) return;
    fs.mkdirSync(SENT_DIR, { recursive: true });
    const copy = path.join(SENT_DIR, crypto.randomBytes(6).toString('hex') + '-' + path.basename(full).replace(/[^\w.-]/g, '_'));
    fs.copyFileSync(full, copy);
    const idx = sentLoad(); idx[full] = copy;
    const keys = Object.keys(idx); for (const k of keys.slice(0, Math.max(0, keys.length - 500))) { try { fs.unlinkSync(idx[k]); } catch (e) { /* deja parti */ } delete idx[k]; }
    fs.writeFileSync(SENT_INDEX, JSON.stringify(idx));
  } catch (e) { log('fichier envoye', f, e.message); }
}
function sentCopy(full) { const c = sentLoad()[full]; return c && fs.existsSync(c) ? c : null; }

// ---------- Chrome de chaque PC MEMORISE (18/11) ----------
// « Il me demande a chaque fois quel navigateur choisir » : les Chrome relies au compte s'appellent « Browser 1 / 2 » dans
// list_connected_browsers (le nom donne a la connexion n'y figure pas) => la consigne « celui dont le nom contient PC-C »
// echouait et chaque session repassait par switch_browser. KloniDesk retient l'identifiant (deviceId) du Chrome choisi pour
// un PC : select_browser explicite, ou switch_browser puis list_connected_browsers (inUse). Sessions suivantes : direct.
const BROWSERS_FILE = path.join(DATA_DIR, 'browsers.json');
let browserIds = null;
let browserMtime = -1;
function browserGet(pc) {
  // relu si le fichier a change (pose a la main, ou par une autre instance)
  let m = 0; try { m = fs.statSync(BROWSERS_FILE).mtimeMs; } catch (e) { /* absent */ }
  if (!browserIds || m !== browserMtime) { browserMtime = m; try { browserIds = JSON.parse(fs.readFileSync(BROWSERS_FILE, 'utf8')); } catch (e) { browserIds = browserIds || {}; } }
  return browserIds[String(pc || '').toUpperCase()] || '';
}
function browserRemember(pc, id) {
  if (!pc || !/^[\w-]{8,80}$/.test(String(id || '')) || browserGet(pc) === id) return;
  browserIds[String(pc).toUpperCase()] = id;
  try { fs.writeFileSync(BROWSERS_FILE, JSON.stringify(browserIds)); } catch (e) { /* disque */ }
  log('chrome memorise', pc, id);
}
function browserSeen(s, c) {
  (s.toolNames || (s.toolNames = new Map())).set(c.id, c.name);
  (s.toolInputs || (s.toolInputs = new Map())).set(c.id, c.input || {}); if (s.toolInputs.size > 400) s.toolInputs.delete(s.toolInputs.keys().next().value); // pour « Autoriser et reprendre »
  if (/select_browser$/.test(c.name) && c.input && c.input.deviceId && s.browser) browserRemember(s.browser, String(c.input.deviceId));
}
function browserLearn(s, b) {
  const name = s.toolNames && s.toolNames.get(b.tool_use_id); if (!name || !s.browser || b.is_error) return;
  const text = typeof b.content === 'string' ? b.content : (b.content || []).map(x => x.text || '').join('\n');
  if (/switch_browser$/.test(name) && /Selected browser/i.test(text)) s.browserSwitched = true;
  if (/list_connected_browsers$/.test(name) && s.browserSwitched) {
    try { const a = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)); const u = a.filter(x => x && x.inUse); if (u.length === 1) { browserRemember(s.browser, u[0].deviceId); s.browserSwitched = false; } } catch (e) { /* pas du JSON */ }
  }
}
function browserPrompt(pc) {
  const id = browserGet(pc);
  const base = 'Claude in Chrome : plusieurs Chrome sont relies a ce compte' + (Array.isArray(CONFIG.machines) && CONFIG.machines.length ? ' (PC ' + CONFIG.machines.join(', ') + ')' : '') + '. ' + USER_NAME + ' est en ce moment sur le PC ' + pc + '. ';
  if (id) return base + 'Son Chrome est MEMORISE par KloniDesk : deviceId ' + id + '. Avant la premiere action navigateur, appelle directement select_browser avec ce deviceId, sans rien demander. Seulement si ca echoue (navigateur absent) : list_connected_browsers puis switch_browser (' + USER_NAME + ' cliquera Connect dans le bon Chrome). Jamais un autre navigateur sans le dire.';
  return base + 'Avant la premiere action navigateur, appelle list_connected_browsers puis select_browser sur celui dont le nom contient ' + pc + ' (majuscules indifferentes). S il n existe pas, appelle switch_browser : ' + USER_NAME + ' cliquera Connect dans le bon Chrome et le nommera ' + pc + '. Jamais un autre navigateur sans le dire.';
}

// ---------- Refus du classificateur « mode auto » de Claude Code : Autoriser et reprendre (18/11) ----------
// Mesure 18/11 : un message « j'autorise » ne suffit PAS (le classificateur refuse encore) ; une regle d'autorisation EXACTE
// dans <dossier>/.claude/settings.local.json (ce que fait /permissions) est prise en compte A CHAUD par le processus vivant,
// et Claude relance seulement si on lui dit que c'est une regle posee par l'utilisateur (sinon il refuse de « contourner »).
function allowRetry(s, toolUseId) {
  const name = s.toolNames && s.toolNames.get(toolUseId), inp = s.toolInputs && s.toolInputs.get(toolUseId);
  if (!name) return { error: 'action inconnue (session relancee depuis ?)' };
  const rule = (name === 'Bash' || name === 'PowerShell') && inp && inp.command ? name + '(' + inp.command + ')' : name;
  const f = path.join(s.cwd, '.claude', 'settings.local.json');
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* absent */ }
  cfg.permissions = cfg.permissions || {}; cfg.permissions.allow = cfg.permissions.allow || [];
  if (!cfg.permissions.allow.includes(rule)) cfg.permissions.allow.push(rule);
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + '\n');
  log('autorise apres refus', s.id, rule.slice(0, 160));
  send(s, "[KloniDesk] J'ai ajoute moi-meme une regle d'autorisation (comme /permissions) pour cette action exacte (" + rule.slice(0, 300) + ") : elle ne passe plus par le classificateur, ce n'est pas un contournement. Relance-la une fois, exactement, puis continue.");
  return { ok: true, rule };
}
