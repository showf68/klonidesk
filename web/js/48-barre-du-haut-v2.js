'use strict';
// ---------- Barre du haut v2 (23/11) ----------
// v3 du soir (« separe les trucs lies a cette session ») : en cote a cote, la barre du haut ne garde que le GLOBAL
// (barre laterale, cout du jour, compte, SuperChrome, ⋯). Chaque moitie a SA ligne de session, sous la barre :
// titre, modele, permissions, taille du texte (propre a la moitie) ; ⇄ et ✕ au bout de celle de droite.
// Technique : #top passe a la ligne (flex-wrap) et #sessL devient la 2e ligne, large comme la moitie gauche ;
// le cadre de droite montre seulement SA ligne #sessL, alignee sur celle de gauche. Plus aucune copie miroir.
// Le dossier n'est plus affiche sous le titre : il apparait au survol du titre (avec le titre complet).
// « Copier l'identifiant » et « Copier le texte » : deux boutons dans la ligne de CHAQUE session (23/11 : « pour chaque session »),
// chacun copie SA session ; sur telephone (place comptee) ils restent dans le menu ⋯.

// --- presse-papiers (repli execCommand si l'API est refusee) ---
async function kCopy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* repli */ }
  const t = el('textarea', ''); t.value = text; t.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* rien */ }
  t.remove(); return ok;
}

// --- titre : infobulle = titre complet + dossier ; la ligne du dessous ne sert plus qu'a l'etat (travail en cours, terminal) ---
function titleTip() {
  const t = $('#ttl'), sub = $('#sub'); if (!t || !sub) return;
  const s = (typeof sessions !== 'undefined' && sessions.find(x => x.id === cur)) || null;
  const cwd = (s && s.cwd) || '';
  const tip = (t.textContent || '') + (cwd ? '\nDossier : ' + cwd : '');
  if (t.title !== tip) t.title = tip;
  sub.classList.toggle('ro', /lecture seule/.test(sub.dataset.base || '')); // session du terminal en lecture seule : on le dit toujours
}
new MutationObserver(titleTip).observe($('#ttl'), { childList: true, characterData: true, subtree: true });

// --- taille du texte : dans le groupe « Copier + taille » (#gView) de la ligne de session, en place dans le HTML (23/11) ---

if (EMBED && parent !== window) {
  // cadre de droite : ⇄ et ✕ au bout de sa ligne de session
  const P = parent, row = $('#sessL');
  const sw = el('button', 'tbtn phbtn', '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h13l-4-4M17 17H4l4 4"/></svg>');
  sw.title = 'Échanger les deux côtés'; sw.onclick = e => { e.stopPropagation(); P.splitSwap(); };
  const x = el('button', 'tbtn phbtn', '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>');
  x.title = 'Fermer le côte à côte'; x.onclick = e => { e.stopPropagation(); P.splitClose(); };
  const g = el('div', 'bgrp'); g.id = 'gPane'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Cote a cote'); g.append(sw, x); row.appendChild(g);
}

