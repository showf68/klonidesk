// « Mettre a jour mes applis » (25/12/2026) : l'appli autorisee obtient une ouverture signee du verrou, personne d'autre, et l'ancienne voie garde ses conditions.
// Usage : node test/atelier-mes-applis.js   (aucun serveur, aucune vraie clef : le signataire est un faux)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', '19-appli-android.js'), 'utf8');
const d = src.indexOf('async function appAtelierToken'), f = src.indexOf('\nfunction appUpdTools');
assert(d > 0 && f > d, 'appAtelierToken introuvable');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-atelier-'));
fs.mkdirSync(path.join(tmp, 'A', 'tools'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'liberation-privee.pem'), 'x'); fs.writeFileSync(path.join(tmp, 'A', 'tools', 'signer-jeton.php'), 'x');
const monte = () => {
  const signes = [], poses = new Map(), demandes = new Map();
  const faux = n => n === 'child_process' ? { execFile: (c, a, o, cb) => { signes.push(a); cb(null, 'SIGNATURE\n'); } } : require(n);
  const fn = new Function('require', 'adbAllowedIds', 'adbAllowed', 'appLatest', 'appUpdAsked', 'appTokAt', 'ATELIER', 'DEV_ROOT', 'fs', 'path', 'log', src.slice(d, f) + '\nreturn appAtelierToken;')(
    faux, () => ['tel1'], id => id === 'tel1', async () => ({ code: 143 }), demandes, poses, { dir: 'A', conf: tmp }, tmp, fs, path, () => {});
  return { fn, signes, demandes };
};
const K = 'EC1234567890', T = { id: 'tel1', name: 'M5S' };
const refuse = async (p, quoi) => { await assert.rejects(p, quoi); console.log('ok   refuse :', String(quoi)); };
(async () => {
  let m = monte(); const r = await m.fn(T, { k: K, quoi: 'applis' });
  assert(/^maj-\d{12}$/.test(r.g) && r.sig === 'SIGNATURE' && m.signes[0][1] === 'RELEASE' && m.signes[0][2] === K); console.log('ok   telephone autorise, « mes applis » : jeton signe');
  await refuse(m.fn(T, { k: K, quoi: 'applis' }), /trop rapproche/);
  m = monte();
  await refuse(m.fn(null, { k: K, quoi: 'applis' }), /reserve/);
  await refuse(m.fn({ id: 'autre', name: 'x' }, { k: K, quoi: 'applis' }), /non autorise/);
  await refuse(m.fn(T, { k: 'a;b', quoi: 'applis' }), /identifiant invalide/);
  await refuse(m.fn(T, { k: K, code: 143 }), /aucune mise a jour proposee/);
  await refuse(m.fn(T, { k: K, code: 99 }), /version inconnue/);
  assert.strictEqual(m.signes.length, 0); console.log('ok   aucun refus n\'a signe quoi que ce soit');
  m.demandes.set('tel1', Date.now()); assert((await m.fn(T, { k: K, code: 143 })).sig); console.log('ok   mise a jour de KloniDesk : comme avant');
  fs.rmSync(tmp, { recursive: true, force: true }); console.log('TOUT EST BON');
})().catch(e => { console.error('FAUX', e.message); process.exit(1); });
