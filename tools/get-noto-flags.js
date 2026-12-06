// Telecharge UNE fois le morceau « drapeaux » de Noto Color Emoji (Google Fonts, plage U+1F1E6-1F1FF, ~700 Ko)
// -> fonts/noto-flags.woff2. Windows n'affiche pas les emoji drapeaux (il montre « FR ») ; la page sert cette police
// elle-meme (CSP : rien d'externe). Le fichier est dans le depot : ce script ne sert qu'a le rafraichir.
'use strict';
const fs = require('fs'), path = require('path');
// Identite de navigateur COMPLETE obligatoire : sinon Google renvoie la police entiere (22 Mo) en un seul morceau.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
(async () => {
  const css = await (await fetch('https://fonts.googleapis.com/css2?family=Noto+Color+Emoji&display=swap', { headers: { 'User-Agent': UA } })).text();
  for (const face of css.split('@font-face').slice(1)) {
    const range = (face.match(/unicode-range:([^;]+)/) || [])[1] || '';
    if (!/1f1e6/i.test(range)) continue;
    const url = (face.match(/url\((https:[^)]+)\)/) || [])[1];
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    const dir = path.join(__dirname, '..', 'fonts'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'noto-flags.woff2'), buf);
    console.log('ok', buf.length, 'octets, plage', range.trim());
    return;
  }
  console.error('morceau drapeaux introuvable'); process.exit(1);
})().catch(e => { console.error(e.message); process.exit(1); });
