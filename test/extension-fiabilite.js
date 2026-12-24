// Fiabilite des outils de l'extension KloniDesk Chrome (24/12/2026, Grand Audit 22) : vrai Chromium, vraie extension, SANS serveur
// KloniDesk ni session. Les outils (extension/tools.js) sont appeles depuis la fenetre de l'extension, sur un onglet EN ARRIERE-PLAN,
// comme dans la fenetre de l'utilisateur. Chaque controle reproduit une panne reelle relevee dans les sessions (3 132 appels en 20 jours).
// Usage : node test/extension-fiabilite.js          (une minute)
//         KLONI_EXT_DIR=/autre/extension node ...    (temoin : l'ancienne version doit ECHOUER)
//         xvfb-run -a node test/extension-fiabilite.js --fenetre   (vraie fenetre au lieu de « sans ecran »)
'use strict';
const { spawnChromium } = require('./fixtures/chromium.js');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const EXT_DIR = process.env.KLONI_EXT_DIR || path.join(__dirname, '..', 'extension');
const FENETRE = process.argv.includes('--fenetre');
const CDP = 9500 + Math.floor(Math.random() * 400), WEBP = 47000 + Math.floor(Math.random() * 900);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, passes = 0;
const check = (ok, what, detail) => { if (ok) { passes++; console.log('  ok   ' + what); } else { fails++; console.log('  ECHEC ' + what + (detail !== undefined ? ' -> ' + String(detail).replace(/\n/g, ' / ').slice(0, 300) : '')); } };

