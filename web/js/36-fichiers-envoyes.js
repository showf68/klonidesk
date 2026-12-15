'use strict';
// ---------- Fichiers envoyes par Claude : cartes sous la reponse + lecteur plein ecran (17-18/11) ----------
// Cartes : chemins cites dans le texte, et outil SendUserFile (sorti des actions repliees). Son et video jouent dans la carte.
// Lecteur : PDF (lecteur de Chrome), image (clic = taille reelle), Markdown mis en forme, HTML dans un BAC A SABLE
// (origine opaque : il ne peut rien lire de KloniDesk), texte / JSON / CSV / journal ; plusieurs fichiers = fleches.
// Le serveur ne sert que les depots, le dossier temporaire, les fichiers deposes et les copies des fichiers envoyes.
// ⛔ 22/11 : « https://x/f.pdf » donnait la carte « s://x/f.pdf » (lettre de lecteur « s: » trouvee dans « https: ») puis « Fichier introuvable » :
// 12 cartes de ce genre mesurees sur serveur. Un chemin ne commence jamais au milieu d'un mot ou d'une adresse, ni apres « : », et « X:// » n'est pas un lecteur.
const FILE_RE = /(?<![\w.:\/@%-])(?:[A-Za-z]:(?:\\|\/(?!\/))|~\/|\/(?:home|tmp|var|srv|mnt)\/)[^\s`'"<>|*?()]+?\.(pdf|mp3|wav|m4a|ogg|opus|mp4|webm|mov|zip|apk|docx|xlsx|pptx|csv|txt|md|html?|json|log)\b/gi;
const FILE_KIND = { pdf: 'pdf', mp3: 'audio', wav: 'audio', m4a: 'audio', ogg: 'audio', opus: 'audio', mp4: 'video', webm: 'video', mov: 'video',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', md: 'md', html: 'html', htm: 'html',
  txt: 'text', json: 'text', csv: 'text', log: 'text', js: 'text', py: 'text', php: 'text', sh: 'text', xml: 'text', yml: 'text', yaml: 'text' };
const FILE_ICON = { pdf: '\u{1F4C4}', audio: '\u{1F3B5}', video: '\u{1F3AC}', image: '\u{1F5BC}', md: '\u{1F4DD}', html: '\u{1F310}', text: '\u{1F4C3}', doc: '\u{1F4CE}' };
const FILE_LABEL = { pdf: 'PDF', audio: 'Son', video: 'Video', image: 'Image', md: 'Markdown', html: 'Page web', text: 'Texte', doc: 'Fichier' };
const fileUrl = (p, dl, raw) => '/api/file?t=' + TOKEN + '&p=' + encodeURIComponent(p) + (dl ? '&dl=1' : '') + (raw ? '&raw=1' : '');
const fileKind = p => FILE_KIND[p.split('.').pop().toLowerCase()] || 'doc';
const fileName = p => p.split(/[\\/]/).pop();

function messageFiles(text, root) {
  const links = [...root.querySelectorAll('a.flink')].map(a => fpParse(a.dataset.fp).p).filter(p => RE_DELIVERY.test(p));
  const clean = String(text || '').replace(RE_FILELINK, '');
  // Un chemin entre backticks peut contenir des espaces, y compris dans un nom de dossier.
  const quoted = [];
  const plain = clean.replace(/`([^`\n]+)`/g, (m, raw) => {
    if (!RE_DELIVERY.test(raw) || !/[\\/]/.test(raw) || /^[^/\\]*\s+[-/]/.test(raw)) return m;
    const path = mdFilePath(raw);
    if (!path) return m;
    quoted.push(fpParse(path).p);
    return '';
  });
  return [...new Set([...links, ...quoted, ...(plain.match(FILE_RE) || []).map(p => fpParse(p).p)])].filter(p => {
    if (/(?:^|[\\/])(?:\.claude|CLAUDE\.md|anti-patterns\.md|settings\.json|\.system_generated|\.user_uploaded)(?:$|[\\/])/i.test(p)) return false;
    if (/(?:^|[\\/])\.gemini(?:$|[\\/])/i.test(p) && !/[\\/]\.gemini[\\/]antigravity-cli[\\/]brain[\\/]/i.test(p)) return false;
    return true;
  }).slice(0, 6);
}
function aiFiles(b) {
  const wrap = b.e.parentNode; if (!wrap) return;
  const paths = messageFiles(b.text, b.e);
  if (!paths.length) {
    if (b.fl) { b.fl.remove(); b.fl = null; }
    return;
  }
  if (!b.fl) { b.fl = el('div', 'fcards'); wrap.insertBefore(b.fl, (b.th || b.e).nextSibling); }
  for (const c of b.fl.querySelectorAll('.fcard')) if (!paths.includes(c.dataset.p)) c.remove();
  addFileCards(b.fl, paths);
}
// Outil SendUserFile (Claude « t'envoie » un fichier) : la carte sort des actions repliees, dans la conversation
function sentFiles(t, inp) {
  if (!inp || !Array.isArray(inp.files) || !inp.files.length || t.fsent) return;
  let top = t.e; while (top.parentNode && top.parentNode !== conv) top = top.parentNode;
  t.fsent = el('div', 'fcards fsent');
  if (inp.caption) t.fsent.appendChild(el('div', 'fcap', esc(String(inp.caption))));
  stick(() => { if (top.parentNode === conv) conv.insertBefore(t.fsent, top.nextSibling); else conv.appendChild(t.fsent); });
  addFileCards(t.fsent, inp.files.map(f => fpParse(mdFilePath(String(f)) || f).p).slice(0, 10));
}
function addFileCards(box, paths) {
  for (const p of paths) {
    if (box.querySelector('[data-p="' + CSS.escape(p) + '"]')) continue;
    const kind = fileKind(p), name = fileName(p), ext = p.split('.').pop().toUpperCase();
    const c = el('div', 'fcard ' + kind); c.dataset.p = p;
    c.innerHTML = '<div class="fh"><span class="fi">' + FILE_ICON[kind] + '</span><span class="fn" title="' + esc(p) + '">' + esc(name) + '<small>' + esc(FILE_LABEL[kind] + ' · ' + ext) + '</small></span>'
      + (kind === 'doc' ? '' : '<button class="fplay">' + (kind === 'audio' ? '▶ Ecouter' : kind === 'video' ? '▶ Regarder' : 'Ouvrir') + '</button>')
      + '<a class="fdl" href="' + fileUrl(p, true) + '" download="' + esc(name) + '" title="Télécharger">⬇</a></div>';
    const play = c.querySelector('.fplay');
    if (play) play.onclick = () => {
      if (kind !== 'audio' && kind !== 'video') { const all = [...box.querySelectorAll('.fcard')].map(x => x.dataset.p).filter(x => !/^(audio|doc)$/.test(fileKind(x))); return fileViewer(all, all.indexOf(p)); }
      let m = c.querySelector('audio, video');
      if (!m) {
        m = el(kind, ''); m.controls = true; m.preload = 'metadata'; m.src = fileUrl(p); c.appendChild(m);
        // 10/12 : dire la VRAIE raison (HEAD), au lieu de « introuvable » pour tout (fichier trop gros, format non lu par le navigateur...)
        m.onerror = async () => {
          let msg = 'Fichier introuvable sur le serveur (efface ?)';
          try { const h = await fetch(fileUrl(p), { method: 'HEAD' }); if (h.status === 413) msg = 'Fichier trop gros pour être lu ici'; else if (h.ok) msg = 'Le navigateur ne sait pas lire ce format : utilise ⬇ pour le télécharger'; } catch (e) { /* hors ligne : message par defaut */ }
          m.replaceWith(el('div', 'ferr', msg));
        };
      }
      play.style.display = 'none'; m.play().catch(() => {});
    };
    box.appendChild(c);
  }
}

// ---------- Lecteur plein ecran ----------
// list = chemins lisibles du meme message ; i = celui a ouvrir. Echap = fermer, fleches = precedent / suivant.
function fileViewer(list, i) {
  if (typeof list === 'string') list = [list];
  i = Math.max(0, i || 0);
  const v = el('div', ''); v.id = 'fviewer';
  v.innerHTML = '<div class="fvbox"><div class="fvbar"><span class="fvi"></span><div class="fvt"><b></b><small></small></div>'
    + '<button class="fvb fvprev" title="Précédent (fleche gauche)">‹</button><span class="fvn"></span><button class="fvb fvnext" title="Suivant (fleche droite)">›</button>'
    + '<button class="fvb fvcopy" title="Copier le chemin">Copier le chemin</button><a class="fvb fvtab" target="_blank" rel="noopener" title="Ouvrir dans un nouvel onglet">Nouvel onglet</a>'
    + '<a class="fvb fvdl" title="Télécharger">⬇ Télécharger</a><button class="fvx" title="Fermer (Échap)">✕</button></div><div class="fvbody"></div></div>';
  const body = v.querySelector('.fvbody');
  const show = k => {
    i = (k + list.length) % list.length;
    const p = list[i], kind = fileKind(p), name = fileName(p);
    v.querySelector('.fvi').textContent = FILE_ICON[kind];
    v.querySelector('.fvt b').textContent = name;
    v.querySelector('.fvt small').textContent = FILE_LABEL[kind] + ' · ' + p;
    v.querySelector('.fvn').textContent = list.length > 1 ? (i + 1) + ' / ' + list.length : '';
    for (const s of ['.fvprev', '.fvnext', '.fvn']) v.querySelector(s).style.display = list.length > 1 ? '' : 'none';
    v.querySelector('.fvdl').href = fileUrl(p, true); v.querySelector('.fvdl').download = name;
    v.querySelector('.fvtab').href = fileUrl(p, false, kind === 'html');
    body.className = 'fvbody k-' + kind; body.innerHTML = '';
    // Markdown et texte : la fenetre ne prend que la largeur DU TEXTE et finit juste apres sa derniere ligne (22/11, l’auteur :
    // « il prend toute la largeur, des bords blancs »). PDF, page web, image, son, video : plein ecran comme avant.
    v.classList.toggle('hug', kind === 'md' || kind === 'text');
    // 22/11 : PDF aussi a la largeur d'une page (plus de grandes marges grises), toute la hauteur, page ajustee a la largeur
    v.classList.toggle('hugpdf', kind === 'pdf');
    // 22/11 (« et image et tout ») : image, video, son = la fenetre epouse le media ; page web = largeur raisonnable, centree
    v.classList.toggle('hugmedia', kind === 'image' || kind === 'video' || kind === 'audio');
    v.classList.toggle('hugweb', kind === 'html');
    if (kind === 'pdf' || kind === 'html') {
      body.innerHTML = '<div class="fvload">Chargement…</div>';
      fetch(fileUrl(p), { method: 'HEAD' }).then(r => {
        if (list[i] !== p) return;
        if (!r.ok) { body.innerHTML = '<div class="fvload err">' + esc(r.status === 404 ? 'Fichier introuvable (effacé, déplacé ou hors dossiers autorisés)' : 'Erreur ' + r.status) + '</div>'; return; }
        body.innerHTML = kind === 'pdf'
          ? '<iframe src="' + fileUrl(p) + '#view=FitH"></iframe>'
          : '<iframe sandbox="allow-scripts allow-popups" src="' + fileUrl(p, false, true) + '"></iframe>';
      }).catch(e => { if (list[i] === p) body.innerHTML = '<div class="fvload err">' + esc(e.message) + '</div>'; });
    }
    else if (kind === 'image') { const im = el('img', ''); im.src = fileUrl(p); im.alt = name; im.title = 'Clic : taille reelle / ajuster'; im.onclick = () => body.classList.toggle('zoom'); im.onerror = () => { body.innerHTML = '<div class="fvload err">Image introuvable ou inaccessible.</div>'; }; body.appendChild(im); }
    else if (kind === 'video' || kind === 'audio') { const m = el(kind, ''); m.controls = true; m.autoplay = true; m.src = fileUrl(p); m.onerror = () => { body.innerHTML = '<div class="fvload err">Média introuvable ou inaccessible.</div>'; }; body.appendChild(m); }
    else if (kind === 'md' || kind === 'text') {
      body.innerHTML = '<div class="fvload">Chargement…</div>';
      fetch(fileUrl(p)).then(r => { if (!r.ok) throw new Error(r.status === 404 ? 'Fichier introuvable sur le serveur (efface ?)' : 'Erreur ' + r.status); return r.text(); }).then(t => {
        if (list[i] !== p) return;
        if (kind === 'md') { const d = el('div', 'fvdoc msg-ai'); d.innerHTML = mdDocument(t, p); d.dir = 'auto'; body.innerHTML = ''; body.appendChild(d); }
        else { let s = t; if (/\.json$/i.test(p)) { try { s = JSON.stringify(JSON.parse(t), null, 2); } catch (e) { /* tel quel */ } } const pre = el('pre', 'fvtext'); pre.textContent = s.length > 2e6 ? s.slice(0, 2e6) + '\n[…]' : s; body.innerHTML = ''; body.appendChild(pre); }
      }).catch(e => { body.innerHTML = '<div class="fvload err">' + esc(e.message) + '</div>'; });
    }
  };
  const close = () => { v.remove(); removeEventListener('keydown', keys, true); };
  const keys = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowLeft' && list.length > 1 && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) show(i - 1);
    else if (e.key === 'ArrowRight' && list.length > 1 && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) show(i + 1);
  };
  v.querySelector('.fvx').onclick = close;
  v.querySelector('.fvprev').onclick = () => show(i - 1);
  v.querySelector('.fvnext').onclick = () => show(i + 1);
  v.querySelector('.fvcopy').onclick = () => navigator.clipboard.writeText(list[i]).then(() => toast('Chemin copie'));
  v.onclick = e => { if (e.target === v) close(); };
  addEventListener('keydown', keys, true);
  document.body.appendChild(v);
  show(i);
}
