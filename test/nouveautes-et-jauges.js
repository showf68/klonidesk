// Test Chromium reel :
//  1. Mises a jour a lire (72-nouveautes-claude-code.js) : gras **...**, code `...` dedans, italique, liens, XSS, bouton « voir les N autres » + lien note complete
//  2. Panneau droit (15-panneau-droite-v3.css) : 4 jauges (260/300/340/420 px) et 3 jauges (260 px) sans aucun debordement horizontal
// Usage : node test/nouveautes-et-jauges.js
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CHROME = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chromium introuvable'); process.exit(1); }

let fails = 0;
const check = (ok, what, detail) => {
  if (!ok) fails++;
  console.log((ok ? '  OK    ' : '  ECHEC ') + what + (!ok && detail ? ' -> ' + detail : ''));
};

const CSS_FILES = [
  '01-base.css', '02-barre-laterale.css', '03-panneau-dinformations-a-droite.css', '04-zone-principale.css',
  '06-panneau-modifications.css', '10-barre-du-haut.css', '15-panneau-droite-v3.css',
];

function buildHtml() {
  const css = CSS_FILES.map(f => fs.readFileSync(path.join(ROOT, 'web/css', f), 'utf8')).join('\n');
  const js72 = fs.readFileSync(path.join(ROOT, 'web/js/72-nouveautes-claude-code.js'), 'utf8');
  const js13 = fs.readFileSync(path.join(ROOT, 'web/js/13-panneau-dinformations-a-droite.js'), 'utf8');
  const mFn = js13.match(/function infoModelLabel[\s\S]*?\n\}/);
  const idxHtml = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
  const topMatch = idxHtml.match(/<div id="top">[\s\S]*?<div id="membar"/);
  const topHtml = topMatch ? topMatch[0].replace(/<div id="membar"$/, '') : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${css}
