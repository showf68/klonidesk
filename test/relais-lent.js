'use strict';
// Démarrage retardé au-delà de l'ancien délai de 8 s, sans lancer de fournisseur.
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const assert = require('assert/strict'), net = require('net');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-slow-'));
const server = net.createServer(c => {
  c.write('{"pid":123}\n');
  c.once('data', d => {
    assert.equal(JSON.parse(d).i, 'initialize');
    c.end('{"x":0}\n');
  });
});
const src = fs.readFileSync(require.resolve('../src/20-relais-des-sessions.js'), 'utf8');
const relaySpawn = vm.runInNewContext(src.slice(0, src.indexOf('function relayReattach')) + '\nrelaySpawn', {
  require, process, path, fs, crypto: require('crypto'), DATA_DIR: dir, IS_WIN: process.platform === 'win32',
  __dirname, setTimeout, spawn(_, args) {
    fs.unlinkSync(args[2]);
    setTimeout(() => server.listen(args[1]), 9500);
    return { unref() {} };
  }
});
const p = relaySpawn({id:'lent', cwd:dir}, 'mock', [], {});
p.stdin.write('initialize');
p.on('exit', code => {
  assert.equal(code, 0);
  assert.equal(p.pid, 123);
  server.close(() => fs.rmSync(dir, {recursive:true, force:true}));
});
