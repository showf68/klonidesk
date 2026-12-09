'use strict';
// ---------- SUPERCHROME (Chrome dedie de la machine KloniDesk) : un vrai navigateur dans la page ----------
// Onglets, barre d'adresse, image EN DIRECT (flux MJPEG du screencast), page a la taille du cadre, selection,
// copier / coller, favoris, envoi de la page a Claude. Connexion (Google...) : l’auteur tape lui-meme son mot de passe.
const SCI = {"back":"<path d=\"M15 18l-6-6 6-6\"/>","fwd":"<path d=\"M9 18l6-6-6-6\"/>","reload":"<path d=\"M20 11a8 8 0 1 0-2.3 5.7\"/><path d=\"M20 4v7h-7\"/>","lock":"<rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/>","globe":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18\"/>","copy":"<rect x=\"9\" y=\"9\" width=\"11\" height=\"11\" rx=\"2\"/><path d=\"M5 15V5a2 2 0 0 1 2-2h10\"/>","paste":"<rect x=\"6\" y=\"4\" width=\"12\" height=\"17\" rx=\"2\"/><path d=\"M9 4V3h6v1M9 10h6M9 14h6\"/>","all":"<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\" stroke-dasharray=\"3 3\"/>","cam":"<path d=\"M4 8h3l2-3h6l2 3h3v11H4z\"/><circle cx=\"12\" cy=\"13\" r=\"3.5\"/>","dock":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M12 4v16\"/>","full":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/>","close":"<path d=\"M6 6l12 12M18 6L6 18\"/>","link":"<path d=\"M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1\"/><path d=\"M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1\"/>"};
const sci = k => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + SCI[k] + '</svg>';
const SC_MARKS = [['Store', 'https://chrome.google.com/webstore/devconsole/'], ['Google Cloud', 'https://console.cloud.google.com/'], ['Facturation', 'https://console.cloud.google.com/billing'], ['Gmail', 'https://mail.google.com/'], ['Cloudflare', 'https://dash.cloudflare.com/'], ['GitHub', 'https://github.com/']];
const scView = document.createElement('div'); scView.id = 'scview';
scView.innerHTML = '<div class="grip" title="Glisser pour elargir / reduire"></div><div class="card">'
  + '<div class="tabs"><span class="brand"><i id="sclive"></i>SUPERCHROME</span><span id="sctabs" style="display:contents"></span><button class="plus" id="scplus" title="Nouvel onglet">+</button></div>'
  + '<div class="scbar"><button class="ib" id="scback" title="Precedente">' + sci('back') + '</button><button class="ib" id="scfwd" title="Suivante">' + sci('fwd') + '</button><button class="ib" id="screload" title="Recharger">' + sci('reload') + '</button>'
  + '<label class="url"><span id="sclock">' + sci('globe') + '</span><input id="scurl" placeholder="Adresse ou recherche Google" autocomplete="off" spellcheck="false"></label>'
  + '<button class="ib" id="sccopyurl" title="Copier l’adresse">' + sci('link') + '</button><span class="sep"></span>'
  + '<button class="tb" id="sccopy" title="Copier la sélection (Ctrl+C)">' + sci('copy') + 'Copier</button><button class="tb" id="scpaste" title="Coller votre presse-papiers (Ctrl+V)">' + sci('paste') + 'Coller</button><button class="tb" id="scall" title="Tout selectionner (Ctrl+A)">' + sci('all') + 'Tout</button>'
  + '<button class="tb go" id="scsend" title="Joindre une capture de cette page au message pour Claude">' + sci('cam') + 'A Claude</button><span class="sep"></span>'
  + '<button class="ib" id="scdock" title="A cote de la conversation / par-dessus">' + sci('dock') + '</button><button class="ib" id="scclose" title="Fermer (re-cliquer SC)">' + sci('close') + '</button></div>'
  + '<div class="marks">' + SC_MARKS.map(m => '<button data-u="' + esc(m[1]) + '">' + esc(m[0]) + '</button>').join('') + '</div>'
  + '<div class="stage" tabindex="0"><div class="empty">Chargement…</div></div>'
  + '<footer><span>Glisser = selectionner, double-clic = un mot</span><span><kbd>Ctrl+C</kbd> <kbd>Ctrl+X</kbd> <kbd>Ctrl+V</kbd> <kbd>Ctrl+A</kbd> <kbd>Ctrl+Z</kbd> <kbd>Ctrl+L</kbd> adresse <kbd>F5</kbd> recharger</span><span>Presse-papiers = celui de CE PC</span></footer></div>';
