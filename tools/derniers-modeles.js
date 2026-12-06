#!/usr/bin/env node
// Derniers modeles des 6 familles (19/11, l’auteur) : Fable / Opus / Sonnet (Anthropic) et Astra / Sol / Terra (Codex).
// Sources : API Anthropic /v1/models (connexion Claude du PC ou jeton CLAUDE_CODE_OAUTH_TOKEN) ; API Codex
// /backend-api/codex/models (connexion ChatGPT de ~/.codex/auth.json), repli sur models_cache.json.
// Compare avec ce que KloniDesk lance (settings.json : identifiant fige ou « derniere version »).
// Usage : node tools/derniers-modeles.js [--json]     Code retour 1 = un modele utilise n'est pas le dernier.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const HOME = os.homedir(), JSON_OUT = process.argv.includes('--json');
const DATA = process.env.KLONIDESK_DATA || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || HOME, 'KloniDesk') : path.join(HOME, '.local', 'share', 'klonidesk'));
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const ver = s => (String(s).match(/(\d+(?:[.-]\d+)*)/) || ['', '0'])[1].split(/[.-]/).map(Number);
const cmpVer = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };

async function claudeModels() {
  // jeton : variable d'environnement (serveur : claude.env), sinon connexion du Claude Code local
  let tok = process.env.CLAUDE_CODE_OAUTH_TOKEN || '';
  if (!tok) { const env = (() => { try { return fs.readFileSync(path.join(HOME, '.config', 'klonidesk', 'claude.env'), 'utf8'); } catch (e) { return ''; } })(); tok = (env.match(/CLAUDE_CODE_OAUTH_TOKEN=(\S+)/) || [])[1] || ''; }
  if (!tok) { const c = read(path.join(HOME, '.claude', '.credentials.json')); tok = c && c.claudeAiOauth && c.claudeAiOauth.accessToken || ''; }
  if (!tok) throw new Error('aucune connexion Claude trouvee');
  const r = await fetch('https://api.anthropic.com/v1/models?limit=200', { headers: { Authorization: 'Bearer ' + tok, 'anthropic-beta': 'oauth-2025-04-20', 'anthropic-version': '2023-06-01', 'User-Agent': 'klonidesk-modeles' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('API Anthropic ' + r.status);
  return (await r.json()).data.map(m => ({ id: m.id, name: m.display_name, at: m.created_at }));
}
async function codexModels() {
  const home = process.env.CODEX_HOME || path.join(HOME, '.codex');
  const a = read(path.join(home, 'auth.json')), t = a && a.tokens;
  let cv = '0.170.0'; try { cv = String(execFileSync('codex', ['--version'], { encoding: 'utf8', timeout: 15000, shell: process.platform === 'win32' })).trim().split(' ').pop(); } catch (e) { /* version par defaut */ }
  if (t && t.access_token) {
    try {
      const r = await fetch('https://chatgpt.com/backend-api/codex/models?client_version=' + cv, { headers: { Authorization: 'Bearer ' + t.access_token, 'ChatGPT-Account-Id': t.account_id || '', 'User-Agent': 'codex_cli_rs/' + cv }, signal: AbortSignal.timeout(15000) });
      if (r.ok) { const j = await r.json(); return { src: 'API Codex', list: (j.models || []).filter(m => m.visibility !== 'hide').map(m => ({ id: m.slug, name: m.display_name || m.slug })) }; }
    } catch (e) { /* repli cache */ }
  }
  const c = read(path.join(home, 'models_cache.json'));
  if (!c) throw new Error('aucune connexion Codex ni cache');
  return { src: 'cache Codex du ' + String(c.fetched_at || '?').slice(0, 10), list: (c.models || []).filter(m => m.visibility !== 'hide').map(m => ({ id: m.slug, name: m.display_name || m.slug })) };
}
(async () => {
  const out = { at: new Date().toISOString(), families: [] };
  let bad = 0;
  // --- Claude ---
  let cl = []; try { cl = await claudeModels(); } catch (e) { out.claudeError = e.message; }
  const st = read(path.join(DATA, 'settings.json')) || {};
  for (const fam of ['fable', 'opus', 'sonnet']) {
    const last = cl.filter(m => m.id.includes('-' + fam + '-') || m.id.endsWith('-' + fam)).sort((a, b) => cmpVer(b.id, a.id) || String(b.at).localeCompare(String(a.at)))[0];
    const mine = (st.models || []).find(m => m.key === fam);
    const used = mine && mine.id && !st.autoLatest ? mine.id : '(alias « ' + fam + ' » = derniere version)';
    const ok = !last || !mine || !mine.id || st.autoLatest || mine.id === last.id;
    if (!ok) bad++;
    out.families.push({ family: fam, latest: last ? last.id : '?', name: last ? last.name : '', klonidesk: used, ok });
  }
  // --- Codex ---
  let cx = { list: [] }; try { cx = await codexModels(); } catch (e) { out.codexError = e.message; }
  out.codexSource = cx.src;
  for (const fam of ['astra', 'sol', 'terra']) {
    const last = cx.list.filter(m => new RegExp('-' + fam + '$', 'i').test(m.id)).sort((a, b) => cmpVer(b.id, a.id))[0];
    out.families.push({ family: fam, latest: last ? last.id : '?', name: last ? last.name : '', klonidesk: '(bouton = derniere version de la liste Codex)', ok: true });
  }
  if (JSON_OUT) { console.log(JSON.stringify(out, null, 1)); process.exit(bad ? 1 : 0); }
  console.log('Derniers modeles (' + out.at.slice(0, 16).replace('T', ' ') + ' UTC)' + (out.codexSource ? ' — Codex : ' + out.codexSource : ''));
  for (const f of out.families) console.log((f.ok ? '  OK   ' : '  VIEUX') + ' ' + f.family.padEnd(7) + ' dernier = ' + f.latest.padEnd(20) + ' ' + f.name.padEnd(18) + ' | KloniDesk : ' + f.klonidesk);
  if (out.claudeError) console.log('  ! Claude : ' + out.claudeError);
  if (out.codexError) console.log('  ! Codex : ' + out.codexError);
  process.exit(bad ? 1 : 0);
})();
