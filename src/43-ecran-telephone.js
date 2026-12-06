'use strict';
// ---------- Ecran du telephone dans la page (29/11, « go tout ») ----------
// Le telephone RELIE (menu « Telephone relie », eteint par defaut = choix de l’auteur) et son debogage allume : la page
// affiche son ecran (~1 image/s, JPEG reduit par ffmpeg, ~40 Ko) et on le pilote au doigt (toucher, glisser, Retour, Accueil).
// Passe par adb sur 127.0.0.1:<port relais> (28-adb-relais.js), comme tools/phone.sh. Idee : yepanywhere (device streaming).
const PH = { busy: null, last: null, lastAt: 0, size: null, sizeAt: 0 };
const PH_ADB = process.env.ADB || (fs.existsSync(path.join(HOME, 'bin', 'adb')) ? path.join(HOME, 'bin', 'adb') : 'adb');
const PH_SER = '127.0.0.1:' + ADB_PORT;
const PH_ENV = () => { const d = path.join(HOME, '.cache', 'phone-adb'); try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* existe */ } return Object.assign({}, process.env, { TMPDIR: d }); }; // journal adb hors de /tmp (RAM sur serveur)
function phRun(args, ms) { return new Promise(res => { const p = spawn(PH_ADB, args, { env: PH_ENV(), windowsHide: true }); let out = Buffer.alloc(0); p.stdout.on('data', d => { out = Buffer.concat([out, d]); }); p.on('error', () => res(null)); const k = setTimeout(() => { try { p.kill(); } catch (e) { /* fini */ } }, ms || 8000); p.on('close', c => { clearTimeout(k); res(c === 0 ? out : null); }); }); }
function phOk() { if (!adbPrimary()) return 'aucun téléphone relié (menu ⋯ > Machine > Téléphone relié)'; if (!adbUp(adbCur())) return 'le téléphone relié n’est pas en ligne (appli KloniDesk ouverte ?)'; return ''; }
async function phConnect() {
  const st = await phRun(['-s', PH_SER, 'get-state'], 4000);
  if (st && String(st).trim() === 'device') return true;
  await phRun(['connect', PH_SER], 6000);
  const st2 = await phRun(['-s', PH_SER, 'get-state'], 4000);
  return !!(st2 && String(st2).trim() === 'device');
}
async function phSize() {
  if (PH.size && Date.now() - PH.sizeAt < 600000) return PH.size;
  const o = await phRun(['-s', PH_SER, 'shell', 'wm', 'size'], 5000); if (!o) return null;
  const all = [...String(o).matchAll(/(\d+)x(\d+)/g)]; if (!all.length) return null; const m = all[all.length - 1]; // « Override size » gagne sur « Physical size »
  PH.size = { w: +m[1], h: +m[2] }; PH.sizeAt = Date.now(); return PH.size;
}
// une image : screencap PNG -> ffmpeg -> JPEG reduit ; une seule capture a la fois (les demandes suivantes partagent la meme)
function phShot(w) {
  if (PH.busy) return PH.busy;
  PH.busy = (async () => {
    if (!(await phConnect())) throw new Error('adb ne voit pas le téléphone : allume son débogage (bouton « Débogage du téléphone »)');
    const png = await phRun(['-s', PH_SER, 'exec-out', 'screencap', '-p'], 8000);
    if (!png || png.length < 1000) throw new Error('capture vide');
    const jpg = await new Promise(res => { const f = spawn('ffmpeg', ['-loglevel', 'error', '-f', 'png_pipe', '-i', '-', '-vf', 'scale=' + w + ':-2', '-q:v', '6', '-f', 'mjpeg', '-'], { windowsHide: true }); let out = Buffer.alloc(0); f.stdout.on('data', d => { out = Buffer.concat([out, d]); }); f.on('error', () => res(null)); f.on('close', c => res(c === 0 && out.length ? out : null)); f.stdin.on('error', () => {}); f.stdin.end(png); });
    if (!jpg) throw new Error('conversion impossible');
    PH.last = jpg; PH.lastAt = Date.now(); return jpg;
  })().finally(() => { PH.busy = null; });
  return PH.busy;
}
async function phInput(b) {
  if (!(await phConnect())) throw new Error('adb ne voit pas le téléphone');
  const keys = { back: 4, home: 3, recent: 187, power: 26 };
  if (b.op === 'key' && keys[b.key]) return phRun(['-s', PH_SER, 'shell', 'input', 'keyevent', String(keys[b.key])], 5000);
  const sz = await phSize(); if (!sz) throw new Error('taille de l’écran inconnue');
  const X = f => String(Math.round(Math.max(0, Math.min(1, Number(f) || 0)) * sz.w)), Y = f => String(Math.round(Math.max(0, Math.min(1, Number(f) || 0)) * sz.h));
  if (b.op === 'tap') return phRun(['-s', PH_SER, 'shell', 'input', 'tap', X(b.x), Y(b.y)], 5000);
  if (b.op === 'swipe') return phRun(['-s', PH_SER, 'shell', 'input', 'swipe', X(b.x1), Y(b.y1), X(b.x2), Y(b.y2), String(Math.max(80, Math.min(1500, Number(b.ms) || 300)))], 6000);
  throw new Error('geste inconnu');
}
