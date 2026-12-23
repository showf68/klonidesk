'use strict';
// ---------- Serveur HTTP (127.0.0.1 + jeton + controle Host/Origin) ----------
// Apres un redemarrage (mise a jour), on reprend le meme port et le meme jeton : la fenetre deja ouverte se reconnecte seule.
let previous = null;
try { previous = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { /* premier lancement */ }
const TOKEN = process.argv.includes('--restart') && previous && /^[0-9a-f]{48}$/.test(previous.token) ? previous.token : crypto.randomBytes(24).toString('hex');
// La page : web/index.html (structure) + web/css/*.css + web/js/*.js (decoupee par sujet le 17/11)
const WEB = path.join(__dirname, 'web');
const PAGE = path.join(WEB, 'index.html');
// Version de la page = empreinte de tous ses fichiers (bouton de rechargement rouge des qu'un seul change)
// 24/12 (Grand Audit 04) : l'empreinte de CHAQUE fichier est retenue tant que sa taille et ses dates n'ont pas bouge, en memoire et
// sur le disque. Avant, 114 fichiers (2,2 Mo) etaient relus a chaque controle, et 0,8 s d'un bloc juste apres une relance (carte SD).
const FILE_SUMS = path.join(DATA_DIR, 'cache-empreintes.json');
let _sums = null, _sumsTimer = null;
function fileSum(f) { // empreinte du contenu, '' si le fichier a disparu
  if (!_sums) { _sums = new Map(); try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(FILE_SUMS, 'utf8')))) if (Array.isArray(v) && /^[0-9a-f]{40}$/.test(v[1])) _sums.set(k, v); } catch (e) { /* premier passage */ } }
  let st; try { st = fs.statSync(f); } catch (e) { _sums.delete(f); return ''; }
  const key = st.size + '|' + st.mtimeMs + '|' + st.ctimeMs, had = _sums.get(f);
  if (had && had[0] === key) return had[1];
  let sum; try { sum = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return ''; }
  if (Date.now() - st.mtimeMs > 2000) { // un fichier en cours d'ecriture n'est pas retenu : deux ecritures dans la meme milliseconde
    _sums.set(f, [key, sum]);
    if (!_sumsTimer) { _sumsTimer = setTimeout(() => { _sumsTimer = null; fs.writeFile(FILE_SUMS + '.tmp', JSON.stringify(Object.fromEntries(_sums)), e => { if (!e) fs.rename(FILE_SUMS + '.tmp', FILE_SUMS, () => {}); }); }, 3000); _sumsTimer.unref(); }
  }
  return sum;
}
// Cache court (1 s) : une rafale de requetes (/, all.js, all.css, /api/version) ne refait meme pas les controles de dates
let _pageVerAt = 0, _pageVerVal = '';
function pageVer() {
  const now = Date.now();
  if (_pageVerVal && now - _pageVerAt < 1000) return _pageVerVal;
  const h = crypto.createHash('sha1');
  const walk = d => { let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1); } catch (e) { return; } for (const e of ents) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else h.update(e.name + ' ' + fileSum(p) + '\n'); } };
  walk(WEB);
  _pageVerVal = h.digest('hex').slice(0, 12); _pageVerAt = now;
  return _pageVerVal;
}
let PORT = 0;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.setEncoding('utf8');
    req.on('data', c => { d += c; if (d.length > 40e6) { reject(new Error('trop gros')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(e); } });
  });
}
// Comparaison de jeton en temps constant. Longueur comparee en OCTETS : avec un caractere non ASCII, meme nombre de
// caracteres mais pas d'octets => crypto.timingSafeEqual levait une exception et la requete restait sans reponse (audit 25/11).
function tokEq(a, b) { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); }

