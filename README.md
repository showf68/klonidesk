<p align="center">
  <img src="./assets/hero.png" width="100%" alt="KloniDesk local workspace for Claude Code, Codex and Gemini" />
</p>

# KloniDesk

**One fast, local workspace for Claude Code, Codex and Gemini — plus your real Chrome browser.**  
Pure Node.js (**zero npm packages**, ~60 MB RAM, ~176 KB Brotli boot). Everything runs locally on your machine with your own subscriptions.

[Français](README.fr.md) · [עברית](README.he.md)

> KloniDesk is an independent, open-source project (MIT). It is not made, endorsed or supported by Anthropic, OpenAI or Google. It drives the official CLIs installed on your computer (`claude`, `codex`, `agy`); no cloud account, no proxy, no telemetry.

---

## Why KloniDesk?

- **All your agents & accounts in one place** — Run **Claude Code**, **Codex**, and **Gemini (Antigravity)** side by side. Manage **multiple accounts per engine** with live 5h/7d usage gauges and automatic fallback.
- **Drives your real Chrome (`extension/`)** — Unlike headless browsers that start logged out, the built-in Chrome extension lets **any** session (Claude, Codex, or Gemini) control your real signed-in Chrome tabs, forms, console, network, and downloads, with **site notes** and **replayable recipes** (plus a customizable blocked-sites safety list).
- **Zero dependencies, instant startup** — Pure Node.js + vanilla JS/CSS (no Electron, no Vite, no `node_modules`). Pre-compressed Brotli/Gzip bundles and lazy-loaded panels (~176 KB initial transfer).
- **100% local & private** — Binds strictly to `127.0.0.1` by default, per-launch random token + strict nonce CSP. No third-party cloud relay, no machine limit.
- **Watch your background sub-agents** — a panel per agent (live journal, silence alert, send an instruction, stop) and an `agent_watch` tool so the main session can answer "where is the agent?" in one call ([docs/agents-suivi.md](docs/agents-suivi.md)).
- **Built for real daily work** — Guided first-launch onboarding with 1-click CLI install, readable foldable tool calls, file explorer, diffs & file rewind, scheduled tasks, voice dictation, command palette (`Ctrl+K`), light & dark themes, EN / FR / HE (RTL).

---

## Quick Start (100% Local)

### Requirements
- [Node.js](https://nodejs.org) 22+
- Chrome, Chromium, or Edge
- At least one CLI (`claude`, `codex`, or `agy`) — or install them in **1 click** from KloniDesk's welcome screen

### 1. Install & Run in 1 Line

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/showf68/klonidesk/main/install.ps1 | iex
```

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/showf68/klonidesk/main/install.sh | bash
```

**Or manually with Git:**
```bash
git clone https://github.com/showf68/klonidesk.git
cd klonidesk
node kloni.js
```

KloniDesk opens automatically in a clean app window and guides you to sign in to Claude, Codex, and/or Gemini.

---

### 2. Enable the Chrome Extension (2 steps)

Let your local Claude, Codex, and Gemini sessions interact with your real Chrome browser:

1. Open `chrome://extensions` in Chrome and enable **Developer mode** (top right).
2. Click **Load unpacked** and select the `extension/` folder inside your KloniDesk directory (its exact path is printed by the installer).

The extension pairs automatically with your local KloniDesk — no domain or API key to configure.

---

## Configuration

Everything works out of the box with zero config. Optional overrides go into `config.json` (see `config.example.json`):

| OS | Data folder |
|---|---|
| Windows | `%LOCALAPPDATA%\KloniDesk` |
| macOS / Linux | `~/.local/share/klonidesk` |

## Tests

```bash
node tools/check-page.js src && node tools/check-page.js   # syntax, ordering, duplicate globals
node test/compression-et-lazy.js                           # Brotli/Gzip + 12 lazy modules
node test/version-publique.js                              # public safety guards
node test/page-erreurs.js                                  # headless Chromium boot & UI checks
```

## Optional / Advanced

KloniDesk is designed local-first. The repository also contains optional, self-hosted building blocks for later use:
- **Headless Linux server / VPS**: `node kloni.js --no-open --port=47999` (systemd examples in `server/`).
- **Remote access & experimental Android client**: hidden under *Settings → Remote access, Cloud & mobile app (optional)* and `android/`.

## Security & License

See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md).  
Licensed under **MIT** — see [LICENSE](LICENSE).
