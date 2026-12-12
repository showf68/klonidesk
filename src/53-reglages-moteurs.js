'use strict';
// ---------- Reglages de chaque moteur (12/12) : Claude Code, Codex, Google (agy), OpenCode ----------
// Lit / ecrit le fichier de reglages REEL de chaque programme (sauvegarde .kloni-bak avant chaque ecriture, JSON valide exige).
function engineFiles() {
  return {
    claude: { file: path.join(MAIN_CFG, 'settings.json'), kind: 'json', name: 'Claude Code' },
    codex: { file: path.join(HOME, '.codex', 'config.toml'), kind: 'toml', name: 'Codex' },
    google: { file: path.join(HOME, '.gemini', 'antigravity-cli', 'settings.json'), kind: 'json', name: 'Google (Antigravity)' },
    opencode: { file: path.join(HOME, '.config', 'opencode', 'opencode.json'), kind: 'json', name: 'OpenCode' },
    kloni: { file: path.join(DATA_DIR, 'dictee-mots.json'), kind: 'json', name: 'KloniDesk (dictée)' }
  };
}
function claudeExtras() {
  const out = { plugins: [], mcp: [] };
  try {
    const root = path.join(MAIN_CFG, 'plugins', 'synced');
    for (const b of fs.readdirSync(root)) {
      const bd = path.join(root, b); let st; try { st = fs.statSync(bd); } catch (e) { continue; }
      if (!st.isDirectory()) continue;
      for (const n of fs.readdirSync(bd)) {
        try {
          const pj = JSON.parse(fs.readFileSync(path.join(bd, n, '.claude-plugin', 'plugin.json'), 'utf8'));
          let servers = []; try { servers = Object.keys(JSON.parse(fs.readFileSync(path.join(bd, n, '.mcp.json'), 'utf8')).mcpServers || JSON.parse(fs.readFileSync(path.join(bd, n, '.mcp.json'), 'utf8'))); } catch (e) { /* pas de MCP */ }
          out.plugins.push({ name: pj.name || n, description: String(pj.description || '').slice(0, 240), author: (pj.author && pj.author.name) || '', synced: true, mcp: servers });
        } catch (e) { /* pas un plugin */ }
      }
    }
  } catch (e) { /* aucun plugin synchronise */ }
  try { const ip = JSON.parse(fs.readFileSync(path.join(MAIN_CFG, 'plugins', 'installed_plugins.json'), 'utf8')); for (const k of Object.keys(ip.plugins || {})) out.plugins.push({ name: k, description: '', synced: false, mcp: [] }); } catch (e) { /* rien */ }
  return out;
}
function reglagesGet(engine) {
  const E = engineFiles()[engine]; if (!E) return { error: 'moteur inconnu' };
  let text = '', exists = false;
  try { text = fs.readFileSync(E.file, 'utf8'); exists = true; } catch (e) { /* pas encore de fichier */ }
  let data = null; if (E.kind === 'json') { try { data = text.trim() ? JSON.parse(text) : {}; } catch (e) { data = null; } }
  return { ok: true, engine, name: E.name, file: E.file, kind: E.kind, exists, text, data, extras: engine === 'claude' ? claudeExtras() : null };
}
function reglagesSet(engine, text) {
  const E = engineFiles()[engine]; if (!E) return { error: 'moteur inconnu' };
  if (typeof text !== 'string' || text.length > 2e6) return { error: 'texte invalide' };
  if (E.kind === 'json') { try { const o = JSON.parse(text || '{}'); if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('un objet JSON est attendu'); } catch (e) { return { error: 'JSON invalide : ' + e.message }; } }
  try {
    fs.mkdirSync(path.dirname(E.file), { recursive: true });
    if (fs.existsSync(E.file)) { // une copie DATEE avant chaque ecriture, les 5 dernieres gardees (une seule copie ecrasee = original perdu au 2e enregistrement)
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14); fs.copyFileSync(E.file, E.file + '.kloni-bak-' + stamp);
      const dir = path.dirname(E.file), base = path.basename(E.file) + '.kloni-bak-';
      const baks = fs.readdirSync(dir).filter(f => f.startsWith(base)).sort(); for (const f of baks.slice(0, Math.max(0, baks.length - 5))) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* tant pis */ } }
    }
    fs.writeFileSync(E.file + '.tmp', text, { mode: 0o600 }); fs.renameSync(E.file + '.tmp', E.file);
    return { ok: true };
  } catch (e) { return { error: e.message }; }
}
