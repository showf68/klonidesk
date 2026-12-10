// Agent injecte dans la page (monde ISOLE de l'extension) par chrome.scripting.executeScript({ func: pageAgent }).
// ⚠️ Fonction AUTONOME : elle est serialisee, aucune variable du module n'existe dans la page.
// Etat garde entre deux appels dans le monde isole de la page : globalThis.__kloni (repere ref_N -> element).
// ops : read (arbre), find (recherche), point (centre d'un repere), scrollTo, formInput, text, setFiles, dropFiles, info
export function pageAgent(op, a) {
  a = a || {};
  const K = globalThis.__kloni || (globalThis.__kloni = { n: 0, byRef: new Map(), ofEl: new WeakMap() });
  const refOf = el => {
    let r = K.ofEl.get(el);
    if (!r) { r = 'ref_' + (++K.n); K.ofEl.set(el, r); K.byRef.set(r, new WeakRef(el)); }
    return r;
  };
  const elOf = ref => { const w = K.byRef.get(String(ref || '')); const el = w && w.deref(); return el && el.isConnected ? el : null; };
  const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const IMPLICIT = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', IMG: 'img', NAV: 'navigation', MAIN: 'main',
    HEADER: 'banner', FOOTER: 'contentinfo', ASIDE: 'complementary', FORM: 'form', TABLE: 'table', TR: 'row', TD: 'cell', TH: 'columnheader',
    UL: 'list', OL: 'list', LI: 'listitem', DIALOG: 'dialog', H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading',
    H6: 'heading', SUMMARY: 'button', DETAILS: 'group', LABEL: 'label', OPTION: 'option', PROGRESS: 'progressbar', IFRAME: 'iframe',
    VIDEO: 'video', AUDIO: 'audio', FIELDSET: 'group', LEGEND: 'legend', SECTION: 'region', ARTICLE: 'article', P: 'paragraph', HR: 'separator',
    SVG: 'img', CANVAS: 'canvas' };
  const roleOf = el => {
    const r = el.getAttribute && el.getAttribute('role');
    if (r) return r.split(/\s+/)[0];
    const t = el.tagName;
    if (t === 'A') return el.hasAttribute('href') ? 'link' : 'generic';
    if (t === 'INPUT') {
      const ty = (el.getAttribute('type') || 'text').toLowerCase();
      return { checkbox: 'checkbox', radio: 'radio', range: 'slider', button: 'button', submit: 'button', reset: 'button', image: 'button',
        search: 'searchbox', file: 'file', number: 'spinbutton', hidden: 'hidden', color: 'colorpicker' }[ty] || 'textbox';
    }
    if (t === 'SELECT' && (el.multiple || el.size > 1)) return 'listbox';
    if (el.isContentEditable && (!el.parentElement || !el.parentElement.isContentEditable)) return 'textbox';
    return IMPLICIT[t.toUpperCase()] || 'generic';
  };
  const INTER = new Set(['link', 'button', 'textbox', 'searchbox', 'combobox', 'listbox', 'checkbox', 'radio', 'slider', 'spinbutton', 'file',
    'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'switch', 'treeitem', 'colorpicker']);
  const isInteractive = (el, role) => INTER.has(role) || el.hasAttribute('onclick') || (el.tabIndex >= 0 && el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1')
    || (el.tagName === 'DIV' || el.tagName === 'SPAN' || el.tagName === 'LI') && (getComputedStyle(el).cursor === 'pointer' && !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer'));
  const textOf = el => clip(el.innerText !== undefined ? el.innerText : el.textContent, 160);
  const nameOf = (el, role) => {
    const d = el.ownerDocument;
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const s = lb.split(/\s+/).map(id => { const x = d.getElementById(id); return x ? x.textContent : ''; }).join(' '); if (s.trim()) return clip(s, 160); }
    const al = el.getAttribute('aria-label'); if (al && al.trim()) return clip(al, 160);
    if (el.labels && el.labels.length) { const s = [...el.labels].map(l => l.innerText || l.textContent).join(' '); if (s.trim()) return clip(s, 160); }
    if (el.tagName === 'IMG' || (el.tagName === 'INPUT' && el.type === 'image')) { const s = el.getAttribute('alt'); if (s) return clip(s, 160); }
    if (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type)) return clip(el.value || el.type, 160);
    if (/^(link|button|heading|tab|menuitem|option|listitem|cell|columnheader|label|legend|treeitem|switch|checkbox|radio|paragraph)$/.test(role) && el.tagName !== 'INPUT') { const s = textOf(el); if (s) return s; }
    const ti = el.getAttribute('title'); if (ti && ti.trim()) return clip(ti, 160);
    if (el.tagName === 'SVG' || el.tagName === 'svg') { const t = el.querySelector('title'); if (t) return clip(t.textContent, 160); }
    return '';
  };
  const hidden = el => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
    const cs = el.ownerDocument.defaultView.getComputedStyle(el);
    return cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse';
  };
  const attrsOf = (el, role) => {
    const out = [];
    if (role === 'link') { const h = el.getAttribute('href'); if (h) out.push('href="' + clip(h, 120) + '"'); }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      if (el.tagName === 'INPUT' && !/^(text|checkbox|radio|submit|button)$/.test(el.type)) out.push('type="' + el.type + '"');
      if (el.placeholder) out.push('placeholder="' + clip(el.placeholder, 80) + '"');
      if (el.tagName === 'SELECT') { const o = el.selectedOptions && el.selectedOptions[0]; if (o) out.push('value="' + clip(o.textContent, 80) + '"'); }
      else if (el.type === 'password') { if (el.value) out.push('value="••••"'); }
      else if (el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'file' && el.value) out.push('value="' + clip(el.value, 120) + '"');
      if (el.type === 'file') out.push(el.multiple ? 'multiple' : '', el.accept ? 'accept="' + el.accept + '"' : '');
      if (el.required) out.push('required');
    }
    if (el.isContentEditable && role === 'textbox' && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') { const v = textOf(el); if (v) out.push('value="' + clip(v, 120) + '"'); }
    if ('checked' in el && (el.type === 'checkbox' || el.type === 'radio')) out.push(el.checked ? 'checked' : 'unchecked');
    const ac = el.getAttribute('aria-checked'); if (ac) out.push('checked=' + ac);
    const ae = el.getAttribute('aria-expanded'); if (ae) out.push('expanded=' + ae);
    const as = el.getAttribute('aria-selected'); if (as === 'true') out.push('selected');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') out.push('disabled');
    if (role === 'heading') { const m = /^H(\d)$/.exec(el.tagName); out.push('level=' + (m ? m[1] : (el.getAttribute('aria-level') || '?'))); }
    if (role === 'img' && el.tagName === 'IMG' && el.src && !el.getAttribute('alt')) out.push('src="' + clip(el.src.split('?')[0], 80) + '"');
    if (role === 'iframe') out.push('src="' + clip(el.src, 100) + '"');
    return out.filter(Boolean);
  };
  const kids = el => {
    const out = [];
    if (el.shadowRoot) out.push(...el.shadowRoot.children);
    if (el.tagName === 'SLOT') out.push(...el.assignedElements());
    out.push(...el.children);
    return out;
  };
  // Document d'un iframe meme origine (sinon null)
  const frameDoc = f => { try { return f.contentDocument; } catch (e) { return null; } };

  // ---------- read / find : un seul parcours ----------
  const walk = (root, opts, visit) => {
    let count = 0;
    const rec = (el, depth, indent) => {
      if (++count > 40000) return;
      if (el.nodeType !== 1) return;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE' || tag === 'HEAD' || tag === 'META' || tag === 'LINK') return;
      const isFile = tag === 'INPUT' && el.type === 'file';
      if (!isFile && hidden(el)) return;
      if (tag === 'INPUT' && el.type === 'hidden') return;
      const role = roleOf(el);
      const inter = isInteractive(el, role);
      const keep = visit(el, role, inter, depth, indent);
      if (depth >= opts.depth) return;
      const next = keep ? indent + 1 : indent;
      if (tag === 'IFRAME' || tag === 'FRAME') { const d = frameDoc(el); if (d && d.body) rec(d.body, depth + 1, next); return; }
      for (const c of kids(el)) rec(c, depth + 1, next);
    };
    rec(root, 0, 0);
    return count;
  };

  if (op === 'read') {
    const filter = a.filter === 'interactive' ? 'interactive' : 'all';
    const depth = Math.max(1, Math.min(60, Number(a.depth) || 15));
    const max = Math.max(1000, Math.min(500000, Number(a.max_chars) || 50000));
    let root = document.body || document.documentElement;
    if (a.ref_id) { root = elOf(a.ref_id); if (!root) return { error: 'Repere ' + a.ref_id + ' introuvable (page changee ?) : relis la page avec read_page.' }; }
    const lines = [];
    walk(root, { depth }, (el, role, inter, d, indent) => {
      const name = nameOf(el, role);
      let show;
      if (filter === 'interactive') show = inter || (role === 'iframe');
      else {
        show = inter || role !== 'generic' && !/^(paragraph|row|cell|listitem|group|region|label|legend|article|separator)$/.test(role)
          || ((role === 'paragraph' || role === 'cell' || role === 'listitem' || role === 'label' || role === 'legend' || role === 'columnheader') && name)
          || (role === 'generic' && !el.children.length && textOf(el));
        if (role === 'generic' && !el.children.length && !inter) { const t = textOf(el); if (t) { lines.push('  '.repeat(indent) + '- text "' + t.replace(/"/g, '\\"') + '"'); return true; } }
      }
      if (!show) return false;
      const at = attrsOf(el, role);
      lines.push('  '.repeat(filter === 'interactive' ? 0 : indent) + '- ' + role + (name ? ' "' + name.replace(/"/g, '\\"') + '"' : '') + ' [' + refOf(el) + ']' + (at.length ? ' ' + at.join(' ') : ''));
      return true;
    });
    let out = lines.join('\n');
    const full = out.length;
    if (full > max) { const cut = out.lastIndexOf('\n', max); out = out.slice(0, cut > 0 ? cut : max) + '\n[… tronque : ' + full + ' caracteres au total. Augmente max_chars, ou utilise depth / ref_id pour viser une partie de la page.]'; }
    const vw = innerWidth, vh = innerHeight;
    return { text: 'Page : ' + document.title + '\nURL : ' + location.href + '\nFenetre : ' + vw + 'x' + vh + ' (defilement ' + Math.round(scrollX) + ',' + Math.round(scrollY) + ' sur ' + document.documentElement.scrollWidth + 'x' + document.documentElement.scrollHeight + ')\n\n' + (out || '(aucun element' + (filter === 'interactive' ? ' interactif' : '') + ')') };
  }

  if (op === 'find') {
    const q = norm(a.query).replace(/[^\p{L}\p{N}\s]/gu, ' ');
    const words = q.split(/\s+/).filter(w => w.length > 1 && !/^(the|a|an|of|on|in|to|for|and|or|le|la|les|un|une|des|du|de|et|ou|pour|sur|dans|avec|bouton|button|champ|field|element|lien|link|zone|box|page)$/.test(w));
    const ROLEW = { button: /\b(button|bouton|btn|cliquer|valider|submit|envoyer)\b/, link: /\b(link|lien|url)\b/, textbox: /\b(input|champ|field|text|texte|saisie|zone|box|email|mail|password|mot de passe)\b/,
      searchbox: /\b(search|recherche|chercher|rechercher)\b/, checkbox: /\b(checkbox|case|cocher)\b/, combobox: /\b(select|dropdown|liste|menu deroulant|combobox)\b/,
      heading: /\b(title|titre|heading|header)\b/, img: /\b(image|img|logo|icon|icone|photo)\b/, file: /\b(upload|fichier|file|televerser|joindre)\b/ };
    const SYN = { login: ['sign in', 'log in', 'connexion', 'se connecter', 'connect'], search: ['recherche', 'rechercher', 'chercher', 'find'], submit: ['envoyer', 'valider', 'send', 'ok'],
      close: ['fermer', 'x', 'dismiss'], next: ['suivant', 'continuer', 'continue'], cart: ['panier', 'basket'], menu: ['navigation', 'hamburger'] };
    const cands = [];
    walk(document.body || document.documentElement, { depth: 60 }, (el, role, inter) => {
      const name = nameOf(el, role);
      if (!inter && !name && role !== 'file') return false;
      if (!inter && role === 'generic') return false;
      const hay = norm([name, el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('title'), el.id, el.getAttribute('name'), typeof el.className === 'string' ? el.className : '', el.getAttribute('type'), el.getAttribute('alt'), role === 'link' ? el.getAttribute('href') : ''].filter(Boolean).join(' | '));
      const nn = norm(name);
      let sc = 0;
      if (q.trim() && nn && nn === q.trim()) sc += 12; else if (q.trim().length > 2 && nn.includes(q.trim())) sc += 7;
      for (const w of words) {
        const alts = [w, ...(SYN[w] || [])];
        if (alts.some(x => nn.includes(x))) sc += 3; else if (alts.some(x => hay.includes(x))) sc += 1.5;
      }
      for (const [r, re] of Object.entries(ROLEW)) if (re.test(q) && (role === r || (r === 'textbox' && role === 'searchbox'))) sc += 2.5;
      if (inter) sc += 0.3;
      if (sc > 0.5) cands.push({ el, role, name, sc });
      return true;
    });
    cands.sort((x, y) => y.sc - x.sc);
    const best = cands.filter(c => c.sc >= Math.max(1.5, (cands[0] ? cands[0].sc : 0) * 0.35));
    const top = best.slice(0, 20);
    if (!top.length) return { text: 'Aucun element ne correspond a « ' + a.query + ' ». Essaie read_page (filter: interactive) ou une capture.' };
    const lines = top.map(c => {
      const r = c.el.getBoundingClientRect();
      const vis = r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
      const at = attrsOf(c.el, c.role);
      return '- ' + c.role + (c.name ? ' "' + c.name.replace(/"/g, '\\"') + '"' : '') + ' [' + refOf(c.el) + ']' + (at.length ? ' ' + at.join(' ') : '') + (vis ? ' (visible, centre ' + Math.round(r.left + r.width / 2) + ',' + Math.round(r.top + r.height / 2) + ')' : ' (hors ecran)');
    });
    return { text: lines.join('\n') + (best.length > 20 ? '\n[' + best.length + ' correspondances : precise la demande pour en avoir moins]' : '') };
  }

  // Centre d'un element en coordonnees CSS de la fenetre principale (iframes meme origine comprises)
  const centerOf = el => {
    let r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    let w = el.ownerDocument.defaultView;
    while (w && w.frameElement) { const fr = w.frameElement.getBoundingClientRect(), cs = w.frameElement.ownerDocument.defaultView.getComputedStyle(w.frameElement); x += fr.left + parseFloat(cs.borderLeftWidth || 0) + parseFloat(cs.paddingLeft || 0); y += fr.top + parseFloat(cs.borderTopWidth || 0) + parseFloat(cs.paddingTop || 0); w = w.parent; }
    return { x: Math.round(x), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  if (op === 'point' || op === 'scrollTo') {
    const el = elOf(a.ref); if (!el) return { error: 'Repere ' + a.ref + ' introuvable (page changee ?) : relis la page avec read_page ou find.' };
    let r = el.getBoundingClientRect();
    const inView = r.top >= 0 && r.left >= 0 && r.bottom <= el.ownerDocument.defaultView.innerHeight && r.right <= el.ownerDocument.defaultView.innerWidth;
    if (op === 'scrollTo' || !inView) el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const c = centerOf(el);
    if (c.w === 0 && c.h === 0) return Object.assign(c, { warn: 'element sans taille (invisible ?)' });
    return c;
  }

  if (op === 'formInput') {
    const el = elOf(a.ref); if (!el) return { error: 'Repere ' + a.ref + ' introuvable : relis la page avec read_page ou find.' };
    const v = a.value;
    if (el.tagName === 'INPUT' && el.type === 'hidden') return { error: 'Champ cache : form_input ne les modifie pas.' };
    if (el.tagName === 'INPUT' && (el.type === 'password' || /one-time-code/i.test(el.getAttribute('autocomplete') || ''))) return { error: 'Refuse : champ mot de passe ou code a usage unique. Seul l\'utilisateur le saisit (il est prevenu) : attends qu\'il ait fini.' };
    const fire = (t) => el.dispatchEvent(new Event(t, { bubbles: true }));
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (el.tagName === 'SELECT') {
      const want = norm(String(v));
      const opt = [...el.options].find(o => o.value === String(v)) || [...el.options].find(o => norm(o.textContent.trim()) === want) || [...el.options].find(o => norm(o.textContent).includes(want));
      if (!opt) return { error: 'Option « ' + v + ' » absente. Options : ' + [...el.options].slice(0, 40).map(o => '"' + clip(o.textContent, 40) + '" (' + o.value + ')').join(', ') };
      el.value = opt.value; opt.selected = true; fire('input'); fire('change');
      return { text: 'Choisi « ' + clip(opt.textContent, 80) + ' » dans ' + a.ref };
    }
    if (el.type === 'checkbox' || el.type === 'radio' || el.getAttribute('role') === 'checkbox' || el.getAttribute('role') === 'switch') {
      const want = v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
      const cur = 'checked' in el && (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.getAttribute('aria-checked') === 'true';
      if (cur !== want) el.click();
      const now = 'checked' in el && (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.getAttribute('aria-checked') === 'true';
      return { text: (now ? 'Coche' : 'Decoche') + ' : ' + a.ref + (now !== want ? ' (⚠️ la page a refuse le changement)' : '') };
    }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      if (el.type === 'file') return { error: 'Champ fichier : utilise file_upload.' };
      el.focus();
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, String(v)); fire('input'); fire('change');
      return { text: 'Rempli ' + a.ref + ' : ' + (el.type === 'password' ? '••••' : clip(el.value, 200)) };
    }
    if (el.isContentEditable) {
      el.focus();
      const sel = el.ownerDocument.getSelection(); const rg = el.ownerDocument.createRange(); rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg);
      el.ownerDocument.execCommand('insertText', false, String(v));
      return { text: 'Rempli ' + a.ref + ' (zone modifiable) : ' + clip(el.innerText, 200) };
    }
    return { error: 'Element ' + a.ref + ' (' + el.tagName.toLowerCase() + ') : pas un champ de formulaire. Clique dessus (computer) ou tape au clavier.' };
  }

  if (op === 'text') {
    const pick = document.querySelector('article') || document.querySelector('main, [role=main]') || document.body;
    let t = pick ? pick.innerText : document.documentElement.innerText;
    if (pick !== document.body && document.body && t.length < 400) t = document.body.innerText;
    t = String(t || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const max = 100000, full = t.length;
    if (full > max) t = t.slice(0, max) + '\n[… tronque : ' + full + ' caracteres]';
    return { text: 'Titre : ' + document.title + '\nURL : ' + location.href + '\n\n' + (t || '(page sans texte)') };
  }

  // Fichiers envoyes par KloniDesk : [{ name, mime, b64 }]
  const mkFiles = list => (list || []).map(f => { const bin = atob(f.b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new File([u], f.name, { type: f.mime || 'application/octet-stream', lastModified: Date.now() }); });
  if (op === 'setFiles') {
    let el = elOf(a.ref); if (!el) return { error: 'Repere ' + a.ref + ' introuvable : relis la page avec read_page ou find.' };
    if (!(el.tagName === 'INPUT' && el.type === 'file')) { const inner = el.querySelector && el.querySelector('input[type=file]'); if (inner) el = inner; }
    const files = mkFiles(a.files), dt = new DataTransfer();
    files.forEach(f => dt.items.add(f));
    if (el.tagName === 'INPUT' && el.type === 'file') {
      el.files = dt.files;
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      return { text: files.length + ' fichier(s) mis dans ' + a.ref + ' : ' + files.map(f => f.name + ' (' + f.size + ' o)').join(', ') };
    }
    for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
    return { text: files.length + ' fichier(s) deposes sur ' + a.ref + ' (glisser-deposer)' };
  }
  if (op === 'dropFiles') {
    const el = document.elementFromPoint(a.x, a.y); if (!el) return { error: 'Rien a ce point (' + a.x + ',' + a.y + ')' };
    const files = mkFiles(a.files), dt = new DataTransfer();
    files.forEach(f => dt.items.add(f));
    const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: a.x, clientY: a.y };
    for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, o));
    return { text: files.length + ' fichier(s) deposes sur ' + el.tagName.toLowerCase() + ' en ' + a.x + ',' + a.y };
  }
  // Clic par evenements de PAGE (non « de confiance ») : seulement pour mesurer / en dernier recours
  if (op === 'jsClick') {
    const el = document.elementFromPoint(a.x, a.y); if (!el) return { error: 'Rien a ce point (' + a.x + ',' + a.y + ')' };
    const o = { bubbles: true, cancelable: true, composed: true, clientX: a.x, clientY: a.y, button: a.button || 0, view: window };
    for (let i = 1; i <= (a.count || 1); i++) {
      el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new MouseEvent('mousedown', Object.assign({ detail: i }, o)));
      if (i === 1 && el.focus) el.focus();
      el.dispatchEvent(new PointerEvent('pointerup', o)); el.dispatchEvent(new MouseEvent('mouseup', Object.assign({ detail: i }, o)));
      el.dispatchEvent(new MouseEvent(a.button === 2 ? 'contextmenu' : 'click', Object.assign({ detail: i }, o)));
      if (i === 2) el.dispatchEvent(new MouseEvent('dblclick', Object.assign({ detail: 2 }, o)));
    }
    return { text: 'clic page sur ' + el.tagName.toLowerCase() };
  }
  // Survol de secours : Chrome ne met a jour le survol (mouseover, :hover) que pour l'onglet AFFICHE ; l'onglet d'une session dans la
  // fenetre de l'utilisateur est en arriere-plan (mesure 06/12 : le survol CDP n'y declenche rien). Evenements de page, chaine d'ancetres.
  if (op === 'hover') {
    const el = document.elementFromPoint(a.x, a.y); if (!el) return { text: 'rien a ce point' };
    const o = { bubbles: true, cancelable: true, composed: true, clientX: a.x, clientY: a.y, view: window };
    const prev = K.hov && K.hov.deref && K.hov.deref();
    const chain = n => { const c = []; for (let x = n; x; x = x.parentElement) c.push(x); return c; };
    const now = chain(el), before = prev && prev.isConnected ? chain(prev) : [];
    if (prev && prev !== el && prev.isConnected) { prev.dispatchEvent(new PointerEvent('pointerout', o)); prev.dispatchEvent(new MouseEvent('mouseout', o)); for (const x of before) if (!now.includes(x)) { x.dispatchEvent(new PointerEvent('pointerleave', Object.assign({}, o, { bubbles: false }))); x.dispatchEvent(new MouseEvent('mouseleave', Object.assign({}, o, { bubbles: false }))); } }
    if (prev !== el) { el.dispatchEvent(new PointerEvent('pointerover', o)); el.dispatchEvent(new MouseEvent('mouseover', o)); for (const x of now.slice().reverse()) if (!before.includes(x)) { x.dispatchEvent(new PointerEvent('pointerenter', Object.assign({}, o, { bubbles: false }))); x.dispatchEvent(new MouseEvent('mouseenter', Object.assign({}, o, { bubbles: false }))); } }
    el.dispatchEvent(new PointerEvent('pointermove', o)); el.dispatchEvent(new MouseEvent('mousemove', o));
    K.hov = new WeakRef(el);
    return { text: el.tagName.toLowerCase() };
  }
  if (op === 'loginCheck') {
    const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const pw = [...document.querySelectorAll('input[type=password]')].some(vis);
    const otp = [...document.querySelectorAll('input[autocomplete=one-time-code], input[name*=otp i], input[id*=otp i], input[name*=code i][inputmode=numeric], input[maxlength="1"][inputmode=numeric]')].some(vis);
    return { password: pw, otp, host: location.hostname };
  }
  if (op === 'info') return { url: location.href, title: document.title, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, sx: scrollX, sy: scrollY };
  return { error: 'op inconnue ' + op };
}
