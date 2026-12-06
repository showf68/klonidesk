'use strict';
// ---------- Resultat JSON : affichage « Joli » (indente, colore) par defaut, bascule « Brut » ----------
let jsonPretty = true;
try { jsonPretty = localStorage.getItem('kloni.json') !== 'raw'; } catch (e) { /* defaut */ }
function jsonHtml(v, ind) {
  const pad = '  '.repeat(ind + 1), end = '  '.repeat(ind);
  if (v === null) return '<span class="jn">null</span>';
  // texte multi-ligne (corps de mail...) : vrais retours a la ligne, lisible
  if (typeof v === 'string') return '<span class="js">' + esc(JSON.stringify(v)).replace(/(\\r)?\\n/g, '\n' + pad) + '</span>';
  if (typeof v === 'number') return '<span class="jd">' + v + '</span>';
  if (typeof v === 'boolean') return '<span class="jb">' + v + '</span>';
  if (Array.isArray(v)) return v.length ? '[\n' + v.map(x => pad + jsonHtml(x, ind + 1)).join(',\n') + '\n' + end + ']' : '[]';
  const k = Object.keys(v);
  return k.length ? '{\n' + k.map(x => pad + '<span class="jk">' + esc(JSON.stringify(x)) + '</span>: ' + jsonHtml(v[x], ind + 1)).join(',\n') + '\n' + end + '}' : '{}';
}
function jsonView(out, txt) {
  const s = (txt || '').trim();
  if (!/^[\[{]/.test(s) || s.length > 2e6) return;
  let v; try { v = JSON.parse(s); } catch (e) { return; }
  const pre = out.querySelector('pre'), raw = pre.innerHTML;
  let pretty = jsonHtml(v, 0);
  if (pretty.length > 400000) pretty = pretty.slice(0, 400000) + '\n[...]';
  const sw = el('span', 'jsw', '<button type="button" data-m="pretty">Joli</button><button type="button" data-m="raw">Brut</button>');
  const show = m => { pre.innerHTML = m === 'raw' ? raw : pretty; pre.classList.toggle('json', m !== 'raw'); sw.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); };
  sw.onclick = e => { const m = e.target.dataset && e.target.dataset.m; if (!m) return; e.stopPropagation(); jsonPretty = m === 'pretty'; try { localStorage.setItem('kloni.json', m); } catch (er) { /* rien */ } show(m); };
  out.querySelector('.lbl').appendChild(sw);
  show(jsonPretty ? 'pretty' : 'raw');
}
