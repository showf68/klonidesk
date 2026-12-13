// Test bout en bout du moteur OpenCode (`opencode acp`) dans KloniDesk (11/12/2026) :
//   - /api/meta expose opencode=true et opencodeModels,
//   - /api/accounts expose opencode.available=true,
//   - /api/account { op: 'oc-add' } renvoie un vrai lien Google AI Ultra OAuth puis oc-cancel le ferme proprement,
//   - session engine:'opencode' : streaming temps reel (text_delta / thinking_delta),
//   - outil `shell` mappe en `Bash` avec la vraie commande et vraie sortie texte (pas rawOutput.metadata),
//   - jauge contexte (/api/status ctx.used > 0) + changement a chaud de modele (/api/control).
// Usage : node test/opencode-acp.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-oc-'));
const PORT = 45900 + Math.floor(Math.random() * 500);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fails = 0;
const check = (ok, what, detail) => { if (!ok) fails++; console.log((ok ? '  OK    ' : '  ECHEC ') + what + (!ok && detail ? ' -> ' + String(detail).slice(0, 300) : '')); };
const api = async (p, b) => (await fetch('http://127.0.0.1:' + PORT + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: b ? JSON.stringify(b) : undefined })).json();

fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, recap: false }));

(async () => {
  let srv, ac;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], {
      env: Object.assign({}, process.env, { HOME: '/home/klonidesk', KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1', KLONIDESK_LOGIN_GATE: 'off' }),
      stdio: 'ignore',
    });
    for (let i = 0; i < 80 && !TOKEN; i++) {
      await sleep(250);
      try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* attend */ }
    }
    check(!!TOKEN, 'serveur KloniDesk demarre sur port ' + PORT);

    // 1. /api/meta et /api/accounts
    const meta = await api('/api/meta');
    check(meta.opencode === true, '/api/meta opencode=true', JSON.stringify(meta));
    check(Array.isArray(meta.opencodeModels) && meta.opencodeModels.length > 0, '/api/meta opencodeModels non vide', JSON.stringify(meta.opencodeModels));

    const accs = await api('/api/accounts');
    check(!!(accs.opencode && accs.opencode.available), '/api/accounts opencode.available=true', JSON.stringify(accs.opencode));

    // 2. Flux OAuth Google AI Ultra : oc-add -> URL Google valide -> oc-cancel
    const oa = await api('/api/account', { op: 'oc-add' });
    check(!!(oa.id && /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/.test(oa.url || '') && oa.port > 0), 'oc-add renvoie le vrai lien OAuth Google AI Ultra + port local', JSON.stringify(oa));
    if (oa.id) {
      const oc = await api('/api/account', { op: 'oc-cancel', id: oa.id });
      check(!!oc.ok, 'oc-cancel ferme proprement la tentative OAuth');
    }

    // 3. Creation d'une session OpenCode ACP : pre-chauffage immediat (empty reste true avant 1er message) + statut propre + pas de pally 401
    // On teste sur KLONIDESK_TEST_CWD si fourni (gros depot), sinon ROOT, pour prouver que snapshots=false evite le blocage git write-tree (45-60 s)
    const testCwd = process.env.KLONIDESK_TEST_CWD && fs.existsSync(process.env.KLONIDESK_TEST_CWD) ? process.env.KLONIDESK_TEST_CWD : ROOT;
    const tCreate = Date.now();
    const ns = await api('/api/new', { engine: 'opencode', model: 'google-ai-plan/gemini-4-neon', mode: 'bypassPermissions', cwd: testCwd, title: 'Test OpenCode ACP' });
    check(!!ns.id, 'session OpenCode creee (' + ns.id + ') sur ' + path.basename(testCwd), JSON.stringify(ns));
    const sid = ns.id;
    // Attend 4 s comme pendant que l'utilisateur tape son 1er message (le pre-chauffage tourne en arriere-plan)
    await sleep(4000);
    const st0 = await api('/api/status?id=' + sid);
    check(st0.opencode === true && st0.model === 'OpenCode · Neon' && st0.ocUltra === true, '/api/status libelle propre "OpenCode · Neon" + ocUltra=true', JSON.stringify(st0));
    check(!(st0.mcp || []).some(m => m.name === 'pally'), 'MCP HTTP sans auth (pally) filtre d OpenCode (0 erreur 401)', JSON.stringify(st0.mcp));

    const evs = [];
    let turnResults = 0, resetInfo = null;
    ac = new AbortController();
    const sse = (async () => {
      try {
        const r = await fetch('http://127.0.0.1:' + PORT + '/api/events?id=' + sid + '&t=' + TOKEN, { signal: ac.signal });
        const rd = r.body.getReader(), dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await rd.read();
          if (done) break;
          buf += dec.decode(value);
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const l = buf.slice(0, i); buf = buf.slice(i + 1);
            if (!l.startsWith('data: ')) continue;
            try {
              const o = JSON.parse(l.slice(6));
              evs.push(o);
              if (o.type === 'kloni' && o.subtype === 'reset' && o.info) resetInfo = o.info;
              if (o.type === 'result') turnResults++;
            } catch (e) { /* ignore */ }
          }
        }
      } catch (e) { /* coupe */ }
    })();
    for (let i = 0; i < 30 && !resetInfo; i++) await sleep(100);
    check(!!(resetInfo && resetInfo.opencode === true && resetInfo.empty === true), 'avant 1er message : opencode=true et empty=true (malgre pre-chauffage)', JSON.stringify(resetInfo));

    // Changement d'effort a chaud avant le 1er tour
    const ce = await api('/api/control', { id: sid, effort: 'low' });
    check(!!ce.ok, 'changement effort=low accepte');

    const tSend1 = Date.now();
    const r1 = await api('/api/send', { id: sid, text: 'Ne lis aucun fichier. Lance juste la commande shell `echo opencode_kd_ok` et reponds uniquement OK.' });
    check(!!r1.ok, 'tour 1 OpenCode envoye (Google AI Ultra Neon)');
    for (let i = 0; i < 120 && turnResults < 1; i++) await sleep(500);
    const dt1 = (Date.now() - tSend1) / 1000;
    check(turnResults >= 1 && dt1 < 45, 'tour 1 Neon + Bash termine en ' + dt1.toFixed(1) + 's (< 45s, pre-chauffe ' + ((tSend1 - tCreate) / 1000).toFixed(1) + 's avant)');

    const hasStreamText = evs.some(e => e.type === 'stream_event' && e.event && e.event.delta && e.event.delta.type === 'text_delta');
    check(hasStreamText, 'streaming texte en direct (text_delta)');
    const bashUse = evs.flatMap(e => (e.type === 'assistant' && e.message && e.message.content) || []).find(c => c.type === 'tool_use' && c.name === 'Bash');
    check(!!(bashUse && /opencode_kd_ok/.test((bashUse.input && bashUse.input.command) || '')), 'outil shell mappe en Bash avec vraie commande', JSON.stringify(bashUse));
    const bashRes = evs.flatMap(e => (e.type === 'user' && e.message && e.message.content) || []).find(c => c.type === 'tool_result' && bashUse && c.tool_use_id === bashUse.id);
    check(!!(bashRes && /opencode_kd_ok/.test(String(bashRes.content || ''))), 'sortie Bash contient le vrai stdout (pas rawOutput.metadata)', JSON.stringify(bashRes));

    // 4. Statut + 2e tour Neon chaud (doit etre tres rapide, 0 snapshot)
    const st1 = await api('/api/status?id=' + sid);
    check(st1.opencode === true && st1.ctx && st1.ctx.used > 0, '/api/status opencode=true + ctx.used > 0 (' + JSON.stringify(st1.ctx) + ')', JSON.stringify(st1));

    const tSend2 = Date.now();
    const r2 = await api('/api/send', { id: sid, text: 'Reponds juste NEON_FAST sans lancer d outil.' });
    check(!!r2.ok, 'tour 2 OpenCode envoye (Neon chaud)');
    for (let i = 0; i < 120 && turnResults < 2; i++) await sleep(250);
    const dt2 = (Date.now() - tSend2) / 1000;
    check(turnResults >= 2 && dt2 < 20, 'tour 2 Neon chaud termine rapidement en ' + dt2.toFixed(1) + 's (< 20s)');

    // 5. Switch a chaud vers Hydrogen + 3e tour ultra rapide
    const ctl = await api('/api/control', { id: sid, model: 'google-ai-plan/gemini-4-hydrogen', effort: 'low', mode: 'plan' });
    check(!!ctl.ok, 'changement a chaud model=Hydrogen + effort=low + mode=plan');
    const st2 = await api('/api/status?id=' + sid);
    check(st2.model === 'OpenCode · Hydrogen' && st2.ocUltra === true, '/api/status apres switch = "OpenCode · Hydrogen"', JSON.stringify(st2));

    const tSend3 = Date.now();
    const r3 = await api('/api/send', { id: sid, text: 'Reponds juste HYDRO_OK.' });
    check(!!r3.ok, 'tour 3 OpenCode envoye (Hydrogen)');
    for (let i = 0; i < 160 && turnResults < 3; i++) await sleep(250);
    const dt3 = (Date.now() - tSend3) / 1000;
    check(turnResults >= 3 && dt3 < 35, 'tour 3 Hydrogen termine en ' + dt3.toFixed(1) + 's (< 35s)');

    // 6. Preuve dans opencode.db : 0 snapshot git cree sur cette session (cause des blocages 45-60 s)
    const { execFileSync } = require('child_process');
    const sessSaved = JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8'));
    const ocThread = ((sessSaved || []).find(x => x.id === sid) || {}).codexThread || '';
    const ocDb = path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db');
    if (ocThread && fs.existsSync(ocDb)) {
      const snOut = execFileSync('python3', ['-c',
        'import sqlite3,json,sys; con=sqlite3.connect(sys.argv[1]); rows=con.execute("SELECT data FROM session_message WHERE session_id=?",(sys.argv[2],)).fetchall(); print(sum(1 for (r,) in rows if json.loads(r).get("snapshot")))',
        ocDb, ocThread
      ], { encoding: 'utf8' }).trim();
      check(snOut === '0', 'opencode.db confirme 0 snapshot git sur ' + ocThread, 'snapshots=' + snOut);
    }

    // 7. Verification statique des libelles UI (aucun "Codex" sur OpenCode)
    const baseJs = fs.readFileSync(path.join(ROOT, 'web/js/01-base.js'), 'utf8');
    const infoJs = fs.readFileSync(path.join(ROOT, 'web/js/13-panneau-dinformations-a-droite.js'), 'utf8');
    const quotaJs = fs.readFileSync(path.join(ROOT, 'web/js/61-part-du-quota.js'), 'utf8');
    check(/s\.opencode\s*\?\s*'OpenCode'/.test(baseJs), 'UI 01-base.js aiName() retourne "OpenCode"');
    check(/\(Google\|OpenCode\|Codex\)/.test(infoJs) && /d\.opencode \|\| \(s && s\.opencode\)/.test(infoJs), 'UI 13-panneau-droit gere OpenCode (badge + Contexte + compte)');
    check(/Bonus Ultra/.test(quotaJs), 'UI 61-part-du-quota.js affiche Bonus Ultra / Gratuit pour OpenCode');

    ac.abort();
    await sse;
  } catch (e) {
    fails++; console.error('EXCEPTION:', e);
  } finally {
    try { ac && ac.abort(); } catch (e) { /* ignore */ }
    try { srv && srv.kill(); } catch (e) { /* ignore */ }
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* ignore */ } process.exit(fails ? 1 : 0); }, 800);
  }
  console.log('\n' + (fails ? 'ECHEC : ' + fails + ' probleme(s)' : 'TOUT OK (opencode acp bout en bout)'));
})();
