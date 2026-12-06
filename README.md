# KloniDesk

**A light desktop window for Claude Code.** The same CLI you already use — your `CLAUDE.md`, skills, hooks, memory, MCP servers — shown in a clean window instead of a terminal. Node only, **zero npm packages**, about 60 MB of memory.

[Français](README.fr.md) · [עברית](README.he.md)

> KloniDesk is an independent, unofficial project. It is not made, endorsed or supported by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic. KloniDesk drives the official `claude` command line installed on your machine; it does not replace it and ships no model.

## What you get

- **Several sessions side by side**, each with its model, its permission mode and its own folder. The sidebar shows who is working, who is waiting for you, who is done.
- **Readable conversations**: actions grouped in one foldable line, sub-agents in live chips, images and files previewed, right-to-left text handled per paragraph.
- **Permission cards** (Yes / Yes and don't ask again / No) and questions as buttons.
- **Queue**: type while Claude works, the message leaves at the end of the turn.
- **Sessions of your terminal** appear too: watch them live, copy them, or move them into the window.
- **Scheduled tasks**: "tomorrow at 10:00, check X" opens a real session by itself.
- **Costs**, context gauge, modified files, rewind of files to an earlier message.
- **Light and dark**, text size, keyboard shortcuts, command palette (Ctrl+K).

## Requirements

- [Node.js](https://nodejs.org) 22 or newer
- [Claude Code](https://docs.claude.com/en/docs/claude-code) installed (`claude` works in your terminal); signing in can be done from the window
- Chrome, Chromium or Edge (the window is a browser "app" window)

## Install and run

```bash
git clone https://github.com/OWNER/klonidesk.git
cd klonidesk
node kloni.js
```

A window opens. That's all: there is nothing to build and nothing to install with npm. If no Claude or Codex account is signed in yet, the window shows a single sign-in screen first: nothing else works until one account is connected.

- **Windows** — for a desktop shortcut and a Start menu entry: `powershell -ExecutionPolicy Bypass -File Setup-KloniDesk.ps1`
- **macOS / Linux** — `node kloni.js` opens Chrome in app mode when it finds it, otherwise your default browser. On a machine without a screen, add `--no-open` and open the printed address yourself.

Useful flags: `--port=47999` (fixed port), `--no-open` (no window), `--restart` (keep the same access token across restarts).

## Settings

Everything is optional. Copy `config.example.json` to the data folder as `config.json`:

| System | Data folder |
|---|---|
| Windows | `%LOCALAPPDATA%\KloniDesk` |
| macOS, Linux | `~/.local/share/klonidesk` |

`devRoot` is the folder that holds your projects (sessions may only start inside it), `defaultProject` the one new sessions open in, `quick` your one-tap buttons above the input, `lockBypassDefault` whether sessions start in "allow everything" mode (**off by default**: Claude asks before acting). Launch buttons at the top left come from `actions.json`.

## Languages

The interface speaks **French, English and Hebrew**; it follows your browser language and can be changed in Settings. Translations live in `web/i18n/*.json` — adding a language is adding one file (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Security in two lines

KloniDesk listens on `127.0.0.1` only, checks the `Host` and `Origin` of every request, and requires a random token that changes at each start. The page runs under a strict Content-Security-Policy. Details and how to report a problem: [SECURITY.md](SECURITY.md).

## Good to know

- KloniDesk can only do what your Claude Code can do, with your account and your limits.
- **Experimental, may stop working at any time**: voice dictation and the plan-usage gauges talk to endpoints of Claude Code that Anthropic does not document for third parties, with the sign-in of your local Claude Code. They are on by default because they are very handy; if they break, the rest keeps working. Resetting usage limits (an irreversible action on your account) is off unless you set `allowLimitReset: true`.
- Remote access (phone, another computer) is **not** part of this release: local use only.

## Tests

```bash
node tools/check-page.js src && node tools/check-page.js   # file ordering, syntax
node test/page-erreurs.js                                  # opens the page headless: any script error fails (free)
E2E_ONLY='securite|decoupes|notifications|outils' node test/e2e.js   # no account needed
node test/e2e.js                                           # full run with real Claude turns (a few cents)
```

## License

MIT — see [LICENSE](LICENSE).
