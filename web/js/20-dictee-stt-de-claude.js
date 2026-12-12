'use strict';
let sendSeq = 0; // incremente a chaque envoi de message (26-longs-textes-colle-replie.js)
// ---------- Dictee : STT de Claude Code (bouton micro ou Espace maintenu) ----------
const LANGS = ['fr', 'he', 'en'];
let voiceLang = 'fr'; try { voiceLang = localStorage.getItem('kloni.lang') || 'fr'; } catch (e) { /* rien */ }

let rec = null, recStarting = false;
function b64(u8) { let s2 = ''; for (let i = 0; i < u8.length; i += 0x8000) s2 += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s2); }
// Fait defiler la saisie pour montrer TOUJOURS la fin de ce qui se dit (12/12)
function dictScrollEnd() { try { input.scrollTop = input.scrollHeight; input.selectionStart = input.selectionEnd = input.value.length; } catch (e) { /* rien */ } }
// Ouvre UN flux de reconnaissance vocale cote serveur. Le service coupe une dictee au bout de ~5 min (ou si la connexion saute) :
// quand le flux se ferme alors que le micro tourne encore, on en rouvre un tout de suite (12/12 : avant, le micro restait allume
// dans le vide et la suite de la dictee etait perdue).
async function voiceOpenStream(R) {
  const r = await api('/api/voice/start', { lang: voiceLang });
  if (!r.vid) return r;
  let base = input.value, lastOut = null;
  const mySeq = sendSeq, mySid = cur; // 03/12 : la transcription finale arrive APRES l'arret du micro ; si le message est parti entre-temps (ou la session a change), elle ne doit PAS reecrire la saisie
  const esv = new EventSource('/api/voice/events?t=' + TOKEN + '&vid=' + r.vid);
  const t0 = Date.now();
  esv.onmessage = m => {
    const o = JSON.parse(m.data);
    if ((o.type === 'text' || o.type === 'end') && sendSeq === mySeq && cur === mySid) {
      const t2 = (o.text || '').trim();
      if (lastOut !== null && input.value !== lastOut) base = input.value.endsWith(lastOut.slice(base.length)) ? input.value.slice(0, input.value.length - lastOut.slice(base.length).length) : input.value; // l'utilisateur a tape pendant la dictee : on garde sa frappe
      lastOut = base + (base && t2 && !/\s$/.test(base) ? ' ' : '') + t2; input.value = lastOut; draftDirty = true; autosize(); dictScrollEnd();
    }
    if (o.type === 'error') toast('Dictee : ' + o.text);
    if (o.type === 'end') {
      esv.close();
      if (rec === R && R.vid === r.vid) { // fin NON voulue : le micro tourne encore
        R.vid = null;
        if (Date.now() - t0 < 4000 || (R.fails = (R.fails || 0) + 1) > 6) { toast('Dictee interrompue'); voiceOff(); return; }
        voiceOpenStream(R).then(n => { if (!n.vid) { toast('Dictee impossible : ' + (n.error || '?')); voiceOff(); } }, () => voiceOff());
      } else input.focus();
    }
  };
  if (rec === R) R.vid = r.vid; else api('/api/voice/stop', { vid: r.vid }); // micro deja coupe entre-temps
  return r;
}
async function voiceOn() {
  if (rec || recStarting) return;
  recStarting = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const ratio = ctx.sampleRate / 16000;
    let chunks = [];
    const R = { vid: null, stream, ctx, timer: null, flush: null };
    rec = R; // tout de suite : voiceOpenStream compare a `rec`
    proc.onaudioprocess = e => {
      const x = e.inputBuffer.getChannelData(0), n = Math.floor(x.length / ratio), pcm = new Int16Array(n);
      for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, x[Math.floor(i * ratio)])); pcm[i] = v * 0x7fff; }
      chunks.push(pcm);
      if (typeof voiceLevel === 'function') voiceLevel(x); // onde sonore (42-idees-gui-lot3)
    };
    src.connect(proc); proc.connect(ctx.destination);
    // Envois l'un APRES l'autre : en parallele, a travers Cloudflare (KloniDesk Cloud), les morceaux arrivaient
    // dans le desordre = voix brouillee, rien de transcrit. Pendant un envoi, le son s'accumule pour le suivant.
    // Sans flux ouvert (R.vid nul : demarrage ou changement de flux) le son attend aussi, rien n'est perdu.
    let sending = null;
    const flush = () => {
      if (!chunks.length || sending || !R.vid) return sending;
      const vid = R.vid, len = chunks.reduce((a, c) => a + c.length, 0), all = new Int16Array(len); let o = 0;
      for (const c of chunks) { all.set(c, o); o += c.length; }
      chunks = [];
      sending = api('/api/voice/chunk', { vid, data: b64(new Uint8Array(all.buffer)) }).catch(() => null).then(() => { sending = null; if (chunks.length) return flush(); });
      return sending;
    };
    R.flush = flush; R.timer = setInterval(flush, 150);
    $('#micbtn').classList.add('rec'); updateSendBtn();
    setStatus('<b>Je vous ecoute\u2026</b> (relachez Espace ou recliquez le micro)', false);
    let r;
    try { r = await voiceOpenStream(R); } catch (e) { r = { error: e.message }; }
    if (!r.vid) { toast('Dictee impossible : ' + (r.error || '?')); if (rec === R) voiceOff(); return; }
  } catch (e) {
    toast('Micro indisponible : ' + e.message);
  } finally { recStarting = false; }
}
function voiceOff() {
  if (!rec) return;
  const r = rec; rec = null;
  clearInterval(r.timer);
  r.stream.getTracks().forEach(t => t.stop());
  try { r.ctx.close(); } catch (e) { /* ferme */ }
  // l'arret part APRES le dernier morceau de voix (sinon il le double a travers Cloudflare)
  const lastVid = r.vid;
  (async () => { for (let k = 0; k < 20; k++) { const p = r.flush && r.flush(); if (!p) break; await p; } if (lastVid) api('/api/voice/stop', { vid: lastVid }); })();
  $('#micbtn').classList.remove('rec'); updateSendBtn();
  if (typeof voiceLevel === 'function') voiceLevel(null);
  setStatus('');
}
$('#micbtn').onclick = () => { if (rec) voiceOff(); else voiceOn(); };
// Espace : appui court = espace normal ; maintenu = dictee (comme le terminal)
let spaceTimer = null, spaceRec = false;
function insertAtCaret(t) { const a = input.selectionStart, b2 = input.selectionEnd; input.value = input.value.slice(0, a) + t + input.value.slice(b2); input.selectionStart = input.selectionEnd = a + t.length; autosize(); }
input.addEventListener('keydown', e => {
  if (e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    e.preventDefault();
    if (e.repeat || spaceTimer || spaceRec) return;
    spaceTimer = setTimeout(() => { spaceTimer = null; spaceRec = true; voiceOn(); }, 350);
    return;
  }
  if (spaceTimer) { clearTimeout(spaceTimer); spaceTimer = null; insertAtCaret(' '); }
}, true);
input.addEventListener('keyup', e => {
  if (e.code !== 'Space') return;
  if (spaceTimer) { clearTimeout(spaceTimer); spaceTimer = null; insertAtCaret(' '); }
  else if (spaceRec) { spaceRec = false; voiceOff(); }
});
