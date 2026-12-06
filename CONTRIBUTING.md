# Contributing

Thank you for looking under the hood.

## Layout

- `kloni.js` — tiny loader. The server lives in `src/NN-topic.js`, loaded in order into one shared scope (like `<script>` tags). No packages.
- `web/` — the page: `index.html`, `css/`, `js/NN-topic.js` (same ordered loading), `i18n/` translations.
- `tools/` — helpers (`check-page.js` verifies that no file calls, at load time, a function declared in a later file).
- `test/` — end-to-end tests. `page-erreurs.js` is free and catches script errors; run it after any change to the page.

Code comments are in French (the project started that way); issues and pull requests are welcome in English, French or Hebrew.

## Rules of the house

1. **No dependencies.** If Node or the browser can do it, we do it ourselves.
2. **Security rules are never removed**: local binding, Host/Origin checks, token, CSP nonce, file allow-list.
3. **A change is done when it is proven**: a test that fails before and passes after, or a measured before/after.
4. Never press `Escape` in an automated test of the page: Escape means "stop Claude".

## Adding a language

Copy `web/i18n/en.json` to `web/i18n/<code>.json`, translate the values (keys are the French source strings, keep them as they are), then run `node tools/i18n-check.js` to see what is missing. Right-to-left languages: add the code to `RTL` in `web/js/00-i18n.js`.
