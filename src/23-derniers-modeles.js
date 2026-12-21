'use strict';
// ---------- Toujours la derniere version de chaque famille (19/11) ----------
// Fable etait FIGE sur claude-fable-5-1 (PC et serveur) alors que Fable 5.2 existait. Au demarrage puis toutes les 12 h :
// liste officielle /v1/models (connexion Claude active), et chaque modele de Parametres qui porte un identifiant d'une
// version PLUS ANCIENNE de sa famille passe a la plus recente (nom affiche compris). Codex : les boutons prennent deja la
// plus haute version de la liste de Codex (web/js/09). Verification manuelle : node tools/derniers-modeles.js
const mdlVer = s => (String(s).match(/(\d+(?:-\d+)*)/) || ['', '0'])[1].split('-').map(Number);
const mdlCmp = (a, b) => { const x = mdlVer(a), y = mdlVer(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
let modelsLatest = null; // { at, list:[{id,name}] }
async function modelsRefresh() {
  try {
    const toks = [];
    if (CONFIG.claudeToken === true) {
      if (process.env.CLAUDE_CODE_OAUTH_TOKEN) toks.push(process.env.CLAUDE_CODE_OAUTH_TOKEN);
      const listAccs = [accActive()].concat((ACC && Array.isArray(ACC.list) ? ACC.list : [])).filter(Boolean);
      const seen = new Set();
      for (const a of listAccs) {
        if (seen.has(a.alias)) continue;
        seen.add(a.alias);
        const c = accCreds(a) || {};
        if (c.accessToken && (!c.expiresAt || c.expiresAt > Date.now() + 30000)) toks.push(c.accessToken);
      }
      for (const a of listAccs) {
        const c = accCreds(a) || {};
        if (c.accessToken && !toks.includes(c.accessToken)) toks.push(c.accessToken);
      }
    }
    if (!toks.length) return;
    let list = null;
    for (const tok of toks) {
      const r = await fetch('https://api.anthropic.com/v1/models?limit=200', { headers: { Authorization: 'Bearer ' + tok, 'anthropic-beta': 'oauth-2025-04-20', 'anthropic-version': '2023-06-01', 'User-Agent': CLI_UA }, signal: AbortSignal.timeout(15000) });
      if (r.ok) { list = (await r.json()).data.map(m => ({ id: m.id, name: m.display_name || m.id })); break; }
      log('modeles', 'API ' + r.status);
    }
    if (!list) return;
    modelsLatest = { at: Date.now(), list };
    if (!Array.isArray(SETTINGS.models) || !SETTINGS.models.length) return;
    let changed = false;
    for (const m of SETTINGS.models) {
      if (!m.id || m.id === m.key) continue; // alias = deja la derniere version
      const fam = list.filter(x => new RegExp('-' + m.key + '(-|$)').test(x.id) && !/\d{8}$/.test(x.id)).sort((a, b) => mdlCmp(b.id, a.id))[0];
      if (fam && fam.id !== m.id && mdlCmp(fam.id, m.id) > 0) {
        log('modeles', m.key + ' : ' + m.id + ' -> ' + fam.id);
        m.id = fam.id; m.name = fam.name.replace(/^Claude\s+/, ''); changed = true;
      }
    }
    if (changed) { saveSettings(); if (typeof broadcastList === 'function') broadcastList(); }
  } catch (e) { log('modeles', e.message); }
}
// 09/12 : utilitaire complet pour le panneau Outils (« verifier & mettre a jour les derniers modeles » sur les 3 fournisseurs)
async function modelsStatusAndUpdate(apply) {
  const updated = [];
  // 1) Anthropic (Claude) : API /v1/models si jeton disponible, sinon liste locale
  if (apply || !modelsLatest || Date.now() - modelsLatest.at > 15 * 60000) {
    await modelsRefresh();
  }
  const curModels = (Array.isArray(SETTINGS.models) && SETTINGS.models.length ? SETTINGS.models : (typeof wtModels === 'function' ? wtModels() : [])).map(m => Object.assign({}, m));
  const apiList = (modelsLatest && modelsLatest.list) || [];
  const clItems = [];
  let clChanged = false;
  for (const key of ['fable', 'opus', 'sonnet', 'haiku']) {
    let cur = curModels.find(x => x.key === key);
    const fam = apiList.filter(x => new RegExp('-' + key + '(-|$)').test(x.id) && !/\d{8}$/.test(x.id)).sort((a, b) => mdlCmp(b.id, a.id))[0];
    const curId = cur && cur.id ? cur.id : '';
    const latestId = fam ? fam.id : '';
    const isAlias = !curId || curId === key;
    const outdated = !!(latestId && !isAlias && latestId !== curId && mdlCmp(latestId, curId) > 0);
    if (apply && outdated && cur) {
      cur.id = latestId;
      cur.name = (fam.name || latestId).replace(/^Claude\s+/, '');
      clChanged = true;
      updated.push('Claude ' + cur.name);
    } else if (apply && latestId && !cur) {
      cur = { key, id: latestId, name: (fam.name || latestId).replace(/^Claude\s+/, ''), effort: '' };
      curModels.push(cur);
      clChanged = true;
      updated.push('Claude ' + cur.name);
    }
    clItems.push({
      key,
      label: (cur && cur.name) || (key[0].toUpperCase() + key.slice(1)),
      current: cur ? (cur.id || key) : '—',
      latest: latestId || (cur ? (cur.id || key) : ''),
      outdated: apply ? false : outdated,
      alias: isAlias && !latestId
    });
  }
  if (clChanged) { SETTINGS.models = curModels; saveSettings(); if (typeof broadcastList === 'function') broadcastList(); }

  // 2) OpenAI (Codex) : dernieres versions du cache Codex (Astra, Sol, Terra, Luna)
  if (apply && typeof cxRefreshModelsCache === 'function') {
    const beforeCx = (typeof cxModels === 'function' ? cxModels() : []).map(x => x.slug).join(',');
    const freshCx = await cxRefreshModelsCache().catch(() => null);
    if (freshCx && freshCx.map(x => x.slug).join(',') !== beforeCx) updated.push('Codex (liste rafraîchie)');
  }
  const cxList = typeof cxModels === 'function' ? cxModels() : [];
  const cxVerCmp = (a, b) => {
    const pa = (String(a && a.slug || '').match(/(\d+(?:\.\d+)*)/) || ['', '0'])[1].split('.').map(Number);
    const pb = (String(b && b.slug || '').match(/(\d+(?:\.\d+)*)/) || ['', '0'])[1].split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
  };
  const cxItems = ['astra', 'sol', 'terra', 'luna'].map(f => {
    const m = cxList.filter(x => new RegExp('-' + f + '$', 'i').test(x.slug)).sort((a, b) => cxVerCmp(b, a))[0];
    return {
      key: f,
      label: f[0].toUpperCase() + f.slice(1),
      current: m ? m.slug : '—',
      latest: m ? m.slug : '',
      outdated: false
    };
  });

  // 3) Google (Gemini + Claude via Google) : rafraichir les modeles du compte actif si demande
  let ggRefreshErr = false;
  if (apply && typeof GG !== 'undefined' && typeof ggUsage === 'function' && typeof ggConnected === 'function') {
    const activeG = GG.list.filter(a => !a.pending && a.on !== false && ggConnected(a));
    if (activeG.length) {
      const res = await Promise.all(activeG.map(a => ggUsage(a, true).then(r => !!r).catch(() => false)));
      if (res.some(Boolean)) updated.push('Google (liste rafraîchie)');
      else ggRefreshErr = true;
    }
  }
  const ggSet = new Set();
  if (typeof ggRates !== 'undefined') {
    for (const [, r] of ggRates) if (r && Array.isArray(r.models)) for (const m of r.models) ggSet.add(m);
  }
  const ggArr = [...ggSet];
  const pickG = (re, fb) => ggArr.filter(x => re.test(x)).sort((a, b) => mdlCmp(b, a))[0] || (ggArr.length ? fb : '—');
  const ggItems = [
    { key: 'neon', label: 'Neon', current: pickG(/^gemini-4-neon/, 'gemini-4-neon-high') },
    { key: 'carbon', label: 'Carbon', current: pickG(/^gemini-4-carbon/, 'gemini-4-carbon-high') },
    { key: 'orch', label: 'Orchestrator', current: pickG(/^gemini-pro-orchestrator-neon$/, pickG(/^gemini-pro-orchestrator/, 'gemini-pro-orchestrator-neon')) },
    { key: 'hydrogen', label: 'Hydrogen', current: pickG(/^gemini-4-hydrogen/, 'gemini-4-hydrogen-medium') },
    { key: 'helium', label: 'Helium', current: pickG(/^gemini-helium/, 'gemini-helium-medium') },
    { key: 'opus-g', label: 'Opus G', current: pickG(/^claude-opus-/, '—') },
    { key: 'sonnet-g', label: 'Sonnet G', current: pickG(/^claude-sonnet-/, '—') },
  ].map(x => Object.assign(x, { latest: ggArr.length && x.current !== '—' ? x.current : '', outdated: false }));

  const clOut = clItems.filter(x => x.outdated).length;
  const clStatus = clOut > 0 ? 'outdated' : (apiList.length ? 'ok' : 'unverified');
  const cxStatus = cxList.length ? 'ok' : 'unverified';
  const ggStatus = ggRefreshErr ? 'error' : (ggArr.length ? 'ok' : 'unverified');
  return {
    at: Date.now(),
    outdated: clOut,
    updated,
    providers: [
      { id: 'claude', name: 'Anthropic · Claude', status: clStatus, items: clItems, note: apiList.length ? 'Synchronisé avec l’API Anthropic' : 'API Anthropic non consultée (aucun jeton ou hors ligne)' },
      { id: 'codex', name: 'OpenAI · Codex', status: cxStatus, items: cxItems, note: cxList.length ? 'Dernière version automatique par famille (cache Codex)' : 'Codex non installé ou cache absent' },
      { id: 'agy', name: 'Google · Gemini & Claude', status: ggStatus, items: ggItems, note: ggRefreshErr ? 'Échec du rafraîchissement des modèles Google' : (ggArr.length ? ggArr.length + ' variantes actives sur le compte Google' : 'Connectez un compte Google pour lire les modèles') },
    ]
  };
}
setTimeout(modelsRefresh, 20000); setInterval(modelsRefresh, 12 * 3600e3);
