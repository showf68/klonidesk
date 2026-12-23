'use strict';
// ---------- Alertes comptes (18/11, l’auteur) ----------
// 1) Semaine presque finie ET quota encore la : « utilise-le avant la remise a zero » (Claude et Codex).
// 2) Abonnement : Claude = etat + renouvellement mensuel (deduit de subscription_created_at, /api/oauth/profile) ;
//    Codex = chatgpt_subscription_active_until du jeton (id_token de auth.json).
// Envoi : notification telephone (FCM) + push navigateur, UNE fois par evenement (alerts.json) ; liste aussi dans /api/accounts.
const ALERT_FILE = path.join(DATA_DIR, 'alerts.json');
let alertSent = {};
try { alertSent = JSON.parse(fs.readFileSync(ALERT_FILE, 'utf8')) || {}; } catch (e) { /* aucune */ }
const A_D7_HOURS = 24, A_D7_LEFT = 25, A_SUB_DAYS = 3, A_STALE = 6 * 3600e3;
const subInfo = new Map(); // alias Claude -> { at, status, plan, renewAt }
let accAlerts = [];
const frWhen = ms => new Date(ms).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const frIn = ms => { const h = Math.max(0, Math.round(ms / 36e5)); return h >= 48 ? Math.round(h / 24) + ' j' : h + ' h'; };
// prochain anniversaire mensuel d'une date de debut d'abonnement (jour du mois borne a la fin du mois)
function parseSubEnd(a) {
  if (!a || !a.subEndAt) return 0;
  const v = a.subEndAt;
  if (typeof v === 'number' && isFinite(v)) return v;
  const s = String(v).trim();
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T23:59:59Z' : s);
  return isFinite(t) ? t : 0;
}
function subView(a) {
  const s = subInfo.get(a.alias) || null;
  const endAt = parseSubEnd(a), canceled = !!(a && a.subCanceled);
  if (!endAt && !canceled) return s;
  const out = Object.assign({}, s || {});
  if (endAt) { out.endAt = endAt; out.renewAt = endAt; }
  if (canceled) out.canceled = true;
  return out;
}
function nextMonthly(start, now) {
  const c = new Date(start); let y = new Date(now).getUTCFullYear(), m = new Date(now).getUTCMonth() - 1;
  for (let i = 0; i < 4; i++, m++) {
    const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12, dim = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    const t = Date.UTC(yy, mm, Math.min(c.getUTCDate(), dim), c.getUTCHours(), c.getUTCMinutes());
    if (t > now) return t;
  }
  return 0;
}
async function subRefresh(a) {
  const o = subInfo.get(a.alias); if (o && Date.now() - o.at < A_STALE) return;
  const c = accCreds(a);
  if (!c || !c.accessToken || (c.expiresAt && c.expiresAt < Date.now() + 30000)) return;
  try {
    const r = await fetch('https://api.anthropic.com/api/oauth/profile', { headers: { Authorization: 'Bearer ' + c.accessToken, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': CLI_UA }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { subInfo.set(a.alias, { at: Date.now(), error: r.status }); return; }
    const org = (await r.json()).organization || {};
    const start = Date.parse(org.subscription_created_at || '');
    subInfo.set(a.alias, { at: Date.now(), status: org.subscription_status || '', plan: org.plan_display_label || org.organization_type || '', renewAt: start ? nextMonthly(start, Date.now()) : 0 });
  } catch (e) { log('alertes', a.alias, e.message); }
}
function cxSubOf(a) {
  try {
    const t = ((cxAuth(a) || {}).tokens || {}).id_token || '';
    const o = JSON.parse(Buffer.from(t.split('.')[1] || '', 'base64url').toString())['https://api.openai.com/auth'] || {};
    return { plan: o.chatgpt_plan_type || '', until: Date.parse(o.chatgpt_subscription_active_until || '') || 0, checked: Date.parse(o.chatgpt_subscription_last_checked || '') || 0 };
  } catch (e) { return null; }
}
function computeAlerts(now) {
  now = now || Date.now(); const out = [];
  const week = (who, key, pctUsed, resetsAtMs, at) => {
    const ms = resetsAtMs - now, left = 100 - Math.round(pctUsed);
    if (!(ms > 0 && ms < A_D7_HOURS * 3600e3 && left >= A_D7_LEFT) || (at && now - at > A_STALE)) return;
    out.push({ key, kind: 'week', who, text: who + ' : il reste ' + left + ' % de la semaine, remise à zéro dans ' + frIn(ms) + ' (' + frWhen(resetsAtMs) + '). Utilise-le !' });
  };
  for (const a of ACC.list) {
    const r = rateOf(a.alias), w = r && r.unifiedWindows && r.unifiedWindows.seven_day;
    if (w && w.resetsAt) week('Claude ' + a.alias, 'd7:c:' + a.alias + ':' + w.resetsAt, w.utilization * 100, w.resetsAt * 1000, r.at);
    const s = subInfo.get(a.alias);
    const endAt = parseSubEnd(a), canceled = !!a.subCanceled;
    const planTxt = s && s.plan ? ' (' + s.plan + ')' : '';
    if (s && s.status && s.status !== 'active') out.push({ key: 'sub:c:' + a.alias + ':' + s.status, kind: 'sub', who: 'Claude ' + a.alias, text: 'Abonnement Claude ' + a.alias + ' : état « ' + s.status + ' » (plus actif ?)' });
    else if (endAt) {
      if (endAt < now) out.push({ key: 'sub:c:' + a.alias + ':ended:' + endAt, kind: 'sub', who: 'Claude ' + a.alias, text: 'Abonnement Claude ' + a.alias + planTxt + ' : expiré le ' + frWhen(endAt) });
      else if (endAt - now < A_SUB_DAYS * 864e5) out.push({ key: 'end:c:' + a.alias + ':' + endAt, kind: 'renew', who: 'Claude ' + a.alias, text: 'Abonnement Claude ' + a.alias + planTxt + (canceled ? ' : résilié — fin le ' : ' : fin / renouvellement le ') + frWhen(endAt) + ' (dans ' + frIn(endAt - now) + ')' });
    } else if (canceled) out.push({ key: 'sub:c:' + a.alias + ':canceled-manual', kind: 'sub', who: 'Claude ' + a.alias, text: 'Abonnement Claude ' + a.alias + planTxt + ' : résiliation programmée (date de fin non renseignée)' });
    else if (s && s.renewAt && s.renewAt - now < A_SUB_DAYS * 864e5) out.push({ key: 'ren:c:' + a.alias + ':' + s.renewAt, kind: 'renew', who: 'Claude ' + a.alias, text: 'Abonnement Claude ' + a.alias + planTxt + ' : renouvellement mensuel ' + frWhen(s.renewAt) + ' (dans ' + frIn(s.renewAt - now) + ')' });
  }
  for (const a of (typeof CX !== 'undefined' ? CX.list : [])) {
    const r = cxRates.get(a.alias) || {};
    if (r.d7 && r.d7.resetsAt && r.plan !== 'free') week('Codex ' + a.alias, 'd7:x:' + a.alias + ':' + r.d7.resetsAt, r.d7.pct, r.d7.resetsAt * 1000, r.at);
    const s = cxSubOf(a);
    if (s && s.until && s.plan && s.plan !== 'free') {
      if (s.until < now) { if (s.checked > s.until - 864e5) out.push({ key: 'sub:x:' + a.alias + ':' + s.until, kind: 'sub', who: 'Codex ' + a.alias, text: 'Abonnement Codex ' + a.alias + ' (' + s.plan + ') : fini le ' + frWhen(s.until) }); }
      else if (s.until - now < A_SUB_DAYS * 864e5) out.push({ key: 'end:x:' + a.alias + ':' + s.until, kind: 'renew', who: 'Codex ' + a.alias, text: 'Abonnement Codex ' + a.alias + ' (' + s.plan + ') : fin de période ' + frWhen(s.until) + ' (dans ' + frIn(s.until - now) + ')' });
    }
  }
  return out;
}
async function alertsTick() {
  try {
    await Promise.all(ACC.list.map(a => refreshUsage(a).catch(() => {})));
    await Promise.all(ACC.list.map(a => subRefresh(a)));
    if (typeof cxView === 'function') await cxView().catch(() => {});
    accAlerts = computeAlerts();
    let changed = false;
    for (const x of accAlerts) {
      if (alertSent[x.key]) continue;
      alertSent[x.key] = Date.now(); changed = true;
      log('alerte compte', x.text);
      const m = { title: 'KloniDesk : ' + x.who, body: x.text, id: '', tag: 'kloni-acc-' + x.kind + '-' + x.who };
      if (pushSubs.length) pushSend(m);
      fcmSend(Object.assign({ kind: 'done' }, m));
    }
    for (const k of Object.keys(alertSent)) if (Date.now() - alertSent[k] > 40 * 864e5) { delete alertSent[k]; changed = true; }
    if (changed) try { fs.writeFileSync(ALERT_FILE, JSON.stringify(alertSent)); } catch (e) { /* best effort */ }
  } catch (e) { log('alertes', e.message); }
}
if (!process.env.KLONIDESK_NO_ALERTS) { setTimeout(alertsTick, 90 * 1000); setInterval(alertsTick, 30 * 60 * 1000); }
