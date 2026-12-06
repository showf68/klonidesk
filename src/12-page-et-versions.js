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
function pageVer() {
  const h = crypto.createHash('sha1');
  const walk = d => { let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1); } catch (e) { return; } for (const e of ents) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { h.update(e.name); try { h.update(fs.readFileSync(p)); } catch (er) { /* disparu */ } } } };
  walk(WEB);
  return h.digest('hex').slice(0, 12);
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
function json(res, code, o) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); }

function fileVer(f) { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 12); } catch (e) { return '?'; } }
// Version du serveur = empreinte de kloni.js + src/*.js (le code qui tourne : lue au demarrage ; sur le disque : relue a chaque demande)
function serverVer() { const h = crypto.createHash('sha1'); h.update(fs.readFileSync(__filename)); for (const f of fs.readdirSync(path.join(__dirname, 'src')).sort()) { h.update(f); try { h.update(fs.readFileSync(path.join(__dirname, 'src', f))); } catch (e) { /* disparu */ } } return h.digest('hex').slice(0, 12); }
const SERVER_VER = serverVer();

// ---------- Page en 2 fichiers (29/11, « go tout ») ----------
// Mesure du 29/11 : 92 fichiers a l'ouverture (55 JS + 13 CSS + ...) ; par un filtre HTTPS (HTTP/1.1 = 6 connexions, ~280 ms chacune)
// = 1,3 s. On sert UN /web/all.css (concatenation sure) et UN /web/all.js qui recree un <script nonce> par fichier, dans
// l'ordre : chaque fichier reste evalue A PART (une erreur dans l'un n'arrete pas les suivants, comme avant) et garde son nom
// (sourceURL) dans la console. URL versionnee (?v=pageVer) => cache long « immutable » : aucun aller-retour au rechargement.
// Repli : /?bundle=0 (fichiers separes, comme avant).
let bundleCache = { ver: '', js: null, css: null };
function pageBundle() {
  const ver = pageVer();
  if (bundleCache.ver === ver && bundleCache.js) return bundleCache;
  const html = fs.readFileSync(PAGE, 'utf8');
  const jsNames = [...html.matchAll(/<script src="\/web\/js\/([\w.-]+\.js)\?v=__PAGE_VER__"><\/script>/g)].map(m => m[1]);
  const cssNames = [...html.matchAll(/<link rel="stylesheet" href="\/web\/css\/([\w.-]+\.css)\?v=__PAGE_VER__">/g)].map(m => m[1]);
  const files = jsNames.map(n => [n, fs.readFileSync(path.join(WEB, 'js', n), 'utf8')]);
  const js = '(function () {\n  var n = document.currentScript && document.currentScript.nonce, F = ' + JSON.stringify(files).replace(/<\/script/gi, '<\\/script') + ';\n' +
    '  for (var i = 0; i < F.length; i++) { var s = document.createElement("script"); if (n) s.nonce = n; s.textContent = F[i][1] + "\\n//# sourceURL=/web/js/" + F[i][0]; document.body.appendChild(s); }\n})();\n';
  const css = cssNames.map(n => '/* ' + n + ' */\n' + fs.readFileSync(path.join(WEB, 'css', n), 'utf8')).join('\n');
  bundleCache = { ver, js: Buffer.from(js), css: Buffer.from(css), jsN: jsNames.length, cssN: cssNames.length };
  return bundleCache;
}
// index.html -> 2 balises au lieu de 68 (le reste de la page ne change pas)
function bundleHtml(html) {
  let js = false, css = false;
  html = html.replace(/<link rel="stylesheet" href="\/web\/css\/[\w.-]+\.css\?v=__PAGE_VER__">\n?/g, () => css ? '' : (css = true, '<link rel="stylesheet" href="/web/all.css?v=__PAGE_VER__">\n'));
  html = html.replace(/<script src="\/web\/js\/[\w.-]+\.js\?v=__PAGE_VER__"><\/script>\n?/g, () => js ? '' : (js = true, '<script src="/web/all.js?v=__PAGE_VER__"></script>\n'));
  return html;
}
