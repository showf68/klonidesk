// Pause automatique des sessions silencieuses (napIdle, src/15) et Remote Control eteint par defaut (06/12/2026). Usage : node test/pause-auto.js
// Une session dont Remote Control a ete allume AUTOMATIQUEMENT (ancien reglage) doit etre mise en pause ; une session ou RC a ete
// VOULU (bouton RC = rcOn) ne l'est pas. Temoins : session recente (pas de pause), session au travail (pas de pause).
// + l'etat au repos survit a une relance de kloni.js (restoreOpen) et aucune instruction n'est cachee derriere un commentaire.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let ok = true; const check = (n, c, d) => { console.log((c ? 'OK   ' : 'FAIL ') + n + (c ? '' : ' -> ' + JSON.stringify(d))); if (!c) ok = false; };
const src = fs.readFileSync(path.join(__dirname, '..', 'src', '15-arret-et-taches.js'), 'utf8');
const i = src.indexOf('function napIdle() {'); let d = 0, j = i;
for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}') { d--; if (d === 0) { j++; break; } } }
const rc02 = fs.readFileSync(path.join(__dirname, '..', 'src', '02-sessions.js'), 'utf8').match(/function rcWanted\(s\) \{[^\n]*\}/)[0];
const paused = [];
const old = Date.now() - 3 * 3600e3;
const S = (id, o) => Object.assign({ id, proc: {}, status: 'idle', updated: old, clients: new Set() }, o);
const sessions = new Map([
  ['auto', S('auto', { rc: { state: 'connected' } })],                 // RC allume par l'ancien reglage : doit partir
  ['voulu', S('voulu', { rc: { state: 'connected' }, rcOn: true })],    // RC voulu (bouton) : reste
  ['sansrc', S('sansrc', {})],                                         // pas de RC : doit partir
  ['recente', S('recente', { updated: Date.now() - 60e3 })],           // temoin : active il y a 1 min
  ['travail', S('travail', { status: 'working' })],                    // temoin : au travail
]);
const ctx = { sessions, SETTINGS: {}, IS_WIN: false, Date, Number, Set, Array, Math, log: () => {}, bgBusy: () => false, stopIdle: s => paused.push(s.id) };
vm.createContext(ctx);
vm.runInContext(rc02 + '\n' + src.slice(i, j) + '\n;napIdle();', ctx);
check('RC allume automatiquement (ancien reglage) : mise en pause', paused.includes('auto'), paused);
check('RC VOULU (bouton RC) : pas de pause', !paused.includes('voulu'), paused);
check('sans RC : mise en pause', paused.includes('sansrc'), paused);
check('TEMOIN session active il y a 1 min : pas de pause', !paused.includes('recente'), paused);
check('TEMOIN session au travail : pas de pause', !paused.includes('travail'), paused);

// 06/12 soir : etat « au repos » garde a la relance (restoreOpen, src/02). Le 29/11, `s.laterAt = ...; s.napped = ...` etaient tombes
// DERRIERE un commentaire `//` sur la meme ligne : jamais executes => chaque relance de kloni.js reveillait toutes les sessions au repos.
const s02 = fs.readFileSync(path.join(__dirname, '..', 'src', '02-sessions.js'), 'utf8');
const restoreLine = s02.split('\n').find(l => /s\.later = !!x\.later/.test(l));
const restore = x => { const c = { x, s: {}, EFFORTS: [], String }; vm.createContext(c); vm.runInContext(restoreLine, c); return c.s; };
const r1 = restore({ napped: true, later: true, laterAt: 123, reviewNote: 'avis', reviewAt: 5 });
check('relance : session au repos le reste (napped garde)', r1.napped === true, r1);
check('relance : heure de « Plus tard » gardee (laterAt)', r1.laterAt === 123, r1);
check('relance : avis du relecteur garde', r1.reviewNote === 'avis' && r1.reviewAt === 5, r1);
const r0 = restore({});
check('TEMOIN relance : session pas au repos => napped false', r0.napped === false && r0.laterAt === 0, r0);
// Garde generale : du CODE apres un commentaire `//` sur une ligne de code (meme piege ailleurs). Temoin : la ligne fautive du 29/11 est vue.
const swallowed = /^(?!\s*\/\/).*\S.*\/\/[^\n]*\b[a-zA-Z_]+\.[a-zA-Z_]+ = [^;=]+;/;
check('TEMOIN garde : la ligne fautive du 29/11 est detectee', swallowed.test("      s.later = !!x.later; if (x.r) { s.r = 1; } // 29/11 : avis garde s.laterAt = x.laterAt || 0; s.napped = !!x.napped;"));
const hits = [];
for (const f of fs.readdirSync(path.join(__dirname, '..', 'src')).filter(f => f.endsWith('.js')).map(f => path.join('src', f)).concat(['kloni.js'])) {
  fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n').forEach((l, n) => { if (swallowed.test(l)) hits.push(f + ':' + (n + 1)); });
}
check('aucune instruction avalee par un commentaire // (src/*.js, kloni.js)', hits.length === 0, hits);
console.log(ok ? 'TOUT OK' : 'ECHECS'); process.exit(ok ? 0 : 1);
