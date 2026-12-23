'use strict';
// ---------- Gros processus du serveur + Modal Ressources PC (onglets RAM / I/O / CPU) ----------
async function memHogsOpen() {
  const box = $('#memhogs'); if (!box) return;
  if (box.dataset.open === '1') { box.dataset.open = ''; box.innerHTML = ''; return; }
  let r; try { r = await api('/api/mem/hogs'); } catch (e) { return toast('Liste indisponible'); }
  box.dataset.open = '1';
  box.innerHTML = (r.hogs || []).map(h => '<div class="hog"><b>' + h.mb + ' Mo</b><i>' + Math.round(h.cpu) + ' % CPU · ' + Math.round(h.age / 60) + ' min' + (h.stat[0] === 'D' ? ' · bloqué (D)' : '') + (h.cpuHog ? ' · gros CPU (moyenne depuis son lancement)' : '') + '</i>'
    + '<code title="' + esc(h.args) + '">' + esc((h.session ? '[' + h.session + '] ' : '') + h.args.slice(0, 90)) + '</code>'
    + (h.protect ? '<em>protégé</em>' : '<button data-pid="' + h.pid + '" data-start="' + h.start + '">Tuer</button>') + '</div>').join('') || '<div class="hog">Aucun processus au-dessus de 100 Mo ni gros mangeur de CPU.</div>';
  box.querySelectorAll('button[data-pid]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { const k = await api('/api/mem/kill', { pid: +b.dataset.pid, start: +b.dataset.start }); toast(k.ok ? 'Arrêt demandé (' + k.mb + ' Mo) : la liste se met à jour' : 'Refusé : ' + k.error); } catch (e) { toast('Échec'); }
    box.dataset.open = ''; setTimeout(() => { memPoll(); memHogsOpen(); }, 2500);
  });
}
async function memTmpFree() {
  try { const r = await api('/api/mem/tmp', {}); toast(r.ok ? (r.dirs.length ? r.dirs.length + ' dossier(s) de test supprimé(s) : ' + r.freedMB + ' Mo rendus' : 'Rien à vider dans /tmp') : 'Échec : ' + r.error); } catch (e) { toast('Échec'); }
  setTimeout(memPoll, 2000);
}

// ---------- Modal interactif Ressources PC : 3 onglets RAM / I/O / CPU + tuer en 2 clics ----------
const RM_LOCK_ICO = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const RM_REF_ICO = '<svg viewBox="0 0 24 24" width="13.5" height="13.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
const RM_TAB_ICOS = {
  ram: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10v4M11 10v4M15 10v4M19 10v4M7 6V4M12 6V4M17 6V4M7 20v-2M12 20v-2M17 20v-2"/></svg>',
  io: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.66 3.58 3 8 3s8-1.34 8-3V6"/><path d="M4 12v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/></svg>',
  cpu: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx=".5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>'
};
const rmState = { open: false, tab: 'ram', live: true, data: null, timer: null, armPid: null, armUntil: 0, killing: new Set(), busy: false };

