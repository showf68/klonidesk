'use strict';
// ---------- Carte interactive de quota atteint dans le fil (reprise auto + relai vers un autre modele/compte) ----------
let qcTickTimer = 0;

function qcFmtLeft(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return d + ' j ' + h + ' h';
  if (h > 0) return h + ' h ' + String(m).padStart(2, '0') + ' min';
  if (m > 0) return m + ' min ' + String(sec).padStart(2, '0') + ' s';
  return sec + ' s';
}

function qcFmtClock(ms) {
  try {
    const d = new Date(ms), sameDay = d.toDateString() === new Date().toDateString();
    return sameDay
      ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return ''; }
}

// Le JSONL Claude conserve parfois uniquement le texte de la limite, sans result ni quota.
// Ne reconstruire que la dernière réponse, sans inventer de minuterie ni provoquer un envoi.
function qcReplayText(previous, ev) {
  if (ev.type === 'kloni' && ['reset', 'user', 'quota', 'quota_state'].includes(ev.subtype)) return '';
  if (ev.type !== 'assistant' || ev.parent_tool_use_id) return previous;
  const content = ev.message?.content;
  if (!Array.isArray(content)) return '';
  const text = content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  return text.length < 400 && /^(?:⚠️?\s*)?(?:you['’]ve hit your (?:weekly |usage |session |5.hour )?limit|individual quota reached|quota reached|usage limit reached|rate limit reached)(?:$|[ .·,:(—-])/i.test(text) ? text : '';
}

function qcProviderUsage() {
  const a = typeof accData !== 'undefined' ? accData : null;
  const mx = (...w) => { const v = w.filter(x => x && typeof x.pct === 'number').map(x => x.pct); return v.length ? Math.max(...v) : null; };
  const out = {};
  if (a) {
    const clAccs = (a.list || []).filter(x => !x.pending && x.kind !== 'routerlab' && !x.askFirst).map(x => ({ alias: x.alias, pct: mx(x.h5, x.d7) }));
    const cxAccs = ((a.codex || {}).list || []).filter(x => !x.pending).map(x => ({ alias: x.alias, pct: mx(x.h5, x.d7) }));
    const ggAccs = ((a.google || {}).list || []).filter(x => !x.pending).map(x => ({ alias: x.alias, pct: x.gem ? mx(x.gem.h5, x.gem.d7) : null, off: x.on === false }));
    const gcAccs = ((a.google || {}).list || []).filter(x => !x.pending).map(x => ({ alias: x.alias, pct: x.cl ? mx(x.cl.h5, x.cl.d7) : null, off: x.on === false }));
    out.Claude = { accs: clAccs, active: a.active };
    out.Codex = { accs: cxAccs, active: a.codex && a.codex.active };
    out.Gemini = { accs: ggAccs, active: (ggAccs.find(x => !x.off) || ggAccs[0] || {}).alias };
    out.GClaude = { accs: gcAccs, active: (gcAccs.find(x => !x.off) || gcAccs[0] || {}).alias };
    const oc = a.opencode;
    const ocPct = oc && oc.ultra && oc.quota && typeof oc.quota.pct === 'number' ? oc.quota.pct : null;
    out.OpenCode = { accs: oc && oc.ultra ? [{ alias: oc.email || 'Ultra', pct: ocPct }] : [], active: oc && oc.email };
    out.OpenCodeFree = { accs: [{ alias: 'Gratuit', pct: 0 }], active: 'Gratuit', free: true };
  }
  return out;
}

function qcTickAll() {
  const cards = document.querySelectorAll('#conv .qcard[data-at]');
  let live = 0;
  for (const card of cards) {
    const at = Number(card.dataset.at || 0);
    const tEl = card.querySelector('.qc-tline');
    if (!tEl) continue;
    const activeAt = at;
    if (card.dataset.state === 'manual') {
      tEl.textContent = 'Limite signalée lors du dernier échange. Aucune reprise programmée.';
      continue;
    }
    if (card.dataset.state === 'canceled') {
      tEl.innerHTML = '<span>Attente annulée — choisis un autre modèle ou clique Réessayer.</span>';
      continue;
    }
    if (card.dataset.state === 'resumed') {
      tEl.innerHTML = '<span>Reprise envoyée.</span>';
      continue;
    }
    const left = activeAt - Date.now();
    if (left > 0) {
      live++;
      tEl.innerHTML = '<span class="qc-dot"></span><span>Reprise auto dans <b>' + esc(qcFmtLeft(left)) + '</b> <small>(' + esc(qcFmtClock(activeAt)) + ')</small></span>';
    } else if (at > 0) {
      tEl.innerHTML = '<span>Heure de reprise atteinte : relance en cours…</span>';
    }
  }
  if (!live && qcTickTimer) { clearInterval(qcTickTimer); qcTickTimer = 0; }
}

function updateQuotaCards(o) {
  const cards = document.querySelectorAll('#conv .qcard');
  if (!cards.length) return;
  const last = cards[cards.length - 1];
  if (last.dataset.state === 'resumed') return;
  const picker = last.querySelector('.qc-picker');
  if (o?.resumed) last.querySelectorAll('.qc-retry,.qc-pick-btn').forEach(b => b.hidden = true);
  if (picker && (o?.resumed || o?.canceled)) picker.style.display = 'none';
  if (o && o.canceled) {
    last.dataset.state = 'canceled';
    last.dataset.at = '0';
    const bCancel = last.querySelector('.qc-cancel');
    if (bCancel) bCancel.style.display = 'none';
  } else if (o && o.resumed) {
    last.dataset.state = 'resumed';
    last.dataset.at = '0';
    const bCancel = last.querySelector('.qc-cancel');
    if (bCancel) bCancel.style.display = 'none';
  }
  qcTickAll();
}

function qcBuildPicker(box, card) {
  const sid = cur;
  const items = typeof launchItems !== 'undefined' ? launchItems : [];
  if (!items.length) {
    box.innerHTML = '<div class="qc-empty">Aucun autre modèle disponible pour le moment.</div>';
    return;
  }
  const usage = qcProviderUsage();
  if (!Object.keys(usage).length && !box.dataset.loading && typeof loadAcc === 'function') {
    box.dataset.loading = '1';
    Promise.resolve(loadAcc()).then(() => { if (sid === cur && box.isConnected) qcBuildPicker(box, card); }).catch(() => {});
  }
  const chosenAcc = {};
  const grpMeta = [
    ['Claude', 'Claude · Anthropic'],
    ['Codex', 'Codex · ChatGPT'],
    ['Gemini', 'Gemini · Google'],
    ['GClaude', 'Claude via Google'],
    ['OpenCode', 'OpenCode · Google AI Ultra'],
    ['OpenCodeFree', 'OpenCode · Gratuits'],
  ];
  const itemGrp = i => i.group === 'ClaudeG' ? 'GClaude' : i.group === 'Google' ? 'Gemini' : i.group === 'OpenCodeFree' ? 'OpenCodeFree' : i.group;

  function paint() {
    const groups = grpMeta.map(([g, label]) => {
      const its = items.filter(i => itemGrp(i) === g);
      if (!its.length) return null;
      const u = usage[g] || { accs: [], active: '' };
      if (!g.startsWith('OpenCode') && !u.accs.length) return null;
      const bestAcc = (u.accs || []).slice().sort((x, y) => (x.pct == null ? 50 : x.pct) - (y.pct == null ? 50 : y.pct))[0];
      const curAccAlias = chosenAcc[g] || (bestAcc && bestAcc.alias) || u.active || '';
      const curAcc = (u.accs || []).find(x => x.alias === curAccAlias) || bestAcc || null;
      const pct = curAcc && typeof curAcc.pct === 'number' ? curAcc.pct : null;
      const full = pct !== null && pct >= 98;
      return { g, label, its, u, curAccAlias, pct, full, free: !!u.free };
    }).filter(Boolean).sort((a, b) => (a.full === b.full ? 0 : a.full ? 1 : -1));

    if (!groups.length) { box.innerHTML = '<div>Chargement des comptes…</div>'; return; }
    box.innerHTML = '<div>Choisis un compte puis un modèle. Le fournisseur choisi pourra lire le texte de cette discussion et reprendre ici.</div>' + groups.map(gr => {
      const pill = gr.free
        ? '<span class="qc-q ok">Gratuit</span>'
        : gr.pct === null
          ? '<span class="qc-q na">—</span>'
          : '<span class="qc-q ' + (gr.pct >= 95 ? 'full' : gr.pct >= 75 ? 'mid' : 'ok') + '">' + gr.pct + ' % utilisé' + (gr.pct >= 98 ? ' (plein)' : '') + '</span>';
      const accPills = gr.u.accs && gr.u.accs.length > 1
        ? '<div class="qc-accs">' + gr.u.accs.map(a => {
            const on = a.alias === gr.curAccAlias;
            const ap = typeof a.pct === 'number' ? ' · ' + a.pct + '%' : '';
            return '<button type="button" class="qc-acc' + (on ? ' on' : '') + (a.pct >= 98 ? ' full' : '') + '" data-qcg="' + esc(gr.g) + '" data-qca="' + esc(a.alias) + '">' + esc(a.alias) + esc(ap) + '</button>';
          }).join('') + '</div>'
        : (gr.curAccAlias && !gr.free ? '<small class="qc-oneacc">' + esc(gr.curAccAlias) + '</small>' : '');
      const btns = gr.its.map(i =>
        '<button type="button" class="qc-mbtn' + (gr.full ? ' dim' : '') + '" data-qckey="' + esc(i.key) + '" data-qcg="' + esc(gr.g) + '" title="' + esc('Continuer ici avec ' + i.label) + '">'
        + '<b>' + esc(i.label) + '</b>'
        + (i.desc ? '<small>' + esc(String(i.desc).split('·')[0].trim()) + '</small>' : '')
        + '</button>'
      ).join('');
      return '<section class="qc-grp' + (gr.full ? ' is-full' : '') + '">'
        + '<header><div><b>' + esc(gr.label) + '</b>' + accPills + '</div>' + pill + '</header>'
        + '<div class="qc-mods">' + btns + '</div></section>';
    }).join('');

    box.querySelectorAll('.qc-acc').forEach(b => {
      b.onclick = () => { chosenAcc[b.dataset.qcg] = b.dataset.qca; paint(); };
    });
    box.querySelectorAll('.qc-mbtn').forEach(b => {
      b.onclick = async () => {
        const g = b.dataset.qcg, key = b.dataset.qckey;
        const selected = groups.find(gr => gr.g === g);
        const acc = g === 'OpenCode' || g === 'OpenCodeFree' ? undefined : (selected && selected.curAccAlias || undefined);
        if (sid !== cur || box.dataset.busy) return;
        const item = items.find(i => i.key === key);
        if (!item) return;
        const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + item.attrs + '></b>';
        const d = tmp.firstChild.dataset;
        box.dataset.busy = '1';
        const r = await api('/api/continue-here', { id: sid, at: Number(card.dataset.at), retry: true, engine: d.engine || 'claude',
          preset: d.p, account: acc, model: d.model }).catch(e => ({ error: e.message }));
        delete box.dataset.busy;
        if (r.error) return toast(r.error);
        box.style.display = 'none';
        toast('Reprise ici avec ' + item.label + (acc ? ' · ' + acc : ''));
      };
    });
  }
  paint();
}

function renderQuotaCard(o) {
  const s = typeof sessions !== 'undefined' ? sessions.find(x => x.id === cur) : null;
  const activeAt = Number(o && o.at) || 0;
  const engNames = { claude: 'Claude', codex: 'Codex', agy: 'Google', opencode: 'OpenCode' };
  const eng = engNames[o && o.engine] || 'IA';
  const who = eng + (o && o.account ? ' · ' + o.account : '');

  const card = el('div', 'qcard', '');
  card.dataset.at = String(activeAt || 0);
  if (o.recovered && !activeAt) card.dataset.state = 'manual';
  else if (!(activeAt > Date.now())) card.dataset.state = s && s.quotaAt ? '' : 'resumed';
  card.innerHTML = ''
    + '<div class="qc-hd">'
    + '<span class="qc-ico" aria-hidden="true">&#9203;</span>'
    + '<div class="qc-ttl"><b>Quota atteint <small data-noi18n>(' + esc(who) + ')</small></b>'
    + (o && o.msg ? '<div class="qc-msg">' + esc(o.msg) + '</div>' : '')
    + '</div></div>'
    + '<div class="qc-waitrow"><div class="qc-tline"></div>'
    + '<div class="qc-waitbtns">'
    + '<button type="button" class="qc-btn qc-retry">Réessayer maintenant</button>'
    + (activeAt > Date.now() ? '<button type="button" class="qc-btn qc-cancel">Annuler l’attente</button>' : '')
    + '</div></div>'
    + '<div class="qc-acts">'
    + '<button type="button" class="qc-btn qc-prim qc-pick-btn">Compte et modèle pour continuer ici</button>'
    + '<button type="button" class="qc-btn qc-copy-btn" title="Copier l’ID de session et le contexte pour reprendre ailleurs">Copier ID + reprise</button>'
    + '</div>'
    + '<div class="qc-picker" style="display:none"></div>';

  stick(() => conv.appendChild(card));

  const act = async action => {
    const sid = cur; if (!sid) return;
    const post = typeof apiHttp === 'function' ? apiHttp : api;
    const r = await post('/api/quota-action', { id: sid, action }).catch(e => ({ error: e.message }));
    if (r && r.error) return toast(r.error);
    if (s) s.quotaAt = 0;
    updateQuotaCards(action === 'retry' ? { resumed: true } : { canceled: true });
    if (typeof loadList === 'function') loadList();
  };

  const bRetry = card.querySelector('.qc-retry');
  if (bRetry) bRetry.onclick = () => act('retry');
  const bCancel = card.querySelector('.qc-cancel');
  if (bCancel) bCancel.onclick = () => act('cancel');

  const picker = card.querySelector('.qc-picker');
  const bPick = card.querySelector('.qc-pick-btn');
  if (picker && bPick && (o.recovered || (activeAt > Date.now() && (typeof st === 'undefined' || !st?.replaying || s?.quotaAt === activeAt)))) {
    qcBuildPicker(picker, card); picker.style.display = ''; bPick.classList.add('on');
  }
  if (bPick && picker) bPick.onclick = () => {
    const open = picker.style.display === 'none';
    if (open) { qcBuildPicker(picker, card); picker.style.display = ''; bPick.classList.add('on'); picker.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    else { picker.style.display = 'none'; bPick.classList.remove('on'); }
  };

  const bCopy = card.querySelector('.qc-copy-btn');
  if (bCopy) bCopy.onclick = async () => {
    const sid = cur; if (!sid) return;
    bCopy.disabled = true;
    let info = {};
    try { info = await api('/api/session-text?id=' + encodeURIComponent(sid)); } catch (e) { /* ok */ }
    bCopy.disabled = false;
    const title = (s && s.title) || '';
    const cwd = info.cwd || (s && s.cwd) || '';
    const rawTxt = String(info.text || '').trim();
    const tail = rawTxt.length > 16000 ? '[…]\n' + rawTxt.slice(-16000) : rawTxt;
    const payload = 'Reprends cette discussion KloniDesk interrompue par une limite de quota et continue le travail :\n'
      + 'ID session KloniDesk : ' + sid
      + (info.sid && info.sid !== sid ? ' | ID moteur : ' + info.sid : '')
      + (cwd ? ' | Dossier : ' + cwd : '')
      + (info.file ? ' | Fichier : ' + info.file : '')
      + (title ? '\nTitre : ' + title : '')
      + (tail ? '\n\n--- Contexte récent ---\n' + tail : '');
    let ok = false;
    try { await navigator.clipboard.writeText(payload); ok = true; } catch (e) { /* fallback */ }
    if (!ok) {
      try {
        const ta = document.createElement('textarea'); ta.value = payload; ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
      } catch (e) { /* ignore */ }
    }
    if (ok) {
      bCopy.textContent = '✓ Copié !';
      setTimeout(() => { if (bCopy.isConnected) bCopy.textContent = 'Copier ID + reprise'; }, 2200);
      toast('ID et reprise copiés dans le presse-papiers');
    } else {
      toast('Impossible de copier automatiquement');
    }
  };

  qcTickAll();
  if (!qcTickTimer && activeAt > Date.now()) qcTickTimer = setInterval(qcTickAll, 1000);
}
