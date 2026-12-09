# KloniDesk

**A fast, lightweight workspace for Claude Code, Codex and Gemini.** Drive your local and self-hosted AI coding agents from one clean interface — web desktop, Chrome extension, and Android app — all in a single repository. Pure Node.js (**zero npm packages**), pre-compressed Brotli/Gzip bundles, lazy-loaded panels (~176 KB initial transfer).

[Français](README.fr.md) · [עברית](README.he.md)

> KloniDesk is an independent, open-source project (MIT). It is not made, endorsed or supported by Anthropic, OpenAI or Google. KloniDesk drives the official CLIs installed on your machine (`claude`, `codex`, `agy`); it ships no models and stores all credentials strictly on your own devices.

## One Repository, Three Cohesive Pieces

1. **Desktop & Cloud Server (`kloni.js`, `src/`, `web/`)**
   - Multi-engine sessions (**Claude**, **Codex**, **Gemini / Antigravity**) side by side, each with its own model, thinking effort, permission mode, and working folder.
   - Guided **first-launch onboarding** (FR / EN / HE) with automatic CLI detection and **1-click CLI installer**.
   - Unified **multi-account & usage quota manager** across Claude, Codex and Google accounts.
   - Readable conversations, foldable tool calls, live sub-agent chips, file explorer, diffs & rewind, scheduled tasks, voice dictation, command palette (`Ctrl+K`), light & dark themes.
2. **Chrome Extension (`extension/`)**
   - Lets **any** KloniDesk session (Claude, Codex or Gemini, regardless of account) drive your real Chrome browser (`mcp__chrome__*`: tabs, clicks, forms, screenshots, console, network, downloads).
   - **Zero hardcoded domain**: pairs automatically with any local (`127.0.0.1`) or self-hosted HTTPS KloniDesk via `kd-bridge.js`.
3. **Android App (`android/`)**
   - Native Jetpack Compose app (`oss` flavor `io.klonidesk.app`) with **no Google account or central server required**.
   - **Multi-machine control**: pair your self-hosted KloniDesk Cloud and/or LAN/Tailscale PCs via a one-time pairing code, and bridge local PCs to your own Cloud over an outbound WebSocket (no router ports to open).

## Quick Start (Local)

### Requirements
- [Node.js](https://nodejs.org) 22+
- Chrome, Chromium or Edge
- At least one CLI (`claude`, `codex`, or `agy`) — or install them in 1 click directly from KloniDesk's welcome wizard

### Install & Run
```bash
git clone https://github.com/showf68/klonidesk.git
cd klonidesk
node kloni.js
```

- **Windows** (desktop & Start menu shortcuts): `powershell -ExecutionPolicy Bypass -File Setup-KloniDesk.ps1`
- **Linux / macOS**: `bash install.sh` (or simply `node kloni.js`)
- **Headless server**: `node kloni.js --no-open --port=47999`

## Remote Access & Multi-Machine Bridge

KloniDesk runs identically on your laptop and on a self-hosted Linux server/VPS (see `server/`):
- **Direct pairing (LAN / Tailscale / reverse proxy)**: open **Settings → Pair a phone or PC** to generate a 10-minute one-time pairing code. Enter the server URL + code in the Android app (no Google account or Cloudflare Access required).
- **Multi-machine WebSocket bridge**: connect one or more local PCs to your own KloniDesk Cloud (**Settings → Link this PC to my KloniDesk Cloud**). The PC opens an outbound WebSocket (`/api/bridge/ws`); your Cloud lists all connected PCs (`/api/machines`) so the Android app can switch between Cloud and local PCs in one tap.
- **Optional Cloudflare Access**: if you set `publicHost`, `accessTeam`, `accessAud` and `allowedEmails` in `config.json`, KloniDesk automatically enforces RS256 Cloudflare Access JWT validation.

## Building the Android App

```bash
cd android
./gradlew :app:assembleOssDebug
```

The open-source `oss` flavor (`io.klonidesk.app`) compiles out of the box with zero external keys or Firebase config.

## Configuration

Copy `config.example.json` to your data folder as `config.json` (all keys are optional):

| OS | Data folder |
|---|---|
| Windows | `%LOCALAPPDATA%\KloniDesk` |
| macOS / Linux | `~/.local/share/klonidesk` |

## Tests

```bash
node tools/check-page.js src && node tools/check-page.js   # syntax, ordering, duplicate globals
node test/compression-et-lazy.js                           # Brotli/Gzip + 12 lazy modules + 404 guards
node test/pont-et-appairage.js                             # 2-server QR/code pairing + outbound WS bridge
node test/version-publique.js                              # public safety guards (no private token leak)
node test/page-erreurs.js                                  # real headless Chromium boot + login gate
```

## Security & License

By default, KloniDesk binds strictly to `127.0.0.1`, verifies `Host`/`Origin`, uses a per-start random token + strict nonce CSP, and stores paired device tokens as SHA-256 hashes. See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

Licensed under **MIT** — see [LICENSE](LICENSE).
