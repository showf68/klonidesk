'use strict';
// ---------- Consommation : cout et part du quota, par session / jour / fournisseur (03/12/2026, l’auteur : « mesure tout a fond ») ----------
// Registre unique `usage-ledger.jsonl` : UNE ligne par reponse, tous fournisseurs : { at, p: claude|codex|google, acc, fam, sid, t, m, i, o, cw, cr, est }.
//  - Claude : jetons exacts (04-quotas, usageLedger) ; Codex : jetons exacts de `turn.completed` ; Google (agy) : AUCUN jeton fourni => estimes (caracteres / 3,5, `est:1`).
// Poids = cout equivalent API (tarifs ci-dessous : ceux de Claude sont publics ; Codex et Google sont des HYPOTHESES, seul leur rapport compte pour le %).
// Part du quota : taux k (% du quota par $ equivalent) MESURE par bassin (fournisseur, compte, famille) sur la hausse reelle du % de sa fenetre
// (quota-history.jsonl), puis applique aux poids. CLOK (serveur projet-clok) et tout autre usage du meme compte ne passent PAS par ici : k est pris au 25e centile
// des rapports (hausse reelle / poids local) sur plusieurs intervalles, car un usage exterieur ne peut que GONFLER ce rapport ; l'ecart a la hausse reelle = « autres (CLOK…) ».
const CPRICE = {
  claude: { haiku: [1, 5, 1.25, .10], sonnet: [3, 15, 3.75, .30], opus: [5, 25, 6.25, .50], fable: [10, 50, 12.5, 1] },
  codex: { luna: [1, 4, 0, .10], terra: [2.5, 10, 0, .25], sol: [5, 20, 0, .50], astra: [10, 40, 0, 1] },
  google: { hydrogen: [.5, 3, 0, .05], carbon: [1, 5, 0, .10], neon: [2, 12, 0, .20], orchestrator: [1.5, 9, 0, .15] },
};
function consoFam(prov, model) {
  const m = String(model || '').toLowerCase();
  if (prov === 'google') return /claude|gpt/.test(m) ? 'cl' : 'gem';
  return '';
}
function consoPrice(prov, model) {
  const m = String(model || '').toLowerCase();
  if (prov === 'google' && /claude/.test(m)) return CPRICE.claude[Object.keys(CPRICE.claude).find(k => m.includes(k)) || 'sonnet'];
  const T = CPRICE[prov] || CPRICE.claude;
  return T[Object.keys(T).find(k => m.includes(k)) || (prov === 'codex' ? 'sol' : prov === 'google' ? 'neon' : 'sonnet')];
}
// 06/12 (Claude Code 2.1.334 : tarifs cacheWrite5m / cacheWrite1h) : Claude Code ecrit son cache pour 1 h = 2x le prix d'entree, pas 1,25x
// (mesure : ephemeral_1h_input_tokens = tout, 5m = 0). Avant : ecritures de cache sous-comptees de 37 %. c5 = part 5 min (ancien registre : absente => 1 h).
const consoW = (prov, e) => { const p = consoPrice(prov, e.m), c5 = Math.min(e.c5 || 0, e.cw || 0), c1 = prov === 'claude' || /claude/i.test(e.m || '') ? (e.cw || 0) - c5 : 0;
  return ((e.i || 0) * p[0] + (e.o || 0) * p[1] + ((e.cw || 0) - c1) * p[2] + c1 * 2 * p[0] + (e.cr || 0) * p[3]) / 1e6; };
