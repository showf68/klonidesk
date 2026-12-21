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
  const short = m ? m.replace(/^gpt-[\d.]+-/, '').replace(/^claude-/, '').replace(/^gemini-[\d.]+-/, '').slice(0, 18) : fam;
  return '<span data-noi18n class="mdl ' + fam + '" title="' + esc(m || fam) + '">' + esc(short) + '</span>';
}

function renderClokList() {
  const blk = $('#blkClok'), box = $('#clokList');
  if (!blk || !box) return;
  if (!clokData || !clokData.enabled) { blk.style.display = 'none'; return; }
  const all = [].concat(clokData.active || [], clokData.recent || []);
  if (!all.length) { blk.style.display = 'none'; return; }
  blk.style.display = '';
  const actCount = (clokData.active || []).length;
  sectCount('#cClok', actCount > 0 ? (actCount + ' / ' + all.length) : String(all.length));

  const sig = JSON.stringify([all.map(x => [x.id, x.status, x.title, x.model, Math.floor((x.durationSec || 0) / 10), x.updatedAt]), clokLiveId]);
  if (sig === clokSig) return;
  clokSig = sig;
  box.innerHTML = '';

  for (const item of all) {
    const isAct = !!item.active;
    const stCls = isAct ? 'work' : (item.status === 'error' ? 'wait' : 'done');
    const stTxt = isAct ? ('Travaille · ' + clokFmtDur(item.durationSec))
      : (item.status === 'error' ? ('Erreur · ' + clokFmtDur(item.durationSec)) : ('Fini · ' + clokFmtDur(item.durationSec)));
    const dot = isAct ? 'working' : (item.status === 'error' ? 'waiting' : 'idle');
    const kindTag = item.kind === 'clop' ? '<span class="tag clok-tag">CLOP</span>' : '<span class="tag clok-tag">CLOK</span>';
    const metaHtml = kindTag + clokModelBadge(item) + '<span class="msep">·</span><span class="stx ' + stCls + '">' + esc(stTxt) + '</span>';
    const it = itemEl({
      title: item.title || item.threadId || item.id,
      metaHtml,
      dot,
      sel: item.id === clokLiveId,
      onclick: () => openClokLive(item),
    });
    it.classList.add('clok-ro', isAct ? 'st-work' : (item.status === 'error' ? 'st-wait' : 'st-done'));
    it.title = [
      item.title,
      item.threadId ? 'Thread : ' + item.threadId : '',
      item.from ? 'De : ' + item.from : '',
      item.model ? 'Modèle : ' + item.model : '',
      item.summary || '',
      '(Clic : suivre en direct en lecture seule)',
    ].filter(Boolean).join('\n');
    box.appendChild(it);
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
  const mv = $('#movebtn'), tk = $('#takebtn');
  if (mv) mv.style.display = '';
  if (tk) tk.style.display = '';
}

function openClokLive(item) {
  if (!item) return;
  if (es) es.close();
  saveDraft();
  cur = null; liveSid = null; clokLiveId = item.id; st = newState(); initInfo = null;
  if (typeof unmountInlineSettings === 'function') unmountInlineSettings();
  conv.innerHTML = ''; conv.classList.remove('center'); setStatus('');
  document.body.classList.toggle('working', !!item.active);
  $('#composer').style.display = 'none';

  const bar = $('#livebar');
  bar.style.display = 'block';
  const mv = $('#movebtn'), tk = $('#takebtn');
  if (mv) mv.style.display = 'none';
  if (tk) tk.style.display = 'none';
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
  setTimeout(() => loadClokSessions(false), 1200);
  setInterval(() => {
    if (!document.hidden) loadClokSessions(false);
  }, 8000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadClokSessions(false);
  });
}
