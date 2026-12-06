// Fenetre de l'extension : etat des liaisons, pause, reconnexion
const $ = s => document.querySelector(s);
const send = m => chrome.runtime.sendMessage(m);
function label(url) {
  if (/desk\.example\.com/.test(url)) return 'KloniDesk Cloud';
  if (/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) return 'KloniDesk de ce PC';
  return url.replace(/^https?:\/\//, '');
}
function ago(t) { if (!t) return ''; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'à l’instant' : s < 3600 ? 'il y a ' + Math.round(s / 60) + ' min' : 'il y a ' + Math.round(s / 3600) + ' h'; }
async function paint() {
  const st = await send({ op: 'status' });
  $('#ver').textContent = 'version ' + st.version;
  $('#pc').textContent = st.pc || '';
  const box = $('#servers'); box.textContent = '';
  for (const s of st.servers) {
    const d = document.createElement('div'); d.className = 'srv';
    const dot = document.createElement('span'); dot.className = 'dot ' + (s.state.ok ? 'ok' : s.state.at ? 'err' : '');
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = label(s.url);
    const fg = document.createElement('button'); fg.className = 'link'; fg.textContent = 'Oublier'; fg.title = 'Délier ce KloniDesk (il se reliera de nouveau à la prochaine ouverture de sa page)';
    fg.onclick = async () => { await send({ op: 'forget', url: s.url }); paint(); };
    const t = document.createElement('span'); t.className = 'st' + (s.state.ok ? '' : s.state.err ? ' err' : '');
    t.textContent = s.state.ok ? 'Relié · ' + ago(s.state.at) : (s.state.err || 'connexion…');
    d.append(dot, nm, fg, t); box.append(d);
  }
  $('#empty').hidden = st.servers.length > 0;
  $('#sessions').textContent = st.groups ? st.groups + ' session' + (st.groups > 1 ? 's ont' : ' a') + ' un groupe d’onglets dans ce Chrome.' : '';
  $('#pause').checked = !!st.paused;
  $('#pausel').textContent = st.paused ? 'En pause : aucun pilotage' : 'Pilotage autorisé';
}
$('#pause').onchange = async e => { await send({ op: 'pause', paused: e.target.checked }); paint(); };
$('#retry').onclick = async () => { await send({ op: 'retry' }); setTimeout(paint, 1500); };
$('#open').onclick = () => chrome.tabs.create({ url: 'https://desk.example.com/' });
paint(); setInterval(paint, 3000);
