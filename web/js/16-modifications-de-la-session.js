'use strict';
// ---------- Modifications de la session ----------
window._openChanges = async function () {
  if (!cur) { toast('Ouvrez d\u2019abord une session KloniDesk'); return; }
  $('#drawer').classList.add('on');
  const body = $('#drawer .body'); body.innerHTML = '<div class="note">Chargement\u2026</div>';
  const r = await api('/api/changes?id=' + cur);
  body.innerHTML = '';
  const files = (r.files || []);
  if (!files.length) { body.innerHTML = '<div class="note">Aucun fichier modifie par cette session.</div>'; return; }
  body.appendChild(el('div', 'note', 'Diff par rapport au dernier commit (inclut les changements d\u2019autres sessions sur les memes fichiers). Clic sur une ligne = la citer dans votre message.'));
  for (const f of files) {
    const box = el('div', 'chg' + (f.clean ? ' closed' : ''));
    let add = 0, del = 0;
    const lines = (f.diff || '').split('\n');
    for (const l of lines) { if (l.startsWith('+') && !l.startsWith('+++')) add++; else if (l.startsWith('-') && !l.startsWith('---')) del++; }
    box.innerHTML = '<div class="h"><span class="f"></span><span class="n">' + (f.note ? esc(f.note) : f.clean ? 'déjà commite' : '<span class="g">+' + add + '</span> <span class="r">\u2212' + del + '</span>') + '</span></div><pre></pre>';
    box.querySelector('.f').textContent = f.file;
    box.querySelector('.h').onclick = () => box.classList.toggle('closed');
    const pre = box.querySelector('pre');
    let ln = 0;
    for (const l of lines) {
      if (/^(diff --git|index |--- |\+\+\+ |new file|deleted file)/.test(l)) continue;
      const d = document.createElement('div');
      const hm = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
      if (hm) { ln = Number(hm[1]); d.className = 'hh'; d.textContent = l; pre.appendChild(d); continue; }
      const kind = l[0], cur2 = kind === '-' ? null : ln;
      d.className = kind === '+' ? 'a' : kind === '-' ? 'd' : '';
      d.textContent = l;
      if (cur2 !== null) d.onclick = () => { input.value += (input.value && !/\s$/.test(input.value) ? ' ' : '') + '`' + f.file + ':' + cur2 + '` '; autosize(); input.focus(); toast('Ligne citee dans le message'); };
      if (kind !== '-') ln++;
      pre.appendChild(d);
    }
    body.appendChild(box);
  }
  const boxes = [...body.querySelectorAll('.chg')];
  if (boxes.length >= 2) {
    const sum = el('div', 'chgsum');
    sum.innerHTML = '<b>' + boxes.length + ' fichiers</b>' + boxes.map((b, i) => { const f = b.querySelector('.f').textContent, n = b.querySelector('.n'); return '<button data-i="' + i + '"><span class="cf">' + esc(f.split(/[\\/]/).pop()) + '</span>' + (n ? n.innerHTML : '') + '</button>'; }).join('');
    sum.onclick = e => { const x = e.target.closest('button'); if (!x) return; const b = boxes[Number(x.dataset.i)]; b.classList.remove('closed'); b.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    const note = body.querySelector('.note'); body.insertBefore(sum, note ? note.nextSibling : body.firstChild);
  }
};
