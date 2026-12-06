'use strict';
// ---------- Changer de fournisseur / de compte en pleine discussion (03/12/2026) ----------
// Menu du modele (62-menu-moteur.js) : onglets fournisseur > comptes > modeles.
//  - meme fournisseur, autre modele : a chaud (/api/control) ; Claude, autre compte : MEME conversation, autre compte (/api/session-account) ;
//  - autre fournisseur (ou autre compte Codex / Google) : Claude, Codex et Google ne partagent pas de fil => NOUVELLE session avec le texte de la
//    conversation jusqu'ici (/api/session-text) ; l'ancienne reste ouverte.
async function engHandoff(key, account) {
  const s = sessions.find(x => x.id === cur), it = launchItems.find(i => i.key === key);
  if (!s || !it) return;
  let txt = ''; try { txt = ((await api('/api/session-text?id=' + encodeURIComponent(s.id))) || {}).text || ''; } catch (e) { /* pas de texte */ }
  const MAX = 60000; if (txt.length > MAX) txt = '[… début de la conversation coupé …]\n' + txt.slice(-MAX);
  const prompt = txt ? 'Je reprends avec toi une discussion commencée avec un autre modèle (« ' + s.title + ' »). Voici la conversation jusqu’ici. Lis-la pour reprendre le contexte, puis résume en deux lignes où on en est et attends ma prochaine demande, sans rien modifier.\n\n' + txt : null;
  const tmp = document.createElement('div'); tmp.innerHTML = '<b ' + it.attrs + '></b>';
  toast('Nouvelle discussion sur ' + it.label + (account ? ' (compte ' + account + ')' : '') + (txt ? ' avec la conversation jusqu’ici' : ' (rien à reprendre : conversation vide ou non enregistrée)'));
  document.querySelectorAll('#top .tpop.open').forEach(p => p.classList.remove('open'));
  await launchFrom(tmp.firstChild.dataset, prompt, account);
}
