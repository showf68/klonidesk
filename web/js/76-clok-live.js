'use strict';
// ---------- Liste, suivi en direct des sessions CLOK / CLOP et decisions AMP (21/12/2026) ----------
let clokLiveId = null;
let clokAmpToken = null;
let clokData = { enabled: false, active: [], recent: [] };
let clokAmpData = { enabled: false, canSubmit: false, pending: [], recentResolved: [] };
let clokSig = '';
let clokAmpDockSig = '';
let clokAmpDockClosed = false;
try { clokAmpDockClosed = localStorage.getItem('kloni.ampdock.closed') === '1'; } catch (e) { /* rien */ }

function clokFmtDur(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  if (sec < 60) return sec + ' s';
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return m + ' min ' + String(s).padStart(2, '0');
  const h = Math.floor(m / 60), rm = m % 60;
  return h + ' h ' + String(rm).padStart(2, '0');
}

function clokFmtBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' o';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0).replace('.', ',') + ' Ko';
  return (n / (1024 * 1024)).toFixed(1).replace('.', ',') + ' Mo';
}

function clokCopyText(txt, okMsg) {
  if (!txt) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(() => toast(okMsg || 'Copié')).catch(() => {});
  } else {
    const ta = document.createElement('textarea');
    ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(okMsg || 'Copié'); } catch (e) { /* rien */ }
    ta.remove();
  }
}

function clokModelBadge(item) {
  const m = String(item.model || item.engine || '');
  const fam = item.engine === 'google' ? 'google' : item.engine === 'claude' ? (famOf(m) || 'sonnet') : 'codex';
  let short = m ? m.replace(/^gpt-[\d.]+-/, '').replace(/^claude-/, '').replace(/^gemini-[\d.]+-/, '').slice(0, 14) : fam;
  if (short) short = short[0].toUpperCase() + short.slice(1);
  return '<span data-noi18n class="mdl ' + fam + '" title="' + esc(m || fam) + '">' + esc(short) + '</span>';
}

function clokCurrentItem() {
  if (!clokLiveId || !clokData) return null;
  const all = [].concat(clokData.active || [], clokData.recent || []);
  return all.find(x => x.id === clokLiveId) || null;
}

function clokCurrentAmp() {
  if (!clokAmpToken || !clokAmpData) return null;
  const all = [].concat(clokAmpData.pending || [], clokAmpData.recentResolved || []);
  return all.find(x => x.token === clokAmpToken) || null;
}

function clokQuery() {
  const inp = $('#qclok');
  return inp ? (inp.value || '').trim().toLowerCase() : '';
}

function clokMatches(item, q) {
  if (!q) return true;
  const hay = [item.title, item.threadId, item.from, item.model, item.engine, item.kind, item.currentAction, item.summary].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(q);
}

function clokAmpMatches(d, q) {
  if (!q) return true;
  const hay = [d.subject, d.question, d.agentEmail, d.threadId, d.summary, String(d.id || '')].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(q);
}

