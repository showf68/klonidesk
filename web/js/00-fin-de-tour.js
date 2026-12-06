'use strict';
// ---------- Fin de tour : la reponse de Claude attend-elle un GO ? dit-elle « tu peux fermer » ? (19/11, l’auteur) ----------
// UNE seule regle pour la page (bouton Envoyer -> GO / Fermer), le serveur (liste des sessions, relance) et l'appli Android :
// le serveur charge ce meme fichier (src/26-fin-de-tour.js). Banc : node test/fin-de-tour.js (corpus = vraies conversations).
// finDeTour(texte) -> { close: bool, go: null | { send: 'go', label: 'GO', store: bool } }
//   close = dernier verdict « tu peux fermer » (« si tu peux fermer », « tu peux fermer ? », « ne ferme pas »... = non)
//   go    = la fin de la reponse demande un accord : « j'attends ton GO », « dis « go » », « Je l'envoie ? », « Veux-tu que je... ? »
//           mais PAS une vraie question ouverte (« A ou B ? », « combien... ? », « lequel ? ») : la, il faut ecrire.
//           send = la phrase exacte demandee (« go Store 2.18.5 », « go léger ») ; store = publication Chrome Web Store
//           (jamais par le clic droit : bouton seulement).
function finDeTourCore(text) {
  const res = { close: false, go: null };
  if (!text || typeof text !== 'string') return res;
  // 1. Ce que CLAUDE dit, pas ce qu'il cite : sans blocs de code, citations (brouillons), lignes en hebreu (brouillons), gras
  const lines = text.replace(/```[\s\S]*?(```|$)/g, '\n').split('\n')
    .filter(l => !/^\s*>/.test(l))
    .filter(l => { const he = (l.match(/[֐-׿]/g) || []).length, la = (l.match(/[A-Za-zÀ-ſ]/g) || []).length; return he <= la; })
    .map(l => l.replace(/\*\*|__|`/g, '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim());
  const clean = lines.join('\n');
  // 2. Fermer : le DERNIER verdict gagne
  let closeAt = -1, verdict = false;
  for (const m of clean.matchAll(/(tu peux|vous pouvez) (le |la |les )?fermer\b(.{0,3})/gi)) {
    const before = clean.slice(Math.max(0, m.index - 28), m.index).toLowerCase();
    // « je te dis si tu peux fermer », « tu peux fermer ? », « je te redis « tu peux fermer » dès que... »
    if (/\b(si|quand|dès que|avant que|lorsque|pour que)\s*$/.test(before) || /[«"“]\s*$/.test(before) || /^\s*[?»"”]/.test(m[3])) continue;
    if (m.index > closeAt) { closeAt = m.index; verdict = true; }
  }
  for (const m of clean.matchAll(/(tu ne peux pas|vous ne pouvez pas|ne peux pas encore|tu ne peux toujours pas) (encore )?fermer|\bne (le |la )?(ferme|fermez) pas\b|\bpas encore fermer/gi)) {
    if (m.index > closeAt) { closeAt = m.index; verdict = false; }
  }
  // 04/12 : « Tu peux fermer. » ecrit dans le bloc ```suite (Claude s'y est trompe) vaut verdict, sauf « ne ferme pas » plus loin
  if (!verdict && closeAt < 0 && /```suite[ \t]*\n(?:[^\n`]*\n)*?\s*(?:[-*•]\s*)?(?:tu peux fermer|fermer)[.!\s]*\n/i.test(text)) verdict = true;
  res.close = verdict;
  // 3. GO : seulement la FIN de la reponse (3 derniers paragraphes, 700 caracteres au plus)
  const cuts = [...clean.matchAll(/\n\s*\n/g)].map(m => m.index + m[0].length);
  const t0 = Math.max(cuts.length >= 3 ? cuts[cuts.length - 3] : 0, clean.length - 700);
  const tail = clean.slice(t0), low = tail.toLowerCase();
  let goAt = -1; const hit = (re, str) => { let at = -1; for (const m of (str || low).matchAll(re)) at = m.index; if (at >= 0 && at > goAt) goAt = at; return at >= 0; };
  // reponse demandee entre guillemets : « go Store 2.18.5 », « go léger », « envoie », « mon conseil pour les deux » (la PREMIERE)
  let phrase = null;
  const pm = tail.match(/(?<!\b(?:avec|par|mot|comme|demande(?:rai)?(?: juste)?) )[«"“]\s*((?:go|envoie|poste|vas-y|vazy|lance)\b[^»"”\n]{0,28}?)\s*[»"”]/i) // pas « avec « go » » (simple mention)
    || tail.match(/\b(?:dis|dites|réponds|répondez|tape|tapez|écris|si tu (?:me )?dis|tu me dis|réponds-moi|dis-moi)(?:-moi)? ?:? ?[«"“]\s*([^»"”\n/\\]{1,30}?)\s*[»"”](?!\s*(?:,|ou|ou bien)\s*[«"“])/i); // « A » ou « B » = un CHOIX (boutons sous la reponse), pas un GO
  if (pm && !/^(non|stop|annule|attends|pas)\b/i.test(pm[1].trim())) { phrase = pm[1].trim(); hit(new RegExp(pm[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').toLowerCase(), 'g')); }
  const explicit = [
    hit(/j'attends (toujours |encore )?(ton|votre|ta) ([«"“] ?)?(go|feu vert|accord|validation|ok)\b/gi),
    hit(/\b(dis|dites|réponds|répondez|tape|tapez|écris|écrivez|tu me dis|vous me dites)(-moi)? ?:? ?[«"“] ?(go|envoie|poste|vas-y|vazy|lance)\b/gi),
    hit(/\b(ton|votre) ([«"“] ?)?go\b|\b(me donnes|me donnez|il me faut|j'ai besoin de|j'attends) (le |ton |votre |un )?([«"“] ?)?go\b/gi),
    hit(/\bgo\b(?:[^.?!\n]|\d\.\d){0,40}\?/gi),
  ].some(Boolean);
  // offre FACULTATIVE (« si tu veux, je les fais ») : compte seulement si Claude n'a pas dit « tu peux fermer »
  const weak = !verdict && [
    hit(/\bsi tu (le )?veux\b[^.?!\n]{0,80}, (je|j')|\b(je|j')[^.?!\n]{1,60} si tu (le )?veux\b|\bdis-moi si (je dois|tu veux que (je|j'))|\b(je|j')[^.?!\n]{1,60} quand tu (le )?veux\b/gi)
  ].some(Boolean);
  // questions de Claude a la fin : proposition d'agir (oui / non) ? une vraie question ouverte (« A ou B ? », « combien ? ») bloque
  let ask = false, open = false;
  for (const m of tail.matchAll(/[^.!?\n]*\?|\bdis-moi si (?=je |j')[^.!?\n]*/gi)) { // « Dis-moi si je poursuis... » = question
    // « J'attends ta réponse : j'envoie ce brouillon ? » => la question est apres le dernier « : »
    const q = m[0].toLowerCase().replace(/^dis-moi si /, '').replace(/^.*:\s/, '').replace(/^[\s\d.)\-–—:•*👉➡️⏸️❓🤔«"“]*/u, '').trim();
    if (/^(combien|lequel|laquelle|lesquels|lesquelles|quel|quelle|quels|quelles|quand|pourquoi|comment|où|qui|que veux|qu'est-ce)\b/.test(q) || /\bou (bien |plutôt |alors )?(on |je |j'|tu |que |sur |un |une |le |la |les |l'|attendre|pas|non)/.test(q) && !/ici ou en cloud/.test(q)) { open = true; continue; }
    if (/^(je\s+|j'|on\s+)(le |la |les |lui |leur |l'|te |m'|y |en )*(lance|fais|envoie|commence|code|corrige|applique|déploie|publie|poste|réponds|reprends|libère|continue|mets|ajoute|supprime|crée|cherche|mesure|vérifie|teste|vais|attaque|écris|prépare|installe|retire|passe|enchaîne|ferme|relance|demande|propose|transmets|garde|prends|active|désactive|branche|construis|ouvre|lis|traite|appelle|recommence|refais|valide|démarre|bascule|migre|nettoie|intègre)\b/.test(q)
      || /^(veux|voulez)[- ](tu|vous) (que (je|j'|on)|qu'(il|elle|on))|^(tu veux|vous voulez) que (je|j'|on)|^tu (suis|prends|valides|approuves|acceptes) (mon|le|ce) conseil|^ok pour (ce|mon|le) conseil|^(c'est )?(bon|ok|d'accord) pour (toi|vous)|^(tu |vous )?(valides|validez|confirmes|confirmez)\b|^d'accord\s*\?|^on y va|^je peux (y aller|lancer|envoyer|commencer|le faire|continuer|publier|déployer)|^go\b|ici ou en cloud/.test(q)) { ask = true; if (m.index > goAt) goAt = m.index; }
  }
  if (!(explicit || weak || ask || phrase)) {
    // 04/12 (l’auteur : « par defaut je veux pouvoir fermer ») : aucun verdict ecrit, aucun GO attendu, aucune question ni bouton propose = fermable
    if (closeAt < 0 && !/\?/.test(clean.slice(-500)) && !replyChoices(text).length
        && !/brouillon (est )?(pr[eê]t|[aà] valider|ci-dessus)|\bdis[- ](moi|le|lui|nous)\b|\bdites\b|j'attends|en attente de (toi|ton|ta)|attend[s]? (ton|ta|tes|votre|que tu)|plus tard|\bje te (redis|dis|pr[ée]viens)\b|si tu pensais|\bne ferme|tu dois|il faut que tu|\bd[eé]cision\b[^.\n]{0,40}\b(attend|reste [àa] toi)|reste [àa] toi|[àa] toi de|\b(ta|tes|ton|votre|vos) (d[eé]cision|d[eé]cisions|r[eé]ponse|choix|accord|avis|go)\b|d[eé]cision de (auteur|toi)|\bou ?[«"“] ?non ?[»"”]|en attente|reste (encore )?[àa] (faire|v[eé]rifier|mesurer|traiter)|il (me )?reste\b|\bje (reprends|regarde si|v[eé]rifie|continue|poursuis|lance|vais)\b|points? bloquants? ?:(?! ?aucun)|continue exactement|prochaine (relecture|rel[eè]ve|v[eé]rification|passe)|\bd[eè]s (qu|que|qu')|\bje (lirai|vous donne|te donne|te tiens|te dirai|vous dirai)\b|arri[eè]re-plan|\bon attend\b|\bje peux (ouvrir|faire|pr[eé]parer|te |vous |lancer|le |la |les )|d[eé]pend de la r[eé]ponse|\bveille\b|surveill|\bpendant que\b|tourne (toutes|en ce moment|encore)|\ben cours\b|\bje (te |vous )?(r[eé]dige|termine|rev[eé]rifie|reviens|cherche|finis|mesure|pr[eé]pare)\b|reste ouverte|pas encore (fait|r[eé]par|envoy)|donne[zs]?-moi|n'est pas (parti|envoy)|[֐-׿]|weekly limit|you've hit|prochaine\b/i.test(text)
        && /✅|\b(tout est fait|fait|faits|termin[eé]e?s?|publi[eé]e?s?|corrig[eé]e?s?|d[eé]ploy[eé]e?s?|commit[eé]e?s?|test[eé]e?s?|r[eé]solu|envoy[eé]e?s?|enregistr[eé]e?s?|sauvegard[eé]e?s?|rien (d.autre|n.attend|[àa] (faire|r[eé]pondre))|aucune? action)(?![a-zà-ÿ])/i.test(text)) res.close = true;
    return res;
  }
  // vraie question ouverte : il faut ecrire... sauf si Claude y a mis SON conseil (« go » = suivre mes conseils, CLAUDE.md §2.1)
  if (open && !explicit && !weak && !phrase && !/\b(mon conseil|mes conseils|je (te |vous )?(recommande|conseille))\b/.test(low)) return res;
  if (verdict && closeAt >= t0 + goAt) return res; // « ... dis-moi si tu veux. Verdict : tu peux fermer. » : la fin gagne
  const p = phrase || (/\bgo store\b/i.test(low) ? 'go Store' : 'go');
  const send = /ici ou en cloud/i.test(low) && p === 'go' ? 'go ici' : p;
  // ici = Claude demande « ici ou en cloud ? » ; amp = il parle d'une AMP CLOK (a fermer apres le travail) : le bouton GO les tranche
  res.go = { send, label: goLabel(send), store: /\bstore\b/i.test(send), ici: /\b(ici ou en cloud|en cloud ou ici)\b/i.test(low), amp: /\bamp\b/i.test(clean) };
  return res;
}
// texte du bouton : « GO », « GO ici », « GO Store 2.18.5 », « envoie » (coupe a 18 caracteres)
// Texte VRAIMENT envoye par le bouton GO (19/11, l’auteur : « que le GO dise tout : go, ici, ferme l'AMP, travaille
// tres bien, commit et doc a la fin ») = /goafond + precisions, si la session connait /goafond (depot PROJET) ;
// sinon la meme chose en clair. GO Store : la phrase exacte seule (regle Store, jamais elargie).
function goText(g, hasGoAFond) {
  if (!g) return 'go';
  if (g.store) return g.send;
  const extra = [];
  if (!/^go( ici)?$/i.test(g.send)) extra.push('« ' + g.send + ' »');
  if (g.ici || /^go ici$/i.test(g.send)) extra.push('ici');
  if (g.amp) extra.push('ferme l’AMP');
  if (hasGoAFond) return ('/goafond ' + extra.join(', ')).trim();
  const plain = [/^go ici$/i.test(g.send) ? 'go' : g.send].concat(extra.filter(x => x[0] !== '«'));
  return plain.join(', ') + ' — fais tout jusqu’au bout, avec la preuve, puis doc et commit';
}
function goLabel(send) { send = String(send || 'go'); return send.length > 18 ? send.slice(0, 17) + '…' : send.replace(/^go\b/i, 'GO'); }
// Reponses proposees par Claude (« reponds « go nuit » ») : regle partagee page / serveur / appli Android (20/11)
// 04/12 (l’auteur : « j'aurais voulu un bouton fermer et un bouton dire a Alter ») : Claude peut DONNER les boutons lui-meme dans un bloc
// ```suite (une ligne = un bouton, 30 caracteres au plus, le texte du bouton est ce qui est envoye a Claude). Prioritaire sur la devinette par regex.
function suiteChoices(text) {
  const m = [...String(text || '').matchAll(/```suite[ \t]*\n([\s\S]*?)(?:```|$)/gi)].pop();
  if (!m) return [];
  const out = [];
  for (let l of m[1].split('\n')) {
    l = l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\*\*|`/g, '').trim();
    l = l.replace(/[.!\s]+$/, '');
    if (l && l.length <= 30 && !/^go$|^(fermer|tu peux fermer)$/i.test(l) && !out.includes(l)) out.push(l);
  }
  return out.slice(0, 5);
}
function replyChoices(text) {
  const sc = suiteChoices(text); if (sc.length) return sc;
  const out = []; // [position, choix] : les boutons suivent l'ordre du texte
  const lines = String(text || '').replace(/```[\s\S]*?(```|$)/g, '\n').split('\n').filter(l => !/^\s*>/.test(l));
  const paras = lines.join('\n').split(/\n\s*\n/).filter(p => p.trim());
  const tail = paras.slice(-3).join('\n\n').slice(-900);
  const add = (i, s) => { s = s.replace(/\*\*/g, '').trim(); if (s && s.length <= 30 && !/[\/\\{}<>`]/.test(s) && !/^go$|^(tu peux|vous pouvez) fermer/i.test(s) && !out.some(x => x[1] === s)) out.push([i, s]); };
  for (const m of tail.matchAll(/(?:r[ée]ponds?(?:-moi)?|dis(?:-moi)?|tape|[ée]cris|r[ée]pondez|dites|choisis)\s*(?:juste\s*)?:?\s*(?:\*\*)?[«"“]\s*(?:\*\*)?([^»"”\n]{1,30}?)(?:\*\*)?\s*[»"”]/gi)) add(m.index, m[1]);
  // « A » ou « B », « C » : les autres choix de la meme phrase
  for (const m of tail.matchAll(/[»"”]\s*(?:\*\*)?\s*(?:,|ou|ou bien|ou alors)\s*(?:\*\*)?[«"“]\s*(?:\*\*)?([^»"”\n]{1,30}?)(?:\*\*)?\s*[»"”]/gi)) if (out.length) add(m.index, m[1]);
  if (/\b(r[ée]ponds|r[ée]pondez|dis-moi|dites-moi|tape|choisis|choisissez)\b/i.test(tail))
    for (const m of tail.matchAll(/^\s*(?:[-*•]|\d+[.)])?\s*(?:\*\*)?\s*[«"“]\s*(?:\*\*)?([^»"”\n]{1,30}?)(?:\*\*)?\s*[»"”]\s*(?:\*\*)?\s*[:—–-]/gm)) add(m.index, m[1]);
  return out.sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 5);
}
// 04/12 (l’auteur : « s'il y a plusieurs propositions, Entree ou clic droit envoie le CONSEILLE, celui en gras ») :
// le conseille = 1re ligne du bloc ```suite ; sinon le choix propose qui est en GRAS dans la phrase de conseil (« **Mon conseil : A** »,
// « **Oui, A** ») ; sinon rien (pas de devinette). Un choix d'une lettre n'est reconnu que dans un gras « conseil » ou egal au gras.
function recommendedChoice(text) {
  const ch = replyChoices(text); if (!ch.length) return '';
  if (suiteChoices(text).length) return ch[0];
  const body = String(text || '').replace(/```[\s\S]*?(```|$)/g, '\n');
  const bolds = [...body.matchAll(/\*\*([^*\n]{1,90})\*\*/g)].map(m => m[1].trim());
  const has = (b, c) => new RegExp('(?<![\\p{L}\\p{N}])' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'iu').test(b);
  for (const b of bolds) if (/conseil|recommand/i.test(b)) for (const c of ch) if (has(b, c)) return c;
  // sinon : le SEUL choix qui apparait dans un gras (« **Oui, A** (mon conseil) » face a « **Silence** (B) ») ; plusieurs = pas de devinette
  const hit = new Set(); for (const b of bolds) for (const c of ch) if (has(b, c)) hit.add(c);
  return hit.size === 1 ? [...hit][0] : '';
}
function finDeTour(text) { const r = finDeTourCore(text); r.pick = recommendedChoice(text); return r; }
if (typeof module !== 'undefined') module.exports = { finDeTour, goLabel, goText, replyChoices, recommendedChoice };
