'use strict';
// ---------- Debogage du telephone a la demande (22/11) ----------
// Le debogage du telephone est ETEINT par defaut (plus de notification « debogage » permanente). Ce bouton, dans le menu « ... »,
// l'allume 60 min a distance (l'appli l'eteint seule ensuite) ou l'eteint tout de suite. Etat lu dans /api/adb (hello.until).
if (!EMBED) {
  const b = document.getElementById('dbgbtn');
  if (b) {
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
    const pb = document.getElementById('adbphonebtn'), pick = document.getElementById('adbpick');
    let phones = [], devs = [];
    const pname = id => { const d = devs.find(x => x.id === id); return d ? d.name : id; };
    const ppaint = () => { if (pb) { pb.textContent = 'Téléphones reliés : ' + (phones.length ? phones.map(pname).join(', ') : 'éteint'); pb.classList.toggle('on', phones.length > 0); } b.style.display = phones.length ? '' : 'none'; };
    async function prefresh() {
      try { const st = await api('/api/settings'); phones = Array.isArray(st.adbPhones) ? st.adbPhones : (st.adbPhone ? [st.adbPhone] : []); } catch (e) { /* garde */ }
      try { const d = await api('/api/app/devices'); devs = Array.isArray(d) ? d : (d.list || d.devices || []); const by = new Map(); for (const x of devs) { const o = by.get(x.name); if (!o || (x.seen || x.at || 0) > (o.seen || o.at || 0) || phones.includes(x.id)) by.set(x.name, x); } devs = [...by.values()]; } catch (e) { /* garde */ }
      ppaint();
    }
    async function choose(id) { // id vide = tout eteindre ; sinon on coche / decoche ce telephone
      const next = id === '' ? [] : (phones.includes(id) ? phones.filter(x => x !== id) : phones.concat(id));
      try { const r = await api('/api/settings', { adbPhones: next }); if (r && r.error) { toast(r.error); return; } phones = next; toast(id === '' ? 'Dépannage à distance éteint' : (next.includes(id) ? pname(id) + ' : dépannage à distance allumé' : pname(id) + ' : éteint')); }
      catch (e) { toast('Échec : ' + e.message); }
      ppaint(); if (pick) pick.style.display = 'none'; setTimeout(refresh, 1500);
    }
    if (pb && pick) pb.onclick = e => {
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
    (window._moreToolsFns = window._moreToolsFns || []).push(() => { refresh(); prefresh(); });
    window._moreToolsRefresh = () => (window._moreToolsFns || []).forEach(f => { try { f(); } catch (e) {} });
    paint(); ppaint();
  }
}
