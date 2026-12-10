'use strict';
// ---------- Extension KloniDesk Chrome : liaison automatique de CE Chrome (06/12/2026) ----------
// La page parle a l'extension (externally_connectable) : si elle n'est pas encore reliee a ce KloniDesk, la page demande une cle au
// serveur (/api/ext/pair) et la lui passe. 0 saisie. Ensuite l'extension se relie seule (src/47-extension-chrome.js, extension/sw.js).
const KEXT_ID = 'dfllllblmaaialjfpidgemjfajjmihdo';
let _kextSeq = 0;
function kextBridgeMsg(m) {
  return new Promise(res => {
    const id = 'kd_' + (++_kextSeq) + '_' + Date.now();
    const onMsg = e => {
      if (e.source !== window || !e.data || e.data.__kdExtRes !== 1 || e.data.id !== id) return;
      clearTimeout(t); window.removeEventListener('message', onMsg); res(e.data.res || null);
    };
    const t = setTimeout(() => { window.removeEventListener('message', onMsg); res(null); }, 2500);
    window.addEventListener('message', onMsg);
    try { window.postMessage({ __kdExt: 1, id, msg: m }, location.origin); } catch (e) { clearTimeout(t); window.removeEventListener('message', onMsg); res(null); }
  });
}
function kextMsg(m) {
  return new Promise(res => {
    const fallback = () => kextBridgeMsg(m).then(res);
    try {
      if (!(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return fallback();
      const t = setTimeout(fallback, 1500);
      chrome.runtime.sendMessage(KEXT_ID, m, r => {
        clearTimeout(t);
        const err = chrome.runtime.lastError;
        if (!err && r) return res(r);
        fallback();
      });
    } catch (e) { fallback(); }
  });
}
let kext = { installed: false, hello: null, status: null };
// Un seul appariement a la fois : le delai de depart ET le signal « extension prete » arrivent presque ensemble, et deux cles creees
// a 200 ms d'ecart laissaient une liaison orpheline (10/12, vu au test : 2 Chrome relies pour un seul).
let kextBusy = null;
function kextLink(force) { if (kextBusy) return kextBusy; kextBusy = kextLink0(force).finally(() => { kextBusy = null; }); return kextBusy; }
async function kextLink0(force) {
  if (typeof EMBED !== 'undefined' && EMBED) return;
  let st = null; try { st = await api('/api/ext/status'); } catch (e) { return; }
  const h = await kextMsg({ op: 'hello', serverId: st.serverId });
  kext = { installed: !!(h && h.ok), hello: h, status: st };
  if (typeof syncWelcomeExt === 'function') syncWelcomeExt();
  if (!h || !h.ok) return;
  const pc = typeof myMachine === 'function' ? myMachine() : '';
  const known = !!(h.browserId && st.browsers.some(b => b.id === h.browserId));
  const mine = known && st.browsers.find(b => b.id === h.browserId);
  if (force || !h.paired || !h.sameUrl || !known || (mine && !mine.connected && !h.connected)) {
    const p = await api('/api/ext/pair', { pc, browserId: known ? h.browserId : '' }).catch(() => null);
    if (p && p.key) {
      const r = await kextMsg({ op: 'pair', key: p.key, serverId: p.serverId, pc });
      if (r && r.ok) toast('Chrome relié à KloniDesk : les sessions peuvent le piloter');
      else if (r && r.pending) toast('Chrome demande ton accord : clique « Autoriser » dans la notification (une seule fois pour ce serveur)');
      else toast('Liaison de l’extension impossible : ' + ((r && r.error) || 'pas de réponse'));
    }
  } else {
    kextMsg({ op: 'kick' }); // page ouverte = cookie Cloudflare frais : l'extension retente tout de suite si elle etait coupee
    if (pc && h.pc !== pc) kextMsg({ op: 'pc', pc });
  }
}
setTimeout(() => kextLink(false), 2500);
window.addEventListener('message', e => { if (e.source === window && e.data && e.data.__kdExtReady === 1) kextLink(false); });
setInterval(() => { if (!document.hidden) kextMsg({ op: 'kick' }); }, 5 * 60000);
{ const ms = document.getElementById('machsel'); if (ms) ms.addEventListener('change', () => { if (ms.value) kextMsg({ op: 'pc', pc: ms.value }); }); }

// Parametres : etat + choix du navigateur des sessions (auto | KloniDesk | Claude in Chrome)
async function kextPaint() {
  const small = $('#extstate'), box = $('#setchrome'); if (!small || !box) return;
  let st = null; try { st = await api('/api/ext/status'); } catch (e) { small.textContent = 'Serveur injoignable'; return; }
  const h = await kextMsg({ op: 'hello', serverId: st.serverId });
  const live = st.browsers.filter(b => b.connected).map(b => b.pc || 'Chrome');
  small.textContent = !h ? 'Extension pas installée dans ce Chrome (chrome://extensions → Mode développeur → Charger l’extension non empaquetée → %LOCALAPPDATA%\\KloniDesk\\app\\extension)'
    : (live.length ? 'Relié : ' + live.join(', ') : 'Installée, en cours de liaison…') + (st.on ? ' · les nouvelles sessions l’utilisent' : ' · les sessions utilisent encore Claude in Chrome');
  optsSet(box, st.engine || 'auto', async v => { const r = await api('/api/ext/engine', { engine: v }).catch(() => null); if (r && r.ok) { toast(v === 'claude' ? 'Claude in Chrome pour les prochaines sessions' : 'Extension KloniDesk pour les prochaines sessions'); kextPaint(); } });
  if (h && !live.length) kextLink(true).then(() => setTimeout(kextPaint, 1500));
}
{ const s = document.getElementById('settings'); if (s) new MutationObserver(() => { if (s.classList.contains('on')) kextPaint(); }).observe(s, { attributes: true, attributeFilter: ['class'] }); }

// ---------- Pastille 🌐 de la session (07/12) : quel Chrome elle pilote, apercu en direct, bouton « Montrer » ----------
// Les onglets des sessions sont en arriere-plan dans la fenetre de l'utilisateur : la pastille dit ou en est la session sans y aller.
(() => {
  const st = document.createElement('style');
  st.textContent = '#extchip{margin-left:8px;font-size:12px;padding:2px 9px;border-radius:999px;white-space:nowrap}#extchip.login{background:#c98a1b;color:#fff;border-color:#c98a1b}'
    + '#extpop{position:fixed;z-index:60;width:min(460px,92vw);background:var(--card,#fff);color:inherit;border:1px solid var(--line,#ddd);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.22);padding:10px}'
    + '#extpop img{display:block;width:100%;min-height:120px;border-radius:8px;background:#0001;object-fit:contain}#extpop .t{font-weight:600;margin:8px 0 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '#extpop .u{font-size:11.5px;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr;text-align:left}#extpop .b{display:flex;gap:8px;margin-top:9px}#extpop .b button{flex:1}'
    + '#extpop .n{white-space:pre-wrap;font-size:12px;line-height:1.45;max-height:170px;overflow:auto;margin-top:8px;padding:7px 9px;border-radius:8px;background:#0000000a}#extpop .n:empty{display:none}'
    + '.row.extblk textarea{display:block;width:100%;margin-top:6px;font:12px/1.45 ui-monospace,Consolas,monospace;resize:vertical}';
  document.head.appendChild(st);
  let chip = null, pop = null;
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l’instant' : 'il y a ' + m + ' min'; };
  function closePop() { if (pop) { pop.remove(); pop = null; } }
  function openPop() {
    const s = sessions.find(x => x.id === cur); if (!s || !s.ext) return;
    closePop();
    pop = document.createElement('div'); pop.id = 'extpop';
    const r = chip.getBoundingClientRect(); pop.style.top = (r.bottom + 6) + 'px'; pop.style.left = Math.max(8, Math.min(innerWidth - 470, r.left - 40)) + 'px';
    const img = document.createElement('img'); img.alt = 'Aperçu de la page';
    const load = () => { img.src = '/api/ext/shot?id=' + encodeURIComponent(s.id) + '&t=' + encodeURIComponent(TOKEN) + '&_=' + Date.now(); };
    img.onerror = () => { img.alt = 'Aperçu impossible (Chrome fermé ?)'; };
    const t = document.createElement('div'); t.className = 't'; t.textContent = s.ext.title || 'Page';
    const u = document.createElement('div'); u.className = 'u'; u.textContent = s.ext.url;
    const b = document.createElement('div'); b.className = 'b';
    const show = document.createElement('button'); show.className = 'tbtn'; show.textContent = 'Montrer dans Chrome (' + (s.ext.pc || '?') + ')';
    show.onclick = async () => { const r2 = await api('/api/ext/show', { id: s.id }).catch(e => ({ error: e.message })); toast(r2 && r2.ok ? 'Onglet affiché dans ton Chrome' : 'Impossible : ' + ((r2 && r2.error) || '?')); };
    const re = document.createElement('button'); re.className = 'tbtn'; re.textContent = 'Actualiser'; re.onclick = load;
    const nt = document.createElement('div'); nt.className = 'n';
    api('/api/ext/sitenotes?site=' + encodeURIComponent(s.ext.url)).then(r => { if (r && r.text) { nt.textContent = '📒 Notes sur ' + r.site + ' :\n' + r.text; } }).catch(() => {});
    b.append(show, re); pop.append(img, t, u, nt, b); document.body.appendChild(pop); load();
  }
  document.addEventListener('mousedown', e => { if (pop && !pop.contains(e.target) && e.target !== chip) closePop(); });
  function paint() {
    const box = document.querySelector('#sessL .ttlbox'); if (!box) return;
    const s = typeof sessions !== 'undefined' && cur ? sessions.find(x => x.id === cur) : null;
    const e = s && s.ext;
    if (!e) { if (chip) { chip.remove(); chip = null; } closePop(); return; }
    if (!chip) { chip = document.createElement('button'); chip.id = 'extchip'; chip.className = 'tbtn'; chip.type = 'button'; chip.onclick = () => pop ? closePop() : openPop(); box.after(chip); }
    chip.textContent = (e.login ? '🔐 ' : '🌐 ') + (e.pc || 'Chrome');
    chip.classList.toggle('login', !!e.login);
    chip.title = (e.login ? 'Connexion à faire sur ' + e.login + ' — ' : '') + (e.title || e.url) + ' · ' + ago(e.at) + ' · clic = aperçu et Montrer';
  }
  setInterval(paint, 1500);
})();

// Parametres : sites interdits aux sessions
async function kextBlockedPaint() {
  const ta = document.getElementById('extblk'); if (!ta) return;
  try { const r = await api('/api/ext/blocked'); ta.value = (r.list || []).join('\n'); document.getElementById('extblkstate').textContent = (r.list || []).length + ' site(s) interdit(s)' + (r.custom ? '' : ' (liste de départ)') + ' : aucune session ne peut y agir dans ton Chrome.'; } catch (e) { /* serveur absent */ }
}
{ const sv = document.getElementById('extblksave'); if (sv) sv.onclick = async () => { const r = await api('/api/ext/blocked', { text: document.getElementById('extblk').value }).catch(() => null); if (r && r.list) { toast(r.list.length + ' site(s) interdit(s) enregistré(s)'); kextBlockedPaint(); } }; }
{ const rs = document.getElementById('extblkreset'); if (rs) rs.onclick = async () => { const r = await api('/api/ext/blocked', { reset: true }).catch(() => null); if (r && r.list) { toast('Liste de départ remise (' + r.list.length + ' sites)'); kextBlockedPaint(); } }; }
{ const s = document.getElementById('settings'); if (s) new MutationObserver(() => { if (s.classList.contains('on')) kextBlockedPaint(); }).observe(s, { attributes: true, attributeFilter: ['class'] }); }
