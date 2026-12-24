'use strict';
// ---------- Fil de la session : chaque etape resumee en une ligne + « ou on en est », par Haiku ----------
// Lance par la CLI Claude Code (claude -p) = le QUOTA de l'abonnement du compte actif, jamais l'API payante.
// En arriere-plan apres chaque tour : la session n'attend pas, Claude ne voit rien (contexte intact).
// Appel le plus leger possible : dossier vide, aucun outil, aucun MCP, aucun reglage, consigne courte
// (mesure 17/11 : ~960 jetons en entree, ~2 s, 0,0002 $ au tarif API).
// Abonnement Claude fini : meme resume par Gemini Helium sur l'abonnement Google, sans outil (23/12 : ~5 s, 0,002 % de la semaine Google par resume).
const RECAP_DIR = path.join(DATA_DIR, 'recaps');
const RECAP_CWD = path.join(DATA_DIR, 'recap-cwd');
const RECAP_SYS = 'Tu tiens le fil d une session de travail entre ' + USER_NAME + ' et son assistant de programmation Claude. '
  + 'On te donne le resume precedent, le dernier message de ' + USER_NAME + ' et la reponse de Claude. '
  + 'Reponds UNIQUEMENT un objet JSON {"etape":"...","ou":"..."}. '
  + 'etape = ce tour en UNE ligne courte : ce qui etait demande -> ce qui a ete fait ou repondu. '
  + 'ou = ou en est TOUTE la session en 2 a 4 lignes courtes separees par des retours a la ligne : But, Fait, Reste (et ce qui attend ' + USER_NAME + ' s il y en a). '
  + 'Francais simple, sans jargon, sans markdown.';
function recapOn() { return SETTINGS.recap !== false; }
function recapGet(s) {
  if (s.recap) return s.recap;
  try { s.recap = JSON.parse(fs.readFileSync(path.join(RECAP_DIR, s.id + '.json'), 'utf8')); } catch (e) { s.recap = { ou: '', steps: [], cost: 0 }; }
  return s.recap;
}
function recapSave(s) { try { fs.mkdirSync(RECAP_DIR, { recursive: true }); writeLater(path.join(RECAP_DIR, s.id + '.json'), JSON.stringify(s.recap)); } catch (e) { log('fil', e.message); } }
const clip = (t, n) => { t = String(t || '').replace(/\s+\n/g, '\n').trim(); return t.length > n ? t.slice(0, n * 0.6) + '\n[...]\n' + t.slice(-n * 0.4) : t; };
// Fin d'un tour : resume en arriere-plan (un seul a la fois par session ; le plus recent attend son tour)
function recapTurn(s, userText, result) {
  if (!recapOn() || !String(result || '').trim()) return;
  if (s.recapBusy) { s.recapNext = [userText, result]; return; }
  s.recapBusy = true;
  const r = recapGet(s);
  const input = 'RESUME PRECEDENT :\n' + (r.ou || '(debut de session)') + '\n\nMESSAGE DE ' + USER_NAME.toUpperCase() + ' :\n' + clip(userText || '(sans texte)', 1500) + '\n\nREPONSE DE CLAUDE :\n' + clip(result, 3000);
  try { fs.mkdirSync(RECAP_CWD, { recursive: true }); } catch (e) { /* existe */ }
  const acc = accActive(), qui = (acc || {}).alias, env = Object.assign({}, process.env, accEnv(acc)); for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const google = claudeCut(qui) && sideHasGoogle() ? sideBuildSpawn({ provider: 'google', slug: 'gemini-helium-low' }, input, RECAP_SYS) : null;
  const p = google && google.cmd ? spawn(google.cmd, google.args, { cwd: RECAP_CWD, windowsHide: true, env: google.env, stdio: ['pipe', 'pipe', 'ignore'] })
    : spawn(CLAUDE, ['-p', '--model', 'haiku', '--output-format', 'json', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--tools', '', '--system-prompt', RECAP_SYS],
    { cwd: RECAP_CWD, windowsHide: true, env });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.on('error', e => log('fil', s.id, e.message));
  const done = () => {
    s.recapBusy = false;
    if (s.recapNext && sessions.get(s.id) === s) { const [u, t] = s.recapNext; s.recapNext = null; recapTurn(s, u, t); }
  };
  const kill = setTimeout(() => { try { p.kill(); } catch (e) { /* fini */ } }, 90000);
  p.on('close', () => {
    clearTimeout(kill);
    try {
      const last = JSON.parse(out.trim().split('\n').pop()), j = last.event === 'result' ? last.result : last, txt = String(j.result || j.response || '');
      if (j.is_error && SUB_CUT_RE.test(txt) && !claudeCut(qui)) { claudeCutSet(Date.now(), qui); s.recapNext = s.recapNext || [userText, result]; return done(); }
      const o = JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0]);
      if (o.etape) {
        if (!google) claudeCutSet(0, qui); // Claude repond de nouveau (reabonnement)
        r.steps.push({ t: Date.now(), user: String(userText || '').slice(0, 400), etape: String(o.etape).slice(0, 300) });
        if (r.steps.length > 200) r.steps.splice(0, r.steps.length - 200);
        if (o.ou) r.ou = String(o.ou).slice(0, 800);
        r.cost = (r.cost || 0) + (Number(j.total_cost_usd) || 0);
        r.by = google ? 'Gemini' : 'Haiku';
        recapSave(s);
        emit(s, { type: 'kloni', subtype: 'recap' }, false);
      }
      log('fil', s.id, 'cout', (Number(j.total_cost_usd) || 0).toFixed(5), 'jetons', (j.usage && (j.usage.input_tokens + (j.usage.cache_creation_input_tokens || 0) + (j.usage.cache_read_input_tokens || 0))) || '?');
    } catch (e) { log('fil', s.id, 'reponse illisible', out.slice(0, 200)); }
    done();
  });
  p.stdin.end(google ? '' : input); // Google recoit deja le texte en argument
}
