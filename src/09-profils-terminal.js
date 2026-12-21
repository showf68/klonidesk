'use strict';
// ---------- Profils Windows Terminal (memes modeles, memes options que les onglets) ----------
// Mode de depart d'une session lancee par un bouton : « tout autoriser » seulement si le reglage lockBypassDefault le dit
// (version publique : Claude demande son accord avant d'agir).
const PRESET_MODE = CONFIG.lockBypassDefault === true ? 'bypassPermissions' : 'default';
function wtSyncPreset(p, ms) {
  const raw = String((p.id || '') + ' ' + (p.model || '') + ' ' + (p.name || ''));
  const fam = ['fable', 'opus', 'sonnet', 'haiku'].find(k => new RegExp('\\b' + k + '\\b|-' + k + '(-|$)', 'i').test(raw));
  const m = fam && ms.find(x => x.key === fam);
  if (!m) return p;
  return Object.assign({}, p, { model: m.id || p.model, name: m.name || p.name });
}
function wtPresets() {
  const ms = (typeof wtModels === 'function' ? wtModels() : []) || [];
  if (Array.isArray(CONFIG.presets) && CONFIG.presets.length) return CONFIG.presets.map(p => wtSyncPreset(Object.assign({ mode: PRESET_MODE, cwd: DEFAULT_CWD, env: null, multi: 5 }, p), ms));
  const fallback = [
    { id: 'opus', name: 'Opus', model: 'opus', mode: PRESET_MODE, cwd: DEFAULT_CWD, env: null, multi: 5 },
    { id: 'sonnet', name: 'Sonnet', model: 'sonnet', mode: PRESET_MODE, cwd: DEFAULT_CWD, env: null, multi: 5 },
  ];
  let j;
  try {
    const dir = path.join(process.env.LOCALAPPDATA || '', 'Packages');
    const pkg = fs.readdirSync(dir).find(d => /^Microsoft\.WindowsTerminal_/.test(d));
    const txt = fs.readFileSync(path.join(dir, pkg, 'LocalState', 'settings.json'), 'utf8').replace(/^\s*\/\/.*$/mg, '');
    j = JSON.parse(txt);
  } catch (e) { return fallback.map(p => wtSyncPreset(p, ms)); }
  const list = (j.profiles && (j.profiles.list || j.profiles)) || [];
  const multi = {};
  for (const a of (j.actions || [])) {
    const c = a.command;
    if (c && c.action === 'multipleActions' && c.actions.every(x => x.action === 'newTab' && x.profile === c.actions[0].profile)) multi[c.actions[0].profile] = Math.max(multi[c.actions[0].profile] || 0, c.actions.length);
  }
  const out = [];
  for (const p of list) {
    const cmd = p.commandline || '';
    if (p.hidden || !/claude\.exe/i.test(cmd) || /--resume|ANTHROPIC_API_KEY/.test(cmd)) continue; // reprise = historique ; cle API payante = non
    const env = p.environment || {};
    const model = env.ANTHROPIC_MODEL || '';
    if (/fable/i.test(model + p.name)) continue; // consigne : jamais Fable
    const fam = /opus/i.test(model) ? 'Opus' : /sonnet/i.test(model) ? 'Sonnet' : '';
    if (!fam) continue;
    if (out.some(x => x.model === model)) continue;
    const ver = (model.match(/(\d+)-(\d+)$/) || []).slice(1).join('.');
    out.push({ id: p.guid, name: fam + (ver ? ' ' + ver : ''), model, mode: /--dangerously-skip-permissions/.test(cmd) ? 'bypassPermissions' : '',
      cwd: (p.startingDirectory || DEFAULT_CWD).replace(/\\/g, '/'), env, multi: multi[p.guid] || 0 });
  }
  const order = { Opus: 0, Sonnet: 1 };
  out.sort((a, b) => order[a.name.split(' ')[0]] - order[b.name.split(' ')[0]]);
  return out.length ? out : fallback;
}

// Boutons d'action (actions.json a cote de kloni.js) : un mot, un prompt, un modele par defaut
function readActions() {
  try { return JSON.parse(fs.readFileSync(personalFile('actions.json') || path.join(__dirname, 'actions.json'), 'utf8')).filter(a => a && a.label && a.prompt); } catch (e) { return []; } // 06/12 : dossier prive d'abord (personalFile, src/01)
}
// Tous les modeles Claude des profils WT (pour changer de modele en cours de session)
// Modeles : reglage de la page s'il existe. « Toujours la derniere version » = alias de famille (opus, sonnet...),
// que Claude Code resout lui-meme vers la version la plus recente.
function wtModels() {
  if (Array.isArray(SETTINGS.models) && SETTINGS.models.length) return SETTINGS.models.map(m => Object.assign({}, m, { id: SETTINGS.autoLatest || !m.id ? m.key : m.id }));
  if (Array.isArray(CONFIG.models) && CONFIG.models.length) return CONFIG.models.map(m => Object.assign({ id: m.key }, m));
  return wtModelsDetect();
}
