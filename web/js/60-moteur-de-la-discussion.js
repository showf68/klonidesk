'use strict';
// ---------- Changer de fournisseur / de compte en pleine discussion (03/12/2026 + 08/12 Ctrl+clic) ----------
// Menu du modele (62-menu-moteur.js) : onglets fournisseur > comptes > modeles.
//  - meme fournisseur, autre modele : a chaud (/api/control) ; Claude, autre compte : MEME conversation, autre compte (/api/session-account) ;
//  - autre fournisseur (ou autre compte Codex / Google) : NOUVELLE session avec le texte de la conversation jusqu'ici (/api/session-text).
//  - Ctrl+clic : reprend la session en cours dans le modele choisi et ouvre la nouvelle, SANS JAMAIS fermer l'ancienne (regle Yossef 08/12).
async function engHandoff(key, account, opts) {
  const oldId = cur;
  const s = sessions.find(x => x.id === oldId), it = launchItems.find(i => i.key === key);
  if (!it) return;
  if (!s) {
    const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + it.attrs + '></b>';
    return launchFrom(tmp.firstChild.dataset, null, account);
  }
  if (launchPending) { toast('Ouverture déjà en cours…'); return; }
  let stxt = {};
  try { stxt = (await api('/api/session-text?id=' + encodeURIComponent(s.id))) || {}; } catch (e) { /* pas de texte */ }
  let txt = String(stxt.text || '');
  const MAX = 60000; if (txt.length > MAX) txt = '[… début de la conversation coupé …]\n' + txt.slice(-MAX);
  const oldCwd = stxt.cwd || s.cwd || startCwd();
  const refLine = '[Session source KloniDesk : ' + s.id
    + (stxt.sid && stxt.sid !== s.id ? ' · ID moteur : ' + stxt.sid : '')
    + (stxt.file ? ' · fichier : ' + stxt.file : '')
    + ' · dossier : ' + oldCwd + ']';
  const prompt = (opts && opts.fromQuota)
    ? ('Reprise immédiate d’une discussion interrompue par une limite de quota (« ' + (s.title || s.id) + ' »).\n'
      + refLine + '\n\n'
      + (txt ? 'Voici la conversation jusqu’ici :\n\n' + txt + '\n\n' : '')
      + 'Reprends directement le travail là où il s’est arrêté.')
    : (txt ? 'Je reprends avec toi une discussion commencée avec un autre modèle (« ' + s.title + ' »).\n' + refLine + '\nVoici la conversation jusqu’ici. Lis-la pour reprendre le contexte, puis résume en deux lignes où on en est et attends ma prochaine demande, sans rien modifier.\n\n' + txt : null);
  const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + it.attrs + '></b>';
  let d = Object.assign({}, tmp.firstChild.dataset);
  if (!account) {
    const vg = typeof viaGoogleItem === 'function' ? viaGoogleItem(d.key) : null;
    if (vg) { const t2 = document.createElement('div'); t2.innerHTML = '<b ' + vg.attrs + '></b>'; d = Object.assign({}, t2.firstChild.dataset); }
  }
  noteRecent(d.key);
  document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open'));
  const oldTitle = s.title && s.title !== 'Nouvelle session' ? s.title : '';
  const modelFinal = (opts && opts.modelOverride) || d.model;
  const labelFinal = (opts && opts.labelOverride) || it.label;
  const body = d.engine
    ? Object.assign({ engine: d.engine === 'opencode' ? 'opencode' : d.engine === 'agy' ? 'agy' : 'codex', cwd: oldCwd }, modelFinal ? { model: modelFinal } : {}, account ? { account } : {}, oldTitle ? { title: oldTitle } : {})
    : Object.assign({ preset: d.p, count: 1, cwd: oldCwd }, modelFinal ? { model: modelFinal } : {}, account ? { account } : {}, oldTitle ? { title: oldTitle } : {});
  launchLabelNext = labelFinal;
  await launchRun(labelFinal, async () => {
    const r = await apiNew(body);
    if (!r || !r.id) {
      toast('Échec : ' + ((r && r.error) || '?'));
      if (sessions.some(x => x.id === oldId)) openSession(oldId); else showWelcome();
      return;
    }
    if (prompt) {
      const sr = await api('/api/send', { id: r.id, text: prompt }).catch(e => ({ error: e.message }));
      if (sr && sr.error) { toast('Nouvelle session ouverte, envoi du contexte échoué : ' + sr.error); openSession(r.id); return; }
    }
    openSession(r.id);
    toast('Nouvelle discussion sur ' + labelFinal + (account ? ' (compte ' + account + ')' : '') + (txt ? ' avec la conversation jusqu’ici' : ' (session vide)'));
  });
}
