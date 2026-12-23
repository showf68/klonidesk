// Test isole (sans serveur) : node test/effort-once.js
const fs=require('fs');const src=fs.readFileSync(__dirname+'/../src/10-superchrome.js','utf8');
const a=src.indexOf('const EFFORT_ONCE'), b=src.indexOf('function cxEffortFor');
const calls=[];
const f=new Function('control','effortFor',src.slice(a,b)+';return {effortOnceBegin,effortOnceEnd}');
const {effortOnceBegin:B,effortOnceEnd:E}=f((s,r)=>calls.push(r.settings.effortLevel),()=>'medium');
let s={engine:'claude',proc:{},effort:''};
B(s,'bonjour'); console.log('autre texte:',s.effort===''&&!calls.length);
B(s,'/ameliore'); console.log('releve:',s.effort,s.effortBack===''&&calls.join());
E(s); console.log('remis:',JSON.stringify(s.effort),s.effortBack,calls.join());
s={engine:'claude',proc:{},effort:'max'}; calls.length=0; B(s,'/ameliore tout'); console.log('deja max: rien',s.effort,calls.length);
s={engine:'codex',proc:{},effort:''}; B(s,'/ameliore'); console.log('codex: rien',s.effort==='');

// Google (24/12) : meme regle, sans toucher au reglage de la session ; le niveau part vraiment vers agy, puis revient
(async () => {
  const g = fs.readFileSync(__dirname + '/../src/44-comptes-google.js', 'utf8'), cut = (x, y) => g.slice(g.indexOf(x), g.indexOf(y));
  const env = []; const mk = new Function('control', 'effortFor', 'agyReq', 'lockBypass', 'log', src.slice(a, b) + cut('const AGY_EFFORTS', 'const GG_TOOLS') + cut('async function agyApplyConfig', 'function agyControl') + ';return { effortOnceBegin, agyApplyConfig }');
  const F = mk(() => {}, () => '', async (x, m, p) => env.push(p.configId + '=' + p.value), () => true, () => {});
  let ko = 0; const ok = (c, m) => { console.log((c ? '  OK    ' : '  ECHEC ') + m + ' ' + env.join(' ')); if (!c) ko = 1; };
  const s = { engine: 'codex', agy: true, acpReady: true, codexThread: 't', model: 'gemini-4-neon-low', effort: 'low' };
  F.effortOnceBegin(s, 'bonjour'); await F.agyApplyConfig(s); ok(env.includes('thought_level=low'), 'Google, texte ordinaire : niveau de la session');
  env.length = 0; F.effortOnceBegin(s, '/ameliore'); await F.agyApplyConfig(s); ok(env.join() === 'thought_level=high' && s.effort === 'low' && s.model === 'gemini-4-neon-low', 'Google, /ameliore : reflexion haute pour ce tour, session inchangee');
  env.length = 0; delete s.effortTurn; F.effortOnceBegin(s, 'suite'); await F.agyApplyConfig(s); ok(env.join() === 'thought_level=low', 'Google, tour suivant : niveau d\'avant');
  env.length = 0; const h = Object.assign({}, s, { model: 'gemini-4-neon-xhigh', effort: 'xhigh' }); F.effortOnceBegin(h, '/ameliore'); ok(h.effortTurn === undefined, 'Google, deja plus haut : rien');
  const c = { engine: 'codex', effort: '' }; F.effortOnceBegin(c, '/ameliore'); ok(c.effortTurn === undefined, 'Codex : rien');
  ok(/delete s\.effortTurn;[^\n]*\n\s*const res = \{ type: 'result'/.test(fs.readFileSync(__dirname + '/../src/12-codex.js', 'utf8')), 'efface a la fin du tour');
  process.exit(ko);
})();
