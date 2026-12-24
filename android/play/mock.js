// Faux serveur KloniDesk pour les CAPTURES de l'appli (donnees fictives, aucun vrai nom ni secret).
// node play/mock.js  (port 8787) ; l'appli debug compilee avec -PserverUrl=http://10.0.2.2:8787
'use strict';
const http = require('http');
const now = Date.now();
const S = (id, title, status, extra = {}) => Object.assign({ id, title, status, cwd: '/home/demo/dev/ICALL', model: 'opus', unread: false, later: false, canClose: false, queue: [], cost: 0.42, created: now - 3600e3, idleSince: status === 'idle' ? now - 7 * 60e3 : 0 }, extra);
const LIST = [
  S('s1', 'Corriger le menu vocal du repondeur', 'waiting', { unread: true }),
  S('s2', 'Appli Android : ecran des reglages', 'working', { queue: ['et ajoute aussi le mode sombre'] }),
  S('s3', 'Rapport mensuel des appels', 'idle', { canClose: true, cwd: '/home/demo/dev/SOFTWARES' }),
  S('s4', 'Nettoyage des journaux du serveur', 'idle', { model: 'sonnet', idleSince: now - 3 * 3600e3 }),
  S('s5', 'Idee : traduction des messages', 'stopped', { later: true }),
  // 23/12 : travaux de fond de l'onglet « Chantiers » (drapeau `chantier` du serveur), jamais dans « En cours »
  // 24/12 : session Google (Gemini par `agy`), la seule que l'utilisateur a quand son abonnement Claude est fini
  S('gg1', 'Devis du site vitrine', 'idle', { engine: 'codex', agy: true, model: 'gemini-4-neon-high', account: 'gmail-a' }),
  S('gg2', 'Longue discussion de cuisine', 'idle', { engine: 'codex', agy: true, model: 'gemini-4-neon-high', account: 'gmail-a', later: true }),
  S('g2', 'GA02 Annonces en anglais', 'idle', { chantier: '02', canClose: true }),
  S('g7', 'GA07 Tarifs des appels', 'idle', { chantier: '07' }),
  S('g9', 'GA09 Export des factures', 'working', { chantier: '09', created: now - 95 * 60e3 }),
];
const tool = (id, name, sum, out) => [{ k: 'tool', id, name, sum }, { k: 'tres', id, err: false, out: out || 'ok', more: false }];
const CHAT = [
  { k: 'reset', info: LIST[0] },
  { k: 'user', text: 'Le menu 4 du repondeur ne repond plus quand on appuie sur etoile, tu peux regarder ?', nimg: 0 },
  { k: 'ai', key: 'a1', text: "Je regarde le code du menu 4 et les journaux d'hier." },
  ...tool('t1', 'Grep', 'touche etoile — AGI/VMAIL/menus', '3 fichiers'),
  ...tool('t2', 'Read', 'AGI/VMAIL/menu4.php'),
  ...tool('t3', 'Bash', 'Journaux du noeud — tail -200 asterisk.log', '...'),
  { k: 'ai', key: 'a2', text: "**Trouve.** La touche `*` est lue avant la fin de l'annonce, donc elle est perdue.\n\nCorrection proposee :\n- lire la touche **pendant** l'annonce\n- garder le meme delai de 5 s\n\n```php\n$key = $agi->stream_file('menu4', '*0123456789');\n```" },
  // 24/11 : images et fichiers dans la conversation (vignette d'un outil, image et PDF cites)
  { k: 'tool', id: 't4', name: 'Read', sum: '/home/demo/captures/menu4.png', imgs: ['/home/demo/captures/menu4.png'] }, { k: 'tres', id: 't4', err: false, out: '[image]', more: false },
  { k: 'ai', key: 'a3', text: "Capture de l'ecran : `/home/demo/captures/ecran.jpg`\nRapport complet : /home/demo/rapports/menu4.pdf" },
  { k: 'tool', id: 'ag1', name: 'Agent', sum: 'Explorer les journaux du noeud 2' },
  { k: 'sub', parent: 'ag1', text: 'Bash — grep -c etoile asterisk.log' },
  { k: 'sub', parent: 'ag1', text: 'Read — AGI/VMAIL/menu4.php' },
  { k: 'sub', parent: 'ag1', text: '3 appels touches trouves hier entre 14 h et 15 h' },
  { k: 'perm', reqId: 'r1', tool: 'AskUserQuestion', title: '', desc: '', body: '', always: false, questions: [{ question: 'Je deploie la correction sur les deux serveurs maintenant ?', multi: false, options: [{ label: 'Oui, deploie', description: 'Les deux noeuds, avec verification' }, { label: 'Seulement le serveur de test', description: '' }, { label: 'Attends', description: '' }] }] },
  { k: 'replay_end', status: 'waiting' },
];
const GG_TS = [now - 40 * 60e3 + 123, now - 12 * 60e3 + 45];
const GG = [{ k: 'user', text: 'Prepare un devis pour trois pages', nimg: 0, ts: GG_TS[0] }, { k: 'ai', key: 'g1', text: 'Devis pret : 3 pages, 1 200 euros.' }, { k: 'user', text: 'Ajoute une page contact', nimg: 0, ts: GG_TS[1] }, { k: 'ai', key: 'g2', text: 'Page contact ajoutee, total 1 450 euros.' }];
// 60 messages, les mots cherches seulement au 9e (et dans une commande de la fin, qui ne doit pas attirer)
const LONG = Array.from({ length: 60 }, (_, i) => i % 2 ? { k: 'ai', key: 'L' + i, text: 'Reponse ' + i + (i === 9 ? ' : ajoute le Cérfeuil frais a la fin, hors du feu.' : ' : remue doucement pendant dix minutes, puis goute et rectifie.') } : { k: 'user', text: 'Question ' + i, nimg: 0, ts: now - (60 - i) * 60e3 });
LONG.push({ k: 'tool', id: 'Lt', name: 'Bash', sum: 'grep cerfeuil frais recettes.txt' });
const sse = (res, gz) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', ...(gz ? { 'X-Kloni-Gz': '1' } : {}) });
  if (!gz) return;
  // comme le vrai serveur (appEvents) : sans cela l'essai ne voyait pas un lecteur qui garde la fin du flux (1.57.1)
  const zlib = require('zlib'), z = zlib.createGzip({ level: 6 }), write = res.write.bind(res), end = res.end.bind(res);
  z.on('data', c => write(c)); z.on('end', () => end()); z.on('error', () => {});
  res.write = t => { z.write(t); z.flush(zlib.constants.Z_SYNC_FLUSH); return true; }; res.end = () => { z.end(); return res; };
};
const json = (res, o) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
// ---- Partie VIVANTE (essai.py, 22/12) : les gestes de l'appli changent vraiment l'etat, tout est note, et le reseau se coupe a la demande ----
//  GET /ctl/mode?m=ok|down|e500|slow|trou   down = coupe net toutes les connexions ; slow = 6 s par reponse
//      trou = tunnel, ascenseur : rien n'est coupe, le serveur recoit et execute, mais plus rien ne revient (ni reponse ni battement)
//  GET /ctl/cmd                        une commande a autoriser arrive ; journal.flux = flux ouverts par l'appli en ce moment
//  GET /ctl/journal                    { posts: [{ t, path, body, dup }], gets: { chemin: nombre } } ; /ctl/reset = journal vide
const live = { mode: 'ok', aiMode: 'ok', posts: [], gets: {}, idem: new Map(), order: [], pins: [], moved: new Set(), grants: null, cmd: null, extra: {}, nNew: 0, voice: new Map() };
const lists = new Set(), pends = new Set(), feeds = new Map(), socks = new Set();
const push = (set, o) => { for (const r of set || []) try { r.write('data: ' + JSON.stringify(o) + '\n\n'); } catch (e) { /* parti */ } };
const pushList = () => push(lists, LIST);
const DEV = [
  { id: 'd1', subject: 'Devis pour le site vitrine', from: 'Client Exemple', who: 'Client Exemple', date: now - 30 * 60e3, n: 1, unread: true, snippet: 'Bonjour, pouvez-vous me faire un devis ?' },
  { id: 'd2', subject: 'Rapport de panne du formulaire', from: 'Agence Demo', who: 'Agence Demo', date: now - 2 * 3600e3, n: 2, snippet: 'Le formulaire de contact ne repond plus.' },
  { id: 'd3', subject: 'Question sur la facture', from: 'Societe Test', who: 'Societe Test', date: now - 6 * 3600e3, n: 1, snippet: 'Je ne retrouve pas la facture de novembre.' }];
