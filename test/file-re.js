// Les cartes de fichiers ne doivent JAMAIS naitre d une adresse web (https://...) : 22/11, « s://x/f.pdf » -> « Fichier introuvable » (12 cas sur serveur)
const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'js', '36-fichiers-envoyes.js'), 'utf8');
const m = src.match(/^const FILE_RE = (\/.*\/gi);/m); const RE = eval(m[1]);
const cases = [
  ['https://example.net/files/monprojet_he.pdf', 0], ['voir https://x.com/var/www/a.pdf ici', 0], ['fichier C:/dev/projet/DOCS/a.md ok', 1],
  ['`C:\\dev\\x\\a.md`', 1], ['/home/vous/dev/projet/DOCS/b.md', 1], ['(/tmp/mini_base.txt)', 1], ['scp host:/home/x/a.md', 0],
  ['"/var/log/x.log"', 1], ['http://a/b/c.mp4', 0], ['D:/musique/a.mp3 et https://r2.com/a.mp4', 1],
  ['voir ~/bd-huile/L-huile.pdf ici', 1],
  ['https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/projet-uploads/dossier/exemple.mp4', 0]];
let ko = 0;
for (const [t, want] of cases) { const r = t.match(RE) || []; const ok = r.length === want; if (!ok) ko++; console.log(ok ? 'OK ' : 'KO ', JSON.stringify(t), '->', JSON.stringify(r)); }
process.exit(ko ? 1 : 0);
