// Test des comptes Google (30/11/2026) : lecture du quota par un FAUX agy (aucun reseau, aucun vrai compte). Usage : node test/comptes-google.js
// Temoins : bon jeton CSRF -> jauges ; agy sans connexion -> « connexion expiree » ; bucket sature (champ absent) -> 100 % ; fenetre finie -> 0 %.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), crypto = require('crypto'), { spawn } = require('child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kloni-gg-'));
const fake = path.join(tmp, 'agy');
fs.writeFileSync(fake, `#!${process.execPath}
const http = require('http'), fs = require('fs'), path = require('path');
const home = process.env.HOME, csrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
const tok = path.join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
if (process.argv[2] === 'models') { const m = fs.existsSync(tok) && fs.readFileSync(tok, 'utf8').startsWith('limite') ? ['gemini-4-hydrogen-high\tHydrogen'] : ['gemini-4-neon-high\tNeon', 'gemini-4-hydrogen-high\tHydrogen']; console.log(m.join('\\n')); process.exit(0); }
if (!fs.existsSync(tok)) { console.error("Error: authentication required. Run 'agy' to log in, then retry."); process.exit(1); }
const mode = fs.readFileSync(tok, 'utf8').trim();
const soon = new Date(Date.now() + 3600e3).toISOString(), past = new Date(Date.now() - 3600e3).toISOString();
const q = (label, rem, t) => ({ label, quotaInfo: Object.assign(rem === undefined ? {} : { remainingFraction: rem }, { resetTime: t }) });
const us = { userStatus: { email: mode + '@test.io', userTier: { name: 'Google AI Pro' }, cascadeModelConfigData: { clientModelConfigs: [
  q('Gemini 4 Neon (High)', mode === 'plein' ? undefined : 0.25, soon), q('Gemini 4 Hydrogen (Low)', mode === 'plein' ? undefined : 0.25, soon),
  q('Claude Opus 5.5 (High)', 0.9, mode === 'fini' ? past : soon), q('GPT-OSS 120B (Medium)', 0.9, soon), { label: 'sans quota' } ] } } };
const sum = { response: { groups: [ { displayName: 'Gemini Models', buckets: [ { window: 'weekly', remainingFraction: 0.7, resetTime: soon }, { window: '5h', remainingFraction: 0.25, resetTime: soon } ] }, { displayName: 'Claude and GPT models', buckets: [ { window: 'weekly', resetTime: soon }, { window: '5h', remainingFraction: 0.9, resetTime: mode === 'fini' ? past : soon } ] } ] } };
const srv = http.createServer((req, res) => { if (req.url.endsWith('RetrieveUserQuotaSummary') && mode !== 'ancien' && mode !== 'plein' && req.headers['x-codeium-csrf-token'] === csrf) { res.end(JSON.stringify(sum)); return; } if (req.headers['x-codeium-csrf-token'] !== csrf) { res.end(JSON.stringify({ code: 'unauthenticated', message: 'unauthenticated: missing CSRF token' })); return; } res.end(JSON.stringify(us)); });
srv.listen(0, '127.0.0.1', () => { const dir = path.join(home, '.gemini', 'antigravity-cli', 'log'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'cli-test.log'), 'I1130 Language server listening on random port at ' + srv.address().port + ' for HTTP\\n'); });
process.stdin.resume();
`, { mode: 0o755 });
const ctx = { writeLater: (f, d, m) => fs.writeFileSync(f, d, m ? { mode: m } : {}), require, process: { env: { KLONIDESK_NO_ALERTS: '1' } }, Buffer, Date, Math, JSON, Object, Promise, console, fs, path, os, crypto, spawn, setTimeout, setInterval, clearTimeout, clearInterval, fetch, AbortSignal, URL,
  DATA_DIR: tmp, HOME: tmp, CONFIG: { agy: fake }, IS_WIN: false, log: () => {}, ALIAS_RE: /^[\p{L}\p{N} ._-]{1,24}$/u, ANSI_RE: /\x1b\[[0-9;]*m/g, freeAlias: b => b + ' 2',
  killTree: p => { if (p && p.exitCode === null && p.pid) { try { process.kill(-p.pid, 'SIGKILL'); } catch (e) { try { process.kill(p.pid, 'SIGKILL'); } catch (e2) { /* fini */ } } } } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '44-comptes-google.js'), 'utf8') + '\n;this.GG = GG; this.ggImport = ggImport; this.ggDiscover = ggDiscover; this.ggUsage = ggUsage; this.ggView = ggView; this.ggOp = ggOp; this.ggGet = ggGet; this.ggHome = ggHome; this.GG_TOK = GG_TOK; this.ggPick = ggPick; this.ggRatesGet = a => ggRates.get(a);', ctx);
