# KloniDesk

**Une fenêtre légère pour Claude Code.** Le même outil en ligne de commande que vous utilisez déjà — votre `CLAUDE.md`, vos skills, hooks, mémoire et serveurs MCP — affiché proprement dans une fenêtre au lieu d'un terminal. Node seul, **aucun paquet npm**, environ 60 Mo de mémoire.

[English](README.md) · [עברית](README.he.md)

> KloniDesk est un projet indépendant et non officiel. Il n'est ni conçu, ni approuvé, ni soutenu par Anthropic. « Claude » et « Claude Code » sont des marques d'Anthropic. KloniDesk pilote la commande officielle `claude` installée sur votre machine ; il ne la remplace pas et n'embarque aucun modèle.

## Ce que vous obtenez

- **Plusieurs sessions côte à côte**, chacune avec son modèle, son mode d'accord et son dossier. La barre latérale montre qui travaille, qui vous attend, qui a fini.
- **Des conversations lisibles** : les actions regroupées en une ligne repliable, les sous-agents en pastilles, les images et fichiers en aperçu, le sens du texte (droite à gauche) décidé paragraphe par paragraphe.
- **Des cartes d'accord** (Oui / Oui et ne plus demander / Non) et les questions en boutons.
- **Une file d'attente** : écrivez pendant que Claude travaille, le message part à la fin du tour.
- **Les sessions de votre terminal** apparaissent aussi : à suivre en direct, à copier ou à déplacer dans la fenêtre.
- **Des tâches planifiées** : « demain à 10 h, vérifie X » ouvre une vraie session toute seule.
- **Coûts**, jauge de contexte, fichiers modifiés, retour en arrière des fichiers.
- **Clair et sombre**, taille du texte, raccourcis clavier, palette de commandes (Ctrl+K).

## Ce qu'il faut

- [Node.js](https://nodejs.org) 22 ou plus récent
- [Claude Code](https://docs.claude.com/en/docs/claude-code) installé (`claude` marche dans votre terminal) ; la connexion peut se faire depuis la fenêtre
- Chrome, Chromium ou Edge

## Installer et lancer

```bash
git clone https://github.com/OWNER/klonidesk.git
cd klonidesk
node kloni.js
```

Une fenêtre s'ouvre. C'est tout : rien à compiler, rien à installer avec npm. Si aucun compte Claude ou Codex n'est encore connecté, la fenêtre montre d'abord un seul écran de connexion : rien d'autre ne marche tant qu'un compte n'est pas connecté.

- **Windows** — raccourci sur le Bureau et dans le menu Démarrer : `powershell -ExecutionPolicy Bypass -File Setup-KloniDesk.ps1`
- **macOS / Linux** — `node kloni.js` ouvre Chrome en mode application s'il le trouve, sinon votre navigateur par défaut. Sur une machine sans écran, ajoutez `--no-open` et ouvrez vous-même l'adresse affichée.

## Réglages

Tout est facultatif. Copiez `config.example.json` dans le dossier de données sous le nom `config.json` (Windows : `%LOCALAPPDATA%\KloniDesk` ; macOS et Linux : `~/.local/share/klonidesk`).

`devRoot` = le dossier de vos projets (une session ne démarre que dedans), `defaultProject` = celui des nouvelles sessions, `quick` = vos boutons au-dessus de la saisie, `lockBypassDefault` = démarrer en « tout autoriser » (**non par défaut** : Claude demande avant d'agir). Les boutons de lancement en haut à gauche viennent de `actions.json`.

## Langues

L'interface parle **français, anglais et hébreu** ; elle suit la langue du navigateur et se change dans les Paramètres. Les traductions sont dans `web/i18n/*.json` : ajouter une langue, c'est ajouter un fichier.

## Sécurité, en deux lignes

KloniDesk n'écoute que sur `127.0.0.1`, contrôle l'hôte et l'origine de chaque requête et exige un jeton aléatoire renouvelé à chaque démarrage. La page tourne sous une politique de sécurité de contenu stricte. Détail et signalement : [SECURITY.md](SECURITY.md).

## À savoir

- KloniDesk ne peut faire que ce que votre Claude Code peut faire, avec votre compte et vos limites.
- **Expérimental, peut cesser de marcher à tout moment** : la dictée vocale et les jauges d'utilisation du forfait parlent à des adresses de Claude Code qu'Anthropic ne documente pas pour les tiers, avec la connexion de votre Claude Code local. Elles sont actives par défaut parce qu'elles sont très pratiques ; si elles cassent, le reste continue de marcher. La remise à zéro des limites (geste irréversible sur votre compte) est coupée, sauf `allowLimitReset: true`.
- L'accès à distance (téléphone, autre ordinateur) ne fait **pas** partie de cette version : usage local seulement.

## Licence

MIT — voir [LICENSE](LICENSE).