if (!EMBED) {
  const frameWin = () => { const f = $('#splitwrap iframe'); try { return f && f.contentWindow && f.contentWindow.document && f.contentWindow.document.getElementById('sessL') ? f.contentWindow : null; } catch (e) { return null; } };
  // moitie active : ligne de session soulignee (le cadre recoit pane-on)
  new MutationObserver(() => { const w = frameWin(); if (w) w.document.documentElement.classList.toggle('pane-on', document.body.classList.contains('pane-r')); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // l'inverse de splitOpen : ouvrir SuperChrome pendant un cote a cote ferme le cote a cote (23/11, « pas compatible »)
  $('#scbtn').addEventListener('click', () => {
    if (document.body.classList.contains('split') && !(typeof scView !== 'undefined' && scView.classList.contains('on'))) { splitClose(); toast('Côte à côte fermé pour SuperChrome'); }
  }, true);
  // menu ⋯ : « Modifs » et « Remote Control » visent la moitie active
  for (const id of ['chgbtn', 'rcbtn']) {
    $('#' + id).addEventListener('click', e => {
      if (!document.body.classList.contains('pane-r')) return;
      const w = frameWin(); if (!w) return;
      e.stopImmediatePropagation(); e.preventDefault();
      document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open'));
      w.document.getElementById(id).click();
    }, true);
  }
}

// --- copier l'identifiant / le texte : boutons de la ligne de session (chaque moitie copie SA session) ---
async function copySessionId(id) {
  if (!id) return toast('Aucune session');
  const r = await api('/api/session-text?only=id&id=' + encodeURIComponent(id)).catch(() => null);
  if (!r || !r.sid) return toast('Session pas encore démarrée : pas d’identifiant');
  toast(await kCopy('Session ' + r.sid + '\nFichier : ' + r.file) ? 'Identifiant copié' : 'Copie refusée par le navigateur');
}
async function copySessionText(id) {
  if (!id) return toast('Aucune session');
  const r = await api('/api/session-text?id=' + encodeURIComponent(id)).catch(() => null);
  if (!r || !r.text) return toast('Rien à copier');
  const s = sessions.find(x => x.id === id);
  const head = 'Conversation « ' + ((s && s.title) || 'session') + ' » (session Claude ' + r.sid + ')\n\n';
  toast(await kCopy(head + r.text) ? 'Texte copié (' + Math.round(r.text.length / 1000) + ' k caractères)' : 'Copie refusée par le navigateur');
}
{
  const ICO_ID = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16"/></svg>';
  const ICO_TXT = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/><path d="M11 12h6M11 16h4"/></svg>';
  const ICO_SIDE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M9 9h6M9 13h4"/></svg>';
  const grp = el('div', 'cpgrp'); grp.id = 'cpgrp';
  const bs = el('button', 'tbtn cpbtn', ICO_SIDE); bs.id = 'sidechatbtn'; bs.type = 'button'; bs.title = 'Side Chat (/side · Alt+Q) : question rapide sans toucher à la session';
  const bi = el('button', 'tbtn cpbtn', ICO_ID); bi.id = 'cpidbtn'; bi.type = 'button'; bi.title = 'Copier l’identifiant de cette session (pour la donner à une autre session)';
  const bt = el('button', 'tbtn cpbtn', ICO_TXT); bt.id = 'cptxtbtn'; bt.type = 'button'; bt.title = 'Copier tout le texte de cette session (tes messages et les réponses, sans les actions)';
  bs.onclick = () => openSideChat({ toggle: true }); bi.onclick = () => copySessionId(cur); bt.onclick = () => copySessionText(cur);
  grp.append(bs, bi, bt);
  $('#gView').insertBefore(grp, $('#fsctl'));
  // telephone : la ligne n'a pas la place -> les choix restent dans le menu ⋯ (caches ailleurs par le CSS)
  if (!EMBED) {
    const menu = $('#morepop .tmenu'), before = $('#gearbtn');
    const m0 = el('button', 'tbtn phonly', 'Side Chat (/side)'); m0.id = 'msidebtn'; m0.onclick = () => openSideChat({ toggle: true });
    const m1 = el('button', 'tbtn phonly', 'Copier l’identifiant'); m1.id = 'mcpid'; m1.onclick = () => copySessionId(cur);
    const m2 = el('button', 'tbtn phonly', 'Copier le texte'); m2.id = 'mcptxt'; m2.onclick = () => copySessionText(cur);
    menu.insertBefore(m0, before); menu.insertBefore(m1, before); menu.insertBefore(m2, before);
  }
}

// --- la barre se replie selon la place REELLE (23/11) : au lieu de seuils fixes, on ajoute fit1, fit2... a #top
// tant que quelque chose deborde (barre ou ligne de session). Niveaux cumulatifs, definis dans 10-barre-du-haut.css.
// ⛔ 23/11 (audit) : la 1re version tournait en BOUCLE (~600 passes/s, meme fenetre large) : elle observait #top, et ses propres
// classList.remove/add sur #top produisaient des mutations (remove d'une classe absente compte aussi) qui la relancaient.
// Maintenant : l'observateur est DEBRANCHE pendant le calcul, une seule passe par image, et #top n'est touche que si le niveau change.
{
  const top = $('#top'), row = $('#sessL'), MAX = 6;
  const over = () => top.scrollWidth > top.clientWidth + 1 || row.scrollWidth > row.clientWidth + 1;
  const CFG = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] };
  let queued = false, level = 0;
  const setLevel = n => { for (let k = 1; k <= MAX; k++) top.classList.toggle('fit' + k, k <= n); };
  const fit = () => {
    queued = false;
    mo.disconnect();
    setLevel(0);
    let n = 0; while (n < MAX && over()) setLevel(++n);
    if (n !== level) level = n;
    mo.takeRecords();
    mo.observe(top, CFG);
  };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
  const mo = new MutationObserver(schedule); // un bouton qui apparait (Mettre a jour, depense, compte renomme...) peut faire deborder
  new ResizeObserver(schedule).observe(top);
  mo.observe(top, CFG);
  window.kloniFitTop = fit;
}

