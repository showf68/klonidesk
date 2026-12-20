'use strict';
// ---------- Markdown (petit moteur maison) ----------
const URL_CH = "[^\\s<>\"'()`\\u0000\\u0001]";
const RE_MDLINK = new RegExp('\\[([^\\]\\n\\u0001]{1,300})\\]\\((https?://' + URL_CH + '{1,2000})\\)', 'g');
// 26/11 (l’auteur : « quand y a un lien dans mon texte ou le tien, ce soit un lien cliquable ») : un lien colle a du gras
// (**https://...**), a des guillemets « » ou suivi d'un point n'etait pas reconnu (seulement apres un espace ou une parenthese).
// Le lien commence apres tout caractere qui n'est pas lettre/chiffre/'/'/':'/'@'/'.'/'-' ; la ponctuation finale reste dehors.
// lien de FICHIER : [texte](file:///chemin) ou [texte](/home/...) -> pastille qui s'ouvre dans le panneau de droite (30/11)
function fpParse(raw) { // « file:///a/b.md:12 », « /a/b.md#L12-L20 », « file:///C:/... », %20...
  let s = String(raw || '').replace(/^file:\/\//, '');
  try { s = decodeURIComponent(s); } catch (e) { /* tel quel */ }
  s = s.replace(/^\/([A-Za-z]:[\\/])/, '$1');
  let line = 0; const m = s.match(/(?::|#L)(\d+)(?:[-:]L?\d+)?$/i); if (m) { line = +m[1]; s = s.slice(0, m.index); }
  return { p: s, line };
}
// Les liens locaux sont relatifs au document ouvert ou au dossier du fil.
// Conserver l'encodage jusqu'à fpParse, commun au lecteur et aux cartes.
let mdRelBase = '', mdSoft = false;
function mdDocument(text, path) {
  const base = mdRelBase, soft = mdSoft;
  const file = path.replace(/\\/g, '/');
  mdRelBase = file.slice(0, file.lastIndexOf('/')) || '/';
  mdSoft = true;
  try { return md(text.replace(/<!--[\s\S]*?-->/g, '')); }
  finally { mdRelBase = base; mdSoft = soft; }
}
const RE_FILELINK = /!?\[([^\]\n\u0001]{1,300})\]\(((?:[^()\n\u0000\u0001]|\([^()\n]*\)){1,2000})\)/g;
const RE_DELIVERY = /\.(?:png|jpe?g|gif|webp|pdf|mp3|wav|m4a|ogg|opus|mp4|webm|mov|zip|apk|docx|xlsx|pptx|csv)$/i;
function mdFilePath(raw) {
  let rel = raw.trim().replace(/^<(.+)>$/, '$1').replace(/^sandbox:(?=\/)/i, '').replace(/\\/g, '/');
  if (/^(?:file:\/\/\/|[a-z]:\/|~\/|\/(?:home|tmp|var|srv|mnt|opt)\/)/i.test(rel)) return rel;
  if (/^(?:\/|[a-z][\w+.-]*:)/i.test(rel) || /[<>|?]/.test(rel)) return '';
  const name = rel.replace(/(?::|#L)\d+(?:[-:]L?\d+)?$/i, '');
  if (!RE_DELIVERY.test(name) && !/\.(?:md|txt|json|php|js|ts|jsx|tsx|py|html?|css|yml|yaml|xml|sh|log)$/i.test(name)) return '';
  const base = mdRelBase || (typeof sessions !== 'undefined' && typeof cur !== 'undefined' && sessions.find(x => x.id === cur)?.cwd);
  if (!base) return '';
  const root = base.replace(/\\/g, '/');
  const drive = root.match(/^(?:[a-z]:|~)(?=\/)/i)?.[0] || '';
  const out = root.slice(drive.length).split('/').filter(Boolean);
  for (const part of rel.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return drive + '/' + out.join('/');
}
const RE_AUTOLINK = new RegExp('(^|[^\\w/:@.\\-])(https?://' + URL_CH + '{1,2000})', 'g');
const RE_URL_TAIL = /[*_.,;:!?\u00bb\u201d\u2019'"\]]+$/;
// Coupe une URL trouvee en [url propre, ponctuation finale a laisser en texte].
function urlSplit(url) { const m = url.match(RE_URL_TAIL); return m ? [url.slice(0, -m[0].length), m[0]] : [url, '']; }
// Texte BRUT (bulle de l’auteur) -> noeuds DOM : texte + <a> pour chaque lien, jamais d'innerHTML.
function linkifyInto(parent, text) {
  const re = new RegExp(RE_AUTOLINK.source, 'g');
  let last = 0, m;
  while ((m = re.exec(text))) {
    const [url] = urlSplit(m[2]);
    if (!/^https?:\/\/./.test(url)) continue;
    const start = m.index + m[1].length;
    if (start > last) parent.appendChild(document.createTextNode(text.slice(last, start)));
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = url;
    a.addEventListener('click', ev => ev.stopPropagation());
    parent.appendChild(a);
    last = start + url.length;
    re.lastIndex = last;
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  return parent;
}
// Les marqueurs restent littéraux tant qu'ils ne sont pas appariés.
// Une fermeture *** peut terminer l'italique puis le gras, ou l'inverse.
function mdStars(s) {
  const parts = [], stack = [];
  let pos = 0;
  for (const m of s.matchAll(/\\\*|\*+|\n/g)) {
    const i = m.index;
    parts.push(s.slice(pos, i));
    pos = i + m[0].length;
    if (m[0] === '\n') { stack.length = 0; parts.push('\n'); continue; }
    if (m[0] === '\\*') { parts.push('*'); continue; }
    let n = m[0].length;
    if (n > 3) { parts.push(m[0]); continue; }
    if (i && !/\s/.test(s[i - 1])) {
      while (stack.length && stack[stack.length - 1].size <= n) {
        const { index, size } = stack.pop();
        parts[index] = size === 2 ? '<strong>' : '<em>';
        parts.push(size === 2 ? '</strong>' : '</em>');
        n -= size;
      }
    }
    if (n && pos < s.length && !/\s/.test(s[pos]) && !(n === 1 && i && /\w/.test(s[i - 1]))) {
      while (n) {
        const size = Math.min(n, 2);
        stack.push({ index: parts.length, size });
        parts.push('*'.repeat(size));
        n -= size;
      }
    } else if (n) parts.push('*'.repeat(n));
  }
  return parts.join('') + s.slice(pos);
}
function mdCodeSpans(s, codes) {
  let out = '', i = 0;
  while (i < s.length) {
    if (s[i] !== '`') { out += s[i++]; continue; }
    let n = 0; while (i + n < s.length && s[i + n] === '`') n++;
    let j = i + n, found = -1;
    while (j < s.length && s[j] !== '\n') {
      if (s[j] !== '`') { j++; continue; }
      let m = 0; while (j + m < s.length && s[j + m] === '`') m++;
      if (m === n) { found = j; break; }
      j += m;
    }
    if (found < 0) { out += '`'.repeat(n); i += n; continue; }
    let c = s.slice(i + n, found);
    if (c.length >= 2 && c[0] === ' ' && c[c.length - 1] === ' ' && /\S/.test(c)) c = c.slice(1, -1);
    codes.push(c);
    out += '\u0000' + (codes.length - 1) + '\u0000';
    i = found + n;
  }
  return out;
}
function inline(s) {
  const codes = [], links = [];
  s = mdCodeSpans(s, codes);
  const keep = (label, url, isRaw) => { links.push([label, url, !!isRaw]); return '\u0001' + (links.length - 1) + '\u0001'; };
  const fmtLabel = (label, isRaw) => {
    if (isRaw) return esc(label);
    const t = mdStars(esc(label)).replace(/__([^_\n]+)__/g, '<strong>$1</strong>').replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    return t.replace(/\u0000(\d+)\u0000/g, (mm, j) => '<code>' + esc(codes[+j]) + '</code>');
  };
  s = s.replace(RE_FILELINK, (m, label, url) => {
    const path = mdFilePath(url);
    return path ? keep(label, 'kfile:' + path) : m;
  });
  s = s.replace(RE_MDLINK, (m, label, url) => keep(label, url));
  s = s.replace(RE_AUTOLINK, (m, pre, url) => { const [u, tail] = urlSplit(url); return /^https?:\/\/./.test(u) ? pre + keep(u, u, true) + tail : m; });
  s = esc(s);
  s = mdStars(s).replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => '<code>' + esc(codes[+i]) + '</code>');
  s = s.replace(/\u0001(\d+)\u0001/g, (m, i) => /^kfile:/.test(links[+i][1]) ? '<a href="#" class="flink" data-fp="' + esc(links[+i][1].slice(6)) + '" title="' + esc(links[+i][1].slice(6)) + '">' + fmtLabel(links[+i][0], links[+i][2]) + '</a>' : '<a href="' + esc(links[+i][1]) + '" target="_blank" rel="noopener noreferrer">' + fmtLabel(links[+i][0], links[+i][2]) + '</a>');
  return isolate(s);
}
// Brouillons de mail : Claude y met souvent <br>, <b>, <i> (corps HTML). On rend ces balises SANS attribut (donc sans
// danger, et la CSP bloque tout script) au lieu de les afficher en clair ; rien n'est touche dans le code (<pre>, <code>).
function mdTags(html) {
  return html.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/).map((part, i) => i % 2 ? part
    : part.replace(/&lt;br\s*\/?&gt;(\s*<br>)?/gi, '<br>').replace(/&lt;(\/?)(b|i|u|strong|em|s)&gt;/gi, '<$1$2>')).join('');
}
function md(src) { return mdHl(mdTags(md0(src))); }
// 22/11 (l’auteur : « un peu plus de style, pas lourd, aux endroits importants ») : un paragraphe ou un point de liste qui COMMENCE par
// ✅ ⚠️ ⛔ ❌ 💡 ⏳ recoit une teinte douce (vert, orange, rouge, bleu) : le verdict et les alertes se voient d'un coup d'oeil.
const MD_HL = { '✅': 'ok', '✔️': 'ok', '⚠️': 'warn', '⚠': 'warn', '⏳': 'wait', '⛔': 'bad', '❌': 'bad', '🚫': 'bad', '💡': 'idea', 'ℹ️': 'idea' };
function mdHl(html) {
  return html.replace(/<(p|li)((?:\s+[\w-]+="[^"]*")*)>(\s*)(✅|✔️|⚠️|⚠|⏳|⛔|❌|🚫|💡|ℹ️)/g, (m, tag, attrs, sp, em) => '<' + tag + attrs + ' data-hl="' + MD_HL[em] + '">' + sp + em);
}
// document : une ligne de suite d'un point de liste (indentee ou non) est recollee a sa ligne (sinon le gras qui s'etend sur 2 lignes reste en etoiles)
function mdSoftJoin(lines) {
  const out = []; let fence = '', inItem = false;
  const isBullet = l => /^\s*([-*+]|\d+[.)])\s+/.test(l), isBlock = l => /^\s*(```|~~~|#{1,4}\s|>|\|)/.test(l) || /^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l);
  for (const l of lines) {
    const f = l.match(/^\s*(```|~~~)/);
    if (fence) { out.push(l); if (f && f[1] === fence) fence = ''; continue; }
    if (f) { fence = f[1]; inItem = false; out.push(l); continue; }
    if (!l.trim()) { inItem = false; out.push(l); continue; }
    if (isBullet(l)) { inItem = true; out.push(l); continue; }
    if (inItem && !isBlock(l) && out.length && out[out.length - 1].trim()) { out[out.length - 1] += ' ' + l.trim(); continue; }
    inItem = false; out.push(l);
  }
  return out;
}
function md0(src) {
  let lines = String(src).replace(/\r/g, '').split('\n');
  if (mdSoft) lines = mdSoftJoin(lines);
  let out = '', i = 0;
  const isTableSep = l => { const t = l.trim(); return t.length > 2 && t.length < 2000 && t.includes('--') && /^[|:\- ]+$/.test(t); };
  const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  while (i < lines.length) {
    let l = lines[i];
    const fence = l.match(/^\s*(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      const buf = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]);
      i++;
      // 22/11 : un brouillon HEBREU dans un bloc ``` restait aligne a gauche, de gauche a droite (le bloc de code est force LTR).
      // Bloc sans langage de programmation et majoritairement hebreu = texte : de droite a gauche, chaque ligne avec son propre sens.
      const rtlBlock = (!fence[2] || /^(text|txt|plain|mail|he|hebrew)$/i.test(fence[2])) && dirOf(buf.join('\n')) === 'rtl';
      out += '<pre' + (fence[2] ? ' class="lang-' + esc(fence[2].toLowerCase()) + (rtlBlock ? ' rtlpre' : '') + '"' : rtlBlock ? ' class="rtlpre"' : '') + (rtlBlock ? ' dir="rtl"' : '') + '><button class="copy">Copier</button><code>' + esc(buf.join('\n')) + '</code></pre>';
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out += withDir('h' + h[1].length, inline(h[2])); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l)) { out += '<hr>'; i++; continue; }
    if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); i += 2;
      let t = '<table><thead><tr>' + head.map(c => withDir('th', inline(c))).join('') + '</tr></thead><tbody>';
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { t += '<tr>' + cells(lines[i]).map(c => withDir('td', inline(c))).join('') + '</tr>'; i++; }
      out += t + '</tbody></table>'; continue;
    }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      // bouton Copier par bloc (brouillon de mail, citation) ; le sens (hebreu/francais) se calcule sur le texte seul
      const qi = md(buf.join('\n'));
      out += '<blockquote dir="' + dirOf(qi) + '"><button class="copy" title="Copier ce bloc seulement">Copier</button><div class="bq">' + qi + '</div></blockquote>'; continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      // listes (2 niveaux par indentation)
      const ordered = /^\s*\d+[.)]/.test(l);
      const baseIndent = l.match(/^\s*/)[0].length;
      const startN = ordered ? parseInt(l.trim(), 10) : 1;
      let html = '';
      let openLi = false;
      const indentOf = x => x.match(/^\s*/)[0].length;
      const sameKind = m => ordered === /\d/.test(m[2]);
      while (i < lines.length) {
        const x = lines[i];
        if (!x.trim()) {
          // ligne vide dans une liste « aeree » : on continue si la suite est encore la liste
          let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
          const nx = lines[j] || '', nm = nx.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
          if (j < lines.length && ((nm && indentOf(nx) <= baseIndent + 1 && sameKind(nm)) || indentOf(nx) > baseIndent + 1)) { i = j; continue; }
          break;
        }
        const m = x.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m && m[1].length <= baseIndent + 1) {
          if (!sameKind(m)) break;
          if (openLi) html += '</li>';
          const li = inline(m[3]); html += '<li dir="' + dirOf(li) + '">' + li; openLi = true; i++;
        } else if (indentOf(x) > baseIndent + 1 && openLi) {
          const sub = [];
          while (i < lines.length && (!lines[i].trim() ? (i + 1 < lines.length && indentOf(lines[i + 1]) > baseIndent + 1) : indentOf(lines[i]) > baseIndent + 1)) sub.push(lines[i++]);
          const minI = Math.min(...sub.filter(z => z.trim()).map(indentOf));
          const subTxt = sub.map(z => z.slice(minI)).join('\n');
          html += /^\s*([-*+]|\d+[.)])\s+/.test(subTxt) || /```/.test(subTxt) ? md(subTxt) : ' ' + inline(subTxt.trim());
        } else break;
      }
      if (openLi) html += '</li>';
      out += withDir(ordered ? 'ol' : 'ul', html, ordered && startN > 1 ? ' start="' + startN + '"' : ''); continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,4}\s|>|([-*+]|\d+[.)])\s+)/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) buf.push(lines[i++]);
    out += withDir('p', mdSoft ? inline(buf.join(' ')) : buf.map(inline).join('<br>'));
  }
  return out;
}
