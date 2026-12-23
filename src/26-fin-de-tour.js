'use strict';
// ---------- Fin de tour (19/11) : « attend ton GO » / « tu peux fermer » ----------
// UNE seule regle, partagee avec la page : web/js/00-fin-de-tour.js (banc : node test/fin-de-tour.js).
const { finDeTour, goText, goLabel, replyChoices } = require(path.join(__dirname, 'web', 'js', '00-fin-de-tour.js'));
// pose s.canClose / s.askGo d'apres le texte final de Claude (askGo = phrase a envoyer, '' = rien)
function setFin(s, text, isError) {
  const f = isError ? { close: false, go: null } : finDeTour(text || '');
  s.canClose = f.close; s.askGo = f.go ? f.go.send : ''; s.askGoStore = !!(f.go && f.go.store); s.askGoIci = !!(f.go && f.go.ici); s.askGoAmp = !!(f.go && f.go.amp);
  s.finChoices = isError ? [] : replyChoices(text || '');
  s.finPick = isError || s.canClose || s.askGo ? '' : (f.pick || ''); // 04/12 : le conseille (Entree / clic droit l'envoie)
  return f;
}
// Ce que l'appli Android affiche et envoie (meme regle que la page : bouton GO, Fermer, reponses proposees)
function finView(s) {
  if (s.status === 'working' || s.status === 'starting' || s.status === 'waiting') return { pick: '', close: false, go: null, choices: [] };
  const g = s.askGo ? { send: s.askGo, label: goLabel(s.askGo), store: !!s.askGoStore, ici: !!s.askGoIci, amp: !!s.askGoAmp } : null;
  const hasGoAFond = s.engine === 'codex' && typeof slashFile === 'function' ? !!g && !!slashFile(s.cwd, 'goafond') : !!(s.init && (s.init.slash || []).includes('goafond'));
  return { pick: s.finPick || '', close: !!s.canClose, go: g ? { label: g.label, text: goText(g, hasGoAFond), store: g.store } : null, choices: (s.finChoices || []).filter(c => !g || c.toLowerCase() !== g.send.toLowerCase()) };
}
