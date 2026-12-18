// Test isole (sans serveur) : node test/quick-migrate.js
const fs=require('fs'),src=fs.readFileSync(__dirname+'/../src/01-config.js','utf8');
const m=src.match(/function quickMigrate\(\) \{[\s\S]*?\n\}\n/)[0];
const mk=(def,set)=>{const f=new Function('QUICK_DEFAULT','SETTINGS',m+';return {quickMigrate,SETTINGS}');return f(def,set)};
const D=['a','b','ameliore','c'].map(t=>({label:t,text:t}));
let s={quick:[{label:'a',text:'a'},{label:'b',text:'b'},{label:'c',text:'c'}]};
let r=mk(D,s); console.log(r.quickMigrate(), s.quick.map(x=>x.text).join(), '(1re passe: rien ajoute)');
s={quick:[{label:'a',text:'a'},{label:'b',text:'b'},{label:'c',text:'c'}],quickSeen:['a','b','c']};
r=mk(D,s); console.log(r.quickMigrate(), s.quick.map(x=>x.text).join(), '(attendu a,b,ameliore,c)');
console.log(r.quickMigrate(), '(2e passe false)');
s.quick=s.quick.filter(x=>x.text!=='ameliore'); console.log(r.quickMigrate(), s.quick.map(x=>x.text).join(), '(supprime ne revient pas)');
