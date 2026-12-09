# KloniDesk

**Un espace de travail léger et rapide pour Claude Code, Codex et Gemini.** Pilotez vos agents IA locaux et auto-hébergés depuis une seule interface — bureau web, extension Chrome et application Android — réunis dans un dépôt unique. Node.js pur (**zéro package npm**), assets pré-compressés Brotli/Gzip, panneaux chargés à la demande (~176 Ko au démarrage).

[English](README.md) · [עברית](README.he.md)

> KloniDesk est un projet open source indépendant (licence MIT). Il n'est ni produit ni affilié à Anthropic, OpenAI ou Google. KloniDesk pilote les CLI officiels installés sur votre machine (`claude`, `codex`, `agy`) ; vos identifiants et conversations restent exclusivement chez vous.

## Un seul dépôt, 3 briques cohérentes

1. **Serveur & interface Web (`kloni.js`, `src/`, `web/`)**
   - Sessions **Claude**, **Codex** et **Gemini (Antigravity)** côte à côte, chacune avec son modèle, son niveau de réflexion, son mode de permissions et son dossier.
   - **Assistant de 1er lancement** multilingue (FR / EN / HE) avec détection et **installation en 1 clic des CLI**.
   - **Gestion unifiée des comptes et quotas** pour Claude, Codex et Google.
   - Explorateur de fichiers intégré, diffs et retour en arrière, tâches planifiées, dictée vocale, palette `Ctrl+K`, thèmes clair et sombre.
2. **Extension Chrome (`extension/`)**
   - Permet à **toutes** les sessions KloniDesk (Claude, Codex, Gemini, quel que soit le compte) de piloter votre vrai navigateur Chrome (`mcp__chrome__*`).
   - **Zéro domaine en dur** : liaison automatique avec tout serveur KloniDesk local (`127.0.0.1`) ou distant HTTPS via `kd-bridge.js`.
3. **Application Android (`android/`)**
   - Appli native Jetpack Compose (flavor `oss` `io.klonidesk.app`) **sans compte Google ni serveur central chez nous**.
   - **Multi-machines** : appairez votre KloniDesk Cloud et/ou vos PC locaux (LAN, Tailscale) par code à usage unique, et reliez vos PC locaux à votre propre KloniDesk Cloud via un pont WebSocket sortant (aucun port à ouvrir sur votre box).

## Installation rapide (local)

### Prérequis
- [Node.js](https://nodejs.org) 22 ou plus récent
- Chrome, Chromium ou Edge
- Au moins un CLI (`claude`, `codex` ou `agy`) — ou installez-les en 1 clic depuis l'écran d'accueil

### Lancer
```bash
git clone https://github.com/showf68/klonidesk.git
cd klonidesk
node kloni.js
```

- **Windows** (raccourcis Bureau + Menu Démarrer) : `powershell -ExecutionPolicy Bypass -File Setup-KloniDesk.ps1`
- **Linux / macOS** : `bash install.sh` (ou directement `node kloni.js`)
- **Serveur sans écran** : `node kloni.js --no-open --port=47999`

## Accès distant & pont multi-machines

Le même code tourne en local et sur votre serveur Linux/VPS (exemples systemd dans `server/`) :
- **Appairage direct par code** : dans **Paramètres → Appairer un téléphone ou un PC**, générez un code à usage unique (10 min). Saisissez l'adresse + le code dans l'appli Android.
- **Pont WebSocket sortant (PC locaux → votre Cloud)** : dans **Paramètres → Relier ce PC à mon KloniDesk Cloud**, collez le code PC généré sur votre Cloud. Le PC ouvre un WebSocket sortant (`/api/bridge/ws`) et apparaît aussitôt dans le sélecteur de machines de l'appli Android (`/api/machines`).
- **Cloudflare Access (optionnel)** : si `publicHost`, `accessTeam`, `accessAud` et `allowedEmails` sont définis dans `config.json`, la vérification JWT RS256 Cloudflare Access s'active automatiquement.

## Compiler l'application Android

```bash
cd android
./gradlew :app:assembleOssDebug
```

La flavor open source `oss` (`io.klonidesk.app`) compile sans aucune clé externe ni configuration Firebase.

## Configuration

Copiez `config.example.json` en `config.json` dans votre dossier de données (tout est facultatif) :

| Système | Dossier de données |
|---|---|
| Windows | `%LOCALAPPDATA%\KloniDesk` |
| macOS / Linux | `~/.local/share/klonidesk` |

## Tests

```bash
node tools/check-page.js src && node tools/check-page.js   # syntaxe, ordre, doublons
node test/compression-et-lazy.js                           # Brotli/Gzip + 12 modules lazy + garde 404
node test/pont-et-appairage.js                             # appairage QR/code + pont WS 2 serveurs
node test/version-publique.js                              # gardes version publique
node test/page-erreurs.js                                  # ouverture Chromium sans erreur
```

## Licence

MIT — voir [LICENSE](LICENSE).
