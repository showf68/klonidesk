'use strict';
// ---------- Panneau d'informations a droite : session, limites, demande initiale, etapes, taches, fichiers ----------
// Tout vient de ce qui est deja affiche (conversation + barre d'etat) : aucun appel en plus, aucun cout.
let lastStatus = null, infoT = null;
let infoGrip = null;
let recapCache = null; // { id, data } : fil de la session affichee (GET /api/recap)
async function loadRecap() { const id = cur; if (!id) return; try { const d = await api('/api/recap?id=' + id); if (id === cur) { recapCache = { id, data: d }; renderInfo(); } } catch (e) { /* plus tard */ } } // poignee de largeur du panneau (creee dans 32-largeurs), remise a chaque rafraichissement
function applyInfo() {
  const on = prefGet('info', 'on') === 'on' && innerWidth >= 1250;
  document.body.classList.toggle('info-on', on);
  $('#infobtn').classList.toggle('on', on);
  // au chargement de CE fichier, accRing (30-comptes) n'existe pas encore : « accRing is not defined » a chaque ouverture de la page
  // (audit 25/11) ; le panneau se remplit au 1er etat recu, comme avant.
  if (on && typeof accRing === 'function') renderInfo();
}
addEventListener('resize', () => { clearTimeout(applyInfo.t); applyInfo.t = setTimeout(applyInfo, 200); });
$('#infobtn').onclick = () => {
  if (innerWidth < 1250) { toast('Fenetre trop etroite pour le panneau (1250 px minimum)'); return; }
  prefSet('info', document.body.classList.contains('info-on') ? 'off' : 'on'); applyInfo();
};
$('#gearbtn').onclick = () => openSettings();
function infoSoon() { if (!document.body.classList.contains('info-on') && !document.body.classList.contains('info-open')) return; clearTimeout(infoT); infoT = setTimeout(renderInfo, 700); }
new MutationObserver(infoSoon).observe(conv, { childList: true });
function limBlock(label, w, span, extra) {
  if (!w) return '';
  const c = span ? pace(w) : lvl(w.pct, 50, 75);
  const reset = w.resetsAt ? accWhen(w.resetsAt) : '';
  const rythme = span && w.elapsed > 2 ? (w.pct / w.elapsed > 1.2 ? ' · plus vite que le temps' : ' · dans le rythme') : '';
  return '<div class="lim"><div class="t"><span>' + label + '</span><b>' + w.pct + ' %</b></div><div class="bar2"><i class="' + c + '" style="width:' + Math.max(2, Math.min(100, w.pct)) + '%"></i></div><small>' + esc((extra || reset) + rythme) + '</small></div>';
}
// meme regle que le bouton « Fermer » de la ligne de session a gauche (10-sessions-vivantes) : fini ou vide, et pas en travail
function closeReady(s) { if (!s) return false; const empty = !!s.empty && s.status !== 'working' && s.status !== 'waiting'; return (!!s.canClose || empty) && s.status !== 'working'; }
function infoModelLabel(s, d, isCx, fam) {
  const raw = String((d && (d.ocmodel || d.gmodel || d.model)) || (s && s.model) || '').trim();
  if (isCx && s && s.opencode) {
    const clean = raw.replace(/^[^/]+\//, '').replace(/-(low|medium|high|xhigh)$/i, '');
    const map = { 'gemini-4-neon': 'Neon', 'gemini-4-carbon': 'Carbon', 'gemini-4-hydrogen': 'Hydrogen', 'big-pickle': 'Big Pickle' };
    const nice = map[clean.toLowerCase()] || clean.replace(/^OpenCode\s*·\s*/i, '');
    return nice ? 'OpenCode · ' + nice : 'OpenCode';
  }
  if (isCx && s && s.agy) {
    const clean = raw.replace(/^Google\s*·\s*/i, '').replace(/-(low|medium|high|xhigh)$/i, '');
    const map = { 'gemini-4-neon': 'Neon', 'gemini-4-carbon': 'Carbon', 'gemini-4-hydrogen': 'Hydrogen', 'gemini-helium': 'Helium', 'claude-opus-5-5': 'Opus', 'claude-sonnet-5-5': 'Sonnet', 'orchestrator': 'Orchestrator' };
    const nice = map[clean.toLowerCase()] || clean;
    return nice ? 'Google · ' + nice : 'Google';
  }
  if (isCx) {
    const lo = raw.toLowerCase();
    const nice = /astra/.test(lo) ? 'Astra' : /sol/.test(lo) ? 'Sol' : /terra/.test(lo) ? 'Terra' : /luna/.test(lo) ? 'Luna' : raw.replace(/^Codex\s*·\s*/i, '');
    return nice ? 'Codex · ' + nice : 'Codex';
  }
  const mapCl = { fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
  const nice = (fam && mapCl[fam]) || (raw ? raw.replace(/^claude-/i, '').replace(/-\d{8}$/, '') : '');
  return nice ? 'Claude · ' + nice : 'Claude';
}
function renderInfo() {
  if (!document.body.classList.contains('info-on') && !document.body.classList.contains('info-open')) return;
  if (typeof fpActive === 'function' && fpActive()) return; // un fichier est ouvert dans le panneau (59-explorateur-fichiers-droite.js)
  const box = $('#info'), d = lastStatus || {};
  const s = sessions.find(x => x.id === cur) || null;
  const fmt$ = v => v >= 100 ? Math.round(v) + ' $' : (v || 0).toFixed(2).replace('.', ',') + ' $';
  const isCx = !!(s && s.engine === 'codex');
  // En-tete : titre, etat en clair (pastille de couleur), moteur, dossier et branche
  const paused = s?.napped && s.status === 'stopped' && !s.quotaAt;
  const running = s && ['working', 'waiting', 'starting'].includes(s.status);
  const napTitle = paused ? 'En pause · reprise au prochain message' : running
    ? 'Interrompre le travail et libérer la mémoire sans fermer la session'
    : 'Libérer la mémoire sans fermer la session · reprise au prochain message';
  const clokIt = (!s && !liveSid && typeof clokCurrentItem === 'function') ? clokCurrentItem() : null;
  const ampIt = (!s && !liveSid && !clokIt && typeof clokCurrentAmp === 'function') ? clokCurrentAmp() : null;
  const st = !s ? (clokIt ? (clokIt.active ? ['work', 'travaille'] : clokIt.status === 'error' ? ['wait', 'erreur'] : ['idle', 'terminée · lecture seule']) : ampIt ? ['wait', 'décision requise'] : null)
    : paused ? ['idle', 'en pause'] : s.status === 'waiting' ? ['wait', 'attend ta réponse'] : (s.status === 'working' || s.status === 'starting') ? ['work', 'travaille'] : s.bg ? ['work', bgText(s.bg).toLowerCase()] : s.askGo ? ['wait', 'attend ton ' + goLabel(s.askGo)] : s.canClose ? ['done', 'fini : tu peux fermer'] : s.later ? ['later', 'plus tard'] : ['idle', s.status === 'stopped' ? 'en pause' : 'au repos'];
  const fam = clokIt ? (clokIt.engine === 'google' ? 'google' : clokIt.engine === 'claude' ? (famOf(clokIt.model || '') || 'sonnet') : 'codex')
    : ampIt ? 'fable'
    : isCx ? (s.opencode ? 'opencode' : s.agy ? 'google' : 'codex') : famOf(d.model || (s && s.model) || '');
  const mdlTxt = clokIt ? ((clokIt.kind === 'clop' ? 'CLOP' : 'CLOK') + (clokIt.model ? ' · ' + clokIt.model : '')) : ampIt ? ('AMP · #' + ampIt.id) : infoModelLabel(s, d, isCx, fam);
  const mdlTip = clokIt ? (clokIt.model || clokIt.engine || '') : ampIt ? (ampIt.agentEmail || '') : (d.ocmodel || d.gmodel || d.model || (s && s.model) || '');
  let h = '<div class="ih"><b dir="auto" title="' + esc(clokIt ? clokIt.title : ampIt ? ampIt.subject : ((d.cwd || '') + (d.git && d.git.branch ? ' · ' + d.git.branch : ''))) + '">' + esc(s ? s.title : clokIt ? clokIt.title : ampIt ? ampIt.subject : liveSid ? 'Session du terminal' : 'Aucune session') + '</b>'
    + (st ? '<div class="ist"><span class="pill ' + st[0] + '"><i></i>' + esc(st[1]) + '</span>' + (fam ? '<span class="mb ' + fam + '" title="' + esc(mdlTip) + '">' + esc(mdlTxt) + '</span>' : '') + (s && !isCx && s.rc ? '<button type="button" class="irc on" id="inforc" title="Remote Control actif : clic = ouvrir sur claude.ai, 2e clic = couper"><i></i>RC actif</button>' : '') + (s && s.quotaAt > Date.now() ? '<span class="pill quota">quota plein : reprend ' + esc(new Date(s.quotaAt).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })) + '</span>' : '') + '</div>' : '')
    + '';
  // Gestes rapides sur la session
const RC_ICO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>';
// Gestes sur la session (19/11 : sans Stop, deja a cote de la saisie ; sans « Modifs », remplace par la section Fichiers modifies)
  if (s) h += '<div class="iact">'
    + (!isCx ? '<button data-act="rc" class="rc' + (s.rc ? ' on' : '') + '" aria-pressed="' + (!!s.rc) + '" title="' + (s.rc ? 'Remote Control actif : clic = ouvrir sur claude.ai, 2e clic = couper' : 'Activer Remote Control (piloter depuis claude.ai / le téléphone)') + '"><i>' + RC_ICO + '</i><span>Remote</span></button>' : '')
    + (() => { const fav = pins.has(s.claudeSession || s.id); return '<button data-act="fav" class="fav' + (fav ? ' on' : '') + '" aria-pressed="' + fav + '" title="' + (fav ? 'Favori : clic pour retirer' : 'Mettre en favori (epinglee en haut de la liste)') + '"><i>' + (fav ? '&#9733;' : '&#9734;') + '</i><span>Favori</span></button>'; })() // 23/11 : favori = epinglee (meme liste partagee page / appli)
    + '<button data-act="rename" title="Renommer la session (ou double-clic sur le titre)"><i>&#9998;</i><span>Renommer</span></button>'
    + '<button data-act="later" title="Mettre de côté en bas : éteinte, sans mémoire, reprise au prochain message"><i>' + LATER_ICO + '</i><span>Plus tard</span></button>'
    + '<button type="button" data-act="nap" title="' + napTitle + '" aria-label="' + napTitle + '"' + (paused ? ' disabled' : '') + '><i><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 2v10M6 5a9 9 0 1 0 12 0"/></svg></i><span>Pause</span></button>'
    + '<button data-act="close" class="cl' + (closeReady(s) ? ' ready' : '') + '" title="' + (closeReady(s) ? 'Fini : tu peux fermer' : 'Fermer la session') + ' (5 s pour annuler)"><i>&#10005;</i><span>Fermer</span></button></div>';
  h += '</div>';
  if (typeof costTileHtml === 'function') h += costTileHtml(s, d, isCx); // cout de la session + part du quota (61-part-du-quota.js)
  // Jauges (03/12, 2e passe : « remets les jauges et ameliore ») : les ANNEAUX reviennent, sur UNE ligne dans une carte :
  // contexte de la session, memoire du serveur, limite du compte (Claude n'a plus de 5 h : la semaine seule) ; le compte en titre, cliquable.
  {
    const m = typeof memInfo !== 'undefined' ? memInfo : null;
    const rg = [];
    let acct = '';
    const wh = w => w && w.resetsAt ? accWhen(w.resetsAt).replace(/^reinit\. /, '') : '';
    if (isCx && (d.opencode || (s && s.opencode))) {
      const ctx = d.ctx && d.ctx.win && d.ctx.used ? { pct: Math.round(100 * d.ctx.used / d.ctx.win) } : null;
      if (ctx) rg.push(accRing('Contexte', ctx, Math.round(d.ctx.used / 1000) + 'k / ' + Math.round(d.ctx.win / 1000) + 'k', 50, 75));
      else if (s) rg.push(accRing('Contexte', { pct: 0 }, 'nouvelle session', 50, 75));
      const oc = accData && accData.opencode;
      const isOcUltra = !!(d.ocUltra || /^google-ai-plan\//i.test((s && s.model) || d.ocmodel || ''));
      if (isOcUltra && oc && oc.quota) {
        const oq = oc.quota;
        const oSub = oq.pct >= 100 && !oq.resetsAt ? 'épuisé' : undefined;
        rg.push(accRing('Mois', oq, oSub, 80, 95));
      }
      const ocWho = (oc && oc.email) || (d.account && d.account !== 'OpenCode' ? d.account : '') || 'OpenCode';
      acct = 'Compte OpenCode ' + ocWho + (isOcUltra ? ' · Google AI Ultra' : '');
    } else if (isCx && d.agy) {
      const ctx = d.ctx && d.ctx.win && d.ctx.used ? { pct: Math.round(100 * d.ctx.used / d.ctx.win) } : null;
      if (ctx) rg.push(accRing('Contexte', ctx, Math.round(d.ctx.used / 1000) + 'k / ' + Math.round(d.ctx.win / 1000) + 'k', 50, 75));
      else if (s) rg.push(accRing('Contexte', { pct: 0 }, 'nouvelle session', 50, 75));
      const g = accData && accData.google, ga = g && (g.list || []).find(a => a.alias === (d.account || g.active)), fam = /claude|gpt/i.test(d.gmodel || '') ? 'cl' : 'gem', f = ga && ga[fam];
      if (ga) { acct = 'Compte Google ' + ga.alias + ' \u00b7 ' + (fam === 'cl' ? 'Claude + GPT' : 'Gemini'); if (f && (f.h5 || !f.d7)) rg.push(accRing('5 heures', f && f.h5)); rg.push(accRing('7 jours', f && f.d7)); }
    } else if (isCx) {
      const cx = accData && accData.codex, ca = cx && cx.list.find(a => a.alias === (d.account || cx.active));
      if (ca) { acct = 'Compte Codex ' + ca.alias; if (ca.h5 || !ca.d7) rg.push(accRing('5 heures', ca.h5)); rg.push(accRing('7 jours', ca.d7)); }
    } else {
      const ctx = d.ctx && d.ctx.win && d.ctx.used ? { pct: Math.round(100 * d.ctx.used / d.ctx.win) } : null;
      if (ctx) rg.unshift(accRing('Contexte', ctx, Math.round(d.ctx.used / 1000) + 'k / ' + Math.round(d.ctx.win / 1000) + 'k', 50, 75));
      else if (s) rg.unshift(accRing('Contexte', { pct: 0 }, 'nouvelle session', 50, 75));
      if (d.h5) rg.push(accRing('5 heures', d.h5));
      if (d.d7) rg.push(accRing('7 jours', d.d7));
      const an = d.account || (s && s.account); if (an) acct = 'Compte ' + an;
    }
    const ramRing = m && m.totalMB ? accRing('RAM', { pct: m.pct }, ((m.totalMB - m.availMB) / 1024).toFixed(1).replace('.', ',') + ' / ' + Math.round(m.totalMB / 1024) + ' Go', m.warn || 70, m.hold || 85) : accRing('RAM', null, 'mesure\u2026');
    const ioRing = m && typeof m.ioPct === 'number' ? accRing('I/O', { pct: m.ioPct }, (m.ioD || 0) + ' D \u00b7 load ' + Number(m.load1 || 0).toFixed(1).replace('.', ','), 15, 40) : null;
    if (ioRing) rg.unshift(ioRing);
    rg.unshift(ramRing); // ordre voulu (03/12) : RAM, I/O (disque), contexte, puis quota
    // 03/12 : le compte passe a droite du titre (bonhomme + nom, clic = panneau Comptes) ; plus de lignes en dessous
    const who = acct.replace(/^Compte (Google |Codex |OpenCode )?/, '');
    const hi = m && m.pct >= (m.warn || 70);
    h += '<section class="gauges res"><h5>Ressources' + (hi ? ' <button class="memfree" title="Met AU REPOS les sessions inactives qui gardent un processus : elles restent dans \u00ab En cours \u00bb et repartent au prochain message">Lib\u00e9rer la RAM</button>' : '')
      + (who ? '<span class="gacc click" id="infoacc" title="' + esc(acct + ' : quotas, changer de compte') + '"><i>\uD83D\uDC64</i><b data-noi18n>' + esc(who) + '</b></span>' : '') + '</h5>'
      + '<div class="rings rings' + rg.length + '">' + rg.join('') + '</div></section>';
  }
  // Ou on en est (fil Haiku) : le plus utile, en premier
  const rc = recapCache && recapCache.id === cur ? recapCache.data : null;
  if (rc && rc.ou) {
    // « But : ... Fait : ... Reste : ... » -> trois lignes etiquetees en couleur
    const parts = String(rc.ou).split(/(?=\b(?:But|Fait|Reste)\s*:)/).map(x => x.trim()).filter(Boolean);
    const lab = { But: 'goal', Fait: 'done', Reste: 'todo' };
    h += '<section class="recap"><h5>Où on en est <span>résumé par Haiku</span></h5><div class="ou" dir="auto">' + parts.map(x => { const m = x.match(/^(But|Fait|Reste)\s*:\s*/); return m ? '<div class="ourow"><em class="' + lab[m[1]] + '">' + m[1] + '</em><span>' + esc(x.slice(m[0].length)) + '</span></div>' : '<div>' + esc(x) + '</div>'; }).join('') + '</div></section>';
  }
  // Etapes (chaque message de l’auteur) + outils et fichiers entre deux messages
  const steps = [], files = new Map(); let todos = null, curStep = null;
  conv.querySelectorAll('.msg-user, .tool').forEach(e => {
    if (e.classList.contains('msg-user')) { curStep = { e, text: (e.kText || '').trim() || '[image]', tools: 0, files: new Set() }; steps.push(curStep); return; }
    if (e.closest('#agentview')) return;
    const inp = e.kInp || {};
    if (curStep) curStep.tools++;
    if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(e.kName || '')) { const f = inp.file_path || inp.notebook_path; if (f) { files.set(f, (files.get(f) || 0) + 1); if (curStep) curStep.files.add(f); } }
    if (e.kName === 'TodoWrite' && Array.isArray(inp.todos)) todos = inp.todos;
  });
  // Fil de la session (resume par Haiku apres chaque tour) : « ou on en est » + chaque etape en une ligne
  const norm = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const sumOf = x => { if (!rc || !rc.steps) return ''; const k = norm(x.text); const m = rc.steps.slice().reverse().find(y => norm(y.user) === k); return m ? m.etape : ''; };
  if (steps.length) {
    h += '<section class="cs" data-k="steps"><h5 class="tg">Étapes <span>' + steps.length + '</span></h5><ol class="steps">' + steps.map((x, i) => '<li data-i="' + i + '"' + (i === steps.length - 1 ? ' class="now"' : '') + ' title="' + esc(x.text.slice(0, 600)) + '"><div class="tx' + (sumOf(x) ? ' sum' : '') + '" dir="auto">' + esc((sumOf(x) || x.text).replace(/\s+/g, ' ').slice(0, 220)) + '</div><small>' + (x.tools ? x.tools + ' outil' + (x.tools > 1 ? 's' : '') : 'reponse') + (x.files.size ? ' · ' + x.files.size + ' fichier' + (x.files.size > 1 ? 's' : '') + ' modifie' + (x.files.size > 1 ? 's' : '') : '') + '</small></li>').join('') + '</ol></section>';
  }
  if (todos && todos.length) {
    const done = todos.filter(t => t.status === 'completed').length;
    h += '<section class="cs" data-k="todos"><h5 class="tg">Taches <span>' + done + ' / ' + todos.length + '</span></h5>' + todos.map(t => '<div class="todo ' + (t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'doing' : '') + '"><i>' + (t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '▸' : '○') + '</i><span>' + esc(t.status === 'in_progress' && t.activeForm ? t.activeForm : t.content || '') + '</span></div>').join('') + '</section>';
  }
  if (files.size) h += '<section><h5 class="click" id="infochg" title="Voir ce que la session a change, fichier par fichier">Fichiers modifies <span>' + files.size + ' \u00b7 voir le detail</span></h5>' + [...files.keys()].slice(-40).map(f => { const p = f.replace(/\\/g, '/'), k = p.lastIndexOf('/'); return '<div class="file" data-p="' + esc(p) + '" title="' + esc(p) + '">' + esc(p.slice(k + 1)) + ' <span>' + esc(p.slice(0, k).split('/').slice(-2).join('/')) + '</span></div>'; }).join('') + '</section>';
  if (steps.length) h += '<section class="cs" data-k="ask"><h5 class="tg">Demande initiale</h5><div class="iask" id="infoask" dir="auto">' + esc(steps[0].text.slice(0, 3000)) + '</div></section>';
  // 12/12 : les MCP « plugin:* » jamais autorises (plugin Anthropic « data » synchronise depuis claude.ai : snowflake, databricks...) ne servent a rien et restaient rouges : masques
  if (d.mcp) d.mcp = d.mcp.filter(x => x.ok || !/^plugin:/.test(x.name || ''));
  if (d.mcp && d.mcp.length) h += '<section class="cs" data-k="mcp"><h5 class="tg">Outils connectés (MCP)</h5><div class="mcp">' + d.mcp.map(x => '<span title="' + esc(x.status) + '"><i class="' + (x.ok ? '' : 'ko') + '"></i>' + esc(x.name) + '</span>').join('') + '</div></section>';
  const keepScroll = box.scrollTop, openAsk = $('#infoask') && $('#infoask').classList.contains('open');
  box.innerHTML = h; if (infoGrip) box.prepend(infoGrip); box.scrollTop = keepScroll;
  { let cl = []; try { cl = JSON.parse(localStorage.getItem('kloni.infoclosed') || '[]'); } catch (e) { /* rien */ }
    box.querySelectorAll('section.cs').forEach(sx => { if (cl.includes(sx.dataset.k)) sx.classList.add('closed'); const t = sx.querySelector('h5.tg'); if (t) t.onclick = () => { const c = sx.classList.toggle('closed'); let l2 = []; try { l2 = JSON.parse(localStorage.getItem('kloni.infoclosed') || '[]').filter(k => k !== sx.dataset.k); } catch (e) { /* rien */ } if (c) l2.push(sx.dataset.k); try { localStorage.setItem('kloni.infoclosed', JSON.stringify(l2)); } catch (e) { /* rien */ } }; }); }
  const ask = $('#infoask'); if (ask) { if (openAsk) ask.classList.add('open'); ask.onclick = () => ask.classList.toggle('open'); }
  box.querySelectorAll('.steps li').forEach(li => li.onclick = () => { const st0 = steps[Number(li.dataset.i)]; if (st0) { st0.e.scrollIntoView({ block: 'start', behavior: 'smooth' }); st0.e.animate([{ outline: '2px solid var(--accent)' }, { outline: '2px solid transparent' }], 1600); } });
  box.querySelectorAll('.iact button').forEach(btn => btn.onclick = async () => {
    if (!cur) return;
    const a = btn.dataset.act;
    if (a === 'rc') { const b = $('#rcbtn'); if (b) b.click(); }
    else if (a === 'fav') { const s0 = sessions.find(x => x.id === cur); if (!s0) return; const k = s0.claudeSession || s0.id; pins.has(k) ? pins.delete(k) : pins.add(k); savePins(); sigOpen = ''; renderLive(); renderInfo(); toast(pins.has(k) ? 'Session en favori' : 'Favori retiré'); }
    else if (a === 'rename') $('#ttl').dispatchEvent(new MouseEvent('dblclick'));
    else if (a === 'later') setLater(cur, true);
    else if (a === 'nap') {
      if (!s || s.id !== cur) return;
      btn.disabled = true;
      const r = await api('/api/nap', { id: s.id, manual: true, interrupt: running }).catch(e => ({ error: e.message }));
      if (!r?.ok) { btn.disabled = false; return toast(r?.error || 'Pause impossible'); }
      toast('Session en pause · reprise au prochain message');
      if (cur === s.id) setTimeout(infoSoon, 300);
    }
    else if (a === 'close') closeLater([cur], true);
  });
  const ia = $('#infoacc'); if (ia) ia.onclick = () => $('#accbtn').click();
  const irc = $('#inforc'); if (irc) irc.onclick = () => { const b = $('#rcbtn'); if (b) b.click(); };
  const ic = $('#infochg'); if (ic) ic.onclick = () => openChanges();
  box.querySelectorAll('.file[data-p]').forEach(f => { f.style.cursor = 'pointer'; f.onclick = () => openFilePane(f.dataset.p); }); // fichier modifie : s'ouvre ici, dans le panneau
  const mf = box.querySelector('.memfree'); if (mf) mf.onclick = () => { const b2 = $('#memlater'); if (b2) b2.click(); else memFree(); };
}
applyInfo();
