'use strict';
// ---------- Reglages de chaque moteur (12/12) : un bel ecran par programme (Claude Code, Codex, Google, OpenCode) ----------
// Formulaire des reglages connus + editeur du fichier complet (avance). Ecrit dans le VRAI fichier de reglages du programme.
const REG_CAT = {
  claude: [
    ['Général', [
      { k: 'model', t: 'select', l: 'Modèle par défaut', h: 'Alias ou nom complet (vide = celui du compte)', o: ['', 'opus', 'sonnet', 'haiku', 'opusplan'], free: true },
      { k: 'language', t: 'text', l: 'Langue des réponses', h: 'Ex. français' },
      { k: 'outputStyle', t: 'text', l: 'Style de sortie', h: 'Default, Explanatory, Learning…' },
      { k: 'alwaysThinkingEnabled', t: 'bool', l: 'Réflexion toujours active', h: 'Claude réfléchit avant chaque réponse' },
      { k: 'includeCoAuthoredBy', t: 'bool', l: 'Ajouter « Co-Authored-By Claude » aux commits', h: '' },
      { k: 'spinnerTipsEnabled', t: 'bool', l: 'Astuces pendant l’attente', h: '' },
      { k: 'cleanupPeriodDays', t: 'num', l: 'Garder les conversations (jours)', h: 'Au-delà, les anciens journaux sont effacés par Claude Code' }
    ]],
    ['Permissions et sécurité', [
      { k: 'permissions.defaultMode', t: 'select', l: 'Mode de permission par défaut', h: 'default = demande, acceptEdits = accepte les modifications, plan = lecture seule, bypassPermissions = tout autorisé', o: ['', 'default', 'acceptEdits', 'plan', 'bypassPermissions'] },
      { k: 'permissions.allow', t: 'list', l: 'Toujours autorisé', h: 'Une règle par ligne, ex. Bash(git status:*)' },
      { k: 'permissions.deny', t: 'list', l: 'Toujours refusé', h: 'Une règle par ligne, ex. Read(./.env)' },
      { k: 'disableAllHooks', t: 'bool', l: 'Désactiver tous les hooks', h: 'Les hooks sont des commandes lancées automatiquement' }
    ]],
    ['Outils (MCP)', [
      { k: 'enableAllProjectMcpServers', t: 'bool', l: 'Activer tous les MCP des projets', h: 'Sinon Claude Code demande avant chaque nouveau serveur' }
    ]]
  ],
  codex: [
    ['Général', [
      { k: 'model', t: 'text', l: 'Modèle', h: 'Ex. gpt-5…' },
      { k: 'model_reasoning_effort', t: 'select', l: 'Effort de réflexion', h: '', o: ['', 'minimal', 'low', 'medium', 'high'] },
      { k: 'approval_policy', t: 'select', l: 'Quand demander l’autorisation', h: 'untrusted = presque toujours, on-request = à la demande du modèle, never = jamais', o: ['', 'untrusted', 'on-failure', 'on-request', 'never'] },
      { k: 'sandbox_mode', t: 'select', l: 'Accès aux fichiers (bac à sable)', h: 'read-only = lecture, workspace-write = écrit dans le dossier, danger-full-access = tout', o: ['', 'read-only', 'workspace-write', 'danger-full-access'] }
    ]]
  ],
  google: [
    ['Général', [
      { k: 'allowNonWorkspaceAccess', t: 'bool', l: 'Accès hors du dossier de travail', h: '' },
      { k: 'artifactReviewPolicy', t: 'select', l: 'Relecture des fichiers produits', h: 'always-proceed = continue sans demander', o: ['', 'always-proceed', 'request-review', 'agent-decides'], free: true },
      { k: 'queuedMessages', t: 'select', l: 'Messages envoyés pendant le travail', h: 'send-immediately = injectés tout de suite', o: ['', 'send-immediately', 'queue'], free: true },
      { k: 'trustedWorkspaces', t: 'list', l: 'Dossiers de confiance', h: 'Un chemin par ligne' }
    ]]
  ],
  opencode: [
    ['Général', [
      { k: 'model', t: 'text', l: 'Modèle', h: 'Ex. google/gemini-…' },
      { k: 'small_model', t: 'text', l: 'Petit modèle (titres, résumés)', h: '' },
      { k: 'theme', t: 'text', l: 'Thème', h: '' },
      { k: 'autoupdate', t: 'bool', l: 'Mises à jour automatiques', h: '' },
      { k: 'share', t: 'select', l: 'Partage des conversations', h: 'manual = jamais sauf demande, disabled = interdit', o: ['', 'manual', 'auto', 'disabled'] }
    ]]
  ]
};
const REG_INTRO = {
  claude: 'Comment Claude Code se comporte : modèle, autorisations, plugins et outils connectés. S’applique aux nouvelles sessions.',
  codex: 'Comment Codex (ChatGPT) travaille : modèle, effort de réflexion, autorisations et accès aux fichiers.',
  google: 'Réglages d’Antigravity (Gemini) : accès aux fichiers, relecture des fichiers produits, messages en cours de travail.',
  opencode: 'Réglages d’OpenCode : modèles, thème, mises à jour et partage des conversations.'
};
const REG_LOGO = { claude: '✳️', codex: '◎', google: '✦', opencode: '⌘' };
function regGet(o, path) { let x = o; for (const k of path.split('.')) { if (x == null || typeof x !== 'object') return undefined; x = x[k]; } return x; }
function regSet(o, path, v) {
  const ks = path.split('.'); let x = o;
  for (let i = 0; i < ks.length - 1; i++) { if (x[ks[i]] == null || typeof x[ks[i]] !== 'object') { if (v === undefined) return; x[ks[i]] = {}; } x = x[ks[i]]; }
  if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete x[ks[ks.length - 1]]; else x[ks[ks.length - 1]] = v;
}
// TOML : seulement les cles du niveau racine (avant la premiere [table])
function tomlGet(text, key) { const head = text.split(/^\s*\[/m)[0]; const m = head.match(new RegExp('^\\s*' + key + '\\s*=\\s*(.+?)\\s*$', 'm')); if (!m) return undefined; return m[1].replace(/^"(.*)"$/, '$1'); }
function tomlSet(text, key, v) {
  const idx = text.search(/^[ \t]*\[/m), head = idx < 0 ? text : text.slice(0, idx), rest = idx < 0 ? '' : text.slice(idx); // cle de NIVEAU RACINE : avant la 1re [table] (meme si le fichier commence par une table)
  let h = head.replace(new RegExp('^[ \\t]*' + key + '[ \\t]*=.*(\\r?\\n|$)', 'm'), '');
  const had = h.trim().length > 0; if (!had) h = '';
  if (v !== undefined && v !== '') { h = (h && !h.endsWith('\n') ? h + '\n' : h) + key + ' = "' + String(v).replace(/["\\]/g, '') + '"\n'; if (!had && rest) h += '\n'; }
  else if (!had && head.trim() === '' ) h = head;
  return h + rest;
}
async function openEngineSettings(engine) {
  const old = document.getElementById('regov'); if (old) old.remove();
  const ov = document.createElement('div'); ov.id = 'regov';
  ov.innerHTML = '<div class="rgbox eng-' + engine + '"><header><span class="rglogo">' + (REG_LOGO[engine] || '⚙') + '</span><div><b class="rgt">Réglages</b><small class="rgi"></small><small class="rgf"></small></div><button type="button" class="rgx" aria-label="Fermer">\u2715</button></header><div class="rgbody">Chargement…</div><footer><span class="rgmsg"></span><button type="button" class="rgcancel">Fermer</button><button type="button" class="rgsave">Enregistrer</button></footer></div>';
  document.body.appendChild(ov);
  const close = () => ov.remove(); ov.querySelector('.rgx').onclick = close; ov.querySelector('.rgcancel').onclick = close; ov.onclick = e => { if (e.target === ov) close(); };
  let d; try { d = await api('/api/reglages/get?engine=' + encodeURIComponent(engine)); } catch (e) { d = { error: e.message }; }
  const body = ov.querySelector('.rgbody'), msg = ov.querySelector('.rgmsg');
  if (!d || !d.ok) { body.textContent = 'Impossible de lire les réglages : ' + ((d && d.error) || '?'); return; }
  ov.querySelector('.rgt').textContent = 'Réglages de ' + d.name; ov.querySelector('.rgi').textContent = REG_INTRO[engine] || ''; ov.querySelector('.rgf').textContent = 'Fichier : ' + d.file + (d.exists ? '' : ' (pas encore créé)');
  const isJson = d.kind === 'json'; let obj = isJson ? (d.data || {}) : null, text = d.text || '', badJson = isJson && d.data === null;
  if (isJson && d.data === null) { body.innerHTML = '<p class="rgwarn">Le fichier n’est pas un JSON valide : modifiez-le dans l’éditeur ci-dessous.</p>'; }
  const cat = REG_CAT[engine] || [];
  let h = '';
  for (const [title, fields] of cat) {
    h += '<section class="rgsec"><h4>' + esc(title) + '</h4>';
    fields.forEach((f, i) => {
      const cur = isJson ? regGet(obj, f.k) : tomlGet(text, f.k), id = 'rgf-' + title.length + '-' + i + '-' + f.k.replace(/\W/g, '_');
      let ctl = '';
      if (f.t === 'bool') ctl = '<label class="rgsw"><input type="checkbox" data-k="' + esc(f.k) + '" data-t="bool"' + (cur === true || cur === 'true' ? ' checked' : '') + '><i></i></label>';
      else if (f.t === 'select') { const opts = f.o.slice(); if (cur && !opts.includes(String(cur))) opts.push(String(cur)); ctl = '<select data-k="' + esc(f.k) + '" data-t="text">' + opts.map(o => '<option value="' + esc(o) + '"' + (String(cur == null ? '' : cur) === o ? ' selected' : '') + '>' + esc(o || '(par défaut)') + '</option>').join('') + '</select>'; }
      else if (f.t === 'num') ctl = '<input type="number" min="1" data-k="' + esc(f.k) + '" data-t="num" value="' + esc(cur == null ? '' : cur) + '">';
      else if (f.t === 'list') ctl = '<textarea rows="3" data-k="' + esc(f.k) + '" data-t="list" spellcheck="false">' + esc(Array.isArray(cur) ? cur.join('\n') : '') + '</textarea>';
      else ctl = '<input type="text" data-k="' + esc(f.k) + '" data-t="text" value="' + esc(cur == null ? '' : cur) + '" spellcheck="false">';
      h += '<div class="rgrow"><div class="rgl"><label>' + esc(f.l) + '</label>' + (f.h ? '<small>' + esc(f.h) + '</small>' : '') + '</div><div class="rgc">' + ctl + '</div></div>';
    });
    h += '</section>';
  }
  if (engine === 'claude' && d.extras) {
    h += '<section class="rgsec"><h4>Plugins et outils connectés</h4>';
    if (!d.extras.plugins.length) h += '<p class="rgnote">Aucun plugin installé.</p>';
    for (const p of d.extras.plugins) h += '<div class="rgplug"><b>' + esc(p.name) + '</b>' + (p.author ? ' <em>' + esc(p.author) + '</em>' : '') + '<p>' + esc(p.description || '') + '</p>' + (p.mcp && p.mcp.length ? '<p class="rgmcp">Outils : ' + p.mcp.map(esc).join(', ') + '</p>' : '') + (p.synced ? '<p class="rgnote">Synchronisé depuis votre compte claude.ai : il se désactive dans les réglages de claude.ai (Connecteurs / Plugins), pas ici.</p>' : '') + '</div>';
    h += '</section>';
  }
  h += '<section class="rgsec"><h4>Avancé : fichier complet</h4><p class="rgnote">Le contenu exact du fichier de réglages. Une copie est gardée (.kloni-bak) avant chaque enregistrement.</p><textarea class="rgraw" rows="12" spellcheck="false">' + esc(isJson && !badJson ? JSON.stringify(obj, null, 2) : text) + '</textarea></section>';
  body.innerHTML = (d.data === null && isJson ? body.innerHTML : '') + h;
  const raw = body.querySelector('.rgraw');
  // Seuls les champs que VOUS avez modifies dans le formulaire sont appliques (sinon le formulaire ecraserait vos edits de l'editeur complet)
  const stateOf = c => c.dataset.t === 'bool' ? String(c.checked) : c.value;
  let init = new Map(); const snap = () => { init = new Map(); body.querySelectorAll('[data-k]').forEach(c => init.set(c, stateOf(c))); }; snap();
  const readForm = () => {
    if (isJson) { let o; try { o = JSON.parse(raw.value || '{}'); } catch (e) { return { error: 'JSON invalide dans l’éditeur : ' + e.message }; } obj = o; } else text = raw.value;
    body.querySelectorAll('[data-k]').forEach(c => {
      if (stateOf(c) === init.get(c)) return;
      const k = c.dataset.k, t = c.dataset.t; let v;
      if (t === 'bool') v = c.checked; else if (t === 'num') v = c.value === '' ? undefined : Number(c.value); else if (t === 'list') v = c.value.split('\n').map(x => x.trim()).filter(Boolean); else v = c.value.trim() === '' ? undefined : c.value.trim();
      if (isJson) regSet(obj, k, v); else text = tomlSet(text, k, v);
    });
    return { text: isJson ? JSON.stringify(obj, null, 2) + '\n' : text };
  };
  // un champ modifie a la main dans l'editeur complet doit gagner sur le formulaire : on resynchronise le formulaire a l'edition
  ov.querySelector('.rgsave').onclick = async () => {
    const r = readForm(); if (r.error) { msg.textContent = r.error; msg.className = 'rgmsg ko'; return; }
    msg.textContent = 'Enregistrement…'; msg.className = 'rgmsg';
    let res; try { res = await api('/api/reglages/set', { engine, text: r.text }); } catch (e) { res = { error: e.message }; }
    if (res && res.ok) { msg.textContent = '✓ Enregistré. Les nouvelles sessions en tiennent compte.'; msg.className = 'rgmsg ok'; raw.value = r.text; snap(); }
    else { msg.textContent = 'Échec : ' + ((res && res.error) || '?'); msg.className = 'rgmsg ko'; }
  };
}