// Compression HTTP (09/12) : brotli prioritaire, sinon gzip. Pre-calculee en cache pour les bundles, a la volee pour HTML/JSON >= 2 Ko.
function acceptEnc(req) {
  const ae = String(req && req.headers && req.headers['accept-encoding'] || '');
  if (/\bbr\b/i.test(ae)) return 'br';
  if (/\bgzip\b/i.test(ae)) return 'gzip';
  return '';
}
const brotliP = require('util').promisify(zlib.brotliCompress), gzipP = require('util').promisify(zlib.gzip);
async function precomp(buf) {
  const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const [br, gzip] = await Promise.all([brotliP(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }), gzipP(raw, { level: 6 })]);
  return { raw, br, gzip };
}
function sendComp(req, res, code, headers, item) {
  const enc = item && item.raw.length >= 1024 ? acceptEnc(req) : '';
  const body = enc && item[enc] ? item[enc] : item.raw;
  const h = Object.assign({ Vary: 'Accept-Encoding' }, headers, { 'Content-Length': body.length });
  if (enc && item[enc]) h['Content-Encoding'] = enc;
  res.writeHead(code, h);
  res.end(body);
}
function sendRawComp(req, res, code, headers, buf, minBytes) {
  const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const enc = raw.length >= (minBytes || 1024) ? acceptEnc(req) : '';
  let body = raw;
  const h = Object.assign({}, headers);
  if (enc === 'br') { body = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }); h['Content-Encoding'] = 'br'; h.Vary = 'Accept-Encoding'; }
  else if (enc === 'gzip') { body = zlib.gzipSync(raw, { level: 4 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = body.length;
  res.writeHead(code, h);
  res.end(body);
}
function json(res, code, o) {
  if (res._idem) idemEnd(res, code, o); // 61-hors-ligne.js : reponse retenue pour un renvoi de l'appli
  if (code >= 400) errOfResponse(res, code, o); // 62-journal-erreurs.js : aucune erreur ne se perd
  sendRawComp(res.req, res, code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, Buffer.from(JSON.stringify(o)), 2048);
}

// Version du serveur = empreinte de kloni.js + src/*.js (le code qui tourne : lue au demarrage ; sur le disque : relue avec cache 1 s)
let _srvVerAt = 0, _srvVerVal = '';
function serverVer() {
  const now = Date.now();
  if (_srvVerVal && now - _srvVerAt < 1000) return _srvVerVal;
  const h = crypto.createHash('sha1'); h.update(fileSum(__filename));
  for (const f of fs.readdirSync(path.join(__dirname, 'src')).sort()) h.update(f + ' ' + fileSum(path.join(__dirname, 'src', f)) + '\n');
  _srvVerVal = h.digest('hex').slice(0, 12); _srvVerAt = now;
  return _srvVerVal;
}
const SERVER_VER = serverVer();

// ---------- Page en 2 fichiers + modules charges a la demande (29/11 + 09/12) ----------
// On sert UN /web/all.css et UN /web/all.js (Core uniquement) pre-compres brotli/gzip, plus des modules /web/mod/<nom>.(js|css)
// declares dans web/index.html par <script type="text/kloni-lazy" data-mod="..."> et <link rel="kloni-lazy" data-mod="...">.
// Chaque fichier de all.js reste evalue A PART (isolation des erreurs + sourceURL). URL versionnee (?v=pageVer) => cache immutable.
// Repli : /?bundle=0 (fichiers Core separes).
function compactCss(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]+|[ \t]+$/gm, '').replace(/\n{2,}/g, '\n').trim();
}
function buildJsBundle(files) {
  if (files.length === 1) return files[0][1] + '\n//# sourceURL=/web/js/' + files[0][0] + '\n';
  return '(function () {\n  var n = (document.currentScript && document.currentScript.nonce) || window._KLONI_NONCE || "", F = ' + JSON.stringify(files).replace(/<\/script/gi, '<\\/script') + ';\n' +
    '  for (var i = 0; i < F.length; i++) { var s = document.createElement("script"); if (n) s.nonce = n; s.textContent = F[i][1] + "\\n//# sourceURL=/web/js/" + F[i][0]; document.body.appendChild(s); }\n})();\n';
}
let bundleCache = { ver: '', js: null, css: null, mods: null }, bundleBusy = null;
// Lecture et compression hors de la boucle principale (24/12) : ce paquet bloquait tout le serveur ~1 s a chaque relance.
function pageBundle() {
  const ver = pageVer();
  if (bundleCache.ver === ver && bundleCache.js) return Promise.resolve(bundleCache);
  if (bundleBusy && bundleBusy.ver === ver) return bundleBusy.p;
  const job = { ver, p: null };
  job.p = pageBundleBuild(ver).then(b => { if (bundleBusy === job) bundleCache = b; return b; }).finally(() => { if (bundleBusy === job) bundleBusy = null; });
  bundleBusy = job;
  return job.p;
}
async function pageBundleBuild(ver) {
  const rd = f => fs.promises.readFile(f, 'utf8');
  const html = await rd(PAGE);
  const jsNames = [...html.matchAll(/<script src="\/web\/js\/([\w.-]+\.js)\?v=__PAGE_VER__"><\/script>/g)].map(m => m[1]);
  const cssNames = [...html.matchAll(/<link rel="stylesheet" href="\/web\/css\/([\w.-]+\.css)\?v=__PAGE_VER__">/g)].map(m => m[1]);
  const files = await Promise.all(jsNames.map(async n => [n, await rd(path.join(WEB, 'js', n))]));
  const js = buildJsBundle(files);
  const css = compactCss((await Promise.all(cssNames.map(n => rd(path.join(WEB, 'css', n))))).join('\n'));
  const modJs = new Map(), modCss = new Map();
  for (const m of html.matchAll(/<script type="text\/kloni-lazy" data-mod="([a-z0-9-]+)" src="\/web\/js\/([\w.-]+\.js)\?v=__PAGE_VER__"><\/script>/g)) {
    if (!modJs.has(m[1])) modJs.set(m[1], []);
    modJs.get(m[1]).push([m[2], await rd(path.join(WEB, 'js', m[2]))]);
  }
  for (const m of html.matchAll(/<link rel="kloni-lazy" data-mod="([a-z0-9-]+)" href="\/web\/css\/([\w.-]+\.css)\?v=__PAGE_VER__">/g)) {
    if (!modCss.has(m[1])) modCss.set(m[1], []);
    modCss.get(m[1]).push(await rd(path.join(WEB, 'css', m[2])));
  }
  const mods = Object.create(null);
  for (const k of new Set([...modJs.keys(), ...modCss.keys()])) {
    mods[k] = {
      js: modJs.has(k) ? await precomp(buildJsBundle(modJs.get(k))) : null,
      css: modCss.has(k) ? await precomp(compactCss(modCss.get(k).join('\n'))) : null,
    };
  }
  const [cjs, ccss] = await Promise.all([precomp(js), precomp(css)]);
  return { ver, js: cjs, css: ccss, mods, jsN: jsNames.length, cssN: cssNames.length };
}
function stripLazyTags(html) {
  return html
    .replace(/<link rel="kloni-lazy" data-mod="[a-z0-9-]+" href="\/web\/css\/[\w.-]+\.css\?v=__PAGE_VER__">\r?\n?/g, '')
    .replace(/<script type="text\/kloni-lazy" data-mod="[a-z0-9-]+" src="\/web\/js\/[\w.-]+\.js\?v=__PAGE_VER__"><\/script>\r?\n?/g, '');
}
// index.html -> 2 balises Core au lieu de 80+ (les modules lazy sont retires du HTML et charges au 1er besoin)
function bundleHtml(html) {
  let js = false, css = false;
  html = stripLazyTags(html);
  html = html.replace(/<link rel="stylesheet" href="\/web\/css\/[\w.-]+\.css\?v=__PAGE_VER__">\r?\n?/g, () => css ? '' : (css = true, '<link rel="stylesheet" href="/web/all.css?v=__PAGE_VER__">\n'));
  html = html.replace(/<script src="\/web\/js\/[\w.-]+\.js\?v=__PAGE_VER__"><\/script>\r?\n?/g, () => js ? '' : (js = true, '<script src="/web/all.js?v=__PAGE_VER__"></script>\n'));
  return html;
}