let ok = true; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };
const addAcc = (alias, content) => { const a = { alias, id: alias }; fs.mkdirSync(path.dirname(path.join(ctx.ggHome(a), ctx.GG_TOK)), { recursive: true }); if (content) fs.writeFileSync(path.join(ctx.ggHome(a), ctx.GG_TOK), content + ' '.repeat(30)); ctx.GG.list.push(a); return a; };
(async () => {
  const src = path.join(tmp, '.gemini', 'antigravity-cli'); fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, 'antigravity-oauth-token.ravy'), 'normal' + ' '.repeat(30)); fs.writeFileSync(path.join(src, 'antigravity-oauth-token'), 'actif');
  check('decouverte : seul le jeton nomme est propose', JSON.stringify(ctx.ggDiscover()) === '["ravy"]', ctx.ggDiscover());
  const imp = ctx.ggImport('ravy'); check('import : compte ajoute, jeton copie, plus propose', !!imp && ctx.ggDiscover().length === 0 && ctx.GG.list.length === 1, ctx.GG.list);
  const r1 = await ctx.ggUsage(imp, true);
  check('quota : Gemini 5 h 75 % et semaine 30 % utilises', r1.gem && r1.gem.h5.pct === 75 && r1.gem.d7.pct === 30, r1);
  check('quota : Claude + GPT 5 h 10 %, semaine vide (champ absent) = 100 %', r1.cl && r1.cl.h5.pct === 10 && r1.cl.d7.pct === 100, r1);
  check('quota : forfait et e-mail lus', r1.plan === 'Pro' && r1.email === 'normal@test.io', r1);
  const plein = addAcc('plein', 'plein'); const r2 = await ctx.ggUsage(plein, true);
  check('temoin : repli GetUserStatus, champ absent = 100 %, pas de semaine inventee', r2.gem && r2.gem.h5.pct === 100 && r2.gem.d7 === null, r2);
  const fini = addAcc('fini', 'fini'); const r3 = await ctx.ggUsage(fini, true);
  const v = ctx.ggView().list.find(x => x.alias === 'fini');
  check('temoin : fenetre finie = 0 % dans la vue', v && v.cl && v.cl.h5.pct === 0 && v.gem.h5.pct === 75, v);
  const sans = addAcc('sans', null); const r4 = await ctx.ggUsage(sans, true);
  check('temoin : pas de jeton = « pas connecte », aucun faux %', r4.error === 'pas connecte' && !r4.gem, r4);
  // jeton present mais agy refuse (faux agy sans fichier : on le retire apres le test de connexion)
  const mort = addAcc('mort', 'x'); fs.unlinkSync(path.join(ctx.ggHome(mort), ctx.GG_TOK)); fs.writeFileSync(path.join(ctx.ggHome(mort), ctx.GG_TOK), 'y'.repeat(30));
  const sanscsrf = await ctx.ggOp({ op: 'gg-rename', alias: 'mort', to: 'mort2' }); check('renommer', sanscsrf[0] === 200 && ctx.ggGet('mort2'), sanscsrf);
  const rm = await ctx.ggOp({ op: 'gg-remove', alias: 'mort2' }); check('retirer : compte et dossier effaces, ~/.gemini intact', rm[0] === 200 && !ctx.ggGet('mort2') && !fs.existsSync(ctx.ggHome(mort)) && fs.existsSync(path.join(src, 'antigravity-oauth-token.ravy')), rm);
  const lim = addAcc('limite', 'limite'); await ctx.ggUsage(lim, true);
  check('modeles lus par compte (Pro : Neon ; limite : Hydrogen seul)', JSON.stringify(ctx.ggRatesGet('ravy').models) === '["gemini-4-neon-high","gemini-4-hydrogen-high"]' && JSON.stringify(ctx.ggRatesGet('limite').models) === '["gemini-4-hydrogen-high"]', [ctx.ggRatesGet('ravy'), ctx.ggRatesGet('limite')]);
  ctx.GG.active = 'limite';
  check('Neon : le compte actif qui ne le propose pas est ecarte (temoin : Hydrogen le garde)', ctx.ggPick('gemini-4-neon-high').alias !== 'limite' && ctx.ggPick('gemini-4-hydrogen-high').alias === 'limite', [ctx.ggPick('gemini-4-neon-high').alias, ctx.ggPick('gemini-4-hydrogen-high').alias]);
  check('modele inconnu de tous : aucun compte (message clair)', ctx.ggPick('claude-opus-9') === null, ctx.ggPick('claude-opus-9'));
  const bad = await ctx.ggOp({ op: 'gg-code', alias: 'ravy', code: 'abc' }); check('code sans connexion en cours refuse', bad[0] === 400, bad);
  console.log(ok ? 'TOUT OK' : 'ECHEC'); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(ok ? 0 : 1);
})();
