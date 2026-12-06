'use strict';
// ---------- Extension KloniDesk Chrome : liaison automatique de CE Chrome (06/12/2026) ----------
// La page parle a l'extension (externally_connectable) : si elle n'est pas encore reliee a ce KloniDesk, la page demande une cle au
// serveur (/api/ext/pair) et la lui passe. 0 saisie. Ensuite l'extension se relie seule (src/47-extension-chrome.js, extension/sw.js).
const KEXT_ID = 'dfllllblmaaialjfpidgemjfajjmihdo';
function kextMsg(m) {
  return new Promise(res => {
    try {
      if (!(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return res(null); // extension absente de ce navigateur
      const t = setTimeout(() => res(null), 4000);
      chrome.runtime.sendMessage(KEXT_ID, m, r => { clearTimeout(t); void chrome.runtime.lastError; res(r || null); });
    } catch (e) { res(null); }
  });
}
let kext = { installed: false, hello: null, status: null };
async function kextLink(force) {
  if (typeof EMBED !== 'undefined' && EMBED) return;
  let st = null; try { st = await api('/api/ext/status'); } catch (e) { return; }
  const h = await kextMsg({ op: 'hello', serverId: st.serverId });
  kext = { installed: !!(h && h.ok), hello: h, status: st };
  if (!h || !h.ok) return;
  const pc = typeof myMachine === 'function' ? myMachine() : '';
  const known = !!(h.browserId && st.browsers.some(b => b.id === h.browserId));
  const mine = known && st.browsers.find(b => b.id === h.browserId);
  if (force || !h.paired || !h.sameUrl || !known || (mine && !mine.connected && !h.connected)) {
    const p = await api('/api/ext/pair', { pc, browserId: known ? h.browserId : '' }).catch(() => null);
    if (p && p.key) {
      const r = await kextMsg({ op: 'pair', key: p.key, serverId: p.serverId, pc });
      if (r && r.ok) toast('Chrome relié à KloniDesk : les sessions peuvent le piloter');
      else toast('Liaison de l’extension impossible : ' + ((r && r.error) || 'pas de réponse'));
    }
  } else {
    kextMsg({ op: 'kick' }); // page ouverte = cookie Cloudflare frais : l'extension retente tout de suite si elle etait coupee
    if (pc && h.pc !== pc) kextMsg({ op: 'pc', pc });
  }
}
setTimeout(() => kextLink(false), 2500);
setInterval(() => { if (!document.hidden) kextMsg({ op: 'kick' }); }, 5 * 60000);
{ const ms = document.getElementById('machsel'); if (ms) ms.addEventListener('change', () => { if (ms.value) kextMsg({ op: 'pc', pc: ms.value }); }); }

// Parametres : etat + choix du navigateur des sessions (auto | KloniDesk | Claude in Chrome)
async function kextPaint() {
  const small = $('#extstate'), box = $('#setchrome'); if (!small || !box) return;
  let st = null; try { st = await api('/api/ext/status'); } catch (e) { small.textContent = 'Serveur injoignable'; return; }
  const h = await kextMsg({ op: 'hello', serverId: st.serverId });
  const live = st.browsers.filter(b => b.connected).map(b => b.pc || 'Chrome');
  small.textContent = !h ? 'Extension pas installée dans ce Chrome (chrome://extensions → Mode développeur → Charger l’extension non empaquetée → dossier C:\\dev\\EXTENSIONS\\klonidesk-chrome)'
    : (live.length ? 'Relié : ' + live.join(', ') : 'Installée, en cours de liaison…') + (st.on ? ' · les nouvelles sessions l’utilisent' : ' · les sessions utilisent encore Claude in Chrome');
  optsSet(box, st.engine || 'auto', async v => { const r = await api('/api/ext/engine', { engine: v }).catch(() => null); if (r && r.ok) { toast(v === 'claude' ? 'Claude in Chrome pour les prochaines sessions' : 'Extension KloniDesk pour les prochaines sessions'); kextPaint(); } });
  if (h && !live.length) kextLink(true).then(() => setTimeout(kextPaint, 1500));
}
{ const s = document.getElementById('settings'); if (s) new MutationObserver(() => { if (s.classList.contains('on')) kextPaint(); }).observe(s, { attributes: true, attributeFilter: ['class'] }); }
