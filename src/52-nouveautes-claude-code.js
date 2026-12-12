'use strict';
// ---------- Nouveautes de Claude Code (12/12) : le CHANGELOG officiel, les 6 dernieres versions, mis en cache 6 h ----------
let nouvCache = null;
function claudeNouveautes() {
  if (nouvCache && Date.now() - nouvCache.at < 6 * 3600 * 1000) return Promise.resolve(nouvCache.data);
  return new Promise(resolve => {
    const fail = e => resolve(nouvCache ? nouvCache.data : { ok: false, error: String(e && e.message || e) });
    try {
      require('https').get('https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md', { timeout: 10000, headers: { 'User-Agent': 'KloniDesk' } }, r => {
        let d = ''; r.setEncoding('utf8'); r.on('data', c => { d += c; if (d.length > 3e6) { r.destroy(); fail('trop gros'); } });
        r.on('end', () => {
          if (r.statusCode !== 200) return fail('HTTP ' + r.statusCode);
          const rel = []; let curr = null;
          for (const l of d.split('\n')) {
            const h = l.match(/^## (\S+)/); if (h) { if (rel.length >= 6) break; curr = { v: h[1], items: [] }; rel.push(curr); continue; }
            const it = l.match(/^- (.+)/); if (it && curr) curr.items.push(it[1].slice(0, 400));
          }
          const data = { ok: true, releases: rel }; nouvCache = { at: Date.now(), data }; resolve(data);
        });
      }).on('error', fail).on('timeout', function () { this.destroy(new Error('delai depasse')); });
    } catch (e) { fail(e); }
  });
}
