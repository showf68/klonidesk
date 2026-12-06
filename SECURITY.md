# Security

KloniDesk starts Claude Code sessions on your machine with **your** account and the permissions **you** choose. Treat access to its window like access to your terminal.

## How it is protected

- **Local only.** The server binds to `127.0.0.1`. It is not reachable from your network.
- **Host and Origin checks** on every request (against DNS rebinding and cross-site requests).
- **Random token**, new at each cold start, compared in constant time; kept in the tab (`sessionStorage`), never in a cookie. The state file that holds it is readable by your user only.
- **Content-Security-Policy with a per-page nonce**: only KloniDesk's own scripts run, whatever a model or a web page writes into a conversation.
- **Files served to the page** are limited to your projects folder, uploads and temporary files; secret-looking folders (`.git`, `.ssh`, `conf`, `secrets`, `.env`) and symbolic links that leave those folders are refused.
- **Permissions**: by default Claude asks before acting. "Allow everything" is an explicit setting.

## What KloniDesk does not protect you from

- A prompt injection that convinces Claude to do something harmful **inside the permissions you granted**. Keep the default (ask) for work on untrusted content.
- Anyone who can already run programs as your user.

## Experimental features

Voice dictation and plan-usage gauges call endpoints that are not documented for third-party use and reuse the sign-in of your local Claude Code. They are optional; if you prefer not to use them, do not click the microphone and ignore the gauges.

## Reporting a vulnerability

Please open a private security advisory on the repository (Security → Report a vulnerability) rather than a public issue. Describe what you did, what happened and what you expected.