// ---------- Carte d'en-tete propre et depliable en debut de session CLOK / CLOP ----------
function renderClokHeader(o) {
  if (!o) return;
  const old = conv.querySelector('.clok-head');
  if (old) old.remove();

  const card = el('div', 'clok-head');
  const stCls = o.active ? 'work' : (o.status === 'error' ? 'err' : 'done');
  const stLbl = o.active ? 'En cours' : (o.status === 'error' ? 'Erreur' : 'Terminée');
  const started = o.startedAt ? new Date(o.startedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';

  const top = el('div', 'ch-top');
  top.innerHTML = '<span class="ch-kind">' + (o.kind === 'clop' ? 'CLOP' : 'CLOK') + '</span>'
    + (o.model ? '<span class="ch-mdl">' + esc(o.model) + '</span>' : '')
    + '<span class="ch-st ' + stCls + '"><i></i>' + esc(stLbl) + '</span>'
    + (o.threadId ? '<button type="button" class="ch-tid" title="Copier l’identifiant du fil">Thread ' + esc(o.threadId) + '</button>' : '')
    + (o.tickId && !o.threadId ? '<span class="ch-tid">#' + esc(o.tickId) + '</span>' : '')
    + (started ? '<span class="ch-time">' + esc(started) + '</span>' : '');
  const tidBtn = top.querySelector('button.ch-tid');
  if (tidBtn) tidBtn.onclick = () => clokCopyText(o.threadId, 'Thread copié : ' + o.threadId);
  card.appendChild(top);

  const ttl = el('div', 'ch-title', esc(o.title || o.id));
  ttl.dir = dirOf(o.title || '');
  card.appendChild(ttl);

  if (o.fromName || o.fromEmail) {
    const from = el('div', 'ch-from');
    from.innerHTML = '<span class="ch-lbl">De :</span>'
      + (o.fromName ? '<bdi class="ch-fname" dir="auto">' + esc(o.fromName) + '</bdi>' : '')
      + (o.fromEmail ? '<bdi class="ch-mail" dir="ltr">' + esc(o.fromEmail) + '</bdi>' : '');
    card.appendChild(from);
  }

  const msgs = Array.isArray(o.messages) ? o.messages : [];
  if (msgs.length) {
    const last = msgs[msgs.length - 1];
    if (last && last.body) {
      const mbox = el('div', 'ch-msgbox');
      const body = el('div', 'ch-msg' + (last.body.length > 260 ? ' clamp' : ''), esc(last.body));
      body.dir = dirOf(last.body);
      mbox.appendChild(body);
      if (last.body.length > 260) {
        const tog = el('button', 'ch-more', 'Lire le message en entier');
        tog.type = 'button';
        tog.onclick = () => {
          const exp = !body.classList.toggle('clamp');
          tog.textContent = exp ? 'Réduire' : 'Lire le message en entier';
        };
        mbox.appendChild(tog);
      }
      card.appendChild(mbox);
    }
    if (msgs.length > 1) {
      const th = document.createElement('details');
      th.className = 'ch-details ch-thread';
      th.innerHTML = '<summary>Voir tout le fil (' + msgs.length + ' messages)</summary><div class="ch-tlist"></div>';
      const tl = th.querySelector('.ch-tlist');
      for (const m of msgs) {
        const it = el('div', 'ch-titem');
        it.innerHTML = '<div class="ch-tm"><span class="ch-tnum">#' + esc(String(m.num || '')) + '</span>'
          + (m.fromName ? '<bdi dir="auto">' + esc(m.fromName) + '</bdi>' : '')
          + (m.fromEmail ? '<bdi class="ch-mail" dir="ltr">' + esc(m.fromEmail) + '</bdi>' : '')
          + (m.date ? '<span class="ch-tdate">' + esc(m.date) + '</span>' : '') + '</div>'
          + (m.body ? '<div class="ch-tb" dir="' + dirOf(m.body) + '">' + esc(m.body) + '</div>' : '');
        tl.appendChild(it);
      }
      card.appendChild(th);
    }
  }

  if (o.promptText) {
    const det = document.createElement('details');
    det.className = 'ch-details ch-full';
    const sum = document.createElement('summary');
    const sizeTxt = clokFmtBytes(o.promptTotalBytes || o.promptText.length);
    sum.innerHTML = '<span>Déplier le prompt complet (' + esc(sizeTxt) + (o.promptTruncated ? ' · tronqué à 160 Ko' : '') + ')</span>';
    const cp = el('button', 'ch-copy', 'Copier');
    cp.type = 'button';
    cp.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); clokCopyText(o.promptText, 'Prompt complet copié'); };
    sum.appendChild(cp);
    det.appendChild(sum);
    const pre = el('pre', 'ch-pre', esc(o.promptText));
    pre.dir = 'auto';
    det.appendChild(pre);
    card.appendChild(det);
  }

  stick(() => {
    if (conv.firstChild) conv.insertBefore(card, conv.firstChild);
    else conv.appendChild(card);
  });
}