document.body.appendChild(scView);
let scTab = '', scTabsList = [], scBuf = '', scBufT = null, scStreamOk = false, scPoll = null, scSizeT = null;
const scStage = scView.querySelector('.stage');
const scHue = s => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
function scHost(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } }
function scRenderTabs() {
  $('#sctabs').innerHTML = scTabsList.map(t => { const host = scHost(t.url); return '<div class="tab' + (t.id === scTab ? ' on' : '') + '" data-id="' + esc(t.id) + '" title="' + esc(t.title + '\n' + t.url) + '"><span class="fi" style="background:hsl(' + scHue(host) + ' 55% 45%)">' + esc((host[0] || '?').toUpperCase()) + '</span><span class="tt">' + esc(t.title || host || 'Nouvel onglet') + '</span><button class="tx" title="Fermer l’onglet">✕</button></div>'; }).join('');
  const t = scTabsList.find(x => x.id === scTab);
  if (t && document.activeElement !== $('#scurl')) $('#scurl').value = t.url === 'about:blank' ? '' : t.url;
  $('#sclock').innerHTML = t && /^https:/.test(t.url) ? sci('lock').replace('<svg', '<svg class="lock"') : sci('globe');
}
async function scTabsLoad() {
  let r; try { r = await api('/api/sc/tabs'); } catch (e) { return false; }
  if (!r.up) { scTabsList = []; scTab = ''; scRenderTabs(); scStage.innerHTML = '<div class="empty"><b>SUPERCHROME n’est pas lance</b>sur ' + (IS_CLOUD ? 'le serveur (serveur)' : 'ce PC') + '.<br><button id="sclaunch">Lancer SUPERCHROME</button></div>'; $('#sclaunch').onclick = () => scLaunch(''); $('#sclive').classList.remove('live'); return false; }
  const changed = !r.tabs.some(t => t.id === scTab);
  scTabsList = r.tabs; if (changed) scTab = r.tabs[0] ? r.tabs[0].id : '';
  scRenderTabs();
  if (changed) scStream();
  return true;
}
async function scLaunch(u) { await api('/api/sc/start', { url: u }); toast('SUPERCHROME : lancement…'); setTimeout(scTabsLoad, 2500); }
function scImgs() {
  let live = scStage.querySelector('img.live'), still = scStage.querySelector('img.still');
  if (!live) { scStage.innerHTML = '<span class="kbd">Clavier ici</span>'; still = document.createElement('img'); still.className = 'still'; live = document.createElement('img'); live.className = 'live off'; for (const i of [still, live]) { i.draggable = false; scStage.appendChild(i); } }
  return { live, still };
}
function scShown() { return scStage.querySelector('img.live:not(.off)') || scStage.querySelector('img.still:not(.off)'); }
let scRetry = 5000, scRetryT = null, scStreamW = 0; // scStreamW : largeur du cadre au lancement du flux (relance si elle change beaucoup)
// Image en direct : flux MJPEG ; s'il casse, captures (dans une 2e image, sans clignoter) et nouvel essai du flux plus tard
function scStream() {
  clearTimeout(scRetryT);
  if (!scTab || !scView.classList.contains('on')) return;
  scSize(true);
  const { live, still } = scImgs(), rc = scStage.getBoundingClientRect();
  live.onload = () => { scStreamOk = true; scRetry = 5000; clearInterval(scPoll); scPoll = null; live.classList.remove('off'); still.classList.add('off'); $('#sclive').classList.add('live'); scPageT = 0; scMeasure(); live.dataset.w = live.naturalWidth; live.dataset.h = live.naturalHeight; };
  live.onerror = () => {
    scStreamOk = false; live.classList.add('off'); still.classList.remove('off'); $('#sclive').classList.remove('live');
    if (!scView.classList.contains('on')) return;
    if (!scPoll) { scShot(); scPoll = setInterval(scShot, 900); }
    scRetryT = setTimeout(scStream, scRetry); scRetry = Math.min(60000, scRetry * 2);
  };
  scStreamW = rc.width;
  live.src = '/api/sc/stream?t=' + TOKEN + '&tab=' + encodeURIComponent(scTab) + '&w=' + Math.round(rc.width * Math.max(1, devicePixelRatio)) + '&h=' + Math.round(rc.height * Math.max(1, devicePixelRatio)) + '&n=' + Date.now();
}
function scShot() {
  if (!scView.classList.contains('on') || document.hidden || !scTab) return;
  const im = new Image();
  im.onload = () => { const { still } = scImgs(); still.src = im.src; still.dataset.w = im.naturalWidth; still.dataset.h = im.naturalHeight; };
  im.src = '/api/sc/shot?t=' + TOKEN + '&tab=' + encodeURIComponent(scTab) + '&n=' + Date.now();
}
// La page prend la taille du cadre : l'image le remplit (plus de bandes noires), en pixels CSS du cadre
function scSize(fromStream) { clearTimeout(scSizeT); scSizeT = setTimeout(async () => { const rc = scStage.getBoundingClientRect(); if (!scTab || rc.width < 100) return; await api('/api/sc/input', { tab: scTab, kind: 'size', w: rc.width, h: rc.height }); if (!fromStream && Math.abs(rc.width - scStreamW) / Math.max(1, scStreamW) > 0.12) scStream(true); }, 250); }
new ResizeObserver(() => { if (scView.classList.contains('on')) scSize(); }).observe(scStage);
async function scSend(o) { const r = await api('/api/sc/input', Object.assign({ tab: scTab }, o)); if (r.error) toast('SUPERCHROME : ' + r.error); if (!scStreamOk) setTimeout(scShot, 150); return r; }
// Taille REELLE de la page (pixels CSS) = celle d'une capture : si Chrome a perdu la taille posee (page en largeur bureau)
// alors que l'image du flux est reduite, convertir un clic avec la taille de l'IMAGE le decale vers le haut / la gauche (20/11).
let scPage = null, scPageT = 0;
function scMeasure() {
  if (!scTab || !scView.classList.contains('on') || Date.now() - scPageT < 4000) return; scPageT = Date.now();
  const tab = scTab, im = new Image();
  im.onload = () => { if (tab === scTab && im.naturalWidth > 0) scPage = { tab, w: im.naturalWidth, h: im.naturalHeight }; };
  im.src = '/api/sc/shot?t=' + TOKEN + '&tab=' + encodeURIComponent(tab) + '&n=' + Date.now();
}
setInterval(scMeasure, 5000);
function scPos(e) { const img = scShown() || scStage.querySelector('img'), rc = img.getBoundingClientRect(), pg = scPage && scPage.tab === scTab ? scPage : { w: img.dataset.w, h: img.dataset.h }; return { x: (e.clientX - rc.left) * pg.w / rc.width, y: (e.clientY - rc.top) * pg.h / rc.height }; }
function scRipple(e) { const r = el('div', 'ripple'), rc = scStage.getBoundingClientRect(); r.style.left = (e.clientX - rc.left) + 'px'; r.style.top = (e.clientY - rc.top) + 'px'; scStage.appendChild(r); setTimeout(() => r.remove(), 520); }
// Souris : appui / glisser / relache renvoyes tels quels => selection de texte au glisser ; double-clic = mot, triple = ligne
let scDown = null, scMoveT = 0, scClicks = 0, scLastUp = 0;
scStage.addEventListener('mousedown', e => {
  if (e.target.tagName !== 'IMG' || e.button === 1) return;
  e.preventDefault(); scStage.focus(); scRipple(e);
  const p = scPos(e), now = Date.now();
  scClicks = now - scLastUp < 450 ? Math.min(3, scClicks + 1) : 1;
  scDown = { p, btn: e.button === 2 ? 'right' : 'left' };
  scSend(Object.assign({ kind: 'down', button: scDown.btn, clicks: scClicks }, p));
});
scStage.addEventListener('mousemove', e => {
  if (!scDown || e.target.tagName !== 'IMG' || Date.now() - scMoveT < 50) return;
  scMoveT = Date.now();
  api('/api/sc/input', Object.assign({ tab: scTab, kind: 'move', pressed: true }, scPos(e)));
});
addEventListener('mouseup', e => {
  if (!scDown) return;
  const p = e.target.tagName === 'IMG' && e.target.closest('#scview') ? scPos(e) : scDown.p;
  const d = scDown; scDown = null; scLastUp = Date.now();
  scSend(Object.assign({ kind: 'up', button: d.btn, clicks: scClicks }, p));
});
scStage.addEventListener('contextmenu', e => { if (e.target.tagName === 'IMG') e.preventDefault(); });
let scWheel = 0, scWheelT = null;
scStage.addEventListener('wheel', e => { if (e.target.tagName !== 'IMG') return; e.preventDefault(); scWheel += e.deltaY; const p = scPos(e); clearTimeout(scWheelT); scWheelT = setTimeout(() => { const dy = scWheel; scWheel = 0; scSend(Object.assign({ kind: 'scroll', dy }, p)); }, 40); }, { passive: false });
async function scCopy(cut) {
  const r = await api('/api/sc/input', { tab: scTab, kind: cut ? 'cut' : 'copy' });
  if (r.error) { toast('SUPERCHROME : ' + r.error); return; }
  if (!r.text) { toast('Rien de selectionne dans SUPERCHROME'); return; }
  try { await navigator.clipboard.writeText(r.text); toast((cut ? 'Coupe' : 'Copie') + ' (' + r.text.length + ' caracteres)'); } catch (er) { toast('Presse-papiers inaccessible'); }
}
async function scPaste() {
  let t = ''; try { t = await navigator.clipboard.readText(); } catch (er) { toast('Presse-papiers inaccessible : autorisez-le dans Chrome'); return; }
  if (t) scSend({ kind: 'text', text: t });
}
function scGo(v) {
  v = String(v || '').trim(); if (!v) return;
  const u = /^https?:\/\//i.test(v) ? v : /^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(v) ? 'https://' + v : 'https://www.google.com/search?q=' + encodeURIComponent(v);
  scSend({ kind: 'nav', url: u }); scStage.focus();
}
scStage.addEventListener('keydown', e => {
  e.stopPropagation();
  const ctl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === 'F5') { e.preventDefault(); scSend({ kind: 'reload' }); return; }
  if (ctl && !e.altKey) {
    if (k === 'c') { e.preventDefault(); scCopy(false); return; }
    if (k === 'x') { e.preventDefault(); scCopy(true); return; }
    if (k === 'v') { e.preventDefault(); scPaste(); return; }
    if (k === 'a') { e.preventDefault(); scSend({ kind: 'cmd', cmd: 'selectAll' }); return; }
    if (k === 'z') { e.preventDefault(); scSend({ kind: 'cmd', cmd: e.shiftKey ? 'redo' : 'undo' }); return; }
    if (k === 'y') { e.preventDefault(); scSend({ kind: 'cmd', cmd: 'redo' }); return; }
    if (k === 'l') { e.preventDefault(); $('#scurl').focus(); $('#scurl').select(); return; }
    if (k === 't') { e.preventDefault(); $('#scplus').click(); return; }
    if (k === 'w') { e.preventDefault(); if (scTab) scCloseTab(scTab); return; }
    return;
  }
  if (e.altKey) { if (e.key === 'ArrowLeft') { e.preventDefault(); scSend({ kind: 'back' }); } if (e.key === 'ArrowRight') { e.preventDefault(); scSend({ kind: 'forward' }); } return; }
  if (e.key.length === 1) { e.preventDefault(); scBuf += e.key; clearTimeout(scBufT); scBufT = setTimeout(() => { const t = scBuf; scBuf = ''; scSend({ kind: 'text', text: t }); }, 90); return; }
  if (['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
    e.preventDefault();
    const flush = scBuf; scBuf = ''; clearTimeout(scBufT);
    (flush ? scSend({ kind: 'text', text: flush }) : Promise.resolve()).then(() => scSend({ kind: 'key', key: e.key, mods: e.shiftKey ? 8 : 0 }));
  }
});
async function scCloseTab(id) {
  if (scTabsList.length <= 1) { toast('Dernier onglet : il reste ouvert'); return; }
  await api('/api/sc/tab', { op: 'close', tab: id });
  if (id === scTab) scTab = '';
  scTabsLoad();
}
$('#sctabs').onclick = e => {
  const tb = e.target.closest('.tab'); if (!tb) return;
  if (e.target.closest('.tx')) { scCloseTab(tb.dataset.id); return; }
  if (tb.dataset.id !== scTab) { scTab = tb.dataset.id; scRenderTabs(); api('/api/sc/tab', { op: 'activate', tab: scTab }); scStream(); }
  scStage.focus();
};
$('#sctabs').addEventListener('auxclick', e => { const tb = e.target.closest('.tab'); if (tb && e.button === 1) { e.preventDefault(); scCloseTab(tb.dataset.id); } });
$('#scplus').onclick = async () => { const r = await api('/api/sc/tab', { op: 'new', url: 'https://www.google.com/' }); if (r.id) { scTab = r.id; await scTabsLoad(); scStream(); $('#scurl').focus(); } };
$('#scback').onclick = () => scSend({ kind: 'back' });
$('#scfwd').onclick = () => scSend({ kind: 'forward' });
$('#screload').onclick = () => scSend({ kind: 'reload' });
$('#scurl').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') scGo($('#scurl').value); if (e.key === 'Escape') scStage.focus(); };
$('#sccopyurl').onclick = () => { const t = scTabsList.find(x => x.id === scTab); if (t) navigator.clipboard.writeText(t.url).then(() => toast('Adresse copiee')); };
$('#sccopy').onclick = () => scCopy(false);
$('#scpaste').onclick = () => { scStage.focus(); scPaste(); };
$('#scall').onclick = () => { scStage.focus(); scSend({ kind: 'cmd', cmd: 'selectAll' }); };
scView.querySelector('.marks').onclick = e => { const b = e.target.closest('button'); if (b) scGo(b.dataset.u); };
// Envoyer la page a Claude : capture jointe au message en cours (comme une image collee)
$('#scsend').onclick = async () => {
  if (!scTab) return;
  try {
    const b = await (await fetch('/api/sc/shot?t=' + TOKEN + '&tab=' + encodeURIComponent(scTab) + '&n=' + Date.now())).blob();
    const t = scTabsList.find(x => x.id === scTab);
    addImageFile(new File([b], 'superchrome.jpg', { type: 'image/jpeg' }));
    if (t && !input.value.includes(t.url)) insertAtCursor('(SUPERCHROME : ' + t.url + ')');
    toast('Capture jointe au message');
  } catch (e) { toast('Capture impossible'); }
};
// A cote / par-dessus ; largeur reglable en glissant le bord gauche (memorisee)
function scDockApply() {
  const d = scView.classList.contains('on') && prefGet('scdock', 'on') === 'on';
  document.body.classList.toggle('sc-dock', d);
  $('#scdock').innerHTML = sci(d ? 'full' : 'dock'); $('#scdock').title = d ? 'Afficher par-dessus' : 'Afficher a cote de la conversation';
  document.body.style.setProperty('--scw', prefGet('scw', '56') + '%');
}
$('#scdock').onclick = () => { prefSet('scdock', prefGet('scdock', 'on') === 'on' ? 'off' : 'on'); scDockApply(); scSize(); };
const scGrip = scView.querySelector('.grip');
scGrip.addEventListener('mousedown', e => {
  e.preventDefault(); scGrip.classList.add('on'); document.body.classList.add('sc-resizing');
  const mv = ev => { const p = Math.max(25, Math.min(85, 100 * (innerWidth - ev.clientX) / innerWidth)); document.body.style.setProperty('--scw', p.toFixed(1) + '%'); };
  const up = () => { scGrip.classList.remove('on'); document.body.classList.remove('sc-resizing'); removeEventListener('mousemove', mv); removeEventListener('mouseup', up); prefSet('scw', getComputedStyle(document.body).getPropertyValue('--scw').replace('%', '').trim()); scSize(); };
  addEventListener('mousemove', mv); addEventListener('mouseup', up);
});
window._scClose = function () {
  scView.classList.remove('on'); clearInterval(scPoll); scPoll = null; scStreamOk = false;
  scStage.querySelectorAll('img').forEach(i => { i.src = ''; }); clearTimeout(scRetryT); // coupe le flux
  if (scTab) api('/api/sc/input', { tab: scTab, kind: 'unsize' });
  scDockApply();
};
$('#scclose').onclick = scClose;
window._scToggle = async function () {
  if (scView.classList.contains('on')) { scClose(); return; }
  scView.classList.add('on'); scDockApply();
  scTab = ''; await scTabsLoad(); // nouvel onglet choisi => le flux demarre
  scStage.focus();
};
setInterval(() => { if (scView.classList.contains('on') && !document.hidden) scTabsLoad(); }, 3000);
