'use strict';
// ---------- Liste, suivi en direct des sessions CLOK / CLOP et decisions AMP (21/12/2026) ----------
let clokLiveId = null;
let clokAmpOpening = new Set();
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

function clokQuery() {
  const inp = $('#qclok');
  return inp ? (inp.value || '').trim().toLowerCase() : '';
}

function clokMatches(item, q) {
  if (!q) return true;
  const hay = [item.title, item.threadId, item.from, item.model, item.engine, item.kind, item.currentAction, item.summary].filter(Boolean).join(' ').toLowerCase();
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
  ttl.dir = 'auto';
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
      body.dir = 'auto';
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
          + (m.body ? '<div class="ch-tb" dir="auto">' + esc(m.body) + '</div>' : '');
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
  const sig = JSON.stringify([pend.map(x => [x.token, x.subject, x.createdAt, clokAmpOpening.has(x.token)]), clokAmpDockClosed]);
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
    const busy = clokAmpOpening.has(d.token);
    const row = el('div', 'amp-row' + (busy ? ' busy' : ''));
    const top = el('div', 'amp-rtop');
    const t = el('div', 'amp-rt', esc(d.subject || ('Décision #' + d.id)));
    t.dir = 'auto';
    const x = el('button', 'amp-rx', '✕');
    x.type = 'button';
    x.title = 'Fermer l’AMP sans ouvrir de discussion (2 clics)';
    x.onclick = ev => {
      ev.stopPropagation();
      if (!x.classList.contains('armed')) {
        x.classList.add('armed'); x.textContent = 'Fermer ?';
        setTimeout(() => { x.classList.remove('armed'); x.textContent = '✕'; }, 3000);
        return;
      }
      clokAmpCloseSilent(d, '');
    };
    top.appendChild(t);
    top.appendChild(x);
    const m = el('div', 'amp-rm');
    m.innerHTML = '<span class="amp-rq" dir="auto">' + esc(busy ? 'Ouverture de la discussion…' : (d.question || '')) + '</span>'
      + (d.createdAt && !busy ? '<span class="amp-rage">' + esc(ago(d.createdAt)) + '</span>' : '');
    row.appendChild(top);
    row.appendChild(m);
    row.title = (d.subject || '') + '\n' + (d.question || '') + '\n' + (d.agentEmail || '') + '\n(Clic : ferme l’AMP et ouvre une discussion KloniDesk pour en parler)';
    row.onclick = () => clokAmpStartChat(d);
    list.appendChild(row);
  }
}

