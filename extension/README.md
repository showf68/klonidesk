# KloniDesk Chrome

Extension navigateur officielle de **KloniDesk** : permet aux sessions KloniDesk (**Claude**, **Codex** et **Gemini**) de piloter votre vrai navigateur Chrome via les outils `mcp__chrome__*` (onglets, clics, saisie, captures, console, réseau, téléchargements), indépendamment du compte ou du moteur IA utilisé.

## Installer (une fois par Chrome)
1. Ouvrir `chrome://extensions` et activer le **Mode développeur** (en haut à droite).
2. Cliquer sur **Charger l'extension non empaquetée** et choisir le dossier `extension/` de votre installation KloniDesk.
3. Ouvrir votre page KloniDesk (en local sur `http://127.0.0.1:<port>` ou sur votre serveur distant HTTPS) dans ce Chrome : la liaison s'établit automatiquement, sans saisie manuelle.

## Fonctionnement
- **`kd-bridge.js`** : pont léger actif uniquement sur les pages KloniDesk (`meta[name="kloni-ver"]`), permettant l'appairage automatique sur n'importe quel domaine auto-hébergé (HTTPS, LAN, Tailscale, localhost) sans aucun domaine codé en dur.
- **`sw.js`** : liaison résiliente par requêtes HTTP long-poll (`POST /api/ext/poll`, résultats via `/api/ext/reply`), compatible local, reverse proxy et Cloudflare Access.
- **`tools.js`** + **`page-agent.js`** : outils navigateur via `chrome.debugger` et groupe d'onglets dédié par session.
- **Popup** : état des serveurs reliés, bouton **Pause**, reconnexion, journal des actions et bouton **Oublier**.

## Tester
Depuis la racine du dépôt KloniDesk :
```bash
node test/extension-chrome.js
```
