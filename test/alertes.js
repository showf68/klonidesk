// Test des alertes comptes (18/11) : logique seule, faux comptes, aucun appel reseau. Usage : node test/alertes.js
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const now = Date.parse('2026-11-18T20:00:00Z'), H = 3600e3, mkJwt = o => 'x.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': o })).toString('base64url') + '.y';
const rates = {
  pleine: { at: now, unifiedWindows: { seven_day: { utilization: 0.40, resetsAt: (now + 20 * H) / 1000 } } },   // ALERTE : 60 % restant, 20 h
  loin: { at: now, unifiedWindows: { seven_day: { utilization: 0.10, resetsAt: (now + 60 * H) / 1000 } } },     // temoin : 60 h
  vide: { at: now, unifiedWindows: { seven_day: { utilization: 0.90, resetsAt: (now + 10 * H) / 1000 } } },     // temoin : 10 % restant
  vieux: { at: now - 9 * H, unifiedWindows: { seven_day: { utilization: 0.10, resetsAt: (now + 5 * H) / 1000 } } }, // temoin : mesure perimee
};
const auths = { cxfin: { tokens: { id_token: mkJwt({ chatgpt_plan_type: 'pro', chatgpt_subscription_active_until: new Date(now + 30 * H).toISOString(), chatgpt_subscription_last_checked: new Date(now - 2 * 864e5).toISOString() }) } },
  cxok: { tokens: { id_token: mkJwt({ chatgpt_plan_type: 'pro', chatgpt_subscription_active_until: new Date(now + 20 * 864e5).toISOString() }) } },
  cxfree: { tokens: { id_token: mkJwt({ chatgpt_plan_type: 'free', chatgpt_subscription_active_until: new Date(now + 5 * H).toISOString() }) } } };
const ctx = { require, process: { env: { KLONIDESK_NO_ALERTS: '1' } }, Buffer, Date, Math, JSON, Object, Promise, console, fs, path, setTimeout, setInterval,
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-al-')), log: () => {}, CLI_UA: 'x',
  ACC: { list: Object.keys(rates).map(alias => ({ alias })).concat([
    { alias: 'resilie', subEndAt: new Date(now + 19 * H).toISOString(), subCanceled: true },
    { alias: 'expire', subEndAt: new Date(now - 2 * H).toISOString(), subCanceled: true },
    { alias: 'futur', subEndAt: '2026-12-10' },
  ]) }, rateOf: a => rates[a],
  CX: { list: Object.keys(auths).map(alias => ({ alias })) }, cxRates: new Map([['cxok', { at: now, plan: 'pro', d7: { pct: 30, resetsAt: (now + 3 * H) / 1000 } }]]), cxAuth: a => auths[a.alias] };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '21-alertes-comptes.js'), 'utf8') + '\n;this.computeAlerts = computeAlerts; this.subInfo = subInfo; this.nextMonthly = nextMonthly; this.subView = subView;', ctx);
ctx.subInfo.set('pleine', { at: now, status: 'active', plan: 'Ultra plan', renewAt: ctx.nextMonthly(Date.parse('2026-10-21T17:49:54Z'), now) });
ctx.subInfo.set('loin', { at: now, status: 'past_due', plan: 'Max' });
ctx.subInfo.set('resilie', { at: now, status: 'active', plan: 'Ultra plan', renewAt: Date.parse('2026-12-07T14:30:00Z') });
ctx.subInfo.set('expire', { at: now, status: 'active', plan: 'Ultra plan' });
ctx.subInfo.set('futur', { at: now, status: 'active', plan: 'Ultra plan', renewAt: now + H });
const al = ctx.computeAlerts(now), keys = al.map(x => x.key);
let ok = true; const chk = (n, c) => { console.log((c ? 'OK   ' : 'ECHEC') + ' ' + n); if (!c) ok = false; };
chk('semaine 20 h, 60 % restant -> alerte', keys.some(k => k.startsWith('d7:c:pleine')));
chk('temoin 60 h avant -> rien', !keys.some(k => k.startsWith('d7:c:loin')));
chk('temoin 10 % restant -> rien', !keys.some(k => k.startsWith('d7:c:vide')));
chk('temoin mesure perimee -> rien', !keys.some(k => k.startsWith('d7:c:vieux')));
chk('renouvellement Claude 21/11 (dans 3 j) -> alerte', keys.some(k => k.startsWith('ren:c:pleine')));
chk('Claude etat past_due -> alerte', keys.some(k => k === 'sub:c:loin:past_due'));
chk('Claude subEndAt + subCanceled (19 h) malgre status active -> alerte', keys.some(k => k.startsWith('end:c:resilie:')) && al.some(x => x.who === 'Claude resilie' && /résilié/.test(x.text)));
chk('Claude subEndAt depasse -> alerte expire', keys.some(k => k.startsWith('sub:c:expire:ended:')));
chk('Claude subEndAt lointain prime sur renewAt proche -> rien', !keys.some(k => k.startsWith('ren:c:futur') || k.startsWith('end:c:futur')));
chk('subView remplace renewAt par subEndAt et expose canceled', ctx.subView(ctx.ACC.list.find(a => a.alias === 'resilie')).canceled === true && ctx.subView(ctx.ACC.list.find(a => a.alias === 'resilie')).renewAt === Date.parse(new Date(now + 19 * H).toISOString()));
chk('Codex fin dans 30 h -> alerte', keys.some(k => k.startsWith('end:x:cxfin')));
chk('temoin Codex fin dans 20 j -> rien', !keys.some(k => k.includes(':x:cxok') && !k.startsWith('d7')));
chk('Codex semaine 3 h, 70 % restant -> alerte', keys.some(k => k.startsWith('d7:x:cxok')));
chk('temoin Codex gratuit -> rien', !keys.some(k => k.includes('cxfree')));
chk('nextMonthly 21/10 -> 21/11', new Date(ctx.nextMonthly(Date.parse('2026-10-21T17:49:54Z'), now)).toISOString().startsWith('2026-11-21'));
chk('nextMonthly 31/01 -> 28/02', new Date(ctx.nextMonthly(Date.parse('2026-01-31T10:00:00Z'), Date.parse('2026-02-10T00:00:00Z'))).toISOString().startsWith('2026-02-28'));
for (const x of al) console.log('   -', x.text);
process.exit(ok ? 0 : 1);
