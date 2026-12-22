'use strict';
// ---------- Annoter une image collee avant envoi (fleche, cadre, crayon, texte, gomme, annuler) ----------
(function () {
  const TOOLS = [
    ['arrow', 'Flèche', 'A', '<path d="M5 19 19 5M11 5h8v8"/>'],
    ['rect', 'Cadre', 'R', '<rect x="4" y="5" width="16" height="14" rx="2"/>'],
    ['draw', 'Crayon', 'D', '<path d="M4 20h4l11-11-4-4L4 16v4z"/>'],
    ['text', 'Texte', 'T', '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>'],
    ['erase', 'Gomme', 'E', '<path d="M20 20H8l-5-5 10-10 7 7-5 5"/>'],
  ];
  const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ffffff'];
  const SIZES = [[3, 6, 'Fin'], [6, 10, 'Moyen'], [11, 14, 'Épais']];

  function drawArrow(ctx, x1, y1, x2, y2, w) {
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (len < 2) return;
    const ang = Math.atan2(dy, dx), head = Math.max(w * 3.4, Math.min(len * 0.42, w * 5.2));
    const sx = x2 - Math.cos(ang) * head * 0.72, sy = y2 - Math.sin(ang) * head * 0.72;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(sx, sy); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang - 0.46), y2 - head * Math.sin(ang - 0.46));
    ctx.lineTo(x2 - head * Math.cos(ang + 0.46), y2 - head * Math.sin(ang + 0.46));
    ctx.closePath(); ctx.fill();
  }

  function renderMark(ctx, m, scale) {
    const w = Math.max(2, (m.w || 6) * scale);
    ctx.save();
    ctx.strokeStyle = m.color; ctx.fillStyle = m.color;
    ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (m.kind === 'arrow') {
      drawArrow(ctx, m.x1, m.y1, m.x2, m.y2, w);
    } else if (m.kind === 'rect') {
      const rx = Math.min(m.x1, m.x2), ry = Math.min(m.y1, m.y2);
      const rw = Math.abs(m.x2 - m.x1), rh = Math.abs(m.y2 - m.y1);
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (m.kind === 'draw' && m.pts && m.pts.length) {
      ctx.beginPath(); ctx.moveTo(m.pts[0][0], m.pts[0][1]);
      for (let i = 1; i < m.pts.length; i++) ctx.lineTo(m.pts[i][0], m.pts[i][1]);
      if (m.pts.length === 1) ctx.lineTo(m.pts[0][0] + 0.5, m.pts[0][1] + 0.5);
      ctx.stroke();
    } else if (m.kind === 'text' && m.text) {
      const fs = Math.max(18, Math.round((16 + (m.w || 6) * 2.2) * scale));
      const rtl = /[\u0590-\u05FF\u0600-\u06FF]/.test(m.text);
      ctx.font = '700 ' + fs + 'px system-ui, -apple-system, sans-serif';
      ctx.textBaseline = 'top';
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      const tw = ctx.measureText(m.text).width;
      const cw = ctx.canvas.width, ch = ctx.canvas.height;
      const tx = rtl ? Math.max(tw + 6, Math.min(cw - 6, m.x)) : Math.max(6, Math.min(cw - tw - 6, m.x));
      const ty = Math.max(4, Math.min(ch - fs - 4, m.y));
      ctx.lineWidth = Math.max(3, fs * 0.16);
      ctx.strokeStyle = m.color === '#ffffff' ? 'rgba(0,0,0,.85)' : 'rgba(10,12,18,.88)';
      ctx.strokeText(m.text, tx, ty);
      ctx.fillStyle = m.color;
      ctx.fillText(m.text, tx, ty);
    }
    ctx.restore();
  }

  function distSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    if (!l2) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hitMark(m, x, y, scale) {
    const tol = Math.max(14, (m.w || 6) * scale * 2.4);
    if (m.kind === 'arrow') return distSeg(x, y, m.x1, m.y1, m.x2, m.y2) <= tol;
    if (m.kind === 'rect') {
      const l = Math.min(m.x1, m.x2), r = Math.max(m.x1, m.x2), t = Math.min(m.y1, m.y2), b = Math.max(m.y1, m.y2);
      if (x < l - tol || x > r + tol || y < t - tol || y > b + tol) return false;
      return Math.min(Math.abs(x - l), Math.abs(x - r), Math.abs(y - t), Math.abs(y - b)) <= tol;
    }
    if (m.kind === 'draw' && m.pts && m.pts.length) {
      if (m.pts.length === 1) return Math.hypot(x - m.pts[0][0], y - m.pts[0][1]) <= tol;
      for (let i = 1; i < m.pts.length; i++) if (distSeg(x, y, m.pts[i - 1][0], m.pts[i - 1][1], m.pts[i][0], m.pts[i][1]) <= tol) return true;
      return false;
    }
    if (m.kind === 'text') {
      const fs = Math.max(18, Math.round((16 + (m.w || 6) * 2.2) * scale));
      const bw = Math.max(fs * 2, String(m.text || '').length * fs * 0.62), bh = fs * 1.35;
      return x >= m.x - tol && x <= m.x + bw + tol && y >= m.y - tol && y <= m.y + bh + tol;
    }
    return false;
  }

  function cloneMarks(arr) { return arr.map(m => m.pts ? Object.assign({}, m, { pts: m.pts.map(p => [p[0], p[1]]) }) : Object.assign({}, m)); }

  function openImageAnnotator(att, onDone) {
    if (!att || att.kind === 'file') return;
    const old = document.getElementById('annmod'); if (old) old.remove();
    const srcData = att.origData || att.data, srcType = att.origType || att.type || 'image/png';
    let tool = 'arrow', color = COLORS[0], width = SIZES[1][0];
    let marks = Array.isArray(att.marks) ? cloneMarks(att.marks) : [];
    const history = [];
    let draft = null, erasing = false, textInput = null;

    const mod = document.createElement('div');
    mod.id = 'annmod'; mod.className = 'tool-arrow'; mod.setAttribute('role', 'dialog'); mod.setAttribute('aria-modal', 'true');
    mod.setAttribute('aria-label', 'Annoter l’image');
    const bar = document.createElement('div'); bar.className = 'ann-bar';
    const gTools = document.createElement('div'); gTools.className = 'ann-grp';
    const toolBtns = {};
    for (const [id, lbl, key, pathSvg] of TOOLS) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ann-btn' + (id === tool ? ' on' : '');
      b.dataset.tool = id; b.title = lbl + ' (' + key + ')';
      b.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' + pathSvg + '</svg><span>' + lbl + '</span><kbd>' + key + '</kbd>';
      b.onclick = () => setTool(id);
      toolBtns[id] = b; gTools.appendChild(b);
    }
    const gCols = document.createElement('div'); gCols.className = 'ann-grp';
    const colBtns = COLORS.map(c => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ann-col' + (c === color ? ' on' : '');
      b.style.setProperty('--ac', c); b.title = 'Couleur ' + c; b.setAttribute('aria-label', 'Couleur');
      b.onclick = () => { color = c; colBtns.forEach(x => x.classList.toggle('on', x === b)); if (textInput) textInput.style.setProperty('--ac', c); };
      gCols.appendChild(b); return b;
    });
    const gSz = document.createElement('div'); gSz.className = 'ann-grp';
    const szBtns = SIZES.map(([val, dot, lbl]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ann-sz' + (val === width ? ' on' : '');
      b.title = 'Épaisseur : ' + lbl; b.setAttribute('aria-label', lbl);
      b.innerHTML = '<i style="width:' + dot + 'px;height:' + dot + 'px"></i>';
      b.onclick = () => { width = val; szBtns.forEach(x => x.classList.toggle('on', x === b)); };
      gSz.appendChild(b); return b;
    });
    const gActs = document.createElement('div'); gActs.className = 'ann-grp';
    const bUndo = document.createElement('button'); bUndo.type = 'button'; bUndo.className = 'ann-btn'; bUndo.textContent = 'Annuler'; bUndo.title = 'Annuler le dernier trait (Ctrl+Z)';
    const bClear = document.createElement('button'); bClear.type = 'button'; bClear.className = 'ann-btn'; bClear.textContent = 'Effacer'; bClear.title = 'Effacer toutes les annotations';
    const bCancel = document.createElement('button'); bCancel.type = 'button'; bCancel.className = 'ann-btn ghost'; bCancel.textContent = 'Fermer'; bCancel.title = 'Fermer sans modifier (Échap)';
    const bApply = document.createElement('button'); bApply.type = 'button'; bApply.className = 'ann-btn prim'; bApply.textContent = 'Appliquer'; bApply.title = 'Valider les annotations (Ctrl+Entrée)';
    gActs.append(bUndo, bClear, bCancel, bApply);
    bar.append(gTools, gCols, gSz, gActs);

    const stage = document.createElement('div'); stage.className = 'ann-stage';
    const cv = document.createElement('canvas'); stage.appendChild(cv);
    const hint = document.createElement('div'); hint.className = 'ann-hint';
    hint.textContent = 'A Flèche · R Cadre · D Crayon · T Texte · E Gomme · Ctrl+Z Annuler · Ctrl+Entrée Appliquer';
    mod.append(bar, stage, hint);
    document.body.appendChild(mod);

    const ctx = cv.getContext('2d');
    const im = new Image();
    let scale = 1;

    function syncBtns() {
      bUndo.disabled = !history.length;
      bClear.disabled = !marks.length;
    }
    function setTool(t) {
      closeText(true);
      tool = t;
      mod.className = 'tool-' + t;
      for (const [id, b] of Object.entries(toolBtns)) b.classList.toggle('on', id === t);
    }
    function pushHistory() {
      history.push(cloneMarks(marks));
      if (history.length > 50) history.shift();
      syncBtns();
    }
    function redraw() {
      if (!im.naturalWidth) return;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(im, 0, 0, cv.width, cv.height);
      for (const m of marks) renderMark(ctx, m, scale);
      if (draft) renderMark(ctx, draft, scale);
    }
    function ptOf(ev) {
      const r = cv.getBoundingClientRect();
      return [
        Math.max(0, Math.min(cv.width, (ev.clientX - r.left) * (cv.width / (r.width || 1)))),
        Math.max(0, Math.min(cv.height, (ev.clientY - r.top) * (cv.height / (r.height || 1)))),
      ];
    }
    function closeText(commit) {
      if (!textInput) return;
      const inp = textInput; textInput = null;
      const txt = inp.value.trim(), x = Number(inp.dataset.x || 0), y = Number(inp.dataset.y || 0);
      inp.remove();
      if (commit && txt) {
        pushHistory();
        marks.push({ kind: 'text', x, y, text: txt, color, w: width });
        syncBtns(); redraw();
      }
    }
    function openText(x, y, clientX, clientY) {
      closeText(true);
      const r = stage.getBoundingClientRect();
      const inp = document.createElement('input');
      inp.type = 'text'; inp.className = 'ann-tbox'; inp.dir = 'auto'; inp.placeholder = 'Texte…';
      inp.dataset.x = String(x); inp.dataset.y = String(y);
      inp.style.setProperty('--ac', color);
      inp.style.left = Math.max(8, Math.min(r.width - 150, clientX - r.left)) + 'px';
      inp.style.top = Math.max(8, Math.min(r.height - 40, clientY - r.top)) + 'px';
      inp.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); closeText(true); }
        else if (e.key === 'Escape') { e.preventDefault(); closeText(false); }
      };
      inp.onblur = () => closeText(true);
      stage.appendChild(inp);
      textInput = inp;
      setTimeout(() => inp.focus(), 0);
    }
    function eraseAt(x, y) {
      for (let i = marks.length - 1; i >= 0; i--) {
        if (hitMark(marks[i], x, y, scale)) {
          if (!erasing) { pushHistory(); erasing = true; }
          marks.splice(i, 1); syncBtns(); redraw();
          return true;
        }
      }
      return false;
    }

    cv.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 || !im.naturalWidth) return;
      ev.preventDefault();
      const [x, y] = ptOf(ev);
      if (tool === 'text') { openText(x, y, ev.clientX, ev.clientY); return; }
      closeText(true);
      cv.setPointerCapture(ev.pointerId);
      if (tool === 'erase') { erasing = false; eraseAt(x, y); return; }
      if (tool === 'arrow' || tool === 'rect') draft = { kind: tool, x1: x, y1: y, x2: x, y2: y, color, w: width };
      else if (tool === 'draw') draft = { kind: 'draw', pts: [[x, y]], color, w: width };
      redraw();
    });
    cv.addEventListener('pointermove', ev => {
      if (!im.naturalWidth) return;
      if (tool === 'erase' && (ev.buttons & 1)) { const [x, y] = ptOf(ev); eraseAt(x, y); return; }
      if (!draft) return;
      const [x, y] = ptOf(ev);
      if (draft.kind === 'draw') {
        const last = draft.pts[draft.pts.length - 1];
        if (Math.hypot(x - last[0], y - last[1]) >= 2) draft.pts.push([x, y]);
      } else {
        draft.x2 = x; draft.y2 = y;
      }
      redraw();
    });
    const finishStroke = () => {
      erasing = false;
      if (!draft) return;
      const d = draft; draft = null;
      const keep = d.kind === 'draw' ? d.pts.length > 0 : Math.hypot(d.x2 - d.x1, d.y2 - d.y1) >= 4;
      if (keep) { pushHistory(); marks.push(d); syncBtns(); }
      redraw();
    };
    cv.addEventListener('pointerup', finishStroke);
    cv.addEventListener('pointercancel', finishStroke);

    bUndo.onclick = () => {
      closeText(false);
      if (!history.length) return;
      marks = history.pop();
      syncBtns(); redraw();
    };
    bClear.onclick = () => {
      closeText(false);
      if (!marks.length) return;
      pushHistory(); marks = []; syncBtns(); redraw();
    };

    function cleanup() {
      closeText(false);
      document.removeEventListener('keydown', onKey, true);
      mod.remove();
      if (typeof input !== 'undefined' && input && input.focus) input.focus();
    }
    function apply() {
      closeText(true);
      if (!im.naturalWidth) { cleanup(); return; }
      redraw();
      if (!att.origData) { att.origData = srcData; att.origType = srcType; }
      att.marks = cloneMarks(marks);
      att.annotated = marks.length > 0;
      const outType = srcType === 'image/png' ? 'image/png' : 'image/jpeg';
      const dataUrl = marks.length ? cv.toDataURL(outType, 0.92) : ('data:' + srcType + ';base64,' + srcData);
      att.type = marks.length ? outType : srcType;
      att.data = dataUrl.split(',')[1] || att.data;
      try {
        const k2 = Math.min(1, 480 / Math.max(cv.width, cv.height));
        const c2 = document.createElement('canvas');
        c2.width = Math.max(1, Math.round(cv.width * k2));
        c2.height = Math.max(1, Math.round(cv.height * k2));
        c2.getContext('2d').drawImage(cv, 0, 0, c2.width, c2.height);
        att.thumb = c2.toDataURL('image/jpeg', 0.75);
      } catch (e) { /* sans miniature */ }
      cleanup();
      if (typeof onDone === 'function') onDone();
      if (typeof toast === 'function') toast(marks.length ? 'Image annotée prête à envoyer' : 'Annotations retirées');
    }

    bCancel.onclick = cleanup;
    bApply.onclick = apply;
    mod.addEventListener('mousedown', e => { if (e.target === mod) cleanup(); });

    const onKey = e => {
      if (textInput && e.target === textInput) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cleanup(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); bUndo.click(); return; }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const map = { a: 'arrow', r: 'rect', d: 'draw', t: 'text', e: 'erase' };
        const t = map[e.key.toLowerCase()];
        if (t) { e.preventDefault(); e.stopPropagation(); setTool(t); }
      }
    };
    document.addEventListener('keydown', onKey, true);

    im.onload = () => {
      cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      scale = Math.max(0.75, Math.max(cv.width, cv.height) / 900);
      syncBtns(); redraw();
    };
    im.src = 'data:' + srcType + ';base64,' + srcData;
  }

  window.openImageAnnotator = openImageAnnotator;
})();
