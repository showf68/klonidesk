// Test de la mesure de consommation (src/46-consommation.js) sur des donnees SIMULEES a verite connue (03/12/2026).
// Verite : k local = 0,03 % du quota par $ equivalent ; CLOK ajoute 0,03 %/$ sur son propre poids (compte dans le fichier CLOK) ; aucun autre usage.
// Attendu : le taux estime reste proche de 0,03 (CLOK compte => mediane) et « autres » proche de 0. Temoin : sans le fichier CLOK, le taux est GONFLE (> 0,03).
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-conso-'));
const UL = path.join(dir, 'led.jsonl'), QH = path.join(dir, 'qh.jsonl'), CK = path.join(dir, 'clok.json');
const w = (2 * 3 + 200 * 15 + 500 * 3.75 + 90000 * .3) / 1e6; // poids d'une reponse Sonnet
const t0 = Date.now() - 5 * 86400e3, N = 20000, K = 0.03, r7 = Math.floor((Date.now() + 2 * 86400e3) / 1000);
const led = [], qh = [], clok = [];
let loc = 0, ext = 0;
for (let i = 0; i < N; i++) {
  const t = t0 + i * (5 * 86400e3 / N);
  led.push(JSON.stringify({ at: new Date(t).toISOString(), acc: 'T', sid: 's' + (i % 20), m: 'claude-sonnet-5-5', i: 2, o: 200, cw: 500, cr: 90000 })); loc += w;
  if (i % 400 === 0) { const c = 4 + (i % 3); ext += c; clok.push({ t: Math.floor(t / 1000), m: 'claude-sonnet-5-5', acc: 'T', n: 1, cost: c, tin: 0, tout: 0, tc: 0 }); } // CLOK : poids (en $) connu
  if (i % 20 === 0) qh.push(JSON.stringify({ at: new Date(t).toISOString(), acc: 'T', src: 'api', h5: null, d7: Math.min(99, Math.floor((loc + ext) * K)), r5: null, r7 }));
}
fs.writeFileSync(UL, led.join('\n') + '\n'); fs.writeFileSync(QH, qh.join('\n') + '\n');
function run(withClok) {
  if (withClok) fs.writeFileSync(CK, JSON.stringify({ ok: true, rows: clok })); else try { fs.unlinkSync(CK); } catch (e) { /* absent */ }
  const g = { fs, path, IS_WIN: false, log: () => {}, qhLast: new Map(), UL_FILE: UL, QH_FILE: QH, CLOK_FILE: CK, DATA_DIR: dir, CONFIG: {}, __dirname: dir, appTool: x => path.join(dir, x), USER_NAME: 'T' };
  try { fs.unlinkSync(path.join(dir, 'conso-snap.json')); } catch (e) { /* pas encore de copie */ }
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', '46-consommation.js'), 'utf8').replace(/^'use strict';/, '').replace(/const CLOK_FILE = [^\n]*\n/, '').replace('setTimeout(clokRefresh, 15000); setInterval(clokRefresh, 10 * 60000);', '');
  const f = new Function(...Object.keys(g), src + ';return quotaShare();');
  return f(...Object.values(g));
}
const a = Object.values(run(true).acc)[0], b = Object.values(run(false).acc)[0];
console.log('k avec CLOK compte = ' + a.k.toFixed(4) + ' ; sans = ' + b.k.toFixed(4) + ' ; vrai = ' + K);
assert(a.k > 0.024 && a.k < 0.036, 'taux avec CLOK : attendu ~0,03, obtenu ' + a.k);
assert(b.k > a.k * 1.02, 'temoin : sans le poids de CLOK le taux doit etre GONFLE (' + b.k + ' vs ' + a.k + ')');
fs.rmSync(dir, { recursive: true, force: true });
console.log('TOUT OK (conso : taux estime proche de la verite, temoin gonfle)');
