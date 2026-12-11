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

    // 3. Creation d'une session OpenCode ACP + SSE + tour reel avec outil Bash
    const ns = await api('/api/new', { engine: 'opencode', model: 'opencode/big-pickle', mode: 'bypassPermissions', cwd: ROOT, title: 'Test OpenCode ACP' });
    check(!!ns.id, 'session OpenCode creee (' + ns.id + ')', JSON.stringify(ns));
    const sid = ns.id;

    const evs = [];
    let turnResults = 0;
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
              if (o.type === 'result') turnResults++;
            } catch (e) { /* ignore */ }
          }
        }
      } catch (e) { /* coupe */ }
    })();
    await sleep(300);

    const r1 = await api('/api/send', { id: sid, text: 'Lance la commande shell `echo opencode_kd_ok` et reponds uniquement OK.' });
    check(!!r1.ok, 'tour 1 OpenCode envoye');
    for (let i = 0; i < 120 && turnResults < 1; i++) await sleep(500);
    check(turnResults >= 1, 'tour 1 OpenCode termine');

    const hasStreamText = evs.some(e => e.type === 'stream_event' && e.event && e.event.delta && e.event.delta.type === 'text_delta');
    check(hasStreamText, 'streaming texte en direct (text_delta)');
    const bashUse = evs.flatMap(e => (e.type === 'assistant' && e.message && e.message.content) || []).find(c => c.type === 'tool_use' && c.name === 'Bash');
    check(!!(bashUse && /opencode_kd_ok/.test((bashUse.input && bashUse.input.command) || '')), 'outil shell mappe en Bash avec vraie commande', JSON.stringify(bashUse));
    const bashRes = evs.flatMap(e => (e.type === 'user' && e.message && e.message.content) || []).find(c => c.type === 'tool_result' && bashUse && c.tool_use_id === bashUse.id);
    check(!!(bashRes && /opencode_kd_ok/.test(String(bashRes.content || ''))), 'sortie Bash contient le vrai stdout (pas rawOutput.metadata)', JSON.stringify(bashRes));

    // 4. Statut + changement a chaud de modele
    const st1 = await api('/api/status?id=' + sid);
    check(st1.opencode === true && st1.ctx && st1.ctx.used > 0, '/api/status opencode=true + ctx.used > 0 (' + JSON.stringify(st1.ctx) + ')', JSON.stringify(st1));
    const ctl = await api('/api/control', { id: sid, model: 'opencode/deepseek-v4.1-flash-free', mode: 'plan' });
    check(!!ctl.ok, 'changement a chaud model + mode=plan');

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
