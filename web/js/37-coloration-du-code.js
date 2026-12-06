'use strict';
// ---------- Coloration du code dans les actions (18/11) : commandes Bash, resultats, Edit / Write ----------
// Petit moteur maison (aucun paquet) : commentaires, chaines, nombres, variables, mots-cles, appels de fonction.
// La langue vient du fichier lu ou cite dans la commande ; sans langue reconnue, le texte reste tel quel (journaux, sorties).
const HL_KW = {
  php: 'if else elseif foreach for while do switch case break continue return function fn class new public private protected static const try catch finally throw use namespace require require_once include include_once echo isset empty array null true false and or as instanceof match',
  js: 'if else for while do switch case break continue return function const let var class new try catch finally throw await async import export from of in typeof instanceof null undefined true false this yield default',
  py: 'if elif else for while break continue return def class import from as try except finally raise with lambda None True False and or not in is pass yield global async await',
  sh: 'if then else elif fi for while do done case esac in function return local export echo cd source set exit',
  sql: 'select from where and or not in is null insert into values update set delete join left right inner outer on group by order having limit as distinct count sum max min case when then else end create table alter index desc asc union like between',
  kt: 'fun val var if else when for while do return class object interface private public internal override suspend import package null true false is in as try catch finally throw data sealed companion',
  css: '',
};
HL_KW.ts = HL_KW.js; HL_KW.kts = HL_KW.kt;
const HL_EXT = { php: 'php', js: 'js', mjs: 'js', cjs: 'js', ts: 'ts', py: 'py', sh: 'sh', bash: 'sh', sql: 'sql', kt: 'kt', kts: 'kt', css: 'css', html: 'html', htm: 'html', ps1: 'sh' };
function hlLangOf(name, inp) {
  inp = inp || {};
  const f = String(inp.file_path || inp.path || inp.notebook_path || '');
  let m = f.match(/\.([a-z0-9]+)$/i); if (m && HL_EXT[m[1].toLowerCase()]) return HL_EXT[m[1].toLowerCase()];
  if (inp.command) { const all = String(inp.command).match(/[\w./-]+\.(php|js|mjs|cjs|ts|py|sh|sql|kt|kts|css|html?)\b/gi); if (all) { const e = all[all.length - 1].split('.').pop().toLowerCase(); return HL_EXT[e]; } }
  return '';
}
function hl(code, lang) {
  if (!lang || code.length > 200000) return esc(code);
  if (lang === 'html') return esc(code).replace(/(&lt;\/?)([\w-]+)/g, '$1<span class="hk">$2</span>').replace(/([\w-]+)=(&quot;[^&]*&quot;)/g, '<span class="hv">$1</span>=<span class="hs">$2</span>');
  const cm = lang === 'py' || lang === 'sh' ? '#[^\\n]*' : lang === 'sql' ? '--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/' : lang === 'php' ? '\\/\\/[^\\n]*|#[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/';
  const kw = HL_KW[lang] ? HL_KW[lang].split(' ') : [];
  const re = new RegExp('(' + cm + ')|("(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\'|`(?:[^`\\\\]|\\\\.)*`)|(\\$\\{?[A-Za-z_]\\w*\\}?)|(\\b\\d+(?:\\.\\d+)?\\b)|(\\b[A-Za-z_]\\w*\\b)(?=\\s*\\()|(\\b[A-Za-z_]\\w*\\b)', 'g');
  let out = '', last = 0, mm;
  while ((mm = re.exec(code))) {
    out += esc(code.slice(last, mm.index)); last = re.lastIndex;
    const t = esc(mm[0]);
    if (mm[1]) out += '<span class="hc">' + t + '</span>';
    else if (mm[2]) out += '<span class="hs">' + t + '</span>';
    else if (mm[3]) out += '<span class="hv">' + t + '</span>';
    else if (mm[4]) out += '<span class="hn">' + t + '</span>';
    else if (mm[5]) out += (kw.includes(mm[5].toLowerCase()) ? '<span class="hk">' : '<span class="hf">') + t + '</span>';
    else out += kw.includes(mm[6].toLowerCase()) && (lang !== 'sql' || mm[6] === mm[6].toUpperCase() || true) ? '<span class="hk">' + t + '</span>' : t;
    if (mm[0] === '') re.lastIndex++;
  }
  return out + esc(code.slice(last));
}

// Refus du classificateur de Claude Code (mode auto) : carte visible sous l'action + « Autoriser et reprendre » (18/11)
function classifierCard(t, toolUseId, txt) {
  if (t.denyCard) return;
  const why = (txt.match(/Reason:\s*\[?([^\].]+)\]?/) || [])[1] || 'action jugee risquee';
  let top = t.e; while (top.parentNode && top.parentNode !== conv) top = top.parentNode;
  const c = el('div', 'clsdeny');
  c.innerHTML = '<span class="ci">🛡</span><div class="ct"><b>Refuse par le classificateur de Claude Code</b><small>' + esc(why.trim()) + ' — ' + esc(toolSummary(t.name, t.input).slice(0, 140)) + '</small></div><button class="cy">Autoriser et reprendre</button>';
  c.querySelector('.cy').onclick = async () => {
    const btn = c.querySelector('.cy'); btn.disabled = true; btn.textContent = '…';
    const r = await api('/api/allow-retry', { id: cur, toolUseId });
    if (r && r.ok) { btn.textContent = 'Autorise · Claude reprend'; c.classList.add('done'); } else { btn.disabled = false; btn.textContent = 'Autoriser et reprendre'; toast('Echec : ' + ((r && r.error) || '?')); }
  };
  t.denyCard = c;
  if (st.replaying) { c.querySelector('.cy').remove(); c.classList.add('old'); } // vieille conversation : on montre le refus, sans bouton
  stick(() => { if (top.parentNode === conv) conv.insertBefore(c, top.nextSibling); else conv.appendChild(c); });
}