// ---------- Dock AMP dans « En cours » + Liste dans l'onglet « CLOK » ----------
function renderAmpDock() {
  const blkOpen = document.querySelector('#sidebody > .blk[data-k="open"]');
  if (!blkOpen) return;
  let dock = $('#ampDock');
  const pend = (clokAmpData && clokAmpData.enabled && Array.isArray(clokAmpData.pending)) ? clokAmpData.pending : [];
  const sig = JSON.stringify([pend.map(x => [x.token, x.subject, x.createdAt]), clokAmpToken, clokAmpDockClosed]);
  if (sig === clokAmpDockSig && (pend.length > 0 === !!dock)) return;
  clokAmpDockSig = sig;

  if (!pend.length) {
    if (dock) dock.remove();
    return;
  }
  if (!dock) {
    dock = el('div', 'amp-dock');
    dock.id = 'ampDock';
    const openEl = $('#open');
    blkOpen.insertBefore(dock, openEl);
  }
  dock.classList.toggle('closed', clokAmpDockClosed);
  dock.innerHTML = '<button type="button" class="amp-dock-h"><span class="car">&#9662;</span><span class="amp-dock-t">Décisions CLOK</span><span class="amp-dock-n">' + (pend.length > 99 ? '99+' : pend.length) + '</span></button><div class="amp-dock-list"></div>';
  dock.querySelector('.amp-dock-h').onclick = () => {
    clokAmpDockClosed = !clokAmpDockClosed;
    try { localStorage.setItem('kloni.ampdock.closed', clokAmpDockClosed ? '1' : '0'); } catch (e) { /* rien */ }
    clokAmpDockSig = '';
    renderAmpDock();
  };
  const list = dock.querySelector('.amp-dock-list');
  for (const d of pend) {
    const row = el('div', 'amp-row' + (d.token === clokAmpToken ? ' sel' : ''));
    const t = el('div', 'amp-rt', esc(d.subject || ('Décision #' + d.id)));
    t.dir = dirOf(d.subject || '');
    const m = el('div', 'amp-rm');
    m.innerHTML = '<span class="amp-rq" dir="' + dirOf(d.question || '') + '">' + esc(d.question || '') + '</span>'
      + (d.createdAt ? '<span class="amp-rage">' + esc(ago(d.createdAt)) + '</span>' : '');
    row.appendChild(t);
    row.appendChild(m);
    row.title = (d.subject || '') + '\n' + (d.question || '') + '\n' + (d.agentEmail || '') + '\n(Clic : décider ou reprendre ici)';
    row.onclick = () => openClokAmp(d);
    list.appendChild(row);
  }
}

function renderClokList() {
  const tab = $('#tabClok'), box = $('#clokList');
  if (!tab || !box) return;
  const hasLogs = !!(clokData && clokData.enabled);
  const hasAmp = !!(clokAmpData && clokAmpData.enabled);
  if (!hasLogs && !hasAmp) {
    tab.style.display = 'none';
    if (typeof sideTab !== 'undefined' && sideTab === 'clok' && typeof setSideTab === 'function') setSideTab('open', false);
    return;
  }
  tab.style.display = '';
  const q = clokQuery();
  const activeAll = (clokData && clokData.active) || [];
  const recentAll = (clokData && clokData.recent) || [];
  const ampAll = (clokAmpData && clokAmpData.pending) || [];
  const active = activeAll.filter(x => clokMatches(x, q));
  const recent = recentAll.filter(x => clokMatches(x, q));
  const amps = ampAll.filter(x => clokAmpMatches(x, q));
  const totalAll = activeAll.length + recentAll.length + ampAll.length;
  const shown = active.length + recent.length + amps.length;

  tab.classList.toggle('has-live', activeAll.length > 0);
  tab.classList.toggle('has-amp', ampAll.length > 0);
  if (ampAll.length > 0) {
    sectCount('#cClok', (ampAll.length > 99 ? '99+' : ampAll.length) + '❓');
  } else if (activeAll.length > 0) {
    sectCount('#cClok', (activeAll.length > 99 ? '99+' : activeAll.length) + '/' + (totalAll > 99 ? '99+' : totalAll));
  } else {
    sectCount('#cClok', totalAll);
  }
  tab.title = [
    ampAll.length > 0 ? ampAll.length + ' décision(s) AMP en attente' : '',
    activeAll.length > 0 ? activeAll.length + ' run(s) actif(s)' : '',
    (activeAll.length + recentAll.length) + ' sessions CLOK / CLOP',
    'Ctrl+clic : rechercher',
  ].filter(Boolean).join(' · ');

  const sig = JSON.stringify([
    amps.map(x => [x.token, x.subject, x.createdAt]),
    active.concat(recent).map(x => [x.id, x.status, x.title, x.model, x.currentAction, Math.floor((x.durationSec || 0) / 5), x.updatedAt]),
    clokLiveId, clokAmpToken, q,
  ]);
  if (sig === clokSig) return;
  clokSig = sig;
  box.innerHTML = '';

  if (!shown) {
    box.appendChild(el('div', 'empty', q ? 'Aucun résultat' : 'Aucune session CLOK récente'));
    return;
  }

  if (amps.length) {
    box.appendChild(el('div', 'dsep', 'Décisions à prendre (' + amps.length + ')'));
    for (const d of amps) {
      const it = itemEl({
        title: d.subject || ('Décision #' + d.id),
        metaHtml: '<span class="tag amp-tag">AMP</span><span class="stx wait">' + esc(d.agentEmail ? d.agentEmail.split('@')[0] : 'en attente') + '</span>',
        dot: 'waiting',
        sel: d.token === clokAmpToken,
        extra: '<span class="when">' + esc(d.createdAt ? ago(d.createdAt) : '') + '</span>',
        onclick: () => openClokAmp(d),
      });
      it.classList.add('clok-ro', 'st-wait');
      it.title = (d.subject || '') + '\n' + (d.question || '') + '\n(Clic : décider ici ou prendre la main)';
      box.appendChild(it);
    }
  }

  const addItem = item => {
    const isAct = !!item.active;
    const isErr = item.status === 'error';
    const stCls = isAct ? 'work' : (isErr ? 'wait' : 'pause');
    const stTxt = isAct ? 'Travaille…' : (isErr ? 'Erreur' : (item.updatedAt ? ago(item.updatedAt) : 'Terminé'));
    const dot = isAct ? 'working' : (isErr ? 'waiting' : 'hist');
    const kindTag = '<span class="tag clok-tag">' + (item.kind === 'clop' ? 'CLOP' : 'CLOK') + '</span>';
    const metaHtml = clokModelBadge(item) + kindTag + '<span class="msep">·</span><span class="stx ' + stCls + '">' + esc(stTxt) + '</span>';
    const when = clokFmtDur(item.durationSec);
    const it = itemEl({
      title: item.title || item.threadId || item.id,
      metaHtml,
      dot,
      sel: item.id === clokLiveId,
      extra: '<span class="when">' + esc(when) + '</span>',
      onclick: () => openClokLive(item),
    });
    if (isAct && item.currentAction) {
      const act = el('div', 'clok-act', esc(item.currentAction));
      act.dir = 'auto';
      it.querySelector('.t').appendChild(act);
    }
    it.classList.add('clok-ro', isAct ? 'st-work' : (isErr ? 'st-wait' : 'st-none'));
    it.title = [
      item.title,
      item.threadId ? 'Thread : ' + item.threadId : '',
      item.from ? 'De : ' + item.from : '',
      item.model ? 'Modèle : ' + item.model : '',
      'Durée : ' + when,
      item.currentAction ? 'Action : ' + item.currentAction : '',
      item.summary || '',
      '(Clic : suivre en direct · bouton « Reprendre ici » en bas pour intervenir)',
    ].filter(Boolean).join('\n');
    box.appendChild(it);
  };

  if (active.length) {
    box.appendChild(el('div', 'dsep', 'En cours (' + active.length + ')'));
    for (const item of active) addItem(item);
  }
  if (recent.length) {
    if (active.length || amps.length) box.appendChild(el('div', 'dsep', 'Terminées'));
    for (const item of recent) addItem(item);
  }
}