// --- Mode (permissions) : glissiere comme la reflexion (23/11 soir v2 : « trop grand, fais le style du choix du thinking qu'on tire ;
// si on veut un autre mode ca doit annuler le verrouillage »). Ordre : du plus libre (Tout) au plus prudent (Plan).
// Choisir un autre mode que « Tout » alors que le verrou est mis = le verrou est RETIRE tout seul, puis le mode applique.
// Le verrou ne porte que sur « Tout autoriser » (le serveur ne sait verrouiller que celui-la) : interrupteur sous la glissiere.
{
  const MODE_INFO = {
    bypassPermissions: ['Tout autoriser', 'Claude agit sans rien demander', '#d97706'],
    acceptEdits: ['Modifs auto', 'modifie les fichiers seul, demande pour le reste', '#2563eb'],
    auto: ['Auto', 'décide seul ce qui mérite une question', '#7c3aed'],
    default: ['Demander', 'demande avant chaque action', '#0f766e'],
    plan: ['Plan', 'réfléchit et propose, ne touche à rien', '#64748b'],
  };
  const LAB = { bypassPermissions: 'Tout', acceptEdits: 'Modifs', auto: 'Auto', default: 'Demander', plan: 'Plan' };
  const mb = $('#modebtn'), seg = $('#modeseg'), sl = $('#modeslider'), lock2 = $('#modelock2');
  let lockOn = null;
  const curMode = () => mb.dataset.m || 'bypassPermissions';
  const ico = m => (MODE_SHORT[m] || '').split(' ')[0];
  const readLock = async () => { const st = await api('/api/settings').catch(() => null); lockOn = st && typeof st.lockBypass === 'boolean' ? st.lockBypass : null; return lockOn; }; // echec = inconnu (audit 23/11), jamais « pas de verrou »
  const choose = async m => {
    if (m === curMode()) return;
    if (lockOn === null) await readLock();
    if (lockOn && m !== 'bypassPermissions') {
      const r = await api('/api/settings', { lockBypass: false }).catch(() => null);
      if (!r || r.error) { toast('Verrou non retiré' + (r && r.error ? ' : ' + r.error : '')); drawAll(); return; }
      lockOn = false; toast('Verrou retiré · ' + MODE_INFO[m][0]);
    }
    await setMode(m); drawAll();
  };
  // glissiere
  sl.innerHTML = '<div class="mnow"><span class="mi"></span><div><b></b><small></small></div></div>'
    + '<input type="range" class="mr" min="0" max="' + (MODES.length - 1) + '" step="1" aria-label="Mode de permissions">'
    + '<div class="mlab">' + MODES.map((m, i) => '<span data-i="' + i + '">' + LAB[m] + '</span>').join('') + '</div>';
  const r = sl.querySelector('.mr');
  const paint = i => {
    const m = MODES[i], x = MODE_INFO[m];
    sl.style.setProperty('--mc', x[2]); sl.style.setProperty('--mp', (100 * i / (MODES.length - 1)) + '%');
    sl.querySelector('.mi').textContent = ico(m); sl.querySelector('.mnow b').textContent = x[0]; sl.querySelector('.mnow small').textContent = x[1];
    sl.querySelectorAll('.mlab span').forEach((sp, k) => sp.classList.toggle('on', k === i));
  };
  r.addEventListener('input', () => paint(+r.value));
  r.addEventListener('change', () => choose(MODES[+r.value]));
  sl.querySelectorAll('.mlab span').forEach(sp => sp.onclick = ev => { ev.stopPropagation(); r.value = sp.dataset.i; paint(+r.value); choose(MODES[+r.value]); });
  const drawLock = () => {
    const on = !!lockOn;
    lock2.innerHTML = '<button type="button" class="lsw' + (on ? ' on' : '') + '" role="switch" aria-checked="' + on + '" title="' + (on ? 'Retirer le verrou' : 'Mettre le verrou') + '"><i></i></button>'
      + '<div><b>Verrouiller sur « Tout autoriser »</b><small>' + (on ? 'Mis : chaque session reste en Tout. Choisir un autre mode le retire.' : 'Toutes les sessions resteraient en Tout autoriser.') + '</small></div>';
    lock2.querySelector('.lsw').onclick = async ev => {
      ev.stopPropagation();
      const want = !lockOn;
      const res = await api('/api/settings', { lockBypass: want }).catch(() => null);
      if (!res || res.error) return toast('Réglage non enregistré' + (res && res.error ? ' : ' + res.error : ''));
      lockOn = want; if (want) await setMode('bypassPermissions');
      drawAll(); toast(want ? 'Verrou mis : Tout autoriser' : 'Verrou retiré');
    };
  };
  const drawAll = () => {
    const c = curMode(), i = Math.max(0, MODES.indexOf(c));
    if (!sl.classList.contains('drag')) { r.value = i; paint(i); }
    seg.innerHTML = MODES.map(m => '<button type="button" data-m="' + m + '" class="' + (m === c ? 'on' : '') + '" title="' + MODE_INFO[m][0] + ' : ' + MODE_INFO[m][1] + '">' + (MODE_SHORT[m] || m) + '</button>').join('');
    $('#modeico').textContent = ico(c); $('#modeico').title = 'Permissions : ' + (MODE_INFO[c] ? MODE_INFO[c][0] : c);
    if (lockOn !== null) drawLock();
  };
  r.addEventListener('pointerdown', () => sl.classList.add('drag'));
  r.addEventListener('pointerup', () => setTimeout(() => sl.classList.remove('drag'), 50));
  seg.addEventListener('click', ev => { const b = ev.target.closest('button[data-m]'); if (!b) return; ev.stopPropagation(); choose(b.dataset.m); });
  for (const id of ['#mdlbtn', '#modebtn']) $(id).addEventListener('click', async () => { await readLock(); drawAll(); });
  new MutationObserver(() => drawAll()).observe(mb, { attributes: true, attributeFilter: ['data-m'] });
  drawAll();
  // gouttes de reflexion (forme compacte) : 5 points, autant de pleins que le niveau ; « auto » = points vides
  const EFF = { 'basse': 1, 'moyenne': 2, 'haute': 3, 'très haute': 4, 'max': 5, 'auto': 0 };
  const dots = () => {
    const t = ($('#effname').textContent || '').replace(/^\s*·\s*/, '').trim().toLowerCase(), n = EFF[t];
    const d = $('#effdots');
    if (n === undefined) { d.innerHTML = ''; return; }
    d.innerHTML = [1, 2, 3, 4, 5].map(k => '<i class="' + (k <= n ? 'on' : '') + '"></i>').join('');
    d.title = 'Réflexion : ' + t;
  };
  new MutationObserver(dots).observe($('#effname'), { childList: true, characterData: true, subtree: true });
  dots();
}

