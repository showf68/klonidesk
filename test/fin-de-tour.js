// Banc de la regle « fin de tour » (web/js/00-fin-de-tour.js) : attend un GO ? dit « tu peux fermer » ?
// Usage : node test/fin-de-tour.js            -> cas ecrits a la main (vraies fins de reponse, 19/11), sortie 1 si un cas casse
//         CORPUS=<corpus.json> node test/fin-de-tour.js -> en plus, mesure sur de vraies conversations
//         (corpus = [{ ai: derniere reponse de Claude, next: message suivant de l’auteur ou null }])
'use strict';
const { finDeTour } = require('../web/js/00-fin-de-tour.js');
// [texte, go attendu (phrase envoyee) ou null, fermer attendu]
const CASES = [
  // --- GO (fins reelles de reponses auxquelles l’auteur a repondu « go ») ---
  ["Mon conseil : on attend de voir si elle le demande, je ne lui pose pas la question.\n\n⏸️ **J'attends ton GO** pour lancer le test, corriger le brouillon si besoin et envoyer.", 'go', false],
  ["Si vous préférez « שלנו », dites-le-moi. Sinon je garde « שלי ».\n\nDites « go » et j'envoie les deux.", 'go', false],
  ["J'attends toujours ta réponse sur le WebSocket : dis « go WebSocket » et je fais passer tout le direct par une seule connexion.", 'go WebSocket', false],
  ["Une fois fait, je le mesurerai pour de vrai.\n\nDis « go léger » et je le fais.", 'go léger', false],
  ["1. Tu suis mon conseil ?\n2. Je le fais ici ou en cloud ?", 'go ici', false],
  ["Question : j'envoie la réponse à Untel maintenant (envoi depuis la boite, signé l’assistant, comme tout le fil) ?", 'go', false],
  ["**Ce que je te demande :** « ok pour ce conseil » ? Si oui, je vérifie le renvoi.", 'go', false],
  ["⏸️ **J'attends ta réponse** : j'envoie ce brouillon tel quel ?", 'go', false],
  ["Le paquet est prêt, pas envoyé. Pour l'envoyer au Store, réponds « **go Store 2.17.7** ».", 'go Store 2.17.7', false],
  ["➡️ **go Store pour la 2.15.23 ?** C'est un envoi seulement.", 'go Store', false],
  ["Tu peux fermer celui-ci. Il ne reste que le plan du mail précédent : j'attends ton GO, et ta réponse sur le retrait (je te conseille oui).", 'go', true],
  ["Veux-tu que j'envoie le mail à Shea maintenant ?", 'go', false],
  ["J'ai déjà noté tout ça.\n\n**Les vraies questions :**\n1. **Quel numéro ?** Mon conseil : 605-313-8576.\n\nJe lance avec mes conseils ?", 'go', false],
  ["Si le solde est bas, je te préviens. Si tu veux ce chiffre, je le mesure maintenant.", 'go', false],
  ["Dis « go » (ou « go mais maintenant ») et j'envoie.", 'go', false],
  ["Tu me donnes le GO pour écrire à Google et répondre à Untel ?", 'go', false],
  ["Si tu dis « mon conseil pour les deux », j'envoie ces deux réponses au groupe.", 'mon conseil pour les deux', false],
  // --- PAS de GO : vraie question a laquelle il faut ecrire ---
  ["Tu veux mon option simple, ou on garde la confirmation à chaque prise ?", null, false],
  ["Dis-moi si je teste sur ce numéro ou sur un autre.", null, false],
  ["Je ne suis pas sûr de ce que tu voulais comparer. Si tu pensais à autre chose, dis-moi lequel.", null, false],
  ["Si tu pensais à autre chose avec « go » (par exemple le Store), dis-le-moi.", null, false],
  ["Combien de bulletins par jour veux-tu ?", null, false],
  ["Tout est fait, commité et déployé.", null, true], // 04/12 : fermable par defaut (aucun verdict, rien n'attend)
  // --- citation ou brouillon : ce que Claude CITE ne compte pas ---
  ["Brouillon :\n> Tu peux fermer la fenêtre ?\n> Dis « go » à ton chef\n\nLe brouillon est prêt.", null, false],
  ["```\necho \"j'attends ton GO\"\n```\nC'est le texte du script.", null, false],
  // --- Fermer ---
  ["✅ Tu peux fermer.", null, true],
  ["**Verdict : tu peux fermer.** On attend Untel.", null, true],
  ["Rien à faire pour ce mail, tu peux le fermer ✅", null, true],
  ["3. Je documente, je commite, puis je te dis si tu peux fermer ou si on attend Samuel.", null, false],
  ["**Non, tu ne peux pas fermer** : il reste 2 décisions.", null, false],
  ["⛔ Ne ferme pas : j'attends tes réponses sur 1 et 2.", null, false], // il faut ecrire ses choix
  ["1. Option A ? Mon conseil : oui.\n2. Option B ? Mon conseil : non.\n\n⛔ Ne ferme pas : j'attends tes réponses sur 1 et 2. Ou dis « go » pour mes conseils.", 'go', false],
  ["Je te redis « tu peux fermer » dès que c'est fait.", null, false],
  ["✅ Tu peux fermer pour le 1 (on attend Simcha). ⛔ Ne ferme pas pour le 2 : ton choix manque.", null, false],
  // fermer + offre facultative : Fermer gagne
  ["Les deux corrections sont faites. Tu peux fermer.\n\n⚠️ Il reste deux points :\n- Si tu veux, je les fais.", null, true],
  // offre APRES le verdict mais question d'accord explicite a la fin : GO
  ["Tout est publié. Tu peux fermer.\n\n**Une décision pour toi :** l'envoyer au menu PROJET. Je le fais ?", 'go', true],
  // verdict APRES l'offre : Fermer gagne
  ["Si tu veux, je regarde section par section.\n\n**Verdict : tu peux fermer.**", null, true],
  // --- 04/12 : FERMABLE PAR DEFAUT (l’auteur : « par defaut je veux pouvoir fermer ») ---
  ["Le recap est ecrit, la correction est publiee et testee.\n\nRien d'autre a faire de ton cote.", null, true],
  ["Je ne sais pas quel numero tu vises : lequel ?", null, false],
  ["Brouillon pret ci-dessus, dis-moi si tu le valides.", null, false],
  ["Je te redis quand c'est fait.", null, false],
  ["✅ Les tests de bout en bout passent. J'ai aussi corrigé deux erreurs dans ma garde, publiées sur origin/main.", null, true],
  ["✅ Ça marche avec un vrai Claude. Rien d'autre à faire de ton côté.", null, true],
  ["Le bug est corrigé et déployé.", null, true],
  ["Netfree a ouvert le groupe. ✅ Rien à leur répondre.", null, true],
  ["✅ Corrigé. Je te redis quand le test est fini.", null, false],
  ["✅ Fait. Tu veux que je publie ?", 'go', false],
  ["✅ Corrigé et testé. Prochaine relecture à 23:33.", null, false],
  ["✅ Envoyé. Je vérifie que le mail est bien parti, puis je ferme l'AMP.", null, false],
  ["✅ Publié. Donne-moi l'adresse de Netanel pour le mail.", null, false],
];
let bad = 0;
for (const [t, go, close] of CASES) {
  const r = finDeTour(t), g = r.go ? r.go.send : null;
  const ok = g === go && r.close === close;
  if (!ok) { bad++; console.log('ECHEC', JSON.stringify({ attendu: { go, close }, obtenu: { go: g, close: r.close } }), '\n   ', t.slice(-160).replace(/\n/g, ' ⏎ ')); }
}
// le GO Store n'est jamais declenche par le clic droit : drapeau store
if (!(finDeTour("Réponds « go Store 2.18.0 ».").go || {}).store || (finDeTour("Dis « go ».").go || {}).store) { bad++; console.log('ECHEC drapeau store'); }
console.log(bad ? bad + ' cas en echec sur ' + (CASES.length + 1) : 'fin-de-tour OK : ' + (CASES.length + 1) + ' cas');
if (process.env.CORPUS) {
  const GO = /^\s*(ok\s+|oui\s+)?(go|vas[- ]y|vazy|ok go|envoie|poste|\/goafond|# Skill: GoAFond)/i;
  const d = require(require('path').resolve(process.env.CORPUS));
  let tp = 0, fn = 0, fp = 0, close = 0, old = 0;
  for (const x of d) {
    const r = finDeTour(x.ai), isGo = !!x.next && GO.test(x.next) && (x.next.length < 80 || /GoAFond/.test(x.next));
    if (r.go && isGo) tp++; else if (isGo) fn++; else if (r.go) fp++;
    if (r.close) close++; if (/(tu peux|vous pouvez) fermer/i.test(x.ai)) old++;
  }
  console.log('corpus', d.length, 'fins de reponse : GO detecte quand l’auteur a repondu go =', tp + '/' + (tp + fn), '; GO detecte sans go en retour =', fp, '(souvent une vraie demande a laquelle il a repondu autre chose) ; fermer =', close, '(ancienne regle :', old + ')');
}
process.exit(bad ? 1 : 0);