const srv = (group, name, role, o = {}) => Object.assign({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), group, name, role, ok: true, level: 'ok', why: '', cpuPct: 12, cores: 4, ramPct: 41, ramTxt: '3,3 / 8 Go', diskPct: 58, diskTxt: '43 Go / 75 Go', tempC: null, calls: 0, callsIn: 0, callsOut: 0, uptime: '23 j 18 h', containers: 3, latencyMs: 40, note: '3 conteneurs' }, o);
const FLEET = [
  srv('prod', 'TEL1', 'Appels et fax', { calls: 62, callsIn: 40, callsOut: 22, cpuPct: 62 }), srv('prod', 'TEL2', 'Appels et fax', { calls: 115, callsIn: 80, callsOut: 35, cpuPct: 100, level: 'warn', why: 'Processeur à fond (100 %)' }),
  srv('prod', 'Site et API', 'Sites, API et tâches automatiques'), srv('prod', 'Base de données', 'MySQL principale', { ramPct: 77, ramTxt: '12,0 / 16 Go', note: '387 connexions · répond en 70 ms', containers: 0 }),
  srv('prod', 'Fichiers', 'Ancien serveur de fichiers', { cpuPct: null, ramPct: null, diskPct: null, note: 'Répond en 268 ms', uptime: '', containers: 0, cores: 0 }),
  srv('home', 'Ordinateur principal', 'KloniDesk', { local: true, tempC: 71, ramPct: 68, ramTxt: '11 / 16 Go' }), srv('home', 'Atelier', 'Fabrication des applis'),
  srv('home', 'Secours', 'Éteint volontairement', { ok: false, level: 'off', note: 'En veille', cpuPct: null, ramPct: null, diskPct: null, uptime: '', containers: 0 }),
  srv('clients', 'Client Exemple · portail', 'Site et base'), srv('clients', 'Client Exemple · téléphone', 'Standard', { diskPct: 93, diskTxt: '35 Go / 37 Go', level: 'err', why: 'Disque presque plein (93 %)' }),
  srv('clients', 'Société Test', 'Site web', { ok: false, level: 'err', note: 'Ne répond pas', cpuPct: null, ramPct: null, diskPct: null, uptime: '', containers: 0 })];
