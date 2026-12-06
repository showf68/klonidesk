'use strict';
// ---------- Debogage du telephone a la demande (22/11) ----------
// Le debogage du telephone est ETEINT par defaut (plus de notification « debogage » permanente). Ce bouton, dans le menu « ... »,
// l'allume 60 min a distance (l'appli l'eteint seule ensuite) ou l'eteint tout de suite. Etat lu dans /api/adb (hello.until).
if (!EMBED) {
  const menu = $('#morepop .tmenu');
  const b = el('button', 'tbtn', 'Débogage du téléphone'); b.id = 'dbgbtn'; b.title = 'Allumer le débogage du téléphone (60 min, puis il s’éteint seul) pour que serveur le pilote sans câble';
  menu.insertBefore(b, menu.firstChild);
  let on = false, up = false;
  const paint = () => { b.textContent = !up ? 'Téléphone hors ligne' : on ? 'Débogage allumé · éteindre' : 'Débogage du téléphone (60 min)'; b.classList.toggle('on', up && on); };
  async function refresh() {
    try { const s = await api('/api/adb'); up = !!s.connected; on = !!(s.hello && s.hello.adb && s.hello.until > Date.now()); } catch (e) { up = false; on = false; }
    paint();
  }
  b.onclick = async () => {
    if (!up) { toast('Téléphone hors ligne : ouvre l’appli KloniDesk'); return; }
    try { const r = await api('/api/adb/debug', { on: !on, minutes: 60 }); toast(r.ok ? (!on ? 'Débogage allumé 60 min' : 'Débogage éteint') : (r.error || 'Refusé')); }
    catch (e) { toast('Échec : ' + e.message); }
    setTimeout(refresh, 1200);
  };
  // 29/11 (l’auteur) : « mettre un reglage : lequel a ce truc ; par defaut eteint, c'est moi qui l'allume ». Choix du telephone
  // relies au depannage a distance (reglages serveur adbPhone / adbPhones) ; les autres telephones sont refuses par le serveur.
  const pb = el('button', 'tbtn', 'Téléphone relié : éteint'); pb.id = 'adbphonebtn'; pb.title = 'Choisir quel téléphone peut être dépanné à distance (éteint par défaut)';
  menu.insertBefore(pb, b);
  const pick = el('div', 'adbpick'); pick.id = 'adbpick'; pick.style.display = 'none'; menu.insertBefore(pick, b);
  // 05/12 (« meme si j'installe l'appli sur trois telephones ») : on peut en relier PLUSIEURS a la fois (reglage adbPhones) ; chacun a son port (phone : PHONE=nom)
  let phones = [], devs = [];
  const pname = id => { const d = devs.find(x => x.id === id); return d ? d.name : id; };
  const ppaint = () => { pb.textContent = 'Téléphones reliés : ' + (phones.length ? phones.map(pname).join(', ') : 'éteint'); pb.classList.toggle('on', phones.length > 0); b.style.display = phones.length ? '' : 'none'; };
  async function prefresh() {
    try { const st = await api('/api/settings'); phones = Array.isArray(st.adbPhones) ? st.adbPhones : (st.adbPhone ? [st.adbPhone] : []); } catch (e) { /* garde */ }
    try { const d = await api('/api/app/devices'); devs = Array.isArray(d) ? d : (d.list || d.devices || []); const by = new Map(); for (const x of devs) { const o = by.get(x.name); if (!o || (x.seen || x.at || 0) > (o.seen || o.at || 0) || phones.includes(x.id)) by.set(x.name, x); } devs = [...by.values()]; } catch (e) { /* garde */ }
    ppaint();
  }
  async function choose(id) { // id vide = tout eteindre ; sinon on coche / decoche ce telephone
    const next = id === '' ? [] : (phones.includes(id) ? phones.filter(x => x !== id) : phones.concat(id));
    try { const r = await api('/api/settings', { adbPhones: next }); if (r && r.error) { toast(r.error); return; } phones = next; toast(id === '' ? 'Dépannage à distance éteint' : (next.includes(id) ? pname(id) + ' : dépannage à distance allumé' : pname(id) + ' : éteint')); }
    catch (e) { toast('Échec : ' + e.message); }
    ppaint(); pick.style.display = 'none'; setTimeout(refresh, 1500);
  }
  pb.onclick = e => {
    e.stopPropagation();
    if (pick.style.display !== 'none') { pick.style.display = 'none'; return; }
    pick.innerHTML = '';
    for (const o of [{ id: '', name: 'Tout éteindre' }].concat(devs)) {
      const on = o.id !== '' && phones.includes(o.id);
      const x = el('button', 'tbtn' + (on ? ' on' : ''), (o.id === '' ? '' : (on ? '☑ ' : '☐ ') + '📱 ') + esc(o.name || o.id)); x.style.paddingLeft = '28px';
      x.onclick = ev => { ev.stopPropagation(); choose(o.id); }; pick.appendChild(x);
    }
    pick.style.display = '';
  };
  $('#morebtn').addEventListener('click', () => { refresh(); prefresh(); });
  paint(); ppaint();
}
