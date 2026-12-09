// Fenetre de l'extension : etat des liaisons, latence, groupes d'onglets actifs, renommage PC, placement, journal, pause, reconnexion
const $ = s => document.querySelector(s);
const send = m => chrome.runtime.sendMessage(m);
let lastServers = [], lastPc = '', msgTimer = null;

const ICO_CLOUD = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H7a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18.2 8.2 3.8 3.8 0 0 1 17.5 19z"/></svg>';
const ICO_PC = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
const ICO_OPEN = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 14L20 4"/><path d="M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>';

function isLocalUrl(url) {
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(String(url || ''));
}
function srvTitle(s, pc) {
  if (isLocalUrl(s.url)) return 'KloniDesk local';
  const raw = String(s.name || '').trim();
  const looksLikeClient = !raw || /\((win|mac|linux|cros)\)$/i.test(raw) || (pc && raw.toLowerCase().startsWith(pc.toLowerCase()));
  return looksLikeClient ? 'KloniDesk Cloud' : raw;
}
function srvHost(s) {
  try { return new URL(s.url).host; } catch (e) { return String(s.url || '').replace(/^https?:\/\//, ''); }
}
function ago(t) {
  if (!t) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 10) return 'à l’instant';
  if (s < 60) return 'il y a ' + s + ' s';
  if (s < 3600) return 'il y a ' + Math.round(s / 60) + ' min';
  return 'il y a ' + Math.round(s / 3600) + ' h';
}
function actIcon(t, err) {
  if (err) return '⚠️';
  if (/navigate|open|tabs_create/i.test(t)) return '🌐';
  if (/click|mouse|scroll|drag/i.test(t)) return '🖱️';
  if (/type|key|form_input/i.test(t)) return '⌨️';
  if (/screenshot|gif/i.test(t)) return '📸';
  if (/read_page|get_page_text|find/i.test(t)) return '📄';
  if (/close/i.test(t)) return '🗂️';
  return '⚡';
}
function flash(text) {
  const m = $('#msg');
  m.textContent = text;
  m.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { m.hidden = true; }, 3200);
}

