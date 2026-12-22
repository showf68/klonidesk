'use strict';
// ---------- Longs textes : colle replie dans la saisie, message replie dans la conversation ----------
const PASTE_FOLD = 600, MSG_FOLD = 500;
const pastes = new Map(); // etiquette visible -> texte entier
const fmtN = n => n.toLocaleString('fr-FR');
// Pastille (19/11, l’auteur : « les crochets c'est affreux, 12 car. du debut puis + x car. ») :
// 📋 LRI FSI <12 premiers car.…> PDI +N car. PDI (📋 d'abord : un LRI en tete restait colle a la ligne d'avant au retour a la ligne, trait parasite). Isolants bidi INVISIBLES : pastille toujours de gauche a droite,
// l'apercu hebreu isole dedans (avec FSI seul, « +N car. » passait a gauche) ; ils delimitent la pastille (jamais tapes).
const P_OPEN = '\u{1F4CB}\u00a0\u2066\u2068', P_CLOSE = '\u2069';
const P_SRC = '\u{1F4CB}\u00a0\u2066\u2068[^\u2066-\u2069\n]*\u2069\u00a0\\+[^\u2066-\u2069\n]*\u2069';
function pasteTag(txt) {
  const flat = txt.replace(/[\u2066-\u2069\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
  const head = Array.from(flat).slice(0, 12).join('').trim();
  let tag = P_OPEN + head.replace(/ /g, '\u00a0') + '…\u2069\u00a0+' + fmtN(Math.max(0, txt.length - head.length)) + '\u00a0car.' + P_CLOSE;
  while (pastes.has(tag) && pastes.get(tag) !== txt) tag = tag.slice(0, -1) + '·' + P_CLOSE; // deux collages qui se ressemblent
  return tag;
}
function pasteRanges(v) { const r = [], re = new RegExp(P_SRC, 'gu'); let m; while ((m = re.exec(v))) r.push([m.index, m.index + m[0].length]); return r; }
// Le texte entier des pastilles survit au rechargement (avant : brouillon recharge = pastille vide envoyee telle quelle)
try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem('kloni.pastes') || '{}'))) pastes.set(k, v); } catch (e) { /* illisible */ }
function storePastes(prune) {
  if (prune) { const live = Object.values(drafts).concat(input.value).join('\n'); for (const k of [...pastes.keys()]) if (!live.includes(k)) pastes.delete(k); }
  try { localStorage.setItem('kloni.pastes', JSON.stringify(Object.fromEntries(pastes))); } catch (e) { /* stockage plein */ }
}
addEventListener('storage', e => { if (e.key !== 'kloni.pastes') return; try { for (const [k, v] of Object.entries(JSON.parse(e.newValue || '{}'))) pastes.set(k, v); } catch (x) { /* illisible */ } });
// Affichage : un calque identique sous la saisie dessine le texte, la pastille en couleur ; la saisie devient
// transparente (curseur visible) SEULEMENT quand elle contient une pastille. Avec pastille : toujours alignee a gauche.
const pWrap = el('div', 'inwrap'), pMir = el('div', 'inmirror');
input.parentNode.insertBefore(pWrap, input); pWrap.append(pMir, input);
function pRefresh() {
  const v = input.value, has = v.includes('\u{1F4CB}\u00a0\u2066') && pasteRanges(v).length > 0;
  input.classList.toggle('haschip', has); pWrap.classList.toggle('on', has);
  if (!has) { if (pMir.firstChild) pMir.textContent = ''; return; }
  input.dir = 'ltr';
  const cs = getComputedStyle(input);
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'wordSpacing', 'lineHeight', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'tabSize']) pMir.style[k] = cs[k];
  pMir.style.width = input.clientWidth + 'px'; pMir.style.height = input.clientHeight + 'px';
  pMir.innerHTML = v.split(new RegExp('(' + P_SRC + ')', 'u')).map((x, i) => i % 2 ? '<span class="pchip">' + esc(x) + '</span>' : esc(x)).join('') + ' ';
  pMir.scrollTop = input.scrollTop;
}
input.addEventListener('input', pRefresh); // apres le sens du texte (02, en capture) : la pastille impose la gauche
input.addEventListener('scroll', () => { pMir.scrollTop = input.scrollTop; });
new ResizeObserver(pRefresh).observe(input);
{ // value= par le code (brouillon d'une autre session, remise apres echec...) : pas d'evenement input
  const d = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  Object.defineProperty(input, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); queueMicrotask(pRefresh); } });
}
// La pastille est UN bloc : Retour arriere / Suppr l'effacent d'un coup (annulable par Ctrl+Z), le curseur saute par-dessus
input.addEventListener('keydown', e => {
  if ((e.key !== 'Backspace' && e.key !== 'Delete') || e.isComposing) return;
  const rs = pasteRanges(input.value); if (!rs.length) return;
  const s = input.selectionStart, en = input.selectionEnd; let a = s, b = en;
  if (s === en) {
    const hit = rs.find(([x, y]) => e.key === 'Backspace' ? s > x && s <= y : s >= x && s < y);
    if (!hit) return; [a, b] = hit;
  } else { for (const [x, y] of rs) if (x < b && y > a) { a = Math.min(a, x); b = Math.max(b, y); } if (a === s && b === en) return; }
  e.preventDefault(); input.setSelectionRange(a, b);
  if (!document.execCommand('delete')) { input.setRangeText('', a, b, 'end'); input.dispatchEvent(new Event('input')); }
});
let pLast = 0;
function pSnap(full) {
  if (document.activeElement !== input) return;
  const rs = pasteRanges(input.value), s = input.selectionStart, en = input.selectionEnd;
  if (rs.length && s === en) {
    const hit = rs.find(([x, y]) => s > x && s < y);
    if (hit) { const [x, y] = hit, to = pLast <= x ? y : pLast >= y ? x : (s - x < y - s ? x : y); input.setSelectionRange(to, to); pLast = to; return; }
  } else if (rs.length && full) { let a = s, b = en; for (const [x, y] of rs) if (x < b && y > a) { a = Math.min(a, x); b = Math.max(b, y); } if (a !== s || b !== en) input.setSelectionRange(a, b, input.selectionDirection); }
  pLast = input.selectionEnd;
}
document.addEventListener('selectionchange', () => pSnap(false));
input.addEventListener('mouseup', () => pSnap(true)); input.addEventListener('keyup', () => pSnap(true));
// Copier / couper une selection qui contient une pastille = le texte ENTIER dans le presse-papiers
for (const t of ['copy', 'cut']) input.addEventListener(t, e => {
  // 12/12 : la pastille est TOUJOURS copiee en texte entier : selection qui en touche meme un bout = on etend a la pastille entiere ;
  // pas de selection (Ctrl+C sans rien selectionner) = tout le champ, pastilles depliees
  const v = input.value, rs = pasteRanges(v); if (!rs.length) return;
  let a = input.selectionStart, b = input.selectionEnd;
  if (a === b) { if (t === 'cut') return; a = 0; b = v.length; }
  else for (const [x, y] of rs) if (x < b && y > a) { a = Math.min(a, x); b = Math.max(b, y); }
  const sel = v.slice(a, b); if (!pasteRanges(sel).length) return;
  e.preventDefault(); e.clipboardData.setData('text/plain', expandPastes(sel));
  if (t === 'cut') { input.setSelectionRange(a, b); if (!document.execCommand('delete')) { input.setRangeText('', a, b, 'end'); input.dispatchEvent(new Event('input')); } }
});
// 12/12 : un CLIC sur la pastille la deplie en texte normal (tout le message visible et modifiable)
input.addEventListener('click', e => {
  if (!pWrap.classList.contains('on') || input.selectionStart !== input.selectionEnd) return;
  const chips = [...pMir.querySelectorAll('.pchip')], rs = pasteRanges(input.value);
  for (let i = 0; i < chips.length && i < rs.length; i++) {
    if (![...chips[i].getClientRects()].some(r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) continue;
    const [x, y] = rs[i], full = pastes.get(input.value.slice(x, y)); if (full == null) return;
    input.setRangeText(full, x, y, 'end'); input.dispatchEvent(new Event('input')); draftDirty = true; autosize(); input.focus();
    return;
  }
});
function expandPastes(s) { for (const [tag, full] of pastes) s = s.split(tag).join(full); return s; }
// Message envoye : 3 lignes visibles puis « Deplier » (18/11, l’auteur). Mesure reelle (largeur de la bulle) :
// le bouton n'apparait que si le texte deborde vraiment ; re-mesure quand la bulle change de taille (onglet cache, fenetre).
const foldRO = new ResizeObserver(es => { for (const x of es) foldMeasure(x.target.parentNode); });
function foldMeasure(w) {
  if (!w || w.classList.contains('open')) return;
  const body = w.querySelector('.fold-t'); if (!body || !body.clientHeight) return;
  const over = body.scrollHeight > body.clientHeight + 2;
  w.classList.toggle('over', over);
}
function longText(text) {
  const w = el('span', 'fold'), body = el('span', 'fold-t');
  linkifyInto(body, text); // liens cliquables dans la bulle de l’auteur (26/11)
  const mk = cls => { const b = el('button', 'fold-b ' + cls); b.type = 'button'; return b; };
  const top = mk('fold-top'), bot = mk('fold-bot');
  const set = open => {
    w.classList.toggle('open', open);
    top.textContent = '▴ Replier'; bot.textContent = open ? '▴ Replier' : '▾ Déplier (' + fmtN(text.length) + ' car.)';
    if (!open) requestAnimationFrame(() => foldMeasure(w));
  };
  top.onclick = ev => { ev.stopPropagation(); set(false); w.scrollIntoView({ block: 'nearest' }); };
  bot.onclick = ev => { ev.stopPropagation(); const o = !w.classList.contains('open'); set(o); if (!o) w.scrollIntoView({ block: 'nearest' }); };
  if (text.length > MSG_FOLD) w.classList.add('long'); // long texte (colle) : toujours aligne a gauche, meme en hebreu
  w.append(top, body, bot); set(false);
  foldRO.observe(body);
  return w;
}
function localUserEcho(text, images) {
  if ((!text && !(images && images.length)) || typeof onEv !== 'function') return;
  try {
    followBottom = true; // j'envoie : je veux voir la suite, meme si j'avais remonte lire
    onEv({
      type: 'kloni', subtype: 'user', ts: new Date().toISOString(), text: text || '',
      images: (images || []).map(im => typeof im === 'string' ? im : (im.data.length < 600000 || !im.thumb ? 'data:' + im.type + ';base64,' + im.data : im.thumb)).filter(x => x.length < 600000),
      nimg: (images || []).length, localEcho: true
    });
    if (typeof setStatus === 'function') setStatus('Envoi…');
    goBottomNow();
  } catch (e) { /* tant pis */ }
}
let lastRestoredSend = null;
function queueHasMsg(sid, text) {
  if (!text) return false;
  const s = sessions.find(x => x.id === sid), q = (s && s.queue) || [];
  const head = text.slice(0, 120).trim();
  return !!head && q.some(item => String(item || '').includes(head));
}
function normMsgTxt(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function convHasUserMsg(text) {
  if (!text || typeof conv === 'undefined' || !conv) return false;
  const head = normMsgTxt(text).slice(0, 120);
  if (!head) return false;
  const nodes = conv.querySelectorAll('.msg-user:not(.localecho)');
  for (let i = Math.max(0, nodes.length - 6); i < nodes.length; i++) {
    if (normMsgTxt(nodes[i].kText || nodes[i].textContent || '').includes(head)) return true;
  }
  return false;
}
function clearRestoredIfDelivered() {
  if (!lastRestoredSend || lastRestoredSend.sid !== cur || Date.now() - lastRestoredSend.at >= 180000) return;
  if (normMsgTxt(input.value) !== normMsgTxt(lastRestoredSend.raw)) return;
  if (queueHasMsg(cur, lastRestoredSend.text) || convHasUserMsg(lastRestoredSend.text)) {
    input.value = ''; drafts[cur] = ''; draftDirty = true; saveDraft(); autosize();
    lastRestoredSend = null;
  }
}
if (typeof onEv === 'function') {
  const _prevOnEvDedup = onEv;
  onEv = function (o) { // eslint-disable-line no-func-assign
    _prevOnEvDedup(o);
    if (o && !o.localEcho && ((o.type === 'kloni' && o.subtype === 'user') || o.type === 'user' || o.type === 'assistant')) clearRestoredIfDelivered();
  };
}
async function sendMsg(opts) {
  if (typeof dictBusy !== 'undefined' && dictBusy) return; // 2e Entree pendant l'attente de la fin de dictee : ignoree (elle envoyait le texte partiel)
  if (typeof rec !== 'undefined' && rec && rec.sid === cur && typeof dictFinish === 'function') { // 12/12 : derniers mots de la dictee (seulement SA session)
    const sid0 = cur; dictBusy = true; try { await dictFinish(); } finally { dictBusy = false; }
    if (cur !== sid0) return; // on a change de session pendant l'attente : le texte reste dans le brouillon d'origine
  }
  if (atts.some(a => a.kind === 'file' && a.state === 'up')) { toast('Un fichier est encore en cours d\u2019envoi, une seconde…'); return; }
  const raw = input.value.trim(), ftags = atts.filter(a => a.kind === 'file' && a.state === 'ok').map(a => '[Fichier joint : ' + a.path + ']').join(' '), text = (expandPastes(raw) + (ftags ? (raw ? '\n' : '') + ftags : '')).trim();
  for (const tag of [...pastes.keys()]) if (raw.includes(tag)) pastes.delete(tag); // les brouillons des autres sessions gardent les leurs
  storePastes(true);
  if ((!text && !atts.length) || !cur) return;
  // /side [question] : ouvre le Side Chat sans rien envoyer ni mettre en file dans la session principale
  if (!atts.length && /^\/side(?:\s+[\s\S]*)?$/i.test(text)) {
    const ask = text.replace(/^\/side\s*/i, '').trim();
    if (rec) voiceOff();
    histPos = -1; drafts[cur] = '';
    input.value = ''; draftDirty = true; saveDraft(); autosize(); hideSlash(); updateSendBtn();
    openSideChat({ ask });
    return;
  }
  const sentAtts = atts.slice(), images = atts.filter(a => !a.kind).map(a => ({ type: a.type, data: a.data, thumb: a.thumb || '' }));
  if (text) { sent = sent.filter(x => x !== text); sent.push(text); if (sent.length > 100) sent.shift(); try { localStorage.setItem('kloni.sent', JSON.stringify(sent)); } catch (e) { /* rien */ } }
  if (rec) voiceOff(); // un envoi arrete la dictee (sinon sa transcription finale reremplissait la saisie)
  window._sendingMsg = true; window._lastSendAt = Date.now();
  clearFin(cur); // des l'envoi (AVANT de vider input.value) : empeche un double Entree/clic droit de voir sendMode() === 'close'
  histPos = -1; drafts[cur] = ''; sendSeq++; lastRestoredSend = null;
  input.value = ''; draftDirty = true; saveDraft(); autosize(); hideSlash(); atts = []; renderAtts(); showReplies(''); updateSendBtn();
  // Claude travaille : le message attend la fin de son tour (Entree une 2e fois, saisie vide = tout de suite)
  const busy = st && (st.status === 'working' || document.body.classList.contains('working'));
  // ⛔ Envoi rate (serveur en train de redemarrer, reseau) : le texte REVIENT dans la saisie (18/11 : « des messages
  // importants ont disparu » — la saisie etait videe AVANT la reponse du serveur, et l'echec effacait tout).
  const sid = cur, mid = 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  // 14/12 : si une fermeture differee (5 s) etait armee sur cette session, envoyer un message l'annule aussitot
  if (typeof closing !== 'undefined' && closing.has(sid)) {
    closing.delete(sid);
    if (typeof closeStore === 'function') { const o = closeStore(); delete o[sid]; closeStore(o); }
    const u = $('#undo'); if (u && !closing.size) u.classList.remove('on');
    sigOpen = ''; if (typeof renderLive === 'function') renderLive();
  }
  // Echo LOCAL immediat (0 ms, y compris images seules) : la bulle s'affiche tout de suite, le vrai message du serveur la remplace
  if (!busy) localUserEcho(text, images);
  if (opts && typeof opts.onCaptured === 'function') opts.onCaptured(sid);
  let r = null;
  try { r = await api('/api/send', { id: sid, text, images, browser: myMachine(), queue: !!busy, mid }); }
  catch (e) { r = { error: e.message || 'serveur injoignable' }; }
  finally { window._sendingMsg = false; window._lastSendAt = Date.now(); }
  if (!r || !r.ok) {
    // 09/12 : pendant un gel serveur, le POST peut expirer cote navigateur/Cloudflare APRES que le serveur l'a mis en file.
    // Ne pas remettre le message dans la saisie s'il est deja visible dans la file d'attente de la session !
    if (queueHasMsg(sid, text) || (cur === sid && convHasUserMsg(text))) { toast('Message bien reçu par le serveur'); return; }
    conv.querySelectorAll('.msg-user.localecho').forEach(x => x.remove()); // l'envoi a echoue : la bulle locale part, le texte revient dans la saisie
    if (cur === sid) { atts = sentAtts.concat(atts); renderAtts(); } // l'echec rend aussi les pieces jointes
    if (cur === sid && raw) {
      input.value = raw + (input.value.trim() ? '\n' + input.value : ''); draftDirty = true; saveDraft(); autosize();
      lastRestoredSend = { sid, raw, text, at: Date.now() };
      setTimeout(clearRestoredIfDelivered, 1200);
      setTimeout(clearRestoredIfDelivered, 4000);
      setTimeout(clearRestoredIfDelivered, 10000);
    } else if (raw) { drafts[sid] = raw; storeDrafts(); }
    toast('Non envoyé (' + ((r && r.error) || '?') + ') : ton message est remis dans la saisie');
    return;
  }
  clearFin(sid); // la reponse attendue est partie : plus de GO / Fermer
  if (r.queued) toast('En attente : part des que ' + aiName(sid) + ' a fini. Entrée encore (saisie vide) = tout de suite');
  expectEcho(sid); // 19/11 : rien ne bouge dans les 5 s = flux mort sans fermeture => rouvert
}
// File d'attente affichee au-dessus de la saisie : chaque message en attente, « Maintenant », modifier, retirer
function renderQueue() {
  const box = $('#queue'), s = sessions.find(x => x.id === cur), q = (s && s.queue) || [];
  clearRestoredIfDelivered();
  box.classList.toggle('on', q.length > 0);
  box.innerHTML = q.length ? '<div class="qh"><span class="qspin"></span>' + q.length + ' message' + (q.length > 1 ? 's' : '') + ' en attente de la fin du tour<button class="qnow" title="Envoyer tout de suite (ou Entrée sur une saisie vide)">Envoyer maintenant</button></div>'
    + q.map((t, i) => '<div class="qi" data-i="' + i + '"><span class="qt" dir="auto">' + esc(t) + '</span><button class="qe" title="Reprendre dans la saisie">&#9998;</button><button class="qx" title="Retirer">&#10005;</button></div>').join('') : '';
}
$('#queue').onclick = async e => {
  if (!cur) return;
  if (e.target.closest('.qnow')) { await sendQueuedNow(); return; }
  const it = e.target.closest('.qi'); if (!it) return;
  if (e.target.closest('.qx')) await api('/api/queue', { id: cur, op: 'remove', index: Number(it.dataset.i) });
  if (e.target.closest('.qe')) { const r = await api('/api/queue', { id: cur, op: 'edit', index: Number(it.dataset.i) }); if (r.text) { input.value = r.text + (input.value ? '\n' + input.value : ''); autosize(); input.focus(); } }
};
