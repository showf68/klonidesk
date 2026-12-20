'use strict';
// ---------- Mails de la boite (22/11/2026, l’auteur) : l'appli montre les fils du label « traiting » ----------
// « Je veux voir la liste des mails en label traiting, ouvrir un mail et lire les messages, et un bouton IA : choisir un
// modele et lancer une discussion qui part avec le texte du mail, comme quand je copie un fil avec Mon Projet. »
// Acces = celui des outils Gmail de Claude Code (MCP gmail) : POST api.example.com/agent_label.php avec AGENT_TOKEN lu dans le coffre
// (/var/conf/secrets.php, repli secrets.vault.env ; C:\var\conf sous Windows). Lecture seule : jamais d'envoi ni de changement de label ici.
// Panneau Mails : branche sur une passerelle Gmail (reglages `mailApi`, `mailAccount`, jeton par `mailTokenEnv` ou `mailTokenFiles`).
// Rien de regle = panneau absent (aucune adresse en dur).
const MAIL_API = String(CONFIG.mailApi || '');
const MAIL_ACCOUNT = String(CONFIG.mailAccount || '');
const MAIL_OWN_RE = Array.isArray(CONFIG.mailOwnDomains) && CONFIG.mailOwnDomains.length ? new RegExp('@(' + CONFIG.mailOwnDomains.map(d => String(d).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')$') : null;
const MAIL_LABEL = CONFIG.mailLabel || 'traiting';
const MAIL_ID_RE = /^[0-9a-f]{10,24}$/i;
let mailTok = '';
function mailToken() {
  if (mailTok) return mailTok;
  const envName = String(CONFIG.mailTokenEnv || 'KLONIDESK_MAIL_TOKEN');
  if (process.env[envName]) return (mailTok = process.env[envName]);
  for (const [f, re] of (Array.isArray(CONFIG.mailTokenFiles) ? CONFIG.mailTokenFiles : [])) {
    try { const m = fs.readFileSync(String(f), 'utf8').match(new RegExp(String(re), 'm')); if (m) return (mailTok = m[1]); } catch (e) { /* absent sur cette machine */ }
  }
  throw new Error('jeton de la passerelle mail introuvable (variable ' + envName + ' ou reglage mailTokenFiles)');
}
async function mailCall(action, input) {
  if (!MAIL_API) throw new Error('panneau Mails non configure sur ce serveur (reglage mailApi)');
  // 14/12 : un « OAuth token refresh failed » isole de la passerelle (Google qui hoquette) faisait echouer tout le lancement d'un mail
  // (« Impossible de recuperer ce fil »). Lectures seulement : 3 essais (0 s, 1,5 s, 4 s) sur erreur transitoire ; jamais pour un envoi.
  const READ = /^(get_thread|search|list_labels|get_attachments)$/.test(action);
  const waits = READ ? [0, 1500, 4000] : [0];
  let lastErr;
  for (let i = 0; i < waits.length; i++) {
    if (waits[i]) await new Promise(ok => setTimeout(ok, waits[i]));
    try {
      const r = await fetch(MAIL_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ token: mailToken(), action, email: MAIL_ACCOUNT }, input || {})), signal: AbortSignal.timeout(30000) });
      let j; try { j = await r.json(); } catch (e) { throw Object.assign(new Error('Gmail : reponse illisible (' + r.status + ')'), { transient: r.status >= 500 }); }
      if (!r.ok || j.ok === false) {
        const msg = String(j.error || r.status).slice(0, 200);
        throw Object.assign(new Error('Gmail : ' + msg), { transient: /OAuth token refresh failed|timeout|temporar/i.test(msg) || r.status >= 500 && r.status !== 501 });
      }
      return j;
    } catch (e) {
      lastErr = e;
      if (!e.transient && !(e.name === 'TimeoutError' || e.name === 'TypeError')) break; // erreur definitive (fil introuvable, jeton absent, 429...) : pas de nouvel essai
    }
  }
  throw lastErr;
}
const HTML_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', bull: '•', middot: '·', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»', euro: '€', copy: '©', reg: '®', trade: '™', zwnj: '\u200c', zwj: '\u200d', shy: '', lrm: '\u200e', rlm: '\u200f', thinsp: ' ', ensp: ' ', emsp: ' ' }; // 12/12 : « &bull; » restait en clair
function mailUnent(s) { return String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch (x) { return m; } } return HTML_ENT[e.toLowerCase()] !== undefined ? HTML_ENT[e.toLowerCase()] : m; }); }
function mailWho(from) { const m = String(from || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/); return m ? { name: (m[1] || '').trim() || m[2], email: m[2] } : { name: String(from || '').trim(), email: String(from || '').trim() }; }
// Nous = la boite elle-meme (l’auteur, l’assistant, PROJET Dev... ecrivent tous depuis la boite) ou une adresse example.com / example.org
function mailIsMe(from) { const e = mailWho(from).email.toLowerCase(); return e === MAIL_ACCOUNT.toLowerCase() || !!(MAIL_OWN_RE && MAIL_OWN_RE.test(e)) && !/^special@/.test(e); }
// Prenom court pour la ligne des participants (« Untel », « משה »), sans guillemets
function mailShort(n) { n = String(n || '').replace(/["'«»]/g, '').trim(); if (/@/.test(n)) n = n.split('@')[0]; return n.split(/\s+/)[0].slice(0, 18); }
// Corps lisible : les citations (lignes « > ») et leur phrase d'introduction (« Le ... a ecrit : ») sont retirees, comme la copie « courte » de Mon Projet
function mailClean(body) {
  const L = String(body || '').replace(/\r/g, '').split('\n'), out = [];
  for (let i = 0; i < L.length; i++) {
    if (/^\s*>/.test(L[i])) {
      // phrase d'introduction de la citation (« Le dim. 22 nov. 2026 a 16:32, X <x@y> a ecrit : »), parfois sur 2 lignes, parfois avec des signes de sens (RLM/LRM)
      while (out.length && !out[out.length - 1].trim()) out.pop();
      if (out.length && /[:：]\s*[‎‏‪-‮]*\s*$/.test(out[out.length - 1]) && out[out.length - 1].length < 220) {
        out.pop();
        if (out.length && /^[‎‏‪-‮\s]*(Le |On |בתאריך|El |Am |Il )/.test(out[out.length - 1]) && out[out.length - 1].length < 220) out.pop();
      }
      continue;
    }
    out.push(L[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const mailMeta = new Map(); // id -> { h: historyId, v: resume }
// Labels proposes dans l'appli (22/11 : « voir d'autres labels, traiting par defaut ») : ceux de l’auteur + 4 vues systeme.
// ⛔ Un nom de label inconnu passe a add/remove CREE un label parasite : tout label recu est verifie contre cette liste.
const MAIL_SYS = { INBOX: ['Boîte de réception', 'in:inbox'], STARRED: ['Suivis', 'is:starred'], UNREAD: ['Non lus', 'is:unread'], IMPORTANT: ['Importants', 'is:important'] };
let mailLabelsCache = { t: 0, v: null };
async function mailLabels() {
  if (mailLabelsCache.v && Date.now() - mailLabelsCache.t < 10 * 60000) return mailLabelsCache.v;
  const j = await mailCall('list_labels', {});
  const user = (j.labels || []).filter(l => /^Label_/.test(l.id)).map(l => ({ id: l.name, rid: l.id, name: l.name, sys: false })).sort((x, y) => x.name === MAIL_LABEL ? -1 : y.name === MAIL_LABEL ? 1 : x.name.localeCompare(y.name, 'fr'));
  const v = user.concat(Object.entries(MAIL_SYS).map(([id, [name]]) => ({ id, rid: id, name, sys: true })));
  mailLabelsCache = { t: Date.now(), v }; return v;
}
async function mailLabelOf(label) {
  label = String(label || MAIL_LABEL);
  const l = (await mailLabels()).find(x => x.id === label);
  if (!l) throw new Error('label inconnu : ' + label.slice(0, 40));
  return l;
}
const mailListCache = new Map(), mailListBusy = new Map(); // label -> { t, n, v } / promesse en cours
async function mailsList(n, label, fresh, q) { // fresh : « tirer pour actualiser » de l'appli (sinon cache 45 s)
  n = Math.max(5, Math.min(100, Number(n) || 30));
  // 25/11 : q = recherche dans TOUTE la boite (syntaxe de Gmail : mots, from:, has:attachment...), plus seulement dans les mails charges
  q = String(q || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
  const L = q ? { id: '?' + q, name: 'Recherche', sys: true } : await mailLabelOf(label), key = L.id;
  const c = mailListCache.get(key);
  if (c && c.n >= n && Date.now() - c.t < (fresh ? 3000 : 45000)) return c.v;
  if (mailListBusy.has(key)) return mailListBusy.get(key);
  const job = (async () => {
    // 17/12 : l'API classe les fils par leur PREMIER message portant le label, Gmail (site/appli) par le DERNIER : on en charge un peu plus puis on retrie
    const s = await mailCall('search', { q: q || (L.sys ? MAIL_SYS[L.id][1] : 'label:"' + L.name.replace(/"/g, '') + '"'), pageSize: q ? n : Math.min(100, n + 10) });
    const th = (s.threads || []).slice(0, q ? n : Math.min(100, n + 10));
    let next = 0;
    const work = async () => {
      while (next < th.length) {
        const t = th[next++], old = mailMeta.get(t.id);
        if (old && old.h === t.historyId) { old.v.snippet = mailUnent(t.snippet); continue; }
        try {
          const g = await mailCall('get_thread', { threadId: t.id, format: 'metadata' });
          const ms = g.messages || [], first = ms[0] || {}, last = ms[ms.length - 1] || {}, w = mailWho(last.from);
          // 23/11 (ecran Mails v2) : non lu, important, dernier message de nous (= deja repondu), participants « Untel, moi »
          const lab = m => String(m.labelIds || ''), ext = ms.filter(m => !mailIsMe(m.from)), lastExt = ext[ext.length - 1] || last;
          const who = []; for (const m of ms) { const nm = mailIsMe(m.from) ? 'moi' : mailShort(mailWho(m.from).name); if (nm && !who.includes(nm)) who.push(nm); }
          const wx = mailWho(lastExt.from);
          mailMeta.set(t.id, { h: t.historyId, ms: ms.map(m => [Number(m.internalDate) || 0, lab(m)]), v: { id: t.id, subject: mailUnent(String(first.subject || '(sans objet)').replace(/^\s*((re|tr|fwd?|רע|הועבר)\s*:\s*)+/i, '')), from: wx.name, email: wx.email, date: Number(last.internalDate) || 0, n: ms.length, snippet: mailUnent(t.snippet),
            unread: ms.some(m => /\bUNREAD\b/.test(lab(m))), important: ms.some(m => /\bIMPORTANT\b/.test(lab(m))), replied: mailIsMe(last.from), who: who.slice(-3).join(', ') } });
        } catch (e) { mailMeta.set(t.id, { h: '', v: { id: t.id, subject: '(illisible : ' + e.message.slice(0, 60) + ')', from: '', email: '', date: 0, n: 0, snippet: mailUnent(t.snippet) } }); }
      }
    };
    await Promise.all([work(), work(), work(), work(), work()]);
    // date de ligne = dernier message portant le label (comme Gmail), tri decroissant ; recherche = ordre de l'API
    const lt = t => { const m = mailMeta.get(t.id); if (!m || !m.ms || q || !L.rid) return 0; return m.ms.reduce((a, [d, l]) => l.split(',').includes(L.rid) && d > a ? d : a, 0); };
    const rows = th.map(t => ({ t, k: lt(t), v: (mailMeta.get(t.id) || {}).v })).filter(r => r.v);
    if (!q) rows.sort((a, b) => (b.k || b.v.date) - (a.k || a.v.date));
    const v = rows.slice(0, n).map(r => r.k ? Object.assign({}, r.v, { date: r.k }) : r.v);
    const out = { label: L.id, labelName: L.name, sys: L.sys, labels: await mailLabels(), account: MAIL_ACCOUNT, mails: v, more: th.length >= n && n < 100 };
    mailListCache.set(key, { t: Date.now(), n, v: out });
    if (mailListCache.size > 40) mailListCache.delete(mailListCache.keys().next().value); // les recherches s'ajoutent : borne
    if (!q) mailWarm(v);
    return out;
  })();
  mailListBusy.set(key, job);
  try { return await job; } finally { mailListBusy.delete(key); }
}
// Fils deja lus gardes en memoire tant que leur historyId n'a pas change (23/11 : ouvrir un mail = instantane) ; les premiers fils de la
// liste sont lus d'avance (mailWarm) : en general le mail touche est deja la.
const mailThreadCache = new Map(); // id -> { h, t, v }
async function mailThread(id, fresh) {
  if (!MAIL_ID_RE.test(String(id || ''))) throw new Error('identifiant de fil invalide');
  const meta = mailMeta.get(id), c = mailThreadCache.get(id);
  if (!fresh && c && (meta ? meta.h && meta.h === c.h : Date.now() - c.t < 120000)) return c.v;
  const g = await mailCall('get_thread', { threadId: id, format: 'full', includeHtml: true });
  // 12/12 : le texte vient du HTML quand il existe (la passerelle gardait le CONTENU des <style> : CSS affiche en clair), le HTML brut est garde a part
  const ms = (g.messages || []).map(m => { const w = mailWho(m.from), mid = String(m.id || ''), html = String(m.bodyHtml || '');
    if (html && mid) { mailRawHtml.set(mid, { html, from: w.email }); if (mailRawHtml.size > 400) mailRawHtml.delete(mailRawHtml.keys().next().value); }
    const plain = /<(html|body|div|p|br|table|style)\b/i.test(String(m.bodyRaw || '')) ? '' : String(m.bodyRaw || '');
    return { mid, from: w.name, email: w.email, me: mailIsMe(m.from), to: mailUnent(m.to || ''), cc: mailUnent(m.cc || ''), date: m.date || '', ts: Number(m.internalDate) || 0, subject: mailUnent(m.subject || ''),
      unread: (m.labelIds || []).includes('UNREAD'), body: mailClean(plain || (html ? mailHtmlText(html) : mailHtmlText(String(m.body || '')))) }; });
  const v = { id, subject: ms.length ? ms[0].subject.replace(/^\s*((re|tr|fwd?)\s*:\s*)+/i, '') : '', messages: ms };
  mailThreadCache.set(id, { h: meta ? meta.h : '', t: Date.now(), v });
  if (mailThreadCache.size > 150) mailThreadCache.delete(mailThreadCache.keys().next().value);
  return v;
}
function mailWarm(list) {
  let i = 0; const top = list.slice(0, 8);
  const one = async () => { while (i < top.length) { const m = top[i++]; try { await mailThread(m.id); } catch (e) { /* suivant */ } } };
  one(); one();
}
// Texte envoye a la session = EXACTEMENT la copie du fil de Mon Projet (tools.js copyThread) : objet, Thread-ID, From, To, Messages: N,
// ligne vide, puis chaque message « Nom <adresse> date » + corps, separes par « --- ». La ligne Thread-ID fait charger /gmail-reply (hook prompt-context).
function mailCopyText(t) {
  const ms = t.messages, last = ms[ms.length - 1] || {};
  const head = [t.subject || 'No Subject', 'Thread-ID: ' + t.id, 'From: ' + (last.from || '') + ' <' + (last.email || '') + '>', 'To: ' + MAIL_ACCOUNT];
  if (ms.length > 1) head.push('Messages: ' + ms.length);
  // fil tres long (78 messages mesures) : on garde les plus RECENTS dans 80 000 signes, et on dit combien manquent
  const blocks = ms.map(m => m.from + ' <' + m.email + '> ' + m.date + '\n' + m.body); let keep = blocks.length, tot = 0;
  while (keep > 1 && tot + blocks[keep - 1].length < 80000) { tot += blocks[keep - 1].length; keep--; }
  if (keep >= blocks.length) keep = blocks.length - 1; // au moins le dernier message
  const shown = blocks.slice(keep);
  return head.join('\n') + '\n\n' + (shown.length < blocks.length ? '[... ' + (blocks.length - shown.length) + ' messages plus anciens omis (fil trop long) ...]\n\n---\n\n' : '') + shown.join('\n\n---\n\n');
}
// Copier (25/11, l’auteur : « un bouton pour copier soit un message, soit tout le fil, exactement comme Mon Projet, avec l'identifiant
// du mail ; ensuite je le colle moi-meme dans une discussion ») : meme texte que mailCopyText (la ligne Thread-ID fait charger /gmail-reply) ;
// pour UN message : meme en-tete, ce message seul.
async function mailCopy(id, mid) {
  const t = await mailThread(id, true);
  if (!t.messages.length) throw new Error('fil vide ou introuvable');
  if (!mid) return { text: mailCopyText(t), messages: t.messages.length };
  const m = t.messages.find(x => x.mid === String(mid));
  if (!m) throw new Error('ce message n’est pas dans ce fil');
  return { text: mailCopyText({ id: t.id, subject: t.subject, messages: [m] }), messages: 1 };
}
// Lancer une discussion avec le mail : meme choix de modele que la liste des sessions (Opus / Sonnet / Fable / Codex)
async function mailToAI(id, to, note) {
  note = String(note || '').trim().slice(0, 4000); // 25/11 : consigne dictee ou tapee dans l'appli, ajoutee apres le fil
  const t = await mailThread(id, true), text = mailCopyText(t) + (note ? '\n\n---\n\nMa consigne pour ce mail : ' + note : ''); // toujours relu : un message arrive depuis la liste doit partir
  if (!t.messages.length) throw new Error('fil vide ou introuvable');
  const title = 'Mail : ' + (t.subject || 'sans objet').slice(0, 50);
  let ns;
  const OC_MAP = { 'oc-neon': 'google-ai-plan/gemini-4-neon', 'oc-carbon': 'google-ai-plan/gemini-4-carbon', 'oc-hydrogen': 'google-ai-plan/gemini-4-hydrogen', 'oc-savant': 'opencode/subq-savant-1.4-free', 'oc-deepseek': 'opencode/deepseek-v4.1-flash-free', 'oc-mimo': 'opencode/mimo-v2.6-flash-free' };
  const GG_MAP = { neon: 'gemini-4-neon-high', carbon: 'gemini-4-carbon-high', orchestrator: 'gemini-pro-orchestrator-neon', hydrogen: 'gemini-4-hydrogen-medium', helium: 'gemini-helium-medium', 'opus-g': 'claude-opus-5-5-medium', 'sonnet-g': 'claude-sonnet-5-5-medium' };
  const p0 = wtPresets()[0];
  const defCwd = p0 && p0.cwd && fs.existsSync(p0.cwd) ? p0.cwd : DEFAULT_CWD;
  const defMode = (typeof lockBypass === 'function' && lockBypass()) ? 'bypassPermissions' : (p0 && p0.mode) || 'bypassPermissions';
  const ocIds = typeof ocModels === 'function' ? new Set(ocModels().map(m => m.id)) : new Set(Object.values(OC_MAP));
  const ocClean = typeof to === 'string' ? to.replace(/^oc:/i, '') : '';
  const ocModel = Object.hasOwn(OC_MAP, to) ? OC_MAP[to] : (ocIds.has(ocClean) ? ocClean : '');
  if (ocModel) {
    if (typeof ocReady !== 'function' || !ocReady()) throw new Error('OpenCode n’est pas configure sur ce serveur');
    ns = createSession({ cwd: defCwd, engine: 'codex', opencode: true, model: ocModel, mode: defMode, title, autoTitle: false });
    ns.permissionMode = defMode;
  } else if (Object.hasOwn(GG_MAP, to) || /^gemini-|^claude-(?:opus|sonnet)-5-5/i.test(to)) {
    if (typeof ggReady !== 'function' || !ggReady()) throw new Error('Google (agy) n’est pas configure sur ce serveur');
    ns = createSession({ cwd: defCwd, engine: 'codex', agy: true, model: Object.hasOwn(GG_MAP, to) ? GG_MAP[to] : to, mode: defMode, title, autoTitle: false });
    ns.permissionMode = defMode;
  } else if (to === 'codex' || /^(astra|sol|terra|luna)$/.test(to)) {
    if (!CODEX) throw new Error('Codex n’est pas installe sur ce serveur');
    // 22/11 : les familles Codex (comme les boutons de la page) : le modele le plus recent de la famille
    const ver = m => (m.slug.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1] * 1;
    const fam = to === 'codex' ? null : (cxModels() || []).filter(m => new RegExp('-' + to + '$', 'i').test(m.slug)).sort((a, b) => ver(b) - ver(a))[0];
    ns = createSession({ cwd: DEFAULT_CWD, engine: 'codex', model: fam ? fam.slug : '', title, autoTitle: false });
  } else {
    const re = to === 'fable' ? /fable/i : to === 'sonnet' ? /sonnet/i : /opus/i;
    const p = wtPresets().find(x => re.test((x.model || '') + x.name)) || wtPresets()[0];
    const cwd = p && p.cwd && fs.existsSync(p.cwd) ? p.cwd : DEFAULT_CWD;
    ns = createSession({ cwd, model: to === 'fable' ? (modelFor('fable') || 'fable') : p && (p.model || modelFor(p.id)) || to, mode: p && p.mode, env: p && p.env, title, autoTitle: false });
  }
  send(ns, text);
  return { id: ns.id, chars: text.length, messages: t.messages.length };
}
// « Traite » (22/11) : retirer le fil du label (il quitte la liste) ; « Annuler » = remettre le label. Seul geste ECRIVANT de ce panneau :
// il ne touche qu'au label MAIL_LABEL, jamais aux autres labels ni au message.
// ---------- 12/12/2026 : le mail comme dans Gmail (HTML), sans traceurs, et « lu » dans Gmail ----------
// Methode de Vmail Plus v4 (src/vendor/vmshield.js) : chaque image est classee AVANT tout chargement (catalogue de 300+ services,
// pixel 1x1 / cache, URL suspecte) ; une image espion est RETIREE. Les autres sont telechargees ICI par le serveur (jamais par le
// telephone : ni son adresse, ni l'heure de lecture) et rendues en data: ; l'appli affiche le tout dans une WebView SANS reseau
// (CSP img-src data:, aucun script du mail). Liens de suivi deballes vers leur vraie adresse, parametres espions (utm_*...) retires.
const VmShield = require(path.join(__dirname, 'src', 'vendor', 'vmshield.js'));
const mailRawHtml = new Map(); // message -> { html brut, expediteur } (rempli par mailThread)
const mailSafeHtml = new Map(); // message -> { html nettoye avec images incluses, bloques }
// Texte lisible d'un HTML : <style>/<script>/<head> retires AVEC leur contenu, puis balises, puis entites
function mailHtmlText(h) {
  let t = String(h || '');
  if (!/<[a-z!/]/i.test(t)) return t;
  t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|head|title|noscript)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/table)\b[^>]*>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<[^>]+>/g, '');
  return mailUnent(t).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function mailAttr(tag, name) { const m = tag.match(new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')); return m ? mailUnent(m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]) : ''; }
async function mailFetchImg(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36', Accept: 'image/*' }, redirect: 'follow', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const ct = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!/^image\/(png|jpe?g|gif|webp|svg\+xml|bmp|x-icon|vnd\.microsoft\.icon|avif)$/.test(ct)) throw new Error('pas une image (' + ct + ')');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 1500000) throw new Error('image trop lourde');
  if (ct === 'image/svg+xml' && /<script|on\w+\s*=|javascript:/i.test(buf.toString('utf8'))) throw new Error('svg actif');
  // apres telechargement : un pixel 1x1 deguise (GIF/PNG sans dimensions dans le HTML) est retire aussi
  if (buf.length < 120 && /^image\/(gif|png)$/.test(ct)) { const w = ct === 'image/gif' ? buf.readUInt16LE(6) : (buf.length > 24 ? buf.readUInt32BE(16) : 0), h = ct === 'image/gif' ? buf.readUInt16LE(8) : (buf.length > 24 ? buf.readUInt32BE(20) : 0); if (w <= 2 && h <= 2) throw new Error('pixel'); }
  return 'data:' + ct + ';base64,' + buf.toString('base64');
}
async function mailSafe(mid) {
  const c = mailSafeHtml.get(mid); if (c) return c;
  const raw = mailRawHtml.get(mid); if (!raw) return null;
  let h = raw.html;
  // 1) rien d'actif : scripts, cadres, objets, formulaires, base, refresh, gestionnaires on*, javascript:
  h = h.replace(/<(script|iframe|object|embed|applet|frameset|noscript)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<(script|iframe|object|embed|applet|base|link|frame|form|input|button|textarea|select)\b[^>]*>/gi, '').replace(/<\/(form|button|textarea|select)>/gi, '')
       .replace(/<meta\b[^>]*http-equiv[^>]*>/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/(href|src)\s*=\s*(["']?)\s*(javascript|vbscript|data:text\/html)[^"'\s>]*\2/gi, '$1="#"');
  // 1bis) 13/12/2026 (« bloque tous les trackers ») : tout ce qui peut appeler un serveur sans image classique :
  // lecteurs/sources audio-video, <image>/<use> SVG, attributs background= / poster= / srcset= / ping= (meme sur une image data:)
  h = h.replace(/<(video|audio|source|track|image|use|feImage)\b[^>]*>/gi, '').replace(/<\/(video|audio)\s*>/gi, '')
       .replace(/\s(background|poster|srcset|ping|xlink:href)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // 2) fonds CSS distants (pas de telechargement : retires, comme un pixel cache) : TOUT url(...) hors image data:, y compris //hote,
  // url("...") ou entite &quot;, @import et image-set()
  h = h.replace(/url\(\s*(?:&quot;|&#0*34;|&#x0*22;|&apos;|&#0*39;|['"])?\s*(?!data:image\/)[^)]*\)/gi, 'none').replace(/@import\b[^;}]*[;}]?/gi, '').replace(/image-set\([^)]*\)/gi, 'none');
  // 3) liens : suivi deballe, parametres espions retires ; ouverture hors de l'appli (target)
  h = h.replace(/<a\b[^>]*>/gi, tag => { const href = mailAttr(tag, 'href'); if (!href) return tag; const i = VmShield.inspectLink(href); return i.unwrap && i.cleanUrl ? tag.replace(/\shref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, ' href="' + i.cleanUrl.replace(/"/g, '&quot;') + '"') : tag; });
  // 4) images : classees avant chargement, espions retires, les autres incluses en data:
  const blocked = [], jobs = [];
  h = h.replace(/<img\b[^>]*>/gi, tag => {
    const src = mailAttr(tag, 'src');
    if (!src || /^data:image\//i.test(src)) return tag;
    if (/^cid:/i.test(src)) return ''; // image jointe : visible par « Pieces jointes »
    // Images saines : telechargees ICI par le serveur (jamais par le telephone) et incluses en data:. Reglage `mailStrictImages: true`
    // (config) = AUCUNE image distante (une image « normale » peut porter une adresse unique par destinataire).
    const v = VmShield.classifyImage({ src, widthAttr: mailAttr(tag, 'width'), heightAttr: mailAttr(tag, 'height'), style: mailAttr(tag, 'style'), alt: mailAttr(tag, 'alt'), strictMode: CONFIG.mailStrictImages === true });
    if (v.block) { blocked.push(v.service || (v.reason === 'strict' ? 'image distante' : v.reason)); return ''; }
    if (!/^https?:\/\//i.test(src) || jobs.length >= 40) return '';
    const k = jobs.length; jobs.push(src);
    return tag.replace(/\ssrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, ' src="@@KIMG' + k + '@@"').replace(/\ssrcset\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, '');
  });
  const got = new Array(jobs.length).fill(''); let i = 0, total = 0;
  const one = async () => { while (i < jobs.length) { const k = i++; try { const d = await mailFetchImg(jobs[k]); if (total + d.length < 9000000) { got[k] = d; total += d.length; } } catch (e) { if (e.message === 'pixel') blocked.push('pixel'); } } };
  await Promise.all([one(), one(), one(), one(), one(), one()]);
  h = h.replace(/<img\b[^>]*@@KIMG(\d+)@@[^>]*>/gi, (tag, k) => got[+k] ? tag.replace('@@KIMG' + k + '@@', got[+k]) : '');
  const out = { html: h, blocked };
  mailSafeHtml.set(mid, out); while (mailSafeHtml.size > 40) mailSafeHtml.delete(mailSafeHtml.keys().next().value);
  if (blocked.length) log('mails : ' + blocked.length + ' traceur(s) retire(s) du message ' + mid + ' (' + [...new Set(blocked)].join(', ') + ')');
  return out;
}
// Fil + HTML nettoye de chaque message (l'appli, a l'ouverture) : les images ne sont telechargees qu'ICI, jamais par la lecture d'avance
async function mailThreadHtml(id, fresh) {
  const t = await mailThread(id, fresh);
  const messages = [];
  for (const m of t.messages) { let s = null; try { s = await mailSafe(m.mid); } catch (e) { /* texte seul */ } messages.push(Object.assign({}, m, s ? { html: s.html, blocked: s.blocked.length, blockedBy: [...new Set(s.blocked)].slice(0, 6) } : {})); }
  return Object.assign({}, t, { messages });
}
// « Lu » dans Gmail (12/12) : retire UNREAD des messages qui le portent (passerelle : message par message, jamais tout le fil)
async function mailRead(id) {
  if (!MAIL_ID_RE.test(String(id || ''))) throw new Error('identifiant de fil invalide');
  const r = await mailCall('remove', { threadId: id, labelName: 'UNREAD' });
  if (r.labelId && r.labelId !== 'UNREAD') throw new Error('label UNREAD introuvable (' + r.labelId + ')');
  for (const [k, v] of mailListCache) { if (v && Array.isArray(v.v && v.v.mails)) for (const x of v.v.mails) if (x.id === id) x.unread = false; }
  const c = mailThreadCache.get(id); if (c) for (const m of c.v.messages) m.unread = false;
  const mm = mailMeta.get(id); if (mm && mm.v) mm.v.unread = false;
  return { read: true, removed: r.removed_from || 0 };
}

async function mailMark(id, done, label) {
  if (!MAIL_ID_RE.test(String(id || ''))) throw new Error('identifiant de fil invalide');
  const L = await mailLabelOf(label);
  if (L.sys) throw new Error('« Traité » seulement sur un label a vous (pas sur ' + L.name + ')'); // INBOX etc. : add/remove par NOM creerait un label parasite
  await mailCall(done ? 'remove' : 'add', { threadId: id, labelName: L.name });
  mailListCache.delete(L.id); // la liste suivante est relue
  return { done: !!done };
}

// ---------- 25/11 (« l'ecran des mails avec encore plus de fonctions ») ----------
// Deplacer un fil d'un label a un autre (les deux doivent etre des labels a nous, connus : jamais de label parasite cree)
async function mailMove(id, from, to) {
  if (!MAIL_ID_RE.test(String(id || ''))) throw new Error('identifiant de fil invalide');
  const A = await mailLabelOf(from), B = await mailLabelOf(to);
  if (A.sys || B.sys) throw new Error('deplacement seulement entre des labels a vous');
  if (A.id === B.id) return { moved: false };
  await mailCall('add', { threadId: id, labelName: B.name });
  await mailCall('remove', { threadId: id, labelName: A.name });
  mailListCache.delete(A.id); mailListCache.delete(B.id);
  return { moved: true, to: B.name };
}
// Pieces jointes d'UN message : ecrites dans DATA_DIR/uploads/mail/<message>/ (dossier deja servi par /api/file et /api/img),
// l'appli les ouvre avec sa visionneuse d'images et son lecteur de fichiers. Gardees 7 jours.
const MAIL_ATT_DIR = path.join(DATA_DIR, 'uploads', 'mail');
const mailAttBusy = new Map();
async function mailAttachments(threadId, mid) {
  if (!MAIL_ID_RE.test(String(threadId || '')) || !MAIL_ID_RE.test(String(mid || ''))) throw new Error('identifiant invalide');
  const t = await mailThread(threadId);
  if (!t.messages.some(m => m.mid === mid)) throw new Error('ce message n’est pas dans ce fil');
  const dir = path.join(MAIL_ATT_DIR, mid), list = () => fs.readdirSync(dir).filter(x => x !== '.fait').map(x => path.join(dir, x).split(path.sep).join('/'));
  if (fs.existsSync(path.join(dir, '.fait'))) return { files: list(), skipped: [] };
  if (mailAttBusy.has(mid)) return mailAttBusy.get(mid);
  const job = (async () => {
    const j = await mailCall('get_attachments', { messageId: mid });
    fs.mkdirSync(dir, { recursive: true });
    const skipped = []; let k = 0;
    for (const a of (j.attachments || []).slice(0, 20)) {
      let name = String(a.filename || 'piece').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 100) || 'piece';
      if (!a.data_base64) { skipped.push(name + (a.note ? ' (' + String(a.note).slice(0, 60) + ')' : '')); continue; }
      while (fs.existsSync(path.join(dir, name))) name = (++k) + '-' + name;
      fs.writeFileSync(path.join(dir, name), Buffer.from(a.data_base64, 'base64'), { mode: 0o600 });
    }
    fs.writeFileSync(path.join(dir, '.fait'), '');
    return { files: list(), skipped };
  })();
  mailAttBusy.set(mid, job);
  try { return await job; } finally { mailAttBusy.delete(mid); }
}
setInterval(() => { // menage : pieces jointes de plus de 7 jours
  try { for (const d of fs.readdirSync(MAIL_ATT_DIR)) { const p = path.join(MAIL_ATT_DIR, d); if (Date.now() - fs.statSync(p).mtimeMs > 7 * 86400000) fs.rmSync(p, { recursive: true, force: true }); } } catch (e) { /* aucun dossier */ }
}, 6 * 3600000).unref();


// 17/12 : le label par defaut est lu a l'avance au demarrage (1er affichage de l'appli instantane, au lieu de ~9 s a froid)
if (MAIL_API) setTimeout(() => { mailsList(30, MAIL_LABEL, true).catch(e => console.log('prechauffage mails : ' + e.message)); }, 8000);
