// ---------- Commandes « / » : nom + description courte (25/11, « taper un skill avec slash et ca autocomplete ») ----------
// La liste des noms vient de Claude lui-meme (message init : slash_commands, terminal_slash_commands). Ce qu'il ne donne
// pas, c'est la DESCRIPTION : on la lit dans les fichiers (frontmatter `description:` des .claude/commands/*.md et
// .claude/skills/*/SKILL.md, du projet puis de l'utilisateur), sinon la 1re ligne utile du fichier. Avant le 1er message
// d'une session neuve (pas encore d'init), la liste vient des memes dossiers + les commandes integrees courantes.
// Servi a l'appli (element `slash`, 19-appli-android.js) et a la page (/api/slash).
const SLASH_BUILTIN = {
  clear: 'Repartir de zéro (efface la conversation)', compact: 'Résumer la conversation pour libérer le contexte',
  context: 'Voir ce qui remplit le contexte', cost: 'Coût de la session', model: 'Changer de modèle', help: 'Aide de Claude Code',
  init: 'Créer un CLAUDE.md pour ce projet', review: 'Revue de code', 'security-review': 'Revue de sécurité des changements',
  memory: 'Modifier la mémoire (CLAUDE.md)', status: 'État de Claude Code', usage: 'Quotas utilisés', resume: 'Reprendre une session',
  agents: 'Gérer les agents', mcp: 'Serveurs MCP', permissions: 'Permissions des outils', hooks: 'Hooks', config: 'Réglages',
  doctor: 'Diagnostic de l\'installation', export: 'Exporter la conversation', rewind: 'Revenir en arrière', todos: 'Liste des tâches',
  // 06/12 (veille Claude Code 2.1.326 a 2.1.337) : commandes integrees recentes
  effort: 'Niveau de réflexion', autocompact: 'Taille où le contexte se résume tout seul', tasks: 'Tâches de fond, boucles et minuteries', loop: 'Répéter une demande à intervalle',
  diff: 'Voir les changements de fichiers', 'code-review': 'Chercher les bugs des changements', simplify: 'Simplifier le code changé', plugin: 'Plugins', branch: 'Copie de la conversation', recap: 'Résumé de la conversation',
  side: 'Question rapide à côté (Side Chat), sans toucher à la session',
};
function slashFileDesc(file) {
  let t = '';
  try { const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(4096); const n = fs.readSync(fd, b, 0, 4096, 0); fs.closeSync(fd); t = b.toString('utf8', 0, n); } catch (e) { return ''; }
  let d = '';
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(t);
  if (fm) {
    const m = /^description:[ \t]*(.*)$/m.exec(fm[1]);
    if (m) {
      d = m[1].trim();
      if (/^[>|][-+]?$/.test(d)) { // description sur plusieurs lignes (YAML > ou |)
        const rest = fm[1].slice(m.index + m[0].length).split(/\r?\n/); const parts = [];
        for (const l of rest) { if (!/^\s+\S/.test(l)) break; parts.push(l.trim()); }
        d = parts.join(' ');
      }
      d = d.replace(/^(["'])([\s\S]*)\1$/, '$2');
    }
    t = t.slice(fm[0].length);
  }
  if (!d) {
    for (const l of t.split(/\r?\n/)) {
      const x = l.trim(); if (!x || x.startsWith('<!--') || x === '---') continue;
      // « # Skill: Vazy - Confirmation rapide » -> « Confirmation rapide »
      const skill = /^#+\s*(Skill|Commande|Command)\s*:/i.test(x);
      d = x.replace(/^#+\s*/, '').replace(/^(Skill|Commande|Command)\s*:\s*/i, '');
      const m = /^[^—–-]{1,40}\s[—–-]\s+(.+)$/.exec(d); if (m && skill) d = m[1]; // le nom repete avant le tiret, seulement apres « Skill: »
      break;
    }
  }
  d = d.replace(/\s+/g, ' ').trim();
  return d.length > 160 ? d.slice(0, 157).replace(/\s+\S*$/, '') + '…' : d;
}
// noms -> description, pour un dossier .claude (commandes : sous-dossier = « a:b », comme Claude)
function slashScanDir(base, map) {
  const walk = (dir, pre) => {
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (e.isDirectory()) walk(path.join(dir, e.name), pre + e.name + ':');
      else if (/\.md$/i.test(e.name)) { const n = pre + e.name.replace(/\.md$/i, ''); if (!map.has(n)) map.set(n, slashFileDesc(path.join(dir, e.name))); }
    }
  };
  walk(path.join(base, 'commands'), '');
  let sk = []; try { sk = fs.readdirSync(path.join(base, 'skills'), { withFileTypes: true }); } catch (e) { /* pas de skills */ }
  for (const e of sk) {
    if (!e.isDirectory() && !e.isSymbolicLink()) continue;
    const f = path.join(base, 'skills', e.name, 'SKILL.md');
    if (!map.has(e.name) && fs.existsSync(f)) map.set(e.name, slashFileDesc(f));
  }
}
const slashCache = new Map(); // cwd -> { at, map }
function slashDescs(cwd) {
  const c = slashCache.get(cwd || '');
  if (c && Date.now() - c.at < 60000) return c.map;
  const map = new Map();
  if (cwd) slashScanDir(path.join(cwd, '.claude'), map);
  const user = process.env.CLAUDE_CONFIG_DIR || path.join(require('os').homedir(), '.claude');
  slashScanDir(user, map);
  if (user !== path.join(require('os').homedir(), '.claude')) slashScanDir(path.join(require('os').homedir(), '.claude'), map);
  slashCache.set(cwd || '', { at: Date.now(), map });
  return map;
}
// Google / Codex / OpenCode : commandes du projet + celles que le moteur execute LUI-MEME (s.acpCmds). Pas celles de Claude Code : a « /clear », Google
// repondait « contexte efface » sans rien effacer. Sert aussi au bouton GO, qui envoie /goafond seulement si la session le connait (24/12).
const SLASH_AGY = { goal: 'Travailler jusqu’à ce que le but soit atteint', compact: 'Résumer la conversation pour libérer le contexte', schedule: 'Relancer une demande à intervalle ou à une heure', browser: 'Naviguer sur le web', learn: 'Retenir une correction pour la suite' };
function slashNames(s) { return [...new Set([...slashDescs(s.cwd || '').keys(), ...(s.acpCmds || (s.agy ? ['compact'] : []))])]; }
function initView(s) { return s.engine === 'codex' ? Object.assign({ model: s.model, cwd: s.cwd }, s.init, { slash: slashNames(s) }) : s.init; }
// [{ n: nom, d: description, t: 1 si seulement dans le terminal }], projet d'abord, ordre alphabetique
function slashView(s) {
  const cwd = (s && (s.cwd || (s.init && s.init.cwd))) || '';
  const desc = slashDescs(cwd);
  const init = s && s.init;
  const names = s && s.engine === 'codex' ? [...slashNames(s), 'side'] : init && (init.slash || []).length ? [...init.slash, 'side'] : [...desc.keys(), ...Object.keys(SLASH_BUILTIN)];
  const term = new Set((init && init.terminal) || []);
  const seen = new Set(), out = [];
  for (const n of names) {
    if (!n || seen.has(n)) continue; seen.add(n);
    const short = n.includes(':') && !desc.has(n) ? n.split(':').pop() : n;
    out.push(Object.assign({ n, d: desc.get(n) || desc.get(short) || SLASH_AGY[n] || SLASH_BUILTIN[n] || '' }, term.has(n) ? { t: 1 } : {}));
  }
  return out.sort((a, b) => a.n.localeCompare(b.n));
}
// 24/12 : Claude Code insere lui-meme le mode d'emploi d'une commande « / » dans la demande. Google (agy) devait aller le lire : 118 fois sur 245 il ne
// l'a pas fait et a devine (/goafond 22 sur 31, /reexplique 37 sur 55). KloniDesk l'insere donc aussi, au moment de l'envoi ; ecran et journal gardent le texte tape.
const SLASH_INLINE_MAX = 60000;
function slashFile(cwd, name) { // fichier de la commande : projet d'abord, puis l'utilisateur ; '' = inconnue
  const user = path.join(require('os').homedir(), '.claude');
  for (const base of new Set([cwd && path.join(cwd, '.claude'), process.env.CLAUDE_CONFIG_DIR, user].filter(Boolean)))
    for (const f of [path.join(base, 'commands', ...name.split(':')) + '.md', path.join(base, 'skills', name, 'SKILL.md')]) if (fs.existsSync(f)) return f;
  return '';
}
function slashExpand(s, text) {
  const m = /^\s*\/([A-Za-z0-9][\w:-]{0,80})(?:\s+([\s\S]*))?$/.exec(String(text || '')); if (!m) return text;
  const file = slashFile(s.cwd, m[1]); if (!file) return text;
  let body = ''; try { body = fs.readFileSync(file, 'utf8').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim(); } catch (e) { return text; }
  if (!body) return text;
  const long = body.length > SLASH_INLINE_MAX;
  body = (long ? body.slice(0, 15000) : body).replace(/\$ARGUMENTS/g, () => (m[2] || '').trim());
  return text + '\n\n[KloniDesk : voici le mode d\u2019emploi de la commande /' + m[1] + ' (fichier ' + JSON.stringify(file) + ')' + (long ? ', seulement son DEBUT : lis le fichier en entier avant d\u2019agir' : '') +
    '. Suis-le jusqu\u2019au bout. Un outil nomme a la facon de Claude Code = ton outil equivalent.]\n<mode-d-emploi>\n' + body + '\n</mode-d-emploi>';
}
