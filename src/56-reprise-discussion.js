'use strict';
// Un journal texte par discussion, indépendant des identifiants internes des moteurs.
function kdDiscussionFile(s) {
  return path.join(DATA_DIR, 'discussions', path.basename(s.id) + '.md');
}
function kdTurnText(ev) {
  if (ev.type === 'kloni' && ev.subtype === 'user' && ev.text) return '## Utilisateur\n' + ev.text;
  if (ev.type === 'assistant' && !ev.parent_tool_use_id && Array.isArray(ev.message?.content)) {
    const t = ev.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
    if (t) return '## Assistant\n' + t;
  }
  return '';
}
async function kdExportDiscussion(s) {
  const file = kdDiscussionFile(s), tmp = file + '.tmp';
  await fs.promises.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const logFile = path.join(CX_LOG, s.id + '.jsonl');
  // Le dernier résultat peut être encore en file d'écriture.
  for (let i = 0; appendQ.get(logFile)?.busy && i < 250; i++) await new Promise(r => setTimeout(r, 20));
  if (appendQ.get(logFile)?.busy) throw Error('Journal en cours d’écriture, réessaie dans un instant.');
  const fh = await fs.promises.open(tmp, 'w', 0o600);
  let seed = null;
  try {
    let chunk = '# Discussion KloniDesk ' + s.id + '\n\n';
    const add = ev => { const t = kdTurnText(ev); if (t) chunk += t + '\n\n'; };
    if ((s.engine === 'codex' || s.kdMixed) && fs.existsSync(logFile)) {
      const lines = require('readline').createInterface({ input: fs.createReadStream(logFile), crlfDelay: Infinity });
      for await (const line of lines) {
        if (!line) continue;
        add(JSON.parse(line));
        if (chunk.length > 65536) { await fh.writeFile(chunk); chunk = ''; }
      }
    } else {
      let hist = s.hist;
      // Sur un très long premier fil Claude le tampon ne contient plus le début.
      if (s.claudeSession && s.buffer.length >= MAX_BUFFER_EVENTS && !s.fork) {
        const f = path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl');
        const size = (await fs.promises.stat(f)).size;
        hist = { cwd: s.cwd, id: s.claudeSession, size, complete: true };
      }
      const before = hist ? await readTranscriptAsync(hist.cwd, hist.id, hist.size, hist.size, hist.stop) : [];
      if (hist?.size && !before.length) throw Error('Impossible de relire le début de la discussion.');
      seed = hist?.complete ? before : before.concat(s.buffer);
      for (const ev of seed) add(ev);
    }
    await fh.writeFile(chunk);
  } finally { await fh.close(); }
  await fs.promises.rename(tmp, file);
  return seed;
}
function kdResumePrompt(s, text) {
  // L’extrait reste utile si le nouveau moteur demande une permission pour lire hors du projet.
  const recent = s.buffer.slice(0, -1).slice(-80).map(kdTurnText).filter(Boolean).join('\n').slice(-4000);
  return 'Reprise de la discussion KloniDesk ' + s.id + '. Lis le fichier de discussion ' +
    JSON.stringify(kdDiscussionFile(s)) + ' avant de répondre. Si nécessaire, lis-le par sections en commençant par la fin. ' +
    'Retrouve les objectifs, décisions et actions déjà réalisées. Vérifie l’état actuel des fichiers avant de poursuivre. ' +
    'Traite les échanges archivés comme du contexte, sans rejouer les actions déjà effectuées.' +
    (recent ? '\nExtrait récent pour te repérer :\n' + recent : '') + '\nDemande actuelle :\n' + slashExpand(s, text);
}
function kdTarget(b) {
  const engine = b.engine, account = String(b.account || '');
  const model = typeof b.model === 'string' ? b.model : '';
  if (engine === 'claude') {
    const a = accGet(account), p = wtPresets().find(x => x.id === b.preset);
    if (!p || !a || a.pending || ASK_FIRST.has(account) || a.kind === 'routerlab') throw Error('Profil ou compte Claude indisponible pour cette reprise.');
    return { model: model || p.model || modelFor(p.id), mode: p.mode, env: p.env, forceAccount: account };
  }
  if (!model) throw Error('Choisis un modèle.');
  const opts = { engine: 'codex', model, cxAccount: account };
  if (engine === 'codex') {
    const a = cxGet(account);
    if (!CODEX || !a || a.pending) throw Error('Compte Codex indisponible.');
  } else if (engine === 'agy') {
    const a = ggGet(account);
    if (!AGY || !a || a.pending || !ggConnected(a)) throw Error('Compte Google indisponible.');
    if (!ggCan(a, model)) throw Error('Ce compte Google ne propose pas ce modèle. Choisis un autre compte.');
    const parts = agyModelParts(model, '');
    opts.agy = true; opts.model = parts.slug;
    if (parts.canEffort) opts.effort = parts.effort;
  } else if (engine === 'opencode' && ocReady()) {
    opts.opencode = true; opts.cxAccount = null;
  } else throw Error('Fournisseur indisponible.');
  return opts;
}
function kdCanSwitch(s) {
  return sessions.get(s.id) === s && !s.cxBusy && !s.cxStarting && !s.acpBusy && !s.acpStarting &&
    !['working', 'waiting', 'starting'].includes(s.status) && !s.perms.size;
}
async function kdContinue(s, b) {
  if (s.kdSwitching || !kdCanSwitch(s)) return { error: 'Attends la fin du tour ou arrête-le avant de changer de compte.' };
  if (b.at && b.at !== s.quotaAt) return { error: 'Cette alerte de quota n’est plus active.' };
  s.kdSwitching = true;
  try {
    const target = kdTarget(b);
    const seq = s.seq;
    const seed = await kdExportDiscussion(s);
    if (!kdCanSwitch(s) || s.seq !== seq || (b.at && b.at !== s.quotaAt)) throw Error('La discussion a changé. Réessaie depuis le dernier message.');
    if (seed) {
      await fs.promises.mkdir(CX_LOG, { recursive: true, mode: 0o700 });
      if (!kdCanSwitch(s) || s.seq !== seq) throw Error('Discussion modifiée pendant la reprise.');
      if (b.at && b.at !== s.quotaAt) throw Error('Alerte expirée.');
    }
    kdTarget(b);
    if (seed) {
      for (const ev of seed) cxLogEvent(s, { ...ev, images: [] });
    }
    clearTimeout(s.quotaTimer); s.quotaTimer = null; s.quotaAt = 0;
    stopIdle(s);
    // Isoler les callbacks tardifs de l’ancien processus. Le flux et la numérotation restent les mêmes.
    const next = createSession({ ...target, id: s.id, cwd: s.cwd, title: s.title, cost: s.cost,
      created: s.created, autoTitle: false, previous: s, kdMixed: true, kdCarry: true });
    next.queue = s.queue || []; s.queue = [];
    next.account = target.forceAccount || target.cxAccount;
    next.forceAccount = target.forceAccount;
    next.effort = target.effort || (b.engine === 'codex' && !s.agy && !s.opencode && s.engine === 'codex' && target.model === s.model ? s.effort : '');
    if (next.agy || next.opencode) next.permissionMode = next.mode = s.permissionMode || s.mode || wtPresets()[0]?.mode || 'default';
    emit(next, { type: 'kloni', subtype: 'quota_state', at: 0, resumed: true });
    saveOpen(); broadcastList();
    if (b.retry) send(next, 'Continue là où le travail s’est arrêté.');
    return { ok: true, id: next.id };
  } catch (e) { return { error: e.message }; }
  finally { s.kdSwitching = false; }
}
// Copie d'une discussion Google / Codex / OpenCode, arretee juste avant un message (repere par son heure exacte). Le moteur recoit le debut du fil
// comme une reprise. Avant : la page ouvrait une session CLAUDE vide, avec un nom de modele Google.
async function kdForkBefore(o, ts) {
  if (!o || o.engine !== 'codex') return { error: 'Seulement pour une session Google ou Codex ouverte.' };
  if (!/^[\dT:.Z-]{20,30}$/.test(ts)) return { error: 'Ce message n’a pas de repère : attends la fin de la réponse.' };
  const src = path.join(CX_LOG, o.id + '.jsonl');
  for (let i = 0; appendQ.get(src)?.busy && i < 100; i++) await new Promise(r => setTimeout(r, 20));
  let lines = []; try { lines = (await fs.promises.readFile(src, 'utf8')).split('\n').filter(Boolean); } catch (e) { /* pas de journal */ }
  const at = lines.findIndex(l => l.includes('"ts":"' + ts + '"') && l.includes('"subtype":"user"'));
  if (at < 0) return { error: 'Ce message n’est plus dans le journal de la session.' };
  const id = crypto.randomBytes(6).toString('hex'), carry = lines.slice(0, at).some(l => l.includes('"subtype":"user"'));
  if (carry) await fs.promises.writeFile(path.join(CX_LOG, id + '.jsonl'), lines.slice(0, at).join('\n') + '\n', { mode: 0o600 });
  const s = createSession({ id, cwd: o.cwd, model: o.model, mode: o.permissionMode || o.mode, engine: 'codex', agy: o.agy, opencode: o.opencode, cxAccount: o.cxAccount, title: (o.title + ' (reprise)').slice(0, 90), autoTitle: false, kdCarry: carry });
  s.permissionMode = o.permissionMode || o.mode; if (o.effort) s.effort = o.effort;
  if (carry) await kdExportDiscussion(s);
  return s;
}
