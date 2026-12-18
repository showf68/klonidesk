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