function rmEnsureModal() {
  let elM = $('#resmodal');
  if (elM) return elM;
  elM = document.createElement('div');
  elM.id = 'resmodal';
  elM.setAttribute('role', 'dialog');
  elM.setAttribute('aria-modal', 'true');
  elM.setAttribute('aria-labelledby', 'rm-ttl');
  elM.innerHTML = '<div class="rm-card">'
    + '<header class="rm-hd">'
    + '<div class="rm-hd-l"><span class="rm-bar-acc"></span><b id="rm-ttl">Ressources PC</b><span class="rm-host" id="rm-host"></span></div>'
    + '<div class="rm-hd-r">'
    + '<button type="button" class="rm-live on" id="rm-live" title="Rafraîchissement automatique toutes les 3 s (cliquer pour mettre en pause)"><i></i><span>En direct</span></button>'
    + '<button type="button" class="rm-ibtn" id="rm-ref" title="Actualiser maintenant">' + RM_REF_ICO + '</button>'
    + '<button type="button" class="rm-ibtn rm-x" id="rm-x" title="Fermer" aria-label="Fermer">&#10005;</button>'
    + '</div></header>'
    + '<div class="rm-rail"><div class="rm-tabs" id="rm-tabs" role="tablist"></div></div>'
    + '<div class="rm-subbar" id="rm-subbar"></div>'
    + '<div class="rm-cols" id="rm-cols"></div>'
    + '<div class="rm-list" id="rm-list"></div>'
    + '</div>';
  document.body.appendChild(elM);
  elM.addEventListener('mousedown', e => { if (e.target === elM) closeResModal(); });
  elM.querySelector('#rm-x').onclick = closeResModal;
  elM.querySelector('#rm-ref').onclick = () => rmFetch(true);
  elM.querySelector('#rm-live').onclick = () => {
    rmState.live = !rmState.live;
    const b = elM.querySelector('#rm-live');
    if (b) { b.classList.toggle('on', rmState.live); b.querySelector('span').textContent = rmState.live ? 'En direct' : 'En pause'; }
    rmSchedule();
  };
  document.addEventListener('keydown', e => {
    if (!rmState.open) return;
    if (e.key === 'Escape') { e.stopPropagation(); closeResModal(); return; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const order = ['ram', 'io', 'cpu'];
      const i = order.indexOf(rmState.tab);
      rmState.tab = order[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3];
      rmState.armPid = null;
      rmRender();
    }
  });
  return elM;
}
function rmFmtAge(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  if (sec < 60) return sec + ' s';
  if (sec < 3600) return Math.floor(sec / 60) + ' min';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h < 48 ? h + ' h' + (m ? ' ' + m : '') : Math.floor(h / 24) + ' j';
}
function rmFmtMb(mb) {
  if (mb >= 1024) return (mb / 1024).toFixed(1).replace('.', ',') + ' Go';
  return Math.round(mb) + ' Mo';
}
function rmFmtRate(kbps) {
  if (kbps >= 1024) return (kbps / 1024).toFixed(1).replace('.', ',') + ' Mo/s';
  if (kbps >= 10) return Math.round(kbps) + ' Ko/s';
  return kbps.toFixed(1).replace('.', ',') + ' Ko/s';
}
function rmLvl(pct, warn, bad) { return pct === null || pct === undefined ? 'none' : pct >= bad ? 'high' : pct >= warn ? 'med' : 'low'; }
function rmFriendlyName(r) {
  const a = String(r.args || ''), n = String(r.name || 'proc');
  if (/kloni\.js\b/.test(a)) return 'KloniDesk';
  if (/tools\/relay\.js\b/.test(a)) return 'Relais session';
  if (/superchrome/i.test(a) && /chrom/i.test(n + a)) return /--type=renderer\b/.test(a) ? 'SuperChrome (onglet)' : 'SuperChrome';
  if (/\bagy\b/.test(n) || /\/agy\b/.test(a)) return 'Antigravity';
  if (/\bclaude\b/.test(n) || /\/claude\b/.test(a)) return 'Claude Code';
  if (/\bcodex\b/.test(n) || /\/codex\b/.test(a)) return 'Codex';
  const script = a.match(/\/([^/\s]+\.(?:py|php|js|sh))\b/);
  if (script && /^(?:python3?|php|node|MainThread|bash|sh)$/i.test(n)) {
    return (n === 'MainThread' ? 'node' : n) + ' · ' + script[1];
  }
  return n;
}