async function paint() {
  const st = await send({ op: 'status' }).catch(() => null);
  if (!st) return;
  $('#ver').textContent = 'v' + st.version;
  lastPc = st.pc || '';
  $('#pc').textContent = lastPc;
  lastServers = st.servers || [];

  const okCount = lastServers.filter(s => s.state && s.state.ok).length;
  const errCount = lastServers.filter(s => s.state && !s.state.ok && s.state.err).length;
  const gd = $('#gdot'), gs = $('#gstatus'), bsub = gs.parentElement;
  bsub.className = 'bsub';
  if (st.paused) {
    gd.className = 'gdot'; gs.textContent = 'En pause (pilotage désactivé)';
  } else if (!lastServers.length) {
    gd.className = 'gdot wait'; gs.textContent = 'En attente d’un KloniDesk ouvert';
  } else if (okCount === lastServers.length) {
    gd.className = 'gdot ok'; bsub.classList.add('ok');
    gs.textContent = okCount > 1 ? okCount + ' serveurs en ligne' : 'Connecté et prêt';
  } else if (errCount > 0) {
    gd.className = 'gdot err'; bsub.classList.add('err');
    gs.textContent = okCount ? okCount + '/' + lastServers.length + ' en ligne · 1 erreur' : 'Action requise';
  } else {
    gd.className = 'gdot wait'; gs.textContent = 'Connexion en cours…';
  }

  // KPIs
  const kSrv = $('#k-srv');
  kSrv.textContent = lastServers.length ? (okCount + '/' + lastServers.length) : '0';
  kSrv.className = lastServers.length ? (okCount === lastServers.length ? 'ok' : errCount ? 'err' : '') : '';
  const activeGroups = Array.isArray(st.activeGroups) ? st.activeGroups : [];
  const totalAiTabs = activeGroups.reduce((a, g) => a + (g.count || 0), 0);
  const kTabs = $('#k-tabs');
  kTabs.textContent = String(totalAiTabs);
  kTabs.className = totalAiTabs > 0 ? 'ok' : '';
  const jr = st.journal || [];
  $('#k-act').textContent = String(jr.length);

  // Cartes serveurs
  const box = $('#servers'); box.textContent = '';
  for (const s of lastServers) {
    const local = isLocalUrl(s.url);
    const ok = !!(s.state && s.state.ok);
    const err = (!ok && s.state && s.state.err) ? s.state.err : '';
    const connecting = !ok && !err;

    const card = document.createElement('div');
    card.className = 'srv' + (ok ? ' ok' : err ? ' err' : '');

    const ico = document.createElement('div');
    ico.className = 'sico' + (local ? '' : ' cloud');
    ico.innerHTML = local ? ICO_PC : ICO_CLOUD;

    const body = document.createElement('div');
    body.className = 'sbody';

    const head = document.createElement('div');
    head.className = 'shead';
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = srvTitle(s, lastPc);
    const tag = document.createElement('span');
    tag.className = 'stag' + (local ? '' : ' cloud');
    tag.textContent = local ? 'Local' : 'Cloud';
    head.append(nm, tag);

    const host = document.createElement('div');
    host.className = 'shost';
    host.textContent = srvHost(s);

    const stl = document.createElement('div');
    stl.className = 'stline' + (ok ? ' ok' : err ? ' err' : '');
    const ind = document.createElement('span');
    ind.className = connecting ? 'spin' : ('dot' + (ok ? ' ok' : ' err'));
    const txt = document.createElement('span');
    txt.textContent = ok ? ('Relié · ' + ago(s.state.at)) : (err || 'Connexion en cours…');
    stl.append(ind, txt);
    if (ok && typeof s.state.ms === 'number' && s.state.ms > 0) {
      const ms = document.createElement('span');
      ms.className = 'ms';
      ms.textContent = s.state.ms + ' ms';
      stl.append(ms);
    }

    body.append(head, host, stl);

    const acts = document.createElement('div');
    acts.className = 'sacts';
    const openB = document.createElement('button');
    openB.type = 'button';
    openB.className = 'sbtn' + (err ? ' prim' : '');
    openB.innerHTML = err ? '<span>Réparer</span>' : (ICO_OPEN + '<span>Ouvrir</span>');
    openB.title = err ? 'Ouvrir ' + s.url + ' pour rétablir la session' : 'Afficher KloniDesk';
    openB.onclick = async () => { await send({ op: 'open_srv', url: s.url }); };

    const fg = document.createElement('button');
    fg.type = 'button';
    fg.className = 'sbtn x';
    fg.innerHTML = '&#x2715;';
    fg.title = 'Oublier ce serveur';
    fg.onclick = async () => { await send({ op: 'forget', url: s.url }); paint(); };

    acts.append(openB, fg);
    card.append(ico, body, acts);
    box.append(card);
  }

  $('#empty').hidden = lastServers.length > 0;

  // Groupes d'onglets IA actuellement ouverts
  const gbox = $('#groupsBox'), glist = $('#groupsList');
  if (activeGroups.length) {
    gbox.hidden = false;
    glist.textContent = '';
    for (const g of activeGroups) {
      const row = document.createElement('div');
      row.className = 'grp';
      const bd = document.createElement('span');
      bd.className = 'gbadge';
      bd.textContent = String(g.count);
      bd.title = g.count + ' onglet(s)';
      const ttl = document.createElement('span');
      ttl.className = 'gttl';
      ttl.textContent = g.title || 'Session KloniDesk';
      const showB = document.createElement('button');
      showB.type = 'button'; showB.className = 'sbtn'; showB.textContent = 'Voir';
      showB.onclick = () => send({ op: 'focus_group', tabId: g.firstTabId });
      const clB = document.createElement('button');
      clB.type = 'button'; clB.className = 'sbtn x'; clB.innerHTML = '&#x2715;'; clB.title = 'Fermer les onglets de cette session';
      clB.onclick = async () => { await send({ op: 'close_group', groupId: g.groupId }); paint(); };
      row.append(bd, ttl, showB, clB);
      glist.append(row);
    }
  } else {
    gbox.hidden = true;
  }

  // Journal
  $('#jcnt').textContent = String(jr.length);
  const jl = $('#journal'); jl.textContent = '';
  for (const x of jr) {
    const li = document.createElement('li');
    if (x.e) li.className = 'err';
    const ic = document.createElement('span');
    ic.className = 'jico';
    ic.textContent = actIcon(x.t, x.e);
    const d = new Date(x.at);
    const tm = document.createElement('span');
    tm.className = 'tm';
    tm.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const ac = document.createElement('span');
    ac.className = 'ac';
    ac.textContent = x.t.replace(/_mcp$/, '').replace(/_/g, ' ') + (x.h ? ' · ' + x.h : '');
    const sh = document.createElement('span');
    sh.className = 'sh';
    sh.textContent = (x.s || 'session') + (x.e ? ' — ' + x.e : '');
    li.append(ic, tm, ac, sh);
    jl.append(li);
  }
  if (!jl.children.length) {
    const li = document.createElement('li');
    li.className = 'emptyrow';
    li.textContent = 'Aucune action enregistrée pour le moment.';
    jl.append(li);
  }

  // Placement & Pause
  document.querySelectorAll('#place button').forEach(b => b.classList.toggle('on', b.dataset.v === (st.placement || 'same')));
  $('#pause').checked = !!st.paused;
  $('#pausel').textContent = st.paused ? 'En pause (pilotage coupé)' : 'Pilotage actif';
}

