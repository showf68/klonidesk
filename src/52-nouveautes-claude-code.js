'use strict';
// ---------- Nouveautes de Claude Code (12/12) : le CHANGELOG officiel, les 6 dernieres versions, mis en cache 6 h ----------
const nouvCache = {};
const NOUV_SRC = {
  claude: { name: 'Claude Code', changelog: 'https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md' },
  codex: { name: 'Codex', releases: 'https://api.github.com/repos/openai/codex/releases/latest' },
  opencode: { name: 'OpenCode', releases: 'https://api.github.com/repositories/975734319/releases?per_page=12' }
  // Google (Antigravity) : pas de journal public des nouveautes connu => aucune carte (jamais celles d'un autre programme)
};
function nouvGet(url) {
  return new Promise((resolve, reject) => {
    try {
      require('https').get(url, { timeout: 10000, headers: { 'User-Agent': 'KloniDesk', Accept: 'application/vnd.github+json' } }, r => {
        let d = ''; r.setEncoding('utf8'); r.on('data', c => { d += c; if (d.length > 3e6) { r.destroy(); reject(new Error('trop gros')); } });
        r.on('end', () => r.statusCode === 200 ? resolve(d) : reject(new Error('HTTP ' + r.statusCode)));
      }).on('error', reject).on('timeout', function () { this.destroy(new Error('delai depasse')); });
    } catch (e) { reject(e); }
  });
}
async function claudeNouveautes(engine) {
  engine = NOUV_SRC[engine] ? engine : (engine ? '' : 'claude');
  if (!engine) return { ok: false, error: 'aucune source de nouveautes pour ce programme' };
  const c = nouvCache[engine]; if (c && Date.now() - c.at < 6 * 3600 * 1000) return c.data;
  try {
    const src = NOUV_SRC[engine], rel = [];
    if (src.changelog) {
      let curr = null;
      for (const l of (await nouvGet(src.changelog)).split('\n')) {
        const h = l.match(/^## (\S+)/); if (h) { if (rel.length >= 6) break; curr = { v: h[1], items: [] }; rel.push(curr); continue; }
        const it = l.match(/^- (.+)/); if (it && curr) curr.items.push(it[1].slice(0, 400));
      }
    } else {
      const js = JSON.parse(await nouvGet(src.releases));
      for (const r of Array.isArray(js) ? js : [js]) {
        if (r.prerelease || r.draft) continue;
        const items = String(r.body || '').split('\n').map(l => l.match(/^\s*[-*] (.+)/)).filter(Boolean).map(m => m[1].replace(/\s*\(?\[?#\d+\]?.*$/, '').slice(0, 400)).filter(x => x.length > 3);
        if (!items.length) continue;
        rel.push({ v: String(r.tag_name || r.name || '').replace(/^rust-v|^v/, ''), items: items.slice(0, 12) });
        if (rel.length >= 6) break;
      }
    }
    if (!rel.length) throw new Error('aucune version trouvee');
    const data = { ok: true, engine, name: src.name, releases: rel }; nouvCache[engine] = { at: Date.now(), data }; return data;
  } catch (e) { return c ? c.data : { ok: false, error: String(e && e.message || e) }; }
}
