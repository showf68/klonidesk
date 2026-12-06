// Test du branchement des sessions sur le hub MCP partage (src/34-mcp-a-la-demande.js, 06/12/2026). Usage : node test/hub-mcp.js
// Faux hub (GET /_status) sur un port libre, faux HOME avec ~/.claude/mcp-lazy-hub.json. Aucun reseau, aucun vrai outil.
// Temoins : hub coupe => aucune entree http ; autre depot avec son propre « mysql » => pas le hub ; chemin relatif depuis
// un autre dossier => pas le hub ; outil absent du hub (navigateur) => definition d'origine (ou portier).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), http = require('http');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-hub-'));
const projet = path.join(tmp, 'PROJET'), autre = path.join(tmp, 'AUTRE'), cfgDir = path.join(tmp, 'cfg');
for (const d of [projet, autre, cfgDir, path.join(tmp, '.claude')]) fs.mkdirSync(d, { recursive: true });
const mysqlDef = { command: 'mcp-server-mysql', args: [], env: { MYSQL_HOST: 'h' } };
fs.writeFileSync(path.join(projet, '.mcp.json'), JSON.stringify({ mcpServers: { mysql: mysqlDef, gmail: { command: 'node', args: ['.claude/mcp/gmail-mcp.js'] } } }));
fs.writeFileSync(path.join(autre, '.mcp.json'), JSON.stringify({ mcpServers: { mysql: { command: 'mcp-server-mysql', args: [], env: { MYSQL_HOST: 'autre' } }, gmail: { command: 'node', args: ['.claude/mcp/gmail-mcp.js'] } } }));
const extra = path.join(cfgDir, 'browser-mcp.json');
fs.writeFileSync(extra, JSON.stringify({ mcpServers: { navigateur: { command: 'node', args: ['/opt/playwright/cli.js'] }, bank: { command: '/usr/local/bin/bank-mcp' } } }));

let up = true;
const hub = http.createServer((req, res) => {
  if (!up) { res.writeHead(503); return res.end(); }
  if (req.url === '/_status') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ pid: 1, serveurs: { mysql: {}, 'mysql#abc': {}, gmail: {}, bank: {} } })); }
  res.writeHead(404); res.end();
});
let ok = true; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

hub.listen(0, '127.0.0.1', async () => {
  const port = hub.address().port;
  fs.writeFileSync(path.join(tmp, '.claude', 'mcp-lazy-hub.json'), JSON.stringify({ port, servers: {
    mysql: { from: path.join(projet, '.mcp.json'), perSession: true }, gmail: { from: path.join(projet, '.mcp.json') }, bank: { from: extra } } }));
  const logs = [];
  const ctx = { require, process, Buffer, console, JSON, Object, Array, String, Date, Math, Set, Map, RegExp, setTimeout, clearTimeout,
    setInterval: (f, ms) => ({ unref() {} }), fs, path, os, HOME: tmp, DATA_DIR: tmp, SETTINGS: { lazyMcp: false }, IS_WIN: process.platform === 'win32',
    __dirname: path.join(__dirname, '..'), log: (...a) => logs.push(a.join(' ')) };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '34-mcp-a-la-demande.js'), 'utf8') + '\n;this.mcpArgsFor = mcpArgsFor; this.hubProbe = hubProbe; this.mcpHub = mcpHub;', ctx);
  for (let i = 0; i < 40 && !ctx.mcpHub.names; i++) await sleep(50);
  const conf = (cwd) => { const a = ctx.mcpArgsFor(cwd, ['--mcp-config', extra]); const i = a.indexOf('--mcp-config'); return i < 0 ? null : JSON.parse(fs.readFileSync(a[i + 1], 'utf8')).mcpServers; };
  const isHub = (s, n) => !!(s && s[n] && s[n].type === 'http' && s[n].url === 'http://127.0.0.1:' + port + '/' + n);

  check('sonde : noms servis lus dans /_status (instances « nom#session » ignorees)', ctx.mcpHub.names && [...ctx.mcpHub.names].sort().join(',') === 'bank,gmail,mysql', ctx.mcpHub.names && [...ctx.mcpHub.names]);
  let s = conf(projet);
  check('session dans PROJET : mysql, gmail, bank passent par le hub', isHub(s, 'mysql') && isHub(s, 'gmail') && isHub(s, 'bank'), s);
  check('outil absent du hub (navigateur) : definition d\'origine', s && s.navigateur && s.navigateur.command === 'node' && !s.navigateur.type, s && s.navigateur);
  s = conf(autre);
  check('TEMOIN autre depot (son propre mysql, autre fichier) : PAS le hub', s && !isHub(s, 'mysql') && s.mysql.env.MYSQL_HOST === 'autre', s && s.mysql);
  check('TEMOIN autre depot : gmail (chemin relatif, autre dossier) PAS le hub', s && !isHub(s, 'gmail'), s && s.gmail);
  check('autre depot : bank (meme fichier de config, chemin absolu) passe par le hub', isHub(s, 'bank'), s && s.bank);

  up = false; ctx.hubProbe(); for (let i = 0; i < 40 && ctx.mcpHub.names; i++) await sleep(50);
  const a = ctx.mcpArgsFor(projet, ['--mcp-config', extra]);
  check('TEMOIN hub coupe : aucune entree http, arguments d\'origine (portier desactive dans ce test)', !ctx.mcpHub.names && a.join(' ') === ['--mcp-config', extra].join(' '), a);
  check('journal : bascule hub joignable / injoignable notee', logs.some(l => /joignable sur/.test(l)) && logs.some(l => /injoignable/.test(l)), logs);

  up = true; ctx.SETTINGS.mcpHub = false; ctx.hubProbe(); await sleep(300);
  s = conf(projet);
  check('reglage mcpHub=false : jamais le hub', !s || !isHub(s, 'mysql'), s);

  hub.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
  console.log(ok ? 'TOUT OK' : 'ECHECS'); process.exit(ok ? 0 : 1);
});
