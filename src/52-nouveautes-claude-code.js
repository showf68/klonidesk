'use strict';
// ---------- Nouveautes de TOUS les programmes (12/12) : Claude Code, Codex, Gemini (Antigravity CLI), OpenCode ----------
// Chaque mise a jour = une ligne avec sa pastille de couleur et un « lu » (v) ; une mise a jour lue ne revient plus jamais.
// Francais par defaut : traduit par Haiku (CLI claude -p, quota de l'abonnement), garde dans news-fr.json.
const NEWS_READ_FILE = path.join(DATA_DIR, 'news-read.json'), NEWS_FR_FILE = path.join(DATA_DIR, 'news-fr.json');
let newsRead = {}, newsFr = {};
try { newsRead = JSON.parse(fs.readFileSync(NEWS_READ_FILE, 'utf8')) || {}; } catch (e) { /* aucune lecture encore */ }
try { newsFr = JSON.parse(fs.readFileSync(NEWS_FR_FILE, 'utf8')) || {}; } catch (e) { /* aucune traduction encore */ }
const NEWS_LABEL = { claude: 'Claude', codex: 'Codex', google: 'Gemini', opencode: 'OpenCode' };
let newsCache = null, newsTrBusy = false;
function nouvGet(url) {
  return new Promise((resolve, reject) => {
    try {
      require('https').get(url, { timeout: 12000, headers: { 'User-Agent': 'KloniDesk', Accept: '*/*' } }, r => {
        if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); return resolve(nouvGet(new URL(r.headers.location, url).href)); }
        let d = ''; r.setEncoding('utf8'); r.on('data', c => { d += c; if (d.length > 6e6) { r.destroy(); reject(new Error('trop gros')); } });
        r.on('end', () => r.statusCode === 200 ? resolve(d) : reject(new Error('HTTP ' + r.statusCode)));
      }).on('error', reject).on('timeout', function () { this.destroy(new Error('delai depasse')); });
    } catch (e) { reject(e); }
  });
}
function parseAntigravity(html) {
  let s = html; const i = s.indexOf('<main'); if (i > 0) s = s.slice(i);
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<h[1-4][^>]*>/g, '\n## ').replace(/<li[^>]*>/g, '\n- ').replace(/<\/(p|div|h\d|li)>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ');
  const out = []; let sec = '', cur = null;
  for (const l0 of s.split('\n')) {
    const l = l0.replace(/\s+/g, ' ').trim(); if (!l) continue; let m;
    if (/^## Antigravity (App|CLI|SDK|IDE)\b/.test(l) || /^## IDE extensions/.test(l)) { sec = l.slice(3); cur = null; continue; }
    if ((m = l.match(/^## v?(\d+\.\d+\.\d+)\s*$/))) { cur = { sec, v: m[1], date: '', title: '', items: [] }; out.push(cur); continue; }
    if (!cur) continue;
    if (/^[A-Z][a-z]+ \d{1,2}, \d{4}$/.test(l)) { cur.date = l; continue; }
    if (l.startsWith('## ') && !cur.title) { cur.title = l.slice(3); continue; }
    if (l.startsWith('- ')) cur.items.push(l.slice(2));
  }
  return out;
}
async function newsCollect() {
  const ups = [], errs = [];
  const frDate = d => { const t = Date.parse(d); return t ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : String(d || ''); };
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; const k = s.lastIndexOf(' ', n); return (k > n * 0.6 ? s.slice(0, k) : s.slice(0, n)).replace(/[,;:\s]+$/, '') + '…'; };
  const add = (engine, v, date, title, items, url) => { if (v && items.length) ups.push({ id: engine + '@' + v, engine, label: NEWS_LABEL[engine], v, date: date ? frDate(date) : '', title: clip(title, 260), items: items.map(x => clip(x, 800)).slice(0, 10), more: Math.max(0, items.length - 10), url: url || '' }); };
  await Promise.all([
    (async () => { // Claude Code : CHANGELOG.md
      let curr = null; const rel = [];
      for (const l of (await nouvGet('https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md')).split('\n')) {
        const h = l.match(/^## (\S+)/); if (h) { if (rel.length >= 2) break; curr = { v: h[1], items: [] }; rel.push(curr); continue; }
        const it = l.match(/^- (.+)/); if (it && curr) curr.items.push(it[1]);
      }
      for (const r of rel) add('claude', r.v, '', '', r.items, 'https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md');
    })().catch(e => errs.push('claude : ' + e.message)),
    (async () => { // Codex : derniere version stable
      const r = JSON.parse(await nouvGet('https://api.github.com/repos/openai/codex/releases/latest'));
      const items = String(r.body || '').split('\n').map(l => l.match(/^\s*[-*] (.+)/)).filter(Boolean).map(m => m[1].replace(/\s*\(?\[?#\d+\]?.*$/, '')).filter(x => x.length > 3);
      add('codex', String(r.tag_name || '').replace(/^rust-v|^v/, ''), (r.published_at || '').slice(0, 10), '', items, r.html_url || 'https://github.com/openai/codex/releases');
    })().catch(e => errs.push('codex : ' + e.message)),
    (async () => { // OpenCode : 2 dernieres versions stables
      const js = JSON.parse(await nouvGet('https://api.github.com/repositories/975734319/releases?per_page=12')); let n = 0;
      for (const r of js) {
        if (r.prerelease || r.draft || n >= 2) continue;
        const items = String(r.body || '').split('\n').map(l => l.match(/^\s*[-*] (.+)/)).filter(Boolean).map(m => m[1].replace(/\s*\(?\[?#\d+\]?.*$/, '')).filter(x => x.length > 3);
        if (!items.length) continue; n++; add('opencode', String(r.tag_name || '').replace(/^v/, ''), (r.published_at || '').slice(0, 10), '', items, r.html_url || 'https://github.com/anomalyco/opencode/releases');
      }
    })().catch(e => errs.push('opencode : ' + e.message)),
    (async () => { // Gemini = Antigravity CLI : journal officiel
      const cli = parseAntigravity(await nouvGet('https://antigravity.google/changelog')).filter(x => x.sec === 'Antigravity CLI').slice(0, 2);
      for (const r of cli) add('google', r.v, r.date, r.title, r.items, 'https://antigravity.google/changelog');
    })().catch(e => errs.push('gemini : ' + e.message))
  ]);
  return { ups, errs };
}
// Traduction francaise par Haiku (une mise a jour a la fois, en arriere-plan, resultat garde sur disque)
const NEWS_SYS = 'Tu traduis en francais simple et naturel des notes de version d un logiciel. On te donne un objet JSON {"title":"...","items":["..."]}. '
  + 'Reponds UNIQUEMENT le meme objet JSON traduit, meme nombre d items, dans le meme ordre. Garde tels quels les noms de commandes, options, variables, fichiers et le code (entre accents graves ou non). Phrases courtes, sans markdown.';
async function newsTranslateQueue(ups) {
  if (newsTrBusy) return; newsTrBusy = true;
  try {
    for (const u of ups) {
      if (newsFr[u.id]) continue;
      const input = JSON.stringify({ title: u.title || '', items: u.items });
      const out = await new Promise(resolve => {
        try {
          try { fs.mkdirSync(RECAP_CWD, { recursive: true }); } catch (e) { /* existe */ }
          const env = Object.assign({}, process.env, accEnv(accActive())); for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
          const p = spawn(CLAUDE, ['-p', '--model', 'haiku', '--output-format', 'json', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--tools', '', '--system-prompt', NEWS_SYS], { cwd: RECAP_CWD, windowsHide: true, env });
          let o = ''; p.stdout.on('data', d => { o += d; }); p.on('error', () => resolve(''));
          const kill = setTimeout(() => { try { p.kill(); } catch (e) { /* fini */ } }, 90000);
          p.on('close', () => { clearTimeout(kill); resolve(o); }); p.stdin.end(input);
        } catch (e) { resolve(''); }
      });
      try {
        const txt = String(JSON.parse(out).result || ''), o = JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0]);
        if (Array.isArray(o.items) && o.items.length === u.items.length) { newsFr[u.id] = { title: String(o.title || '').slice(0, 350), items: o.items.map(x => String(x).slice(0, 1000)) }; writeLater(NEWS_FR_FILE, JSON.stringify(newsFr)); }
      } catch (e) { /* on reessaiera */ }
    }
  } finally { newsTrBusy = false; }
}
async function newsFeed() {
  if (!newsCache || Date.now() - newsCache.at > 3 * 3600 * 1000) {
    const c = await newsCollect();
    if (c.ups.length || !newsCache) newsCache = { at: Date.now(), ups: c.ups, errs: c.errs }; else newsCache.at = Date.now() - 3 * 3600 * 1000 + 600000; // echec : on garde l'ancien, nouvel essai dans 10 min
  }
  const todo = newsCache.ups.filter(u => !newsRead[u.id] && !newsFr[u.id]); if (todo.length) newsTranslateQueue(todo).catch(() => { /* reessai plus tard */ });
  const ups = newsCache.ups.map(u => { const f = newsFr[u.id]; return Object.assign({}, u, f ? { title: f.title, items: f.items, fr: true } : { fr: false }, { read: !!newsRead[u.id] }); });
  return { ok: true, updates: ups, unread: ups.filter(u => !u.read).length, errs: newsCache.errs };
}
function newsMark(ids, all) {
  const list = all ? (newsCache ? newsCache.ups.map(u => u.id) : []) : ids;
  for (const id of list) if (typeof id === 'string' && id.length < 80) newsRead[id] = Date.now();
  writeLater(NEWS_READ_FILE, JSON.stringify(newsRead));
  return { ok: true };
}
