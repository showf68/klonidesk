'use strict';
// ---------- « Ce qui t'attend » (29/11, « go tout ») ----------
// Avec ~10 sessions, l’auteur cherchait laquelle l'attend. Un bouton en haut (« ⏳ N », cache a 0) ouvre UN ecran qui regroupe
// toutes les demandes de toutes les sessions : autorisations et questions (repondre en un appui), GO en attente (bouton GO,
// SAUF « GO Store » : seulement « Ouvrir », regle Store), sessions finies. Idee prise a Collie (« Asks ») et agent-os (« Needs you »).
// Donnees : la liste deja recue (aucune requete de plus) ; reponses par les memes routes que la page (/api/perm, /api/send).
if (!EMBED) {
  const btn = el('button', 'tbtn waitbtn', '⏳'); btn.id = 'waitbtn'; btn.title = 'Ce qui t’attend : toutes les demandes de toutes les sessions'; btn.style.display = 'none';
  const anchor = $('#morebtn'); anchor.parentNode.insertBefore(btn, anchor);
  const pane = el('div', 'waitpane'); pane.id = 'waitpane'; document.body.appendChild(pane);
  let open = false;
  const items = () => {
    const out = [];
    for (const d of (typeof window.kClokAmpPending === 'function' ? window.kClokAmpPending() : [])) {
      out.push({ amp: d, kind: 'amp', rank: 0 });
    }
    for (const s of (typeof sessions !== 'undefined' ? sessions : [])) {
      if (s.later) continue;
      if (s.status === 'waiting' && s.ask) out.push({ s, kind: s.ask.question ? 'q' : 'perm', rank: 0 });
      else if (s.askGo && s.status !== 'working' && s.status !== 'starting') out.push({ s, kind: s.askGoStore ? 'store' : 'go', rank: 1 });
      else if (s.canClose && s.status !== 'working') out.push({ s, kind: 'done', rank: 2 });
    }
    return out.sort((a, b) => a.rank - b.rank);
  };
  const act = async (fn, okMsg) => { try { const r = await fn(); if (r && r.error) toast(r.error); else if (okMsg) toast(okMsg); } catch (e) { toast('Échec : ' + e.message); } setTimeout(render, 300); };
  function card(it) {
    if (it.kind === 'amp') {
      const d = it.amp, c = el('div', 'wcard w-amp');
      const head = el('div', 'wh');
      const wt = el('span', 'wtitle', esc(d.subject || ('Décision #' + d.id))); wt.dir = dirOf(d.subject || '');
      head.appendChild(wt);
      head.appendChild(el('span', 'wkind', 'Décision CLOK'));
      head.onclick = () => { closePane(); if (typeof window.openClokAmp === 'function') window.openClokAmp(d); };
      c.appendChild(head);
      const qt = el('div', 'wtext', esc(d.question || '')); qt.dir = dirOf(d.question || '');
      c.appendChild(qt);
      const row = el('div', 'wact');
      const reco = (d.options || []).find(o => o.recommended && o.key !== 'silent_close');
      if (reco && typeof window.clokAmpQuickDecide === 'function') {
        const rb = el('button', 'wb ok', '✓ Recommandé');
        rb.title = reco.label;
        rb.onclick = () => act(() => window.clokAmpQuickDecide(d, reco.key, ''), '');
        row.appendChild(rb);
      }
      if (typeof window.clokAmpTakeOver === 'function') {
        const tb = el('button', 'wb go', 'Je m’en occupe');
        tb.onclick = () => { closePane(); window.clokAmpTakeOver(d, ''); };
        row.appendChild(tb);
      }
      const o = el('button', 'wb', 'Ouvrir'); o.onclick = () => { closePane(); if (typeof window.openClokAmp === 'function') window.openClokAmp(d); }; row.appendChild(o);
      c.appendChild(row);
      return c;
    }
    const s = it.s, c = el('div', 'wcard w-' + it.kind);
    const head = el('div', 'wh'); head.appendChild(el('span', 'wtitle', esc(s.title || 'Session'))); 
    head.appendChild(el('span', 'wkind', { perm: 'Autorisation', q: 'Question', go: 'Attend ton GO', store: 'GO Store', done: 'Fini · tu peux fermer' }[it.kind]));
    head.onclick = () => { closePane(); openSession(s.id); };
    c.appendChild(head);
    const row = el('div', 'wact');
    if (it.kind === 'perm' || it.kind === 'q') {
      c.appendChild(el('div', 'wtext', esc(s.ask.text || s.ask.tool || '')));
      if (it.kind === 'q' && s.ask.options && s.ask.options.length) for (const o of s.ask.options) { const b = el('button', 'wb', esc(o)); b.onclick = () => act(() => api('/api/perm', { id: s.id, reqId: s.ask.reqId, decision: 'allow', answers: { [s.ask.question]: o } }), 'Réponse envoyée'); row.appendChild(b); }
      if (it.kind === 'perm') { const y = el('button', 'wb ok', 'Oui'); y.onclick = () => act(() => api('/api/perm', { id: s.id, reqId: s.ask.reqId, decision: 'allow' }), 'Autorisé'); const n = el('button', 'wb no', 'Non'); n.onclick = () => act(() => api('/api/perm', { id: s.id, reqId: s.ask.reqId, decision: 'deny', message: "L'utilisateur a refuse depuis « Ce qui t'attend »." }), 'Refusé'); row.appendChild(y); row.appendChild(n); }
    } else if (it.kind === 'go') {
      const g = el('button', 'wb go', esc(goLabel(s.askGo))); g.onclick = () => act(() => api('/api/send', { id: s.id, text: s.askGo, browser: typeof myMachine === 'function' ? myMachine() : undefined }), 'Envoyé : ' + goLabel(s.askGo)); row.appendChild(g);
    }
    const o = el('button', 'wb', 'Ouvrir'); o.onclick = () => { closePane(); openSession(s.id); }; row.appendChild(o);
    c.appendChild(row);
    return c;
  }
  function render() {
    const list = items(), n = list.filter(x => x.kind !== 'done').length;
    btn.style.display = list.length ? '' : 'none'; btn.textContent = '⏳ ' + (n || list.length); btn.classList.toggle('hot', n > 0);
    if (!open) return;
    pane.replaceChildren();
    const top = el('div', 'wtop'); top.appendChild(el('b', '', 'Ce qui t’attend')); const x = el('button', 'wb', 'Fermer'); x.onclick = closePane; top.appendChild(x); pane.appendChild(top);
    if (!list.length) pane.appendChild(el('div', 'wempty', 'Rien ne t’attend.'));
    for (const it of list) pane.appendChild(card(it));
  }
  function closePane() { open = false; pane.classList.remove('on'); }
  btn.onclick = () => { open = !open; pane.classList.toggle('on', open); render(); };
  let sig = '';
  setInterval(() => {
    const ss = typeof sessions !== 'undefined' ? sessions : [];
    const aa = typeof window.kClokAmpPending === 'function' ? window.kClokAmpPending() : [];
    const k = ss.map(s => s.id + s.status + (s.ask && s.ask.reqId) + s.askGo + s.canClose + s.later).join('|') + '##' + aa.map(d => d.token).join(',');
    if (k !== sig) { sig = k; render(); }
  }, 700); // liste deja en memoire : aucun appel reseau
  window.kWaitRefresh = () => { sig = ''; render(); };
  window.kWaitItems = () => items().map(x => ({ id: x.s ? x.s.id : ('amp:' + x.amp.id), kind: x.kind }));
}
