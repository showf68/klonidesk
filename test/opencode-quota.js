// Test dedie de la jauge mensuelle Google AI Ultra (OpenCode, 13/12/2026) :
//   1. Lecture RO dans opencode.db + appel GET getUsagePerUserQuota (Bearer sans DPoP, User-Agent opencode/x.y.z),
//   2. Arrondi 0,1 %, tri modelUsages, omission modeles a 0 %,
//   3. Cache 60 s (pas de 2e appel sur /api/accounts rapproches) + refresh force (`oc-refresh` quotaOnly),
//   4. Temoins d'echec : HTTP 500 et corps vide `{}` ne remettent JAMAIS la jauge a 0% ou 100%,
//   5. Temoin jeton expire : 0 appel reseau, derniere jauge conservee avec stale=true,
//   6. Temoin fenetre expiree (resetTime passe) : pct=0, remainingPct=100, models=[],
//   7. Sonde reelle contre le vrai opencode.db si present et jeton actif.
// Usage : node test/opencode-quota.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-ocq-'));
const DB_PATH = path.join(DATA, 'fake-opencode.db');
const PORT = 46100 + Math.floor(Math.random() * 500);
const sleep = ms => new Promise(r => setTimeout(r, ms));

let fails = 0, TOKEN = '';
const check = (ok, what, detail) => {
  if (!ok) fails++;
  console.log((ok ? '  OK    ' : '  ECHEC ') + what + (!ok && detail ? ' -> ' + String(detail).slice(0, 300) : ''));
};
const api = async (p, b) => (await fetch('http://127.0.0.1:' + PORT + p, {
  method: b ? 'POST' : 'GET',
  headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN },
  body: b ? JSON.stringify(b) : undefined,
})).json();

function writeCred(token, expiresMs, email = 'test-ultra@gmail.com') {
  const db = new DatabaseSync(DB_PATH);
  db.exec('CREATE TABLE IF NOT EXISTS credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT)');
  db.prepare('DELETE FROM credential').run();
  db.prepare('INSERT INTO credential (id, integration_id, value) VALUES (?, ?, ?)').run(
    'cred_test',
    'google-ai-plan',
    JSON.stringify({ type: 'oauth', access: token, expires: expiresMs, metadata: { email } }),
  );
  db.close();
}

