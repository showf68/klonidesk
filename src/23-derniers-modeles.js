'use strict';
// ---------- Toujours la derniere version de chaque famille (19/11) ----------
// Fable etait FIGE sur claude-fable-5-1 (PC et serveur) alors que Fable 5.2 existait. Au demarrage puis toutes les 12 h :
// liste officielle /v1/models (connexion Claude active), et chaque modele de Parametres qui porte un identifiant d'une
// version PLUS ANCIENNE de sa famille passe a la plus recente (nom affiche compris). Codex : les boutons prennent deja la
// plus haute version de la liste de Codex (web/js/09). Verification manuelle : node tools/derniers-modeles.js
const mdlVer = s => (String(s).match(/(\d+(?:-\d+)*)/) || ['', '0'])[1].split('-').map(Number);
const mdlCmp = (a, b) => { const x = mdlVer(a), y = mdlVer(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
let modelsLatest = null; // { at, list:[{id,name}] }
async function modelsRefresh() {
  try {
    const c = accCreds(accActive()) || {};
    const tok = CONFIG.claudeToken === true ? (process.env.CLAUDE_CODE_OAUTH_TOKEN || c.accessToken) : ''; // 06/12 : voir accCreds (src/03)
    if (!tok) return;
    const r = await fetch('https://api.anthropic.com/v1/models?limit=200', { headers: { Authorization: 'Bearer ' + tok, 'anthropic-beta': 'oauth-2025-04-20', 'anthropic-version': '2023-06-01', 'User-Agent': CLI_UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) { log('modeles', 'API ' + r.status); return; }
    const list = (await r.json()).data.map(m => ({ id: m.id, name: m.display_name || m.id }));
    modelsLatest = { at: Date.now(), list };
    if (!Array.isArray(SETTINGS.models) || !SETTINGS.models.length) return;
    let changed = false;
    for (const m of SETTINGS.models) {
      if (!m.id || m.id === m.key) continue; // alias = deja la derniere version
      const fam = list.filter(x => new RegExp('-' + m.key + '(-|$)').test(x.id) && !/\d{8}$/.test(x.id)).sort((a, b) => mdlCmp(b.id, a.id))[0];
      if (fam && fam.id !== m.id && mdlCmp(fam.id, m.id) > 0) {
        log('modeles', m.key + ' : ' + m.id + ' -> ' + fam.id);
        m.id = fam.id; m.name = fam.name.replace(/^Claude\s+/, ''); changed = true;
      }
    }
    if (changed) saveSettings();
  } catch (e) { log('modeles', e.message); }
}
setTimeout(modelsRefresh, 20000); setInterval(modelsRefresh, 12 * 3600e3);