const T = (titre, corps) => '<!doctype html><meta charset=utf-8><title>' + titre + '</title><body style="margin:0;font:16px sans-serif">' + corps;
const para = n => ('mot ').repeat(n);
const PAGES = {
  '/': () => T('Accueil', '<h1>Accueil</h1><script>let dejaPris = 1; const top2 = 2;</script>'),
  '/profond': () => T('Profond', '<div>'.repeat(30) + '<button onclick="document.title=\'clic profond\'">Bouton profond</button>' + '</div>'.repeat(30)),
  '/articles': () => T('Fil', '<main><article><h2>Premier</h2>' + para(150) + '</article><article><h2>Deuxieme</h2>' + para(150) + '</article><article><h2>Troisieme</h2>TEXTE-DU-TROISIEME ' + para(150) + '</article></main>'),
  '/article': () => T('Un article', '<nav>MENU-DU-SITE</nav><article><h2>Seul</h2>' + para(200) + '</article>'),
  '/rendu': () => T('Rendu', '<div id=z></div><script>const r=()=>{z.innerHTML=\'<label>Prenom <input id=p></label> <label>Nom <input id=n></label><button onclick="document.title=\\\'enregistre\\\'">Enregistrer</button>\'};r();window.refaire=r</script>'),
  '/doublon': () => T('Doublon', '<div id=z></div><script>const r=()=>{z.innerHTML=\'<button onclick="document.title=1">Supprimer</button><button onclick="document.title=2">Supprimer</button>\'};r();window.refaire=r</script>'),
  '/liste': () => T('Liste maison', '<label id=lp>Pays</label><div role=combobox aria-labelledby=lp aria-expanded=false tabindex=0 id=c style="width:200px;border:1px solid">France</div><ul role=listbox id=l style="display:none;margin:0"><li role=option>France</li><li role=option>Israel</li><li role=option>Belgique</li></ul>'
    + '<div id=enveloppe onclick="1">Ville <input id=ville></div><script>c.onclick=()=>setTimeout(()=>{l.style.display="block";c.setAttribute("aria-expanded","true")},150);for(const o of l.children)o.onclick=()=>{c.textContent=o.textContent;l.style.display="none";c.setAttribute("aria-expanded","false")}</script>'),
  '/couvert': () => T('Couvert', '<button style="position:absolute;left:100px;top:300px;width:200px;height:40px" onclick="document.title=\'cible\'">Payer</button><div id=bandeau style="position:fixed;left:0;right:0;top:250px;height:200px;background:#fff" onclick="document.title=\'bandeau\'">Nous utilisons des cookies</div>'),
  '/collant': () => T('Entete collant', '<div style="position:sticky;top:0;height:120px;background:#ccc;z-index:5" onclick="document.title=\'entete\'">Entete du site</div><div style="height:900px"></div><button id=b style="height:40px" onclick="document.title=\'cible\'">Envoyer la demande</button><div style="height:2000px"></div>'),
  '/deuxlignes': () => T('Lien sur deux lignes', '<p style="width:420px;font-size:20px">Pour toute question sur votre facture, <a href="#ok" onclick="document.title=\'lien\'">consultez la page</a> de notre service. ' + '</p><p style="width:300px;font-size:20px;margin-left:0">' + 'texte avant assez long <a id=l2 href="#deux" onclick="document.title=\'lien deux\'">voir ici</a> suite</p>'),
  '/cadre': () => T('Cadre bas', '<div style="height:2600px">haut</div><iframe src="/dedans" style="width:500px;height:200px"></iframe><div style="height:1500px"></div>'),
  '/dedans': () => T('Dedans', '<button onclick="top.document.title=\'clic dans le cadre\'">Bouton du cadre</button>'),
  '/dialogue': () => T('Dialogue', '<button id=a style="display:block;width:200px;height:40px" onclick="alert(\'Champ obligatoire\');document.title=\'apres alerte\'">Alerte</button><button id=c style="display:block;width:200px;height:40px" onclick="document.title=confirm(\'Supprimer le dossier ?\')?\'SUPPRIME\':\'garde\'">Confirmer</button>'),
  '/quitter': () => T('Quitter', '<textarea id=t></textarea><button onclick="1">Ecrire</button><script>onbeforeunload=e=>{e.preventDefault();e.returnValue="x"}</script>'),
  '/onglet': () => T('Onglet', '<a href="/article" target=_blank style="display:block;width:300px;height:40px">Ouvrir le recu</a>'),
  '/panneau': () => T('Panneau', '<div id=p style="height:300px;overflow:auto;width:400px"><div style="height:3000px">long</div></div><div id=court style="height:200px">court</div>'),
};
const web = http.createServer((q, s) => { const f = PAGES[q.url.split('?')[0]]; s.writeHead(f ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' }); s.end(f ? f() : ''); });

(async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-fiab-'));
  let ch;
  try {
    await new Promise(ok => web.listen(WEBP, '127.0.0.1', ok));
    const SITE = 'http://127.0.0.1:' + WEBP;
    ch = spawnChromium([...(FENETRE ? [] : ['--headless=new', '--disable-gpu']), '--no-sandbox', '--no-first-run', '--window-size=1280,900', '--remote-debugging-port=' + CDP, '--user-data-dir=' + prof,
      '--disable-features=DisableLoadExtensionCommandLineSwitch', '--load-extension=' + EXT_DIR, 'about:blank']);
    let t = null;
    for (let i = 0; i < 60 && !t; i++) { await sleep(400); try { const x = await (await fetch('http://127.0.0.1:' + CDP + '/json/new?chrome-extension://dfllllblmaaialjfpidgemjfajjmihdo/popup.html', { method: 'PUT' })).json(); await sleep(600); const l = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json(); if ((l.find(y => y.id === x.id) || {}).title) t = x; } catch (e) { /* pas encore */ } }
    if (!t) throw new Error('extension non chargee');
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; });
    let n = 0; const att = new Map(); ws.onmessage = m => { const o = JSON.parse(m.data); if (att.has(o.id)) { att.get(o.id)(o); att.delete(o.id); } };
    const ev = expr => new Promise(ok => { const id = ++n; att.set(id, o => ok(o.result && o.result.exceptionDetails ? { boum: JSON.stringify(o.result.exceptionDetails).slice(0, 300) } : o.result && o.result.result && o.result.result.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
    await ev('import("/tools.js").then(m => { globalThis.RT = m.runTool; })');
    // un appel = { err, text, ms } ; 'BLOQUE' au-dela de max (l'outil n'a pas rendu la main)
    const call = async (tool, input, max = 12000) => {
      const t0 = Date.now();
      const r = await Promise.race([ev('RT(' + JSON.stringify({ tool, input: input || {}, sid: 's1', stitle: 'Fiabilite' }) + ').then(r => ({ text: (r.content || []).filter(c => c.type === "text").map(c => c.text).join("\\n"), img: (r.content || []).some(c => c.type === "image") }), e => ({ err: 1, text: e.message }))'), sleep(max).then(() => ({ err: 1, text: 'BLOQUE' }))]);
      return Object.assign({ ms: Date.now() - t0 }, r);
    };
    const tab = JSON.parse((await call('tabs_context_mcp', { createIfEmpty: true })).text).availableTabs[0].tabId;
    const va = p => call('navigate', { url: SITE + p, tabId: tab }, 35000);
    const titre = () => ev('chrome.tabs.get(' + tab + ').then(t => t.title)');
    const refDe = async (q, re) => { const r = await call('find', { query: q, tabId: tab }); const l = r.text.split('\n').find(x => !re || re.test(x)) || ''; return (/\[(ref_\d+)\]/.exec(l) || [])[1] || ('AUCUN:' + r.text.slice(0, 80)); };
    const js = code => call('javascript_tool', { action: 'javascript_exec', text: code, tabId: tab });
    const clicRef = ref => call('computer', { action: 'left_click', ref, tabId: tab });
    const actif = await ev('chrome.tabs.get(' + tab + ').then(t => t.active)');
    check(actif === false, 'l\'onglet de la session est en arriere-plan (condition des captures)');

    console.log('1. Captures');
    // page IMMOBILE devant : la fenetre de l'extension, animee, fait produire des images a tout Chrome et cachait le blocage
    await ev('chrome.tabs.query({ url: "about:blank" }).then(l => chrome.tabs.update(l.find(t => t.id !== ' + tab + ').id, { active: true })).then(() => 1)');
    await va('/'); await sleep(1500);
    const d = []; for (let i = 0; i < 6; i++) { const r = await call('computer', { action: 'screenshot', scale: 0.5, tabId: tab }, 20000); d.push(r.err ? r.text : r.ms); }
    check(d.every(x => typeof x === 'number' && x < 2500), '6 captures de suite, aucune ne traine (ms : ' + d.join(' ') + ')', d.join(' '));
    const par = await ev('Promise.all([0, 1, 2].map(() => RT({ tool: "computer", input: { action: "screenshot", tabId: ' + tab + ' }, sid: "s1" }).then(r => r.content.length, e => e.message))).then(x => x.join(" "))');
    check(par === '2 2 2', '3 captures demandees en meme temps', par);

    console.log('2. JavaScript');
    let r = await js('const dejaPris = 41; await Promise.resolve(); dejaPris + 1');
    check(!r.err && r.text === '42', 'nom deja pris par la page : le script tourne quand meme et rend sa valeur', r.text);
    r = await js('let top = 5; top * 2');
    check(!r.err && r.text === '10', 'nom reserve par le navigateur (top)', r.text);
    r = await js('const z1 = 1; const z1 = 2; z1');
    check(r.err && /already been declared/.test(r.text), 'TEMOIN : vraie double declaration = erreur rendue', r.text);
    r = await js('globalThis.compte = (globalThis.compte || 0) + 1; throw new SyntaxError("Identifier \'x\' has already been declared")');
    const cpt = await js('compte'); check(r.err && cpt.text === '1', 'TEMOIN : un script deja parti n\'est JAMAIS rejoue', r.text + ' | ' + cpt.text);
    r = await js('location.href = "/article"; await new Promise(r => setTimeout(r, 5000)); 1');
    check(!r.err && /\/article/.test(r.text), 'le script change de page : la nouvelle adresse est rendue, pas une erreur', r.text);

    console.log('3. Lecture');
    await va('/profond');
    r = await call('read_page', { tabId: tab, filter: 'interactive' });
    check(/Bouton profond/.test(r.text), 'read_page : bouton sous 30 niveaux de balises', r.text);
    r = await call('read_page', { tabId: tab, filter: 'all', depth: 1 });
    check(!r.err, 'read_page depth 1 rend toujours', r.text);
    await va('/articles'); r = await call('get_page_text', { tabId: tab });
    check(/TEXTE-DU-TROISIEME/.test(r.text), 'get_page_text : page a plusieurs articles lue en entier', r.text.length + ' car.');
    await va('/article'); r = await call('get_page_text', { tabId: tab });
    await va('/cadre'); const rc = await call('get_page_text', { tabId: tab });
    check(/Bouton du cadre/.test(rc.text), 'get_page_text : texte d\'un cadre du meme site lu aussi', rc.text.slice(0, 120));
    check(!/MENU-DU-SITE/.test(r.text), 'TEMOIN : page d\'un seul article = l\'article, sans le menu', r.text.slice(0, 80));

    console.log('4. Reperes');
    await va('/rendu'); let ref = await refDe('Enregistrer'), refP = await refDe('Prenom', /textbox/);
    await js('refaire(); 1');
    r = await clicRef(ref); await sleep(200);
    check(!r.err && (await titre()) === 'enregistre', 'page redessinee : le repere retrouve le meme bouton', r.text + ' | ' + (await titre()));
    r = await call('form_input', { ref: refP, value: 'Avant', tabId: tab });
    check(r.err && /introuvable/.test(r.text), 'TEMOIN : le titre de la page a change (autre ecran) = refus', r.text);
    await va('/rendu'); refP = await refDe('Prenom', /textbox/); await js('refaire(); document.title = "Rendu (4)"; document.title = "Rendu"; 1');
    r = await call('form_input', { ref: refP, value: 'Moshe', tabId: tab });
    check(!r.err && (await js('document.getElementById("p").value + "|" + document.getElementById("n").value')).text === 'Moshe|', 'page redessinee : le champ aussi, le bon des deux', r.text);
    await va('/doublon'); ref = await refDe('Supprimer'); await js('refaire(); 1'); r = await clicRef(ref);
    check(r.err && /introuvable/.test(r.text) && (await titre()) === 'Doublon', 'TEMOIN : deux boutons identiques apres redessin = refus, jamais au hasard', r.text + ' | ' + (await titre()));

    await va('/doublon'); ref = await refDe('Supprimer'); await js('refaire(); document.querySelector("button").remove(); 1'); r = await clicRef(ref);
    check(r.err && (await titre()) === 'Doublon', 'TEMOIN : l\'autre « Supprimer », reste seul, ne prend JAMAIS la place du disparu', r.text + ' | ' + (await titre()));
    console.log('5. Formulaires');
    await va('/liste'); ref = await refDe('Pays combobox', /combobox/);
    r = await call('form_input', { ref, value: 'Israel', tabId: tab });
    check(!r.err && (await js('c.textContent')).text === 'Israel', 'liste deroulante faite maison (role combobox) : choisie', r.text);
    r = await call('form_input', { ref, value: 'Narnia', tabId: tab });
    check(r.err && /Belgique/.test(r.text), 'TEMOIN : valeur absente = erreur avec les choix possibles', r.text);
    ref = await refDe('Ville', /- generic|- textbox/); r = await js('document.getElementById("enveloppe").setAttribute("role","button"); 1');
    ref = await refDe('Ville button', /button "Ville/);
    r = await call('form_input', { ref, value: 'Jerusalem', tabId: tab });
    check(!r.err && (await js('document.getElementById("ville").value')).text === 'Jerusalem', 'repere pose sur l\'enveloppe du champ : le champ dedans est rempli', r.text);

    console.log('6. Clics');
    await va('/couvert'); ref = await refDe('Payer'); r = await clicRef(ref);
    check(!r.err && /recouvert/i.test(r.text) && /cookies/.test(r.text), 'element recouvert : la reponse le dit et nomme ce qui a recu le clic', r.text + ' | ' + (await titre()));
    await va('/collant'); await js('scrollTo(0, document.getElementById("b").offsetTop - 60); 1'); ref = await refDe('Envoyer la demande'); r = await clicRef(ref); await sleep(200);
    check((await titre()) === 'cible', 'bouton cache sous un entete collant : degage puis clique', r.text + ' | ' + (await titre()));
    await va('/deuxlignes'); 
    await js('const a = document.querySelectorAll("a")[0]; const p = a.closest("p"); for (let w = 420; w > 150; w -= 6) { p.style.width = w + "px"; if (a.getClientRects().length > 1) { const b = a.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (e !== a) break; } } 1');
    ref = await refDe('consultez la page'); r = await clicRef(ref); await sleep(200);
    check((await titre()) === 'lien', 'lien coupe sur deux lignes : clique sur le lien, pas dans le vide', r.text + ' | ' + (await titre()));
    await va('/cadre'); ref = await refDe('Bouton du cadre'); r = await clicRef(ref); await sleep(200);
    check((await titre()) === 'clic dans le cadre', 'bouton dans un cadre plus bas dans la page', r.text + ' | ' + (await titre()));
    await va('/onglet'); ref = await refDe('Ouvrir le recu'); r = await clicRef(ref);
    const autre = (/[Nn]ouvel onglet (\d+)/.exec(r.text) || [])[1];
    check(autre && Number(autre) !== tab, 'lien qui ouvre un autre onglet : son numero est donne', r.text);
    check(await ev('chrome.tabs.get(' + tab + ').then(async t => { const g = await chrome.tabs.get(' + (autre || tab) + ').catch(() => ({})); return g.groupId === t.groupId && !g.active; })'), 'cet onglet est range dans le groupe, et l\'onglet regarde par l\'utilisateur ne change pas');
    if (autre) await call('tabs_close_mcp', { tabId: Number(autre) });

    console.log('7. Defilement');
    await va('/panneau');
    r = await call('computer', { action: 'scroll', coordinate: [100, 100], scroll_direction: 'down', scroll_amount: 5, tabId: tab });
    check(/panneau|zone/i.test(r.text) && Number((await js('p.scrollTop')).text) > 100, 'defilement d\'un panneau : dit de combien il a bouge', r.text);
    r = await call('computer', { action: 'scroll', coordinate: [100, 400], scroll_direction: 'down', scroll_amount: 5, tabId: tab });
    check(/rien n'a bouge/i.test(r.text), 'defilement sans effet : dit que rien n\'a bouge', r.text);

    console.log('8. Boites de dialogue de la page');
    await va('/dialogue'); r = await call('computer', { action: 'left_click', coordinate: [100, 20], tabId: tab });
    let r2 = await call('get_page_text', { tabId: tab }, 8000);
    check(!r2.err && (await titre()) === 'apres alerte' && /Champ obligatoire/.test(r.text + r2.text), 'alert() : page debloquee, message rapporte', r.text + ' | ' + r2.text.slice(0, 120));
    r = await call('computer', { action: 'left_click', coordinate: [100, 60], tabId: tab }); r2 = await call('get_page_text', { tabId: tab }, 8000);
    check(!r2.err && (await titre()) === 'garde' && /Supprimer le dossier/.test(r.text + r2.text), 'confirm() : repond NON par prudence, question rapportee', r.text + ' | ' + r2.text.slice(0, 120) + ' | ' + (await titre()));
    await va('/quitter'); await call('computer', { action: 'left_click', coordinate: [40, 20], tabId: tab }); await call('computer', { action: 'type', text: 'brouillon', tabId: tab });
    r = await call('navigate', { url: SITE + '/article', tabId: tab }, 12000);
    check(!r.err && /\/article/.test(r.text) && r.ms < 9000, 'page qui demande « quitter ? » : la navigation passe (' + r.ms + ' ms)', r.text);
    ws.close();
  } catch (e) { fails++; console.log('  ECHEC exception : ' + (e && e.stack || e)); }
  web.close();
  console.log((fails ? '\nECHEC : ' + fails + ' probleme(s), ' : '\nOK : ') + passes + (fails ? ' ok' : ' controles'));
  process.exit(fails ? 1 : 0);
})();