async function loadClokSessions(fresh) {
  if (EMBED) return;
  try {
    clokData = await api('/api/clok/sessions' + (fresh ? '?fresh=1' : ''));
  } catch (e) { return; }
  renderClokList();
}

async function loadClokAmp(fresh) {
  if (EMBED) return;
  try {
    clokAmpData = await api('/api/clok/amp' + (fresh ? '?fresh=1' : ''));
  } catch (e) { return; }
  renderAmpDock();
  renderClokList();
  if (typeof window.kWaitRefresh === 'function') window.kWaitRefresh();
}

function clokRestoreLiveBar() {
  const mv = $('#movebtn'), tk = $('#takebtn'), gs = $('#gSess'), ct = $('#clokTakeBtn');
  if (mv) mv.style.display = '';
  if (tk) tk.style.display = '';
  if (gs) gs.style.display = '';
  if (ct) ct.remove();
}

async function clokTakeOver(item) {
  if (!item) return;
  const r = await api('/api/new', { cwd: (typeof meta !== 'undefined' && meta.defaultCwd) || '', title: item.title || item.id });
  if (!r || !r.id) { toast('Impossible d’ouvrir une session : ' + ((r && r.error) || '?')); return; }
  const ctxLines = [
    'Reprise manuelle d’une session ' + (item.kind === 'clop' ? 'CLOP' : 'CLOK') + ' : ' + (item.title || item.id),
    item.threadId ? 'Thread Gmail : ' + item.threadId : '',
    item.from ? 'Expéditeur / Origine : ' + item.from : '',
    item.logFile ? 'Journal : ' + item.logFile : '',
    item.summary ? 'Résumé CLOK : ' + item.summary : '',
    '',
    'Ma consigne : ',
  ].filter(v => v !== null && v !== undefined).filter((v, i, a) => v !== '' || (i > 0 && a[i - 1] !== ''));
  openSession(r.id);
  if (typeof setSideTab === 'function') setSideTab('open', false);
  setTimeout(() => {
    const inp = $('#input');
    if (inp) {
      inp.value = ctxLines.join('\n');
      inp.dispatchEvent(new Event('input'));
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
    toast('Contexte CLOK prêt : dicte (Espace) ou écris ta consigne');
  }, 150);
}

// ---------- Vue dediee d'une decision AMP dans le panneau principal ----------
async function clokAmpTakeOver(d, comment) {
  if (!d) return false;
  const r = await api('/api/clok/amp/decide', { token: d.token, choice: 'silent_close', comment: comment || '[Pris en main dans KloniDesk]' });
  if (!r || !r.ok) {
    toast('Échec clôture AMP : ' + ((r && (r.error || r.message)) || '?'));
    return false;
  }
  loadClokAmp(true);
  const nw = await api('/api/new', { cwd: (typeof meta !== 'undefined' && meta.defaultCwd) || '', title: d.subject || ('AMP #' + d.id) });
  if (!nw || !nw.id) {
    toast('AMP clôturé (silent_close), mais ouverture session impossible');
    return true;
  }
  const lines = [
    'Prise en main de la décision CLOK #' + d.id + ' (AMP clôturée en silent_close — CLOK ne répond pas) :',
    'Sujet : ' + (d.subject || ''),
    d.threadId ? 'Thread Gmail : ' + d.threadId : '',
    d.agentEmail ? 'Demandeur : ' + d.agentEmail : '',
    d.question ? 'Question CLOK : ' + d.question : '',
    d.summary ? '\nRésumé d’investigation CLOK :\n' + d.summary : '',
    comment ? '\nMa note : ' + comment : '',
    '',
    'Ma consigne : ',
  ].filter(v => v !== '');
  openSession(nw.id);
  if (typeof setSideTab === 'function') setSideTab('open', false);
  setTimeout(() => {
    const inp = $('#input');
    if (inp) {
      inp.value = lines.join('\n');
      inp.dispatchEvent(new Event('input'));
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
    toast('AMP clôturée côté CLOK · session prête (dicte avec Espace ou écris)');
  }, 150);
  return true;
}

async function clokAmpQuickDecide(d, choice, comment) {
  if (!d || !choice) return { ok: false, error: 'paramètres manquants' };
  const r = await api('/api/clok/amp/decide', { token: d.token, choice, comment: comment || '' });
  if (r && r.ok) {
    toast('Décision enregistrée : ' + choice);
    await loadClokAmp(true);
  } else {
    toast('Erreur AMP : ' + ((r && (r.error || r.message)) || '?'));
  }
  return r;
}

function clokAttachAmpMic(btn, ta) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { btn.style.display = 'none'; return; }
  let rec = null;
  btn.onclick = () => {
    if (rec) { try { rec.stop(); } catch (e) { /* rien */ } return; }
    rec = new SR();
    const lng = (typeof prefGet === 'function' && prefGet('lang', 'fr')) || 'fr';
    rec.lang = lng === 'he' ? 'he-IL' : lng === 'en' ? 'en-US' : 'fr-FR';
    rec.interimResults = false;
    rec.continuous = false;
    btn.classList.add('on');
    btn.title = 'Arrêter la dictée';
    rec.onresult = ev => {
      const txt = [...ev.results].map(r => r[0] && r[0].transcript).filter(Boolean).join(' ').trim();
      if (txt) { ta.value = (ta.value ? ta.value.trimEnd() + ' ' : '') + txt; ta.focus(); }
    };
    rec.onerror = () => {};
    rec.onend = () => { rec = null; btn.classList.remove('on'); btn.title = 'Dicter un commentaire'; };
    try { rec.start(); } catch (e) { rec = null; btn.classList.remove('on'); }
  };
}

function openClokAmp(d) {
  if (!d) return;
  if (es) es.close();
  saveDraft();
  cur = null; liveSid = null; clokLiveId = null; clokAmpToken = d.token; st = newState(); initInfo = null;
  if (typeof unmountInlineSettings === 'function') unmountInlineSettings();
  conv.innerHTML = ''; conv.classList.remove('center'); setStatus('');
  const stEl = $('#status'); if (stEl) stEl.innerHTML = '';
  const agEl = $('#agentbar'); if (agEl) agEl.innerHTML = '';
  const skEl = $('#stuckbar'); if (skEl) skEl.classList.remove('on');
  document.body.classList.remove('working');
  $('#composer').style.display = 'none';
  $('#livebar').style.display = 'none';
  clokRestoreLiveBar();
  const gs = $('#gSess'); if (gs) gs.style.display = 'none';
  const hb = $('#homebtn'); if (hb) hb.classList.remove('on');
  const rc = $('#rcbtn'); if (rc) rc.style.display = 'none';

  $('#ttl').textContent = d.subject || ('Décision CLOK #' + d.id);
  $('#ttl').dir = dirOf(d.subject || '');
  $('#sub').dataset.base = 'Décision CLOK #' + d.id + (d.threadId ? ' · Thread ' + d.threadId : '');
  $('#sub').textContent = $('#sub').dataset.base;

  const wrap = el('div', 'amp-view');
  const created = d.createdAt ? new Date(d.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const matchingTick = [].concat(clokData.active || [], clokData.recent || []).find(x => x.threadId && x.threadId === d.threadId);

  const head = el('div', 'amp-vhead');
  head.innerHTML = '<div class="amp-vtop">'
    + '<span class="amp-badge">Décision CLOK #' + esc(String(d.id || '')) + '</span>'
    + (d.threadId ? '<button type="button" class="ch-tid" title="Copier Thread ID">Thread ' + esc(d.threadId) + '</button>' : '')
    + (created ? '<span class="ch-time">' + esc(created) + '</span>' : '')
    + (matchingTick ? '<button type="button" class="amp-tickbtn">Voir le run CLOK</button>' : '')
    + '</div>'
    + '<h2 class="amp-vtitle" dir="' + dirOf(d.subject || '') + '">' + esc(d.subject || ('Décision #' + d.id)) + '</h2>'
    + (d.agentEmail ? '<div class="ch-from"><span class="ch-lbl">Demandeur :</span><bdi class="ch-mail" dir="ltr">' + esc(d.agentEmail) + '</bdi></div>' : '');
  const tidBtn = head.querySelector('button.ch-tid');
  if (tidBtn) tidBtn.onclick = () => clokCopyText(d.threadId, 'Thread copié : ' + d.threadId);
  const tkBtn = head.querySelector('.amp-tickbtn');
  if (tkBtn && matchingTick) tkBtn.onclick = () => openClokLive(matchingTick);
  wrap.appendChild(head);

  if (d.summary) {
    const sumBox = el('div', 'amp-vsum');
    sumBox.innerHTML = '<div class="amp-vlbl">Investigation CLOK</div>';
    const sumTxt = el('div', 'amp-vsum-t' + (d.summary.length > 420 ? ' clamp' : ''), esc(d.summary));
    sumTxt.dir = dirOf(d.summary);
    sumBox.appendChild(sumTxt);
    if (d.summary.length > 420) {
      const more = el('button', 'ch-more', 'Lire tout le résumé');
      more.type = 'button';
      more.onclick = () => {
        const exp = !sumTxt.classList.toggle('clamp');
        more.textContent = exp ? 'Réduire' : 'Lire tout le résumé';
      };
      sumBox.appendChild(more);
    }
    wrap.appendChild(sumBox);
  }

  const qBox = el('div', 'amp-vq');
  qBox.innerHTML = '<div class="amp-vlbl">Question</div><div class="amp-vq-t" dir="' + dirOf(d.question || '') + '">' + esc(d.question || '') + '</div>';
  wrap.appendChild(qBox);

  const actZone = el('div', 'amp-vact');
  wrap.appendChild(actZone);

  const renderDecided = (choiceKey, choiceLabel, commentTxt) => {
    actZone.innerHTML = '';
    const okBox = el('div', 'amp-vdone');
    okBox.innerHTML = '<div class="amp-vdone-h">✓ Décision enregistrée et synchronisée</div>'
      + '<div class="amp-vdone-v" dir="' + dirOf(choiceLabel || choiceKey) + '">' + esc(choiceLabel || choiceKey) + '</div>'
      + (commentTxt ? '<div class="amp-vdone-c" dir="' + dirOf(commentTxt) + '">' + esc(commentTxt) + '</div>' : '');
    const row = el('div', 'amp-vdone-btns');
    const rev = el('button', 'amp-btn-sec', '↶ Annuler ma décision');
    rev.type = 'button';
    rev.onclick = async () => {
      rev.disabled = true; rev.textContent = 'Annulation…';
      const r = await api('/api/clok/amp/revert', { token: d.token });
      if (r && r.ok) {
        toast('Décision annulée');
        await loadClokAmp(true);
        const fresh = (clokAmpData.pending || []).find(x => x.token === d.token) || d;
        openClokAmp(fresh);
      } else {
        toast('Impossible d’annuler : ' + ((r && (r.error || r.message)) || 'déjà traitée par CLOK'));
        rev.disabled = false; rev.textContent = '↶ Annuler ma décision';
      }
    };
    row.appendChild(rev);
    const others = (clokAmpData.pending || []).filter(x => x.token !== d.token);
    if (others.length) {
      const nxt = el('button', 'amp-btn-prim', 'Décision suivante (' + others.length + ') →');
      nxt.type = 'button';
      nxt.onclick = () => openClokAmp(others[0]);
      row.appendChild(nxt);
    }
    okBox.appendChild(row);
    actZone.appendChild(okBox);
  };

  if (d.status === 'resolved') {
    renderDecided(d.decision, d.decision, d.comment);
  } else {
    const comWrap = el('div', 'amp-vcom');
    comWrap.innerHTML = '<div class="amp-vcom-h"><span class="amp-vlbl">Commentaire ou contre-instruction (optionnel)</span><button type="button" class="amp-mic" title="Dicter un commentaire">🎤 Dicter</button></div>'
      + '<textarea id="ampComment" rows="2" dir="auto" placeholder="Ajoute une nuance, une condition ou une règle pour CLOK…"></textarea>';
    const ta = comWrap.querySelector('#ampComment');
    clokAttachAmpMic(comWrap.querySelector('.amp-mic'), ta);
    actZone.appendChild(comWrap);

    const optsBox = el('div', 'amp-vopts');
    const opts = Array.isArray(d.options) ? d.options : [];
    const regularOpts = opts.filter(o => o.key !== 'silent_close');
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

    const lockAll = on => actZone.querySelectorAll('button').forEach(b => { if (!b.classList.contains('amp-mic')) b.disabled = on; });

    regularOpts.forEach((opt, idx) => {
      const b = el('button', 'amp-opt' + (opt.recommended ? ' reco' : '') + (opt.key === 'ask_team' ? ' muted' : ''));
      b.type = 'button';
      b.innerHTML = '<span class="amp-lt">' + letters[idx] + '</span>'
        + '<span class="amp-olbl" dir="' + dirOf(opt.label) + '">'
        + (opt.recommended ? '<em class="amp-recotag">Recommandé</em> ' : '')
        + esc(opt.label) + '</span>';
      b.onclick = async () => {
        lockAll(true);
        const com = (ta.value || '').trim();
        const r = await clokAmpQuickDecide(d, opt.key, com);
        if (r && r.ok) renderDecided(opt.key, opt.label, com);
        else lockAll(false);
      };
      optsBox.appendChild(b);
    });
    actZone.appendChild(optsBox);

    // Barre dediee « Je m'en occupe » : cloture AMP + ouvre session KloniDesk en 1 clic
    const takeRow = el('div', 'amp-vtake');
    const takeBtn = el('button', 'amp-btn-take', '🛠️ Je m’en occupe dans KloniDesk (ferme l’AMP + ouvre la session)');
    takeBtn.type = 'button';
    takeBtn.onclick = async () => {
      lockAll(true);
      takeBtn.textContent = 'Clôture AMP et ouverture de la session…';
      const ok = await clokAmpTakeOver(d, (ta.value || '').trim());
      if (!ok) { lockAll(false); takeBtn.textContent = '🛠️ Je m’en occupe dans KloniDesk (ferme l’AMP + ouvre la session)'; }
    };
    const silentBtn = el('button', 'amp-btn-sec', 'Fermer silencieusement (sans session)');
    silentBtn.type = 'button';
    silentBtn.onclick = async () => {
      lockAll(true);
      const com = (ta.value || '').trim();
      const r = await clokAmpQuickDecide(d, 'silent_close', com);
      if (r && r.ok) renderDecided('silent_close', 'Fermé silencieusement (CLOK ne répond pas)', com);
      else lockAll(false);
    };
    takeRow.appendChild(takeBtn);
    takeRow.appendChild(silentBtn);
    actZone.appendChild(takeRow);
  }

  conv.appendChild(wrap);
  renderLive();
  clokAmpDockSig = '';
  renderAmpDock();
  clokSig = '';
  renderClokList();
  if (typeof renderInfo === 'function') renderInfo();
  refreshStatus();
}

function openClokLive(item) {
  if (!item) return;
  if (es) es.close();
  saveDraft();
  cur = null; liveSid = null; clokAmpToken = null; clokLiveId = item.id; st = newState(); initInfo = null;
  if (typeof unmountInlineSettings === 'function') unmountInlineSettings();
  conv.innerHTML = ''; conv.classList.remove('center'); setStatus('');
  const stEl = $('#status'); if (stEl) stEl.innerHTML = '';
  const agEl = $('#agentbar'); if (agEl) agEl.innerHTML = '';
  const skEl = $('#stuckbar'); if (skEl) skEl.classList.remove('on');
  document.body.classList.toggle('working', !!item.active);
  $('#composer').style.display = 'none';

  const gs = $('#gSess'); if (gs) gs.style.display = 'none';
  const hb = $('#homebtn'); if (hb) hb.classList.remove('on');
  const rc = $('#rcbtn'); if (rc) rc.style.display = 'none';

  const bar = $('#livebar');
  bar.style.display = 'block';
  const mv = $('#movebtn'), tk = $('#takebtn');
  if (mv) mv.style.display = 'none';
  if (tk) tk.style.display = 'none';
  let ct = $('#clokTakeBtn');
  if (!ct) {
    ct = el('button', '', 'Reprendre ici');
    ct.id = 'clokTakeBtn';
    ct.type = 'button';
    ct.title = 'Ouvre une session KloniDesk avec le contexte de ce run CLOK (prêt à dicter ou écrire)';
    bar.querySelector('div').appendChild(ct);
  }
  ct.onclick = () => clokTakeOver(item);
  bar.querySelector('.lt').innerHTML = '<b>Session ' + (item.kind === 'clop' ? 'CLOP' : 'CLOK') + ' en direct</b> (lecture seule · mise à jour automatique)'
    + '<small>' + esc([item.threadId ? 'Thread ' + item.threadId : '', item.from, item.model || item.engine, item.active ? 'En cours' : 'Terminée'].filter(Boolean).join(' · ')) + '</small>';

  $('#ttl').textContent = item.title || item.id;
  $('#ttl').dir = dirOf(item.title || '');
  $('#sub').dataset.base = (item.kind === 'clop' ? 'CLOP' : 'CLOK') + ' · lecture seule' + (item.model ? ' · ' + item.model : '');
  $('#sub').textContent = $('#sub').dataset.base;

  es = kSource('/api/clok/feed?t=' + TOKEN + '&id=' + encodeURIComponent(item.id));
  es.onmessage = m => { try { onEv(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  renderLive();
  clokAmpDockSig = '';
  renderAmpDock();
  clokSig = '';
  renderClokList();
  if (typeof renderInfo === 'function') renderInfo();
  refreshStatus();
}

// Nettoie l'etat CLOK / AMP quand on repasse sur une session KloniDesk, un terminal ou l'accueil
if (typeof openSession === 'function') {
  const _clokOpenSession = openSession;
  openSession = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokAmpToken = null; clokRestoreLiveBar(); clokSig = ''; clokAmpDockSig = ''; renderAmpDock(); renderClokList();
    return _clokOpenSession.apply(this, arguments);
  };
}
if (typeof openLive === 'function') {
  const _clokOpenLive = openLive;
  openLive = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokAmpToken = null; clokRestoreLiveBar(); clokSig = ''; clokAmpDockSig = ''; renderAmpDock(); renderClokList();
    return _clokOpenLive.apply(this, arguments);
  };
}
if (typeof showWelcome === 'function') {
  const _clokShowWelcome = showWelcome;
  showWelcome = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokAmpToken = null; clokRestoreLiveBar(); clokSig = ''; clokAmpDockSig = ''; renderAmpDock(); renderClokList();
    return _clokShowWelcome.apply(this, arguments);
  };
}

window.kClokAmpPending = () => (clokAmpData && clokAmpData.enabled && Array.isArray(clokAmpData.pending)) ? clokAmpData.pending : [];
window.openClokAmp = openClokAmp;
window.clokAmpTakeOver = clokAmpTakeOver;
window.clokAmpQuickDecide = clokAmpQuickDecide;

if (!EMBED) {
  const qclok = $('#qclok');
  if (qclok) qclok.addEventListener('input', () => { clokSig = ''; renderClokList(); });
  setTimeout(() => { loadClokSessions(false); loadClokAmp(false); }, 900);
  let clokPollN = 0;
  setInterval(() => {
    if (document.hidden) return;
    clokPollN++;
    const fast = (typeof sideTab !== 'undefined' && sideTab === 'clok') || !!clokLiveId || ((clokData.active || []).length > 0);
    if (fast || clokPollN % 3 === 0) loadClokSessions(false);
    if (clokPollN % 3 === 0) loadClokAmp(false);
  }, 4000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { loadClokSessions(false); loadClokAmp(false); }
  });
}
