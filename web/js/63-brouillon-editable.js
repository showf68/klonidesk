'use strict';
// ---------- Brouillon editable (03/12/2026, l’auteur : « un message a valider que je peux EDITER, avec un bouton pour t'envoyer ma version, et te redire des choses ») ----------
// Claude ecrit un bloc ```draft (lignes facultatives `à: …` `objet: …`, puis le texte integral) : la page l'affiche en CARTE :
// texte modifiable, [Envoyer cette version] (Claude envoie EXACTEMENT ce texte), [Demander une modification] (il reecrit selon ta consigne), [Copier].
// Les retouches survivent aux redessins de la conversation (draftEdits, cle = texte d'origine).
const draftEdits = new Map(), draftSent = new Set(), draftEditing = new Set(); // draftEditing : brouillons passes en mode EDITION (05/12 : lecture par defaut)
const DRAFT_META = /^(à|a|to|pour|objet|sujet|canal|titre|de|from|cc)\s*:\s*(.*)$/i;
function draftSplit(txt) {
  const lines = String(txt).replace(/\r/g, '').split('\n'), meta = []; let i = 0;
  while (i < lines.length && DRAFT_META.test(lines[i])) { const m = lines[i].match(DRAFT_META); meta.push([m[1], m[2]]); i++; }
  while (i < lines.length && !lines[i].trim() && meta.length) i++;
  return { meta, body: lines.slice(i).join('\n').replace(/\s+$/, '') };
}
const draftFull = (meta, body) => (meta.length ? meta.map(([k, v]) => k + ' : ' + v).join('\n') + '\n\n' : '') + body;
function draftGrow(t) { t.style.height = 'auto'; t.style.height = Math.min(520, t.scrollHeight + 4) + 'px'; }
async function draftSendToClaude(text) {
  const prev = input.value; input.value = text; autosize();
  await sendMsg();
  if (prev) { input.value = prev; draftDirty = true; autosize(); }
}
function liveDrafts(root) {
  for (const code of root.querySelectorAll('pre code.language-draft, pre code.lang-draft, pre.lang-draft')) {
    const pre = code.closest('pre') || code; if (pre.dataset.draft) continue; pre.dataset.draft = '1';
    const orig = (pre.querySelector('code') || pre).textContent, { meta, body } = draftSplit(orig), key = orig;
    const edit = pre.dataset.kind === 'edit'; // texte quelconque converti par le crayon (pas un message a envoyer a un tiers)
    const card = el('div', 'kdraft' + (edit ? ' kdedit' : '')); card.dataset.k = String(key.length) + ':' + key.slice(0, 40);
    const sent = draftSent.has(key);
    card.innerHTML = '<div class="kdh"><span class="kdi">' + (edit ? '✎' : '✉') + '</span><b>' + (edit ? 'Texte à modifier' : 'Brouillon à valider') + '</b><small>' + (edit ? 'modifie-le puis renvoie-le à la discussion' : 'ton texte part tel quel') + '</small><button type="button" class="kd-mode" aria-pressed="false" title="Passer en mode édition / revenir en lecture"></button></div>'
      + (meta.length ? '<div class="kdm">' + meta.map(([k, v]) => '<span><em>' + esc(k) + '</em> ' + esc(v) + '</span>').join('') + '</div>' : '')
      + '<div class="kdv" dir="auto"></div><textarea class="kdt" spellcheck="true" dir="auto" aria-label="Texte du brouillon"></textarea>'
      + '<div class="kdf"><button type="button" class="kd-go">' + (edit ? 'Renvoyer à la discussion' : 'Envoyer cette version') + '</button><button type="button" class="kd-chg">' + (edit ? 'Ajouter une consigne' : 'Demander une modification') + '</button><button type="button" class="kd-cp" title="Copier le texte">Copier</button><button type="button" class="kd-cancel" title="' + (edit ? 'Fermer l’édition et retrouver le texte d’origine' : 'Remettre le texte d’origine') + '">Annuler l’édition</button><span class="kds"></span></div>'
      + '<div class="kdr"><input class="kdri" placeholder="Dis-moi ce qu’il faut changer…" dir="auto"><button type="button" class="kd-rq">Envoyer la demande</button></div>';
    const ta = card.querySelector('.kdt'); ta.value = draftEdits.has(key) ? draftEdits.get(key) : body;
    // 05/12 (l’auteur) : LECTURE par defaut (texte propre, pas de champ) ; bouton « Modifier » <-> « Lecture ». Le crayon (texte converti) ouvre directement en edition.
    const view = card.querySelector('.kdv'), modeB = card.querySelector('.kd-mode');
    const setMode = editing => {
      card.classList.toggle('reading', !editing); if (editing) draftEditing.add(key); else draftEditing.delete(key);
      modeB.innerHTML = editing ? '<i>✓</i> Lecture' : '<i>✎</i> Modifier'; modeB.setAttribute('aria-pressed', editing ? 'true' : 'false');
      view.textContent = ta.value;
      if (editing) { draftGrow(ta); requestAnimationFrame(() => { draftGrow(ta); ta.focus(); }); }
    };
    modeB.onclick = () => setMode(card.classList.contains('reading'));
    view.ondblclick = () => { if (!card.classList.contains('sent')) setMode(true); }; // double-clic sur le texte = modifier
    const st = card.querySelector('.kds'), refresh = () => { const ed = ta.value !== body; card.classList.toggle('edited', ed); st.textContent = sent || card.classList.contains('sent') ? 'Envoyé à Claude ✓' : ed ? 'modifié par toi' : ''; };
    ta.addEventListener('input', () => { draftEdits.set(key, ta.value); draftGrow(ta); refresh(); });
    // Annuler l'edition : texte converti par le crayon = la citation d'origine revient ; brouillon `draft` = texte d'origine remis
    card.querySelector('.kd-cancel').onclick = () => {
      draftEdits.delete(key);
      if (edit && pre._orig) { draftOpen.delete(key); card.replaceWith(pre._orig); return; }
      ta.value = body; view.textContent = body; draftGrow(ta); card.classList.remove('asking'); refresh(); toast('Texte d’origine remis');
    };
    card.querySelector('.kd-cp').onclick = () => navigator.clipboard.writeText(draftFull(meta, ta.value)).then(() => toast('Brouillon copié'));
    const lock = () => { setMode(false); card.classList.add('sent'); draftSent.add(key); card.querySelectorAll('button, textarea, input').forEach(x => { x.disabled = true; }); refresh(); };
    card.querySelector('.kd-go').onclick = async () => {
      if (!ta.value.trim()) return toast('Le brouillon est vide');
      lock();
      if (edit) { const c = card.querySelector('.kdri').value.trim(); return draftSendToClaude('✏️ Voici ma version MODIFIÉE du texte, à utiliser à la place de la tienne' + (c ? ' (' + c + ')' : '') + ' :\n\n```draft\n' + draftFull(meta, ta.value) + '\n```'); }
      await draftSendToClaude('✅ GO : voici la version FINALE du brouillon, peut-être retouchée par moi. Envoie-la EXACTEMENT telle quelle (aucun mot changé), puis dis-moi le résultat :\n\n```draft\n' + draftFull(meta, ta.value) + '\n```');
    };
    card.querySelector('.kd-chg').onclick = () => { card.classList.toggle('asking'); const i = card.querySelector('.kdri'); if (card.classList.contains('asking')) i.focus(); };
    const ask = async () => {
      const i = card.querySelector('.kdri'), v = i.value.trim(); if (!v) return;
      card.classList.remove('asking'); i.value = '';
      await draftSendToClaude('Modifie ce brouillon : ' + v + '\n\nVersion actuelle (avec mes retouches éventuelles) :\n\n```draft\n' + draftFull(meta, ta.value) + '\n```\n\nRemontre-moi la nouvelle version complète, sans l’envoyer.');
    };
    card.querySelector('.kd-rq').onclick = ask; card.querySelector('.kdri').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ask(); } });
    setMode(edit || draftEditing.has(key));
    if (sent) lock();
    pre.replaceWith(card); draftGrow(ta); refresh();
    requestAnimationFrame(() => draftGrow(ta));
  }
}
{ const prev = richLinks; richLinks = function (root) { prev(root); liveDrafts(root); }; } // eslint-disable-line no-func-assign

