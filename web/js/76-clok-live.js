'use strict';
// ---------- Liste et suivi en direct des sessions CLOK / CLOP (lecture seule, 21/12/2026) ----------
let clokLiveId = null;
let clokData = { enabled: false, active: [], recent: [] };
let clokSig = '';

function clokFmtDur(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  if (sec < 60) return sec + ' s';
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return m + ' min ' + String(s).padStart(2, '0');
  const h = Math.floor(m / 60), rm = m % 60;
  return h + ' h ' + String(rm).padStart(2, '0');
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
  const activeAll = clokData.active || [];
  const recentAll = clokData.recent || [];
  const active = activeAll.filter(x => clokMatches(x, q));
  const recent = recentAll.filter(x => clokMatches(x, q));
  const totalAll = activeAll.length + recentAll.length;
  const shown = active.length + recent.length;

  tab.classList.toggle('has-live', activeAll.length > 0);
  if (activeAll.length > 0) {
    sectCount('#cClok', (activeAll.length > 99 ? '99+' : activeAll.length) + '/' + (totalAll > 99 ? '99+' : totalAll));
  } else {
    sectCount('#cClok', totalAll);
  }
  tab.title = (activeAll.length > 0 ? activeAll.length + ' en cours · ' : '') + totalAll + ' sessions CLOK / CLOP — Ctrl+clic : rechercher';

  const sig = JSON.stringify([active.concat(recent).map(x => [x.id, x.status, x.title, x.model, x.currentAction, Math.floor((x.durationSec || 0) / 5), x.updatedAt]), clokLiveId, q]);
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
  $('#ttl').dir = dirOf(item.title || '');
  $('#sub').dataset.base = (item.kind === 'clop' ? 'CLOP' : 'CLOK') + ' · lecture seule' + (item.model ? ' · ' + item.model : '');
  $('#sub').textContent = $('#sub').dataset.base;

  es = kSource('/api/clok/feed?t=' + TOKEN + '&id=' + encodeURIComponent(item.id));
  es.onmessage = m => { try { onEv(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  renderLive();
  clokSig = '';
  renderClokList();
  if (typeof renderInfo === 'function') renderInfo();
  refreshStatus();
}

// Nettoie l'etat CLOK quand on repasse sur une session KloniDesk, un terminal ou l'accueil
if (typeof openSession === 'function') {
  const _clokOpenSession = openSession;
  openSession = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokRestoreLiveBar(); clokSig = ''; renderClokList();
    return _clokOpenSession.apply(this, arguments);
  };
}
if (typeof openLive === 'function') {
  const _clokOpenLive = openLive;
  openLive = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokRestoreLiveBar(); clokSig = ''; renderClokList();
    return _clokOpenLive.apply(this, arguments);
  };
}
if (typeof showWelcome === 'function') {
  const _clokShowWelcome = showWelcome;
  showWelcome = function () { // eslint-disable-line no-func-assign
    clokLiveId = null; clokRestoreLiveBar(); clokSig = ''; renderClokList();
    return _clokShowWelcome.apply(this, arguments);
  };
}

if (!EMBED) {
  const qclok = $('#qclok');
  if (qclok) qclok.addEventListener('input', () => { clokSig = ''; renderClokList(); });
  setTimeout(() => loadClokSessions(false), 900);
  let clokPollN = 0;
  setInterval(() => {
    if (document.hidden) return;
    clokPollN++;
    const fast = (typeof sideTab !== 'undefined' && sideTab === 'clok') || !!clokLiveId || ((clokData.active || []).length > 0);
    if (fast || clokPollN % 3 === 0) loadClokSessions(false);
  }, 4000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadClokSessions(false);
  });
}