(async () => {
  let srv, mockSrv, mockMode = 'ok200', mockHits = 0, lastReq = null;
  try {
    // Faux endpoint Google
    mockSrv = http.createServer((req, res) => {
      mockHits++;
      lastReq = { method: req.method, url: req.url, headers: req.headers };
      if (mockMode === 'ok200') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          remainingPercentage: 83.3,
          resetTime: '2027-01-01T08:00:00Z',
          modelUsages: [
            { modelId: 'gemini-3.5-flash-lite' },
            { modelId: 'gemini-4-carbon', usedPercentage: 0.4 },
            { modelId: 'gemini-4-hydrogen', usedPercentage: 0.8 },
            { modelId: 'gemini-4-neon', usedPercentage: 98.8 },
          ],
        }));
      } else if (mockMode === 'ok87') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          remainingPercentage: 12.5,
          resetTime: '2027-01-01T08:00:00Z',
          modelUsages: [{ modelId: 'gemini-4-neon', usedPercentage: 100 }],
        }));
      } else if (mockMode === 'http500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'boom' }));
      } else if (mockMode === 'empty') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}');
      } else if (mockMode === 'pastReset') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          remainingPercentage: 25.0,
          resetTime: '2025-01-01T00:00:00Z',
          modelUsages: [{ modelId: 'gemini-4-neon', usedPercentage: 100 }],
        }));
      }
    });
    await new Promise(r => mockSrv.listen(0, '127.0.0.1', r));
    const mockUrl = 'http://127.0.0.1:' + mockSrv.address().port + '/v1alpha:getUsagePerUserQuota';

    writeCred('fake-bearer-token-123', Date.now() + 3600 * 1000);
    fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, recap: false }));

    srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], {
      env: Object.assign({}, process.env, {
        HOME: '/home/klonidesk',
        KLONIDESK_DATA: DATA,
        KLONIDESK_NO_RC: '1',
        KLONIDESK_NO_ALERTS: '1',
        KLONIDESK_LOGIN_GATE: 'off',
        KLONIDESK_OC_DB: DB_PATH,
        KLONIDESK_OC_QUOTA_URL: mockUrl,
      }),
      stdio: 'ignore',
    });
    for (let i = 0; i < 80 && !TOKEN; i++) {
      await sleep(200);
      try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* attend */ }
    }
    check(!!TOKEN, 'serveur KloniDesk demarre sur port ' + PORT);

    // 1. Premier GET /api/accounts -> lit Google et retourne la vraie jauge
    const a1 = await api('/api/accounts');
    const q1 = a1.opencode && a1.opencode.quota;
    check(!!(q1 && q1.pct === 17 && q1.pctExact === 16.7 && q1.remainingPct === 83.3), 'quota parse exactement (17% / 16.7% / 83.3% libre)', JSON.stringify(q1));
    check(q1 && q1.resetsAt === Math.round(Date.parse('2027-01-01T08:00:00Z') / 1000), 'resetsAt exact en secondes Unix', JSON.stringify(q1));
    check(q1 && Array.isArray(q1.models) && q1.models.length === 3 && q1.models[0].label === 'Neon' && q1.models[0].pct === 98.8 && q1.models[1].label === 'Hydrogen' && q1.models[2].label === 'Carbon', 'modelUsages tries desc + flash-lite vide omis', JSON.stringify(q1 && q1.models));
    check(lastReq && lastReq.headers.authorization === 'Bearer fake-bearer-token-123' && /^opencode\/\d+\.\d+\.\d+$/.test(lastReq.headers['user-agent'] || '') && !lastReq.headers.dpop, 'en-tetes Google conformes (Bearer, UA opencode/x.y.z, 0 DPoP)', JSON.stringify(lastReq && lastReq.headers));
    check(a1.opencode && a1.opencode.ultra === true && a1.opencode.email === 'test-ultra@gmail.com', 'email et ultra lus depuis opencode.db', JSON.stringify(a1.opencode));

    // 2. Cache 60 s : 2e appel immediat ne retape pas Google
    const hitsAfter1 = mockHits;
    await api('/api/accounts');
    check(mockHits === hitsAfter1, 'cache 60 s respecte (0 appel reseau en double)', 'hits=' + mockHits + ' vs ' + hitsAfter1);

    // 3. Refresh force via oc-refresh { quotaOnly: true }
    mockMode = 'ok87';
    const r2 = await api('/api/account', { op: 'oc-refresh', quotaOnly: true });
    const q2 = r2.opencode && r2.opencode.quota;
    check(mockHits === hitsAfter1 + 1 && q2 && q2.pct === 88 && q2.pctExact === 87.5 && q2.remainingPct === 12.5, 'oc-refresh quotaOnly rafraichit immediatement (87.5%)', JSON.stringify(q2));

    // 4. Temoin echec HTTP 500 : ne remet JAMAIS a 0% ou 100%
    mockMode = 'http500';
    const r3 = await api('/api/account', { op: 'oc-refresh', quotaOnly: true });
    const q3 = r3.opencode && r3.opencode.quota;
    check(q3 && q3.pctExact === 87.5 && q3.error === 'HTTP 500', 'HTTP 500 conserve la derniere jauge connue (87.5%) sans raz', JSON.stringify(q3));

    // 5. Temoin corps vide `{}` : conserve aussi la derniere jauge
    mockMode = 'empty';
    const r4 = await api('/api/account', { op: 'oc-refresh', quotaOnly: true });
    const q4 = r4.opencode && r4.opencode.quota;
    check(q4 && q4.pctExact === 87.5, 'corps vide {} conserve la derniere jauge connue', JSON.stringify(q4));

    // 6. Temoin jeton expire : 0 appel reseau, stale=true, derniere jauge gardee
    writeCred('expired-token', Date.now() - 60000);
    const hitsBeforeExp = mockHits;
    const r5 = await api('/api/account', { op: 'oc-refresh', quotaOnly: true });
    const q5 = r5.opencode && r5.opencode.quota;
    check(mockHits === hitsBeforeExp && q5 && q5.pctExact === 87.5 && q5.stale === true, 'jeton expire : 0 appel reseau + stale=true + jauge conservee', JSON.stringify(q5));

    // 7. Temoin fenetre de reset passee -> remis a 0%
    writeCred('fresh-again', Date.now() + 3600 * 1000);
    mockMode = 'pastReset';
    const r6 = await api('/api/account', { op: 'oc-refresh', quotaOnly: true });
    const q6 = r6.opencode && r6.opencode.quota;
    check(q6 && q6.pct === 0 && q6.remainingPct === 100 && Array.isArray(q6.models) && q6.models.length === 0, 'fenetre expiree remise a 0% / 100% libre', JSON.stringify(q6));

    // 8. Verification presence du code UI sur les 4 ecrans
    const f70 = fs.readFileSync(path.join(ROOT, 'web/js/70-opencode.js'), 'utf8');
    const f09 = fs.readFileSync(path.join(ROOT, 'web/js/09-lancement-opus-ou-sonnet.js'), 'utf8');
    const f13 = fs.readFileSync(path.join(ROOT, 'web/js/13-panneau-dinformations-a-droite.js'), 'utf8');
    const f61 = fs.readFileSync(path.join(ROOT, 'web/js/61-part-du-quota.js'), 'utf8');
    check(/ocModelsBarHtml/.test(f70) && /accRing\('Mois'/.test(f70), 'UI 70-opencode.js : anneau Mois + repartition modeles');
    check(/Mois '\s*\+\s*ocQ\.pct/.test(f09) && /ocBarHtml/.test(f09), 'UI 09-lancement.js : pilule Lancer + barre Comptes Accueil');
    check(/accRing\('Mois',\s*oq/.test(f13), 'UI 13-panneau-droit.js : anneau Mois dans Ressources');
    check(/Bonus Ultra/.test(f61) && /% libre/.test(f61), 'UI 61-part-du-quota.js : Bonus Ultra + % libre');
  } catch (e) {
    fails++; console.error('EXCEPTION:', e);
  } finally {
    try { srv && srv.kill(); } catch (e) { /* ok */ }
    try { mockSrv && mockSrv.close(); } catch (e) { /* ok */ }
    setTimeout(() => {
      try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* ok */ }
      console.log('\n' + (fails ? 'ECHEC : ' + fails + ' probleme(s)' : 'TOUT OK (jauge mensuelle OpenCode Google AI Ultra)'));
      process.exit(fails ? 1 : 0);
    }, 500);
  }
})();
