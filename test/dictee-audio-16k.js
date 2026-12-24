// Essais du sous-echantillonnage 16 kHz de la dictee navigateur (web/js/20-dictee-stt-de-claude.js)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'web/js/20-dictee-stt-de-claude.js'), 'utf8');
const m = src.match(/function dictDownsample16k\([\s\S]*?\n\}/);
if (!m) { console.error('ECHEC: dictDownsample16k introuvable'); process.exit(1); }
const ctx = {};
vm.runInNewContext(m[0] + '\nthis.fn = dictDownsample16k;', ctx);
const fn = ctx.fn;

let ok = 0, ko = 0;
const chk = (cond, label, extra) => {
  if (cond) { ok++; console.log('  [OK]', label); }
  else { ko++; console.error('  [KO]', label, extra === undefined ? '' : extra); }
};

// 1. 16 kHz natif : exact + saturation bornee
const p16 = fn(new Float32Array([0, 0.5, -1, 1.5, -1.5]), 16000);
chk(p16.length === 5 && p16[0] === 0 && Math.abs(p16[1] - 16384) <= 1 && p16[2] === -32768 && p16[3] === 32767 && p16[4] === -32768,
  '16 kHz natif exact et borne', Array.from(p16));

// 2. Anti-aliasing 48 -> 16 kHz : parasite a 16 kHz (1, -0.5, -0.5...) rejete a 0 (l'ancienne decimation 1-sur-3 rendait +32767)
const alias48 = new Float32Array(480);
for (let i = 0; i < alias48.length; i++) alias48[i] = Math.cos(2 * Math.PI * 16000 * i / 48000);
const pAlias = fn(alias48, 48000);
const maxAlias = pAlias.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
chk(pAlias.length === 160 && maxAlias <= 2, '48 -> 16 kHz : parasite 16 kHz rejete (max=' + maxAlias + ')', maxAlias);

// 3. Signal vocal 1 kHz a 48 kHz : fidèlement conserve
const voice48 = new Float32Array(4800);
for (let i = 0; i < voice48.length; i++) voice48[i] = 0.8 * Math.sin(2 * Math.PI * 1000 * i / 48000);
const pVoice = fn(voice48, 48000);
const peak = pVoice.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
chk(pVoice.length === 1600 && peak > 24000 && peak < 27000, '48 -> 16 kHz : voix 1 kHz conservee (pic=' + peak + ')', peak);

// 4. 44.1 kHz -> 16 kHz : bonne longueur et signal conserve
const voice44 = new Float32Array(4410);
for (let i = 0; i < voice44.length; i++) voice44[i] = 0.7 * Math.sin(2 * Math.PI * 800 * i / 44100);
const p44 = fn(voice44, 44100);
const peak44 = p44.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
chk(p44.length === 1600 && peak44 > 20000 && peak44 < 24000, '44.1 -> 16 kHz : longueur 1600 et signal conserve (pic=' + peak44 + ')', [p44.length, peak44]);

// 5. Contrat navigateur : 16 kHz natif + autoGainControl + sortie muette
chk(src.includes('sampleRate: 16000') && src.includes('autoGainControl: true') && src.includes('mute.gain.value = 0'),
  'AudioContext 16 kHz natif + autoGainControl + GainNode muet');

console.log(`BILAN : ${ok} OK, ${ko} KO`);
process.exit(ko > 0 ? 1 : 0);
