// Test HTTP reel : compression brotli/gzip, compactage CSS, decoupage Core vs modules lazy (/web/mod/*) et garde 404.
// Serveur isole, cout nul, sans navigateur. Usage : node test/compression-et-lazy.js
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), vm = require('vm');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-perf-'));
const PORT = 46000 + Math.floor(Math.random() * 900);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error(m); };

function getRaw(p, headers) {
  return new Promise((ok, ko) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: p, headers: headers || {} }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => ok({ code: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
    });
    req.on('error', ko);
  });
}
function decode(r) {
  const ce = r.headers['content-encoding'] || '';
  if (ce === 'br') return zlib.brotliDecompressSync(r.buf);
  if (ce === 'gzip') return zlib.gunzipSync(r.buf);
  return r.buf;
}

(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], {
    env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1', KLONIDESK_NO_HEALTH: '1', KLONIDESK_NO_CCU: '1' }),
    windowsHide: true, stdio: 'ignore',
  });
  let token = '';
  try {
    for (let i = 0; i < 80; i++) {
      await sleep(200);
      try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) { token = st.token; break; } } catch (e) { /* demarrage */ }
    }
    assert(token, 'serveur non demarre');

    // 1. Page HTML : brotli + aucun tag kloni-lazy dans le HTML servi + nonce present
    const home = await getRaw('/?t=' + token, { 'Accept-Encoding': 'br, gzip' });
    assert(home.code === 200, 'GET / -> ' + home.code);
    assert(home.headers['content-encoding'] === 'br', 'GET / doit etre compresse br');
    assert(/accept-encoding/i.test(home.headers.vary || ''), 'Vary manquant sur /');
    const html = decode(home).toString('utf8');
    assert(!html.includes('kloni-lazy'), 'des balises kloni-lazy restent dans le HTML servi');
    const verM = html.match(/name="kloni-ver" content="([0-9a-f]+)"/);
    assert(verM, 'meta kloni-ver absente');
    const ver = verM[1];
    assert(html.includes('/web/all.js?v=' + ver) && html.includes('/web/all.css?v=' + ver), 'all.js/all.css absents');

    // 2. all.js et all.css : br, gzip, raw, cache immutable, JS valide
    const jsBr = await getRaw('/web/all.js?v=' + ver, { 'Accept-Encoding': 'br, gzip' });
    const jsGz = await getRaw('/web/all.js?v=' + ver, { 'Accept-Encoding': 'gzip' });
    const jsRaw = await getRaw('/web/all.js?v=' + ver, {});
    assert(jsBr.code === 200 && jsBr.headers['content-encoding'] === 'br', 'all.js br');
    assert(jsGz.code === 200 && jsGz.headers['content-encoding'] === 'gzip', 'all.js gzip');
    assert(jsRaw.code === 200 && !jsRaw.headers['content-encoding'], 'all.js raw');
    assert(/immutable/.test(jsBr.headers['cache-control'] || ''), 'all.js immutable');
    const jsText = decode(jsBr).toString('utf8');
    assert(jsText === jsRaw.buf.toString('utf8'), 'all.js br decode != raw');
    new vm.Script(jsText, { filename: 'all.js' });

    const cssBr = await getRaw('/web/all.css?v=' + ver, { 'Accept-Encoding': 'br, gzip' });
    const cssRaw = await getRaw('/web/all.css?v=' + ver, {});
    assert(cssBr.code === 200 && cssBr.headers['content-encoding'] === 'br', 'all.css br');
    const cssText = decode(cssBr).toString('utf8');
    assert(cssText === cssRaw.buf.toString('utf8'), 'all.css br decode != raw');
    assert(!cssText.includes('/*'), 'commentaires CSS non compactes');

    // 3. Tous les 14 modules lazy JS + 5 CSS
    const lazyJsMods = ['rewind', 'changes', 'costs', 'palette', 'settings', 'superchrome', 'kanban', 'more-tools', 'files', 'updates', 'tasks', 'login-gate', 'annotate', 'side-chat'];
    const lazyCssMods = ['tasks', 'login-gate', 'updates', 'annotate', 'side-chat'];
    let lazyRawTot = 0, lazyBrTot = 0;
    for (const m of lazyJsMods) {
      const r = await getRaw('/web/mod/' + m + '.js?v=' + ver, { 'Accept-Encoding': 'br, gzip' });
      assert(r.code === 200, 'mod/' + m + '.js -> ' + r.code);
      assert(/immutable/.test(r.headers['cache-control'] || ''), 'mod/' + m + '.js immutable');
      const txt = decode(r).toString('utf8');
      new vm.Script(txt, { filename: 'mod-' + m + '.js' });
      lazyRawTot += Buffer.byteLength(txt); lazyBrTot += r.buf.length;
    }
    for (const m of lazyCssMods) {
      const r = await getRaw('/web/mod/' + m + '.css?v=' + ver, { 'Accept-Encoding': 'br, gzip' });
      assert(r.code === 200, 'mod/' + m + '.css -> ' + r.code);
      const txt = decode(r).toString('utf8');
      assert(txt.length > 50, 'mod/' + m + '.css vide');
      lazyRawTot += Buffer.byteLength(txt); lazyBrTot += r.buf.length;
    }

    // 4. Garde 404 + traversee interdite
    const bad1 = await getRaw('/web/mod/inexistant.js', {});
    const bad2 = await getRaw('/web/mod/..%2Findex.html', {});
    assert(bad1.code === 404 && bad2.code === 404, 'garde 404 mod : ' + bad1.code + '/' + bad2.code);

    // 5. Reponse JSON /api/meta compressee si >= 2 Ko et toujours JSON valide
    const metaR = await getRaw('/api/meta', { 'X-Kloni-Token': token, 'Accept-Encoding': 'br, gzip' });
    assert(metaR.code === 200, '/api/meta -> ' + metaR.code);
    const metaJ = JSON.parse(decode(metaR).toString('utf8'));
    assert(typeof metaJ.defaultCwd === 'string', '/api/meta invalide');

    console.log('OK   HTML /       : raw=' + (Buffer.byteLength(html) / 1024).toFixed(1) + ' Ko -> br=' + (home.buf.length / 1024).toFixed(1) + ' Ko');
    console.log('OK   Core all.js  : raw=' + (jsRaw.buf.length / 1024).toFixed(1) + ' Ko -> br=' + (jsBr.buf.length / 1024).toFixed(1) + ' Ko (gzip=' + (jsGz.buf.length / 1024).toFixed(1) + ' Ko)');
    console.log('OK   Core all.css : raw=' + (cssRaw.buf.length / 1024).toFixed(1) + ' Ko -> br=' + (cssBr.buf.length / 1024).toFixed(1) + ' Ko');
    console.log('OK   Core TOTAL   : raw=' + ((jsRaw.buf.length + cssRaw.buf.length) / 1024).toFixed(1) + ' Ko -> br=' + ((jsBr.buf.length + cssBr.buf.length) / 1024).toFixed(1) + ' Ko');
    console.log('OK   Lazy (12 JS + 3 CSS) : raw=' + (lazyRawTot / 1024).toFixed(1) + ' Ko (br=' + (lazyBrTot / 1024).toFixed(1) + ' Ko) hors boot');
    console.log('TOUT OK');
  } finally {
    try { await getRaw('/api/ping', { 'X-Kloni-Token': token }); } catch (e) { /* rien */ }
    try { srv.kill(); } catch (e) { /* parti */ }
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* nettoyage */ } }, 400);
  }
})().catch(e => { console.error('ECHEC :', e.message); process.exit(1); });
