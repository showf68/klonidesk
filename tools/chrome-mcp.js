#!/usr/bin/env node
// Pont MCP stdio -> serveur MCP HTTP de KloniDesk (outils navigateur de l'extension KloniDesk Chrome, src/47-extension-chrome.js).
// Pour les moteurs qui lancent leurs outils en stdio depuis un fichier de config commun a toutes les sessions d'un compte (agy) :
// la session est donnee par la variable KLONIDESK_MCP_CHROME (http://127.0.0.1:<port>/mcp/<id>) + KLONIDESK_MCP_TOKEN (cle), posees par KloniDesk au lancement.
// 0 dependance. Un message JSON-RPC par ligne sur stdin -> POST -> reponse sur stdout.
'use strict';
const http = require('http');
const URL_ = process.env.KLONIDESK_MCP_CHROME || '';
const out = o => process.stdout.write(JSON.stringify(o) + '\n');
function post(body) {
  return new Promise((resolve, reject) => {
    const u = new URL(URL_);
    const data = Buffer.from(JSON.stringify(body));
    const r = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + (process.env.KLONIDESK_MCP_TOKEN || ''), 'Content-Length': data.length } }, res => {
      let b = ''; res.setEncoding('utf8'); res.on('data', d => { b += d; });
      res.on('end', () => { if (res.statusCode === 202 || !b) return resolve(null); try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('reponse illisible (' + res.statusCode + ')')); } });
    });
    r.on('error', reject); r.setTimeout(200000, () => r.destroy(new Error('delai')));
    r.end(data);
  });
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch (e) { out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    if (!URL_) { // lance hors KloniDesk (ou extension coupee) : serveur vide, sans erreur au demarrage du moteur
      if (m.id == null) continue;
      if (m.method === 'initialize') out({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'klonidesk-chrome', version: '1.0.0' } } });
      else if (m.method === 'tools/list') out({ jsonrpc: '2.0', id: m.id, result: { tools: [] } });
      else out({ jsonrpc: '2.0', id: m.id, error: { code: -32002, message: 'KLONIDESK_MCP_CHROME absent : session lancee hors KloniDesk' } });
      continue;
    }
    post(m).then(r => { if (r) out(r); }).catch(e => { if (m.id != null) out({ jsonrpc: '2.0', id: m.id, error: { code: -32003, message: 'KloniDesk injoignable : ' + e.message } }); });
  }
});
process.stdin.on('end', () => setTimeout(() => process.exit(0), 200));
