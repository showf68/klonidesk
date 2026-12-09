<p align="center">
  <img src="./assets/hero.png" width="100%" alt="KloniDesk : espace local pour Claude Code, Codex et Gemini" />
</p>

# KloniDesk

**Un espace de travail local, rapide et léger pour Claude Code, Codex et Gemini — avec votre vrai navigateur Chrome.**  
Node.js pur (**zéro package npm**, ~60 Mo de RAM, ~176 Ko en Brotli au démarrage). Tout tourne chez vous avec vos propres abonnements.

[English](README.md) · [עברית](README.he.md)

> KloniDesk est un projet open source indépendant (licence MIT). Il n'est ni produit ni affilié à Anthropic, OpenAI ou Google. Il pilote les CLI officiels installés sur votre ordinateur (`claude`, `codex`, `agy`) ; aucun compte cloud tiers, aucun proxy, aucune télémétrie.

---

## Pourquoi KloniDesk ?

- **Tous vos agents et comptes au même endroit** — Lancez **Claude Code**, **Codex** et **Gemini (Antigravity)** côte à côte. Gérez **plusieurs comptes par moteur** avec jauges de quota 5h/7j en direct et bascule automatique.
- **Pilote votre vrai Chrome (`extension/`)** — Contrairement aux navigateurs headless qui repartent déconnectés, l'extension Chrome intégrée permet à **toutes** vos sessions (Claude, Codex ou Gemini) d'utiliser votre vrai Chrome déjà connecté (onglets, formulaires, console, réseau, téléchargements) avec **mémoire de sites**, **recettes rejouables** et liste de sites protégés.
- **Zéro dépendance, démarrage instantané** — Node.js pur et JS/CSS natifs (pas d'Electron, pas de `node_modules`). Assets pré-compressés Brotli/Gzip et panneaux secondaires chargés à la demande (~176 Ko au premier chargement).
- **100 % local et privé** — Écoute uniquement sur `127.0.0.1` par défaut, jeton aléatoire par lancement et CSP stricte par nonce. Aucun relais cloud tiers ni limite de machines.
- **Pensé pour le travail quotidien** — Assistant de 1er lancement avec installation des CLI en 1 clic, appels d'outils repliables, explorateur de fichiers, diffs et retour en arrière, tâches planifiées, dictée vocale, palette `Ctrl+K`, thèmes clair/sombre, FR / EN / HE (RTL).

---

## Démarrage rapide (100 % local)

### Prérequis
- [Node.js](https://nodejs.org) 22 ou plus récent
- Chrome, Chromium ou Edge
- Au moins un CLI (`claude`, `codex` ou `agy`) — ou installez-les en **1 clic** depuis l'écran d'accueil de KloniDesk

### 1. Installer et lancer en 1 ligne

**Windows (PowerShell) :**
```powershell
irm https://raw.githubusercontent.com/showf68/klonidesk/main/install.ps1 | iex
```

**macOS / Linux :**
```bash
curl -fsSL https://raw.githubusercontent.com/showf68/klonidesk/main/install.sh | bash
```

**Ou à la main avec Git :**
```bash
git clone https://github.com/showf68/klonidesk.git
cd klonidesk
node kloni.js
```

KloniDesk s'ouvre aussitôt dans une fenêtre dédiée et vous guide pour connecter Claude, Codex et/ou Gemini.

---

### 2. Activer l'extension Chrome (2 étapes)

Pour que vos sessions Claude, Codex et Gemini puissent piloter votre vrai navigateur Chrome :

1. Ouvrez `chrome://extensions` dans Chrome et activez le **Mode développeur** (en haut à droite).
2. Cliquez sur **Charger l'extension non empaquetée** et choisissez le dossier `extension/` dans votre dossier KloniDesk (son chemin exact est affiché par l'installateur).

L'extension se relie toute seule à votre KloniDesk local — aucun domaine ni clé à configurer.

---

## Configuration

Tout fonctionne immédiatement sans fichier de configuration. Des options facultatives peuvent être placées dans `config.json` (voir `config.example.json`) :

| Système | Dossier de données |
|---|---|
| Windows | `%LOCALAPPDATA%\KloniDesk` |
| macOS / Linux | `~/.local/share/klonidesk` |

## Tests

```bash
node tools/check-page.js src && node tools/check-page.js   # syntaxe, ordre, doublons
node test/compression-et-lazy.js                           # Brotli/Gzip + 12 modules lazy
node test/version-publique.js                              # gardes version publique
node test/page-erreurs.js                                  # démarrage Chromium sans erreur
```

## Optionnel / Avancé

KloniDesk est pensé d'abord pour un usage 100 % local. Le dépôt inclut aussi des briques optionnelles pour la suite :
- **Serveur Linux / VPS sans écran** : `node kloni.js --no-open --port=47999` (exemples systemd dans `server/`).
- **Accès distant & client Android expérimental** : repliés dans *Paramètres → Accès distant, Cloud & appli mobile (optionnel)* et dans `android/`.

## Sécurité & Licence

Voir [SECURITY.md](SECURITY.md) et [CONTRIBUTING.md](CONTRIBUTING.md).  
Licence **MIT** — voir [LICENSE](LICENSE).