function act(p, b) { // un geste recu = un effet
  const s = LIST.find(x => x.id === b.id);
  if (p === '/api/send') {
    const it = [{ k: 'user', text: b.text, nimg: 0, ts: Date.now() }, { k: 'ai', key: 'r' + Date.now(), text: 'Bien reçu : ' + b.text }];
    (live.extra[b.id] = live.extra[b.id] || []).push(...it); for (const i of it) push(feeds.get(b.id), i); return { ok: true };
  }
  if (p === '/api/mail/label' || p === '/api/mail/move') { live.moved.add((b.account || '') + '|' + (b.label || b.from) + '|' + b.id); if (b.done === false) live.moved.delete((b.account || '') + '|' + b.label + '|' + b.id); return { ok: true }; }
  if (p === '/api/order') { live.order = b.order || []; live.pins = b.pins || []; return { ok: true }; }
  if (p === '/api/close') { const i = LIST.indexOf(s); if (i >= 0) LIST.splice(i, 1); pushList(); return { ok: true }; }
  if (p === '/api/nap' && s) { Object.assign(s, { status: 'stopped', napped: true }); pushList(); return { ok: true }; }
  if (p === '/api/later' && s) { s.later = !!b.on; pushList(); return { ok: true }; }
  if (p === '/api/rename' && s) { s.title = b.title; pushList(); return { ok: true }; }
  if (p === '/api/new' && b.forkOf) { // « repartir d'ici » : comme le vrai serveur, le message se retrouve par son heure EXACTE
    const o = LIST.find(x => x.id === b.forkOf), i = GG.findIndex(x => x.ts && new Date(x.ts).toISOString() === b.before); if (!o || i < 0) return { error: 'Ce message n’est plus dans le journal de la session.' };
    const id = 'n' + (++live.nNew); LIST.unshift(Object.assign({}, o, { id, title: o.title + ' (reprise)' })); live.extra[id] = GG.slice(0, i); pushList(); return { ok: true, id };
  }
  if (p === '/api/continue-here' && s) { Object.assign(s, { engine: 'codex', agy: b.engine === 'agy', model: b.model, account: b.account }); pushList(); return { ok: true, id: s.id }; }
  if (p === '/api/cmdok/answer') { live.cmd = null; push(pends, { cmd: [] }); return { ok: true }; }
  if (p === '/api/new') { const id = 'n' + (++live.nNew); LIST.unshift(S(id, 'Nouvelle session', 'idle')); pushList(); return { ok: true, id }; }
  if (p === '/api/mail/ai') {
    if (live.aiMode === 'ghost') return { ok: true, id: 'ghost' + (++live.nNew) }; // temoin negatif : session inexistante
    const id = 'n' + (++live.nNew);
    if (live.aiMode === 'empty') { LIST.unshift(S(id, 'Session vide', 'idle', { empty: true })); pushList(); return { ok: true, id }; }
    LIST.unshift(S(id, 'Mail confié à l’IA', 'working'));
    live.extra[id] = [{ k: 'user', text: 'Mail ' + (b.id || ''), nimg: 0, ts: Date.now() }];
    pushList(); return { ok: true, id };
  }
  if (p === '/api/mem/kill') return { ok: true, pid: b.pid, mb: 420, name: 'chromium' };
  if (p === '/api/mem/tmp') return { ok: true, dirs: [], freedMB: 0 };
  if (p === '/api/account' && b.op === 'reset') { live.grants = []; return { ok: true }; }
  if (p === '/api/app/pair-claim') return { token: 'demo-token-demo-token-demo-token-demo-token-0', server: 'Essai' };
  if (p === '/api/upload-chunk') return b.last ? { ok: true, path: '/tmp/essai/' + b.name } : { ok: true };
  if (p === '/api/voice/file') return { ok: true, text: 'phrase dictée sans réseau' };
  if (p === '/api/voice/start') { const vid = 'v' + Date.now(); live.voice.set(vid, new Set()); return { vid }; }
  if (p === '/api/voice/stop') { push(live.voice.get(b.vid), { type: 'end', text: live.muet ? '' : 'phrase dictée en direct' }); return { ok: true }; }
  return { ok: true };
}
const jsonMails = (res, o) => json(res, Object.assign(o, { mails: o.mails.filter(m => !live.moved.has('|' + o.label + '|' + m.id) && !live.moved.has(o.account + '|' + o.label + '|' + m.id)) }));
const srvHttp = http.createServer((q, res) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname.startsWith('/ctl/')) {
    if (u.pathname === '/ctl/mode') { live.mode = u.searchParams.get('m') || 'ok'; if (live.mode !== 'trou') for (const s of socks) if (s.muet) s.destroy();
      for (const s of socks) if (s !== q.socket) { if (live.mode === 'down') s.destroy(); if (live.mode === 'trou') { s.muet = true; s.write = () => true; } } }
    if (u.pathname === '/ctl/ai') live.aiMode = u.searchParams.get('m') || 'ok';
    if (u.pathname === '/ctl/reset') { live.posts = []; live.gets = {}; live.muet = false; }
    if (u.pathname === '/ctl/muet') live.muet = true; // la dictee ne comprend rien (micro sans son), jusqu'au prochain /ctl/reset
    if (u.pathname === '/ctl/cmd') { live.cmd = { id: 'c' + Date.now(), why: 'Vider le dossier des essais', cmd: 'rm -rf ~/essais/tmp', cwd: '/', at: Date.now(), state: 'pending', stitle: 'Devis du site vitrine', danger: true }; push(pends, { cmd: [live.cmd.id] }); }
    return json(res, { mode: live.mode, aiMode: live.aiMode, posts: live.posts, gets: live.gets, pins: live.pins, sessions: LIST.map(s => s.id), flux: { pend: pends.size, liste: lists.size, fils: [...feeds].filter(([, f]) => f.size).map(([id]) => id) }, gg1: LIST.find(s => s.id === 'gg1') });
  }
  if (live.mode === 'down') return q.socket.destroy();
  if (live.mode === 'trou') { q.socket.muet = true; q.socket.write = () => true; }
  if (live.mode === 'e500') { res.writeHead(502); return res.end('Bad gateway'); }
  if (live.mode === 'slow' && !q.slowed) { q.slowed = true; return setTimeout(() => srvHttp.emit('request', q, res), 6000); }
  if (q.method === 'POST') {
    const ch = []; q.on('data', c => ch.push(c)); q.on('end', () => {
      let b = {}; try { b = JSON.parse(Buffer.concat(ch).toString()); } catch (e) { /* vide */ }
      const dup = !!(b._idem && live.idem.has(b._idem)), r = dup ? live.idem.get(b._idem) : act(u.pathname, b); if (b._idem) live.idem.set(b._idem, r);
      if (b.data) b.data = b.data.length + ' car.';
      live.posts.push({ t: Date.now(), path: u.pathname, body: b, dup }); json(res, u.pathname === '/api/settings' ? { dictEngine: live.dict = b.dictEngine || live.dict || 'claude', dict: { claude: true, google: 'gmail-a' } } : r);
    }); return;
  }
  live.gets[u.pathname] = (live.gets[u.pathname] || 0) + 1;
  if (u.pathname === '/api/mem') return json(res, { pct: 32, availMB: 11100, totalMB: 16384, swapPct: 0, ioPct: 4, ioD: 0, load1: 0.9, cpuPct: 18, cpus: 4, host: 'Essai', server: true, warn: 70, hold: 85 });
  if (u.pathname === '/api/mem/procs') return json(res, { ok: true, ts: Date.now(), hasDelta: true, mem: { pct: 32, availMB: 11100, totalMB: 16384, swapPct: 0, ioPct: 4, ioD: 0, load1: 0.9, load5: 1.1, load15: 0.8, cpuPct: 18, cpus: 4, host: 'Essai', warn: 70, hold: 85 },
    ram: [{ pid: 4102, name: 'chromium', mb: 520, cpu: 12, cpuNow: 9.4, age: 420, stat: 'Sl', isD: false, ioKBps: 20, ioRKBps: 15, ioWKBps: 5, ioTotalMB: 48, session: '', sessionId: '', sessionBusy: false, args: '/usr/lib/chromium/chromium --type=renderer', start: 111, protect: false, protWhy: '' },
      { pid: 4205, name: 'agy', mb: 310, cpu: 2, cpuNow: 1.5, age: 800, stat: 'Ssl', isD: false, ioKBps: 0, ioRKBps: 0, ioWKBps: 0, ioTotalMB: 12, session: 'Corriger le menu vocal du repondeur', sessionId: 's1', sessionBusy: false, args: '/home/demo/.local/bin/agy acp', start: 222, protect: false, protWhy: '' }],
    io: [{ pid: 4102, name: 'chromium', mb: 520, cpu: 12, cpuNow: 9.4, age: 420, stat: 'Sl', isD: false, ioKBps: 20, ioRKBps: 15, ioWKBps: 5, ioTotalMB: 48, session: '', sessionId: '', sessionBusy: false, args: '/usr/lib/chromium/chromium --type=renderer', start: 111, protect: false, protWhy: '' }],
    cpu: [{ pid: 4102, name: 'chromium', mb: 520, cpu: 12, cpuNow: 9.4, age: 420, stat: 'Sl', isD: false, ioKBps: 20, ioRKBps: 15, ioWKBps: 5, ioTotalMB: 48, session: '', sessionId: '', sessionBusy: false, args: '/usr/lib/chromium/chromium --type=renderer', start: 111, protect: false, protWhy: '' }] });
  if (u.pathname === '/api/order') return json(res, { order: live.order, pins: live.pins });
  if (u.pathname === '/api/fleet') return json(res, { ok: true, at: Date.now(), summary: {}, servers: FLEET });
  if (u.pathname === '/api/app/me') return json(res, { email: 'demo@example.com', host: 'Essai', peers: [] });
  if (u.pathname === '/api/voice/events') { sse(res); const set = live.voice.get(u.searchParams.get('vid')); if (set) { set.add(res); if (!live.muet) setTimeout(() => push([res], { type: 'text', text: 'phrase dictée' }), 700); } return; }
  if (u.pathname === '/api/mail/boxes') return json(res, { boxes: [{ email: 'demo@example.com', label: 'traiting', name: 'Perso' }, { email: 'dev@example.com', label: 'INBOX', name: 'Dev' }] });
  if (u.pathname === '/api/mails' && u.searchParams.get('account') === 'dev@example.com') {
    const lab = u.searchParams.get('label') || 'INBOX';
    return json(res, { label: lab, labelName: 'Boîte de réception', sys: true, labels: [{ id: 'INBOX', name: 'Boîte de réception', sys: true }, { id: 'devis', name: 'devis', sys: false }], more: false, account: 'dev@example.com', mails: DEV.filter(m => !live.moved.has('dev@example.com|' + lab + '|' + m.id)) });
  }
  if (u.pathname === '/api/list') { sse(res); lists.add(res); q.on('close', () => lists.delete(res)); res.write('data: ' + JSON.stringify(LIST) + '\n\n'); const t = setInterval(() => res.write(': ping\n\n'), 15000); q.on('close', () => clearInterval(t)); return; }
  if (u.pathname === '/api/app/events') { const fid = u.searchParams.get('id'), info = LIST.find(x => x.id === fid); if (!info) { res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ error: 'session inconnue' })); } sse(res, u.searchParams.get('gz') === '2'); if (!feeds.has(fid)) feeds.set(fid, new Set()); feeds.get(fid).add(res); q.on('close', () => feeds.get(fid).delete(res));
    for (const it of [{ k: 'reset', info }, ...(fid === 's1' ? CHAT.slice(1, -1) : fid === 'gg1' ? GG : fid === 'gg2' ? LONG : []), ...(live.extra[fid] || []), { k: 'replay_end', status: info.status }]) res.write('data: ' + JSON.stringify(it) + '\n\n'); if (u.searchParams.get('peek') === '1') { feeds.get(fid).delete(res); return res.end(); } const t = setInterval(() => res.write(': ping\n\n'), 15000); q.on('close', () => clearInterval(t)); return; }
  if (u.pathname === '/api/search') return json(res, /cerfeuil/i.test(u.searchParams.get('q')) ? [{ id: 'x1', open: 'gg2', title: 'Longue discussion de cuisine', who: 'Google', snippet: 'ajoute le Cérfeuil frais a la fin', mtime: now - 50 * 60e3, engine: 'agy' }] : []);
  if (u.pathname === '/api/pend') { sse(res); pends.add(res); q.on('close', () => pends.delete(res)); res.write('data: ' + JSON.stringify({ pin: [], cmd: live.cmd ? [live.cmd.id] : [] }) + '\n\n'); const t = setInterval(() => res.write(': ping\n\n'), 15000); q.on('close', () => clearInterval(t)); return; }
  if (u.pathname === '/api/cmdok/pending') return json(res, { list: live.cmd ? [live.cmd] : [] });
  if (u.pathname === '/api/settings') return json(res, { dictEngine: live.dict || 'claude', dict: { claude: true, google: 'gmail-a' }, quick: [{ label: 'continue', text: 'continue' }, { label: 'alors ?', text: 'alors?' }, { label: '/oucaenest', text: '/oucaenest' }, { label: '/goafond', text: '/goafond' }, { label: '/ameliore', text: '/ameliore' }] });
  // onglet CLOK allume, comme chez l'utilisateur : la barre a donc 5 onglets quand un chantier est ouvert
  if (u.pathname === '/api/clok/sessions') { const R = (i, a) => ({ id: 'k' + i, title: 'Tri des messages ' + i, status: a ? 'running' : 'done', active: a, startedAt: Date.now() - i * 600e3, updatedAt: Date.now() - i * 300e3, durationSec: 120 }); return json(res, { enabled: true, canStop: false, active: [R(1, true), R(2, true)], recent: Array.from({ length: 20 }, (_, i) => R(i + 3, false)) }); }
  if (u.pathname === '/api/accounts') return json(res, { google: { available: true, active: 'gmail-a', list: ['gmail-a', 'gmail-b'].map((alias, i) => ({ alias, email: alias + '@example.com', on: true, gem: { h5: { pct: i ? 5 : 72, resetsAt: Math.floor(now / 1000) + 7200 }, d7: { pct: i ? 11 : 80, resetsAt: Math.floor(now / 1000) + 3 * 86400 } }, cl: { h5: { pct: 30 }, d7: { pct: 35 } } })) }, codex: { available: true, active: 'codex', list: [{ alias: 'codex', kind: 'main', plan: 'prolite', h5: null, d7: { pct: 69, resetsAt: Math.floor(now / 1000) + 4 * 86400 } }] }, active: 'principal', list: [
    { alias: 'principal', kind: 'main', email: 'demo@example.com', at: now - 60e3, sub: { plan: 'claude_max', status: 'active', renewAt: now + 14 * 86400e3 }, grants: live.grants || [{ id: 'g1', label: 'One full limit reset (demo)', left: 1, endsAt: new Date(now + 18 * 86400e3).toISOString(), usable: true, clears: ['five_hour', 'seven_day'], why: '', fable: false }], h5: { pct: 42, resetsAt: new Date(now + 2.5 * 3600e3).toISOString() }, d7: { pct: 61, resetsAt: new Date(now + 3 * 86400e3).toISOString() } },
    { alias: 'second', kind: 'login', email: 'second@example.com', at: now - 5 * 60e3, sub: { plan: 'claude_pro', status: 'active', renewAt: now + 3 * 86400e3 }, grants: [], h5: { pct: 8, resetsAt: new Date(now + 4 * 3600e3).toISOString() }, d7: { pct: 93, resetsAt: new Date(now + 86400e3).toISOString() } }] });
  if (u.pathname === '/api/mails') {
    const labels = [{ id: 'traiting', name: 'traiting', sys: false }, { id: 'factures', name: 'factures', sys: false }, { id: 'INBOX', name: 'Boîte de réception', sys: true }];
    // 23/11 : ecran Mails v2 (non lus, repondu, participants, plusieurs jours)
    return jsonMails(res, { label: 'traiting', labelName: 'traiting', sys: false, labels, more: true, account: 'demo@example.com', mails: [
      { id: 'm1', subject: 'Facture de novembre a verifier', from: 'Comptabilite Demo', who: 'Comptabilite, moi', date: now - 20 * 60e3, n: 3, unread: true, snippet: 'Bonjour, la facture du mois est jointe, pouvez-vous confirmer le montant avant vendredi ?' },
      { id: 'm2', subject: 'בקשה לעזרה עם התא הקולי', from: 'משה כהן', who: 'משה', date: now - 3 * 3600e3, n: 1, unread: true, snippet: 'שלום, אני לא מצליח לשמוע את ההודעות מהתא הקולי מאז אתמול, אפשר לבדוק?' },
      { id: 'm3', subject: 'Nouveau numero pour le client Exemple', from: 'Agent Support', who: 'Agent, moi', date: now - 5 * 3600e3, n: 5, replied: true, snippet: 'Le client demande un numero local de plus, tarif habituel.' },
      { id: 'm4', subject: 'Re: Approbation du logo', from: 'Menachem', who: 'Menachem, moi', date: now - 26 * 3600e3, n: 4, replied: true, snippet: 'Parfait, merci pour la nouvelle version.' },
      { id: 'm5', subject: 'שיחה לכל המצטרפים', from: 'אאד', who: 'ישראל, אאד', date: now - 30 * 3600e3, n: 2, snippet: 'אפשר להוסיף הודעה למצטרפים החדשים?' },
      { id: 'm6', subject: 'URGENT - Unable to add a new payment card', from: 'Akash Muni', who: 'Telnyx, Akash', date: now - 4 * 86400e3, n: 3, snippet: 'We are looking into this with our billing team.' },
      { id: 'm7', subject: 'Rendez-vous de jeudi', from: 'Cabinet Demo', who: 'Cabinet', date: now - 12 * 86400e3, n: 1, snippet: 'Nous confirmons le rendez-vous de jeudi a 10 h.' }] });
  }
  if (u.pathname === '/api/mail') return json(res, { id: 'm1', subject: 'Facture de novembre a verifier', messages: [
    { from: 'Comptabilite Demo', email: 'compta@example.com', ts: now - 3 * 3600e3, date: '', body: 'Bonjour,\n\nLa facture du mois est jointe.' },
    { from: 'l’utilisateur', email: 'demo@example.com', me: true, to: 'Comptabilite Demo <compta@example.com>', ts: now - 2 * 3600e3, date: '', body: 'Merci, je regarde. Le detail est ici : https://example.com/factures/novembre' },
    { from: 'Comptabilite Demo', email: 'compta@example.com', ts: now - 20 * 60e3, date: '', body: 'Bonjour,\n\nPouvez-vous confirmer le montant avant vendredi ? Le detail est en piece jointe.\n\nCordialement' }] });
  if (u.pathname === '/api/app/update') return json(res, { possible: true, latest: { code: 99, name: '1.14.0' }, available: true, running: false, ok: null, step: '' });
  if (u.pathname === '/api/taches') return json(res, { ok: true, now: Date.now(), tasks: [
    { id: 't1', title: 'Alibaba : reponses des vendeurs', when: Date.now() + 5 * 3600e3, model: 'opus', repeat: '', state: 'attente', live: '', sessionId: '', last: '', prompt: 'Ouvre la messagerie Alibaba sur SUPERCHROME, releve les reponses arrivees depuis hier et relance les vendeurs muets.', error: '' },
    { id: 't2', title: 'Tour du matin : mails du label traiting', when: Date.now() - 2 * 3600e3, model: 'sonnet', repeat: 'jour', state: 'lancee', live: 'attend', sessionId: 's1', last: 'Trois fils traites, un brouillon attend ton accord avant envoi.', prompt: 'Passe en revue les mails du label traiting.', error: '' },
    { id: 't3', title: 'Verifier le certificat du site', when: Date.now() - 26 * 3600e3, model: 'fable', repeat: '', state: 'lancee', live: 'finie', sessionId: '', last: 'Certificat valable 71 jours, renouvellement automatique en place.', prompt: 'Verifie la date du certificat.', error: '' }] });
  if (u.pathname === '/api/meta') return json(res, { models: [{ key: 'fable', name: 'Fable 5.2', id: 'claude-fable-5-2' }, { key: 'opus', name: 'Opus 5.5', id: 'claude-opus-5-5' }, { key: 'sonnet', name: 'Sonnet 5.5', id: 'claude-sonnet-5-5' }, { key: 'haiku', name: 'Haiku 5.5', id: 'claude-haiku-5-5' }], codex: true, google: true, presets: [{ id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'opus-icall', name: 'Opus · ICALL' }] });
  if (u.pathname === '/api/sc/tabs') return json(res, { up: true, tabs: [{ id: 'A1B2C3D4E5', title: 'Exemple', url: 'https://example.com/' }, { id: 'F6E5D4C3B2', title: 'Documentation', url: 'https://example.org/docs' }] });
  if (u.pathname === '/api/img') { const img = require('fs').readFileSync(require('path').join(__dirname, 'sc-demo.jpg')); res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(img); }
  if (u.pathname === '/api/sc/stream') {
    const img = require('fs').readFileSync(require('path').join(__dirname, 'sc-demo.jpg'));
    res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=kloniframe' });
    const CRLF = String.fromCharCode(13, 10);
    const part = () => { res.write('--kloniframe' + CRLF + 'Content-Type: image/jpeg' + CRLF + 'Content-Length: ' + img.length + CRLF + CRLF); res.write(img); res.write(CRLF); };
    part(); const t = setInterval(part, 5000); q.on('close', () => clearInterval(t)); return;
  }
  if (u.pathname === '/api/recap') return json(res, { ou: 'But : reparer la touche etoile du menu 4. Fait : cause trouvee (touche lue trop tard). Reste : deployer et verifier par un appel.', steps: [{ etape: 'Question sur le menu 4 : cause trouvee dans la lecture de la touche' }, { etape: 'Correction proposee, deploiement en attente de ton accord' }] });
  json(res, { ok: true });
});
srvHttp.on('connection', s => { socks.add(s); s.on('error', () => {}); s.on('close', () => socks.delete(s)); });
srvHttp.listen(8787, () => console.log('mock 8787'));
