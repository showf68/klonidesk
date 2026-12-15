'use strict';
// ---------- Menu du modele = « Moteur » : fournisseur, compte, modele (03/12/2026) ----------
let engView = null, engLastCur = null; const engAcc = {}; // fournisseur regarde dans le menu ; compte choisi pour un AUTRE fournisseur
const ENG = [['Claude', 'Anthropic'], ['Codex', 'OpenAI'], ['Gemini', 'Gemini'], ['OpenCode', 'OpenCode'], ['RouterLab', 'RouterLab']];
const engTab = g => g === 'GClaude' ? 'Claude' : g;
const engIsG = g => g === 'Gemini' || g === 'GClaude';
const engItemGrp = i => i.group === 'ClaudeG' ? 'GClaude' : i.group === 'Google' ? 'Gemini' : i.group === 'OpenCodeFree' ? 'OpenCode' : i.group;
const engCurGrp = s => s.opencode ? 'OpenCode' : s.agy ? (/claude|gpt/i.test(s.model || '') ? 'GClaude' : 'Gemini') : s.engine === 'codex' ? 'Codex' : accData?.list?.some(a => a.kind === 'routerlab' && a.alias === s.account) ? 'RouterLab' : 'Claude';
function engWhen(sec) { if (!sec) return ''; const ms = sec * 1000 - Date.now(); if (ms <= 0) return 'réinitialisé'; const h = Math.floor(ms / 3600e3); return 'remise à zéro ' + (h < 24 ? 'dans ' + h + ' h' : new Date(sec * 1000).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })); }
function engAccounts(g) {
  const a = typeof accData !== 'undefined' && accData; if (!a) return [];
  const mx = (...w) => { const v = w.filter(Boolean).map(x => x.pct); return v.length ? Math.max(...v) : null; };
  if (g === 'Claude' || g === 'RouterLab') {
    const base = (a.list || []).filter(x => !x.pending).map(x => ({ alias: x.alias, pct: x.d7 ? x.d7.pct : null, sub: x.kind === 'routerlab' ? (x.credit?.left != null ? '≈ ' + x.credit.left.toFixed(2) + ' $ · ' : '') + (x.credit?.haiku === false ? 'Haiku indisponible' : x.credit?.haiku ? 'Haiku disponible' : 'relais payant') : x.d7 ? 'semaine · ' + engWhen(x.d7.resetsAt) : 'pas de limite lue', sec: x.kind === 'routerlab', lock: !!x.askFirst }));
    if (g === 'RouterLab') return base.filter(x => x.sec);
    const win = w => !w ? '' : (w.d7 ? 'semaine ' + w.d7.pct + ' %' : '') + (w.d7 && w.h5 ? ' · ' : '') + (w.h5 ? '5 h ' + w.h5.pct + ' %' : '');
    const gCl = ((a.google || {}).list || []).filter(x => !x.pending).map(x => { const w = x.cl; return { alias: x.alias, pct: w ? mx(w.d7, w.h5) : null, sub: 'Claude via Google : ' + (win(w) || 'pas de limite lue'), viaG: true }; });
    return [...base.filter(x => !x.sec), ...gCl];
  }
  if (g === 'Codex') return ((a.codex || {}).list || []).filter(x => !x.pending).map(x => { const w = x.d7 || x.h5; return { alias: x.alias, pct: mx(x.d7, x.h5), sub: w ? (x.d7 ? 'semaine' : '5 h') + ' · ' + engWhen(w.resetsAt) : 'pas de limite lue' }; });
  if (g === 'OpenCode') {
    const oc = a.opencode;
    return oc && oc.available ? [{ alias: oc.email || 'OpenCode', pct: oc.ultra ? oc.quota?.pct ?? null : null, sub: oc.ultra ? 'Pilote Google AI Ultra (quota bonus séparé)' : 'OpenCode (non connecté Ultra)' }] : [];
  }
  const fam = g === 'GClaude' ? 'cl' : 'gem', win = w => !w ? '' : (w.d7 ? 'semaine ' + w.d7.pct + ' %' : '') + (w.d7 && w.h5 ? ' · ' : '') + (w.h5 ? '5 h ' + w.h5.pct + ' %' : '');
  return ((a.google || {}).list || []).filter(x => !x.pending).map(x => { const w = x[fam]; return { alias: x.alias, pct: w ? mx(w.d7, w.h5) : null, sub: (g === 'GClaude' ? 'Claude + GPT' : 'Gemini') + ' : ' + (win(w) || 'pas de limite lue'), off: x.on === false }; });
}
let engAccOpen = false, engSig = '', engAsk = ''; // engAsk : compte a permission en attente de confirmation
const engNote = vg => 'Continuer ici avec <b>' + esc(vg === 'GClaude' ? 'Claude via Google' : ENG.find(x => x[0] === vg)[1]) + '</b>. Le compte choisi pourra lire le texte de la discussion.';
async function engContinueHere(key, alias) {
  const item = launchItems.find(i => i.key === key), id = cur;
  if (!item || !id) return;
  const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + item.attrs + '></b>';
  const d = tmp.firstChild.dataset, group = engItemGrp(item);
  const a = engAccounts(group).filter(x => !x.lock && !x.viaG && !x.sec).sort((a,b) => (a.pct ?? 50) - (b.pct ?? 50))[0];
  const account = alias || a?.alias;
  if (!account && d.engine !== 'opencode') return toast('Choisis un compte connecté.');
  const s = sessions.find(x => x.id === id);
  const r = await api('/api/continue-here', { id, account, model: d.model, preset: d.p, engine: d.engine || 'claude', at: s?.quotaAt || 0 }).catch(e => ({ error: e.message }));
  if (r.error) return toast(r.error);
  if (id === cur) { engView = null; engAccOpen = false; engSig = ''; }
  toast('Même discussion · ' + item.label + (account ? ' · ' + account : '') + (s?.quotaAt ? ' · reprise envoyée' : ' · au prochain message'));
}
function engPaint() {
  const tabs = $('#provtabs'), row = $('#accrow'); if (!tabs || !row) return;
  const s = sessions.find(x => x.id === cur);
  tabs.style.display = row.style.display = s ? '' : 'none';
  let note = $('#swnote'); if (note) note.remove();
  if (!s) return;
  if (engLastCur !== cur) { engLastCur = cur; engView = null; engAccOpen = false; }
  const cg = engCurGrp(s), view = engView || cg, seg = $('#seg'), er = $('#effrow');
  const accs = engAccounts(engTab(view));
  const vg = engTab(view) === 'Claude' && accs.length === 1 ? (accs[0].viaG ? 'GClaude' : 'Claude') : view;
  const other = vg !== cg;
  const now = accs.length === 1 ? accs[0].alias : (other ? engAcc[vg] : (s.account || (typeof lastStatus !== 'undefined' && lastStatus && lastStatus.account) || (typeof accData !== 'undefined' && accData && cg === 'Claude' ? accData.active : '') || ''));
  const sig = JSON.stringify([cur, cg, vg, engAccOpen, now, accs, engAcc[vg] || '', engAsk]);
  const same = sig === engSig && tabs.childElementCount > 0; engSig = sig; // pas de redessin identique : la liste des comptes clignotait a chaque rafraichissement du statut
  if (!same) tabs.innerHTML = ENG.map(([g, n]) => '<button type="button" role="tab" class="ptab' + (g === engTab(vg) ? ' on' : '') + (g === engTab(cg) ? ' cur' : '') + '" data-g="' + g + '" title="' + (g === engTab(cg) ? 'Fournisseur de cette discussion' : 'Voir ' + n) + '"><span>' + n + '</span></button>').join('');
  const lv = p => p == null ? '' : p >= 90 ? ' bad' : p >= 70 ? ' mid' : '';
  const selected = a => a.alias === now && !!a.viaG === (vg === 'GClaude');
  const curA = accs.length === 1 ? accs[0] : accs.find(selected);
  const account = vg === 'OpenCode' ? undefined : curA?.alias;
  row.classList.toggle('claude-pair', engTab(vg) === 'Claude');
  const bar = a => a.pct == null ? '' : '<span class="abar"><i class="' + lv(a.pct).trim() + '" style="width:' + Math.max(2, Math.min(100, a.pct)) + '%"></i></span>';
  if (!same && accs.length === 1) {
    const quota = curA.pct == null ? esc(curA.sec ? curA.sub : 'Quota indisponible')
      : bar(curA) + '<b class="' + lv(curA.pct).trim() + '">' + curA.pct + ' % utilisé</b>';
    row.innerHTML = '<div class="acctrig single" title="' + esc(curA.sub) + '"><span class="an" data-noi18n>' +
      esc(curA.alias + (curA.viaG ? ' · via Google' : '') + (curA.lock ? ' 🔒' : '')) + '</span>' + quota + '</div>';
  } else if (!same) row.innerHTML = accs.length
    ? '<button type="button" class="acctrig' + (engAccOpen ? ' open' : '') + '" aria-expanded="' + engAccOpen + '"><span class="ai">\uD83D\uDC64</span><span class="an" data-noi18n>' + esc(curA ? curA.alias + (curA.viaG ? ' · via Google' : '') : (now || (other ? 'automatique' : 'compte actif'))) + '</span>' + (curA ? bar(curA) + (curA.pct != null ? '<b class="' + lv(curA.pct).trim() + '">' + curA.pct + ' %</b>' : '') : (other ? '<small>le moins entamé</small>' : '')) + '<i>\u25BE</i></button>'
      + (engAccOpen ? '<div class="accdrop">' + accs.map(a => '<button type="button" class="arow' + (a.sec ? ' routerlab' : '') + (selected(a) ? ' on' : '') + (a.off ? ' off' : '') + '" data-a="' + esc(a.alias) + '"' + (a.viaG ? ' data-viag="1"' : '') + '><span class="an" data-noi18n>' + esc(a.alias) + (a.sec ? ' <em>secours</em>' : '') + (a.viaG ? ' <em class="vg">via Google</em>' : '') + (a.lock ? ' <em class="lk" title="Compte prêté : il faut la permission de son propriétaire">🔒 sur permission</em>' : '') + '</span>' + (a.pct != null ? '<b class="' + lv(a.pct).trim() + '">' + a.pct + ' %</b>' : '<b>—</b>') + bar(a) + '<small>' + esc(a.sub || '') + '</small>' + (selected(a) ? '<i class="ck">\u2713</i>' : '') + '</button>').join('') + '</div>' : '')
    : '<span class="al">Aucun compte connecté</span>';
  if (!same && engAsk) row.insertAdjacentHTML('beforeend', '<div class="askbox"><b>Ce compte n’est pas à toi.</b><span>' + esc(engAsk) + ' est prêté : n’y touche que si son propriétaire t’a donné la permission maintenant.</span><div><button type="button" class="askyes">Oui, il m’a autorisé</button><button type="button" class="askno">Annuler</button></div></div>');
  if (vg === 'RouterLab') {
    seg.style.display = ''; er.style.display = 'none';
    delete seg.dataset.ev;
    const models = accData?.rlModels || [];
    if (!models.length) { seg.textContent = 'Modèles de secours indisponibles'; return; }
    seg.innerHTML = models.map(m => '<button type="button" data-rl="' + esc(m.id) + '" title="' + esc('Nouvelle discussion RouterLab · ' + m.price) + '">' + modelTile(m.name, m.id, m.id) + '</button>').join('');
    for (const b of seg.querySelectorAll('[data-rl]')) b.onclick = () => {
      const preset = meta.presets?.[0];
      if (!preset || !models.some(m => m.id === b.dataset.rl)) return toast('Modèle de secours indisponible');
      if (!curA || !accData.list.some(a => a.kind === 'routerlab' && !a.pending && a.alias === curA.alias)) return toast('Compte de secours indisponible');
      launchLabelNext = b.textContent.trim();
      newSessions(preset.id, 1, null, b.dataset.rl, curA.alias);
    };
    const n = el('div', 'swnote', 'RouterLab · relais tiers payant. Choisir un modèle ouvre une nouvelle discussion sans transférer ce fil.');
    n.id = 'swnote'; seg.after(n); return;
  }
  if (other) {
    const its = launchItems.filter(i => engItemGrp(i) === vg);
    seg.style.display = ''; er.style.display = 'none';
    if (seg.dataset.ev === vg + ':' + account && seg.querySelector('[data-key]')) { if (!$('#swnote')) { const n0 = el('div', 'swnote', ''); n0.id = 'swnote'; seg.after(n0); n0.innerHTML = engNote(vg); } return; }
    seg.dataset.ev = vg + ':' + account;
    seg.innerHTML = its.map(i => '<button type="button" class="' + i.cls + '" data-key="' + esc(i.key) + '" data-sub="' + esc((i.desc || '').split(':').pop().trim()) + '" title="' + esc('Continuer ici avec ' + i.label) + '">' + modelTile(i.label, i.attrs, i.desc) + '</button>').join('');
    seg.querySelectorAll('button').forEach(b => bindModelGestures(b,
      e => { e.stopPropagation(); engContinueHere(b.dataset.key, account); },
      e => { e.stopPropagation(); engHandoff(b.dataset.key, account || undefined); }
    ));
    const n = el('div', 'swnote', engNote(vg)); n.id = 'swnote';
    seg.after(n);
  } else { delete seg.dataset.ev; }
  if (vg === 'OpenCode' && !seg.querySelector('.oc-model-row')) {
    const google = el('div', 'oc-model-row', ''), others = el('div', 'oc-model-row', '');
    for (const b of seg.querySelectorAll('button')) {
      const id = b.dataset.id || (b.dataset.key || '').slice(3);
      const viaGoogle = meta.opencodeModels?.find(m => m.id === id)?.isGoogle ?? id.startsWith('google-ai-plan/');
      (viaGoogle ? google : others).appendChild(b);
    }
    for (const r of [google, others]) if (r.childElementCount) seg.appendChild(r);
  }
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('#provtabs .ptab');
  if (t) { e.stopPropagation(); engAccOpen = false; engView = t.dataset.g === 'Claude' && engCurGrp(sessions.find(x => x.id === cur) || {}) === 'GClaude' ? 'GClaude' : t.dataset.g; if (typeof updateTop === 'function') updateTop(); engPaint(); return; }
  const tg = e.target.closest && e.target.closest('#accrow button.acctrig');
  if (tg) { e.stopPropagation(); engAccOpen = !engAccOpen; engPaint(); return; }
  if (e.target.closest && e.target.closest('#accrow .askno')) { e.stopPropagation(); engAsk = ''; engPaint(); return; }
  const yes = e.target.closest && e.target.closest('#accrow .askyes');
  if (yes) { e.stopPropagation(); const al = engAsk; engAsk = ''; return engSwitchTo(al, true); }
  const c = e.target.closest && e.target.closest('#accrow .arow');
  if (!c) return;
  e.stopPropagation();
  const s = sessions.find(x => x.id === cur); if (!s) return;
  const cg = engCurGrp(s), tab = engTab(engView || cg), alias = c.dataset.a;
  const vg = tab === 'Claude' && c.dataset.viag === '1' ? 'GClaude' : tab;
  engAccOpen = false;
  engView = vg;
  if (vg !== cg) {
    engAcc[vg] = alias;
    updateTop();
    return;
  }
  if (cg === 'Claude' && c.querySelector('.lk') && alias !== s.account) { engAsk = alias; engPaint(); return; }
  if (cg === 'Claude') { updateTop(); return engSwitchTo(alias, false); }
  if (cg === 'GClaude') updateTop();
  if (cg === 'Codex') return engSwitchTo(alias, false);
  // Google : reprendre dans le même fil.
  const it = launchItems.find(i => engItemGrp(i) === cg && i.attrs.includes('data-model="' + s.model + '"')) || launchItems.find(i => engItemGrp(i) === cg);
  if (it) engContinueHere(it.key, alias);
});
if (typeof updateTop === 'function') { const _ut = updateTop; updateTop = function () { const r = _ut.apply(this, arguments); try { engPaint(); } catch (e) { /* menu pas pret */ } return r; }; }

async function engSwitchTo(alias, allowed) {
  const s = sessions.find(x => x.id === cur); if (!s) return;
  const r = await api('/api/session-account', { id: cur, account: alias, allowed: !!allowed }).catch(x => ({ error: x.message }));
  if (r.askFirst) { engAsk = alias; engPaint(); return; }
  if (r.error) { toast(r.error); return; }
  s.account = alias; toast(r.same ? 'Déjà sur le compte ' + alias : r.later ? 'Compte choisi : ' + alias + ' — pris dès que Claude a fini son tour en cours' : r.empty ? 'Compte changé : ' + alias + ' (session vide, relancée dessus)' : 'Compte changé : ' + alias + ' dès le prochain message (même conversation)');
  engPaint(); if (typeof renderInfo === 'function') renderInfo();
}
