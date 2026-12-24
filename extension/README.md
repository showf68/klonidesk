# KloniDesk Chrome

Notre propre « Claude in Chrome » : les sessions KloniDesk (Claude de **n'importe quel compte**, Codex, Google) pilotent le vrai
Chrome de l'utilisateur. Memes outils que Claude in Chrome (memes noms, memes parametres), servis par KloniDesk lui-meme
(`mcp__chrome__*`). Aucun lien avec un compte claude.ai : changer de compte ne casse rien.

## Installer (une fois par Chrome)
1. `chrome://extensions` -> activer **Mode developpeur** (en haut a droite).
2. **Charger l'extension non empaquetee** -> choisir le dossier `extension` de ce depot (ex. `C:\dev\KLONIDESK\extension`) - ou le glisser sur la page chrome://extensions. C'est l'UNIQUE exemplaire (22/12 : l'ancien `EXTENSIONS\klonidesk-chrome` est retire).
3. Ouvrir KloniDesk (desk.example.com ou KloniDesk du PC) dans ce Chrome : la liaison se fait toute seule (aucune saisie).

Identifiant fixe de l'extension : `dfllllblmaaialjfpidgemjfajjmihdo` (cle publique dans `manifest.json`).
Mise a jour : quand le serveur KloniDesk a une version plus recente sur son disque, l'extension se recharge d'elle-meme
(le KloniDesk de ce PC avance tout seul le depot KLONIDESK toutes les 15 min). Une extension restee a une vieille version = Chrome
lit encore l'ancien dossier `EXTENSIONS\klonidesk-chrome` : refaire l'etape 2 avec `KLONIDESK\extension` (meme identifiant, rien a relier).
Cote serveur : `src/47-extension-chrome.js` (il lit la version dans `extension/` de ce depot).

Remplace, pour KloniDesk, l'essai `../pilote/` (relais Native Messaging Windows : local au PC seulement, outils `pilote_*`).

## Comment ca marche
- `sw.js` : liaison a chaque KloniDesk par requetes en attente (`POST /api/ext/poll`, resultats par `/api/ext/reply`), avec le
  cookie Cloudflare Access pour desk.example.com (un WebSocket d'extension n'emporte pas ce cookie : mesure du 06/12).
- `tools.js` : les outils (clics, touches, captures, console, reseau, onglets) par `chrome.debugger` ; un groupe d'onglets
  « Kloni · <session> » par session, dans une fenetre a part qui ne vole pas le clavier.
- `page-agent.js` : injecte dans la page pour `read_page`, `find`, `form_input`, `get_page_text`, fichiers (reperes `ref_N`).
- Bouton de l'extension : etat des liaisons, **Pause** (plus aucun pilotage), Reconnecter, Oublier un serveur.
- Bandeau « KloniDesk Chrome a commence a deboguer ce navigateur » : normal pendant le pilotage ; il part 2 min apres la
  derniere action. Cliquer « Annuler » coupe seulement l'onglet en cours (il se rebranche a la prochaine action).

## Tester
- (depuis le depot KLONIDESK) `node test/extension-chrome.js` : gratuit, 134 controles (chaque outil + effet verifie dans la page + temoins d'echec).
- `node test/extension-fiabilite.js` : gratuit, une minute, SANS serveur : les pannes relevees dans les vraies sessions (captures d'un onglet
  en arriere-plan, clic recouvert, page redessinee, boites de dialogue, listes faites maison...). A jouer aussi en vraie fenetre :
  `xvfb-run -a node test/extension-fiabilite.js --fenetre` ; temoin : `KLONI_EXT_DIR=<ancienne extension>` doit echouer.
- `node test/extension-moteurs.js` : petit cout (~0,01 $), Claude + Codex + Google lances par KloniDesk lisent une page.
