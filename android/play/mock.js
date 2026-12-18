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
const sse = (res) => res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
const json = (res, o) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
http.createServer((q, res) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/api/list') { sse(res); res.write('data: ' + JSON.stringify(LIST) + '\n\n'); const t = setInterval(() => res.write(': ping\n\n'), 15000); q.on('close', () => clearInterval(t)); return; }
  if (u.pathname === '/api/app/events') { sse(res); for (const it of CHAT) res.write('data: ' + JSON.stringify(it) + '\n\n'); const t = setInterval(() => res.write(': ping\n\n'), 15000); q.on('close', () => clearInterval(t)); return; }
  if (u.pathname === '/api/settings') return json(res, { quick: [{ label: 'continue', text: 'continue' }, { label: 'alors ?', text: 'alors?' }, { label: '/oucaenest', text: '/oucaenest' }, { label: '/goafond', text: '/goafond' }, { label: '/ameliore', text: '/ameliore' }] });
  if (u.pathname === '/api/accounts') return json(res, { codex: { available: true, active: 'codex', list: [{ alias: 'codex', kind: 'main', plan: 'prolite', h5: null, d7: { pct: 69, resetsAt: Math.floor(now / 1000) + 4 * 86400 } }] }, active: 'principal', list: [
    { alias: 'principal', kind: 'main', email: 'demo@example.com', at: now - 60e3, sub: { plan: 'claude_max', status: 'active', renewAt: now + 14 * 86400e3 }, grants: [{ id: 'g1', label: 'One full limit reset (demo)', left: 1, endsAt: new Date(now + 18 * 86400e3).toISOString(), usable: true, clears: ['five_hour', 'seven_day'], why: '', fable: false }], h5: { pct: 42, resetsAt: new Date(now + 2.5 * 3600e3).toISOString() }, d7: { pct: 61, resetsAt: new Date(now + 3 * 86400e3).toISOString() } },
    { alias: 'second', kind: 'login', email: 'second@example.com', at: now - 5 * 60e3, sub: { plan: 'claude_pro', status: 'active', renewAt: now + 3 * 86400e3 }, grants: [], h5: { pct: 8, resetsAt: new Date(now + 4 * 3600e3).toISOString() }, d7: { pct: 93, resetsAt: new Date(now + 86400e3).toISOString() } }] });
  if (u.pathname === '/api/mails') {
    const labels = [{ id: 'traiting', name: 'traiting', sys: false }, { id: 'factures', name: 'factures', sys: false }, { id: 'INBOX', name: 'Boîte de réception', sys: true }];
    // 23/11 : ecran Mails v2 (non lus, repondu, participants, plusieurs jours)
    return json(res, { label: 'traiting', labelName: 'traiting', sys: false, labels, more: true, account: 'demo@example.com', mails: [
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
  if (u.pathname === '/api/meta') return json(res, { models: [{ key: 'fable', name: 'Fable 5.2', id: 'claude-fable-5-2' }, { key: 'opus', name: 'Opus 5.5', id: 'claude-opus-5-5' }, { key: 'sonnet', name: 'Sonnet 5.5', id: 'claude-sonnet-5-5' }, { key: 'haiku', name: 'Haiku 5.5', id: 'claude-haiku-5-5' }], codex: true, presets: [{ id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'opus-icall', name: 'Opus · ICALL' }] });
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
}).listen(8787, () => console.log('mock 8787'));
