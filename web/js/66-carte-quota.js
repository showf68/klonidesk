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
const qcGoogleStartError = /^(?:agy acp arrete \(code -1\)|relais injoignable\s*:)/i;
function qcLimitText(value, error = false) {
  const text = String(value || '').trim().replace(/^(?:Codex|Erreur|Error)\s*:\s*/i, '');
  if (error && qcGoogleStartError.test(text)) return text.slice(0, 300);
  const credit = /^(?:your (?:workspace|account) is )?(?:out of credits|insufficient credits|credit balance is too low)\b/i;
  const limit = /^(?:⚠️?\s*)?(?:you['’]ve hit your (?:weekly |usage |session |5.hour )?limit|individual quota reached|quota reached|usage limit|rate.?limit|limit reached|resource_exhausted|capacity.?exhausted)(?:$|[ .·,:(—-])/i;
  const failure = /out of credits|insufficient[_ ](?:credits|quota)|credit balance is too low|usage limit|rate.?limit|limit reached|weekly limit|quota|resource_exhausted|too many requests|\b429\b|exceeded.*limit|capacity.*exhausted/i;
  return ((error && failure.test(text)) || (text.length < 400 && (limit.test(text) || credit.test(text)))) ? text.slice(0, 300) : '';
}
function qcReplayText(previous, ev) {
  if (ev.type === 'kloni') {
    if (['reset', 'user', 'quota', 'quota_state'].includes(ev.subtype)) return '';
    if (ev.subtype === 'notice') return qcLimitText(ev.text) || previous;
  }
  if (ev.type === 'result') {
    if (ev.terminal_reason === 'aborted_streaming') return '';
    return qcLimitText(ev.result, ev.is_error) || (!ev.result && previous) || '';
  }
  if (ev.type !== 'assistant' || ev.parent_tool_use_id) return previous;
  const content = ev.message?.content;
  return Array.isArray(content) ? qcLimitText(content.filter(b => b.type === 'text').map(b => b.text).join('\n')) : '';
}

function qcProviderUsage() {
  const a = typeof accData !== 'undefined' ? accData : null;
  const mx = (...w) => { const v = w.filter(x => x && typeof x.pct === 'number').map(x => x.pct); return v.length ? Math.max(...v) : null; };
  const out = {};
  if (a) {
    const clAccs = (a.list || []).filter(x => !x.pending && x.kind !== 'routerlab' && !x.askFirst).map(x => ({ alias: x.alias, pct: mx(x.h5, x.d7) }));
    const cxAccs = ((a.codex || {}).list || []).filter(x => !x.pending).map(x => ({ alias: x.alias, pct: x.error ? null : mx(x.h5, x.d7) }));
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
      tEl.textContent = card.dataset.cut ? 'Choisis un modèle : la discussion continue ici, avec tout son historique.' : '';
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
  const bCancel = last.querySelector('.qc-cancel');
  const bSnooze = last.querySelector('.qc-snooze');
  const bArm = last.querySelector('.qc-arm');
  if (o?.resumed) last.querySelectorAll('.qc-retry,.qc-pick-btn').forEach(b => b.hidden = true);
  if (picker && (o?.resumed || o?.canceled)) picker.style.display = 'none';
  if (o && o.armed && Number(o.at) > Date.now()) {
    last.dataset.state = '';
    last.dataset.at = String(o.at);
    if (bCancel) bCancel.style.display = '';
    if (bSnooze) bSnooze.style.display = '';
    if (bArm) bArm.style.display = 'none';
    if (!qcTickTimer) qcTickTimer = setInterval(qcTickAll, 1000);
  } else if (o && o.snoozed && Number(o.at) > Date.now()) {
    last.dataset.state = '';
    last.dataset.at = String(o.at);
    if (bSnooze) bSnooze.style.display = 'none';
    if (bCancel) bCancel.style.display = '';
    if (bArm) bArm.style.display = 'none';
    if (!qcTickTimer) qcTickTimer = setInterval(qcTickAll, 1000);
  } else if (o && o.canceled) {
    last.dataset.state = 'canceled';
    last.dataset.at = '0';
    if (bCancel) bCancel.style.display = 'none';
    if (bSnooze) bSnooze.style.display = 'none';
    if (bArm) bArm.style.display = '';
  } else if (o && o.resumed) {
    last.dataset.state = 'resumed';
    last.dataset.at = '0';
    if (bCancel) bCancel.style.display = 'none';
    if (bSnooze) bSnooze.style.display = 'none';
    if (bArm) bArm.style.display = 'none';
  }
  qcTickAll();
}

function qcAvailability(account, model, creditError) {
  const info = account?.availability;
  if (account?.error || !info) return 'unknown';
  const family = String(model || '').replace(/^(gpt-\d+)\.\d+-/, '$1-');
  const possible = info.models?.[model] ?? info.models?.[family];
  if (info.blocked || info.allowed === false || possible === false) return 'blocked';
  if (possible === true || (info.allowed === true && (!creditError || info.credits === true))) return 'available';
  return 'unknown';
}
async function qcRefreshCodex(card, picker) {
  const sid = cur, alias = card.dataset.account;
  const summary = card.querySelector('summary');
  card.checkedAt = Date.now();
  const suffix = ' · Codex · ' + alias;
  const seq = card.qcSeq = (card.qcSeq || 0) + 1;
  summary.textContent = 'Vérification…' + suffix;
  const data = await api('/api/codex-usage').catch(() => null);
  if (sid !== cur || seq !== card.qcSeq || !card.isConnected || card.dataset.state === 'resumed') return;
  const account = data?.list?.find(a => a.alias === alias);
  const state = qcAvailability(account, card.dataset.model, card.dataset.credit);
  card.dataset.check = state;
  summary.textContent = ({ available: 'Disponible', blocked: 'Limite confirmée', unknown: 'Disponibilité à vérifier' })[state] + suffix;
  if (data?.list && accData) {
    accData.codex = data;
    if (typeof renderAcc === 'function') renderAcc();
  }
  if (picker.style.display !== 'none' && !picker.dataset.busy) qcBuildPicker(picker, card);
}
// Retour sur un onglet resté ouvert, sans nouvelle lecture de l’historique.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const cards = document.querySelectorAll('#conv .qcard');
  const card = cards[cards.length - 1];
  if (card?.dataset.provider === 'Codex' && card.dataset.state !== 'resumed' && Date.now() - (card.checkedAt || 0) > 15000)
    qcRefreshCodex(card, card.querySelector('.qc-picker'));
});
function qcBuildPicker(box, card) {
  const sid = cur;
  const items = typeof launchItems !== 'undefined' ? launchItems : [];
  const usage = qcProviderUsage();
  if ((!items.length || !Object.keys(usage).length) && !box.dataset.loading && typeof loadAcc === 'function') {
    box.dataset.loading = '1'; box.textContent = 'Chargement des comptes…';
    Promise.resolve(loadAcc()).then(() => { if (sid === cur && box.isConnected) qcBuildPicker(box, card); }).catch(() => { box.textContent = 'Comptes indisponibles'; });
    return;
  }
  const chosenAcc = box.chosenAcc || (box.chosenAcc = {});
  const family = i => i.group === 'ClaudeG' ? 'GClaude' : i.group === 'Google' ? 'Gemini' : i.group;
  const provider = g => g === 'GClaude' ? 'Gemini' : g === 'OpenCodeFree' ? 'OpenCode' : g;
  const current = (a, group) => group === card.dataset.provider && a?.alias === card.dataset.account;
  const remaining = (a, group) => {
    if (current(a, group) && card.dataset.check && card.dataset.check !== 'available')
      return ({ pending: '…', blocked: 'Limité', unknown: 'À vérifier' })[card.dataset.check];
    if (current(a, group) && card.dataset.cut) return 'Terminé';
    if (current(a, group) && card.dataset.credit && !card.dataset.check) return 'Crédits épuisés';
    return a?.pct == null ? '—' : Math.max(0, Math.min(100, Math.round(100 - a.pct))) + ' %';
  };
  const tabs = ['Claude', 'Codex', 'Gemini', 'OpenCode'].filter(g =>
    items.some(i => provider(family(i)) === g) && (g === 'OpenCode' || usage[g]?.accs.length));
  if (!tabs.length) { box.textContent = 'Aucun compte disponible'; return; }
  const eligible = g => usage[g]?.accs.some(a => a.pct != null && a.pct < 100 && !(g === card.dataset.provider && a.alias === card.dataset.account));
  const restored = card.dataset.check === 'available' && tabs.includes('Codex');
  let active = (tabs.includes(box.dataset.choice) && box.dataset.choice) || (restored && 'Codex') || tabs.find(eligible) || tabs.find(g => g !== card.dataset.provider) || tabs[0];
  function paint() {
    const models = items.filter(i => provider(family(i)) === active);
    const accounts = usage[active]?.accs || [];
    const rank = a => active === card.dataset.provider && a.alias === card.dataset.account ? 101 : a.pct ?? 50;
    const best = accounts.slice().sort((a,b) => rank(a) - rank(b))[0];
    const account = accounts.find(a => a.alias === (chosenAcc[active] || (restored && active === 'Codex' && card.dataset.account))) || best;
    const row = (label, body) => '<div class="qc-line"><small>' + label + '</small>' + body + '</div>';
    const button = (cls, attrs, label, on) => '<button type="button" class="' + cls + '" ' + attrs +
      (on == null ? '' : ' aria-pressed="' + on + '"') + '>' + label + '</button>';
    box.innerHTML = row('Fournisseur', tabs.map(g => button('qc-tab', 'data-provider="' + g + '"', g, g === active)).join(''))
      + (accounts.length > 1 ? row('Restant', accounts.map(a =>
        button('qc-acc', 'data-qca="' + esc(a.alias) + '" data-qcg="' + active + '" data-noi18n',
          esc(a.alias) + ' · <b>' + remaining(a, active) + '</b>', a === account)).join('')) : '')
      + row('Modèle', models.map(i => {
        const g = family(i), other = g !== active;
        const quota = other ? usage[g]?.accs.find(a => a.alias === account?.alias) : account;
        const extra = g === 'OpenCodeFree' ? 'gratuit' : other || accounts.length === 1 ? remaining(quota, g) : '';
        return button('qc-mbtn', 'data-qckey="' + esc(i.key) + '" data-qcg="' + g +
          '" title="' + esc('Reprendre ici avec ' + i.label + (account && g !== 'OpenCodeFree' ? ' · ' + account.alias : '') + '. Le fournisseur pourra lire la discussion.') + '"',
          '<b data-noi18n>' + esc(i.label) + '</b>' + (extra ? ' <span>' + extra + '</span>' : ''));
      }).join(''));
    box.querySelectorAll('.qc-tab').forEach(b => {
      b.onclick = () => { box.dataset.choice = active = b.dataset.provider; paint(); };
    });
    box.querySelectorAll('.qc-acc').forEach(b => {
      b.onclick = () => { box.dataset.choice = active; chosenAcc[active] = b.dataset.qca; paint(); };
    });
    box.querySelectorAll('.qc-mbtn').forEach(b => {
      b.onclick = async () => {
        const g = b.dataset.qcg, key = b.dataset.qckey;
        const acc = active === 'OpenCode' ? undefined : account?.alias;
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
  const startup = qcGoogleStartError.test(o.msg || '');
  const who = eng + (o && o.account ? ' · ' + o.account : '');

  const card = el('div', 'qcard', '');
  card.dataset.provider = ({ codex: 'Codex', claude: 'Claude', agy: 'Gemini', opencode: 'OpenCode' })[o.engine] || '';
  card.dataset.account = o.account || '';
  card.dataset.model = o.model || s?.model || '';
  if (/out of credits|insufficient credits|credit balance is too low/i.test(o.msg || '')) card.dataset.credit = '1';
  if (o.cut) card.dataset.cut = '1'; // abonnement Claude fini : rien a attendre, on choisit un autre modele
  card.dataset.at = String(activeAt || 0);
  if (o.recovered && !activeAt) card.dataset.state = 'manual';
  else if (!(activeAt > Date.now())) card.dataset.state = s && s.quotaAt ? '' : 'resumed';
  const armed = activeAt > Date.now();
  const canArm = !startup && !o.cut && card.dataset.state !== 'resumed';
  card.innerHTML = ''
    + '<details><summary title="' + esc(o.msg || who) + '">' + (startup ? 'Échec du démarrage' : o.cut ? 'Abonnement terminé' : card.dataset.credit ? 'Crédits épuisés' : 'Quota atteint') + ' · ' + esc(who) + '</summary>'
    + '<div class="qc-waitbtns"><button type="button" class="qc-btn qc-retry">Réessayer</button>'
    + (canArm ? '<button type="button" class="qc-btn qc-snooze"' + (armed && !(s && s.later) ? '' : ' style="display:none"') + ' title="Mettre dans Plus tard (0 RAM) : se réveille et reprend toute seule au reset">En veille jusqu’au reset</button>' : '')
    + (canArm ? '<button type="button" class="qc-btn qc-arm"' + (!armed ? '' : ' style="display:none"') + ' title="Programmer une reprise automatique dès que le quota se libère">Reprendre au reset</button>' : '')
    + '<button type="button" class="qc-btn qc-cancel"' + (armed ? '' : ' style="display:none"') + '>Annuler l’attente</button>'
    + '<button type="button" class="qc-btn qc-pick-btn">Changer de modèle</button>'
    + '<button type="button" class="qc-btn qc-copy-btn">Copier ID + reprise</button></div></details>'
    + '<div class="qc-tline"></div>'
    + '<div class="qc-picker" style="display:none"></div>';

  stick(() => conv.appendChild(card));

  const act = async action => {
    const sid = cur; if (!sid) return;
    const post = typeof apiHttp === 'function' ? apiHttp : api;
    const payload = { id: sid, action };
    if (action === 'arm' || action === 'snooze') payload.recovered = true;
    const r = await post('/api/quota-action', payload).catch(e => ({ error: e.message }));
    if (r && r.error) return toast(r.error);
    if (action === 'arm') {
      if (s) s.quotaAt = r.at || 0;
      updateQuotaCards({ armed: true, at: r.at });
      toast('Reprise auto programmée au reset');
    } else if (action === 'snooze') {
      if (s) { s.quotaAt = r.at || 0; s.later = true; }
      updateQuotaCards({ snoozed: true, at: r.at });
      toast('En veille jusqu’au reset · reprendra automatiquement');
      if (sid === cur && typeof showWelcome === 'function') showWelcome();
    } else {
      if (s) s.quotaAt = 0;
      updateQuotaCards(action === 'retry' ? { resumed: true } : { canceled: true });
    }
    if (typeof loadList === 'function') loadList();
  };

  const bRetry = card.querySelector('.qc-retry');
  if (startup && bRetry) {
    // Le premier prompt n’a pas forcément atteint le moteur. Reprendre avec le fichier du fil.
    bRetry.hidden = o.engine !== 'agy' || !o.account || !s?.model;
    bRetry.onclick = async () => {
      if (cur !== s.id || bRetry.disabled) return;
      bRetry.disabled = true;
      const r = await api('/api/continue-here', { id: s.id, retry: true, engine: 'agy',
        model: card.dataset.model, account: o.account }).catch(e => ({ error: e.message }));
      bRetry.disabled = false;
      if (r.error) toast(r.error);
    };
  } else if (bRetry) bRetry.onclick = () => act('retry');
  const bCancel = card.querySelector('.qc-cancel');
  if (bCancel) bCancel.onclick = () => act('cancel');
  const bSnooze = card.querySelector('.qc-snooze');
  if (bSnooze) bSnooze.onclick = () => act('snooze');
  const bArm = card.querySelector('.qc-arm');
  if (bArm) bArm.onclick = () => act('arm');

  const picker = card.querySelector('.qc-picker');
  const bPick = card.querySelector('.qc-pick-btn');
  if (picker && bPick && (o.recovered || (activeAt > Date.now() && (typeof st === 'undefined' || !st?.replaying || s?.quotaAt === activeAt)))) {
    if (o.engine === 'codex' && (o.recovered || st?.replaying)) {
      card.dataset.check = 'pending';
      qcRefreshCodex(card, picker);
    }
    qcBuildPicker(picker, card); picker.style.display = ''; bPick.classList.add('on');
  }
  if (bPick && picker) bPick.onclick = () => {
    const open = picker.style.display === 'none';
    if (open) { if (card.dataset.provider === 'Codex') qcRefreshCodex(card, picker); qcBuildPicker(picker, card); picker.style.display = ''; bPick.classList.add('on'); picker.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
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
    const payload = 'Reprends cette discussion KloniDesk interrompue et continue le travail :\n'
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
