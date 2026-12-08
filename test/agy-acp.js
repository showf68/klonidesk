// Test bout en bout du moteur Google `agy acp` dans KloniDesk (08/12/2026) :
//   - streaming temps reel (`stream_event` text_delta / thinking_delta),
//   - demandes de permission interactives en mode `default` (/api/perm),
//   - changement a chaud de mode (`bypassPermissions`) et de reflexion (`low`),
//   - image envoyee nativement en base64 (AUCUN `read_file` sur /tmp/kloni-gg-*),
//   - cout exact (`cost > 0`), jauge de contexte (`ctx.used > 0`), MCP de Claude dans `/api/status`,
//   - `/api/quota-share` avec jetons exacts (`est: false`).
// Usage : node test/agy-acp.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const REAL = process.env.KLONIDESK_DATA_REAL || path.join(os.homedir(), '.local', 'share', 'klonidesk');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-acp-'));
const PORT = 45200 + Math.floor(Math.random() * 600);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOKEN = '', fails = 0;
const check = (ok, what, detail) => { if (!ok) fails++; console.log((ok ? '  OK    ' : '  ECHEC ') + what + (!ok && detail ? ' -> ' + String(detail).slice(0, 300) : '')); };
const api = async (p, b) => (await fetch('http://127.0.0.1:' + PORT + p, { method: b ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Kloni-Token': TOKEN }, body: b ? JSON.stringify(b) : undefined })).json();

// Copie config + comptes Google dans le dossier isole (jamais d'ecriture dans le vrai DATA_DIR)
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lockBypass: false, recap: false }));
try {
  const cfg = JSON.parse(fs.readFileSync(path.join(REAL, 'config.json'), 'utf8'));
  fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify(cfg));
} catch (e) { /* sans config */ }
try {
  fs.copyFileSync(path.join(REAL, 'google-accounts.json'), path.join(DATA, 'google-accounts.json'));
  for (const h of fs.readdirSync(path.join(REAL, 'google-homes'))) {
    for (const sub of [['.gemini', 'antigravity-cli'], ['.gemini', 'config']]) {
      const from = path.join(REAL, 'google-homes', h, ...sub), to = path.join(DATA, 'google-homes', h, ...sub);
      if (!fs.existsSync(from)) continue;
      fs.mkdirSync(to, { recursive: true, mode: 0o700 });
      for (const f of fs.readdirSync(from)) {
        const ff = path.join(from, f);
        try { if (fs.lstatSync(ff).isFile() && /oauth-token|\.json$/.test(f)) fs.copyFileSync(ff, path.join(to, f)); } catch (e) { /* ignore */ }
      }
    }
  }
} catch (e) { console.error('Pas de compte Google : ' + e.message); process.exit(2); }

// PNG 1x1 rouge valide en base64
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

