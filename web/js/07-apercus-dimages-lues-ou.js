'use strict';
// ---------- Apercus d'images (lues ou generees par Claude) + visionneuse ----------
// Chemin absolu d'image (C:\..., C:/..., /home/...), entre guillemets/backticks (espaces permis) ou nu.
const IMG_Q_RE = /[`"']((?:(?<![A-Za-z0-9])[A-Za-z]:[\\/]|\/)[^`"'\n<>|*?]+?\.(?:png|jpe?g|gif|webp))[`"']/gi;
const IMG_RE = /(?:(?<![A-Za-z0-9])[A-Za-z]:[\\/]|(?<![\w.:\/])\/)[^\s"'`<>|*?()\[\]]+?\.(?:png|jpe?g|gif|webp)(?!\w)/gi;
function imgPaths(text) {
  const out = []; // [position dans le texte, chemin] : les apercus suivent l'ordre du texte
  const add = (i, p) => { p = p.replace(/\\\\/g, '\\'); if (!out.some(x => x[1] === p || x[1].includes(p))) out.push([i, p]); };
  for (const m of String(text || '').matchAll(IMG_Q_RE)) add(m.index, m[1]);
  for (const m of String(text || '').matchAll(IMG_RE)) add(m.index, m[0]);
  return out.sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 24);
}
const imgUrl = p => '/api/img?t=' + encodeURIComponent(TOKEN) + '&p=' + encodeURIComponent(p);
function thumbsInto(box, paths, scope) {
  for (const p of paths) {
    if ((scope || box).querySelector('.thumbs img[data-p="' + CSS.escape(p) + '"]')) continue;
    const im = document.createElement('img');
    im.dataset.p = p; im.loading = 'lazy'; im.title = p; im.alt = '';
    im.onerror = () => { const bx = im.parentNode; im.remove(); if (bx && !bx.children.length) bx.remove(); }; // fichier absent : pas d'apercu casse
    im.src = imgUrl(p);
    box.appendChild(im);
  }
}
function addToolThumbs(paths) {
  paths = (paths || []).filter(p => !/(?:^|[\\/])kloni-(?:gg|cx)-[0-9a-f]+\.|[\\/]\.user_uploaded[\\/]/i.test(p));
  if (!paths.length) return;
  stick(() => {
    let box = conv.lastElementChild;
    if (!box || !box.classList.contains('thumbs')) box = el('div', 'thumbs');
    thumbsInto(box, paths, conv);
    if (box.children.length && box.parentNode !== conv) conv.appendChild(box);
  });
}
let lbList = [], lbI = 0;
function lbShow(i) {
  lbI = (i + lbList.length) % lbList.length;
  const p = lbList[lbI];
  $('#lb img').src = imgUrl(p); lbZoom(1, 0, 0);
  $('#lb figcaption').textContent = (lbList.length > 1 ? (lbI + 1) + ' / ' + lbList.length + '  \u00b7  ' : '') + p;
}
function lbOpen(img) {
  lbList = [...new Set([...conv.querySelectorAll('.thumbs img')].map(x => x.dataset.p))];
  $('#lb').classList.toggle('one', lbList.length < 2);
  $('#lb').classList.add('on');
  lbShow(Math.max(0, lbList.indexOf(img.dataset.p)));
}
function lbClose() { $('#lb').classList.remove('on'); $('#lb img').removeAttribute('src'); }
// Zoom a la molette (vers le curseur), glisser pour se deplacer une fois zoome, double-clic = taille normale
const lbz = { z: 1, x: 0, y: 0, drag: null };
function lbZoom(z, x, y) {
  Object.assign(lbz, { z, x, y });
  const im = $('#lb img');
  im.style.transform = z === 1 ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')';
  im.style.cursor = z > 1 ? 'grab' : 'zoom-in';
}
$('#lb').addEventListener('wheel', e => {
  if (!$('#lb').classList.contains('on')) return;
  e.preventDefault();
  const im = $('#lb img'), r = im.getBoundingClientRect();
  const cx = r.left + r.width / 2 - lbz.x, cy = r.top + r.height / 2 - lbz.y; // centre au repos
  const z2 = Math.min(12, Math.max(1, lbz.z * Math.exp(-e.deltaY * 0.0015)));
  if (z2 === 1) { lbZoom(1, 0, 0); return; }
  const lx = (e.clientX - cx - lbz.x) / lbz.z, ly = (e.clientY - cy - lbz.y) / lbz.z; // point sous le curseur, garde fixe
  lbZoom(z2, e.clientX - cx - lx * z2, e.clientY - cy - ly * z2);
}, { passive: false });
$('#lb img').addEventListener('mousedown', e => { if (lbz.z > 1) { e.preventDefault(); lbz.dragged = false; lbz.drag = { sx: e.clientX - lbz.x, sy: e.clientY - lbz.y }; $('#lb img').style.cursor = 'grabbing'; } });
addEventListener('mousemove', e => { if (lbz.drag) lbz.dragged = true; if (lbz.drag) lbZoom(lbz.z, e.clientX - lbz.drag.sx, e.clientY - lbz.drag.sy); });
addEventListener('mouseup', () => { if (lbz.drag) { lbz.drag = null; lbZoom(lbz.z, lbz.x, lbz.y); } });
$('#lb img').addEventListener('dblclick', e => {
  if (lbz.z > 1) { lbZoom(1, 0, 0); return; }
  const r = e.target.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  lbZoom(3, (cx - e.clientX) * 2, (cy - e.clientY) * 2);
});
document.addEventListener('click', e => { const im = e.target.closest && e.target.closest('.thumbs img'); if (im) { e.preventDefault(); lbOpen(im); } });
$('#lb').addEventListener('click', e => { if (lbz.dragged) { lbz.dragged = false; return; } if (e.target.id === 'lb' || e.target.tagName === 'FIGURE') lbClose(); }); // la fin d'un glisser n'est pas un clic
$('#lb .lbx').onclick = lbClose;
$('#lb .lbp').onclick = () => lbShow(lbI - 1);
$('#lb .lbn').onclick = () => lbShow(lbI + 1);
$('#agx').onclick = () => { $('#agentview').classList.remove('on'); agentOpen = null; };
// clic EN DEHORS du panneau du sous-agent = il se ferme (19/11) ; un clic sur une autre pastille d'agent bascule directement
document.addEventListener('mousedown', e => { const v = $('#agentview'); if (!v.classList.contains('on') || v.contains(e.target) || e.target.closest('.agchip, #lb, #zoom')) return; v.classList.remove('on'); agentOpen = null; });
addEventListener('keydown', e => { if (e.key === 'Escape' && $('#agentview').classList.contains('on') && !$('#lb').classList.contains('on')) { $('#agentview').classList.remove('on'); agentOpen = null; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
// Capture : visionneuse ouverte => Echap la ferme (et n'interrompt PAS Claude), fleches = navigation
addEventListener('keydown', e => {
  if (!$('#lb').classList.contains('on')) return;
  if (e.key === 'Escape') lbClose(); else if (e.key === 'ArrowLeft') lbShow(lbI - 1); else if (e.key === 'ArrowRight') lbShow(lbI + 1); else return;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
function aiThumbs(b) {
  const paths = imgPaths(b.text), wrap = b.e.parentNode;
  if (!paths.length || !wrap) return;
  if (!b.th) { b.th = el('div', 'thumbs'); wrap.insertBefore(b.th, b.e.nextSibling); }
  thumbsInto(b.th, paths, b.th);
}
function aiBlock(key) {
  let b = st.blocks[key];
  if (!b) {
    b = st.blocks[key] = { e: el('div', 'msg-ai'), text: '' };
    const wrap = el('div', 'ai-wrap');
    const cp = el('button', 'cpmsg', '\u2398'); cp.title = 'Copier cette réponse';
    cp.onclick = () => navigator.clipboard.writeText(b.text).then(() => toast('Réponse copiee'));
    wrap.appendChild(b.e); wrap.appendChild(cp); conv.appendChild(wrap);
  }
  return b;
}
let rafPending = new Set();
function renderBlock(b) {
  rafPending.add(b);
  if (rafPending.size === 1) setTimeout(() => requestAnimationFrame(() => {
    try { stick(() => { for (const x of rafPending) { try { x.e.innerHTML = md(x.text); } catch (e) { x.e.textContent = x.text; } aiThumbs(x); aiFiles(x); if (typeof richLinks === 'function') richLinks(x.e); } }); }
    finally { rafPending.clear(); }
  }), st && st.replaying ? 0 : 120);
}
let topStatus = '';
function setStatus(html, spin) {
  topStatus = html ? (spin ? '<span class="spin"></span>' : '') + html : '';
  const sub = $('#sub');
  if (topStatus) { sub.innerHTML = topStatus; sub.classList.add('busy'); } else { sub.classList.remove('busy'); sub.textContent = sub.dataset.base || ''; }
}
function note(text, cls) { stick(() => conv.appendChild(el('div', 'note ' + (cls || ''), esc(text)))); }

function showRecoveredQuota() {
  if (!cur || !st.quotaText || st.quotaHandled || typeof renderQuotaCard !== 'function') return;
  const s = sessions.find(x => x.id === cur);
  if (!s) return;
  renderQuotaCard({ engine: s.opencode ? 'opencode' : s.agy ? 'agy' : s.engine || 'claude',
    account: s.account, msg: st.quotaText, at: s.quotaAt || 0, recovered: true });
  st.quotaText = ''; st.quotaHandled = true;
}
function onEv(o) {
  if (st.pendingClear && !(o && o.type === 'kloni' && o.subtype === 'reset')) { if (typeof unmountInlineSettings === 'function') unmountInlineSettings(); conv.innerHTML = ''; st = newState(); st.gotReset = true; } // vidage differe (cf. « reset »)
  // Un événement quota explicite précède parfois le résultat. Une seule carte par tour.
  if (o.type === 'kloni' && ['reset', 'user'].includes(o.subtype)) st.quotaHandled = false;
  if (o.type === 'kloni' && ['quota', 'quota_state'].includes(o.subtype)) {
    st.quotaHandled = true; st.quotaText = '';
  }
  if (!st.quotaHandled && typeof qcReplayText === 'function') st.quotaText = qcReplayText(st.quotaText, o);
  if (o.type === 'kloni') {
    switch (o.subtype) {
      case 'reset':
        // 05/12 (l’auteur : « je rentre dans une session, tout a disparu, il reste la ligne d'actions ») : le fil n'est plus vide a la reception de « reset » ;
        // il n'est vide qu'au moment ou le premier evenement rejoue ARRIVE (voir le debut de onEv). Si le rejeu ne vient jamais (flux coupe, serveur fige), l'ecran reste.
        if (st.gotReset) st.pendingClear = true; else st.gotReset = true;
        initInfo = o.init; updateTop(o.info); break;
      case 'replay_end': {
        st.replaying = false; setWorking(o.status === 'working' || o.status === 'starting'); scrollEl.scrollTop = scrollEl.scrollHeight;
        agentsAfterReplay();
        // Session rouverte (rechargement, serveur relance) : l'historique relu ne contient pas l'evenement « result »,
        // donc « Tu peux fermer » n'etait plus vu. On relit le dernier texte de Claude s'il est apres le dernier message.
        // 19/11 : le serveur donne son etat (meme regle, sur le texte markdown) ; sinon (terminal) on relit le texte affiche
        if (typeof showNewsCard === 'function') setTimeout(showNewsCard, 250); // session vide : nouveautes de Claude Code (72)
        const last = [...conv.querySelectorAll('.msg-ai, .msg-user')].pop();
        const rr = st.replayResult; st.replayResult = null; // dernier resultat relu : barre de reponses une seule fois, seulement si le tour est fini et rien n'a suivi
        const idle = o.status !== 'working' && o.status !== 'starting' && o.status !== 'waiting';
        if (idle) showRecoveredQuota();
        if (cur && idle) {
          if (o.fin && (o.fin.close || o.fin.go || o.fin.pick || !(last && last.classList.contains('msg-ai')))) setFinOf(cur, { pick: o.fin.pick || '', close: o.fin.close, go: o.fin.go ? { send: o.fin.go, label: goLabel(o.fin.go), store: !!o.fin.store, ici: !!o.fin.ici, amp: !!o.fin.amp } : null });
          else if (last && last.classList.contains('msg-ai')) setFinOf(cur, finDeTour(last.innerText || last.textContent || ''));
          else setFinOf(cur, null); // 10/12 (revue Codex) : l'historique finit par TON message => l'ancien GO/Fermer garde en memoire est consomme
        } else if (cur) setFinOf(cur, null);
        updateSendBtn();
        if (idle && last && last.classList.contains('msg-ai')) {
          if (rr && !rr.is_error && rr.result) showReplies(rr.result);
          else if (o.fin && Array.isArray(o.fin.choices) && o.fin.choices.length) showReplies('', o.fin.choices, o.fin.pick || '');
          else showReplies(last.innerText || last.textContent || '');
        } else showReplies('');
        break;
      }
      case 'history_end': st.sepPending = true; break;
      case 'peer': stick(() => peerCard(o)); break; // message d'une autre session (23/11)
      case 'mode': if (initInfo) initInfo.permissionMode = o.mode; updateTop(); note('Mode : ' + modeLabel(o.mode)); break;
      case 'error_note': note(o.text, 'err'); break;
      case 'init': initInfo = initInfo && !(o.init.slash || []).length ? Object.assign({}, o.init, { slash: initInfo.slash }) : o.init; updateTop(); break; // vieux journal Google sans liste de commandes : garder celle recue a l'ouverture
      case 'user':
        // Fin d'une commande lancee en arriere-plan : Claude Code l'injecte comme un message « utilisateur »
        // (<task-notification>). Ce n'est PAS l’auteur qui parle : petite ligne grise a la place de la bulle.
        // Compte rendu intermediaire d'un sous-agent (SendMessage {to:"main"}) : ligne distincte « Agent X : ... », jamais une bulle de l'auteur.
        // Format suppose <teammate-message teammate_id=".." summary="..">texte</teammate-message> (non verifie sur un flux reel : si Claude Code
        // l'injecte autrement, la ligne n'apparait pas et le message s'affiche comme avant).
        if (/^\s*<teammate-message\b/.test(o.text || '')) {
          const t = o.text, at = k => ((t.match(new RegExp(k + '="([^"]*)"')) || [])[1] || ''), body = ((t.match(/<teammate-message[^>]*>([\s\S]*?)<\/teammate-message>/) || [])[1] || t).trim();
          const who = at('teammate_id') || at('teammate-id') || at('from') || at('sender') || '?';
          const sum = at('summary');
          stick(() => conv.appendChild(el('div', 'note agmsg', esc('Agent ' + who + ' : ' + (sum ? sum + '\n' : '') + body.slice(0, 1500)))));
          break;
        }
        if (/^\s*<task-notification>/.test(o.text || '')) {
          const t = o.text, g = k => ((t.match(new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>')) || [])[1] || '').trim();
          const sum = g('summary').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
          if (agentNotif(t)) break; // fin d'un sous-agent : sa carte passe a ✓ / ✕ (pas de ligne grise en plus)
          const ok = g('status') === 'completed' && !/exit code [1-9]/.test(sum);
          stick(() => conv.appendChild(el('div', 'note bgtask', (ok ? '⚙ ' : '⚠ ') + 'Tâche de fond terminée : ' + esc(sum.replace(/^Background command\s*/, '').slice(0, 300)))));
          break;
        }
        st.replayResult = null; // nouveau message utilisateur : le resultat d'un ancien tour ne vaut plus
        stick(() => {
          st.sepPending = false; // 23/11 : plus de ligne « historique au-dessus · suite dans KloniDesk » (elle revenait dans TOUTES les sessions a chaque relance du serveur et ne disait rien d'utile)
          if (/^\/clear\b/.test(o.text || '')) conv.appendChild(el('div', 'sep', '\u2014 contexte vide (/clear) \u2014'));
          conv.querySelectorAll('.replybar').forEach(b => b.remove()); // un message est parti : plus de reponses proposees
          // 03/12 : l'echo local (affiche tout de suite a l'envoi, 26-longs-textes) laisse la place au vrai message du serveur
          { const pe = [...conv.querySelectorAll('.msg-user.localecho')].find(x => x.kText === (o.text || '')); if (pe && !o.localEcho) pe.remove(); }
          const e = el('div', 'msg-user' + (o.localEcho ? ' localecho' : '')); e.dir = dirOf(o.text || '');
          for (const src of (o.images || [])) { if (!/^data:image\/(png|jpeg|gif|webp);base64,/.test(src)) continue; const im = document.createElement('img'); im.src = src; e.appendChild(im); }
          if (o.nimg > (o.images || []).length) e.appendChild(el('div', '', '[' + (o.nimg - (o.images || []).length) + ' image(s)]'));
          { const sf = typeof splitFileTags === 'function' ? splitFileTags(o.text) : { files: [], rest: o.text || '' }; if (sf.files.length) e.appendChild(userFileCards(sf.files)); if (sf.rest) e.appendChild(longText(sf.rest)); }
          e.dataset.prev = st.lastAsst || '';
          if (o.uuid) e.dataset.uuid = o.uuid;
          if (o.ts) e.dataset.ts = o.ts;
          e.kText = o.text || '';
          if (o.ts) { const tm = msgTime(o.ts); if (tm) e.appendChild(tm); } // heure d'envoi a cote de la bulle (23/11)
          const rb = el('button', 'rw', '\u21B6'); rb.title = 'Revenir en arriere a ce message'; rb.onclick = ev => { ev.stopPropagation(); rewindMenu(e, rb); };
          e.appendChild(rb);
          if (e.kText) {
            const cb = el('button', 'ucopy', '\u29C9'); cb.type = 'button'; cb.title = 'Copier ce message';
            cb.onclick = ev => {
              ev.stopPropagation();
              const t = e.kText || '';
              if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).catch(() => {});
              else { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (x) {} ta.remove(); }
              cb.textContent = '\u2713'; setTimeout(() => { cb.textContent = '\u29C9'; }, 1200);
              toast('Message copié');
            };
            e.appendChild(cb);
          }
          conv.appendChild(e);
        }); st.lastAi = null; if (!st.replaying) { setWorking(true); if (typeof updateQuotaCards === 'function') updateQuotaCards({ canceled: true }); } break;
      case 'perm': st.replayResult = null; conv.querySelectorAll('.replybar').forEach(b => b.remove()); stick(() => renderPerm(o.reqId, o.req)); break;
      case 'user_uuid': { const us = [...conv.querySelectorAll('.msg-user')].reverse().find(x => !x.dataset.uuid); if (us) us.dataset.uuid = o.uuid; break; }
      case 'perm_done': permDone(o.reqId, o.decision, o.answers); break;
      case 'stderr': if (!/^\s*$/.test(o.text)) note(o.text, 'warn'); break;
      case 'error': st.replayResult = null; conv.querySelectorAll('.replybar').forEach(b => b.remove()); note(o.text, 'err'); setWorking(false); break;
      case 'exit': st.replayResult = null; conv.querySelectorAll('.replybar').forEach(b => b.remove()); note('Processus Claude terminé (code ' + o.code + '). Le prochain message le relance en reprenant la conversation.', o.code ? 'warn' : ''); setWorking(false); break;
      case 'notice': note(o.text); break;
      case 'clok_header': if (typeof renderClokHeader === 'function') renderClokHeader(o); break;
      case 'quota': if (typeof renderQuotaCard === 'function') renderQuotaCard(o); else note(o.msg || 'Quota atteint'); break;
      case 'quota_state': if (typeof updateQuotaCards === 'function') updateQuotaCards(o); break;
      case 'review': note(o.text); if (cur && typeof canClose !== 'undefined') { canClose.delete(cur); if (!st.replaying) updateSendBtn(); } break; // 29/11 : relecteur (src/41-relecteur.js) retire « Fermer »
      case 'recap': loadRecap(); break; // fil de la session mis a jour (Haiku)
      case 'more': {
        const b = el('button', 'more', '\u2191 Afficher le debut de la conversation');
        b.onclick = () => { b.textContent = 'Chargement\u2026'; if (typeof loadEarlier === 'function') loadEarlier(); else openSession(cur, true); }; // 05/12 : sans tout recharger (67-debut-sans-clignoter.js)
        conv.appendChild(b); break;
      }
      case 'raw': note(o.text); break;
    }
    return;
  }
  if (o.type === 'stream_event') {
    if (o.parent_tool_use_id) return;
    const e = o.event;
    if (e.type !== 'message_start' && !st.curMsg) return;
    if (e.type === 'message_start') { st.curMsg = e.message.id; st.streamed[e.message.id] = true; conv.querySelectorAll('.replybar').forEach(b => b.remove()); setStatus(aiName() + ' écrit\u2026', true); }
    else if (e.type === 'content_block_start') {
      const cb = e.content_block;
      if (cb.type === 'text') aiBlock(st.curMsg + ':' + e.index);
      else if (cb.type === 'tool_use') { stick(() => ensureTool(cb.id, cb.name)); setStatus('Outil : ' + esc(shortName(cb.name)), true); }
      else if (cb.type === 'thinking') { setStatus(aiName() + ' reflechit\u2026', true); thinkStart(st.curMsg + ':' + e.index); }
    } else if (e.type === 'content_block_delta' && e.delta.type === 'thinking_delta') { thinkDelta(st.curMsg + ':' + e.index, e.delta.thinking || '');
    } else if (e.type === 'content_block_stop') { thinkEnd(st.curMsg + ':' + e.index);
    } else if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') {
      const b = aiBlock(st.curMsg + ':' + e.index); b.text += e.delta.text; renderBlock(b);
    }
    return;
  }
  if (o.type === 'assistant') {
    const m = o.message, live = st.streamed[m.id];
    if (!o.parent_tool_use_id) { st.replayResult = null; if (!st.replaying) conv.querySelectorAll('.replybar').forEach(b => b.remove()); }
    if (o.uuid && !o.parent_tool_use_id) st.lastAsst = o.uuid;
    if (!o.parent_tool_use_id && m.usage && m.model !== '<synthetic>') { const u = m.usage; st.ctxUsed = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); if (!st.replaying) updateTop(); }
    for (const c of (m.content || [])) {
      if (o.parent_tool_use_id) {
        const p = st.tools[o.parent_tool_use_id];
        if (p && c.type === 'tool_use') p.e.querySelector('.subs').appendChild(el('div', 'sub', esc(shortName(c.name) + '  ' + toolSummary(c.name, c.input))));
        const a = agentFor(o.parent_tool_use_id);
        if (c.type === 'tool_use') agentPush(a, { k: 'tool', name: c.name, input: c.input });
        else if (c.type === 'text' && c.text.trim()) agentPush(a, { k: 'text', text: c.text });
        renderAgents();
        continue;
      }
      if (c.type === 'text' && !live) {
        const k = m.id + ':' + c.text.length + ':' + c.text.slice(0, 40);
        if (st.seenText[k]) continue; st.seenText[k] = 1;
        const b = aiBlock(k); b.text = c.text; renderBlock(b);
      }
      else if (c.type === 'tool_use') stick(() => fillTool(c.id, c.name, c.input));
      else if (c.type === 'thinking' && !live) thinkReplay(c.thinking);
    }
    return;
  }
  if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
    if (o.parent_tool_use_id) { // resultat d'un outil DANS un sous-agent
      const a = agentFor(o.parent_tool_use_id);
      for (const b of o.message.content) if (b.type === 'tool_result') agentPush(a, { k: 'res', text: resultText(b.content) });
      return;
    }
    for (const b of o.message.content) if (b.type === 'tool_result') toolResult(b);
    return;
  }
  if (o.type === 'system') {
    if (o.subtype === 'api_retry') setStatus('Nouvel essai API (' + o.attempt + '/' + o.max_retries + ')\u2026', true);
    else if (o.subtype === 'status' && o.status === 'requesting') { if (!st.replaying) conv.querySelectorAll('.replybar').forEach(b => b.remove()); setStatus('Envoi a ' + aiName() + '\u2026', true); }
    else if (o.subtype === 'hook_started' && !st.replaying) setStatus('Hook : ' + esc(o.hook_name || ''), true);
    else if (o.subtype === 'hook_response' && !st.replaying && st.status !== 'working') setStatus('');
    else if (o.subtype === 'compact_boundary') note('Conversation compactee.');
    else if (/^task_(started|progress|notification|updated)$/.test(o.subtype || '')) agentTask(o); // etat reel des sous-agents
    return;
  }
  if (o.type === 'rate_limit_event') { st.rate = o.rate_limit_info; updateTop(); return; }
  if (o.type === 'result') {
    if (o.modelUsage) for (const k in o.modelUsage) if (o.modelUsage[k].contextWindow) st.ctxWin = o.modelUsage[k].contextWindow;
    if (!st.replaying) { updateTop(); if (typeof loadQs === 'function') loadQs(); }
    if (o.permission_denials && o.permission_denials.length) {
      const names = o.permission_denials.map(d => shortName(d.tool_name || '?') + (d.tool_input && (d.tool_input.command || d.tool_input.file_path) ? ' (' + (d.tool_input.command || d.tool_input.file_path).slice(0, 120) + ')' : ''));
      const pm = initInfo ? initInfo.permissionMode : '?';
      // En « tout autoriser », un refus ne vient JAMAIS du mode : c'est un hook du depot (garde PROJET) ou une protection
      // de Claude Code (ex. confidentialite : fichier qui contient l'e-mail du compte). Changer de mode n'y change rien.
      // 23/11 : refus de la garde « expliquer avant de demander » (ask-explain-guard.py) = pas une panne, Claude reprend et explique
      const onlyAsk = o.permission_denials.every(d => d.tool_name === 'AskUserQuestion');
      const why = onlyAsk
        ? 'Claude a voulu ouvrir une fenêtre de questions sans avoir d’abord expliqué le sujet par écrit : la garde l’a renvoyé écrire l’explication. Rien à faire de ton côté.'
        : pm === 'bypassPermissions'
        ? 'Mode « tout autoriser » : ce refus vient d’une garde (hook du dépôt ou protection de Claude Code), pas du mode. Claude a vu la raison et contourne d’habitude avec un autre outil (Read / Grep).'
        : 'Mode actuel : ' + esc(pm) + '. Pour autoriser, ouvrez une nouvelle session avec un autre mode.';
      // 17/12 : replie par defaut (une ligne) ; le detail et la raison s'ouvrent au clic
      const first = names[0].length > 90 ? names[0].slice(0, 89) + '\u2026' : names[0];
      stick(() => conv.appendChild(el('details', 'deny', '<summary><b>Refus\u00e9</b> \u00b7 ' + esc(first) + (names.length > 1 ? ' <i>+' + (names.length - 1) + '</i>' : '') + '</summary>' + names.map(esc).join('<br>') + '<br><span class="note">' + why + '</span>')));
    }
    if (o.is_error && o.terminal_reason !== 'aborted_streaming') { if (o.subtype === 'error_during_execution' && Date.now() - (window.intAt || 0) < 30000) note('Tour interrompu par toi. Écris « continue » pour reprendre.'); else note('Erreur : ' + (o.result || o.subtype || ''), 'err'); } // interruption voulue : pas d'« erreur »
    if (o.terminal_reason === 'aborted_streaming') note('Interrompu.');
    for (const id in st.tools) { const t = st.tools[id], s = t.e.querySelector('.st'); t.done = true; if (s.classList.contains('run')) { s.className = 'st'; s.textContent = ''; } }
    for (const g of st.groups.values()) updateGroup(g);
    if (!st.replaying) { setWorking(false); refreshStatus(); if (document.hidden && !curChantier()) { document.title = '\u25CF ' + APP_NAME; } }
    // \u00AB Tu peux fermer \u00BB dans la reponse finale = bouton pour fermer la session (avec les 5 s d'annulation habituelles)
    // => le bouton Envoyer devient \u00ab Fermer \u00bb tant que la saisie est vide (ecrire ou dicter le remet en Envoyer)
    // 19/11 : « attend ton GO » => le bouton devient GO ; « tu peux fermer » => Fermer (meme regle que le serveur : 00-fin-de-tour.js)
    // 10/12 : pendant la RELECTURE, chaque ancien tour basculait le bouton GO/Envoyer et la barre de reponses (clignotement
    // a l'ouverture d'une grosse session) : on garde seulement le dernier resultat, applique une fois a replay_end.
    if (st.replaying) { st.replayResult = o; return; }
    showRecoveredQuota();
    if (cur) setFinOf(cur, o.is_error ? null : finDeTour(o.result || ''));
    updateSendBtn();
    showReplies(o.is_error ? '' : o.result || ''); // la derniere reponse gagne
    return;
  }
}
function setWorking(w) {
  st.status = w ? 'working' : 'idle';
  document.body.classList.toggle('working', w);
  if (typeof updateSendBtn === 'function') updateSendBtn(); // GO / Fermer seulement quand Claude a fini
  if (w) document.querySelectorAll('#conv .replybar').forEach(b => b.remove()); // Claude repart : les reponses proposees ne valent plus
  if (w) setStatus(aiName() + ' travaille\u2026', true); else setStatus('');
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = APP_NAME; });

// Un espace avant le numéro conserve le libellé complet dans la barre du haut (textContent).
function modelTile(label, id, description) {
  const name = String(label).trim();
  const suffix = name.match(/\s+v?(\d+(?:\.\d+)*)(?: G)?$/i);
  const number = suffix?.[1] || String(id || '').match(/(?:gpt|gemini)-(\d+(?:\.\d+)?)/i)?.[1]
    || String(description || '').match(/\b(\d+\.\d+)\b/)?.[1]
    || String(id || '').match(/(?:opus|sonnet|haiku|fable)-(\d+)-(\d{1,2})\b/i)?.slice(1).join('.');
  const title = suffix ? name.slice(0, suffix.index) : name;
  return '<span class="model-name" data-noi18n>' + esc(title) + '</span>' +
    (number ? '<small class="model-version" data-noi18n> ' + esc(number) + '</small>' : '');
}
function updateTop(info) {
  const hb = $('#homebtn'); if (hb) hb.classList.toggle('on', !cur && !liveSid);
  const s = info || sessions.find(x => x.id === cur) || {};
  const sb = $('#sidechatbtn'); if (sb) { if (cur && s.sideN > 0) sb.dataset.n = String(s.sideN); else delete sb.dataset.n; }
  const live = !cur && liveSid;
  $('#ttl').textContent = s.title || APP_NAME;
  $('#ttl').dir = dirOf(s.title || '');
  const sub = [];
  if (s.cwd) sub.push(shortCwd(s.cwd));
  if (live) sub.push('terminal \u00b7 lecture seule');
  $('#sub').dataset.base = sub.join(' \u00b7 ');
  if (!topStatus) $('#sub').textContent = $('#sub').dataset.base;
  // modele (et teinte du fil)
  const famNow = famOf(cur ? (s.model || (initInfo && initInfo.model) || '') : live ? (info && info.model) || '' : '') || (/fable/i.test(s.model || '') ? 'fable' : '');
  if (famNow) document.body.dataset.model = famNow; else delete document.body.dataset.model;
  const seg = $('#seg');
  // session Codex : pas de choix Opus/Sonnet ni de mode (Codex tourne tout autorise, modele de sa config)
  const isCx = s.engine === 'codex';
  const isGg = isCx && s.agy; // session sur un modele Google (agy) : les modeles Google a la place de ceux de Codex
  const isOc = isCx && s.opencode; // session OpenCode ACP (51-opencode.js)
  seg.style.display = cur && (!isCx || isGg || isOc || (meta.codexModels || []).length) ? '' : 'none';
  // session Codex : les modeles de Codex (cache de Codex, ceux proposes) a la place d'Opus / Sonnet
  if (cur && isOc) {
    const cm = s.model || '';
    const ocMs = (meta.opencodeModels && meta.opencodeModels.length) ? meta.opencodeModels : [{ id: cm || 'opencode/big-pickle', label: 'OpenCode', name: cm || 'OpenCode', tier: 2 }];
    seg.innerHTML = ocMs.map(m => '<button class="codex ' + (m.tier === 1 ? 'gg-neon' : m.tier === 3 ? 'gg-hydrogen' : 'cx-sol') + (m.id === cm ? ' on' : '') + '" data-id="' + esc(m.id) + '" data-sub="' + esc(m.isGoogle ? 'Ultra bonus' : 'OpenCode') + '" title="' + esc(m.name || m.id) + '">' + modelTile(m.label || m.id, m.id, m.name) + '</button>').join('');
    seg.querySelectorAll('button').forEach(b => bindModelGestures(b,
      async () => {
        if (b.classList.contains('on')) return;
        seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        const so = sessions.find(x => x.id === cur); if (so) so.model = b.dataset.id;
        await api('/api/control', { id: cur, model: b.dataset.id });
        toast('Modèle OpenCode : ' + b.title);
        updateTop();
      },
      e => { if (cur && typeof engHandoff === 'function') { e.stopPropagation(); engHandoff('oc:' + b.dataset.id); } }
    ));
  } else if (cur && isGg) {
    const cm = s.model || '', isGCl = /claude|gpt/i.test(cm);
    const ggFam = m => /orchestrator/i.test(m) ? 'orch' : /neon/i.test(m) ? 'neon' : /carbon/i.test(m) ? 'carbon' : /hydrogen/i.test(m) ? 'hydrogen' : /helium/i.test(m) ? 'helium' : /opus/i.test(m) ? 'opus' : /sonnet/i.test(m) ? 'sonnet' : m;
    const cf = ggFam(cm);
    seg.innerHTML = ggShown(isGCl ? 'cl' : 'gem').map(([cls, lbl, mid, tip, sub2]) => '<button class="codex ' + cls + (ggFam(mid) === cf ? ' on' : '') + '" data-id="' + esc(mid) + '" data-sub="' + esc(sub2 || '') + '" title="' + esc(tip) + '">' + modelTile(lbl, mid, tip) + '</button>').join('');
    seg.querySelectorAll('button').forEach(b => bindModelGestures(b,
      async () => {
        if (b.classList.contains('on')) return;
        seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        const so = sessions.find(x => x.id === cur); if (so) so.model = b.dataset.id;
        await api('/api/control', { id: cur, model: b.dataset.id });
        toast('Modèle Google : ' + b.title);
        updateTop();
      },
      e => { if (cur && typeof engHandoff === 'function') { e.stopPropagation(); engHandoff('gg:' + b.dataset.id); } }
    ));
  } else if (cur && isCx) {
    // Ordre de puissance : le plus fort a gauche (Astra > Sol > Terra > Luna)
    const curM = s.model && s.model !== 'codex' ? s.model : meta.codexDefault || '';
    const ver = x => Number((x.slug.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    const FAM = [['astra', 'le plus fort'], ['sol', 'puissant'], ['terra', 'équilibré'], ['luna', 'rapide']];
    const pick = FAM.map(([f, sub]) => { const m = (meta.codexModels || []).filter(x => new RegExp('-' + f + '$', 'i').test(x.slug)).sort((a, b) => ver(b) - ver(a))[0]; return m && { f, sub, m }; }).filter(Boolean);
    const curFam = (FAM.find(([f]) => new RegExp('-' + f + '$', 'i').test(curM)) || [''])[0];
    seg.innerHTML = pick.map(({ f, sub, m }) => '<button class="codex cx-' + f + (f === curFam ? ' on' : '') + '" data-id="' + esc(m.slug) + '" data-sub="' + sub + '" title="' + esc(m.name) + '">' + modelTile(f[0].toUpperCase() + f.slice(1), m.slug, m.name) + '</button>').join('');
    seg.querySelectorAll('button').forEach(b => bindModelGestures(b,
      async () => {
        if (b.classList.contains('on')) return;
        seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        const so = sessions.find(x => x.id === cur); if (so) so.model = b.dataset.id;
        await api('/api/control', { id: cur, model: b.dataset.id }); toast('Modèle Codex : ' + b.title + ' (au prochain message)');
      },
      e => {
        if (cur && typeof engHandoff === 'function') {
          e.stopPropagation();
          const fam = (FAM.find(([f]) => new RegExp('-' + f + '$', 'i').test(b.dataset.id)) || [''])[0];
          if (fam) engHandoff('cx:' + fam);
        }
      }
    ));
  }
  { const mb0 = $('#modebtn'); if (mb0) mb0.style.visibility = (isCx && !isGg && !isOc) ? 'hidden' : ''; }
  if (cur && !isCx) {
    const curModel = (s.model || (initInfo && initInfo.model) || '').toLowerCase();
    const order = { fable: 0, opus: 1, sonnet: 2, haiku: 3 }; // du plus fort a gauche au plus leger a droite
    seg.innerHTML = (meta.models || []).slice().sort((a, b) => (order[a.key] ?? 9) - (order[b.key] ?? 9)).map(m => '<button class="' + m.key + (curModel.includes(m.key) ? ' on' : '') + '" data-id="' + esc(m.id) + '" data-sub="' + ({ fable: 'le plus fort', opus: 'puissant', sonnet: 'équilibré', haiku: 'rapide' }[m.key] || '') + '" title="' + esc(m.name) + '">' + modelTile(m.name.split(' ')[0], m.id, m.name) + '</button>').join('');
    seg.querySelectorAll('button').forEach(b => bindModelGestures(b,
      async () => {
        if (b.classList.contains('on')) return;
        seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        document.body.dataset.model = famOf(b.dataset.id) || '';
        const so = sessions.find(x => x.id === cur); if (so) so.model = b.dataset.id;
        await api('/api/control', { id: cur, model: b.dataset.id });
        toast('Modele : ' + b.title);
      },
      e => {
        if (cur && typeof engHandoff === 'function') {
          e.stopPropagation();
          const key = ['fable', 'opus', 'sonnet', 'haiku'].find(k => b.classList.contains(k));
          if (key && launchItems.some(i => i.key === key)) engHandoff(key);
          else if (b.dataset.id) engHandoff('opus', undefined, { modelOverride: b.dataset.id, labelOverride: b.textContent.trim() });
        }
      }
    ));
  }
  // reflexion de la session : CURSEUR adapte au moteur (Claude, Codex, Google, OpenCode)
  { const er = $('#effrow'), es = $('#effseg');
    const ggOrch = isGg && /orchestrator/i.test(s.model || '');
    er.style.display = cur ? '' : 'none';
    if (cur && ggOrch) {
      es.innerHTML = '<div class="effwarn">Orchestrator choisit automatiquement la réflexion du planificateur et de l’exécuteur.</div>';
      $('#effname').textContent = '';
    } else if (cur && !es.classList.contains('drag')) {
      const ggNoX = isGg && /carbon|claude/i.test(s.model || '');
      const cxNoUltra = isCx && !isGg && !isOc && /luna/i.test(s.model || '');
      const LV = isOc
        ? [['auto', 'Auto', 'Réglage par défaut d’OpenCode', '#7a8794'], ['low', 'Basse', 'répond vite, réfléchit peu', '#4f8fd6'], ['medium', 'Moyenne', 'équilibre vitesse / réflexion', '#2a9d8f'], ['high', 'Haute', 'réfléchit bien avant d’agir', '#d9a21b'], ['xhigh', 'Très haute', 'réflexion maximale, plus lent', '#e07a2e']]
        : isGg
        ? [['low', 'Basse', 'répond vite, réfléchit peu', '#4f8fd6'], ['medium', 'Moyenne', 'équilibre vitesse / réflexion', '#2a9d8f'], ['high', 'Haute', 'réfléchit bien avant d’agir', '#d9a21b']].concat(ggNoX ? [] : [['xhigh', 'Très haute', 'réflexion maximale (Extra)', '#e07a2e']])
        : [['auto', 'Auto', 'Décide seul quand réfléchir', '#7a8794'], ['low', 'Basse', 'répond vite, réfléchit peu', '#4f8fd6'], ['medium', 'Moyenne', 'équilibre vitesse / réflexion', '#2a9d8f'], ['high', 'Haute', 'réfléchit bien avant d’agir', '#d9a21b'], ['xhigh', 'Très haute', 'réfléchit longtemps', '#e07a2e'], ['max', 'Max', 'réflexion maximale, plus lent', '#d64545']].concat(isCx && !cxNoUltra ? [['ultra', 'Ultra', 'Codex : réflexion la plus poussée, très lent', '#9b2c8f']] : []);
      const ggBase = isGg ? String(s.model || 'gemini-4-neon-high').replace(/-(low|medium|high|xhigh)$/, '') : '';
      const cxFam = (isCx && !isGg && !isOc) ? (/astra/i.test(s.model || '') ? 'astra' : /sol/i.test(s.model || '') ? 'sol' : /terra/i.test(s.model || '') ? 'terra' : /luna/i.test(s.model || '') ? 'luna' : 'sol') : '';
      const ggEffNow = isGg ? ((s.effort && s.effort !== 'auto' ? s.effort : ((s.model || '').match(/-(low|medium|high|xhigh)$/) || [])[1]) || (/hydrogen/i.test(s.model || '') ? 'medium' : 'high')) : (s.effort || 'auto');
      const ix = v => { const k = LV.findIndex(x => x[0] === v); return k >= 0 ? k : (isGg ? LV.length - 1 : 0); };
      const fam = famOf(s.model || (initInfo && initInfo.model) || '') || '';
      const famName = isOc ? 'OpenCode' : isGg
        ? ({ 'gemini-4-neon': 'Neon', 'gemini-4-carbon': 'Carbon', 'gemini-4-hydrogen': 'Hydrogen', 'gemini-helium': 'Helium' }[ggBase] || (/^claude-opus-/i.test(ggBase) ? 'Opus G' : /^claude-sonnet-/i.test(ggBase) ? 'Sonnet G' : 'ce modèle'))
        : (isCx ? ({ astra: 'Astra', sol: 'Sol', terra: 'Terra', luna: 'Luna' }[cxFam] || 'Codex')
          : ({ fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' }[fam] || 'ce modèle'));
      let dflt = s.effortDefault || (isGg ? (/hydrogen/i.test(s.model || '') ? 'medium' : 'high') : 'auto');
      es.innerHTML = '<div class="effhd"><div class="effnow"><b></b><small></small></div><button class="effdef" title="Les nouvelles sessions ' + esc(famName) + ' démarreront avec ce niveau"></button></div>'
        + '<input type="range" class="effr" min="0" max="' + (LV.length - 1) + '" step="1">'
        + '<div class="efflab">' + LV.map((x, i) => '<span data-i="' + i + '">' + x[1] + '</span>').join('') + '</div>'
        + '<div class="effwarn">' + (isGg || isOc ? 'Appliqué immédiatement à cette session.' : isCx ? 'Pris en compte au prochain message.' : 'Changer en cours de session recalcule le cache (un peu plus cher sur le message suivant).') + '</div>';
      const r = es.querySelector('.effr'), now = es.querySelector('.effnow'), db = es.querySelector('.effdef');
      es.classList.toggle('cx-hide-def', !!isOc);
      const paint = i => {
        const x = LV[i];
        es.style.setProperty('--ec', x[3]); es.style.setProperty('--ep', (100 * i / Math.max(1, LV.length - 1)) + '%');
        now.querySelector('b').textContent = x[1]; now.querySelector('small').textContent = x[2];
        es.querySelectorAll('.efflab span').forEach((sp, k) => sp.classList.toggle('on', k === i));
        const isDef = x[0] === dflt;
        db.classList.toggle('on', isDef);
        db.textContent = isDef ? '★ Par défaut ' + famName : '☆ Mettre par défaut';
      };
      const i0 = ix(ggEffNow); r.value = i0; paint(i0);
      $('#effname').textContent = ' · ' + LV[i0][1].toLowerCase();
      const commit = async v => {
        const so = sessions.find(x => x.id === cur); if (so) { so.effortOwn = true; so.effort = v; }
        $('#effname').textContent = ' · ' + LV[ix(v)][1].toLowerCase();
        await api('/api/control', { id: cur, effort: v }); toast('Réflexion : ' + LV[ix(v)][1]);
      };
      r.addEventListener('pointerdown', () => es.classList.add('drag'));
      r.addEventListener('input', () => paint(+r.value));
      r.addEventListener('change', () => { es.classList.remove('drag'); commit(LV[+r.value][0]); });
      r.addEventListener('pointerup', () => setTimeout(() => es.classList.remove('drag'), 50));
      es.querySelectorAll('.efflab span').forEach(sp => sp.onclick = ev => { ev.stopPropagation(); r.value = sp.dataset.i; paint(+r.value); commit(LV[+r.value][0]); });
      // ★ Par defaut : reglage par modele pour Claude, Codex ET Google
      db.onclick = async ev => {
        ev.stopPropagation();
        const v = LV[+r.value][0];
        try {
          const st = await api('/api/settings');
          let w;
          if (isGg) {
            if (!ggBase) return;
            w = await api('/api/settings', { ggEfforts: { [ggBase]: v } });
          } else if (isCx) {
            if (!cxFam) return;
            w = await api('/api/settings', { cxEfforts: { [cxFam]: v === 'auto' ? '' : v } });
          } else {
            if (!fam) return;
            const models = (st.models || []).map(m => m.key === fam ? Object.assign({}, m, { effort: v === 'auto' ? '' : v }) : m);
            w = await api('/api/settings', { models });
          }
          if (w && w.error) return toast(w.error);
          dflt = v; const so = sessions.find(x => x.id === cur); if (so) so.effortDefault = v;
          paint(+r.value); toast('Réflexion par défaut ' + famName + ' : ' + LV[+r.value][1]);
        } catch (e) { toast('Réglage non enregistré'); }
      };
    } else if (!cur) $('#effname').textContent = '';
  }
  if (typeof phonePlaceholder === 'function') phonePlaceholder(); // « Ecrire a Codex » dans une session Codex
  // mode
  const mb = $('#modebtn');
  mb.style.display = cur ? '' : 'none';
  if (cur) { const m = (initInfo && initInfo.permissionMode) || s.mode || 'bypassPermissions'; mb.dataset.m = m; mb.textContent = MODE_SHORT[m] || m; mb.title = 'Permissions : ' + modeLabel(m) + ' \u2014 clic : choisir le mode (Maj+Tab = mode suivant)'; }
  // Remote Control : bouton direct a gauche de la barre du haut, uniquement pour Claude, desactive par defaut
  const rcb = $('#rcbtn');
  if (rcb) {
    const showRc = (cur && !isCx) || (!cur && !!live);
    rcb.style.display = showRc ? '' : 'none';
    rcb.style.visibility = '';
    const rcOn = cur ? !!s.rc : !!(info && info.rcLive);
    rcb.classList.toggle('on', rcOn);
    if (rcb.setAttribute) rcb.setAttribute('aria-pressed', rcOn ? 'true' : 'false');
    rcb.disabled = !cur;
    rcb.title = cur ? (rcOn ? 'Remote Control actif : clic = ouvrir sur claude.ai, 2e clic = couper' : 'Activer Remote Control (piloter depuis claude.ai / le téléphone)') : (rcOn ? 'Remote Control actif dans le terminal' : 'Remote Control inactif dans le terminal');
  }
}

// Renommer la session : double-clic sur le titre, Entree pour valider, Echap pour annuler
$('#ttl').addEventListener('dblclick', () => {
  if (!cur) return;
  const t = $('#ttl'), old = t.textContent;
  t.contentEditable = 'true'; t.focus();
  document.getSelection().selectAllChildren(t);
  const done = async ok => {
    t.contentEditable = 'false'; t.onkeydown = null; t.onblur = null;
    const v = t.textContent.trim();
    if (ok && v && v !== old) { await api('/api/rename', { id: cur, title: v }); toast('Session renommee'); } else t.textContent = old;
  };
  t.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } };
  t.onblur = () => done(true);
});

// Heure d'un message envoye (23/11) : « 19:42 », « hier 19:42 » ou « 21/11 19:42 » ; date complete au survol
function msgTime(ts) {
  const d = new Date(ts); if (isNaN(d)) return null;
  const now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const txt = diff === 0 ? hm : diff === 1 ? 'hier ' + hm : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' + hm;
  const t = el('time', 'mtime'); t.textContent = txt; t.dateTime = d.toISOString();
  t.title = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' à ' + hm;
  return t;
}

// Message d'une autre session Claude (23/11) : UNE carte par message, « en attente » (dans la file de la session, lu au tour suivant)
// puis « lu » quand Claude l'a recu (meme cle). Le texte se replie au-dela de 6 lignes, clic = deplier.
function peerCard(o) {
  let c = conv.querySelector('.peermsg[data-key="' + CSS.escape(o.key || '') + '"]');
  if (!c) {
    c = el('div', 'peermsg'); c.dataset.key = o.key || '';
    c.innerHTML = '<div class="pmh"><span class="pmi">📨</span><b></b><span class="pms"></span><time></time></div><div class="pmt" dir="auto"></div>';
    c.querySelector('b').textContent = 'Message de la session ' + (o.from || '?');
    c.querySelector('.pmt').textContent = o.text || '';
    c.onclick = () => c.classList.toggle('open');
    conv.appendChild(c);
  }
  const lu = o.state === 'lu';
  c.classList.toggle('lu', lu);
  const st = c.querySelector('.pms'); st.textContent = lu ? 'lu par Claude' : 'en attente';
  st.title = lu ? 'Claude a reçu ce message' : 'Dans la file de la session : il sera lu dès qu’elle reprend la main (par exemple quand tu réponds à sa question)';
  if (o.ts) { const d = new Date(o.ts); if (!isNaN(d)) c.querySelector('time').textContent = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }
}
