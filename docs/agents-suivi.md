# Suivre les sous-agents d'arriere-plan

Un sous-agent (outil `Agent`, `run_in_background`) peut travailler 30 a 90 min. Trois choses permettent de le suivre.

## Pour le principal : `agent_watch`

Chaque session Claude recoit un serveur MCP `agents` (`/mcp-agents/<session>`, local, meme cle que le MCP navigateur). Outil : `mcp__agents__agent_watch`.

- Sans argument : liste `fini` / `arrete` / `echec` / `vivant` / `SILENCE` (aucune ecriture depuis 5 min), age de la derniere ecriture. Les agents arretes via `TaskStop` (`<status>killed</status>` dans le journal parent ou `stoppedByUser` dans `.meta.json`) apparaissent en `arrete`, jamais en `SILENCE`.
- `{agent: "<id>"}` (id, prefixe, ou `tool_use_id`) : nombre d'appels d'outils, fichiers ecrits, outils lances sans resultat (commande longue ?), derniers evenements, `{events: N}` pour en voir plus (max 40).
- Lecture seule ; seule la queue du journal (400 Ko) est lue ; lignes JSON incompletes ignorees.

Donner une consigne : `SendMessage {to: "<id>"}`. Arreter : `TaskStop`. Ce sont des outils du principal.

## Pour l'utilisateur : panneau d'un agent

Clic sur la pastille d'un agent (barre au-dessus de la saisie) : en haut, le journal reel (rafraichi toutes les 5 s, alerte orange apres 5 min de silence), en bas un champ **Envoyer une consigne** et **Arreter** (deux clics).

## Limites connues

- Claude Code n'offre aucun moyen d'ecrire dans un sous-agent ou de le tuer depuis l'exterieur : la consigne et l'arret sont **un message au principal**, qui les execute au prochain tour (ou immediatement s'il est en train de travailler). Pas d'`agent_nudge` direct.
- Le compte d'outils est celui de la fenetre lue (`>=` si le journal est plus gros).
- Les comptes rendus `SendMessage {to:"main"}` d'un sous-agent s'affichent en ligne `Agent X : ...` si Claude Code les injecte sous la forme `<teammate-message teammate_id=".." summary="..">`. Ce format est suppose, non verifie sur un flux reel.
- Sessions Claude seulement (pas Codex ni Gemini : ils n'ont pas de sous-agents d'arriere-plan de ce type).
- Chaines de la page non traduites (EN/HE) pour l'instant.
