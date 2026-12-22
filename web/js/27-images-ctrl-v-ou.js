'use strict';
// ---------- Images (Ctrl+V ou glisser-deposer) ----------
let atts = [];
// Pieces jointes au-dessus de la saisie (03/12, l’auteur : « un fichier depose doit s'afficher joliment en fichier joint, par-dessus la zone de saisie, et on peut appuyer dessus ») :
// image = vignette ; autre fichier = carte (type colore, nom, taille, etat d'envoi). Un clic ouvre le fichier dans le panneau de droite.
// Les cartes sont des entrees de `atts` avec kind:'file' (elles suivent leur session comme les images) ; au « Envoyer », leur chemin part dans le message.
const FILE_KINDS = [[/pdf/, 'PDF', '#dc2626'], [/docx?|odt|rtf/, 'DOC', '#2563eb'], [/xlsx?|csv|ods/, 'XLS', '#16a34a'], [/pptx?|odp/, 'PPT', '#ea580c'], [/zip|rar|7z|tar|gz/, 'ZIP', '#ca8a04'],
  [/mp3|wav|m4a|ogg|flac|opus/, 'AUDIO', '#9333ea'], [/mp4|mov|mkv|webm|avi/, 'VIDEO', '#be185d'], [/txt|md|log/, 'TXT', '#64748b'], [/json|xml|ya?ml|php|js|ts|py|sh|sql|html?|css/, 'CODE', '#0d9488']];
