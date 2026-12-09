'use strict';
// ---------- Langue de l'interface (25/11/2026, version publique : « en plusieurs langues ») ----------
// Les textes du code sont en FRANCAIS. Une langue = web/i18n/<code>.json : { "texte francais": "traduction" }, un nombre s'ecrit {n}
// dans la cle (« {n} fichiers »). Ce fichier traduit ce qui s'AFFICHE : textes, infobulles, textes d'attente, libelles accessibles,
// au chargement puis a chaque changement de la page. Un texte sans traduction reste en francais (rien ne casse).
// ⛔ Jamais dans le contenu d'une conversation (messages, code, sorties d'outils, titres de sessions, noms de fichiers) : seulement l'habillage.
// Choix : Parametres > Langue de l'interface. Depart : reglage du serveur (uiLang), sinon la langue du navigateur, sinon l'anglais.
const KLONI_LANGS = {
  fr: 'Français',
  en: 'English',
  he: 'עברית',
  es: 'Español',
  de: 'Deutsch',
  it: 'Italiano',
  pt: 'Português',
  nl: 'Nederlands',
  ru: 'Русский',
  ar: 'العربية',
  zh: '中文',
  ja: '日本語',
  ko: '한국어',
  tr: 'Türkçe',
};
const KLONI_LANG_FLAGS = {
  fr: '🇫🇷', en: '🇬🇧', he: '🇮🇱', es: '🇪🇸', de: '🇩🇪', it: '🇮🇹', pt: '🇧🇷',
  nl: '🇳🇱', ru: '🇷🇺', ar: '🇸🇦', zh: '🇨🇳', ja: '🇯🇵', ko: '🇰🇷', tr: '🇹🇷',
};
const KLONI_RTL = ['he', 'ar', 'fa'];
const kloniI18n = (() => {
  const SKIP = '.msg-ai, .msg-user, pre, code, textarea, input, script, style, .tt, .fn, .ou, .iask, .bq, .tool .b, [data-noi18n], #scview, iframe';
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  let dict = null, keysByLen = [], lang = 'fr';
  const want = (() => {
    let v = ''; try { v = localStorage.getItem('kloni.uilang') || ''; } catch (e) { /* stockage ferme */ }
    if (!v || v === 'auto') v = (document.documentElement.dataset.uilang || 'auto');
    if (v === 'auto') v = (navigator.language || 'en').slice(0, 2).toLowerCase();
    return KLONI_LANGS[v] ? v : 'en';
  })();
  function one(src) {
    const lead = /^\s*/.exec(src)[0], tail = /\s*$/.exec(src)[0], core = src.slice(lead.length, src.length - tail.length);
    if (core.length < 2 || !/[A-Za-zÀ-ÿ]/.test(core)) return null;
    const nums = []; const key = core.replace(/\s+/g, ' ').replace(/\d+/g, m => { nums.push(m); return '{n}'; });
    let out = dict[key];
    if (out === undefined) { // morceau fixe en tete d'un texte compose (« Modèle : » + nom) : la plus longue cle qui commence le texte
      for (const k of keysByLen) { if (k.length < 6) break; if (key.length > k.length && key.startsWith(k) && !/[A-Za-zÀ-ÿ]/.test(key[k.length])) { out = dict[k] + key.slice(k.length); break; } }
    }
    if (out === undefined) return null;
    let i = 0; out = out.replace(/\{n\}/g, () => nums[i++] !== undefined ? nums[i - 1] : '');
    return lead + out + tail;
  }
  const skipped = el => !!(el && el.closest && el.closest(SKIP));
  function node(n) {
    if (n.nodeType === 3) { if (!skipped(n.parentElement)) { const t = one(n.nodeValue); if (t !== null && t !== n.nodeValue) n.nodeValue = t; } return; }
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(n.tagName)) return;
    const inSkip = skipped(n);
    for (const a of ATTRS) { const v = n.getAttribute && n.getAttribute(a); if (v && !(inSkip && a !== 'title' && a !== 'placeholder')) { const t = one(v); if (t !== null && t !== v) n.setAttribute(a, t); } }
    if (inSkip && !n.matches('textarea, input')) return;
    for (const c of n.childNodes) node(c);
  }
  async function start() {
    lang = want; document.documentElement.lang = lang;
    if (lang === 'fr') return;
    try { const r = await fetch('/web/i18n/' + lang + '.json?v=' + (window.PAGE_VER || '')); if (!r.ok) return; dict = await r.json(); } catch (e) { return; }
    keysByLen = Object.keys(dict).sort((a, b) => b.length - a.length);
    if (KLONI_RTL.includes(lang)) document.documentElement.dataset.rtlui = '1'; // la disposition reste la meme ; les textes traduits suivent leur sens
    node(document.body);
    new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') node(m.target); else if (m.type === 'attributes') node(m.target); else for (const a of m.addedNodes) node(a); } })
      .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  return { start, get lang() { return lang; }, want, langs: KLONI_LANGS, flags: KLONI_LANG_FLAGS, t: s => (dict && one(String(s))) || s,
    set(l) { try { localStorage.setItem('kloni.uilang', l); } catch (e) { /* tant pis */ } location.reload(); } };
})();
kloniI18n.start();
// Parametres : « Langue de l'interface », place dans #set-lang-slot (ou au-dessus de la 1re ligne)
addEventListener('DOMContentLoaded', () => {
  const st = document.querySelector('#settings');
  const slot = st && st.querySelector('#set-lang-slot');
  const row0 = st && st.querySelector('.row');
  if (!slot && !row0) return;
  const cur = (() => { try { return localStorage.getItem('kloni.uilang') || 'auto'; } catch (e) { return 'auto'; } })();
  const row = document.createElement('div'); row.className = 'row';
  row.innerHTML = '<span>Langue de l\'interface<small>Menus, boutons, messages (la conversation n\'est pas traduite)</small></span><select class="lang-select" data-noi18n aria-label="Langue de l\'interface"></select>';
  const sel = row.lastChild;
  const opt0 = document.createElement('option'); opt0.value = 'auto'; opt0.textContent = '🌐 Auto'; if (cur === 'auto') opt0.selected = true; sel.appendChild(opt0);
  for (const [k, n] of Object.entries(KLONI_LANGS)) {
    const o = document.createElement('option'); o.value = k; o.textContent = (KLONI_LANG_FLAGS[k] ? KLONI_LANG_FLAGS[k] + ' ' : '') + n;
    if (k === cur) o.selected = true;
    sel.appendChild(o);
  }
  sel.onchange = () => kloniI18n.set(sel.value);
  if (slot) slot.replaceWith(row);
  else row0.parentNode.insertBefore(row, row0);
});
