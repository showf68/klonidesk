'use strict';
// Relais d'une session Claude (17/11, GO l’auteur « le bouton rouge ne doit plus casser les sessions ») :
// c'est LUI qui lance Claude et tient ses tuyaux. Le serveur KloniDesk s'y branche par un canal local (socket Unix,
// tuyau nomme sous Windows). Quand le serveur se relance pour une mise a jour, le relais et Claude continuent ;
// ce que Claude ecrit pendant la coupure est garde puis rendu au nouveau serveur des qu'il se rebranche.
// Usage : node relay.js <canal> <fichier-spec>   (spec = {cmd, args, cwd, env}, lu puis EFFACE : il contient des jetons)
// Messages (une ligne JSON chacun) — relais -> serveur : {pid} {o: sortie} {e: erreurs} {x: code de sortie}
//                                    serveur -> relais : {i: entree} {end: 1} {kill: 1}
const net = require('net'), fs = require('fs'), { spawn, execFileSync } = require('child_process');
const IS_WIN = process.platform === 'win32';
const [sock, specFile] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
try { fs.unlinkSync(specFile); } catch (e) { /* deja efface */ }

const p = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env: spec.env, windowsHide: true, detached: !IS_WIN });
let client = null, exited = null, pend = [];
const send = m => {
  const l = JSON.stringify(m) + '\n';
  if (client && !client.destroyed && client.writable) client.write(l); else pend.push(l);
};
const killTree = () => {
  if (!p.pid || p.exitCode !== null) return;
  if (IS_WIN) { try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) { /* mort */ } return; }
  try { process.kill(-p.pid, 'SIGKILL'); } catch (e) { try { p.kill('SIGKILL'); } catch (e2) { /* mort */ } }
};
p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
p.stdout.on('data', d => send({ o: d }));
p.stderr.on('data', d => send({ e: d }));
p.stdin.on('error', () => { /* Claude mort pendant une ecriture */ });
p.on('error', e => { send({ e: 'Lancement impossible : ' + e.message }); exited = -1; send({ x: -1 }); finish(); });
p.on('exit', code => { exited = code; send({ x: code }); finish(); });

// Fin : on rend la derniere sortie au serveur s'il est la ; sinon on l'attend 1 h au plus, puis on s'en va.
let ending = null;
function finish() {
  if (client && !client.destroyed) { client.end(); setTimeout(() => process.exit(0), 500); return; }
  if (!ending) ending = setTimeout(() => process.exit(0), 600e3); // 06/12 : 10 min (une relance du serveur prend quelques secondes ; 1 h = 32 Mo garde pour rien, 4 relais orphelins vus sur serveur)
}

// Si le serveur a déjà abandonné, ne pas garder un moteur neuf sans client en RAM.
// Après la première connexion le relais doit survivre aux relances comme auparavant.
const firstClient = setTimeout(() => { killTree(); process.exit(1); }, 90000);
const server = net.createServer(c => {
  clearTimeout(firstClient);
  if (client && client !== c) { try { client.destroy(); } catch (e) { /* parti */ } }
  client = c;
  c.write(JSON.stringify({ pid: p.pid }) + '\n');
  const q = pend; pend = []; for (const l of q) c.write(l);
  let parts = [];
  c.setEncoding('utf8');
  c.on('data', d => {
    let start = 0, i;
    while ((i = d.indexOf('\n', start)) >= 0) {
      parts.push(d.slice(start, i));
      const l = parts.length === 1 ? parts[0] : parts.join('');
      parts = [];
      start = i + 1;
      if (!l) continue;
      let m; try { m = JSON.parse(l); } catch (e) { continue; }
      if (m.i !== undefined && p.stdin.writable) p.stdin.write(m.i);
      if (m.end) { try { p.stdin.end(); } catch (e) { /* ferme */ } }
      // 22/11 : apres l'arret demande, le relais s'en va aussi (avant : sans client, il restait jusqu'a 1 h, vide)
      if (m.kill) { killTree(); setTimeout(() => process.exit(0), 2000); }
    }
    if (start < d.length) parts.push(d.slice(start));
  });
  c.on('error', () => { /* serveur parti */ });
  c.on('close', () => { if (client === c) client = null; });
  if (exited !== null) finish();
});
if (!IS_WIN) { try { fs.unlinkSync(sock); } catch (e) { /* aucun */ } }
server.listen(sock, () => { if (!IS_WIN) { try { fs.chmodSync(sock, 0o600); } catch (e) { /* tant pis */ } } });
server.on('error', () => { killTree(); process.exit(1); });
