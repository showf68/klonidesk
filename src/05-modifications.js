'use strict';
// ---------- Modifications d'une session : fichiers touches (Edit/Write) + diff git ----------
function execText(cmd, args, opt) {
  return new Promise(resolve => require('child_process').execFile(cmd, args, Object.assign({ encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 15000 }, opt || {}), (e, out) => resolve(e && !out ? null : String(out || ''))));
}
async function sessionChanges(s) {
  const files = new Set(s.touched || []);
  if (s.claudeSession) {
    try {
      const f = path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl');
      const sz = fs.statSync(f).size, fd = fs.openSync(f, 'r'), len = Math.min(sz, 8 * 1024 * 1024), b = Buffer.alloc(len);
      fs.readSync(fd, b, 0, len, sz - len); fs.closeSync(fd);
      for (const m of b.toString('utf8').matchAll(/"name":"(?:Edit|Write|MultiEdit|NotebookEdit)","input":\{"(?:file_path|notebook_path)":"((?:[^"\\]|\\.)*)"/g)) { try { files.add(JSON.parse('"' + m[1] + '"')); } catch (e) { /* ignore */ } }
    } catch (e) { /* pas d'historique */ }
  }
  const out = [];
  for (const file of [...files].slice(0, 60)) {
    const abs = path.resolve(s.cwd, file), dir = path.dirname(abs);
    const top = ((await execText('git', ['-C', dir, 'rev-parse', '--show-toplevel'])) || '').trim();
    if (!top) { out.push({ file, note: 'hors d\u00e9p\u00f4t git' }); continue; }
    const rel = path.relative(top, abs).replace(/\\/g, '/');
    let diff = (await execText('git', ['-C', top, 'diff', 'HEAD', '--no-color', '--', rel])) || '';
    if (!diff) {
      const tracked = ((await execText('git', ['-C', top, 'ls-files', '--', rel])) || '').trim();
      if (!tracked && fs.existsSync(abs)) {
        const lines = fs.readFileSync(abs, 'utf8').split('\n').slice(0, 400);
        diff = '--- /dev/null\n+++ b/' + rel + '\n@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map(x => '+' + x).join('\n');
      }
    }
    out.push({ file: rel, repo: path.basename(top), diff: diff.slice(0, 80000), clean: !diff });
  }
  return { files: out };
}
