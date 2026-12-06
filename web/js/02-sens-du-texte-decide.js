'use strict';
// ---------- Sens du texte : decide par la MAJORITE des lettres, pas par la premiere ----------
// (dir="auto" mettait tout un paragraphe francais en droite-a-gauche des que le 1er mot etait hebreu)
function dirOf(t) {
  t = String(t).replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
  const he = (t.match(/[\u0590-\u05FF]/g) || []).length;
  const la = (t.match(/[A-Za-z\u00C0-\u024F]/g) || []).length;
  return he > la ? 'rtl' : 'ltr';
}
// Chaque passage hebreu dans un texte francais est isole : la ponctuation autour ne saute plus.
function isolate(html) {
  return html.split(/(<[^>]+>)/).map(part => part.startsWith('<') ? part
    : part.replace(/[\u0590-\u05FF](?:[\u0590-\u05FF0-9\s\u05F3\u05F4\-,.:?!()]|&quot;|&#39;)*[\u0590-\u05FF]|[\u0590-\u05FF]/g, m => '<bdi dir="rtl">' + m + '</bdi>')).join('');
}
function withDir(tag, inner, extra) { return '<' + tag + ' dir="' + dirOf(inner) + '"' + (extra || '') + '>' + inner + '</' + tag + '>'; }
// Tout element encore en dir="auto" (= 1re lettre : un paragraphe francais qui commence par un mot hebreu partait a droite,
// 18/11) prend le sens de la MAJORITE de ses lettres ; la saisie aussi, a chaque frappe.
function fixAutoDirs(root) {
  for (const e of (root || document).querySelectorAll('[dir="auto"]:not(textarea):not(input)')) { const t = e.textContent; if (t.trim()) e.dir = dirOf(t); }
}
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches && n.matches('[dir="auto"]:not(textarea):not(input)')) { if (n.textContent.trim()) n.dir = dirOf(n.textContent); } else if (n.querySelector && n.querySelector('[dir="auto"]')) fixAutoDirs(n); } })
  .observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener('input', e => { const t = e.target; if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type === 'text')) && (t.getAttribute('dir') === 'auto' || t.dataset.autodir)) { t.dataset.autodir = '1'; t.dir = t.value.trim() ? dirOf(t.value) : 'auto'; } }, true);