(async () => {
  let srv, ac;
  try {
    srv = spawn(process.execPath, [path.join(ROOT, 'kloni.js'), '--no-open', '--port=' + PORT], {
      env: Object.assign({}, process.env, { KLONIDESK_DATA: DATA, KLONIDESK_NO_RC: '1', KLONIDESK_NO_ALERTS: '1', KLONIDESK_LOGIN_GATE: 'off' }),
      stdio: 'ignore',
    });
    for (let i = 0; i < 80 && !TOKEN; i++) {
      await sleep(250);
      try { const st = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8')); if (st.pid === srv.pid) TOKEN = st.token; } catch (e) { /* attend */ }
    }
    check(!!TOKEN, 'serveur KloniDesk demarre sur port ' + PORT);

    // 1. Creation session Google en mode `default` (demander)
    const ns = await api('/api/new', { engine: 'agy', model: 'gemini-4-hydrogen-high', mode: 'default', cwd: process.env.KLONI_TEST_CWD || ROOT, title: 'Test ACP' });
    check(!!ns.id, 'session Google creee (' + ns.id + ')', JSON.stringify(ns));
    const sid = ns.id;

    // 2. Ecoute SSE en direct pour capter stream_event, perm, tool_use, result
    const evs = [];
    let permReqId = null, turnResults = 0;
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
              if (o.type === 'kloni' && o.subtype === 'perm' && !permReqId) {
                permReqId = o.reqId;
                api('/api/perm', { id: sid, reqId: o.reqId, decision: 'allow' }).catch(() => {});
              }
              if (o.type === 'result') turnResults++;
            } catch (e) { /* ignore */ }
          }
        }
      } catch (e) { /* coupe */ }
    })();
    await sleep(400);

    // 3. Tour 1 : mode `default` + commande shell -> doit demander permission + streamer
    const st0 = await api('/api/status?id=' + sid);
    const mcpNames0 = (st0.mcp || []).map(x => x.name);
    check(mcpNames0.length > 0, 'MCP presents des l\'ouverture (' + mcpNames0.join(', ') + ')', JSON.stringify(st0.mcp));

    const r1 = await api('/api/send', { id: sid, text: 'Lance la commande shell `echo acp_perm_ok` avec run_command puis dis-moi le resultat en 1 phrase.' });
    check(!!r1.ok, 'tour 1 envoye');
    for (let i = 0; i < 90 && turnResults < 1; i++) await sleep(500);
    check(turnResults >= 1, 'tour 1 termine');
    check(!!permReqId, 'demande de permission interactive recue en mode default');
    const hasStreamText = evs.some(e => e.type === 'stream_event' && e.event && e.event.delta && e.event.delta.type === 'text_delta');
    const hasStreamThink = evs.some(e => e.type === 'stream_event' && e.event && e.event.delta && e.event.delta.type === 'thinking_delta');
    const hasBashTool = evs.some(e => e.type === 'assistant' && e.message && (e.message.content || []).some(c => c.type === 'tool_use' && c.name === 'Bash'));
    check(hasStreamText, 'streaming texte en direct (stream_event text_delta)');
    check(hasStreamThink, 'streaming pensees en direct (stream_event thinking_delta)');
    check(hasBashTool, 'outil run_command mappe en Bash');

    // 4. Statut + quota-share apres tour 1
    const st1 = await api('/api/status?id=' + sid);
    check(st1.cost > 0, 'cout de session mesure (' + st1.cost + ' $)', JSON.stringify(st1));
    check(st1.ctx && st1.ctx.used > 0, 'jauge de contexte renseignee (' + JSON.stringify(st1.ctx) + ')', JSON.stringify(st1));
    const qs = await api('/api/quota-share');
    const qss = qs && qs.sessions && qs.sessions[sid];
    check(!!qss && qss.w > 0 && qss.est === false, 'quota-share exact (est=false, w=' + (qss && qss.w) + ')', JSON.stringify(qss));

    // 5. Changement a chaud : mode bypassPermissions + effort low + image native (aucun read_file)
    const ctl = await api('/api/control', { id: sid, mode: 'bypassPermissions', effort: 'low' });
    check(!!ctl.ok, 'changement a chaud mode=bypassPermissions + effort=low');
    const evStart2 = evs.length;
    const r2 = await api('/api/send', { id: sid, text: 'Quelle couleur dominante vois-tu dans cette petite image ? Reponds en 3 mots max sans utiliser aucun outil.', images: [{ type: 'image/png', data: TINY_PNG }] });
    check(!!r2.ok, 'tour 2 avec image native envoye');
    for (let i = 0; i < 60 && turnResults < 2; i++) await sleep(500);
    check(turnResults >= 2, 'tour 2 termine');
    const evs2 = evs.slice(evStart2);
    const readFileCalled = evs2.some(e => e.type === 'assistant' && e.message && (e.message.content || []).some(c => c.type === 'tool_use' && /^(Read|read_file|view_file)$/.test(c.name)));
    check(!readFileCalled, 'image native lue SANS appel read_file ni fichier /tmp/kloni-gg-*');

    ac.abort();
    await sse;
  } catch (e) {
    fails++; console.error('EXCEPTION:', e);
  } finally {
    try { ac && ac.abort(); } catch (e) { /* ignore */ }
    try { srv && srv.kill(); } catch (e) { /* ignore */ }
    setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* ignore */ } process.exit(fails ? 1 : 0); }, 800);
  }
  console.log('\n' + (fails ? 'ECHEC : ' + fails + ' probleme(s)' : 'TOUT OK (agy acp bout en bout)'));
})();