async function doScan() {
  const b = $('#scan'); b.disabled = true;
  const r = await send({ op: 'scan' }).catch(() => null);
  b.disabled = false;
  if (r && r.count > 0) flash(r.count + ' onglet' + (r.count > 1 ? 's' : '') + ' KloniDesk détecté' + (r.count > 1 ? 's' : '') + ' — liaison en cours…');
  else flash('Aucun onglet KloniDesk ouvert dans ce Chrome');
  setTimeout(paint, 900);
}

$('#pc').onclick = async () => {
  const v = prompt('Nom de ce PC affiché dans KloniDesk :', lastPc || 'Mon-PC');
  if (!v || v.trim() === lastPc) return;
  const r = await send({ op: 'set_pc', pc: v.trim() }).catch(() => null);
  if (r && r.ok) { flash('PC renommé : ' + r.pc); paint(); }
  else flash((r && r.error) || 'Nom invalide (lettres, chiffres, - ou _)');
};
$('#kpi-act').onclick = () => { const jb = $('#jbox'); jb.open = !jb.open; };
document.querySelectorAll('#place button').forEach(b => {
  b.onclick = async () => { await chrome.storage.local.set({ placement: b.dataset.v }); paint(); };
});
$('#pause').onchange = async e => { await send({ op: 'pause', paused: e.target.checked }); paint(); };
$('#retry').onclick = async () => {
  const b = $('#retry'); b.classList.add('busy');
  await send({ op: 'retry' });
  setTimeout(() => { b.classList.remove('busy'); paint(); }, 900);
};
$('#scan').onclick = doScan;
$('#scan2').onclick = doScan;
$('#jclear').onclick = async e => {
  e.preventDefault(); e.stopPropagation();
  await send({ op: 'clear_journal' });
  paint();
};
$('#open').onclick = () => {
  const rem = lastServers.find(s => /^https:\/\//.test(s.url)) || lastServers[0];
  chrome.tabs.create({ url: (rem && rem.url ? rem.url.replace(/\/+$/, '') + '/' : 'http://127.0.0.1:47999/') });
};

paint();
setInterval(paint, 2500);
