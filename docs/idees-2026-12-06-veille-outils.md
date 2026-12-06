# KloniDesk : idées tirées des notes de version (Claude Code, Codex, Antigravity, opencode et autres), 06/12/2026

Demande : « réfléchis comment le rendre le plus léger possible » + « regarde les changelogs de Claude, Codex, Antigravity,
opencode etc. et prends plein de bonnes idées ». 4 recherches en parallèle (sources lues, liens ci-dessous) + mesures sur serveur.
Veille Claude Code 2.1.326-2.1.337 : `docs/veille-claude-code.md` (non refaite ici).

## Ce qui pèse vraiment (mesure serveur, 06/12 ~19:55, 16 Go, carte SD)
| Poste | RAM | Nombre |
|---|---|---|
| Processus `claude` des sessions | 4,75 Go | 17 (~280 Mo chacun) |
| git lancés par les sessions (fetch simultanés, worktree complet d'PROJET) | 2,2 Go | 9 (passager) |
| Portiers `mcp-lazy.py` | 0,80 Go | 68 → ~1 par session avec le hub (fait le 06/12) |
| Relais `relay.js` | 0,67 Go | 21 (32 Mo par session pour un simple tuyau) |
| MCP mysql / gmail lancés par session | 0,66 Go | 9 → partagés par le hub |
| Serveur `kloni.js` | 0,16 Go | 1 |
Swap = zram (pas la carte SD). Attente disque 30-90 % = git sur la carte SD.

## 1. Légèreté (priorité 1)
1. **Remote Control à la demande, pas sur toutes les sessions** : une session au repos depuis 30 s libère ses gros résultats
   d'outils, SAUF si Remote Control est allumé (SDK 0.3.329, 19/11, https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md).
   KloniDesk l'allume partout (`02` → `enableRc`). ⚠️ Arbitrage de l’auteur (RC par défaut était sa demande du 15/11).
2. **Un seul relais pour toutes les sessions** au lieu d'un `node relay.js` par session (−600 Mo sur serveur), avec un « ticket de
   passation » à usage unique pour la relance du serveur (opencode process-daemon, https://github.com/anomalyco/opencode/blob/dev/packages/process-daemon/README.md). Effort M.
3. **Moins de processus claude vivants** : sur serveur, rendre une session au repos après 15-20 min (60 aujourd'hui) ou garder au plus
   N processus vivants (le moins récemment utilisé part). Avant de rendre une longue conversation : `/compact` pendant que le cache
   est chaud (le terminal le fait vers 54 min, 2.1.299 ; rien en `-p`). Le service officiel fait pareil (« one agent session maps
   to one subprocess », https://code.claude.com/docs/en/agent-sdk/hosting) : AUCUN outil ne met plusieurs sessions dans un processus.
4. **Variables d'environnement à essayer sur serveur** (chacune mesurée avant adoption, https://code.claude.com/docs/en/env-vars) :
   `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1` (état idle/running/requires_action fiable, remplace les devinettes de `02/15/26`),
   `CLAUDE_CODE_TOOL_MEMORY_LIMIT=1G` (plafond cgroup des commandes, 2.1.304), `CLAUDE_CODE_PLUGIN_DIR_WATCH=0` (2.1.321),
   `CLAUDE_CODE_TRANSCRIPT_LOCAL_GC=1` (journaux > 5 Mo allégés, 2.1.296 ; le début d'avant compactage disparaît de l'affichage),
   `MCP_DISCOVERY_CACHE=1` (2.1.292), `CLAUDE_CODE_STREAM_EVENT_HOLD_MS` + contrôle `set_has_subscribers:false` quand personne ne
   regarde (moins de JSON.parse/SSE ; lu seulement dans les types du SDK 0.3.337).
5. **Fiabilité `-p`** : en flux JSON, une commande de fond est coupée à 30 min (2 h maximum) ; dans le terminal, jamais (2.1.288)
   ⇒ régler `BASH_DEFAULT_TIMEOUT_MS` / `BASH_MAX_TIMEOUT_MS`.
6. **git sur serveur** : chaque session qui démarre lance son `git fetch` (hook d'PROJET) ⇒ 3 en même temps observés ; verrou + « pas si
   fait il y a moins de 2 min ». Jamais de worktree complet d'PROJET sur la carte SD (règle écrite le 06/12).
7. **Codex** : lancer le binaire natif au lieu du lanceur Node (un Node de moins par tour sous Windows) ; version minimale 0.172
   (0.164/0.166/0.172 corrigent la reprise à chaque message, celle de KloniDesk) — ce PC a 0.167. App-server persistant : seulement
   après mesure de sa RAM au repos (`codex.exe` = 369 Mo). https://github.com/openai/codex/releases
8. **Antigravity** : `agy usage --json` (1.5.22, 02/12) au lieu de démarrer agy + serveur de langage + CSRF pour lire un quota ;
   `agy conversations clean --older-than` chaque semaine (plus de purge depuis 1.5.15 ⇒ croissance sans fin) ; `--print-timeout 60m`
   (sinon agy zombie) ; mise à jour par KloniDesk comme `47` (ce PC : agy 1.1.2 du 14/07, serveur : 1.5.25).
   https://github.com/google-antigravity/antigravity-cli/releases

## 2. Fonctions (priorité 1-2)
- **Claude** : jauge de contexte exacte `get_context_usage` (SDK 0.3.304) ; messages « maintenant » / « après ce tour »
  (`priority: now|next`, 0.3.286) ; tâches de fond pilotables `stop_task` / `get_task_output` (0.3.292) ; alertes santé
  `credential_expires_at` (2.1.318) et `session_writes_lost` (disque plein, 0.3.317) ; hooks répondus par Node sans lancer bash
  (`hook_callback`, 0.3.317) ; reprise auto d'un tour coupé `CLAUDE_CODE_RESUME_INTERRUPTED_TURN` (⚠️ bugs passés = tours rejoués,
  essai d'abord).
- **Codex** : `turn/steer` (réorienter sans couper) + `turn/interrupt` ; quotas OFFICIELS `account/rateLimits/read` + `ordinaryUsageAllowed`
  (remplace l'appel privé `wham/usage` à User-Agent déguisé — gênant en open source) ; jauge de contexte poussée
  (`thread/tokenUsage/updated`, plus de relecture du disque) ; diff et plan du tour ; sous-agents Codex (`collab_tool_call`, déjà
  dans `exec --json`) ; `todo_list` affichée ; vraies autorisations au lieu de `--dangerously-bypass-...` (réglage sûr par défaut).
- **Antigravity** : vrais jetons `result.usage` (au lieu d'une estimation en caractères) ; limite 5 h / hebdo ⇒ bascule de compte
  et relance du message ; modèle et `--effort` séparés, Hydrogen pour le relecteur.
- **Interface** (opencode, Happy/hapi, vibe-kanban, Nimbalyst, claude-squad) : notifications où l'on répond (question + 2-3
  réponses en boutons, `replyChoices` existe) ; revue de diff avec commentaire par ligne renvoyé dans la file de la session ;
  session isolée en worktree git (option par projet, désactivée pour PROJET) ; validateur des lignes JSONL avec compteur « type
  inconnu » (une mise à jour de Claude qui change le format se voit au lieu de perdre des messages) ; export Markdown.
- **ACP** (Agent Client Protocol, 46 agents au registre au 02/12) : un module « agent ACP générique » ouvrirait Copilot, Cursor,
  Kiro, OpenCode… pour presque rien ; Claude et Codex restent en direct (l'adaptateur ajoute un processus et fait perdre
  `--chrome`, les permissions stdio et Remote Control). Après le passage d'agy en `agy acp`.

## 3. Open source (même dépôt partout, partageable sans secrets)
- Configuration HORS dépôt (dossier de données) + `config.example.json` + schéma, valeurs privées par `{env:VAR}` / `{file:chemin}`
  (modèle opencode, https://opencode.ai/docs/config).
- Installation en une commande (`npx klonidesk`, `install.sh` / `install.ps1` qui posent le service) ; atout à mettre en tête du
  README : ZÉRO dépendance (CloudCLI en a 64).
- 127.0.0.1 par défaut ; hors local : appairage du téléphone par QR à usage unique (5 min) + essais limités ; liste blanche
  hôte/origine réglable ; `SECURITY.md` ; « aucune télémétrie » écrit noir sur blanc.
- Licence : MIT conseillée (adoption) ; AGPL si on veut empêcher un clone hébergé fermé. Décision de l’auteur.
- ⛔ Conditions Anthropic (https://code.claude.com/docs/en/legal-and-compliance) : interdit de « collect, store, or intermediate
  Claude.ai credentials or session tokens » et d'utiliser « Claude Code » dans le nom ou le logo. ⇒ dans la version PUBLIQUE,
  désactiver par défaut la lecture du jeton OAuth (dictée, quotas, `reset_rate_limits`) et la bascule automatique entre comptes.
- Avant de rendre public : fouiller l'historique git ; un secret commité y reste pour toujours ⇒ publier depuis un dépôt neuf
  (l'export actuel `tools/oss-export.js` va dans ce sens).

## À ignorer
- Réécriture en appli de bureau (Electron/Tauri) : l'inverse de léger, inutilisable sur le Pi.
- Serveur relais central chiffré (Happy : PostgreSQL + Redis) et liens de partage hébergés (opencode les a abandonnés le 15/10/2026).
- `codex mcp-server` (supprimé en 0.154) ; Gemini CLI comme moteur (plus de comptes perso depuis le 18/06/2026) ; adaptateurs ACP
  pour Claude/Codex ; variables non documentées trouvées dans le code du SDK.
