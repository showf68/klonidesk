'use strict';
// ---------- Reponses en un clic : « go nuit », « supprime »... proposes par Claude ----------
// 19/11 (l’auteur : « des boutons dont je ne sais pas ce que c'est, ca casse l'ordre, ca fait trois lignes ») :
// - affichees SOUS la derniere reponse de Claude, dans la discussion (plus jamais dans la barre des boutons rapides) ;
// - seulement la FIN de la reponse (3 derniers paragraphes), sans code ni citations ;
// - « Reponds / dis / tape « X » » ; une ligne de liste « X » : seulement si Claude invite a repondre ;
// - jamais « go » (c'est le bouton GO) ni « tu peux fermer ».
// replyChoices() : web/js/00-fin-de-tour.js (regle partagee avec le serveur et l'appli Android)
let replyFor = null;
function showReplies(text, forcedChoices, forcedPick) {
  document.querySelectorAll('#quick .reply, #conv .replybar').forEach(b => b.remove());
  if (!cur || (st && (st.status === 'working' || st.status === 'starting' || st.status === 'waiting')) || document.body.classList.contains('working')) { replyFor = null; return; }
  const ch = (Array.isArray(forcedChoices) && forcedChoices.length) ? forcedChoices.filter(Boolean) : replyChoices(text || '');
  replyFor = ch.length ? cur : null;
  if (!ch.length) return;
  const g = goAsk.get(cur), bar = el('div', 'replybar');
  const dflt = (forcedPick != null && forcedPick !== '') ? forcedPick : (Array.isArray(forcedChoices) && forcedChoices.length ? ch[0] : recommendedChoice(text || ''));
  bar.appendChild(el('span', 'rlbl', 'Répondre :'));
  for (const c of ch) {
    if (g && c.toLowerCase() === String(g.send).toLowerCase()) continue; // deja sur le bouton GO
    const b = el('button', 'reply'); b.type = 'button'; b.textContent = c; b.title = 'Envoyer « ' + c + ' » tout de suite';
    if (c === dflt) { b.classList.add('dflt'); b.title += ' (conseillé : Entrée ou clic droit l\'envoie)'; } // 04/12 : le conseille (1re ligne du bloc suite, ou le choix en gras)
    b.onclick = async () => {
      if (!cur) return;
      const sid = cur;
      bar.remove(); clearFin(sid);
      if (typeof localUserEcho === 'function') localUserEcho(c, []);
      const r = await api('/api/send', { id: sid, text: c, browser: myMachine() }).catch(e => ({ error: e.message }));
      if (!r || !r.ok) { conv.querySelectorAll('.msg-user.localecho').forEach(x => x.remove()); toast('Non envoyé : ' + ((r && r.error) || '?')); }
      else if (typeof expectEcho === 'function') expectEcho(sid);
    };
    bar.appendChild(b);
  }
  if (canClose.has(cur) && bar.querySelector('.reply')) { // 12/12 : session finissable ET un choix a faire : bouton « Fermer la session » a cote des choix (jamais le bouton par defaut)
    const sid = cur, fb = el('button', 'reply'); fb.type = 'button'; fb.textContent = 'Fermer la session'; fb.title = 'Fermer la session (5 s pour annuler)';
    fb.onclick = () => { bar.remove(); closeLater([sid]); };
    bar.appendChild(fb);
  }
  if (bar.querySelector('.reply')) stick(() => conv.appendChild(bar));
}
const SEND_ICO = { send: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.5 2.5L10.6 13.4"/><path d="M21.5 2.5l-6.9 19-4-8.1-8.1-4z"/></svg>', close: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' };
const canClose = new Set(); // sessions dont la derniere reponse dit « tu peux fermer »
const pickAsk = new Map(); // 04/12 : id -> choix CONSEILLE (Entree / clic droit l'envoie quand Claude propose plusieurs suites)
const goAsk = new Map();    // sessions dont la derniere reponse attend un GO : id -> { send, label, store } (00-fin-de-tour.js)
// Fin de tour d'une session (reponse finale, ou etat donne par le serveur a la relecture)
function setFinOf(id, f) {
  if (!id) return;
  if (f && f.close) canClose.add(id); else canClose.delete(id);
  if (f && f.go) goAsk.set(id, f.go); else goAsk.delete(id);
  if (f && f.pick && !f.go) pickAsk.set(id, f.pick); else pickAsk.delete(id);
  if (id === cur) updateSendBtn();
}
function clearFin(id) { setFinOf(id, null); }
// Ce que fait le bouton rond (et le clic droit) : 'send' | 'go' | 'close'
// GO l'emporte sur Fermer (Claude attend quelque chose) ; ecrire, dicter ou joindre une image remet « Envoyer »
function sendMode() {
  if (!cur || input.value.trim() || rec || atts.length) return 'send';
  if (window._sendingMsg || Date.now() - (window._lastSendAt || 0) < 5000) return 'send';
  if (st && (st.status === 'working' || st.status === 'starting' || st.status === 'waiting')) return 'send';
  if (document.body.classList.contains('working')) return 'send';
  const me = typeof sessions !== 'undefined' && sessions.find(x => x.id === cur);
  if (me && (me.status === 'working' || me.status === 'starting' || me.status === 'waiting' || (me.queue && me.queue.length))) return 'send';
  if (me && me.bg && !goAsk.has(cur)) return 'send'; // un agent travaille encore : pas « Fermer » (ca le tuerait)
  return goAsk.has(cur) ? 'go' : pickAsk.has(cur) ? 'pick' : (canClose.has(cur) || domSaysClose()) ? 'close' : 'send';
}
// 12/12 : filet quand l'etat du serveur dit « pas fermable » alors que la derniere reponse AFFICHEE dit « tu peux fermer »
// (session Google / Codex, session rouverte depuis « Recentes » : le serveur n'avait plus l'etat). Meme regle que partout (finDeTour).
function domSaysClose() {
  try {
    let last = null; for (let n = conv.lastElementChild, k = 0; n && k < 40; n = n.previousElementSibling, k++) { const c = n.matches('.msg-ai, .msg-user') ? n : [...n.querySelectorAll('.msg-ai, .msg-user')].pop(); if (c) { last = c; break; } } // du bas vers le haut : pas de balayage de toute la conversation
    if (!last || !last.classList.contains('msg-ai')) return false;
    const txt = last.innerText || last.textContent || '';
    if (last.__finLen !== txt.length) { last.__finLen = txt.length; last.__finRes = finDeTour(txt); }
    const r = last.__finRes; return !!(r && r.close && !r.go);
  } catch (e) { return false; }
}
function updateSendBtn() {
  const b = $('#sendbtn'), m = sendMode(), pk = m === 'pick' ? pickAsk.get(cur) : '', g = m === 'go' ? goAsk.get(cur) : (pk ? { send: pk, label: pk.length > 24 ? pk.slice(0, 23) + '…' : pk } : null);
  b.classList.toggle('closing', m === 'close'); b.classList.toggle('going', m === 'go' || m === 'pick');
  // 19/11 : boutons RONDS a icone (avion en papier = envoyer ; croix rouge = fermer la session finie ; GO vert = accord)
  const want = m === 'go' || m === 'pick' ? 'go:' + g.send : m;
  if (b.dataset.ico !== want) {
    b.dataset.ico = want;
    if (g) { b.innerHTML = '<span class="golbl"></span>'; b.firstChild.textContent = g.label; } else b.innerHTML = m === 'close' ? SEND_ICO.close : SEND_ICO.send;
  }
  b.setAttribute('aria-label', g ? 'Envoyer « ' + g.send + ' »' : m === 'close' ? 'Fermer la session' : 'Envoyer');
  b.title = pk ? 'Claude conseille « ' + pk + ' » : envoyer ce choix (Entrée, clic ou clic droit)' : g ? 'Claude attend ton accord : envoie « ' + goText(g, hasGoAFond()) + ' »' + (g.store ? ' (Chrome Web Store : bouton seulement, pas le clic droit)' : ' (clic ou clic droit)')
    : m === 'close' ? 'Claude dit que vous pouvez fermer : fermer la session (5 s pour annuler)' : 'Envoyer (Entrée)';
}
// La session connait-elle /goafond ? (commandes du depot PROJET ; ailleurs = le GO est ecrit en clair)
function hasGoAFond() { return !!(typeof initInfo !== 'undefined' && initInfo && (initInfo.slash || []).includes('goafond')); }
// Appui sur le bouton rond — le clic droit fait EXACTEMENT la meme chose (39-raccourcis-souris), sauf un GO Store
async function sendBtnPress(fromRightClick) {
  if (typeof rec !== 'undefined' && rec && typeof dictFinish === 'function') await dictFinish();
  const m = sendMode();
  if (m === 'close') { closeLater([cur]); return; }
  if (m === 'pick') { input.value = pickAsk.get(cur); clearFin(cur); document.querySelectorAll('#conv .replybar').forEach(x => x.remove()); await sendMsg(); updateSendBtn(); return; }
  if (m === 'go') {
    const g = goAsk.get(cur);
    if (fromRightClick && g.store) { toast('Publication Store : clique toi-même sur le bouton « ' + g.label + ' »'); return; }
    input.value = goText(g, hasGoAFond()); clearFin(cur); await sendMsg(); updateSendBtn(); return;
  }
  if (!input.value.trim() && !atts.length) {
    if (await sendQueuedNow()) return; // 19/11 : saisie vide + message en attente = il part tout de suite (comme Entree)
    if (fromRightClick) toast('Saisie vide'); return;
  }
  await sendMsg();
}
// Message(s) en file d'attente (Claude travaillait) : les envoyer maintenant, sans attendre la fin du tour.
// Meme geste pour Entree sur saisie vide, le bouton rond et le clic droit. Rend false s'il n'y avait rien en attente.
// La page peut ne pas encore savoir qu'un message attend (liste en retard de ~1 s) : si Claude travaille, on demande au serveur.
async function sendQueuedNow() {
  const s0 = cur && sessions.find(x => x.id === cur), known = !!(s0 && s0.queue && s0.queue.length);
  const busy = st && (st.status === 'working' || document.body.classList.contains('working'));
  if (!known && !busy) return false;
  let r = null; try { r = await api('/api/queue', { id: cur, op: 'now' }); } catch (e) { r = { error: e.message }; }
  if (r && r.sent) { toast('Envoyé tout de suite'); return true; }
  if (r && r.interrupted) { toast((s0 && s0.opencode ? 'OpenCode' : s0 && s0.agy ? 'Google' : 'Codex') + ' ne peut pas recevoir un message en plein tour : tour interrompu, ton message part dans un instant'); return true; }
  if (r && r.error) { toast('Non envoyé : ' + r.error); return true; }
  return false;
}
let boxSingleW = 0, boxMeasureCtx = null;
function inputSingleLineH() {
  const cs = getComputedStyle(input);
  const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.4;
  return lh + (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
}
function syncBoxMulti() {
  const box = document.getElementById('box');
  if (!box || !input) return;
  const v = input.value;
  box.classList.toggle('hasval', v.length > 0);
  if (!v) { box.classList.remove('multi'); return; }
  const isMulti = box.classList.contains('multi');
  if (v.includes('\n')) { if (!isMulti) box.classList.add('multi'); return; }
  if (!isMulti) {
    boxSingleW = input.clientWidth || boxSingleW;
    if (input.scrollHeight > inputSingleLineH() + 10) {
      box.classList.add('multi');
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 260) + 'px';
    }
  } else {
    if (!boxMeasureCtx) boxMeasureCtx = document.createElement('canvas').getContext('2d');
    if (boxMeasureCtx) {
      const cs = getComputedStyle(input);
      boxMeasureCtx.font = cs.font || (cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily);
      const maxW = boxSingleW > 0 ? boxSingleW - 40 : Math.max(80, box.clientWidth - 220);
      if (boxMeasureCtx.measureText(v).width < maxW) {
        box.classList.remove('multi');
        input.style.height = 'auto';
        input.style.height = Math.min(input.scrollHeight, 260) + 'px';
      }
    }
  }
}
function autosize() {
  const box = document.getElementById('box');
  if (!input.value) {
    if (box) { box.classList.remove('multi', 'hasval'); }
    input.style.height = '';
    return;
  }
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 260) + 'px';
  syncBoxMulti();
}

// 12/12 : le bouton rond n'etait mis a jour qu'a certains evenements ; apres le rendu de la derniere reponse (session Google / Codex / rouverte)
// la croix « Fermer » n'apparaissait pas alors que sendMode() disait « close ». Rafraichi chaque seconde (bon marche : rien ne change = rien ne se redessine).
setInterval(() => { if (cur && !document.hidden) { if (typeof updateSendBtn === 'function') updateSendBtn(); if (typeof bgBanner === 'function') bgBanner(); } }, 1000);
