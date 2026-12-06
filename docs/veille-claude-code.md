# Veille Claude Code (et autres outils d’agents) → KloniDesk

Tâche planifiée **chaque semaine** (KloniDesk, Sonnet) : « Veille Claude Code : nouveautés → KloniDesk ».
Demande de l’auteur (06/12/2026) : « régulièrement, une tâche qui regarde les nouveautés et propose des trucs pour améliorer KloniDesk ».
La **mise à jour** elle-même est automatique (`src/47-maj-claude-code.js`, toutes les 6 h, avec essai et retour arrière) : la veille ne l'installe pas, elle vérifie qu'elle a eu lieu.

## Ce que fait la tâche (dans l'ordre)
1. Lire la ligne « Dernière version examinée » ci-dessous.
2. Récupérer les notes **brutes** : `gh api 'repos/anthropics/claude-code/releases?per_page=20'` (la page web est tronquée). Garder les versions plus récentes que la dernière examinée.
3. **Tout lire**, pas seulement les titres. Classer chaque ligne :
   - **RISQUE** : ce qui peut casser KloniDesk. KloniDesk pilote `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio --replay-user-messages`, avec `control_request` (interruption, `set_model`, `set_permission_mode`, `remote_control`, `generate_session_title`), `--resume`, `--fork-session`, `--resume-session-at`, des hooks, des MCP par portier (`tools/mcp-lazy.py`), et le comptage `usage` / `rate_limit_event`. Points à vérifier : `src/02-sessions.js` (arguments, `onEvent`), `src/04-quotas-et-connexion-comptes.js`, `src/46-consommation.js`, `src/36-commandes-slash.js`, `src/27-taches-de-fond.js`.
   - **IDÉE** : ce qui permettrait d'améliorer KloniDesk (nouvelle option du flux, nouveau hook, nouvelle commande, nouveau tarif…).
   - **RIEN** : terminal seulement, macOS, Bedrock/Vertex/Foundry, Enterprise, mods de l'interface du terminal…
4. Chaque RISQUE est **mesuré** (lancer la version installée en flux JSON, ou `node test/e2e.js` avec `KLONIDESK_TEST_CLAUDE=<binaire>`). Un risque réel et petit est **corrigé tout de suite**, avec un test qui le prouve, puis commité dans SOFTWARES (`git add` ciblé, message en français, `git push`). On ne repousse jamais.
5. Les IDÉES sont présentées à l’auteur en **liste numérotée** : 1 ligne chacune, en mots simples, avec mon conseil en gras. Pas de tableau. Il répond « fais le 2 ».
6. État de la mise à jour automatique : `curl -s -H "X-Kloni-Token: <jeton de server.json>" http://127.0.0.1:47999/api/claude-update`. Si une version est « refusée », trouver pourquoi (journal `maj claude` dans `kloni.log`).
7. Ajouter une entrée au **Journal** ci-dessous (versions examinées, risques et ce qui a été fait, idées proposées), mettre à jour « Dernière version examinée », puis commiter ce fichier.
8. Fin de réponse : un bloc `suite` avec les idées (1re ligne = mon conseil), ou « Tu peux fermer. » s'il n'y a rien.

**Dernière version examinée : 2.1.337**

## Autres outils à surveiller (ajouté le 06/12/2026 : « regarde les changelogs de Claude et Codex et Antigravity et opencode etc. »)
Même méthode (notes BRUTES, tout lire, RISQUE / IDÉE / RIEN, risques mesurés, idées en liste numérotée). Idées déjà
recensées le 06/12 : `docs/idees-2026-12-06-veille-outils.md` (ne pas les reproposer, dire seulement ce qui a changé).
| Outil | Notes brutes | Dernière version examinée |
|---|---|---|
| Claude Agent SDK (contrôles du flux, variables) | `gh api 'repos/anthropics/claude-agent-sdk-typescript/releases?per_page=20'` + CHANGELOG.md | 0.3.337 |
| Codex CLI (`codex exec --json`, app-server) | `gh api 'repos/openai/codex/releases?per_page=20'` | 0.174 (04/12) |
| Antigravity CLI (`agy`) | `gh api 'repos/google-antigravity/antigravity-cli/releases?per_page=20'` | 1.5.25 (05/12) |
| opencode (serveur + clients) | `gh api 'repos/anomalyco/opencode/releases?per_page=20'` | 2.4.5 (04/12) |
| Interfaces ouvertes (hapi, Paseo, CloudCLI) | `tiann/hapi`, `getpaseo/paseo`, `siteboon/claudecodeui` (releases) | hapi 0.37.2 / Paseo 0.19.3 / CloudCLI 1.37.11 |
| ACP (protocole commun des agents) | https://agentclientprotocol.com/updates + registre `cdn.agentclientprotocol.com/registry/v1/latest/registry.json` | registre du 02/12 (46 agents) |
Pour chacun : mettre à jour sa « dernière version examinée » ci-dessus dans le même commit que le Journal.

## Journal

### 06/12/2026 : versions 2.1.326 à 2.1.337 (12 versions, lues en entier)
- Installé sur serveur : 2.1.325, soit 12 versions de retard (`autoUpdates: false` dans `~/.claude.json`). **Fait** : mise à jour automatique avec essai (`src/47`, `test/maj-claude-code.js`).
- RISQUE 2.1.333 : le flux ajoute des lignes `keep_alive`. **Fait** : ignorées dans `onEvent`. Elles ne comptent pas comme une activité, sinon elles retarderaient les relances « quand plus rien ne travaille ».
- RISQUE 2.1.337 : un `-p` finit `is_error` + code 1 quand le mode auto n'a pas pu vérifier une action (`CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR=1` pour l'ancien comportement). KloniDesk n'utilise pas le mode auto par défaut : rien à faire, message affiché tel quel.
- RISQUE 2.1.333 : `--allowedTools` / `--tools` en plusieurs valeurs arrêtent le lancement. KloniDesk ne les passe pas : rien.
- RISQUE 2.1.337 : les messages d'erreur commencent par ∷. Les regex de quota (`QUOTA_RE`) ne sont pas ancrées : rien.
- IDÉE 2.1.334 (tarifs `cacheWrite5m` / `cacheWrite1h`). **Fait** : mesure faite, Claude Code écrit TOUT son cache en 1 h, ce qui coûte 2× l'entrée et non 1,25×. Les poids de consommation (`46`, `tools/quota-qui.py`) sous-comptaient les écritures de cache de 37 %. Le registre note maintenant `c5`.
- IDÉE 2.1.334 : auto-compactage vers ~400 K sur les modèles 1 M (`-p` aussi). La jauge de contexte affiche % de 1 M : à revoir si l’auteur trouve la jauge trompeuse.
- IDÉE 2.1.335 : hook `Interrupt`. Pas utile, car KloniDesk interrompt lui-même et le sait.
- IDÉE 2.1.331 : `claude doctor` avec un test de connectivité API. Il pourrait alimenter le gardien de santé.
- Mesuré au passage (« ça attend longtemps pour ouvrir une session ») : profil du serveur en direct. `appendFileSync` du registre de consommation figeait le serveur 11,7 s sur 2 min, et `/api/live` 1,6 s de plus. **Fait** : écritures asynchrones (`appendLater` / `writeLater`, `01-config.js`) et `/api/live` en arrière-plan.