// ---------- Crayon sur chaque texte « a copier » (citation avec bouton Copier) ----------
// 03/12 (l’auteur : « des qu'il y a un texte a copier, un crayon pour l'editer puis le renvoyer a la discussion ») : la citation devient la carte modifiable ci-dessus.
// Les citations deja converties le restent apres un redessin de la conversation (draftOpen, cle = texte).
const draftOpen = new Set();
const bqText = bq => ((bq.querySelector('.bq') || bq).innerText || '').replace(/\n{3,}/g, '\n\n').trim();
function draftFromText(text) { const pre = document.createElement('pre'), c = document.createElement('code'); pre.className = 'lang-draft'; pre.dataset.kind = 'edit'; c.className = 'language-draft'; c.textContent = text; pre.appendChild(c); return pre; }
function editQuotes(root) {
  for (const bq of root.querySelectorAll('blockquote')) {
    if (bq.dataset.ed || bq.closest('.kdraft')) continue; bq.dataset.ed = '1';
    const txt = bqText(bq); if (txt.length < 20) continue;
    const open = () => { draftOpen.add(txt); const pre = draftFromText(txt), par = bq.parentNode; pre._orig = bq; bq.replaceWith(pre); liveDrafts(par); };
    if (draftOpen.has(txt)) { open(); continue; }
    const b = el('button', 'editb', '✎ Modifier'); b.type = 'button'; b.title = 'Modifier ce texte, puis le renvoyer à la discussion'; b.onclick = e => { e.stopPropagation(); open(); };
    bq.appendChild(b);
  }
}
{ const prev = richLinks; richLinks = function (root) { prev(root); editQuotes(root); }; } // eslint-disable-line no-func-assign