function rmSchedule() {
  clearTimeout(rmState.timer);
  rmState.timer = null;
  if (!rmState.open || !rmState.live) return;
  const delay = rmState.data && !rmState.data.hasDelta ? 1100 : 3000;
  rmState.timer = setTimeout(() => rmFetch(false), delay);
}
async function rmFetch(manual) {
  if (!rmState.open || rmState.busy) return;
  // Ne jamais decaler les lignes pendant qu'un bouton « Confirmer ? » est arme sous le curseur
  if (!manual && rmState.armPid && Date.now() <= rmState.armUntil) {
    clearTimeout(rmState.timer);
    rmState.timer = setTimeout(() => rmFetch(false), 1000);
    return;
  }
  rmState.busy = true;
  const rb = $('#rm-ref'); if (rb && manual) rb.classList.add('spin');
  try {
    const d = await api('/api/mem/procs');
    if (d && d.ok) {
      rmState.data = d;
      if (d.mem) {
        const was = memSig(memInfo);
        memInfo = d.mem; window.kloniMem = d.mem;
        if (was !== memSig(d.mem) && typeof renderInfo === 'function') renderInfo();
      }
      rmRender();
    }
  } catch (e) {
    if (!rmState.data) {
      const list = $('#rm-list');
      if (list) list.innerHTML = '<div class="rm-empty">Impossible de lire les processus du serveur.</div>';
    }
  } finally {
    rmState.busy = false;
    if (rb) rb.classList.remove('spin');
    rmSchedule();
  }
}
function rmRender() {
  const elM = $('#resmodal'); if (!elM || !rmState.open) return;
  const d = rmState.data;
  const m = (d && d.mem) || (typeof memInfo !== 'undefined' && memInfo) || {};
  const hostEl = elM.querySelector('#rm-host');
  if (hostEl) {
    const parts = [];
    if (m.host) parts.push(m.host);
    if (m.cpus) parts.push(m.cpus + ' cœurs');
    if (m.totalMB) parts.push(Math.round(m.totalMB / 1024) + ' Go');
    hostEl.textContent = parts.join(' · ');
  }
  const ramPct = m.totalMB ? Math.round(m.pct || 0) : null;
  const ramSub = m.totalMB ? ((m.totalMB - m.availMB) / 1024).toFixed(1).replace('.', ',') + ' / ' + Math.round(m.totalMB / 1024) + ' Go' : 'mesure…';
  const ioPct = typeof m.ioPct === 'number' ? Math.round(m.ioPct) : null;
  const ioSub = (m.ioD || 0) + ' bloqué' + ((m.ioD || 0) > 1 ? 's' : '') + ' (D)';
  const cpuPct = typeof m.cpuPct === 'number' ? Math.round(m.cpuPct) : null;
  const cpuSub = 'load ' + Number(m.load1 || 0).toFixed(1).replace('.', ',');
  const tabs = [
    { k: 'ram', lbl: 'RAM', pct: ramPct, sub: ramSub, c: rmLvl(ramPct, m.warn || 70, m.hold || 85) },
    { k: 'io', lbl: 'I/O Disque', pct: ioPct, sub: ioSub, c: rmLvl(ioPct, 15, 40) },
    { k: 'cpu', lbl: 'CPU', pct: cpuPct, sub: cpuSub, c: rmLvl(cpuPct, 65, 85) }
  ];
  const tabsEl = elM.querySelector('#rm-tabs');
  tabsEl.innerHTML = tabs.map(t => {
    const on = rmState.tab === t.k;
    const w = t.pct === null ? 0 : t.pct === 0 ? 0 : Math.max(4, Math.min(100, t.pct));
    return '<button type="button" role="tab" aria-selected="' + on + '" class="rm-tab ' + t.c + (on ? ' on' : '') + '" data-tab="' + t.k + '">'
      + '<div class="rm-ttop"><span class="rm-tlbl">' + RM_TAB_ICOS[t.k] + '<span>' + t.lbl + '</span></span>'
      + '<b class="rm-tval ' + t.c + '">' + (t.pct === null ? '…' : t.pct + '%') + '</b></div>'
      + '<div class="rm-tbar"><i class="' + t.c + '" style="width:' + w + '%"></i></div>'
      + '<div class="rm-tsub">' + esc(t.sub) + '</div></button>';
  }).join('');
  tabsEl.querySelectorAll('.rm-tab').forEach(b => b.onclick = () => {
    rmState.tab = b.dataset.tab;
    rmState.armPid = null;
    rmRender();
  });

  // Barre contextuelle par onglet
  const subEl = elM.querySelector('#rm-subbar');
  const tab = rmState.tab;
  let infoTxt = '', actsHtml = '', colMet = 'Mémoire';
  if (tab === 'ram') {
    const sw = m.swapPct ? ' · swap ' + m.swapPct + ' %' : '';
    infoTxt = 'Processus les plus lourds en RAM' + sw;
    actsHtml = '<button type="button" class="rm-qbtn" id="rm-nap">Sessions au repos</button>'
      + '<button type="button" class="rm-qbtn" id="rm-tmp">Vider /tmp</button>';
    colMet = 'Mémoire';
  } else if (tab === 'io') {
    infoTxt = (d && d.hasDelta ? 'Activité disque en direct et processus bloqués (D)' : 'Mesure du débit disque en cours…') + (m.ioD ? ' · ' + m.ioD + ' en attente D' : '');
    actsHtml = '<button type="button" class="rm-qbtn" id="rm-tmp">Vider /tmp</button>';
    colMet = 'Disque I/O';
  } else {
    const l1 = Number(m.load1 || 0).toFixed(1).replace('.', ',');
    const l5 = Number(m.load5 || 0).toFixed(1).replace('.', ',');
    const l15 = Number(m.load15 || 0).toFixed(1).replace('.', ',');
    infoTxt = 'Charge : ' + l1 + ' (1m) · ' + l5 + ' (5m) · ' + l15 + ' (15m)' + (d && d.hasDelta ? ' · CPU temps réel' : '');
    colMet = 'Processeur';
  }
  subEl.innerHTML = '<span class="rm-subtxt">' + esc(infoTxt) + '</span>' + (actsHtml ? '<span class="rm-subacts">' + actsHtml + '</span>' : '');
  const bNap = subEl.querySelector('#rm-nap');
  if (bNap) bNap.onclick = async () => { bNap.disabled = true; await memFree(); setTimeout(() => rmFetch(true), 1800); };
  const bTmp = subEl.querySelector('#rm-tmp');
  if (bTmp) bTmp.onclick = async () => { bTmp.disabled = true; await memTmpFree(); setTimeout(() => rmFetch(true), 1200); };

  const colsEl = elM.querySelector('#rm-cols');
  if (colsEl) colsEl.innerHTML = '<span>Processus</span><span class="rm-col-r">' + colMet + '</span><span class="rm-col-r">Action</span>';

  // Liste des processus
  const listEl = elM.querySelector('#rm-list');
  if (!d) {
    listEl.innerHTML = '<div class="rm-empty">Chargement des processus…</div>';
    return;
  }
  let rows = d[tab] || [];
  // Sur CPU en mode temps reel : filtrer les lignes 0,0 % s'il y a deja des processus actifs
  if (tab === 'cpu' && d.hasDelta) {
    const active = rows.filter(r => (r.cpuNow || 0) >= 0.1);
    if (active.length) rows = active;
  }
  if (!rows.length) {
    const emptyMsg = tab === 'io' ? 'Aucune activité disque significative pour le moment.' : tab === 'cpu' ? 'Processeur au calme — aucun processus actif.' : 'Aucun processus au-dessus de 10 Mo.';
    listEl.innerHTML = '<div class="rm-empty">' + emptyMsg + '</div>';
    return;
  }
  const now = Date.now();
  if (rmState.armPid && now > rmState.armUntil) rmState.armPid = null;
  const totMB = m.totalMB || 16384;
  const maxRam = Math.max(1024, ...rows.map(r => r.mb || 0));
  const maxIo = Math.max(50, ...rows.map(r => r.ioKBps || 0));
  const maxIoCum = Math.max(10, ...rows.map(r => r.ioTotalMB || 0));
  const maxCpu = Math.max(25, ...rows.map(r => typeof r.cpuNow === 'number' ? r.cpuNow : (r.cpu || 0)));
  const keepScroll = listEl.scrollTop;

  listEl.innerHTML = rows.map(r => {
    const armed = rmState.armPid === r.pid && now <= rmState.armUntil;
    const dying = rmState.killing.has(r.pid);
    let mainVal = '', subVal = '', barPct = 0, barCls = 'low';
    if (tab === 'ram') {
      mainVal = rmFmtMb(r.mb);
      subVal = Math.round(100 * r.mb / totMB) + ' % · CPU ' + Math.round(r.cpuNow || 0) + ' %';
      barPct = Math.min(100, Math.max(4, Math.round(100 * r.mb / maxRam)));
      barCls = r.mb >= 2048 ? 'high' : r.mb >= 700 ? 'med' : 'low';
    } else if (tab === 'io') {
      if (r.isD) {
        mainVal = r.ioKBps >= 1 ? rmFmtRate(r.ioKBps) : 'Bloqué D';
        barPct = 100; barCls = 'high';
      } else if (r.ioKBps >= 1) {
        mainVal = rmFmtRate(r.ioKBps);
        barPct = Math.min(100, Math.max(6, Math.round(100 * r.ioKBps / maxIo)));
        barCls = r.ioKBps >= 5120 ? 'high' : r.ioKBps >= 512 ? 'med' : 'low';
      } else {
        mainVal = rmFmtMb(r.ioTotalMB || 0);
        barPct = Math.min(100, Math.max(4, Math.round(100 * (r.ioTotalMB || 0) / maxIoCum)));
        barCls = 'none';
      }
      subVal = r.ioKBps >= 1
        ? ('L ' + rmFmtRate(r.ioRKBps || 0) + ' · E ' + rmFmtRate(r.ioWKBps || 0))
        : ('cumul disque · RAM ' + rmFmtMb(r.mb));
    } else {
      const cVal = typeof r.cpuNow === 'number' ? r.cpuNow : (r.cpu || 0);
      mainVal = (cVal >= 10 ? Math.round(cVal) : cVal.toFixed(1).replace('.', ',')) + ' %';
      subVal = 'RAM ' + rmFmtMb(r.mb) + (r.age ? ' · moy. ' + Math.round(r.cpu || 0) + ' %' : '');
      barPct = cVal <= 0 ? 0 : Math.min(100, Math.max(5, Math.round(100 * cVal / maxCpu)));
      barCls = cVal >= 90 ? 'high' : cVal >= 45 ? 'med' : cVal >= 0.5 ? 'low' : 'none';
    }
    const label = rmFriendlyName(r);
    const badges = (r.session ? '<span class="rm-sess" title="Session KloniDesk">' + esc(r.session.slice(0, 34)) + '</span>' : '')
      + (r.isD ? '<span class="rm-dbadge" title="En attente disque (état D)">D · bloqué</span>' : '');
    const pauseBtn = !r.protect && !dying && r.sessionId
      ? '<button type="button" class="rm-pause" data-sid="' + esc(r.sessionId) + '" data-busy="' + (r.sessionBusy ? '1' : '0') + '" data-pid="' + r.pid + '" title="' + (r.sessionBusy ? 'Mettre en pause la session (interrompt le tour en cours, reprise au prochain message)' : 'Mettre la session au repos (libère la RAM, reprise au prochain message)') + '">Pause</button>'
      : '';
    const act = r.protect
      ? (r.protWhy === 'user'
        ? '<span class="rm-prot other" title="Processus d’un autre utilisateur Linux — arrêt impossible depuis KloniDesk">' + RM_LOCK_ICO + ' Autre</span>'
        : '<span class="rm-prot" title="Processus système ou KloniDesk protégé">' + RM_LOCK_ICO + ' Protégé</span>')
      : dying
        ? '<span class="rm-dying">Arrêt…</span>'
        : pauseBtn + '<button type="button" class="rm-kill' + (armed ? ' armed' : '') + '" data-pid="' + r.pid + '" data-start="' + r.start + '">' + (armed ? 'Confirmer ?' : 'Tuer') + '</button>';
    return '<div class="rm-row' + (dying ? ' dying' : '') + (r.isD ? ' blocked' : '') + '">'
      + '<div class="rm-id">'
      + '<div class="rm-top"><b class="rm-name" data-noi18n>' + esc(label) + '</b>' + badges + '<span class="rm-meta">PID ' + r.pid + ' · ' + rmFmtAge(r.age) + '</span></div>'
      + '<div class="rm-args" title="' + esc(r.args) + '">' + esc(r.args) + '</div>'
      + '</div>'
      + '<div class="rm-met">'
      + '<b class="rm-mval ' + barCls + '">' + esc(mainVal) + '</b>'
      + '<div class="rm-mbar"><i class="' + barCls + '" style="width:' + barPct + '%"></i></div>'
      + '<small class="rm-msub">' + esc(subVal) + '</small>'
      + '</div>'
      + '<div class="rm-act">' + act + '</div>'
      + '</div>';
  }).join('');
  listEl.scrollTop = keepScroll;

  listEl.querySelectorAll('.rm-pause').forEach(btn => btn.onclick = async () => {
    const sid = btn.dataset.sid, pid = Number(btn.dataset.pid), busy = btn.dataset.busy === '1';
    rmState.armPid = null;
    rmState.killing.add(pid);
    rmRender();
    try {
      const k = await api('/api/nap', { id: sid, manual: true, interrupt: busy });
      toast(k && k.ok ? 'Session mise en pause · reprise au prochain message' : 'Pause impossible : ' + ((k && k.error) || 'échec'));
    } catch (e) { toast('Pause impossible'); }
    setTimeout(() => { rmState.killing.delete(pid); rmFetch(true); memPoll(); }, 1600);
  });
  listEl.querySelectorAll('.rm-kill').forEach(btn => btn.onclick = async () => {
    const pid = Number(btn.dataset.pid), start = Number(btn.dataset.start);
    if (rmState.armPid !== pid || Date.now() > rmState.armUntil) {
      rmState.armPid = pid;
      rmState.armUntil = Date.now() + 4500;
      rmRender();
      return;
    }
    rmState.armPid = null;
    rmState.killing.add(pid);
    rmRender();
    try {
      const k = await api('/api/mem/kill', { pid, start });
      toast(k && k.ok ? 'Arrêt demandé : ' + (k.name || ('PID ' + pid)) + ' (' + rmFmtMb(k.mb || 0) + ')' : 'Refusé : ' + ((k && k.error) || 'échec'));
    } catch (e) { toast('Échec de l’arrêt'); }
    setTimeout(() => { rmState.killing.delete(pid); rmFetch(true); memPoll(); }, 1600);
  });
}
function openResModal(tab) {
  const elM = rmEnsureModal();
  rmState.tab = ['ram', 'io', 'cpu'].includes(tab) ? tab : 'ram';
  rmState.open = true;
  rmState.armPid = null;
  elM.classList.add('on');
  rmRender();
  rmFetch(true);
}
function closeResModal() {
  rmState.open = false;
  rmState.armPid = null;
  clearTimeout(rmState.timer);
  rmState.timer = null;
  const elM = $('#resmodal');
  if (elM) elM.classList.remove('on');
}