// ecrit une ligne pour un fournisseur autre que Claude (Claude : usageLedger, 04)
function consoLog(s, prov, model, tok, est) {
  try {
    if (!tok || !(tok.i || tok.o)) return;
    const e = { at: new Date().toISOString(), p: prov, acc: s.account || '', fam: consoFam(prov, model), sid: s.id, cs: s.codexThread || '', t: String(s.title || '').slice(0, 50), m: String(model || ''), i: tok.i || 0, o: tok.o || 0, cw: 0, cr: tok.cr || 0, est: est ? 1 : 0 };
    appendLater(UL_FILE, JSON.stringify(e) + '\n');
  } catch (err) { /* registre best effort */ }
}
// fin d'un tour Codex : jetons exacts (input compte aussi le cache : on les separe)
function consoCodex(s, usage) {
  if (!usage) return;
  const cr = usage.cached_input_tokens || 0;
  consoLog(s, 'codex', s.model && s.model !== 'codex' ? s.model : (typeof meta !== 'undefined' && meta.codexDefault) || 'sol', { i: Math.max(0, (usage.input_tokens || 0) - cr), o: (usage.output_tokens || 0) + (usage.reasoning_output_tokens || 0), cr });
}
// fin d'un tour Google : jetons exacts (agy acp / stream-json usage) ou estimes en repli ; retourne le poids $ equivalent
function consoGoogle(s, promptChars, answerChars, usage) {
  const m = s.model || 'gemini-4-neon-high';
  let tok, est = false;
  if (usage && (usage.inputTokens || usage.outputTokens || usage.input_tokens || usage.output_tokens)) {
    const cr = usage.cachedReadTokens || usage.cache_read_tokens || 0;
    const rawIn = usage.inputTokens ?? usage.input_tokens ?? 0;
    const out = (usage.outputTokens ?? usage.output_tokens ?? 0) + (usage.thoughtTokens ?? usage.thinking_tokens ?? 0);
    tok = { i: Math.max(0, rawIn - cr), o: out, cr };
  } else {
    s.ggCtxChars = (s.ggCtxChars || 0) + promptChars;
    tok = { i: Math.round(s.ggCtxChars / 3.5), o: Math.round(answerChars / 3.5), cr: 0 };
    s.ggCtxChars += answerChars;
    est = true;
  }
  consoLog(s, 'google', m, tok, est);
  const w = consoW('google', { m, i: tok.i, o: tok.o, cw: 0, cr: tok.cr || 0 });
  s.cost = (s.cost || 0) + w;
  return w;
}
// journal des fenetres de quota Codex / Google (Claude : quotaJournal, 04) ; meme fichier, meme format + p / fam
function poolJournal(prov, alias, fam, w, span) {
  try {
    if (!w || w.pct == null) return;
    const k = 'p:' + prov + ':' + alias + ':' + fam, last = qhLast.get(k), key = w.pct + '/' + w.resetsAt;
    if (last && last.key === key && Date.now() - last.at < 30 * 60000) return;
    qhLast.set(k, { at: Date.now(), key });
    fs.appendFile(QH_FILE, JSON.stringify({ at: new Date().toISOString(), p: prov, acc: alias, fam, v: w.pct, r: w.resetsAt || 0, sp: span || 604800, src: 'api' }) + '\n', () => { /* journal best effort */ });
  } catch (e) { /* journal best effort */ }
}
// CLOK mange le MEME quota Claude (jobs de CLOK.CLOP_JOBS, comptes de repli la boite / 9108488) : lu par tools/clok-usage.php (lecture seule, 0,2 s) toutes les 10 min.
// Compte attribue : `assigned_account` s'il existe, sinon CONFIG.clokAccount, sinon « l’auteur » (= la boite, compte primaire de CLOK selon la fiche clok-master).
const CLOK_FILE = path.join(DATA_DIR, 'clok-usage.json');
let clokWarned = false;
function clokRefresh() {
  if (IS_WIN) return;
  require('child_process').execFile('php', [appTool('clok-usage.php')], { windowsHide: true, encoding: 'utf8', timeout: 25000, maxBuffer: 4 * 1048576 }, (e, out) => {
    let j = null; try { j = JSON.parse(out); } catch (x) { /* sortie illisible */ }
    if (!j || !j.ok) { if (!clokWarned) { clokWarned = true; log('conso : usage de CLOK illisible', (j && j.error) || (e && e.message) || '?'); } return; }
    clokWarned = false;
    try { writeLater(CLOK_FILE, JSON.stringify(j)); clokDirty = true; qsCache = { at: 0, v: null }; cdCache = { at: 0, n: 0, v: null }; } catch (x) { /* disque */ }
  });
}
if (!IS_WIN && fs.existsSync(appTool('clok-usage.php'))) { setTimeout(clokRefresh, 15000).unref(); setInterval(clokRefresh, 10 * 60000).unref(); }
let qsCache = { at: 0, v: null }, cdCache = { at: 0, n: 0, v: null }, clokDirty = true;
const CONSO_SNAP = path.join(DATA_DIR, 'conso-snap.json');
const consoMem = { ulOff: 0, qhOff: 0, led: [], clokLed: [], qh: [], lastPrune: 0, snapTried: false, snapAt: 0, snapSaving: false };
const poolKey = (p, acc, fam) => p + '|' + acc + '|' + (fam || '');
function fileHead(f) {
  try {
    const fd = fs.openSync(f, 'r'), b = Buffer.alloc(128);
    const n = fs.readSync(fd, b, 0, 128, 0);
    fs.closeSync(fd);
    return b.slice(0, n).toString('utf8');
  } catch (e) { return ''; }
}
function consoSnapLoad(cutoff) {
  if (consoMem.snapTried) return;
  consoMem.snapTried = true;
  try {
    const s = JSON.parse(fs.readFileSync(CONSO_SNAP, 'utf8'));
    if (!s || s.v !== 2 || !Array.isArray(s.led) || !Array.isArray(s.qh)) return;
    const ulSize = (() => { try { return fs.statSync(UL_FILE).size; } catch (e) { return 0; } })();
    const qhSize = (() => { try { return fs.statSync(QH_FILE).size; } catch (e) { return 0; } })();
    if (s.ulOff > 0 && s.ulOff <= ulSize && s.ulHead && s.ulHead === fileHead(UL_FILE)) {
      consoMem.ulOff = s.ulOff; consoMem.led = s.led.filter(x => x && x.at >= cutoff);
    }
    if (s.qhOff > 0 && s.qhOff <= qhSize && s.qhHead && s.qhHead === fileHead(QH_FILE)) {
      consoMem.qhOff = s.qhOff; consoMem.qh = s.qh.filter(x => x && x.at >= cutoff);
    }
    consoMem.snapAt = Date.now();
  } catch (e) { /* pas de snapshot valide : lecture complete une fois */ }
}
// 23/12 : une fois par heure et non toutes les 5 min (10 Mo reecrits 288 fois par jour) : la copie ne sert qu'au demarrage, les lignes
// arrivees depuis sont relues dans les journaux. Les copies coupees par un arret (…tmp.<ancien pid>) sont retirees au demarrage.
setTimeout(() => { try { const b = path.basename(CONSO_SNAP) + '.tmp.'; for (const f of fs.readdirSync(DATA_DIR)) if (f.startsWith(b) && f !== b + process.pid && Date.now() - fs.statSync(path.join(DATA_DIR, f)).mtimeMs > 3600e3) fs.unlinkSync(path.join(DATA_DIR, f)); } catch (e) { /* menage au mieux */ } }, 60000).unref();
function consoSnapSave(force) {
  if (consoMem.snapSaving || (!force && Date.now() - consoMem.snapAt < 60 * 60000)) return;
  if (!consoMem.ulOff && !consoMem.qhOff) return;
  consoMem.snapSaving = true;
  consoMem.snapAt = Date.now();
  const payload = JSON.stringify({ v: 2, ulOff: consoMem.ulOff, ulHead: fileHead(UL_FILE), qhOff: consoMem.qhOff, qhHead: fileHead(QH_FILE), led: consoMem.led, qh: consoMem.qh });
  const tmp = CONSO_SNAP + '.tmp.' + process.pid;
  fs.writeFile(tmp, payload, err => {
    if (!err) fs.rename(tmp, CONSO_SNAP, () => { consoMem.snapSaving = false; });
    else consoMem.snapSaving = false;
  });
}
function readDeltaLines(f, prevOff, maxInit) {
  try {
    const st = fs.statSync(f);
    if (st.size === prevOff) return { off: prevOff, lines: [], reset: false };
    const reset = st.size < prevOff || prevOff === 0;
    const start = reset ? Math.max(0, st.size - maxInit) : prevOff;
    const len = st.size - start;
    if (len <= 0) return { off: st.size, lines: [], reset };
    const fd = fs.openSync(f, 'r'), b = Buffer.alloc(len);
    fs.readSync(fd, b, 0, len, start);
    fs.closeSync(fd);
    let t = b.toString('utf8'), skip = 0;
    if (reset && start > 0) {
      const firstNl = t.indexOf('\n');
      if (firstNl < 0) return { off: start, lines: [], reset };
      skip = Buffer.byteLength(t.slice(0, firstNl + 1), 'utf8');
      t = t.slice(firstNl + 1);
    }
    const lastNl = t.lastIndexOf('\n');
    if (lastNl < 0) return { off: start + skip, lines: [], reset };
    const consumed = Buffer.byteLength(t.slice(0, lastNl + 1), 'utf8');
    return { off: start + skip + consumed, lines: t.slice(0, lastNl).split('\n'), reset };
  } catch (e) { return { off: 0, lines: [], reset: prevOff > 0 }; }
}
function consoLoad() {
  const cutoff = Date.now() - 21 * 86400000; // 21 jours suffisent pour quotaShare (7 j) + consoDays (14 j)
  consoSnapLoad(cutoff);
  const prevUl = consoMem.ulOff, prevQh = consoMem.qhOff;
  const ul = readDeltaLines(UL_FILE, consoMem.ulOff, 16 * 1048576);
  if (ul.reset) consoMem.led = [];
  consoMem.ulOff = ul.off;
  for (const l of ul.lines) {
    if (!l) continue;
    try {
      const d = JSON.parse(l), at = Date.parse(d.at);
      if (!(at >= cutoff)) continue;
      const p = d.p || 'claude';
      consoMem.led.push({ at, p, acc: d.acc || '', fam: d.fam != null ? d.fam : consoFam(p, d.m), sid: d.sid, est: !!d.est, w: consoW(p, d) });
    } catch (e) { /* ligne coupee */ }
  }
  if (clokDirty) {
    clokDirty = false;
    consoMem.clokLed = [];
    const accD = String((typeof CONFIG !== 'undefined' && CONFIG.clokAccount) || USER_NAME);
    const localClok = typeof clokCostsEntries === 'function' ? clokCostsEntries() : [];
    if (localClok.length) {
      const clokAccFor = p => {
        if (p === 'codex') return (typeof CX !== 'undefined' && CX && CX.active) || accD;
        if (p === 'google') return (typeof GG !== 'undefined' && GG && GG.active) || accD;
        return (typeof CONFIG !== 'undefined' && CONFIG.clokAccount) || (typeof ACC !== 'undefined' && ACC && ACC.active) || accD;
      };
      for (const r of localClok) {
        const p = r.p || 'codex';
        if (r.at >= cutoff) consoMem.clokLed.push({ at: r.at, p, acc: clokAccFor(p), fam: consoFam(p, r.m), sid: '__clok', est: false, w: Number(r.w) || 0, clok: true });
      }
    } else {
      try {
        const cj = JSON.parse(fs.readFileSync(CLOK_FILE, 'utf8'));
        for (const r of cj.rows || []) {
          const at = r.t * 1000;
          if (at >= cutoff) consoMem.clokLed.push({ at, p: 'claude', acc: r.acc || accD, fam: '', sid: '__clok', est: false, w: Number(r.cost) || 0, clok: true });
        }
      } catch (e) { /* pas encore de fichier CLOK */ }
    }
  }
  const qd = readDeltaLines(QH_FILE, consoMem.qhOff, 8 * 1048576);
  if (qd.reset) consoMem.qh = [];
  consoMem.qhOff = qd.off;
  for (const l of qd.lines) {
    if (!l) continue;
    try {
      const d = JSON.parse(l), at = Date.parse(d.at);
      if (!(at >= cutoff)) continue;
      if (d.p && d.p !== 'claude') { if (d.v != null) consoMem.qh.push({ at, key: poolKey(d.p, d.acc, d.fam), v: d.v, r: d.r || 0, sp: d.sp || 604800 }); }
      else if (d.d7 != null && d.r7) consoMem.qh.push({ at, key: poolKey('claude', d.acc, ''), v: d.d7, r: d.r7, sp: 604800 });
    } catch (e) { /* ligne coupee */ }
  }
  if (Date.now() - consoMem.lastPrune > 30 * 60000) {
    consoMem.lastPrune = Date.now();
    consoMem.led = consoMem.led.filter(x => x.at >= cutoff);
    consoMem.qh = consoMem.qh.filter(x => x.at >= cutoff);
  }
  const bigRead = (consoMem.ulOff - prevUl > 100000) || (consoMem.qhOff - prevQh > 50000);
  if (bigRead || consoMem.ulOff !== prevUl || consoMem.qhOff !== prevQh) consoSnapSave(bigRead);
  return { led: consoMem.clokLed.length ? consoMem.led.concat(consoMem.clokLed) : consoMem.led, qh: consoMem.qh };
}
function quotaShare() {
  if (qsCache.v && Date.now() - qsCache.at < 60000) return qsCache.v;
  const { led, qh } = consoLoad();
  const pools = {}, out = { acc: {}, sessions: {}, today: { w: 0, pct: null, byProv: {} }, at: Date.now() };
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  // 23/12 : lignes rangees par quota en UN passage (avant : toute la liste relue et la cle recalculee pour chaque quota, 200 a 345 ms de gel par minute)
  const byLed = new Map(), byQh = new Map(), ledP = new Array(led.length);
  const grp = (m, k) => { let g = m.get(k); if (!g) m.set(k, g = []); return g; };
  for (let i = 0; i < led.length; i++) { const x = led[i], k = poolKey(x.p, x.acc, x.fam); ledP[i] = k; grp(byLed, k).push(x); }
  for (const r of qh) grp(byQh, r.key).push(r);
  for (const key of byLed.keys()) {
    const rows = (byQh.get(key) || []).sort((a, b) => a.at - b.at), last = rows[rows.length - 1], P = pools[key] = { k: null, delta: 0, w: 0, other: null, winStart: 0 };
    if (!last) continue;
    const win = rows.filter(r => r.r === last.r), ent = byLed.get(key).sort((a, b) => a.at - b.at);
    P.winStart = last.r ? (last.r - (last.sp || 604800)) * 1000 : 0;
    const t0 = Math.max(P.winStart, ent[0] ? ent[0].at : 0);
    // points = seulement les CHANGEMENTS de valeur (le journal en a des centaines identiques) ; somme cumulee des poids + recherche dichotomique : O(n log n), pas O(n^2)
    let pts = win.filter(r => r.at >= t0 || r === win[0]).filter((r, i, a) => i === 0 || r.v !== a[i - 1].v || i === a.length - 1); if (pts.length < 2) continue;
    if (pts.length > 150) pts = pts.filter((r, i) => i % Math.ceil(pts.length / 150) === 0 || i === pts.length - 1);
    const cum = []; let acc = 0; for (const x of ent) { acc += x.w; cum.push(acc); }
    const Wat = t => { let lo = 0, hi = ent.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ent[m].at <= t) lo = m + 1; else hi = m; } return lo ? cum[lo - 1] : 0; };
    const base = pts[0]; P.delta = last.v - base.v; P.w = Wat(last.at) - Wat(base.at); P.since = new Date(base.at).toISOString();
    const ratios = [];
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const dv = pts[j].v - pts[i].v, dw = Wat(pts[j].at) - Wat(pts[i].at);
      if (dv >= 2 && dw >= 3 && pts[j].at - pts[i].at >= 15 * 60000) ratios.push(dv / dw); // dw >= 3 $ eq : sous ce poids le rapport n'est que du bruit (le compte a surtout servi ailleurs)
    }
    P.clokW = ent.filter(x => x.clok && x.at >= base.at).reduce((n, x) => n + x.w, 0);
    if (ratios.length) { ratios.sort((a, b) => a - b); P.k = ratios[Math.floor((ratios.length - 1) * (P.clokW > 0 ? 0.5 : 0.25))]; } // CLOK compte : mediane (l'usage exterieur connu est dans les poids) ; sinon 25e centile (plafond)
    else if (P.delta >= 2 && P.w >= 5) P.k = P.delta / P.w; // pas assez de poids local (5 $ eq) : pas de taux, « mesure en cours »
    if (P.k != null) P.other = Math.max(0, P.delta - P.k * P.w);
  }
  for (let i = 0; i < led.length; i++) {
    const x = led[i], P = pools[ledP[i]] || {};
    if (x.clok) { const inW = !P.winStart || x.at >= P.winStart; if (x.at >= day0.getTime()) { out.today.clok = out.today.clok || { w: 0, pct: null }; out.today.clok.w += x.w; if (P.k != null && inW) out.today.clok.pct = (out.today.clok.pct || 0) + x.w * P.k; } continue; }
    const e = out.sessions[x.sid] || (out.sessions[x.sid] = { w: 0, pct: null, p: x.p, est: false });
    e.w += x.w; e.p = x.p; if (x.est) e.est = true;
    const inWin = !P.winStart || x.at >= P.winStart;
    if (P.k != null && inWin) e.pct = (e.pct || 0) + x.w * P.k;
    if (x.at >= day0.getTime()) { const b = out.today.byProv[x.p] || (out.today.byProv[x.p] = { w: 0, pct: null }); b.w += x.w; out.today.w += x.w; if (P.k != null && inWin) { b.pct = (b.pct || 0) + x.w * P.k; if (x.p === 'claude') out.today.pct = (out.today.pct || 0) + x.w * P.k; } }
  }
  for (const [key, P] of Object.entries(pools)) { const [p, acc, fam] = key.split('|'); out.acc[key] = Object.assign({ p, acc, fam }, P); }
  qsCache = { at: Date.now(), v: out };
  return out;
}
// Par jour (14 derniers) et par fournisseur : poids, % attribue a Kloni (k x poids), hausse REELLE mesuree, ecart = autres (CLOK…)
function consoDays(n) {
  const want = n || 14;
  if (cdCache.v && cdCache.n === want && Date.now() - cdCache.at < 30000) return cdCache.v;
  const qs = quotaShare(), { led, qh } = consoLoad(), days = {};
  const dstr = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const D = (d, p) => { const x = days[d] || (days[d] = { date: d }); return x[p] || (x[p] = { w: 0, pct: 0, meas: 0, other: 0, n: 0, est: false, known: false, clok: null }); };
  for (const x of led) {
    const d = D(dstr(x.at), x.p), P = qs.acc[poolKey(x.p, x.acc, x.fam)];
    if (x.clok) { d.clok = d.clok || { w: 0, pct: 0 }; d.clok.w += x.w; if (P && P.k != null) { d.clok.pct += x.w * P.k; d.known = true; } continue; }
    d.w += x.w; d.n++; if (x.est) d.est = true; if (P && P.k != null) { d.pct += x.w * P.k; d.known = true; }
  }
  const byKey = {};
  for (const r of qh) (byKey[r.key] = byKey[r.key] || []).push(r);
  for (const [key, rows] of Object.entries(byKey)) {
    rows.sort((a, b) => a.at - b.at); const p = key.split('|')[0];
    for (let i = 1; i < rows.length; i++) { const dv = rows[i].v - rows[i - 1].v; if (dv > 0 && rows[i].r === rows[i - 1].r) D(dstr(rows[i].at), p).meas += dv; }
  }
  for (const d of Object.values(days)) for (const p of ['claude', 'codex', 'google']) if (d[p]) d[p].other = Math.max(0, d[p].meas - d[p].pct - (d[p].clok ? d[p].clok.pct : 0));
  const out = Object.values(days).sort((a, b) => a.date < b.date ? -1 : 1).slice(-want);
  cdCache = { at: Date.now(), n: want, v: out };
  return out;
}
