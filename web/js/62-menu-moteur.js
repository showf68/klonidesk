'use strict';
// ---------- Menu du modele = « Moteur » : fournisseur, compte, modele (03/12/2026) ----------
let engView = null, engLastCur = null; const engAcc = {}; // fournisseur regarde dans le menu ; compte choisi pour un AUTRE fournisseur
const ENG = [['Claude', 'Anthropic'], ['Codex', 'OpenAI'], ['Gemini', 'Gemini'], ['GClaude', 'Claude-G'], ['OpenCode', 'OpenCode']]; // 03/12 + 11/12 : Google natif, Claude par Google et OpenCode separes
const engIsG = g => g === 'Gemini' || g === 'GClaude';
const engItemGrp = i => i.group === 'ClaudeG' ? 'GClaude' : i.group === 'Google' ? 'Gemini' : i.group === 'OpenCodeFree' ? 'OpenCode' : i.group;
const engCurGrp = s => s.opencode ? 'OpenCode' : s.agy ? (/claude|gpt/i.test(s.model || '') ? 'GClaude' : 'Gemini') : s.engine === 'codex' ? 'Codex' : 'Claude';
function engWhen(sec) { if (!sec) return ''; const ms = sec * 1000 - Date.now(); if (ms <= 0) return 'réinitialisé'; const h = Math.floor(ms / 3600e3); return 'remise à zéro ' + (h < 24 ? 'dans ' + h + ' h' : new Date(sec * 1000).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })); }
function engAccounts(g) {
  const a = typeof accData !== 'undefined' && accData; if (!a) return [];
  const mx = (...w) => { const v = w.filter(Boolean).map(x => x.pct); return v.length ? Math.max(...v) : null; };
  if (g === 'Claude') {
    const base = (a.list || []).filter(x => !x.pending).map(x => ({ alias: x.alias, pct: x.d7 ? x.d7.pct : null, sub: x.kind === 'routerlab' ? 'crédit de secours' : x.d7 ? 'semaine · ' + engWhen(x.d7.resetsAt) : 'pas de limite lue', sec: x.kind === 'routerlab', lock: !!x.askFirst }));
    const win = w => !w ? '' : (w.d7 ? 'semaine ' + w.d7.pct + ' %' : '') + (w.d7 && w.h5 ? ' · ' : '') + (w.h5 ? '5 h ' + w.h5.pct + ' %' : '');
    const gCl = ((a.google || {}).list || []).filter(x => !x.pending).map(x => { const w = x.cl; return { alias: x.alias, pct: w ? mx(w.d7, w.h5) : null, sub: 'Claude via Google : ' + (win(w) || 'pas de limite lue'), viaG: true }; });
    return base.concat(gCl);
  }
  if (g === 'Codex') return ((a.codex || {}).list || []).filter(x => !x.pending).map(x => { const w = x.d7 || x.h5; return { alias: x.alias, pct: mx(x.d7, x.h5), sub: w ? (x.d7 ? 'semaine' : '5 h') + ' · ' + engWhen(w.resetsAt) : 'pas de limite lue' }; });
  if (g === 'OpenCode') {
    const oc = a.opencode;
    return oc && oc.available ? [{ alias: oc.email || 'OpenCode', pct: null, sub: oc.ultra ? 'Pilote Google AI Ultra (quota bonus séparé)' : 'OpenCode (non connecté Ultra)' }] : [];
  }
  const fam = g === 'GClaude' ? 'cl' : 'gem', win = w => !w ? '' : (w.d7 ? 'semaine ' + w.d7.pct + ' %' : '') + (w.d7 && w.h5 ? ' · ' : '') + (w.h5 ? '5 h ' + w.h5.pct + ' %' : '');
  return ((a.google || {}).list || []).filter(x => !x.pending).map(x => { const w = x[fam]; return { alias: x.alias, pct: w ? mx(w.d7, w.h5) : null, sub: (g === 'GClaude' ? 'Claude + GPT' : 'Gemini') + ' : ' + (win(w) || 'pas de limite lue'), off: x.on === false }; });
}
let engAccOpen = false, engSig = '', engAsk = ''; // engAsk : compte a permission en attente de confirmation
const engNote = vg => 'Continuer ici avec <b>' + esc(ENG.find(x => x[0] === vg)[1]) + '</b>. Le compte choisi pourra lire le texte de la discussion.';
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
  const cg = engCurGrp(s), vg = engView || cg, other = vg !== cg, seg = $('#seg'), er = $('#effrow');
  const accs0 = engAccounts(vg), now0 = other ? engAcc[vg] : (s.account || (typeof lastStatus !== 'undefined' && lastStatus && lastStatus.account) || (typeof accData !== 'undefined' && accData && cg === 'Claude' ? accData.active : '') || '');
  const sig = JSON.stringify([cur, cg, vg, engAccOpen, now0, accs0, engAcc[vg] || '', engAsk]);
  const same = sig === engSig && tabs.childElementCount > 0; engSig = sig; // pas de redessin identique : la liste des comptes clignotait a chaque rafraichissement du statut
  if (!same) tabs.innerHTML = ENG.map(([g, n]) => '<button type="button" role="tab" class="ptab' + (g === vg ? ' on' : '') + (g === cg ? ' cur' : '') + '" data-g="' + g + '" title="' + (g === cg ? 'Fournisseur de cette discussion' : 'Voir ' + n) + '"><span>' + n + '</span></button>').join('');
  const accs = engAccounts(vg), now = other ? engAcc[vg] : (s.account || (typeof lastStatus !== 'undefined' && lastStatus && lastStatus.account) || (typeof accData !== 'undefined' && accData && cg === 'Claude' ? accData.active : '') || '');
  const lv = p => p == null ? '' : p >= 90 ? ' bad' : p >= 70 ? ' mid' : '';
  const curA = accs.find(a => a.alias === now) || (accs.length ? null : null);
  const bar = a => a.pct == null ? '' : '<span class="abar"><i class="' + lv(a.pct).trim() + '" style="width:' + Math.max(2, Math.min(100, a.pct)) + '%"></i></span>';
  if (!same) row.innerHTML = accs.length
    ? '<button type="button" class="acctrig' + (engAccOpen ? ' open' : '') + '" aria-expanded="' + engAccOpen + '"><span class="ai">\uD83D\uDC64</span><span class="an" data-noi18n>' + esc(curA ? curA.alias : (now || (other ? 'automatique' : 'compte actif'))) + '</span>' + (curA ? bar(curA) + (curA.pct != null ? '<b class="' + lv(curA.pct).trim() + '">' + curA.pct + ' %</b>' : '') : (other ? '<small>le moins entamé</small>' : '')) + '<i>\u25BE</i></button>'
      + (engAccOpen ? '<div class="accdrop">' + accs.map(a => '<button type="button" class="arow' + (a.alias === now && !a.viaG ? ' on' : '') + (a.off ? ' off' : '') + '" data-a="' + esc(a.alias) + '"' + (a.viaG ? ' data-viag="1"' : '') + '><span class="an" data-noi18n>' + esc(a.alias) + (a.sec ? ' <em>secours</em>' : '') + (a.viaG ? ' <em class="vg">via Google</em>' : '') + (a.lock ? ' <em class="lk" title="Compte prêté : il faut la permission de son propriétaire">🔒 sur permission</em>' : '') + '</span>' + (a.pct != null ? '<b class="' + lv(a.pct).trim() + '">' + a.pct + ' %</b>' : '<b>—</b>') + bar(a) + '<small>' + esc(a.sub || '') + '</small>' + (a.alias === now && !a.viaG ? '<i class="ck">\u2713</i>' : '') + '</button>').join('') + '</div>' : '')
    : '<span class="al">Aucun compte connecté</span>';
  if (!same && engAsk) row.insertAdjacentHTML('beforeend', '<div class="askbox"><b>Ce compte n’est pas à toi.</b><span>' + esc(engAsk) + ' est prêté : n’y touche que si son propriétaire t’a donné la permission maintenant.</span><div><button type="button" class="askyes">Oui, il m’a autorisé</button><button type="button" class="askno">Annuler</button></div></div>');
  if (other) {
    const its = launchItems.filter(i => engItemGrp(i) === vg);
    seg.style.display = ''; er.style.display = 'none';
    if (seg.dataset.ev === vg + ':' + engAcc[vg] && seg.querySelector('[data-key]')) { if (!$('#swnote')) { const n0 = el('div', 'swnote', ''); n0.id = 'swnote'; seg.after(n0); n0.innerHTML = engNote(vg); } return; }
    seg.dataset.ev = vg + ':' + engAcc[vg];
    seg.innerHTML = its.map(i => '<button type="button" class="' + i.cls + '" data-key="' + esc(i.key) + '" data-sub="' + esc((i.desc || '').split(':').pop().trim()) + '" title="' + esc('Continuer ici avec ' + i.label) + '">' + modelTile(i.label, i.attrs, i.desc) + '</button>').join('');
    seg.querySelectorAll('button').forEach(b => bindModelGestures(b,
      e => { e.stopPropagation(); engContinueHere(b.dataset.key, engAcc[vg]); },
      e => { e.stopPropagation(); engHandoff(b.dataset.key, engAcc[vg] || undefined); }
    ));
    const n = el('div', 'swnote', engNote(vg)); n.id = 'swnote';
    seg.after(n);
  } else { delete seg.dataset.ev; }
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('#provtabs .ptab');
  if (t) { e.stopPropagation(); engAccOpen = false; engView = t.dataset.g; if (typeof updateTop === 'function') updateTop(); engPaint(); return; }
  const tg = e.target.closest && e.target.closest('#accrow .acctrig');
  if (tg) { e.stopPropagation(); engAccOpen = !engAccOpen; engPaint(); return; }
  if (e.target.closest && e.target.closest('#accrow .askno')) { e.stopPropagation(); engAsk = ''; engPaint(); return; }
  const yes = e.target.closest && e.target.closest('#accrow .askyes');
  if (yes) { e.stopPropagation(); const al = engAsk; engAsk = ''; return engSwitchTo(al, true); }
  const c = e.target.closest && e.target.closest('#accrow .arow');
  if (!c) return;
  e.stopPropagation();
  const s = sessions.find(x => x.id === cur); if (!s) return;
  const cg = engCurGrp(s), vg = engView || cg, alias = c.dataset.a;
  if (vg === cg && cg === 'Claude' && c.querySelector('.lk') && alias !== s.account) { engAccOpen = false; engAsk = alias; engPaint(); return; } // compte prete : confirmation d'abord
  engAccOpen = false;
  if (vg !== cg) {
    if (vg === 'Claude' && c.dataset.viag === '1') { engView = 'GClaude'; engAcc.GClaude = alias; engPaint(); return; }
    engAcc[vg] = engAcc[vg] === alias ? null : alias; engPaint(); return;
  }
  if (cg === 'Claude') {
    if (c.dataset.viag === '1') {
      const wantSonnet = /sonnet|haiku/i.test(s.model || '');
      const it = launchItems.find(i => engItemGrp(i) === 'GClaude' && new RegExp(wantSonnet ? 'sonnet' : 'opus', 'i').test(i.attrs)) || launchItems.find(i => engItemGrp(i) === 'GClaude');
      if (it) return engContinueHere(it.key, alias);
      return toast('Aucun modèle Claude disponible sur ce compte Google');
    }
    return engSwitchTo(alias, false);
  }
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
