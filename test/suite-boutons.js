// Banc du bloc ```suite (boutons donnes par Claude) : node test/suite-boutons.js
'use strict';
const { replyChoices, finDeTour, recommendedChoice } = require('../web/js/00-fin-de-tour.js');
let ko = 0; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'KO   ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ko++; };
const alter = "✅ Netfree a ouvert le groupe.\n\n💡 Alter etait en copie.\n\n**Tu peux fermer.**\n\n```suite\n- Dire à Alter\n- Autre chose\n```";
check('boutons depuis le bloc suite', JSON.stringify(replyChoices(alter)) === '["Dire à Alter","Autre chose"]', replyChoices(alter));
check('le verdict Fermer reste reconnu avec le bloc', finDeTour(alter).close === true, finDeTour(alter));
check('Fermer et go filtres du bloc', replyChoices('ok\n\n```suite\nFermer\ngo\nOption A\n```').join() === 'Option A');
check('bloc non ferme (en cours d ecriture)', replyChoices('x\n```suite\nA\nB').join() === 'A,B');
check('ligne trop longue ignoree', replyChoices('```suite\n' + 'x'.repeat(40) + '\nOK\n```').join() === 'OK');
check('sans bloc : ancienne regle intacte', replyChoices('Réponds « A » ou « B ».').join() === 'A,B', replyChoices('Réponds « A » ou « B ».'));
check('5 boutons au plus', replyChoices('```suite\n1\n2\n3\n4\n5\n6\n7\n```').length === 5);
check('« Tu peux fermer. » dans le bloc : pas un bouton', replyChoices('ok\n\n```suite\nTu peux fermer.\n```').length === 0, replyChoices('ok\n\n```suite\nTu peux fermer.\n```'));
check('« Tu peux fermer. » dans le bloc : vaut verdict', finDeTour('Rien a faire.\n\n```suite\nTu peux fermer.\n```').close === true);
check('« ne ferme pas » dehors gagne', finDeTour('Ne ferme pas : il reste ta decision.\n\n```suite\nOption A\n```').close === false);
check('1re ligne = defaut conservee en tete', replyChoices('x\n```suite\nGarder tel quel\nElargir\n```')[0] === 'Garder tel quel');
// --- le CONSEILLE (Entree / clic droit l'envoie) ---
const rec = (t) => recommendedChoice(t);
check('suite : 1re ligne = conseille', rec('x\n```suite\nGarder tel quel\nElargir\n```') === 'Garder tel quel');
check('texte : « **Mon conseil : A.** » + Reponds A, B ou C', rec("💡 **Mon conseil : A.** Je dis a Alter que rien n'est decide.\n\nReponds « A », « B » ou « C ».") === 'A', rec("💡 **Mon conseil : A.** Je dis a Alter que rien n'est decide.\n\nReponds « A », « B » ou « C »."));
check('texte : conseille = « B » en gras', rec("Reponds « A » ou « B ». Je recommande **B**, plus sur.") === 'B', rec("Reponds « A » ou « B ». Je recommande **B**, plus sur."));
check('texte : liste 1/2/3 avec « **Oui, A** » (cas NivutBox)', rec("1. **Oui, A** (mon conseil).\n2. **Silence** (B).\n\nReponds « A », « B » ou « C ».") === 'A', rec("1. **Oui, A** (mon conseil).\n2. **Silence** (B).\n\nReponds « A », « B » ou « C »."));
check('deux choix en gras sans « conseil » : pas de devinette', rec('1. **Option A** : x\n2. **Option B** : y\n\nReponds « Option A » ou « Option B ».') === '');
check('aucun gras sur un choix : pas de conseille (pas de devinette)', rec('Reponds « go nuit » ou « go jour ».') === '');
check('pas de choix : rien', rec('✅ Fait. **Tu peux fermer.**') === '');
check('finDeTour expose pick', finDeTour('x\n```suite\nA\nB\n```').pick === 'A');
check('pick vide si fermable', finDeTour('✅ Corrige.\n\n```suite\nTu peux fermer.\n```').close === true);
process.exit(ko ? 1 : 0);