body { margin: 0; padding: 12px; display: block; overflow: auto; }
#info { display: block !important; overflow-x: hidden; }
</style></head><body>
${topHtml}
<div id="conv"></div>
<aside id="info"></aside>
<script>
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
const conv = document.getElementById('conv');
let cur = 's1';
async function api() { return { ok: true }; }
${js72}
${mFn ? mFn[0] : ''}
function mkRing(lbl, pct, sub) {
  const RING = 2 * Math.PI * 44;
  return '<div class="ring"><div class="rw"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="44"/><circle class="in" cx="50" cy="50" r="37"/><circle class="pg low" cx="50" cy="50" r="44" stroke-dasharray="' + RING.toFixed(2) + '" stroke-dashoffset="' + (RING * (1 - pct / 100)).toFixed(2) + '"/></svg><div class="ct"><b class="low">' + pct + '%</b><small>' + esc(lbl) + '</small></div></div><div class="lb">' + esc(sub) + '</div></div>';
}
window.__runTests = function () {
  const out = {};
  // 1. majFmt
  out.bold = majFmt("**Barre d'onglets plus rapide** : La barre ne fait plus de travail inutile.");
  out.boldCode = majFmt("**La politique \`plugin.use\` est plus stricte.** Test \`COPILOT_GITHUB_TOKEN\`.");
  out.italicMath = majFmt("Texte *en italique* et calcul 2 * 3 = 6 et foo_bar_baz.");
  out.link = majFmt("Voir [la note](https://example.com/a?x=1&y=2) ici.");
  out.xss1 = majFmt('<img src=x onerror=alert(1)> **<script>alert(1)<' + '/script>**');
  const xdiv = document.createElement('div'); xdiv.innerHTML = out.xss1;
  out.xss1Active = xdiv.querySelectorAll('img, script, [onerror]').length;
  out.xss2 = majFmt('[clic](javascript:alert(1))');

  // 2. majRow avec 8 items + more=17 + url
  const u1 = {
    id: 'opencode@2.5.0', engine: 'opencode', label: 'OpenCode', v: '2.5.0', date: '9 décembre 2026', fr: true, read: false,
    title: '', url: 'https://github.com/anomalyco/opencode/releases/tag/v2.5.0', more: 17,
    items: [
      "**Une connexion par serveur MCP distant**: Définissez \`pool: false\`.",
      "**Niveaux Copilot Auto**: Connexions \`COPILOT_GITHUB_TOKEN\`.",
      "**Recherche d'accueil**: trouve toutes les sessions.",
      "**La politique \`plugin.use\` est plus stricte.**",
      "Item 5", "Item 6", "Item 7", "Item 8"
    ]
  };
  const r1 = majRow(u1);
  conv.appendChild(r1);
  const mb1 = r1.querySelector('.nwmore');
  const ew1 = r1.querySelector('.nwextw');
  out.r1 = {
    hasRawStars: r1.textContent.includes('**'),
    strongCount: r1.querySelectorAll('strong').length,
    codeCount: r1.querySelectorAll('code').length,
    btnText: mb1 ? mb1.textContent : '',
    extHiddenBefore: ew1 ? ew1.hidden : null,
    visibleLiBefore: [...r1.querySelectorAll('li')].filter(x => !x.hidden).length,
  };
  mb1.click();
  out.r1After = {
    btnGone: !r1.querySelector('.nwmore'),
    extHiddenAfter: ew1 ? ew1.hidden : null,
    extText: ew1 ? ew1.textContent : '',
    extHref: ew1 && ew1.querySelector('a') ? ew1.querySelector('a').getAttribute('href') : '',
    visibleLiAfter: [...r1.querySelectorAll('li')].filter(x => !x.hidden).length,
  };

  // 3. majRow avec 3 items + more=4 (pas de rest, pas de bouton « 0 + 4 »)
  const u2 = { id: 'codex@1.0', engine: 'codex', label: 'Codex', v: '1.0', date: '', fr: true, read: false, title: '', url: 'https://github.com/openai/codex/releases', more: 4, items: ['A', 'B', 'C'] };
  const r2 = majRow(u2);
  conv.appendChild(r2);
  out.r2 = {
    hasMoreBtn: !!r2.querySelector('.nwmore'),
    extVisible: r2.querySelector('.nwextw') ? !r2.querySelector('.nwextw').hidden : false,
    extText: r2.querySelector('.nwextw') ? r2.querySelector('.nwextw').textContent : '',
  };

  // 4. Panneau droit : 4 jauges a 260, 300, 340, 420 px + 3 jauges a 260 px
  const info = document.getElementById('info');
  const rings4Html = '<section class="gauges res"><h5>Ressources<span class="gacc"><i>👤</i><b>ravyhelg · Gemini</b></span></h5><div class="rings rings4">'
    + mkRing('RAM', 35, '5,5 / 16 Go') + mkRing('Contexte', 0, 'nouvelle session')
    + mkRing('5 heures', 5, 'dans 3 h 45') + mkRing('7 jours', 89, 'mar. 15 21:14')
    + '</div></section>';
  const rings3Html = '<section class="gauges res"><h5>Ressources<span class="gacc"><i>👤</i><b>yossef68e</b></span></h5><div class="rings rings3">'
    + mkRing('RAM', 35, '5,5 / 16 Go') + mkRing('Contexte', 12, '24k / 200k') + mkRing('7 jours', 48, 'mer. 16 14:00')
    + '</div></section>';

  function measure(width, html) {
    info.style.width = width + 'px';
    info.innerHTML = html;
    const sec = info.querySelector('section.gauges');
    const sr = sec.getBoundingClientRect();
    const rings = [...sec.querySelectorAll('.ring')];
    const lbs = [...sec.querySelectorAll('.lb')];
    const maxRight = Math.max(...rings.concat(lbs).map(el => el.getBoundingClientRect().right));
    const minLeft = Math.min(...rings.concat(lbs).map(el => el.getBoundingClientRect().left));
    const ys = [...new Set(rings.map(el => Math.round(el.getBoundingClientRect().top / 10) * 10))];
    return {
      width,
      secW: Math.round(sr.width),
      overflowPx: Math.round((maxRight - sr.right) * 10) / 10,
      leftUnderflowPx: Math.round((sr.left - minLeft) * 10) / 10,
      scrollOverflow: sec.scrollWidth - sec.clientWidth,
      rows: ys.length,
    };
  }
  out.g4_260 = measure(260, rings4Html);
  out.g4_300 = measure(300, rings4Html);
  out.g4_340 = measure(340, rings4Html);
  out.g4_420 = measure(420, rings4Html);
  out.g3_260 = measure(260, rings3Html);

  // 5. Bouton Remote Control en 1re position a gauche dans #info .iact (Claude seulement, 5 boutons sans debordement)
  info.style.width = '300px';
  info.innerHTML = '<div class="ih"><b>Session Claude</b><div class="ist"><span class="pill idle"><i></i>au repos</span><span class="mb opus">Claude · Opus</span></div>'
    + '<div class="iact">'
    + '<button data-act="rc" class="rc" aria-pressed="false"><i><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg></i><span>Remote</span></button>'
    + '<button data-act="fav" class="fav"><i>&#9734;</i><span>Favori</span></button>'
    + '<button data-act="rename"><i>&#9998;</i><span>Renommer</span></button>'
    + '<button data-act="later"><i>&#9719;</i><span>Plus tard</span></button>'
    + '<button data-act="close" class="cl ready"><i>&#10005;</i><span>Fermer</span></button>'
    + '</div></div>';
  const iact = info.querySelector('.iact');
  const btns = [...iact.querySelectorAll('button')];
  const ir = iact.getBoundingClientRect();
  out.rc = {
    firstIsRc: btns[0] && btns[0].dataset.act === 'rc',
    count: btns.length,
    defaultOff: !!(btns[0] && !btns[0].classList.contains('on') && btns[0].getAttribute('aria-pressed') === 'false'),
    sameRow: btns.every(b => Math.abs(b.getBoundingClientRect().top - btns[0].getBoundingClientRect().top) <= 1),
    noOverflow: iact.scrollWidth <= iact.clientWidth && Math.max(...btns.map(b => b.getBoundingClientRect().right)) <= ir.right + 0.5,
  };

  // 6. Badges sous le titre dans le panneau droit (300px) : meme hauteur 22px, meme rayon capsule, 1 ligne, noms propres
  out.mdlLabels = {
    gg: infoModelLabel({ engine: 'codex', agy: true, model: 'gemini-4-neon-high' }, { gmodel: 'gemini-4-neon-high' }, true, 'google'),
    cl: infoModelLabel({ engine: 'claude', model: 'claude-opus-4-6' }, { model: 'claude-opus-4-6' }, false, 'opus'),
    cx: infoModelLabel({ engine: 'codex', model: 'gpt-6.3-astra' }, { model: 'gpt-6.3-astra' }, true, 'codex'),
    oc: infoModelLabel({ engine: 'codex', opencode: true, model: 'google-ai-plan/gemini-4-neon' }, { ocmodel: 'google-ai-plan/gemini-4-neon' }, true, 'opencode'),
  };
  info.style.width = '300px';
  info.innerHTML = '<div class="ih"><b>Problème Affichage Étoiles Klonidesk</b><div class="ist"><span class="pill done"><i></i>fini : tu peux fermer</span><span class="mb google">' + esc(out.mdlLabels.gg) + '</span></div></div>';
  const ih = info.querySelector('.ih');
  const pill = info.querySelector('.ist .pill');
  const mb = info.querySelector('.ist .mb');
  const pr = pill.getBoundingClientRect(), mr = mb.getBoundingClientRect(), ihr = ih.getBoundingClientRect();
  const ps = getComputedStyle(pill), ms = getComputedStyle(mb);
  out.badges = {
    pillH: Math.round(pr.height),
    mbH: Math.round(mr.height),
    sameRow: Math.abs(pr.top - mr.top) <= 1,
    pillRadius: ps.borderRadius,
    mbRadius: ms.borderRadius,
    fitsInHeader: Math.max(pr.right, mr.right) <= ihr.right + 0.5,
  };
  return out;
};
</script></body></html>`;
}

async function run() {
  const html = buildHtml();
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-cr-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--remote-debugging-port=0', '--user-data-dir=' + userDir, '--window-size=1280,900',
    'http://127.0.0.1:' + port + '/',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const to = setTimeout(() => reject(new Error('timeout DevTools: ' + buf.slice(-300))), 15000);
      chrome.stderr.on('data', d => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(to); resolve(m[1]); }
      });
      chrome.on('exit', c => { clearTimeout(to); reject(new Error('chrome exit ' + c + ': ' + buf.slice(-300))); });
    });
    const targets = await (await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '/json'))).json();
    const page = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let mid = 1;
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = mid++;
      const onMsg = ev => {
        const d = JSON.parse(ev.data);
        if (d.id === id) { ws.removeEventListener('message', onMsg); d.error ? reject(new Error(d.error.message)) : resolve(d.result); }
      };
      ws.addEventListener('message', onMsg);
      ws.send(JSON.stringify({ id, method, params }));
    });
    // attendre window.__runTests
    let res;
    for (let i = 0; i < 30; i++) {
      const r = await cdp('Runtime.evaluate', { expression: 'typeof window.__runTests === "function" ? JSON.stringify(window.__runTests()) : ""', returnByValue: true });
      if (r.result && r.result.value) { res = JSON.parse(r.result.value); break; }
      await new Promise(r => setTimeout(r, 150));
    }
    ws.close();
    if (!res) throw new Error('__runTests non execute');

    check(res.bold === "<strong>Barre d&#39;onglets plus rapide</strong> : La barre ne fait plus de travail inutile.", 'majFmt gras simple', res.bold);
    check(res.boldCode === '<strong>La politique <code>plugin.use</code> est plus stricte.</strong> Test <code>COPILOT_GITHUB_TOKEN</code>.', 'majFmt code dans gras + underscores intacts', res.boldCode);
    check(res.italicMath === 'Texte <em>en italique</em> et calcul 2 * 3 = 6 et foo_bar_baz.', 'majFmt italique sans casser multiplication ni underscore', res.italicMath);
    check(res.link.includes('<a href="https://example.com/a?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">la note</a>'), 'majFmt lien https securise', res.link);
    check(res.xss1Active === 0 && res.xss1.includes('&lt;img') && res.xss1.includes('<strong>&lt;script&gt;'), 'majFmt neutralise XSS balises (0 noeud actif DOM)', res.xss1);
    check(!/href=/i.test(res.xss2), 'majFmt refuse lien javascript:', res.xss2);

    check(!res.r1.hasRawStars, 'majRow aucune etoile ** en brut', JSON.stringify(res.r1));
    check(res.r1.strongCount === 4 && res.r1.codeCount === 3, 'majRow 4 <strong> et 3 <code>', JSON.stringify(res.r1));
    check(res.r1.btnText === 'voir les 5 autres', 'majRow bouton propre "voir les 5 autres" (sans "5 + 17")', res.r1.btnText);
    check(res.r1.extHiddenBefore === true && res.r1.visibleLiBefore === 3, 'majRow avant clic: 3 lignes + lien masque', JSON.stringify(res.r1));
    check(res.r1After.btnGone && res.r1After.visibleLiAfter === 8 && res.r1After.extHiddenAfter === false && res.r1After.extText.includes('17 autres') && res.r1After.extHref.includes('opencode'), 'majRow apres clic: 8 lignes + lien 17 autres visible', JSON.stringify(res.r1After));
    check(!res.r2.hasMoreBtn && res.r2.extVisible && res.r2.extText.includes('4 autres'), 'majRow sans rest: pas de bouton "0 + 4", lien direct', JSON.stringify(res.r2));

    for (const k of ['g4_260', 'g4_300', 'g4_340']) {
      const g = res[k];
      check(g.overflowPx <= 0.5 && g.leftUnderflowPx <= 0.5 && g.scrollOverflow <= 0 && g.rows === 2, `panneau droit 4 jauges @${g.width}px : grille 2x2 sans debordement`, JSON.stringify(g));
    }
    check(res.g4_420.overflowPx <= 0.5 && res.g4_420.leftUnderflowPx <= 0.5 && res.g4_420.scrollOverflow <= 0 && res.g4_420.rows === 1, 'panneau droit 4 jauges @420px : 1 ligne sans debordement', JSON.stringify(res.g4_420));
    check(res.g3_260.overflowPx <= 0.5 && res.g3_260.leftUnderflowPx <= 0.5 && res.g3_260.scrollOverflow <= 0 && res.g3_260.rows === 1, 'panneau droit 3 jauges @260px : 1 ligne sans debordement', JSON.stringify(res.g3_260));
    check(res.rc.firstIsRc && res.rc.count === 5 && res.rc.defaultOff && res.rc.sameRow && res.rc.noOverflow, 'bouton RC 1er a gauche dans #info .iact (Claude, 5 boutons sur 1 ligne sans debordement)', JSON.stringify(res.rc));
    check(res.mdlLabels.gg === 'Google · Neon' && res.mdlLabels.cl === 'Claude · Opus' && res.mdlLabels.cx === 'Codex · Astra' && res.mdlLabels.oc === 'OpenCode · Neon', 'noms de modeles propres dans le badge du panneau droit', JSON.stringify(res.mdlLabels));
    check(res.badges.pillH === 22 && res.badges.mbH === 22 && res.badges.sameRow && res.badges.fitsInHeader && res.badges.pillRadius === res.badges.mbRadius, 'badges sous le titre : 22px harmonises, meme rayon, 1 ligne a 300px', JSON.stringify(res.badges));
  } finally {
    try { chrome.kill('SIGKILL'); } catch (e) { /* fini */ }
    srv.close();
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* fini */ }
  }
  console.log(fails ? `\nECHEC : ${fails} verification(s)` : '\nTOUT EST VERT (20/20)');
  process.exit(fails ? 1 : 0);
}
run().catch(e => { console.error(e); process.exit(1); });
