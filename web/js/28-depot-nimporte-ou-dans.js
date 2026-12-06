'use strict';
// ---------- Depot n'importe ou dans la fenetre : images, fichiers, DOSSIERS ----------
// Image = jointe ; fichier = envoye a la machine KloniDesk, son chemin ecrit ; dossier = son CHEMIN ecrit.
// Chrome ne donne jamais le chemin complet d'un dossier venu de l'Explorateur (seulement son nom) :
//  - on le cherche d'abord sur le disque de la machine KloniDesk (meme depot, Bureau, Telechargements...) ;
//  - introuvable (KloniDesk Cloud, dossier du PC) => il est RECOPIE sur le serveur, arborescence gardee, et ce chemin est ecrit.
//  - depuis VS Code & co, la liste d'adresses file:// donne le chemin exact.
const boxEl = $('#box');
function insertAtCursor(t) {
  const a = input.selectionStart ?? input.value.length, b = input.selectionEnd ?? a;
  const pre = input.value.slice(0, a), sp = pre && !/\s$/.test(pre) ? ' ' : '';
  input.value = pre + sp + t + ' ' + input.value.slice(b); input.focus(); autosize(); updateSendBtn();
}
let dragDepth = 0;
const isFileDrag = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (!isFileDrag(e)) return; e.preventDefault(); dragDepth++; document.body.classList.add('filedrag'); });
addEventListener('dragover', e => { if (!isFileDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
addEventListener('dragleave', e => { if (!isFileDrag(e)) return; if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('filedrag'); } });
const readAll = rd => new Promise(ok => { const out = []; const next = () => rd.readEntries(es => { if (!es.length) return ok(out); out.push(...es); next(); }, () => ok(out)); next(); });
const fileOf = en => new Promise((ok, ko) => en.file(ok, ko));
async function walkDir(dirEntry, base, acc) {
  for (const en of await readAll(dirEntry.createReader())) {
    if (acc.length > 3000) break;
    if (en.isDirectory) { if (!/^(node_modules|\.git)$/.test(en.name)) await walkDir(en, base + en.name + '/', acc); }
    else acc.push({ en, rel: base + en.name });
  }
  return acc;
}
async function uploadFolder(dirEntry) {
  if (!cur) { toast('Ouvrez d’abord une session'); return; }
  const list = await walkDir(dirEntry, '', []);
  let total = 0; const files = [];
  for (const x of list) { const f = await fileOf(x.en).catch(() => null); if (f) { files.push([x.rel, f]); total += f.size; } }
  if (total > 300 * 1024 * 1024 || files.length > 3000) { toast('Dossier trop gros pour etre recopie (' + files.length + ' fichiers, ' + Math.round(total / 1048576) + ' Mo ; max 3000 / 300 Mo)'); insertAtCursor(dirEntry.name); return; }
  const folder = dirEntry.name.replace(/[^\w .()-]/g, '_').slice(0, 60) + '-' + Math.random().toString(36).slice(2, 7);
  let done = 0, root = '';
  for (const [rel, f] of files) {
    if (f.size > 28 * 1024 * 1024) continue;
    const data = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => ok(''); r.readAsDataURL(f); });
    const res = await api('/api/upload', { id: cur, folder, rel, data }).catch(() => ({}));
    if (res.folderPath) root = res.folderPath;
    if (++done % 25 === 0) toast('Copie de ' + dirEntry.name + ' : ' + done + ' / ' + files.length);
  }
  if (!root) { toast('Dossier vide ou non copie'); insertAtCursor(dirEntry.name); return; }
  insertAtCursor(root);
  toast('Dossier ' + dirEntry.name + ' copie sur ' + (IS_CLOUD ? 'le serveur' : 'ce PC') + ' (' + done + ' fichiers)');
}
addEventListener('drop', async e => {
  if (!isFileDrag(e)) return;
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('filedrag');
  const dt = e.dataTransfer, items = [...(dt.items || [])];
  const entries = items.map(it => it.kind === 'file' && it.webkitGetAsEntry ? it.webkitGetAsEntry() : null);
  const uris = (dt.getData('text/uri-list') || '').split(/\r?\n/).filter(l => /^file:\/\//.test(l));
  const files = [...dt.files];
  if (uris.length && entries.some(x => x && x.isDirectory) && !IS_CLOUD) { uris.forEach(u => insertAtCursor(decodeURIComponent(u.replace(/^file:\/\/\/?/, '')).replace(/^([a-z]):/i, m => m.toUpperCase()))); return; }
  for (let i = 0; i < files.length; i++) {
    const en = entries[i];
    if (!en || !en.isDirectory) { addImageFile(files[i]); continue; }
    let r = null; try { r = await api('/api/findpath?name=' + encodeURIComponent(en.name)); } catch (er) { /* hors ligne */ }
    if (r && r.paths && r.paths.length === 1) insertAtCursor(r.paths[0]);
    else if (r && r.paths && r.paths.length > 1 && !IS_CLOUD) { insertAtCursor(r.paths[0]); toast(r.paths.length + ' dossiers portent ce nom ; mis : ' + r.paths[0]); }
    else await uploadFolder(en); // introuvable (ou ambigu sur le serveur) : recopie
  }
});
conv.addEventListener('click', e => {
  if (e.target.tagName === 'IMG' && e.target.closest('.msg-user')) { const z = $('#zoom'); z.innerHTML = ''; const im = document.createElement('img'); im.src = e.target.src; z.appendChild(im); z.style.display = 'flex'; }
});
$('#zoom').onclick = () => { $('#zoom').style.display = 'none'; };