function attFileKind(name) { const e = (String(name).split('.').pop() || '').toLowerCase(); const k = FILE_KINDS.find(x => x[0].test(e) && new RegExp('^(?:' + x[0].source + ')$').test(e)); return k ? { t: k[1], c: k[2] } : { t: (e || 'FICHIER').slice(0, 5).toUpperCase(), c: '#64748b' }; }
function attFileSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(n / 1024)) + ' Ko'; }
// Dans la bulle envoyee : « [Fichier joint : chemin] » devient une carte (meme visuel que dans la saisie), jamais le chemin en texte (10/12)
const FJ_RE = /\s*\[Fichier joint : ([^\]\n]+)\]/g;
function splitFileTags(text) { const files = []; const rest = String(text || '').replace(FJ_RE, (m, p) => { files.push(p.trim()); return ''; }).trim(); return { files, rest }; }
function userFileCards(paths) {
  const wrap = el('div', 'ufiles');
  paths.forEach(p => {
    const name = p.split('/').pop(), k = attFileKind(name), d = el('div', 'att file'); d.style.setProperty('--fc', k.c); d.setAttribute('role', 'button'); d.tabIndex = 0; d.title = name + ' : clic pour voir le fichier';
    d.innerHTML = '<span class="fi"><b></b></span><span class="ft"><span class="fn"></span><small></small></span>';
    d.querySelector('.fi b').textContent = k.t; d.querySelector('.fn').textContent = name; d.querySelector('.fn').dir = 'auto'; d.querySelector('small').textContent = 'fichier joint';
    const open = ev => { ev.stopPropagation(); if (typeof openFilePane === 'function') openFilePane(p); };
    d.onclick = open; d.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } };
    wrap.appendChild(d);
  });
  return wrap;
}
function renderAtts() {
  const box = $('#atts'); box.innerHTML = '';
  box.classList.toggle('on', atts.length > 0); updateSendBtn();
  atts.forEach((a, i) => {
    if (a.kind === 'file') {
      const k = attFileKind(a.name), d = el('div', 'att file' + (a.state === 'up' ? ' up' : a.state === 'err' ? ' err' : ''));
      d.style.setProperty('--fc', k.c); d.setAttribute('role', 'button'); d.tabIndex = 0;
      d.title = a.state === 'ok' ? a.name + ' : clic pour voir le fichier' : a.name;
      d.innerHTML = '<span class="fi"><b></b></span><span class="ft"><span class="fn"></span><small></small></span>';
      d.querySelector('.fi b').textContent = k.t; d.querySelector('.fn').textContent = a.name; d.querySelector('.fn').dir = 'auto';
      d.querySelector('small').textContent = a.state === 'up' ? 'envoi en cours…' + (a.pct != null ? ' ' + a.pct + ' %' : '') : a.state === 'err' ? (a.error || 'non envoyé') : attFileSize(a.size || 0) + ' · joint';
      if (a.state === 'up') d.querySelector('.fi').classList.add('spin');
      const open = () => { if (a.state === 'ok' && a.path && typeof openFilePane === 'function') openFilePane(a.path); };
      d.onclick = open; d.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
      const x = el('button', '', '\u2715'); x.title = 'Retirer'; x.onclick = e => { e.stopPropagation(); atts.splice(atts.indexOf(a), 1); renderAtts(); }; d.appendChild(x);
      box.appendChild(d); return;
    }
    const d = el('div', 'att' + (a.annotated ? ' edited' : ''));
    const im = document.createElement('img');
    im.src = 'data:' + a.type + ';base64,' + a.data;
    im.title = 'Cliquer pour annoter l\u2019image (flèche, cadre, dessin, texte)';
    const openAnn = ev => {
      if (ev) ev.stopPropagation();
      const launch = () => { if (typeof window.openImageAnnotator === 'function') window.openImageAnnotator(a, renderAtts); };
      if (typeof window.openImageAnnotator === 'function') launch();
      else if (typeof kloniLazy === 'function') kloniLazy('annotate', true).then(launch).catch(() => toast('Annotateur indisponible'));
    };
    im.onclick = openAnn;
    d.appendChild(im);
    const ed = el('button', 'att-ed', '\u270E'); ed.type = 'button'; ed.title = 'Annoter l\u2019image'; ed.onclick = openAnn; d.appendChild(ed);
    const x = el('button', 'att-x', '\u2715'); x.type = 'button'; x.title = 'Retirer'; x.onclick = e => { e.stopPropagation(); atts.splice(i, 1); renderAtts(); }; d.appendChild(x);
    box.appendChild(d);
  });
}
// Tout autre fichier (PDF, Word, Excel, zip, texte...) : envoye sur la machine de Claude ; une carte l'affiche, son chemin part avec le message
function uploadFile(f) {
  if (f.size > 20 * 1024 ** 3) { toast('Fichier trop lourd (max 20 Go) : ' + f.name); return; }
  if (!cur) { toast('Ouvrez d\u2019abord une session'); return; }
  const sid = cur, card = { kind: 'file', name: f.name, size: f.size, state: 'up', path: '' };
  atts.push(card); renderAtts();
  if (f.size > 12 * 1024 * 1024) { // gros fichier (video...) : par morceaux, avec progression sur la carte
    uploadBig(f, { id: sid, name: f.name }, p => { card.pct = p; if (cur === sid) renderAtts(); }).then(res => {
      card.state = 'ok'; card.path = res.path; card.size = res.size || card.size; delete card.pct;
    }).catch(e => { card.state = 'err'; card.error = e.message || 'non envoyé'; toast('Fichier non envoyé : ' + card.error); }).then(() => { if (cur === sid) renderAtts(); });
    return;
  }
  const r = new FileReader();
  r.onload = async () => {
    const res = await api('/api/upload', { id: sid, name: f.name, data: String(r.result).split(',')[1] || '' }).catch(() => ({}));
    if (res && res.ok) { card.state = 'ok'; card.path = res.path; card.size = res.size || card.size; } else { card.state = 'err'; card.error = (res && res.error) || 'non envoyé'; toast('Fichier non envoyé : ' + card.error); }
    if (cur === sid) renderAtts(); // sinon la carte est rangee avec sa session et se redessinera a l'ouverture
  };
  r.onerror = () => { card.state = 'err'; card.error = 'lecture impossible'; renderAtts(); };
  r.readAsDataURL(f);
}
function addImageFile(f) {
  if (!f) return;
  if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) { uploadFile(f); return; }
  if (f.size > 15 * 1024 * 1024) { toast('Image trop lourde (max 15 Mo)'); return; }
  const r = new FileReader();
  r.onload = () => {
    // Les grandes images sont reduites (2000 px max) : moins de jetons, meme lisibilite.
    const im = new Image();
    im.onload = () => {
      const max = 2000, k = Math.min(1, max / Math.max(im.width, im.height));
      let url = r.result, type = f.type;
      if (k < 1 || f.size > 4 * 1024 * 1024) {
        const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        type = f.type === 'image/png' ? 'image/png' : 'image/jpeg';
        url = c.toDataURL(type, 0.9);
      }
      // 12/12 : miniature (la vraie image, trop lourde, n'etait pas gardee dans la bulle : « [1 image(s)] » sans apercu)
      let thumb = ''; try { const k2 = Math.min(1, 480 / Math.max(im.width, im.height)), c2 = document.createElement('canvas'); c2.width = Math.max(1, Math.round(im.width * k2)); c2.height = Math.max(1, Math.round(im.height * k2)); c2.getContext('2d').drawImage(im, 0, 0, c2.width, c2.height); thumb = c2.toDataURL('image/jpeg', 0.72); } catch (e) { /* sans miniature */ }
      atts.push({ type, data: url.split(',')[1], thumb }); renderAtts(); input.focus();
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
}
input.addEventListener('paste', e => {
  const files = [...(e.clipboardData ? e.clipboardData.items : [])].filter(i => i.kind === 'file').map(i => i.getAsFile());
  if (files.length) { e.preventDefault(); files.forEach(addImageFile); return; }
  // Long texte colle : la zone de saisie montre une pastille « 📋 12 premiers… +N car. », le texte entier part a l'envoi
  const txt = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
  if (txt.length <= PASTE_FOLD) return;
  e.preventDefault();
  insertPaste(txt);
});
function insertPaste(txt) {
  let ins = txt;
  if (txt.length > PASTE_FOLD) { ins = pasteTag(txt); pastes.set(ins, txt); storePastes(); }
  input.focus(); // insertText : Ctrl+Z annule le collage
  if (!document.execCommand('insertText', false, ins)) { input.setRangeText(ins, input.selectionStart, input.selectionEnd, 'end'); input.dispatchEvent(new Event('input')); }
  autosize();
}
// Clic molette dans la zone de conversation (saisie comprise) = coller dans la SAISIE (texte ou image), comme sous Linux.
// Pas sur un lien (molette = nouvel onglet), ni la barre laterale (molette = fermer la session), ni un autre champ.
const pasteZone = e => e.button === 1 && e.target.closest('#main') && !e.target.closest('a, #top, #accpanel, #scview, #settings') && (e.target === input || !e.target.closest('input, textarea, select'));
$('#main').addEventListener('mousedown', e => { if (pasteZone(e)) e.preventDefault(); }); // pas de defilement automatique
$('#main').addEventListener('auxclick', async e => {
  if (!pasteZone(e)) return;
  e.preventDefault(); input.focus();
  try {
    const items = navigator.clipboard.read ? await navigator.clipboard.read() : [];
    for (const it of items) {
      const img = it.types.find(t => /^image\/(png|jpeg|gif|webp)$/.test(t));
      if (img) { const b = await it.getType(img); addImageFile(new File([b], 'colle.' + img.split('/')[1], { type: img })); return; }
    }
    const txt = await navigator.clipboard.readText();
    if (txt) insertPaste(txt);
  } catch (er) { toast('Presse-papiers inaccessible : autorisez-le dans Chrome (icone a gauche de l’adresse)'); }
});
