// Fenetre de l'extension : etat des liaisons, pause, reconnexion
const $ = s => document.querySelector(s);
const send = m => chrome.runtime.sendMessage(m);
let lastServers = [];
function label(s) {
  const url = typeof s === 'string' ? s : s.url;
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(url)) return 'KloniDesk de ce PC';
  if (typeof s === 'object' && s.name) return s.name + ' (' + url.replace(/^https?:\/\//, '') + ')';
  return url.replace(/^https?:\/\//, '');
}
function ago(t) { if (!t) return ''; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'à l’instant' : s < 3600 ? 'il y a ' + Math.round(s / 60) + ' min' : 'il y a ' + Math.round(s / 3600) + ' h'; }
async function paint() {
  const st = await send({ op: 'status' });
  $('#ver').textContent = 'version ' + st.version;
  $('#pc').textContent = st.pc || '';
  lastServers = st.servers || [];
  const box = $('#servers'); box.textContent = '';
  for (const s of lastServers) {
    const d = document.createElement('div'); d.className = 'srv';
    const dot = document.createElement('span'); dot.className = 'dot ' + (s.state.ok ? 'ok' : s.state.at ? 'err' : '');
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = label(s);
    const fg = document.createElement('button'); fg.className = 'link'; fg.textContent = 'Oublier'; fg.title = 'Délier ce KloniDesk (il se reliera de nouveau à la prochaine ouverture de sa page)';
    fg.onclick = async () => { await send({ op: 'forget', url: s.url }); paint(); };
    const t = document.createElement('span'); t.className = 'st' + (s.state.ok ? '' : s.state.err ? ' err' : '');
    t.textContent = s.state.ok ? 'Relié · ' + ago(s.state.at) : (s.state.err || 'connexion…');
    d.append(dot, nm, fg, t); box.append(d);
  }
  $('#empty').hidden = st.servers.length > 0;
  $('#sessions').textContent = st.groups ? st.groups + ' session' + (st.groups > 1 ? 's ont' : ' a') + ' un groupe d’onglets dans ce Chrome.' : '';
  const jl = $('#journal'); jl.textContent = '';
  for (const x of st.journal || []) {
    const li = document.createElement('li'); if (x.e) li.className = 'err';
    const d = new Date(x.at), tm = document.createElement('span'); tm.className = 'tm'; tm.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const ac = document.createElement('span'); ac.className = 'ac'; ac.textContent = x.t.replace(/_mcp$/, '').replace(/_/g, ' ') + (x.h ? ' · ' + x.h : '');
    const sh = document.createElement('span'); sh.className = 'sh'; sh.textContent = (x.s || 'session') + (x.e ? ' — ' + x.e : '');
    li.append(tm, ac, sh); jl.append(li);
  }
  if (!jl.children.length) { const li = document.createElement('li'); li.textContent = 'Aucune action pour le moment.'; jl.append(li); }
  document.querySelectorAll('#place button').forEach(b => b.classList.toggle('on', b.dataset.v === (st.placement || 'same')));
  $('#pause').checked = !!st.paused;
  $('#pausel').textContent = st.paused ? 'En pause : aucun pilotage' : 'Pilotage autorisé';
}
document.querySelectorAll('#place button').forEach(b => { b.onclick = async () => { await chrome.storage.local.set({ placement: b.dataset.v }); paint(); }; });
$('#pause').onchange = async e => { await send({ op: 'pause', paused: e.target.checked }); paint(); };
$('#retry').onclick = async () => { await send({ op: 'retry' }); setTimeout(paint, 1500); };
$('#open').onclick = () => {
  const rem = lastServers.find(s => /^https:\/\//.test(s.url)) || lastServers[0];
  chrome.tabs.create({ url: (rem && rem.url ? rem.url.replace(/\/+$/, '') + '/' : 'http://127.0.0.1:47999/') });
};
paint(); setInterval(paint, 3000);
