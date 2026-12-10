'use strict';
// ---------- Outils MCP « a la demande » (23/11, l’auteur : « que les MCP se reveillent seulement si j'en ai besoin ») ----------
// Avant : chaque session lancait TOUS ses outils (Gmail, MySQL, navigateur...) au demarrage et les gardait en vie (~340 Mo par
// session, 18 sessions = plusieurs Go), qu'ils servent ou non. Maintenant, chaque outil stdio passe par un portier
// (tools/mcp-lazy.py, ~8 Mo) qui repond a Claude depuis un cache et ne lance le vrai outil qu'au premier appel, puis l'arrete
// apres un moment sans usage. Mesure (23/11) : avec cache, liste des outils en 0,08 s sans rien lancer ; reveil < 1 s.
// Technique : on genere un --mcp-config qui reprend les outils du depot (<cwd>/.mcp.json) et ceux de la configuration
// (CONFIG.extraArgs --mcp-config ...), chacun enveloppe par le portier, MEME NOM : Claude Code prend la version passee par
// --mcp-config plutot que celle du depot (verifie le 23/11), donc le depot et les PC ne changent pas.
// Desactivable : SETTINGS.lazyMcp === false. Sans python3 : rien ne change.
const LAZY_SHIM = path.join(__dirname, 'tools', 'mcp-lazy.py');
let lazyPy;
function lazyPython() {
  if (lazyPy !== undefined) return lazyPy;
  lazyPy = '';
  for (const c of IS_WIN ? ['python', 'py'] : ['python3']) {
    try { require('child_process').execFileSync(c, ['--version'], { stdio: 'ignore', timeout: 5000, windowsHide: true }); lazyPy = c; break; } catch (e) { /* absent */ }
  }
  return lazyPy;
}
// delai d'extinction par outil : le navigateur garde ses pages plus longtemps
function lazyIdle(name) { return /navig|playwright|chrome/i.test(name) ? 1800 : 600; }
// ${VAR:-defaut} comme Claude Code (.mcp.json ICALL : MYSQL_PASS = ${ICALL_MCP_MYSQL_PASS:-..}, 11/12/2026) : tout env recopie
// hors de Claude Code (agy, --mcp-config genere) doit etre developpe, sinon la formule part comme mot de passe.
function mcpExpandEnv(value) {
  return String(value).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (m, n, d) => process.env[n] !== undefined ? process.env[n] : (d !== undefined ? d : ''));
}
function readMcp(file) { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return (j && j.mcpServers) || {}; } catch (e) { return {}; } }