function renderClokList() {
  const tab = $('#tabClok'), box = $('#clokList');
  if (!tab || !box) return;
  if (!clokData || !clokData.enabled) {
    tab.style.display = 'none';
    if (typeof sideTab !== 'undefined' && sideTab === 'clok' && typeof setSideTab === 'function') setSideTab('open', false);
    return;
  }
  tab.style.display = '';
  const q = clokQuery();
  const activeAll = (clokData && clokData.active) || [];
  const recentAll = (clokData && clokData.recent) || [];
  const active = activeAll.filter(x => clokMatches(x, q));
  const recent = recentAll.filter(x => clokMatches(x, q));
  const totalAll = activeAll.length + recentAll.length;
  const shown = active.length + recent.length;

  tab.classList.toggle('has-live', activeAll.length > 0);
  tab.classList.remove('has-amp');
  if (activeAll.length > 0) {
    sectCount('#cClok', (activeAll.length > 99 ? '99+' : activeAll.length) + '/' + (totalAll > 99 ? '99+' : totalAll));
  } else {
    sectCount('#cClok', totalAll);
  }
  tab.title = [
    activeAll.length > 0 ? activeAll.length + ' run(s) actif(s)' : '',
    totalAll + ' sessions CLOK / CLOP',
    'Ctrl+clic : rechercher',
  ].filter(Boolean).join(' · ');

  const sig = JSON.stringify([
    active.concat(recent).map(x => [x.id, x.status, x.title, x.model, x.currentAction, Math.floor((x.durationSec || 0) / 5), x.updatedAt]),
    clokLiveId, q,
  ]);
  if (sig === clokSig) return;
  clokSig = sig;
  box.innerHTML = '';

  if (!shown) {
    box.appendChild(el('div', 'empty', q ? 'Aucun résultat' : 'Aucune session CLOK récente'));
    return;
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
    if (active.length) box.appendChild(el('div', 'dsep', 'Terminées'));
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

// Choisit automatiquement Sonnet (Claude) ou Helium (Google) selon celui qui a le PLUS de quota libre.
async function clokPickAmpModel() {
  if (clokAmpData && clokAmpData.bestLaunch && clokAmpData.bestLaunch.model) return clokAmpData.bestLaunch;
  try {
    const acc = await api('/api/accounts');
    const cands = [];
    const pct = w => (w && typeof w.pct === 'number') ? w.pct : null;
    for (const a of ((acc && acc.list) || [])) {
      if (a.pending || a.kind === 'routerlab' || a.askFirst) continue;
      const p5 = pct(a.h5), p7 = pct(a.d7);
      const room = (p5 === null || p5 < 90) && (p7 === null || p7 < 95);
      cands.push({ engine: '', model: 'sonnet', account: a.alias || '', label: 'Sonnet', room, load: Math.max(p5 !== null ? p5 : 50, p7 !== null ? p7 : 50) });
    }
    if (acc && acc.google && acc.google.available) {
      for (const g of (acc.google.list || [])) {
        if (g.pending || g.askFirst || /non éligible|connexion expirée/i.test(g.error || '')) continue;
        const p5 = pct(g.gem && g.gem.h5), p7 = pct(g.gem && g.gem.d7);
        const room = (p5 === null || p5 < 90) && (p7 === null || p7 < 95);
        cands.push({ engine: 'agy', model: 'gemini-helium-medium', account: g.alias || '', label: 'Helium', room, load: Math.max(p5 !== null ? p5 : 50, p7 !== null ? p7 : 50) });
      }
    }
    if (cands.length) {
      cands.sort((a, b) => (Number(b.room) - Number(a.room)) || (a.load - b.load));
      return cands[0];
    }
  } catch (e) { /* repli sonnet */ }
  return { engine: '', model: 'sonnet', account: '', label: 'Sonnet', load: null };
}

// ---------- Ouverture directe d'une vraie discussion KloniDesk a partir d'un AMP ----------
// 1 clic : ferme TOUJOURS l'AMP en silent_close (CLOK ne touche plus au fil), ouvre un vrai chat
// KloniDesk dans « En cours » sur Sonnet ou Helium (celui qui a le plus de quota libre),
// et envoie le contexte complet pour que l'IA explique clairement la situation et conseille avant toute action.
async function clokAmpStartChat(d) {
  if (!d || !d.token || clokAmpOpening.has(d.token)) return false;
  clokAmpOpening.add(d.token);
  clokAmpDockSig = ''; clokSig = '';
  renderAmpDock(); renderClokList();
  try {
    // 1. Choisir Sonnet ou Helium et creer la session AVANT de fermer l'AMP (zero perte d'AMP si /api/new echoue)
    const pick = await clokPickAmpModel();
    const newReq = Object.assign(
      { cwd: (typeof meta !== 'undefined' && meta.defaultCwd) || '', title: d.subject || ('Décision CLOK #' + d.id) },
      pick && pick.engine ? { engine: pick.engine } : {},
      pick && pick.model ? { model: pick.model } : {},
      pick && pick.account ? { account: pick.account } : {}
    );
    const nw = await api('/api/new', newReq);
    if (!nw || !nw.id) {
      toast('Impossible d’ouvrir la session : ' + ((nw && nw.error) || '?') + ' (AMP conservé)');
      return false;
    }

    // 2. Fermer l'AMP en silent_close signe (CLOK ne touche plus au fil)
    const r = await api('/api/clok/amp/decide', {
      token: d.token,
      choice: 'silent_close',
      comment: '[Ouvert en discussion dans KloniDesk]',
    }).catch(e => ({ ok: false, error: e.message }));
    const ampClosed = !!(r && r.ok);
    if (ampClosed && clokAmpData && Array.isArray(clokAmpData.pending)) {
      clokAmpData.pending = clokAmpData.pending.filter(x => x.token !== d.token);
    }
    clokAmpDockSig = ''; clokSig = '';
    renderAmpDock(); renderClokList();
    if (typeof window.kWaitRefresh === 'function') window.kWaitRefresh();

    const optsSummary = (d.options || [])
      .filter(o => o.key !== 'silent_close')
      .map(o => '- ' + (o.recommended ? '[Recommandé par CLOK] ' : '') + o.label)
      .join('\n');

    const prompt = [
      'CLOK m’a envoyé cette demande de décision (AMP #' + d.id + '). '
        + (ampClosed ? 'L’AMP vient d’être fermé en `silent_close` : CLOK ne touche plus à ce fil, on s’en occupe entièrement ici.'
          : 'Attention : la fermeture automatique de l’AMP a échoué — vérifie/ferme l’AMP #' + d.id + ' avant d’agir.'),
      '',
      'Sujet : ' + (d.subject || ''),
      d.threadId ? 'Thread Gmail : ' + d.threadId : '',
      d.agentEmail ? 'Demandeur : ' + d.agentEmail : '',
      '',
      d.summary ? ('Investigation déjà faite par CLOK :\n' + d.summary) : '',
      d.question ? ('\nQuestion que CLOK me posait :\n' + d.question) : '',
      optsSummary ? ('\nPistes que CLOK avait listées :\n' + optsSummary) : '',
      '',
      'Explique-moi clairement et simplement en français où on en est et quelle est la situation exacte (vérifie le fil Gmail, le code ou la base si besoin pour que tout soit clair), quels sont les enjeux/risques, puis donne-moi ton conseil concret sur ce que tu me recommandes de faire. Ne modifie rien et n’envoie aucun email avant mon feu vert.',
    ].filter(v => v !== null && v !== undefined).join('\n').replace(/\n{3,}/g, '\n\n');

    openSession(nw.id);
    if (typeof setSideTab === 'function') setSideTab('open', false);

    const sr = await api('/api/send', {
      id: nw.id,
      text: prompt,
      browser: typeof myMachine === 'function' ? myMachine() : undefined,
    }).catch(e => ({ error: e.message }));

    const pickLbl = pick ? (pick.label + (typeof pick.load === 'number' ? ' · ' + Math.max(0, 100 - pick.load) + ' % libre' : '')) : '';
    if (!ampClosed) {
      toast('⚠️ Session ouverte (' + (pickLbl || 'KloniDesk') + '), mais fermeture AMP échouée : ' + ((r && (r.error || r.message)) || '?'));
    } else if (sr && sr.ok) {
      toast('AMP fermé · ouvert en ' + (pickLbl || 'KloniDesk'));
    } else {
      toast('AMP fermé · session ouverte en ' + (pickLbl || 'KloniDesk') + ' (relance l’envoi)');
      setTimeout(() => {
        const inp = $('#input');
        if (inp) { inp.value = prompt; inp.dispatchEvent(new Event('input')); inp.focus(); }
      }, 150);
    }
    loadClokAmp(true);
    return true;
  } finally {
    clokAmpOpening.delete(d.token);
    clokAmpDockSig = ''; clokSig = '';
    renderAmpDock(); renderClokList();
  }
}

async function clokAmpCloseSilent(d, comment) {
  if (!d || !d.token || clokAmpOpening.has(d.token)) return { ok: false, error: 'paramètres manquants' };
  clokAmpOpening.add(d.token);
  clokAmpDockSig = ''; clokSig = '';
  renderAmpDock(); renderClokList();
  try {
    const r = await api('/api/clok/amp/decide', { token: d.token, choice: 'silent_close', comment: comment || '[Fermé depuis KloniDesk]' });
    if (r && r.ok) {
      toast('AMP fermé (CLOK ne répond pas)');
      await loadClokAmp(true);
    } else {
      toast('Erreur fermeture AMP : ' + ((r && (r.error || r.message)) || '?'));
    }
    return r;
  } finally {
    clokAmpOpening.delete(d.token);
    clokAmpDockSig = ''; clokSig = '';
    renderAmpDock(); renderClokList();
  }
}

function openClokLive(item) {
  if (!item) return;
  if (es) es.close();
  saveDraft();
  cur = null; liveSid = null; clokLiveId = item.id; st = newState(); initInfo = null;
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
  $('#ttl').dir = 'auto';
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

// Nettoie l'etat CLOK et bascule sur l'onglet « En cours » quand on ouvre une session normale
if (typeof openSession === 'function') {
  const _clokOpenSession = openSession;
  openSession = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokRestoreLiveBar(); clokSig = ''; clokAmpDockSig = '';
    if (typeof sideTab !== 'undefined' && sideTab !== 'open' && typeof setSideTab === 'function') setSideTab('open', false);
    renderAmpDock(); renderClokList();
    return _clokOpenSession.apply(this, arguments);
  };
}
if (typeof openLive === 'function') {
  const _clokOpenLive = openLive;
  openLive = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokRestoreLiveBar(); clokSig = ''; clokAmpDockSig = ''; renderAmpDock(); renderClokList();
    return _clokOpenLive.apply(this, arguments);
  };
}
if (typeof showWelcome === 'function') {
  const _clokShowWelcome = showWelcome;
  showWelcome = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokRestoreLiveBar(); clokSig = ''; clokAmpDockSig = ''; renderAmpDock(); renderClokList();
    return _clokShowWelcome.apply(this, arguments);
  };
}

window.kClokAmpPending = () => (clokAmpData && clokAmpData.enabled && Array.isArray(clokAmpData.pending)) ? clokAmpData.pending : [];
window.clokAmpStartChat = clokAmpStartChat;
window.clokAmpCloseSilent = clokAmpCloseSilent;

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
