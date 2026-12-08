'use strict';
// ---------- Explorateur de fichiers dans le panneau de droite (30/11/2026) ----------
// Demande de l’auteur : un lien de fichier dans le chat (« [MEMORY.md](file:///...) ») s'ouvre dans le panneau de DROITE, joli, colore,
// et on peut naviguer dans les dossiers ; les « Fichiers modifies » du panneau normal s'ouvrent pareil.
// Serveur : /api/dir (liste) et /api/file (contenu), src/45-explorateur-fichiers.js. Aucun fichier hors des depots / de la memoire de Claude.
const FPI = {
  dir: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/></svg>',
  img: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
};
// ---- coloration (petit moteur maison : commentaires, textes, nombres, mots-cles, variables) ----
const FP_KW = {
  js: 'const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this null true false undefined void delete static public private protected interface type enum namespace use echo foreach as fn match abstract final implements package require include self parent isset empty array',
  py: 'def class return if elif else for while import from as try except finally raise with lambda None True False and or not in is pass yield self async await global nonlocal assert del',
  sh: 'if then else elif fi for do done while until case esac function echo export local return in exit set unset source cd test true false',
  sql: 'select from where and or not in is null insert into values update set delete create table alter drop index join left right inner outer on group by order having limit as distinct union all case when then else end primary key default',
};
const FP_LANG = {
  js: ['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'java', 'c', 'h', 'cpp', 'cs', 'go', 'rs', 'kt', 'swift', 'php', 'json', 'css', 'scss', 'less'],
  py: ['py', 'rb', 'pl', 'r'], sh: ['sh', 'bash', 'zsh', 'yml', 'yaml', 'toml', 'ini', 'conf', 'env', 'service', 'timer', 'cfg'], sql: ['sql'], ml: ['html', 'htm', 'xml', 'svg', 'vue'],
};
function fpGroup(ext) { for (const k of Object.keys(FP_LANG)) if (FP_LANG[k].includes(ext)) return k; return ''; }
function fpCode(text, ext) {
  const g = fpGroup(ext); if (!g || text.length > 400000) return null;
  const P = []; // [classe, source de regex]
  const STR = '"(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\'';
  if (g === 'ml') { P.push(['c', '<!--[\\s\\S]*?-->'], ['t', '<\\/?[A-Za-z][\\w:-]*'], ['s', STR], ['t', '\\/?>']); }
  else {
    if (ext === 'json') P.push(['k2', '"(?:[^"\\\\\\n]|\\\\.)*"(?=\\s*:)']);
    if (g === 'js' || g === 'sql') P.push(['c', '\\/\\*[\\s\\S]*?\\*\\/']);
    P.push(['c', g === 'js' ? (ext === 'php' ? '(?:\\/\\/|#)[^\\n]*' : ext === 'css' || ext === 'scss' || ext === 'less' ? '(?!x)x' : '\\/\\/[^\\n]*') : g === 'sql' ? '--[^\\n]*' : '#[^\\n]*']);
    P.push(['s', g === 'js' ? STR + '|`(?:[^`\\\\]|\\\\.)*`' : STR]);
    if (ext === 'php') P.push(['v', '\\$\\w+']);
    if (g === 'sh') P.push(['v', '\\$\\{?\\w+\\}?'], ['k2', '^[ \\t-]*[\\w.-]+(?=:)']);
    if (ext === 'css' || ext === 'scss' || ext === 'less') P.push(['k', '@[\\w-]+'], ['v', '--[\\w-]+'], ['n', '#[0-9a-fA-F]{3,8}\\b']);
    P.push(['n', '\\b\\d+(?:\\.\\d+)?(?:px|em|rem|%|s|ms)?\\b']);
    if (FP_KW[g]) P.push(['k', '\\b(?:' + FP_KW[g].split(' ').join('|') + ')\\b']);
  }
  const re = new RegExp(P.map(p => '(' + p[1] + ')').join('|'), g === 'sql' ? 'gi' : 'gm');
  let out = '', last = 0, m;
  const put = (cls, s) => { const parts = s.split('\n').map(esc); out += cls ? parts.map(x => x ? '<span class="tk-' + cls + '">' + x + '</span>' : '').join('\n') : parts.join('\n'); };
  while ((m = re.exec(text))) {
    if (m[0] === '') { re.lastIndex++; continue; }
    if (m.index > last) put('', text.slice(last, m.index));
    put(P[m.slice(1).findIndex(x => x !== undefined)][0], m[0]);
    last = m.index + m[0].length;
  }
  put('', text.slice(last));
  return out;
}
// ---- le panneau ----
const fp = { stack: [], i: -1, src: false };
const fpActive = () => document.body.classList.contains('fp-on');
const fpExt = p => (p.split('.').pop() || '').toLowerCase();
const fpSize = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' Mo' : n >= 1024 ? Math.round(n / 1024) + ' Ko' : n + ' o';
function fpParse(raw) { // « file:///a/b.md:12 », « /a/b.md#L12-L20 », « file:///C:/... », %20...
  let s = String(raw || '').replace(/^file:\/\//, '');
  try { s = decodeURIComponent(s); } catch (e) { /* tel quel */ }
  s = s.replace(/^\/([A-Za-z]:[\\/])/, '$1');
  let line = 0; const m = s.match(/(?::|#L)(\d+)(?:[-:]L?\d+)?$/i); if (m) { line = +m[1]; s = s.slice(0, m.index); }
  return { p: s, line };
}
function openFilePane(raw, kind) {
  const { p, line } = typeof raw === 'string' ? fpParse(raw) : raw;
  if (!p) return;
  if (!isPhone() && innerWidth < 1250) return fileViewer([p], 0); // fenetre trop etroite pour un panneau : lecteur plein ecran de toujours
  if (isPhone()) drawers(false, true); else if (!document.body.classList.contains('info-on')) { prefSet('info', 'on'); applyInfo(); }
  document.body.classList.add('fp-on');
  fp.stack = fp.stack.slice(0, fp.i + 1); fp.stack.push({ p, line: line || 0, kind: kind || 'file' }); fp.i = fp.stack.length - 1; fp.src = false;
  fpRender();
}
function fpClose() { document.body.classList.remove('fp-on'); fp.stack = []; fp.i = -1; if (typeof renderInfo === 'function') renderInfo(); }
function fpBack() { if (fp.i <= 0) return fpClose(); fp.i--; fp.src = false; fpRender(); }
function fpCrumbs(p, isDir) {
  const norm = String(p || '').replace(/\\/g, '/'), lead = norm.startsWith('/') ? '/' : '';
  const parts = norm.split('/').filter(Boolean), keep = parts.slice(-4), skip = parts.length - keep.length;
  let h = skip > 0 ? '<span class="fpsep">…</span>' : '';
  keep.forEach((seg, k) => {
    const full = lead + parts.slice(0, skip + k + 1).join('/'), last = k === keep.length - 1;
    h += (k || skip > 0 ? '<span class="fpsep">/</span>' : '') + (last && !isDir ? '<b title="' + esc(p) + '">' + esc(seg) + '</b>' : '<button class="fpcr" data-d="' + esc(full) + '">' + esc(seg) + '</button>');
  });
  return h;
}
async function fpRender() {
  const box = $('#info'), cur0 = fp.stack[fp.i]; if (!box || !cur0) return;
  const { p, line, kind } = cur0, name = fileName(p), ext = fpExt(p), k = fileKind(p);
  box.innerHTML = '<div class="fp"><div class="fph"><button class="fpb" id="fpback" title="Retour">' + FPI.up + '</button><div class="fpcrs" id="fpcrs"></div>'
    + '<span class="fpact"><button class="fpb" id="fpsrc" title="Source / aperçu" style="display:none">Source</button><a class="fpb" id="fpdl" title="Télécharger">⬇</a><button class="fpb" id="fpcp" title="Copier le chemin">Copier</button><button class="fpb" id="fpx" title="Fermer le fichier (retour aux infos)">✕</button></span></div>'
    + '<div class="fpbd" id="fpbd"><div class="fpmsg">Chargement…</div></div></div>';
  if (infoGrip) box.prepend(infoGrip);
  $('#fpback').onclick = fpBack; $('#fpx').onclick = fpClose; $('#fpcp').onclick = () => navigator.clipboard.writeText(p).then(() => toast('Chemin copié'));
  $('#fpcrs').onclick = e => { const b = e.target.closest('.fpcr'); if (b) openFilePane({ p: b.dataset.d, line: 0 }, 'dir'); };
  const bd = $('#fpbd'), still = () => fp.stack[fp.i] === cur0;
  if (kind === 'dir') {
    $('#fpcrs').innerHTML = fpCrumbs(p, true); $('#fpdl').style.display = 'none';
    try {
      const d = await api('/api/dir?p=' + encodeURIComponent(p)); if (!still()) return;
      if (d.error) throw new Error(d.error);
      bd.innerHTML = '<div class="fpls">' + (d.up ? '<button class="fpr up" data-d="' + esc(d.up) + '"><i>' + FPI.up + '</i><span>..</span></button>' : '')
        + d.list.map(x => '<button class="fpr ' + (x.d ? 'dir' : '') + '" data-' + (x.d ? 'd' : 'f') + '="' + esc(p.replace(/\/$/, '') + '/' + x.n) + '"><i>' + (x.d ? FPI.dir : fileKind(x.n) === 'image' ? FPI.img : FPI.file) + '</i><span>' + esc(x.n) + '</span><small>' + (x.d ? '' : fpSize(x.s)) + '</small></button>').join('')
        + (d.more ? '<div class="fpmsg">Liste coupée (800 entrées)</div>' : '') + (!d.list.length ? '<div class="fpmsg">Dossier vide</div>' : '') + '</div>';
      bd.querySelectorAll('.fpr').forEach(b => b.onclick = () => openFilePane({ p: b.dataset.d || b.dataset.f, line: 0 }, b.dataset.d ? 'dir' : 'file'));
    } catch (e) { bd.innerHTML = '<div class="fpmsg err">' + esc(e.message) + '</div>'; }
    return;
  }
  $('#fpcrs').innerHTML = fpCrumbs(p, false); $('#fpdl').href = fileUrl(p, true); $('#fpdl').download = name;
  if (k === 'pdf' || (k === 'html' && ext !== 'xml')) {
    try {
      const hr = await fetch(fileUrl(p), { method: 'HEAD' }); if (!still()) return;
      if (!hr.ok) throw new Error(hr.status === 404 ? 'Fichier introuvable (effacé, déplacé ou hors dossiers autorisés)' : 'Erreur ' + hr.status);
      bd.innerHTML = k === 'pdf'
        ? '<iframe class="fpfr" src="' + fileUrl(p) + '#view=FitH"></iframe>'
        : '<iframe class="fpfr" sandbox="allow-scripts allow-popups" src="' + fileUrl(p, false, true) + '"></iframe>';
    } catch (e) { $('#fpdl').style.display = 'none'; bd.innerHTML = '<div class="fpmsg err">' + esc(e.message) + '</div>'; }
  }
  else if (k === 'image') {
    bd.innerHTML = '<div class="fpimg"><img src="' + fileUrl(p) + '" alt="' + esc(name) + '"></div>';
    const im = bd.querySelector('img');
    if (im) im.onerror = () => { $('#fpdl').style.display = 'none'; bd.innerHTML = '<div class="fpmsg err">Image introuvable ou inaccessible.</div>'; };
  }
  else if (k === 'audio' || k === 'video') {
    bd.innerHTML = '<div class="fpimg"><' + k + ' controls autoplay src="' + fileUrl(p) + '"></' + k + '></div>';
    const mdEl = bd.querySelector(k);
    if (mdEl) mdEl.onerror = () => { $('#fpdl').style.display = 'none'; bd.innerHTML = '<div class="fpmsg err">Média introuvable ou inaccessible.</div>'; };
  }
  else if (/^(zip|apk|docx|xlsx|pptx|tar|gz|tgz|7z|rar|exe|msi|dmg|deb|woff2?|ttf|otf)$/.test(ext)) {
    try {
      const hr = await fetch(fileUrl(p), { method: 'HEAD' }); if (!still()) return;
      if (!hr.ok) throw new Error(hr.status === 404 ? 'Fichier introuvable (effacé, déplacé ou hors dossiers autorisés)' : 'Erreur ' + hr.status);
      const sz = Number(hr.headers.get('content-length') || 0);
      bd.innerHTML = '<div class="fpmsg">Fichier binaire' + (sz ? ' (' + fpSize(sz) + ')' : '') + ' : utiliser ⬇ pour le télécharger.</div>';
    } catch (e) { $('#fpdl').style.display = 'none'; bd.innerHTML = '<div class="fpmsg err">' + esc(e.message) + '</div>'; }
  }
  else {
    try {
      const r = await fetch(fileUrl(p)); if (!still()) return;
      if (!r.ok) throw new Error(r.status === 404 ? 'Fichier introuvable ou hors des dossiers autorisés' : 'Erreur ' + r.status);
      const t = await r.text(); if (!still()) return;
      if (t.slice(0, 4000).includes('\u0000')) { bd.innerHTML = '<div class="fpmsg">Fichier binaire (' + fpSize(t.length) + ') : utiliser ⬇ pour le télécharger.</div>'; return; }
      const isMd = ext === 'md' || ext === 'markdown', sb = $('#fpsrc');
      const draw = () => {
        // markdown : commentaires HTML (KB-TRIGGER...) masques, paragraphes recolles (mdSoft)
    if (isMd && !fp.src) { const d = el('div', 'fpdoc msg-ai'); mdRelBase = p.slice(0, p.lastIndexOf('/')) || '/'; mdSoft = true; try { d.innerHTML = md(t.replace(/<!--[\s\S]*?-->/g, '')); } finally { mdRelBase = ''; mdSoft = false; } d.dir = 'auto'; bd.innerHTML = ''; bd.appendChild(d); return; }
        let src = t; if (ext === 'json') { try { src = JSON.stringify(JSON.parse(t), null, 2); } catch (e) { /* tel quel */ } }
        const lines = src.split('\n').length, html = (isMd ? null : fpCode(src, ext)) || esc(src.length > 2e6 ? src.slice(0, 2e6) + '\n[…]' : src);
        bd.innerHTML = '<div class="fpcode"><pre class="fpg">' + Array.from({ length: lines }, (_, i) => i + 1).join('\n') + '</pre><pre class="fpc">' + html + '</pre><div class="fphl" style="display:none"></div></div>';
        if (line) { const h = bd.querySelector('.fphl'); h.style.display = 'block'; h.style.top = ((line - 1) * 18 + 10) + 'px'; bd.scrollTop = Math.max(0, (line - 6) * 18); }
      };
      if (isMd) { sb.style.display = ''; sb.textContent = fp.src ? 'Aperçu' : 'Source'; sb.onclick = () => { fp.src = !fp.src; sb.textContent = fp.src ? 'Aperçu' : 'Source'; draw(); }; }
      draw();
    } catch (e) { bd.innerHTML = '<div class="fpmsg err">' + esc(e.message) + '</div>'; }
  }
}
// clic sur un lien de fichier dans la conversation (rendu par md() en <a class="flink">)
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a.flink'); if (!a) return;
  e.preventDefault(); e.stopPropagation(); openFilePane(a.dataset.fp);
}, true);