// ---------- Hub MCP partage (06/12/2026, serveur sature) ----------
// Le portier ci-dessus est PAR SESSION : 4 outils x 20 sessions = 80 python3 (~800 Mo) sur serveur, et un vrai serveur par session
// reveillee. Le hub du depot PROJET (.claude/mcp/mcp-lazy-hub.js, DOCS/kb/claude-code-cli.md) sert UN serveur pour toutes les
// sessions de la machine (mysql : une instance par session, « perSession », car il garde un etat). S'il repond et sert un outil
// pris dans le MEME fichier source que celui de la session (meme nom), la session passe par lui en HTTP : 0 portier pour cet
// outil. Sinon (hub absent, autre depot qui a son propre « mysql », definition differente) : portier comme avant.
// Desactivable : SETTINGS.mcpHub === false. Config du hub : ~/.claude/mcp-lazy-hub.json (port + servers).
const HUB_CONF = path.join(HOME, '.claude', 'mcp-lazy-hub.json');
const mcpHub = { names: null, port: 0, at: 0, busy: false };
function hubConf() { try { const c = JSON.parse(fs.readFileSync(HUB_CONF, 'utf8')); return c && c.port && c.servers ? c : null; } catch (e) { return null; } }
// Sonde en arriere-plan (mcpArgsFor est synchrone) : GET /_status, noms servis = cles sans « # » (« mysql#<session> » = instance)
function hubProbe() {
  if (mcpHub.busy) return;
  const c = hubConf();
  if (!c) { mcpHub.names = null; mcpHub.at = Date.now(); return; }
  mcpHub.busy = true;
  const done = names => { mcpHub.busy = false; mcpHub.at = Date.now(); if (!!names !== !!mcpHub.names) log('mcp hub', names ? 'joignable sur ' + c.port + ' : ' + [...names].join(' ') : 'injoignable : portiers par session'); mcpHub.names = names; mcpHub.port = c.port; };
  const r = require('http').get({ host: '127.0.0.1', port: c.port, path: '/_status', timeout: 2000 }, res => {
    let b = ''; res.setEncoding('utf8'); res.on('data', d => { b += d; });
    res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (e) { /* pas le hub */ } done(res.statusCode === 200 && j && j.serveurs ? new Set(Object.keys(j.serveurs).filter(k => !k.includes('#'))) : null); });
  });
  r.on('error', () => done(null)); r.on('timeout', () => r.destroy(new Error('delai')));
}
if (SETTINGS.mcpHub !== false) { hubProbe(); setInterval(hubProbe, 30000).unref(); }
const samePath = (a, b) => { const n = p => path.resolve(p); return IS_WIN ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b); };
// Entree HTTP vers le hub pour cet outil, ou null. src = fichier d'ou vient la definition de la session.
function hubEntryFor(name, v, src, cwd) {
  if (SETTINGS.mcpHub === false || !mcpHub.names || !mcpHub.names.has(name)) return null;
  const c = hubConf(), e = c && c.servers[name];
  if (!e || !e.from || !src || !samePath(e.from, src) || (e.name && e.name !== name)) return null; // definition prise au meme endroit
  // chemin relatif dans la commande (gmail : .claude/mcp/gmail-mcp.js) : le hub le resout depuis SON dossier (e.cwd ou celui du
  // fichier source) ; la session, depuis le sien => seulement si c'est le meme dossier
  const rel = [v.command, ...(v.args || [])].some(a => /[\\/]/.test(String(a)) && !path.isAbsolute(String(a)));
  if (rel && !(cwd && samePath(e.cwd || path.dirname(e.from), cwd))) return null;
  return { type: 'http', url: 'http://127.0.0.1:' + c.port + '/' + name };
}

// Renvoie les arguments a passer a Claude a la place de CONFIG.extraArgs (memes arguments si rien a faire)
function mcpArgsFor(cwd, extra) {
  extra = (extra || []).map(String);
  const lazyOk = SETTINGS.lazyMcp !== false && !!lazyPython() && fs.existsSync(LAZY_SHIM);
  if (!lazyOk && !mcpHub.names) return extra;
  const rest = [], files = [];
  for (let i = 0; i < extra.length; i++) { if (extra[i] === '--mcp-config' && i + 1 < extra.length) files.push(extra[++i]); else rest.push(extra[i]); }
  const servers = {}, srcOf = {};
  const take = f => { for (const [n, v] of Object.entries(readMcp(f))) { servers[n] = v; srcOf[n] = f; } };
  if (cwd) take(path.join(cwd, '.mcp.json'));
  for (const f of files) take(f);
  const wrapped = {};
  let changed = false;
  for (const [name, v] of Object.entries(servers)) {
    if (!v || typeof v !== 'object') continue;
    if (!v.command || (v.type && v.type !== 'stdio')) { wrapped[name] = v; continue; } // http / sse : deja leger
    const h = hubEntryFor(name, v, srcOf[name], cwd);
    if (h) { wrapped[name] = h; changed = true; continue; }
    if (!lazyOk) { wrapped[name] = v; continue; }
    wrapped[name] = Object.assign({}, v, v.env ? { env: Object.fromEntries(Object.entries(v.env).map(([k, x]) => [k, mcpExpandEnv(x)])) } : {}, { command: lazyPython(), args: [LAZY_SHIM, '--name', name, '--idle', String(lazyIdle(name)), '--', v.command, ...(v.args || [])] });
    changed = true;
  }
  if (!changed) return extra;
  if (!Object.keys(wrapped).length) return extra;
  const body = JSON.stringify({ mcpServers: wrapped }, null, 1);
  const dir = path.join(DATA_DIR, 'mcp-lazy');
  const out = path.join(dir, require('crypto').createHash('sha1').update(body).digest('hex').slice(0, 16) + '.json');
  try {
    if (!fs.existsSync(out)) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(out, body, { mode: 0o600 }); } // peut contenir des secrets d'outils (env)
  } catch (e) { return extra; }
  return [...rest, '--mcp-config', out];
}
