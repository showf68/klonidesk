// Popup KloniDesk Chrome : vue principale simple et informative + vue Reglages dediee
const $ = s => document.querySelector(s);
const send = m => chrome.runtime.sendMessage(m);
let lastSt = null, msgTimer = null, pcDirty = false, lastJournalSig = '';

const ICO_CLOUD = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H7a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18.2 8.2 3.8 3.8 0 0 1 17.5 19z"/></svg>';
const ICO_PC = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
const ICO_OPEN = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 14L20 4"/><path d="M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>';

const isLocal = url => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(String(url || ''));
function srvTitle(s, pc) {
  if (isLocal(s.url)) return 'KloniDesk local';
  const raw = String(s.name || '').trim();
  const isClient = !raw || /\((win|mac|linux|cros)\)$/i.test(raw) || (pc && raw.toLowerCase().startsWith(pc.toLowerCase()));
  return isClient ? 'KloniDesk Cloud' : raw;
}
function srvHost(s) {
  try { return new URL(s.url).host; } catch (e) { return String(s.url || '').replace(/^https?:\/\//, ''); }
}
function flash(text) {
  const m = $('#msg');
  m.textContent = text;
  m.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { m.hidden = true; }, 2800);
}
function setView(settings) {
  $('#viewMain').hidden = !!settings;
  $('#viewSet').hidden = !settings;
  if (settings && lastSt && !pcDirty) $('#pcInput').value = lastSt.pc || '';
}

async function paint() {
  const st = await send({ op: 'status' }).catch(() => null);
  if (!st) return;
  lastSt = st;
  const pc = st.pc || '';
  const servers = st.servers || [];
  const okCount = servers.filter(s => s.state && s.state.ok).length;
  const errCount = servers.filter(s => s.state && !s.state.ok && s.state.err).length;

  $('#ver').textContent = 'v' + st.version;
  $('#ver2').textContent = 'v' + st.version;

  // Statut global simple
  const gd = $('#gdot'), gs = $('#gstatus'), bsub = $('#bsub');
  bsub.className = 'bsub';
  const pcSuffix = pc ? ' · ' + pc : '';
  if (st.paused) {
    gd.className = 'gdot'; gs.textContent = 'En pause' + pcSuffix;
  } else if (!servers.length) {
    gd.className = 'gdot wait'; gs.textContent = 'Aucun serveur relié';
  } else if (okCount === servers.length) {
    gd.className = 'gdot ok'; bsub.classList.add('ok');
    gs.textContent = 'Connecté' + pcSuffix;
  } else if (errCount > 0) {
    gd.className = 'gdot err'; bsub.classList.add('err');
    gs.textContent = 'Connexion à vérifier' + pcSuffix;
  } else {
    gd.className = 'gdot wait'; gs.textContent = 'Connexion…' + pcSuffix;
  }

  // Cartes serveurs (vue principale : ultra-clean)
  const box = $('#servers'); box.textContent = '';
  for (const s of servers) {
    const loc = isLocal(s.url);
    const ok = !!(s.state && s.state.ok);
    const err = (!ok && s.state && s.state.err) ? s.state.err : '';

    const card = document.createElement('div');
    card.className = 'srv' + (ok ? ' ok' : err ? ' err' : '');

    const ico = document.createElement('div');
    ico.className = 'sico' + (loc ? '' : ' cloud');
    ico.innerHTML = loc ? ICO_PC : ICO_CLOUD;

    const body = document.createElement('div');
    body.className = 'sbody';
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = srvTitle(s, pc);

    const stl = document.createElement('div');
    stl.className = 'stline' + (ok ? ' ok' : err ? ' err' : '');
    if (!ok && !err) {
      const sp = document.createElement('span'); sp.className = 'spin'; stl.append(sp);
    }
    const txt = document.createElement('span');
    txt.textContent = ok ? srvHost(s) : (err || 'Connexion en cours…');
    stl.append(txt);
    if (ok && typeof s.state.ms === 'number' && s.state.ms > 0) {
      const ms = document.createElement('span');
      ms.className = 'ms';
      ms.textContent = s.state.ms + ' ms';
      stl.append(ms);
    }
    body.append(nm, stl);

    const act = document.createElement('button');
    act.type = 'button';
    if (err) {
      act.className = 'fixbtn';
      act.textContent = 'Réparer';
      act.title = 'Ouvrir ' + s.url + ' pour rétablir la liaison';
    } else {
      act.className = 'openico';
      act.innerHTML = ICO_OPEN;
      act.title = 'Ouvrir ' + srvTitle(s, pc);
    }
    act.onclick = () => send({ op: 'open_srv', url: s.url });

    card.append(ico, body, act);
    box.append(card);
  }
  $('#empty').hidden = servers.length > 0;

  // Barre discrete si des onglets IA sont ouverts
  const activeGroups = Array.isArray(st.activeGroups) ? st.activeGroups : [];
  const totalTabs = activeGroups.reduce((a, g) => a + (g.count || 0), 0);
  const lb = $('#liveBar');
  if (totalTabs > 0) {
    lb.hidden = false;
    $('#liveTxt').textContent = totalTabs + ' onglet' + (totalTabs > 1 ? 's' : '') + ' IA en cours';
    $('#liveSee').onclick = () => send({ op: 'focus_group', tabId: activeGroups[0].firstTabId });
  } else {
    lb.hidden = true;
  }

  // Footer
  $('#pause').checked = !!st.paused;
  $('#pausel').textContent = st.paused ? 'En pause' : 'Pilotage actif';

  // --- Vue Reglages ---
  if (!pcDirty && document.activeElement !== $('#pcInput')) $('#pcInput').value = pc;
  document.querySelectorAll('#place button').forEach(b => b.classList.toggle('on', b.dataset.v === (st.placement || 'same')));

  const sm = $('#srvManage'); sm.textContent = '';
  if (!servers.length) {
    sm.innerHTML = '<div class="smrow"><span class="smn"><small>Aucun serveur enregistré</small></span></div>';
  } else {
    for (const s of servers) {
      const row = document.createElement('div'); row.className = 'smrow';
      const smn = document.createElement('div'); smn.className = 'smn';
      const b = document.createElement('b'); b.textContent = srvTitle(s, pc);
      const smHost = document.createElement('small'); smHost.textContent = srvHost(s);
      smn.append(b, smHost);
      const fg = document.createElement('button'); fg.type = 'button'; fg.className = 'smbtn'; fg.textContent = 'Oublier';
      fg.onclick = async () => { await send({ op: 'forget', url: s.url }); paint(); };
      row.append(smn, fg); sm.append(row);
    }
  }

  const gsb = $('#grpSetBlock'), gl = $('#groupsList');
  if (activeGroups.length) {
    gsb.hidden = false; gl.textContent = '';
    for (const g of activeGroups) {
      const row = document.createElement('div'); row.className = 'smrow';
      const smn = document.createElement('div'); smn.className = 'smn';
      const b = document.createElement('b'); b.textContent = g.title || 'Session';
      const sub = document.createElement('small'); sub.textContent = g.count + ' onglet' + (g.count > 1 ? 's' : '');
      smn.append(b, sub);
      const acts = document.createElement('div'); acts.className = 'smacts';
      const sb = document.createElement('button'); sb.type = 'button'; sb.className = 'smbtn see'; sb.textContent = 'Voir';
      sb.onclick = () => send({ op: 'focus_group', tabId: g.firstTabId });
      const cb = document.createElement('button'); cb.type = 'button'; cb.className = 'smbtn'; cb.textContent = 'Fermer';
      cb.onclick = async () => { await send({ op: 'close_group', groupId: g.groupId }); paint(); };
      acts.append(sb, cb); row.append(smn, acts); gl.append(row);
    }
  } else {
    gsb.hidden = true;
  }

  const jr = st.journal || [];
  $('#jcnt').textContent = String(jr.length);
  $('#jclear').style.display = jr.length ? '' : 'none';
  const jSig = jr.length + ':' + (jr[0] ? jr[0].at : 0);
  if (jSig !== lastJournalSig) {
    lastJournalSig = jSig;
    const jl = $('#journal'); jl.textContent = '';
    for (const x of jr) {
      const li = document.createElement('li'); if (x.e) li.className = 'err';
      const d = new Date(x.at);
      const tm = document.createElement('span'); tm.className = 'tm';
      tm.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      const ac = document.createElement('span'); ac.className = 'ac';
      ac.textContent = x.t.replace(/_mcp$/, '').replace(/_/g, ' ') + (x.h ? ' · ' + x.h : '');
      const sh = document.createElement('span'); sh.className = 'sh';
      sh.textContent = (x.s || 'session') + (x.e ? ' — ' + x.e : '');
      li.append(tm, ac, sh); jl.append(li);
    }
    if (!jl.children.length) {
      const li = document.createElement('li'); li.className = 'emptyrow'; li.textContent = 'Aucune action récente.'; jl.append(li);
    }
  }
}

async function doScan() {
  const r = await send({ op: 'scan' }).catch(() => null);
  if (r && r.count > 0) flash(r.count + ' onglet' + (r.count > 1 ? 's' : '') + ' KloniDesk relié' + (r.count > 1 ? 's' : ''));
  else flash('Aucun onglet KloniDesk ouvert');
  setTimeout(paint, 800);
}

$('#goSet').onclick = () => setView(true);
$('#backMain').onclick = () => { pcDirty = false; setView(false); };
$('#retry').onclick = async () => {
  const b = $('#retry'); b.classList.add('busy');
  await send({ op: 'retry' });
  setTimeout(() => { b.classList.remove('busy'); paint(); }, 800);
};
$('#pause').onchange = async e => { await send({ op: 'pause', paused: e.target.checked }); paint(); };
$('#scanEmpty').onclick = doScan;
$('#scanSet').onclick = doScan;
$('#pcInput').oninput = () => { pcDirty = true; };
$('#pcInput').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#pcSave').click(); } };
$('#pcSave').onclick = async () => {
  const v = $('#pcInput').value.trim();
  const r = await send({ op: 'set_pc', pc: v }).catch(() => null);
  if (r && r.ok) { pcDirty = false; flash('PC renommé : ' + r.pc); paint(); }
  else flash((r && r.error) || 'Nom invalide');
};
document.querySelectorAll('#place button').forEach(b => {
  b.onclick = async () => { await chrome.storage.local.set({ placement: b.dataset.v }); paint(); };
});
$('#jclear').onclick = async () => { await send({ op: 'clear_journal' }); paint(); };

// ---------- Donner l'onglet courant a une session ----------
let lendSel = null, lendTabId = null;
const flashLend = (t, bad) => { const m = $('#lendMsg'); m.textContent = t; m.className = 'lendmsg' + (bad ? ' bad' : ''); };
$('#lendBtn').onclick = async () => {
  const p = $('#lendPanel'); if (!p.hidden) { p.hidden = true; return; }
  const [tb] = await chrome.tabs.query({ active: true, currentWindow: true });
  lendSel = null; $('#lendOk').disabled = true; $('#lendText').value = ''; flashLend('');
  if (!tb || !/^https?:/i.test(tb.url || '')) { p.hidden = false; $('#lendTab').textContent = ''; $('#lendList').textContent = ''; flashLend('Ouvre d’abord la page web à confier (cet onglet n’est pas une page web).', true); return; }
  lendTabId = tb.id; $('#lendTab').textContent = '📄 ' + (tb.title || tb.url).slice(0, 70); p.hidden = false;
  const list = $('#lendList'); list.textContent = 'Recherche des sessions…';
  const r = await send({ op: 'sessions_list' }).catch(() => null);
  list.textContent = '';
  const all = (r && r.servers || []).flatMap(s => s.sessions.map(x => Object.assign({ srv: s.srv }, x)));
  if (!all.length) { list.textContent = 'Aucune session trouvée (KloniDesk relié ?).'; return; }
  for (const x of all) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lendses';
    b.textContent = (x.status === 'working' ? '⚙ ' : '') + x.title; b.title = x.engine + ' · ' + x.status;
    b.onclick = () => { lendSel = x; list.querySelectorAll('.lendses').forEach(y => y.classList.toggle('on', y === b)); $('#lendOk').disabled = false; };
    list.append(b);
  }
};
$('#lendNo').onclick = () => { $('#lendPanel').hidden = true; };
$('#lendOk').onclick = async () => {
  if (!lendSel || lendTabId == null) return;
  $('#lendOk').disabled = true; flashLend('Envoi…');
  const r = await send({ op: 'lend', srv: lendSel.srv, sid: lendSel.id, tabId: lendTabId, text: $('#lendText').value.trim() }).catch(() => null);
  if (r && r.ok) { flashLend('✓ Confié à « ' + lendSel.title.slice(0, 40) + ' ». Tu peux continuer ailleurs.'); setTimeout(() => { $('#lendPanel').hidden = true; }, 2200); }
  else { flashLend((r && r.error) || 'Échec', true); $('#lendOk').disabled = false; }
};

paint();
setInterval(paint, 2500);
