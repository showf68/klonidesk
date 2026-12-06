'use strict';
// ---------- Relecteur automatique du « tu peux fermer » (29/11, « go tout ») ----------
// Mesure 23/11 : 42 « tu peux fermer » faux sur 139 en 3 jours. Quand Claude conclut « tu peux fermer », un 2e regard (Haiku,
// meme chemin que le fil de session : CLI = quota de l'abonnement, dossier vide, aucun outil, aucun MCP) relit la demande et la
// reponse. S'il voit un reste (decision ou GO attendu, brouillon a valider, preuve absente, travail promis pour plus tard), le
// bouton « Fermer » est retire et une ligne « 🔎 Relecteur » explique pourquoi. Rien si tout va bien. Idee : agent-os « Analyst ».
// 04/12 (l’auteur : « ce relecteur m'enerve, par defaut je veux pouvoir fermer ») : DESACTIVE PAR DEFAUT, opt-in SETTINGS.relecteur === true.
// Raison : il retirait le bouton Fermer sur un faux doute (NivutBox 03/12) ; les vraies gardes sont mecaniques (hooks Stop/PreToolUse du depot PROJET) et « Re-reflechir » reste a la demande.
const REL_SYS = 'Tu es un relecteur mefiant. ' + USER_NAME + ' ne lit pas tout : son assistant Claude vient de lui dire qu il peut FERMER la session '
  + '(plus rien ne l attend). On te donne le fil de la session, le dernier message de ' + USER_NAME + ' et la reponse finale de Claude. '
  + 'Le verdict est FAUX si : une question, un GO, une decision ou un brouillon attend encore ' + USER_NAME + ' ; une demande de ' + USER_NAME + ' n a pas ete faite ; '
  + 'Claude dit « fini » sans preuve (commande et resultat) ; Claude promet de faire quelque chose plus tard sans suivi planifie. '
  + 'L attente d un TIERS avec un suivi planifie est acceptable. '
  + 'ATTENTION : le RESUME DE SESSION peut etre en retard d un tour ; la REPONSE FINALE et les ACTIONS DU TOUR (commandes et resultats reels) font foi et priment sur lui. '
  + 'Une commande qui a rendu un resultat dans les ACTIONS DU TOUR EST une preuve. Ne doute que d un reste REEL que tu peux citer dans la reponse ou les actions ; en cas d incertitude, reponds {"ok":true}. '
  + 'Reponds UNIQUEMENT un objet JSON : {"ok":true} ou {"ok":false,"pourquoi":"une phrase courte en francais simple"}.';
function relecteurOn() { return SETTINGS.relecteur === true; }
// preuves du tour : les outils lances depuis le dernier message de l'utilisateur, avec le debut de leur resultat (le relecteur ne voyait QUE la reponse finale)
function relecteurActions(s) {
  const evs = []; for (let i = s.buffer.length - 1; i >= 0 && evs.length < 60; i--) { const e = s.buffer[i]; if (e.type === 'kloni' && e.subtype === 'user') break; evs.push(e); }
  const out = [], name = {};
  for (const e of evs.reverse()) {
    const c = e.message && Array.isArray(e.message.content) ? e.message.content : [];
    for (const b of c) {
      if (b.type === 'tool_use') { name[b.id] = b.name; const inp = b.input || {}; out.push('> ' + b.name + ' : ' + clip(inp.command || inp.file_path || inp.pattern || inp.query || JSON.stringify(inp), 220).replace(/\n/g, ' ')); }
      else if (b.type === 'tool_result') { const t = Array.isArray(b.content) ? b.content.map(x => x.text || '').join(' ') : String(b.content || ''); out.push('  resultat' + (b.is_error ? ' (ERREUR)' : '') + ' : ' + clip(t, 260).replace(/\n/g, ' | ')); }
    }
  }
  return out.slice(-30).join('\n');
}
function relecteurTurn(s, userText, result, tries) {
  if (!relecteurOn() || !s.canClose || s.engine === 'codex' || !String(result || '').trim()) return;
  const turnAt = s.lastTurnAt;
  // le resume du tour est calcule en meme temps : attendre qu'il soit fini, sinon le relecteur lit celui du tour PRECEDENT (bug 30/11 : « envoi non verifie » alors qu'il l'etait)
  if ((s.recapBusy || s.recapNext) && (tries || 0) < 30) { setTimeout(() => { if (sessions.get(s.id) === s && s.lastTurnAt === turnAt) relecteurTurn(s, userText, result, (tries || 0) + 1); }, 2500); return; }
  const r = typeof recapGet === 'function' ? recapGet(s) : { ou: '' };
  const acts = relecteurActions(s), input = 'RESUME DE SESSION (peut etre en retard) :\n' + (r.ou || '(inconnu)') + '\n\nDERNIER MESSAGE DE ' + USER_NAME.toUpperCase() + ' :\n' + clip(userText || '(sans texte)', 2000) + '\n\nACTIONS DU TOUR (preuves) :\n' + (acts || '(aucune)') + '\n\nREPONSE FINALE DE CLAUDE :\n' + clip(result, 5000);
  try { fs.mkdirSync(RECAP_CWD, { recursive: true }); } catch (e) { /* existe */ }
  const env = Object.assign({}, process.env, accEnv(accActive())); for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const p = spawn(CLAUDE, ['-p', '--model', 'haiku', '--output-format', 'json', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--tools', '', '--system-prompt', REL_SYS], { cwd: RECAP_CWD, windowsHide: true, env });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.on('error', e => log('relecteur', s.id, e.message));
  const kill = setTimeout(() => { try { p.kill(); } catch (e) { /* fini */ } }, 90000);
  p.on('close', () => {
    clearTimeout(kill);
    try {
      const j = JSON.parse(out), o = JSON.parse((String(j.result || '').match(/\{[\s\S]*\}/) || ['{}'])[0]);
      log('relecteur', s.id, o.ok === false ? 'DOUTE' : 'ok', 'cout', (Number(j.total_cost_usd) || 0).toFixed(5));
      // la session a bouge entre-temps (nouveau message) : l'avis ne vaut plus
      if (o.ok === false && sessions.get(s.id) === s && s.lastTurnAt === turnAt && s.status !== 'working' && s.canClose) {
        const why = String(o.pourquoi || 'il reste peut-etre quelque chose').slice(0, 300);
        s.canClose = false; s.reviewNote = why;
        emit(s, { type: 'kloni', subtype: 'review', text: '🔎 Relecteur : ⚠️ « tu peux fermer » douteux - ' + why });
        broadcastList();
      }
    } catch (e) { log('relecteur', s.id, 'reponse illisible', out.slice(0, 160)); }
  });
  p.stdin.end(input);
}
