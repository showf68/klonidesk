'use strict';
// ---------- Side Chat (/side) : panneau rapide a cote de la session courante, charge a la demande ----------
(function () {
  let box = null, listEl = null, subEl = null, mdlEl = null, qbar = null, qtxt = null, ta = null, sendBtn = null;
  let activeSid = '', model = 'haiku', models = [{ id: 'haiku', name: 'Haiku', desc: 'Rapide' }, { id: 'sonnet', name: 'Sonnet', desc: 'Précis' }], busy = false, pendingQuote = '', msgs = [], liveText = '';
  let pollTimer = null, streamCtrl = null, rafId = 0;
  const draftsBySid = Object.create(null);
  const MODEL_NAMES = { haiku: 'Haiku', sonnet: 'Sonnet', gemini: 'Gemini', codex: 'Codex' };
  const STARTERS = [
    'Résume où on en est en 3 points',
    'Explique la dernière erreur ou le dernier blocage',
    'Quels risques avant de valider ?',
  ];

  function ensureDom() {
    if (box) return box;
    box = document.createElement('aside');
    box.id = 'sidechat';
    box.setAttribute('role', 'complementary');
    box.setAttribute('aria-label', 'Side Chat');
    box.innerHTML =
      '<div class="schd">'
      + '<div class="sctitle"><b>Side Chat <span class="scbadge">/side</span></b><div class="scsub"></div></div>'
      + '<div class="scmdl" role="group" aria-label="Modèle Side Chat">'
      + '<button type="button" data-m="haiku" class="on" title="Haiku : réponse rapide (1-2 s)">Haiku</button>'
      + '<button type="button" data-m="sonnet" title="Sonnet : analyse plus poussée">Sonnet</button>'
      + '</div>'
      + '<button type="button" class="scic" data-act="clear" title="Effacer ce Side Chat" aria-label="Effacer"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>'
      + '<button type="button" class="scic" data-act="close" title="Fermer (Échap)" aria-label="Fermer">&#x2715;</button>'
      + '</div>'
      + '<div class="sclist"></div>'
      + '<div class="scqbar"><span></span><button type="button" title="Retirer l’extrait">&#x2715;</button></div>'
      + '<div class="scfoot">'
      + '<textarea rows="1" placeholder="Question rapide sans toucher à la session… (Entrée)" dir="auto"></textarea>'
      + '<button type="button" class="scsend">Envoyer</button>'
      + '</div>';
    document.body.appendChild(box);
    listEl = box.querySelector('.sclist');
    subEl = box.querySelector('.scsub');
    mdlEl = box.querySelector('.scmdl');
    qbar = box.querySelector('.scqbar');
    qtxt = qbar.querySelector('span');
    ta = box.querySelector('textarea');
    sendBtn = box.querySelector('.scsend');

    mdlEl.addEventListener('click', e => {
      const b = e.target.closest('button[data-m]');
      if (!b || busy) return;
      model = b.dataset.m;
      syncModelBtns();
    });
    box.querySelector('[data-act="close"]').onclick = () => closeSide();
    box.querySelector('[data-act="clear"]').onclick = () => clearSide();
    qbar.querySelector('button').onclick = () => setQuote('');

    const grow = () => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(130, Math.max(36, ta.scrollHeight)) + 'px';
      if (activeSid) draftsBySid[activeSid] = ta.value;
    };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!busy) askSide(ta.value);
      } else if (e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && !ta.value) {
        const lastU = [...msgs].reverse().find(m => m.role === 'user' && m.text);
        if (lastU) { e.preventDefault(); ta.value = lastU.text; grow(); ta.setSelectionRange(ta.value.length, ta.value.length); }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (busy) stopSide(); else closeSide();
      }
    });
    sendBtn.onclick = () => { if (busy) stopSide(); else askSide(ta.value); };
    return box;
  }

  function renderModelBtns() {
    if (!mdlEl) return;
    mdlEl.innerHTML = '';
    for (const m of models) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.m = m.id;
      b.className = m.id === model ? 'on' : '';
      b.textContent = m.name || MODEL_NAMES[m.id] || m.id;
      b.title = (m.name || m.id) + (m.desc ? ' · ' + m.desc : '');
      mdlEl.appendChild(b);
    }
  }

  function syncModelBtns() {
    if (!mdlEl) return;
    if (!mdlEl.children.length || mdlEl.children.length !== models.length) renderModelBtns();
    mdlEl.querySelectorAll('button[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === model));
  }

  function syncSendBtn() {
    if (!sendBtn) return;
    sendBtn.classList.toggle('stop', busy);
    sendBtn.textContent = busy ? 'Stop' : 'Envoyer';
  }

  function setQuote(q) {
    pendingQuote = String(q || '').trim().slice(0, 4000);
    if (!qbar) return;
    qbar.classList.toggle('on', !!pendingQuote);
    if (pendingQuote) {
      qtxt.textContent = 'Extrait : ' + pendingQuote.replace(/\s+/g, ' ').slice(0, 140);
      qtxt.title = pendingQuote;
    }
  }

  function scrollBottom() {
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  function renderHtml(text) {
    return typeof md === 'function' ? md(text) : esc(text).replace(/\n/g, '<br>');
  }

  function renderList(errMsg) {
    if (!listEl) return;
    listEl.innerHTML = '';
    if (!msgs.length && !busy && !errMsg) {
      const d = document.createElement('div');
      d.className = 'scempty';
      d.innerHTML = '<b>Question rapide, zéro pollution</b>'
        + 'Lit cette session en lecture seule sans interrompre le tour ni remplir son contexte.<br>'
        + '<span class="schint"><kbd>/side</kbd> · <kbd>Alt+Q</kbd> · sélectionner puis <b>◫ /side</b></span>';
      const chips = document.createElement('div');
      chips.className = 'scchips';
      for (const s of STARTERS) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'scchip'; b.textContent = s;
        b.onclick = () => askSide(s);
        chips.appendChild(b);
      }
      d.appendChild(chips);
      listEl.appendChild(d);
      return;
    }
    for (const m of msgs) {
      const row = document.createElement('div');
      row.className = 'scmsg ' + (m.role === 'user' ? 'u' : 'a');
      const bub = document.createElement('div');
      bub.className = 'scbub';
      bub.dir = typeof dirOf === 'function' ? dirOf(m.text || '') : 'auto';
      if (m.role === 'user') {
        if (m.quote) {
          const q = document.createElement('div');
          q.className = 'scq';
          q.textContent = m.quote;
          bub.appendChild(q);
        }
        bub.appendChild(document.createTextNode(m.text || ''));
        row.appendChild(bub);
      } else {
        bub.innerHTML = renderHtml(m.text || '');
        row.appendChild(bub);
        const metaRow = document.createElement('div');
        metaRow.className = 'scmeta';
        const info = document.createElement('span');
        const sec = m.ms ? ((m.ms / 1000).toFixed(1).replace('.', ',') + ' s') : '';
        const mdlLbl = MODEL_NAMES[m.model] || m.model || 'Haiku';
        info.textContent = [mdlLbl, sec, m.stopped ? 'interrompu' : ''].filter(Boolean).join(' · ');
        const sp = document.createElement('span'); sp.className = 'sp';
        const bCopy = document.createElement('button'); bCopy.type = 'button'; bCopy.className = 'scact';
        bCopy.textContent = 'Copier';
        bCopy.onclick = async () => {
          const ok = typeof kCopy === 'function' ? await kCopy(m.text || '') : false;
          toast(ok ? 'Réponse copiée' : 'Copie refusée');
        };
        const bIns = document.createElement('button'); bIns.type = 'button'; bIns.className = 'scact';
        bIns.textContent = '↳ Saisie';
        bIns.title = 'Insérer cette réponse dans la saisie de la session principale (sans envoyer)';
        bIns.onclick = () => {
          if (typeof input === 'undefined' || !input) return;
          const add = (m.text || '').trim();
          if (!add) return;
          input.value = (input.value.trim() ? input.value.replace(/\s*$/, '') + '\n\n' : '') + add;
          if (typeof autosize === 'function') autosize();
          if (typeof draftDirty !== 'undefined') { draftDirty = true; if (typeof saveDraft === 'function') saveDraft(); }
          input.focus();
          toast('Inséré dans la saisie principale');
        };
        metaRow.append(info, sp, bCopy, bIns);
        row.appendChild(metaRow);
      }
      listEl.appendChild(row);
    }
    if (busy) {
      const row = document.createElement('div');
      row.className = 'scmsg a live';
      row.id = 'sclive';
      const bub = document.createElement('div');
      bub.className = 'scbub';
      bub.dir = typeof dirOf === 'function' ? dirOf(liveText || '') : 'auto';
      bub.innerHTML = liveText ? renderHtml(liveText) : '<span style="color:var(--mute)">Réflexion…</span>';
      row.appendChild(bub);
      listEl.appendChild(row);
    }
    if (errMsg) {
      const e = document.createElement('div');
      e.className = 'scerr';
      e.textContent = errMsg;
      listEl.appendChild(e);
    }
    scrollBottom();
  }

  function updateLiveBubble() {
    rafId = 0;
    const liveRow = document.getElementById('sclive');
    if (!liveRow) { renderList(); return; }
    const bub = liveRow.querySelector('.scbub');
    if (bub) {
      bub.dir = typeof dirOf === 'function' ? dirOf(liveText || '') : 'auto';
      bub.innerHTML = liveText ? renderHtml(liveText) : '<span style="color:var(--mute)">Réflexion…</span>';
    }
    scrollBottom();
  }

  function stopPoll() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  }

  function syncBadge(n) {
    const b = document.getElementById('sidechatbtn');
    if (!b) return;
    if (n > 0) b.dataset.n = String(n); else delete b.dataset.n;
  }

  async function loadSide(sid) {
    stopPoll();
    if (activeSid && ta && activeSid !== sid) draftsBySid[activeSid] = ta.value;
    activeSid = sid;
    if (ta) {
      ta.value = draftsBySid[sid] || '';
      ta.style.height = 'auto';
      ta.style.height = Math.min(130, Math.max(36, ta.scrollHeight)) + 'px';
    }
    const sObj = (typeof sessions !== 'undefined' && sessions.find(x => x.id === sid)) || null;
    if (subEl) subEl.textContent = (sObj && sObj.title) ? sObj.title : 'Session';
    const r = await api('/api/side?id=' + encodeURIComponent(sid)).catch(e => ({ error: e.message }));
    if (activeSid !== sid) return;
    if (!r || r.error) {
      msgs = []; busy = false; liveText = '';
      syncSendBtn();
      renderList((r && r.error) || 'Impossible de charger le Side Chat');
      return;
    }
    msgs = Array.isArray(r.msgs) ? r.msgs : [];
    if (Array.isArray(r.models) && r.models.length) {
      models = r.models;
      renderModelBtns();
    }
    syncBadge(msgs.length);
    if (r.model) model = r.model;
    busy = !!r.busy;
    liveText = r.liveText || '';
    syncModelBtns();
    syncSendBtn();
    renderList();
    if (busy && !streamCtrl) {
      pollTimer = setTimeout(() => { if (box && box.classList.contains('on') && activeSid === sid) loadSide(sid); }, 900);
    }
  }

  async function askSide(rawText) {
    const sid = activeSid || cur;
    const text = String(rawText || '').trim();
    if (!sid || !text || busy) return;
    const quote = pendingQuote;
    ta.value = ''; ta.style.height = '36px'; delete draftsBySid[sid];
    setQuote('');
    busy = true;
    liveText = '';
    const tempUser = { id: 'tmp_' + Date.now(), role: 'user', text, quote, at: Date.now() };
    msgs = msgs.concat([tempUser]);
    syncSendBtn();
    renderList();

    const ctrl = new AbortController();
    streamCtrl = ctrl;
    try {
      const resp = await fetch('/api/side/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN, Accept: 'text/event-stream' },
        body: JSON.stringify({ id: sid, text, model, quote, stream: true }),
        redirect: typeof CF_ON !== 'undefined' && CF_ON ? 'manual' : 'follow',
        signal: ctrl.signal,
      });
      if (typeof CF_ON !== 'undefined' && CF_ON && (resp.type === 'opaqueredirect' || resp.status === 302)) {
        if (typeof cfMarkExpired === 'function') cfMarkExpired();
        throw new Error('Connexion expirée — clique sur Se reconnecter');
      }
      const ct = resp.headers.get('content-type') || '';
      if (!resp.ok || !ct.includes('text/event-stream')) {
        const j = await resp.json().catch(() => ({}));
        throw new Error(j.error || ('Erreur ' + resp.status));
      }
      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data: ')) continue;
            let o; try { o = JSON.parse(line.slice(6)); } catch (e) { continue; }
            if (activeSid !== sid) continue;
            if (o.user) {
              const i = msgs.indexOf(tempUser);
              if (i >= 0) msgs[i] = o.user;
            } else if (o.delta) {
              liveText += o.delta;
              if (!rafId) rafId = requestAnimationFrame(updateLiveBubble);
            } else if (o.error) {
              busy = false; liveText = '';
              syncSendBtn();
              renderList(o.error);
            } else if (o.done) {
              if (Array.isArray(o.msgs)) msgs = o.msgs;
              else if (o.msg) msgs = msgs.concat([o.msg]);
              busy = false; liveText = '';
              syncBadge(msgs.length);
              syncSendBtn();
              renderList();
            }
          }
        }
      }
      if (activeSid === sid && busy) {
        busy = false;
        syncSendBtn();
        await loadSide(sid);
      }
    } catch (e) {
      if (ctrl.signal.aborted) return;
      if (activeSid === sid) {
        busy = false; liveText = '';
        syncSendBtn();
        renderList(e.message || 'Erreur réseau');
      }
    } finally {
      if (streamCtrl === ctrl) streamCtrl = null;
    }
  }

  async function stopSide() {
    if (!activeSid) return;
    await api('/api/side/stop', { id: activeSid }).catch(() => null);
  }

  async function clearSide() {
    if (!activeSid) return;
    if (streamCtrl) { try { streamCtrl.abort(); } catch (e) { /* ignore */ } streamCtrl = null; }
    await api('/api/side/clear', { id: activeSid }).catch(() => null);
    msgs = []; busy = false; liveText = '';
    syncBadge(0);
    setQuote('');
    syncSendBtn();
    renderList();
    ta.focus();
  }

  function closeSide() {
    stopPoll();
    if (box) box.classList.remove('on');
    const b = document.getElementById('sidechatbtn');
    if (b) b.classList.remove('on');
    if (typeof input !== 'undefined' && input && $('#composer') && $('#composer').style.display !== 'none') input.focus();
  }

  window._closeSideChat = closeSide;

  window._sideOnSessionChange = function (sid) {
    if (!box || !box.classList.contains('on')) return;
    if (!sid) { closeSide(); return; }
    if (streamCtrl) { try { streamCtrl.abort(); } catch (e) { /* ignore */ } streamCtrl = null; }
    setQuote('');
    loadSide(sid);
  };

  window._openSideChat = async function (opts) {
    opts = opts || {};
    const sid = opts.sid || cur;
    if (!sid) { toast('Ouvre une session d’abord'); return; }
    ensureDom();
    if (opts.toggle && box.classList.contains('on') && activeSid === sid && !opts.ask && !opts.quote) {
      closeSide();
      return;
    }
    box.classList.add('on');
    const b = document.getElementById('sidechatbtn');
    if (b) b.classList.add('on');
    if (opts.quote) setQuote(opts.quote);
    if (activeSid !== sid || !busy) await loadSide(sid);
    if (activeSid !== sid || !box.classList.contains('on')) return;
    if (opts.ask && String(opts.ask).trim()) {
      if (busy) {
        ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + String(opts.ask).trim();
        ta.focus();
        toast('Side Chat occupé : ta question est prête dans sa saisie');
      } else {
        askSide(opts.ask);
      }
    } else {
      ta.focus();
    }
  };
})();
