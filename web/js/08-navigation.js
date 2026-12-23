'use strict';
// ---------- Navigation ----------
// Plusieurs onglets partagent le stockage : un onglet n'ECRIT que ce qu'on y a tape (draftDirty), sinon un vieil onglet ecraserait
// en se fermant le brouillon plus recent d'un autre onglet. Les autres onglets suivent les changements (evenement storage).
let draftDirty = false;
function saveDraft() {
  if (!cur) return;
  if (draftDirty) { drafts[cur] = input.value; storeDrafts(); draftDirty = false; }
}
let draftTimer = null;
function touchDraft() { draftDirty = true; clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300); }
input.addEventListener('input', touchDraft);
// Filet de secours (21/12/2026) : si la session ouverte disparait pendant une saisie (relance d'un ancien serveur, crash,
// autre onglet), le texte non envoye est sauve a part et propose en 1 clic (Coller ici / Copier) au lieu d'etre perdu.
const LOST_DRAFT_KEY = 'kloni.lostDraft';
function readLostDraft() {
  try {
    const o = JSON.parse(localStorage.getItem(LOST_DRAFT_KEY) || 'null');
    if (o && typeof o.text === 'string' && o.text.trim() && Date.now() - (o.at || 0) < 86400e3) return o;
  } catch (e) { /* illisible */ }
  return null;
}
function clearLostDraft() {
  try { localStorage.removeItem(LOST_DRAFT_KEY); } catch (e) { /* sans stockage */ }
  const b = $('#lostdraft'); if (b) b.classList.remove('on');
}
function showLostDraftBanner() {
  if (EMBED) return;
  const o = readLostDraft();
  const old = $('#lostdraft');
  if (!o) { if (old) old.classList.remove('on'); return; }
  const b = old || (() => { const d = el('div', ''); d.id = 'lostdraft'; document.body.appendChild(d); return d; })();
  b.innerHTML = '<span>Texte non envoyé gardé (' + o.text.length + ' car.)</span>';
  if (cur) {
    const paste = el('button', 'rlnow', 'Coller ici'); paste.type = 'button';
    paste.onclick = () => {
      input.value = input.value.trim() ? input.value + '\n' + o.text : o.text;
      touchDraft(); saveDraft(); autosize(); if (typeof updateSendBtn === 'function') updateSendBtn(); input.focus();
      clearLostDraft();
    };
    b.appendChild(paste);
  }
  const cp = el('button', cur ? 'rlnow2' : 'rlnow', 'Copier'); cp.type = 'button';
  cp.onclick = () => {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(o.text).then(() => toast('Texte copié')).catch(() => {});
    else { const ta = document.createElement('textarea'); ta.value = o.text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Texte copié'); } catch (e) { /* rien */ } ta.remove(); }
  };
  b.appendChild(cp);
  const x = el('button', 'rlcancel', '×'); x.type = 'button'; x.title = 'Ignorer ce texte'; x.setAttribute('aria-label', x.title);
  x.onclick = clearLostDraft;
  b.appendChild(x);
  b.classList.add('on');
}
function keepLostDraft(text) {
  if (!text || !text.trim()) return;
  try { localStorage.setItem(LOST_DRAFT_KEY, JSON.stringify({ text, at: Date.now() })); } catch (e) { /* sans stockage */ }
  showLostDraftBanner();
}
addEventListener('storage', e => { if (e.key !== 'kloni.drafts') return; try { const d = JSON.parse(e.newValue || '{}'); for (const k of Object.keys(drafts)) delete drafts[k]; Object.assign(drafts, d); } catch (x) { /* illisible */ } });
addEventListener('beforeunload', saveDraft);
addEventListener('pagehide', saveDraft);
// ---------- Flux de la session : ouverture, et reprise d'un flux MORT SANS FERMETURE (19/11) ----------
// Symptome (l’auteur, recidive) : apres une relance du serveur (bouton rouge / mise a jour), un message envoye ne
// s'affichait pas tant qu'on ne changeait pas de session ; la liste ne bougeait plus. Reproduit (test/relance-page.js MUET=1) :
// si un intermediaire (proxy, antivirus : le Chrome de l’auteur parle HTTP/1.1 alors que Cloudflare voit HTTP/2) garde le flux
// ouvert cote navigateur quand le serveur coupe, l'EventSource reste « ouvert » (readyState 1) et ne recoit plus RIEN :
// ni erreur, ni reconnexion. Remedes : (1) un message envoye sans AUCUN signe de vie des flux en 5 s => on les rouvre ;
// (2) le serveur envoie un evenement « ping » toutes les 20 s : sans rien depuis 50 s => flux rouvert (arme au 1er ping).
let esSeen = 0, esArmed = false, esFull = false;
function esOpen(id, full) {
  if (es) es.close();
  esFull = !!full; esSeen = Date.now(); esArmed = false;
  const me = es = kSource('/api/events?t=' + TOKEN + '&id=' + id + (full ? '&full=1' : '') + '&pk=1');
  me.onmessage = m => { esSeen = Date.now(); try { onEv(m.obj || JSON.parse(m.data)); } catch (e) { console.error(e); } };
  me.addEventListener('ping', () => { esSeen = Date.now(); esArmed = true; });
  me.onerror = () => { if (es === me && me.readyState === 2) { const id = cur; setTimeout(() => { if (cur === id && es === me && sessions.some(x => x.id === id)) esOpen(id, esFull); }, 2000); } };
}
// rouvre le flux de la session affichee SANS vider l'ecran : le serveur renvoie « reset » puis l'historique, la page se redessine
function esRevive(why) { if (!cur) return; console.warn('flux rouvert : ' + why); esOpen(cur, esFull); if (typeof listRevive === 'function') listRevive(why); }
setInterval(() => { if (cur && es && esArmed && es.readyState !== 2 && Date.now() - esSeen > 50000) esRevive('flux de la session muet depuis 50 s'); }, 10000);
// apres un envoi reussi : la session (bulle « user ») ou la liste (file d'attente) doit bouger dans les 5 s
function expectEcho(sid) {
  const t0 = Date.now();
  setTimeout(() => { if (cur === sid && esSeen < t0 && (typeof listSeen === 'undefined' || listSeen() < t0)) esRevive('message envoyé sans echo'); }, 5000);
}
const attsBy = {}; // images preparees (pas encore envoyees), par session
function openSession(id, full) {
  // cote a cote (19/11) : ouvrir a gauche la session affichee a droite = echange (la droite prend l'ancienne gauche)
  const swapTo = !EMBED && typeof splitId !== 'undefined' && splitId && id === splitId && cur && cur !== id ? cur : '';
  if (es) es.close();
  saveDraft();
  if (cur && typeof atts !== 'undefined') attsBy[cur] = atts.slice(); // 23/11 : les images preparees restent a LEUR session (avant : elles suivaient dans la suivante)
  cur = id; if (typeof lastHomeCur !== 'undefined') lastHomeCur = id; liveSid = null; st = newState(); initInfo = null;
  if (typeof unmountInlineSettings === 'function') unmountInlineSettings();
  conv.innerHTML = ''; conv.classList.remove('center'); setStatus(''); if (typeof bgShown !== 'undefined') bgShown = false; setTimeout(() => { if (typeof bgBanner === 'function') bgBanner(); }, 300);
  document.body.classList.remove('working');
  $('#composer').style.display = ''; $('#livebar').style.display = 'none'; setTimeout(updateSendBtn, 0); showReplies('');
  input.value = drafts[id] || ''; autosize(); histPos = -1;
  if (typeof atts !== 'undefined') { atts = (attsBy[id] || []).slice(); delete attsBy[id]; renderAtts(); }
  setTimeout(refreshStatus, 300);
  esOpen(id, full);
  renderLive(); renderQueue(); recapCache = null; loadRecap(); input.focus();
  if (!EMBED) try { localStorage.setItem('kloni.cur', id); } catch (e) { /* sans stockage */ } // la 2e moitie (cote a cote) ne change pas la session de reprise
  if (swapTo) splitOpen(swapTo);
  if (EMBED && parent !== window) try { parent.splitSync(id); } catch (e) { /* page parente absente */ }
  if (window._sideOnSessionChange) window._sideOnSessionChange(id);
  showLostDraftBanner();
}