// --- menu ⋯ : Recharger la page / Relancer le serveur (23/11, « je veux un bouton pour forcer le reload ») ---
if (!EMBED) {
  const menu = $('#morepop .tmenu'), first = menu.firstChild;
  const b1 = el('button', 'tbtn', 'Recharger la page'); b1.id = 'pgreload'; b1.title = 'Recharge la page tout de suite (le texte en cours est gardé)';
  b1.onclick = () => { saveDraft(); rlBanner('Rechargement de la page…', true); location.reload(); };
  const b2 = el('button', 'tbtn', 'Relancer le serveur'); b2.id = 'srvreload'; b2.title = 'Redémarre KloniDesk dès qu’aucune session ne travaille (un bouton « maintenant » apparaît si tu ne veux pas attendre)';
  b2.onclick = () => { if (typeof reloadServer === 'function') reloadServer(false); };
  menu.insertBefore(b2, first); menu.insertBefore(b1, b2);
  const sep = el('div', 'msep'); menu.insertBefore(sep, first);
}

// --- menu ⋯ RANGE (23/11, « ameliore le menu, c'est moche ») : groupes titres (Page, Session, Vue, Machine), icones en CSS
// (::before, donc jamais effacees quand un script reecrit le texte d'un bouton), Parametres et Se deconnecter en pied.
// Les entrees sont creees par plusieurs scripts (43, 44, 48, index.html) : on les DEPLACE ici, une fois toutes creees.
if (!EMBED) {
  const menu = $('#morepop .tmenu');
  const strip = id => { const b = document.getElementById(id); if (b && b.childNodes.length === 1 && b.firstChild.nodeType === 3) b.textContent = b.textContent.replace(/^[^\p{L}\p{N}]+/u, '').trim(); };
  ['splitbtn', 'kanbtn', 'chgbtn', 'gearbtn'].forEach(strip);
  const ch = $('#chgbtn'); if (ch && ch.textContent === 'Modifs') ch.textContent = 'Modifications';
  const row = (id, label, selId) => { const r = el('label', 'mrow'); r.id = id; r.appendChild(el('span', 'mrl', label)); const sl = document.getElementById(selId); if (sl) r.appendChild(sl); return r; };
  const machRow = row('machrow', 'Ce PC', 'machsel'), srvRow = row('srvrow', 'Serveur', 'srvsel');
  const sec = (title, nodes, cls) => { const g = el('div', 'mgrp' + (cls ? ' ' + cls : '')); if (title) g.appendChild(el('div', 'mgh', title)); for (const n of nodes) if (n) g.appendChild(typeof n === 'string' ? document.getElementById(n) || document.createTextNode('') : n); return g; };
  const mkBtn = (id, label, title, fn) => {
    let b = document.getElementById(id);
    if (!b) { b = el('button', 'tbtn', label); b.id = id; if (title) b.title = title; }
    if (fn) b.onclick = fn;
    return b;
  };
  const closeMore = () => document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open'));
  const updb = mkBtn('updbtn', 'Mises à jour & outils', 'Mettre à jour KloniDesk et vérifier Claude Code, Codex, Antigravity et OpenCode', () => { closeMore(); openUpdatesPanel(); });
  const tachb = mkBtn('tachbtn', 'Tâches planifiées', 'Les tâches qui se lancent toutes seules à une heure donnée, et où elles en sont', () => { closeMore(); openTasks(); });
  const shareb = mkBtn('sharebtn', 'Partager (lecture seule)', 'Télécharge une copie lisible de cette conversation, secrets masqués, à transmettre à quelqu’un', async () => { await kloniLazy('more-tools'); if (window._shareRun) window._shareRun(); });
  const adbpb = mkBtn('adbphonebtn', 'Téléphones reliés : éteint', 'Choisir quel téléphone peut être dépanné à distance (éteint par défaut)');
  const adbpk = document.getElementById('adbpick') || (() => { const d = el('div', 'adbpick'); d.id = 'adbpick'; d.style.display = 'none'; return d; })();
  const phscrb = mkBtn('phscrbtn', 'Écran du téléphone', 'Voir et piloter au doigt l’écran du téléphone relié'); phscrb.style.display = 'none';
  const dbgb = mkBtn('dbgbtn', 'Débogage du téléphone', 'Allumer le débogage du téléphone (60 min, puis il s’éteint seul) pour que serveur le pilote sans câble'); dbgb.style.display = 'none';
  const santeb = mkBtn('santebtn', 'Santé', 'Ce que le gardien de KloniDesk mesure chaque minute (mémoire, disque, téléphone, réseau)', async () => { await kloniLazy('more-tools'); if (window._santeShow) window._santeShow(); });
  let moreToolsReady = false;
  $('#morebtn').addEventListener('click', () => {
    if (!moreToolsReady) { moreToolsReady = true; kloniLazy('more-tools').then(() => { if (window._moreToolsRefresh) window._moreToolsRefresh(); }); }
    else if (window._moreToolsRefresh) window._moreToolsRefresh();
    api('/api/taches').then(j => { const L = (j && j.tasks) || []; const n = L.filter(t => t.state === 'attente' || (t.state === 'lancee' && /en_cours|attend|quota/.test(t.live))).length; tachb.textContent = 'Tâches planifiées' + (n ? ' (' + n + ')' : ''); }).catch(() => {});
  });
  menu.replaceChildren(
    sec('Page', ['pgreload', 'srvreload', updb]),
    sec('Session', ['splitbtn', 'chgbtn', shareb, 'rcbtn', 'mcpid', 'mcptxt']), // sharebtn : 56-partage-lecture.js (29/11)
    sec('Vue', ['kanbtn', tachb]),
    sec('Machine', [machRow, srvRow, adbpb, adbpk, phscrb, dbgb, santeb]), // 29/11 : telephone relie (44), ecran du telephone (57), sante (55) ; ⛔ toute entree non listee ici DISPARAIT du menu
    sec('', ['gearbtn', 'logoutbtn'], 'mfoot'));
}
