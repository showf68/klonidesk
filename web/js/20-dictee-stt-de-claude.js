'use strict';
let sendSeq = 0; // incremente a chaque envoi de message (26-longs-textes-colle-replie.js)
// ---------- Dictee : Claude ou Google, au choix dans Parametres (bouton micro ou Espace maintenu) ----------
let voiceLang = 'fr'; try { voiceLang = localStorage.getItem('kloni.lang') || 'fr'; } catch (e) { /* rien */ }

let rec = null, recStarting = false, dictBusy = false, micOrigSvg = '', micOrigTitle = '';
const MIC_STOP_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>';
function dictSetUi(on) {
  const box = document.getElementById('box'), mic = $('#micbtn');
  if (box) box.classList.toggle('dict', !!on);
  if (!mic) return;
  if (on) {
    if (!micOrigSvg) { micOrigSvg = mic.innerHTML; micOrigTitle = mic.title || ''; }
    mic.innerHTML = MIC_STOP_SVG;
    mic.title = 'Arrêter la dictée (garder le texte)';
    mic.setAttribute('aria-label', 'Arrêter la dictée');
    mic.classList.add('rec');
  } else {
    if (micOrigSvg) { mic.innerHTML = micOrigSvg; mic.title = micOrigTitle; mic.setAttribute('aria-label', 'Dicter'); }
    mic.classList.remove('rec');
  }
}
function b64(u8) { let s2 = ''; for (let i = 0; i < u8.length; i += 0x8000) s2 += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s2); }
// Fait defiler la saisie pour montrer TOUJOURS la fin de ce qui se dit (12/12)
function dictScrollEnd() { try { input.scrollTop = input.scrollHeight; input.selectionStart = input.selectionEnd = input.value.length; } catch (e) { /* rien */ } }
// Ouvre UN flux de reconnaissance vocale cote serveur. Le service coupe une dictee au bout de ~5 min (ou si la connexion saute) :
// quand le flux se ferme alors que le micro tourne encore, on en rouvre un tout de suite (12/12 : avant, le micro restait allume
// dans le vide et la suite de la dictee etait perdue).
async function voiceOpenStream(R) {
  const r = await api('/api/voice/start', { lang: voiceLang });
  if (!r.vid) return r;
  const mySeq = sendSeq, mySid = R.sid || cur;
  let base = cur === mySid ? input.value : (drafts[mySid] || ''), lastOut = null; // 03/12 : la transcription finale arrive APRES l'arret du micro ; si le message est parti entre-temps (ou la session a change), elle ne doit PAS reecrire la saisie
  const esv = new EventSource('/api/voice/events?t=' + TOKEN + '&vid=' + r.vid);
  const t0 = Date.now();
  esv.onmessage = m => {
    if (R.cancelled) { esv.close(); return; }
    const o = JSON.parse(m.data);
    if ((o.type === 'text' || o.type === 'end') && sendSeq === mySeq) {
      const t2 = (o.text || '').trim();
      if (cur === mySid) {
        if (lastOut !== null && input.value !== lastOut) base = input.value.endsWith(lastOut.slice(base.length)) ? input.value.slice(0, input.value.length - lastOut.slice(base.length).length) : input.value; // l'utilisateur a tape pendant la dictee : on garde sa frappe
        lastOut = base + (base && t2 && !/\s$/.test(base) ? ' ' : '') + t2; input.value = lastOut; draftDirty = true; autosize(); dictScrollEnd();
      } else { // 12/12 : on a change de session (ou on est a l'Accueil) : la dictee continue, le texte va dans le BROUILLON de la session d'origine
        lastOut = base + (base && t2 && !/\s$/.test(base) ? ' ' : '') + t2; drafts[mySid] = lastOut; storeDrafts();
      }
      R.text = lastOut || ''; R.seq = mySeq;
    }
    if (o.type === 'engine') { // 24/12 : qui ecrit cette dictee, et la reprise par l'autre moteur quand le premier tombe
      if (o.from) toast(o.from + ' ne r\u00e9pond pas : ' + o.name + ' \u00e9crit la dict\u00e9e');
      if (rec === R) setStatus('<b>Je vous ecoute\u2026</b> (' + esc(o.name) + ', relachez Espace ou recliquez le micro)', false);
    }
    if (o.type === 'error') toast('Dictee : ' + o.text);
    if (o.type === 'end') {
      esv.close();
      if (R.onEnd) R.onEnd();
      if (rec === R && R.vid === r.vid) lost();
      else {
        if (cur === mySid) input.focus();
        if (R.sendAfter && !R.sentAlready && sendSeq === mySeq) { R.sentAlready = true; dictSendTo(mySid, (lastOut || '').trim()); }
        dictFabUpdate();
      }
    }
  };
  // flux PERDU sans evenement « end » (serveur relance = liste des dictees vide : 404 sur les evenements et sur les morceaux de voix) :
  // meme traitement qu'une fin non voulue (12/12, revue)
  const lost = () => {
    esv.close(); if (R.onEnd) R.onEnd();
    if (R.cancelled || !(rec === R && R.vid === r.vid)) return; // deja traite / micro coupe
    R.vid = null;
    if (Date.now() - t0 > 60000) R.fails = 0; // un flux qui a vecu 1 min compte comme sain
    if (Date.now() - t0 < 4000 || (R.fails = (R.fails || 0) + 1) > 6) { toast('Dictee interrompue'); voiceOff(); return; }
    voiceReopen(R);
  };
  esv.onerror = () => { if (esv.readyState === 2) lost(); }; // 404 : l'EventSource se ferme tout seul
  R.lostFn = R.lostFn || {}; R.lostFn[r.vid] = lost;
  if (rec === R) R.vid = r.vid; else api('/api/voice/stop', { vid: r.vid }); // micro deja coupe entre-temps
  return r;
}
function dictDownsample16k(x, sampleRate) {
  const toPcm = v => {
    const c = Math.max(-1, Math.min(1, v));
    return c < 0 ? Math.round(c * 0x8000) : Math.round(c * 0x7fff);
  };
  if (!sampleRate || sampleRate === 16000) {
    const pcm = new Int16Array(x.length);
    for (let i = 0; i < x.length; i++) pcm[i] = toPcm(x[i]);
    return pcm;
  }
  const ratio = sampleRate / 16000;
  const n = Math.floor(x.length / ratio);
  const pcm = new Int16Array(n);
  if (ratio > 1) {
    // Moyenne de chaque tranche (filtre passe-bas) : evite le repliement (aliasing) de la decimation 1-sur-3
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * ratio), b = Math.min(x.length, Math.max(a + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = a; j < b; j++) sum += x[j];
      pcm[i] = toPcm(sum / (b - a));
    }
  } else {
    for (let i = 0; i < n; i++) {
      const pos = i * ratio, a = Math.floor(pos), b = Math.min(x.length - 1, a + 1), f = pos - a;
      pcm[i] = toPcm(x[a] + (x[b] - x[a]) * f);
    }
  }
  return pcm;
}
async function voiceOn() {
  if (rec || recStarting) return;
  recStarting = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    // 24/12 : 16 kHz natif (resampler WebAudio haute qualite du navigateur) ; repli AudioContext defaut + moyenne anti-aliasing
    let ctx;
    try { ctx = new AudioContext({ sampleRate: 16000 }); } catch (e) { ctx = new AudioContext(); }
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) { /* rien */ } }
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(ctx.sampleRate <= 24000 ? 2048 : 4096, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    let chunks = [];
    const R = { vid: null, stream, ctx, timer: null, flush: null, sid: cur };
    rec = R; // tout de suite : voiceOpenStream compare a `rec`
    proc.onaudioprocess = e => {
      chunks.push(dictDownsample16k(e.inputBuffer.getChannelData(0), ctx.sampleRate));
    };
    src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    // Envois l'un APRES l'autre : en parallele, a travers Cloudflare (KloniDesk Cloud), les morceaux arrivaient
    // dans le desordre = voix brouillee, rien de transcrit. Pendant un envoi, le son s'accumule pour le suivant.
    // Sans flux ouvert (R.vid nul : demarrage ou changement de flux) le son attend aussi, rien n'est perdu.
    let sending = null;
    const flush = () => {
      if (!chunks.length || sending || !R.vid) return sending;
      const vid = R.vid, len = chunks.reduce((a, c) => a + c.length, 0), all = new Int16Array(len); let o = 0;
      for (const c of chunks) { all.set(c, o); o += c.length; }
      chunks = [];
      sending = api('/api/voice/chunk', { vid, data: b64(new Uint8Array(all.buffer)) }).catch(() => null).then(res => { sending = null; if (res && res.error === 'dictee terminee' && R.lostFn && R.lostFn[vid]) R.lostFn[vid](); if (chunks.length) return flush(); });
      return sending;
    };
    R.flush = flush; R.timer = setInterval(flush, 150);
    dictSetUi(true); updateSendBtn(); dictFabUpdate();
    setStatus('<b>Je vous ecoute\u2026</b> (relachez Espace ou recliquez le micro)', false);
    let r;
    try { r = await voiceOpenStream(R); } catch (e) { r = { error: e.message }; }
    if (!r.vid) { toast('Dictee impossible : ' + (r.error || '?')); if (rec === R) voiceOff(); return; }
  } catch (e) {
    toast('Micro indisponible : ' + e.message);
  } finally { recStarting = false; }
}
function voiceOff(cancel) {
  if (!rec) return;
  const r = rec; rec = null;
  if (cancel) r.cancelled = true;
  clearInterval(r.timer);
  r.stream.getTracks().forEach(t => t.stop());
  try { r.ctx.close(); } catch (e) { /* ferme */ }
  // l'arret part APRES le dernier morceau de voix (sinon il le double a travers Cloudflare)
  const lastVid = r.vid;
  if (cancel) {
    if (lastVid) api('/api/voice/stop', { vid: lastVid });
  } else {
    (async () => { for (let k = 0; k < 20; k++) { const p = r.flush && r.flush(); if (!p) break; await p; } if (lastVid) api('/api/voice/stop', { vid: lastVid }); })();
  }
  dictSetUi(false); updateSendBtn(); dictFabUpdate();
  setStatus('');
}
$('#micbtn').onclick = () => { if (rec) voiceOff(); else voiceOn(); };
// Espace : appui court = espace normal ; maintenu = dictee (comme le terminal)
let spaceTimer = null, spaceRec = false;
function insertAtCaret(t) { const a = input.selectionStart, b2 = input.selectionEnd; input.value = input.value.slice(0, a) + t + input.value.slice(b2); input.selectionStart = input.selectionEnd = a + t.length; if (typeof touchDraft === 'function') touchDraft(); autosize(); }
input.addEventListener('beforeinput', e => {
  if (rec && !spaceRec && e.isTrusted) voiceOff(true);
});
input.addEventListener('keydown', e => {
  if (rec && !spaceRec) {
    const typing = (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) || e.key === 'Backspace' || e.key === 'Delete';
    if (typing) {
      voiceOff(true);
      if (e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        insertAtCaret(' ');
      }
      return;
    }
  }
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

// ---------- Bouton flottant de dictee (12/12) : la dictee continue meme si on change de session / va a l'Accueil ou aux reglages ----------
function dictSendTo(sid, text) {
  if (!text || !sid) return;
  if (cur === sid) { input.value = text; draftDirty = true; sendMsg(); return; }
  drafts[sid] = ''; storeDrafts();
  if (typeof localUserEcho === 'function' && cur === sid) localUserEcho(text, []);
  api('/api/send', { id: sid, text, browser: myMachine() }).then(r => { if (!r || !r.ok) { drafts[sid] = text; storeDrafts(); toast('Non envoye : ' + ((r && r.error) || '?')); } else toast('Message envoye'); }, () => { drafts[sid] = text; storeDrafts(); toast('Non envoye (brouillon garde)'); });
}
let dictFabEl = null, dictFabLast = null;
function dictFabUpdate() {
  const R = rec;
  const show = !!(R && R.sid !== cur) || (!!R && !cur); // seulement quand on n'est PAS dans la session d'origine
  if (!show) { if (dictFabEl) dictFabEl.style.display = 'none'; return; }
  if (!dictFabEl) {
    dictFabEl = document.createElement('div'); dictFabEl.id = 'dictfab';
    dictFabEl.innerHTML = '<span class="dfdot"></span><span class="dftxt"></span><button type="button" data-k="back" title="Retourner a la session que vous dictez (la dictee continue)">Retour</button><button type="button" data-k="send" class="dfsend" title="Arreter la dictee et envoyer le message">Envoyer</button><button type="button" data-k="stop" title="Arreter la dictee, le texte reste en brouillon">\u25a0</button>';
    document.body.appendChild(dictFabEl);
    dictFabEl.onclick = e => {
      const k = e.target && e.target.dataset && e.target.dataset.k, R2 = rec; if (!k || !R2) return;
      if (k === 'back') { if (typeof openSession === 'function') openSession(R2.sid); }
      else if (k === 'stop') voiceOff();
      else if (k === 'send') { R2.sendAfter = true; voiceOff(); }
      dictFabUpdate();
    };
  }
  const me = typeof sessions !== 'undefined' && sessions.find(x => x.id === R.sid);
  const label = 'Je vous ecoute \u2014 ' + ((me && me.title) || 'session').slice(0, 28);
  if (label !== dictFabLast) { dictFabLast = label; dictFabEl.querySelector('.dftxt').textContent = label; }
  dictFabEl.style.display = 'flex';
}
setInterval(dictFabUpdate, 500);

// Envoi PENDANT la dictee (bouton, Entree, clic droit) : on coupe le micro puis on ATTEND la fin de la transcription (jusqu'a 9 s : le serveur annonce la fin bien avant, sauf 1re dictee Google),
// sinon les derniers mots dits n'etaient pas encore dans le champ et le message partait coupe (12/12).
async function dictFinish() {
  const R = rec; if (!R) return;
  const done = new Promise(res => { R.onEnd = res; });
  voiceOff();
  if (!R.vid) return; // aucun flux ouvert : rien a attendre
  await Promise.race([done, new Promise(res => setTimeout(res, 9000))]);
}

// Rouvre un flux apres une coupure NON voulue (serveur qui redemarre = 502, reseau...) : on reessaie pendant ~25 s, le micro continue
// d'enregistrer et le son attend (rien de perdu). Avant : un seul essai puis « Dictee impossible » et la dictee s'arretait (12/12).
async function voiceReopen(R, n) {
  n = n || 0;
  if (rec !== R) return;
  let ok = false;
  try { const r = await voiceOpenStream(R); ok = !!r.vid; } catch (e) { ok = false; }
  if (ok || rec !== R) return;
  if (n >= 12) { toast('Dictee interrompue (serveur injoignable)'); voiceOff(); return; }
  setTimeout(() => voiceReopen(R, n + 1), 2000);
}
