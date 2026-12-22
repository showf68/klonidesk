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
// [{ n: nom, d: description, t: 1 si seulement dans le terminal }], projet d'abord, ordre alphabetique
function slashView(s) {
  const cwd = (s && (s.cwd || (s.init && s.init.cwd))) || '';
  const desc = slashDescs(cwd);
  const init = s && s.init;
  const names = init && (init.slash || []).length ? [...init.slash, 'side'] : [...desc.keys(), ...Object.keys(SLASH_BUILTIN)];
  const term = new Set((init && init.terminal) || []);
  const seen = new Set(), out = [];
  for (const n of names) {
    if (!n || seen.has(n)) continue; seen.add(n);
    const short = n.includes(':') && !desc.has(n) ? n.split(':').pop() : n;
    out.push(Object.assign({ n, d: desc.get(n) || desc.get(short) || SLASH_BUILTIN[n] || '' }, term.has(n) ? { t: 1 } : {}));
  }
  return out.sort((a, b) => a.n.localeCompare(b.n));
}
