// Pilotage de l'appli Android a distance (12/12/2026, l’auteur : « tu pourras passer les ecrans et cliquer pour tester ? c super ! »).
// L'appli (RemoteCtl.kt) n'ecoute QUE si l'utilisateur l'a autorise (duree limitee, bandeau rouge, « Arrêter ») et seulement au premier plan :
// elle attend ici ses ordres (remote-next, attente longue) et renvoie le resultat (remote-result). Elle ne voit et ne touche que KloniDesk.
// Cote session (jeton du serveur, jamais un appareil) : remote-list, remote-ask (demande d'autorisation par notification), remote-cmd + remote-wait.
// Outil : tools/appli-pilote.sh (« shot », « tap x y », « swipe », « back », « text », « page n »).
const remQ = new Map();      // appareil -> ordres en attente
const remWait = new Map();   // appareil -> reveil de l'attente longue
const remRes = new Map();    // id d'ordre -> { at, res } (resultat recu)
const remResWait = new Map(); // id d'ordre -> reveils de remote-wait
const remSeen = new Map();   // appareil -> derniere attente (= pilotage autorise et appli ouverte)
const REM_DIR = path.join(DATA_DIR, 'pilotage');
const REM_TYPES = new Set(['shot', 'tap', 'swipe', 'back', 'text', 'page']);

function remWake(m, k, v) { const f = m.get(k); if (f) { m.delete(k); for (const g of [].concat(f)) try { g(v); } catch (e) { /* rien */ } } }

async function remoteRoute(req, res, u, appDev) {
  const p = u.pathname;
  if (appDev) { // --- cote appli ---
    if (p === '/api/app/remote-next' && req.method === 'GET') {
      remSeen.set(appDev.id, Date.now());
      const q = remQ.get(appDev.id) || [];
      // 13/12 : 12 s (sous la coupure reseau ~20 s de la tablette) ; si un nouveau poll arrive, l'ancien est reveille sans voler d'ordre
      let superseded = false;
      if (!q.length) await new Promise(ok => {
        let done = false;
        const fin = (sup) => { if (done) return; done = true; if (sup === 'sup') superseded = true; clearTimeout(t); if (remWait.get(appDev.id) === fin) remWait.delete(appDev.id); ok(); };
        const prev = remWait.get(appDev.id);
        if (prev) try { prev('sup'); } catch (e) { /* rien */ }
        const t = setTimeout(() => fin(), 12000);
        remWait.set(appDev.id, fin);
        req.on('close', () => fin('sup'));
      });
      remSeen.set(appDev.id, Date.now());
      if (superseded || res.writableEnded || res.destroyed) { if (!res.writableEnded && !res.destroyed) json(res, 200, {}); return true; }
      const c = (remQ.get(appDev.id) || []).shift();
      if (res.writableEnded || res.destroyed) { if (c) (remQ.get(appDev.id) || []).unshift(c); return true; }
      json(res, 200, c || {}); return true;
    }
    if (p === '/api/app/remote-result' && req.method === 'POST') {
      remSeen.set(appDev.id, Date.now());
      let b = {}; try { b = await readBody(req); } catch (e) { return json(res, 400, { error: 'corps invalide' }), true; }
      const id = String(b.id || ''); if (!/^r[0-9a-z]{6,20}$/.test(id)) return json(res, 400, { error: 'id' }), true;
      const r = { ok: !!b.ok, error: b.error ? String(b.error).slice(0, 300) : undefined, w: b.w, h: b.h, dev: appDev.name };
      if (b.png) { fs.mkdirSync(REM_DIR, { recursive: true }); const f = path.join(REM_DIR, id + '.png'); fs.writeFileSync(f, Buffer.from(String(b.png), 'base64')); r.file = f; remClean(); }
      remRes.set(id, { at: Date.now(), res: r }); remWake(remResWait, id, r);
      json(res, 200, { ok: true }); return true;
    }
    if (p === '/api/app/remote-off' && req.method === 'POST') { remSeen.delete(appDev.id); remQ.delete(appDev.id); log('pilotage arrete par', appDev.name); json(res, 200, { ok: true }); return true; }
    return false;
  }
  // --- cote session (jeton du serveur) ---
  if (p === '/api/app/remote-list') {
    json(res, 200, appDevices.map(d => ({ id: d.id, name: d.name, seen: d.seen, fcm: !!d.fcm, pilotage: Date.now() - (remSeen.get(d.id) || 0) < 40000 }))); return true;
  }
  let b = {}; if (req.method === 'POST') { try { b = await readBody(req); } catch (e) { /* vide */ } }
  if (p === '/api/app/remote-ask' && req.method === 'POST') {
    const d = appDevices.find(x => x.id === b.dev); if (!d || !d.fcm) return json(res, 404, { error: 'appareil inconnu ou sans notifications' }), true;
    const n = await fcmSend({ kind: 'remote', minutes: String(Math.max(1, Math.min(120, Number(b.minutes) || 30))), why: String(b.why || '').slice(0, 200), tag: 'kloni-remote', only: d.id });
    log('pilotage demande a', d.name, b.why || ''); json(res, 200, { ok: n > 0, sent: n }); return true;
  }
  if (p === '/api/app/remote-cmd' && req.method === 'POST') {
    const d = appDevices.find(x => x.id === b.dev); if (!d) return json(res, 404, { error: 'appareil inconnu' }), true;
    if (!REM_TYPES.has(b.type)) return json(res, 400, { error: 'ordre inconnu' }), true;
    if (Date.now() - (remSeen.get(d.id) || 0) > 40000) return json(res, 409, { error: 'pilotage non autorise ou appli fermee sur ' + d.name + ' (remote-ask)' }), true;
    const id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const c = { id, type: b.type }; for (const k of ['x', 'y', 'x2', 'y2', 'ms', 'n']) if (b[k] != null && isFinite(Number(b[k]))) c[k] = Number(b[k]); if (b.text != null) c.text = String(b.text).slice(0, 500);
    if (!remQ.has(d.id)) remQ.set(d.id, []); remQ.get(d.id).push(c); remWake(remWait, d.id);
    json(res, 200, { ok: true, id }); return true;
  }
  if (p === '/api/app/remote-wait') {
    const id = u.searchParams.get('id') || '';
    const done = remRes.get(id); if (done) return json(res, 200, done.res), true;
    const r = await new Promise(ok => { const t = setTimeout(() => ok(null), 45000); const f = v => { clearTimeout(t); ok(v); }; remResWait.set(id, (remResWait.get(id) || []).concat(f)); });
    json(res, r ? 200 : 504, r || { error: 'pas de reponse de l’appli (45 s)' }); return true;
  }
  return false;
}
// captures : les 60 dernieres seulement ; resultats en memoire 10 min
function remClean() {
  try { const fl = fs.readdirSync(REM_DIR).filter(f => f.endsWith('.png')).map(f => ({ f, t: fs.statSync(path.join(REM_DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t); for (const x of fl.slice(60)) fs.unlinkSync(path.join(REM_DIR, x.f)); } catch (e) { /* rien */ }
  for (const [k, v] of remRes) if (Date.now() - v.at > 600000) remRes.delete(k);
}
