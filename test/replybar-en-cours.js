'use strict';
// Test (11/12/2026) : jamais de barre de reponses (.replybar) en plein travail ni en residu d'un tour precedent.
// Reproduit le bug introduit le 10/12 (replayResult non vide sur user/assistant/perm/exit + showReplies appele a replay_end
// meme avec status='working'). Charge le VRAI code (00-fin-de-tour.js, 07-apercus-dimages-lues-ou.js, 25-reponses-en-un-clic.js,
// src/26-fin-de-tour.js) dans un mini-DOM en memoire (vm), sans serveur ni cout. Usage : node test/replybar-en-cours.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');

function makeEl(tag, cls) {
  const node = {
    tagName: String(tag || 'DIV').toUpperCase(),
    className: cls || '',
    children: [],
    dataset: {},
    style: {},
    parentNode: null,
    _text: '',
    get textContent() { return this._text || this.children.map(c => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    get innerText() { return this.textContent; },
    set innerHTML(v) { this._text = String(v); this.children = []; if (String(v).includes('<')) this.appendChild(makeEl('span', '')); },
    get firstChild() { return this.children[0] || null; },
    get lastElementChild() { return this.children[this.children.length - 1] || null; },
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i >= 0 ? this.parentNode.children[i + 1] || null : null;
    },
    classList: {
      add(...cs) { const s = new Set(node.className.split(/\s+/).filter(Boolean)); cs.forEach(c => s.add(c)); node.className = [...s].join(' '); },
      remove(...cs) { const s = new Set(node.className.split(/\s+/).filter(Boolean)); cs.forEach(c => s.delete(c)); node.className = [...s].join(' '); },
      toggle(c, f) { const has = this.contains(c); const on = f === undefined ? !has : !!f; if (on) this.add(c); else this.remove(c); return on; },
      contains(c) { return node.className.split(/\s+/).includes(c); },
    },
    setAttribute() {},
    addEventListener() {},
    focus() {},
    appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = node; node.children.push(c); return c; },
    insertBefore(c, ref) {
      if (c.parentNode) c.remove();
      c.parentNode = node;
      const i = ref ? node.children.indexOf(ref) : -1;
      if (i < 0) node.children.push(c); else node.children.splice(i, 0, c);
      return c;
    },
    remove() {
      if (!this.parentNode) return;
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    },
    querySelectorAll(sel) {
      const want = sel.split(',').map(s => s.trim().split(/\s+/).pop().replace(/^\./, ''));
      const out = [];
      const walk = n => {
        for (const c of n.children) {
          if (want.some(w => c.classList.contains(w))) out.push(c);
          walk(c);
        }
      };
      walk(node);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  return node;
}

function makeEnv() {
  const conv = makeEl('div', '');
  const body = makeEl('body', '');
  const sendbtn = makeEl('button', '');
  const sub = makeEl('div', '');
  const input = makeEl('textarea', ''); input.value = '';
  const lbImg = makeEl('img', '');
  const lb = makeEl('div', ''); lb.appendChild(lbImg);
  const bySel = { '#conv': conv, '#sendbtn': sendbtn, '#sub': sub, '#lb': lb, '#lb img': lbImg, '#lb .lbx': makeEl('button'), '#lb .lbp': makeEl('button'), '#lb .lbn': makeEl('button'), '#agx': makeEl('button'), '#agentview': makeEl('div'), '#ttl': makeEl('div'), '#seg': makeEl('div'), '#homebtn': makeEl('button'), '#modebtn': makeEl('button'), '#rcbtn': makeEl('button') };
  const document = {
    body,
    hidden: false,
    title: '',
    createElement: tag => makeEl(tag, ''),
    addEventListener() {},
    querySelector: s => bySel[s] || conv.querySelector(s),
    querySelectorAll: s => {
      if (s.includes('#conv .replybar')) return conv.querySelectorAll('.replybar');
      return [];
    },
  };
  const ctx = {
    console, setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {}, requestAnimationFrame: fn => fn(),
    addEventListener() {}, document, window: {},
    CSS: { escape: s => s },
    $: s => bySel[s] || makeEl('div'),
    el: (tag, cls, html) => { const n = makeEl(tag, cls); if (html !== undefined) n.textContent = String(html); return n; },
    esc: s => String(s || ''),
    md: s => String(s || ''),
    dirOf: () => 'ltr',
    longText: s => { const d = makeEl('div'); d.textContent = s; return d; },
    setInterval: () => 0, clearInterval() {}, setTimeout, clearTimeout,
    msgTime: () => null,
    stick: fn => fn(),
    aiFiles() {},
    agentsAfterReplay() {},
    renderAgents() {},
    renderPerm() {},
    permDone() {},
    ensureTool() {},
    fillTool() {},
    toolResult() {},
    updateGroup() {},
    thinkStart() {}, thinkDelta() {}, thinkEnd() {}, thinkReplay() {},
    shortName: s => s,
    aiName: () => 'Google',
    APP_NAME: 'KloniDesk',
    TOKEN: 't',
    cur: 's1',
    sessions: [{ id: 's1', engine: 'codex', agy: true }],
    meta: { models: [], codexModels: [] },
    initInfo: { slash: [] },
    input, rec: false, atts: [],
    conv, scrollEl: { scrollTop: 0, scrollHeight: 100 },
    refreshStatus() {},
    updateTop() {},
    loadRecap() {},
    newState: () => ({ msgs: {}, tools: {}, blocks: {}, streamed: {}, replaying: true, status: 'idle', lastAi: null, groups: new Map(), perms: {}, seenText: {}, agents: new Map() }),
  };
  ctx.st = ctx.newState();
  vm.createContext(ctx);
  for (const f of ['00-fin-de-tour.js', '07-apercus-dimages-lues-ou.js', '25-reponses-en-un-clic.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', f), 'utf8'), ctx, { filename: f });
  }
  ctx.updateTop = () => {};
  return ctx;
}

const SUITE = "Choix ?\n\n```suite\nBrancher mon compte ce soir\nOuvrir un compte dédié\nMettre en pause pour ce soir\n```";
let fail = 0;
const ok = (name, cond, detail) => { console.log((cond ? 'OK    ' : 'ECHEC ') + name + (cond ? '' : ' -> ' + detail)); if (!cond) fail++; };
const bars = ctx => ctx.conv.querySelectorAll('.replybar').map(b => b.querySelectorAll('.reply').map(x => x.textContent));

// 1) Bug exact des captures : tour 1 fini avec ```suite, tour 2 en plein travail (assistant + tool_use), replay_end working
{
  const c = makeEnv();
  c.onEv({ type: 'kloni', subtype: 'reset', info: { id: 's1' } });
  c.onEv({ type: 'kloni', subtype: 'user', text: 'tour 1' });
  c.onEv({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: SUITE }] } });
  c.onEv({ type: 'result', is_error: false, result: SUITE });
  c.onEv({ type: 'kloni', subtype: 'user', text: 'Brancher mon compte ce soir' });
  c.onEv({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'Coffre R2 sauvegarde.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } });
  c.onEv({ type: 'kloni', subtype: 'replay_end', status: 'working', fin: { pick: '', close: false, go: '' } });
  ok('1. replay en cours (working) apres ancien result suite : 0 replybar', bars(c).length === 0, JSON.stringify(bars(c)));
  // Et l'IA continue en direct apres replay_end
  c.onEv({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm3' } } });
  c.onEv({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text' } } });
  c.onEv({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Je verifie.' } } });
  ok('1b. suite en direct pendant working : toujours 0 replybar', bars(c).length === 0, JSON.stringify(bars(c)));
}

// 2) Fin de tour normal en direct, puis reprise en direct (stream_event / assistant sans user) : la replybar disparait
{
  const c = makeEnv();
  c.onEv({ type: 'kloni', subtype: 'reset', info: { id: 's1' } });
  c.onEv({ type: 'kloni', subtype: 'replay_end', status: 'idle' });
  c.onEv({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: SUITE }] } });
  c.onEv({ type: 'result', is_error: false, result: SUITE });
  ok('2a. fin de tour en direct : 3 boutons affiches', bars(c).length === 1 && bars(c)[0].length === 3, JSON.stringify(bars(c)));
  c.onEv({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm2' } } });
  ok('2b. reprise directe (message_start) : replybar retiree immediatement', bars(c).length === 0, JSON.stringify(bars(c)));
}

// 3) Replay idle mais un tour suivant sans result (user + assistant + exit) : pas de residu du tour 1
{
  const c = makeEnv();
  c.onEv({ type: 'kloni', subtype: 'reset', info: { id: 's1' } });
  c.onEv({ type: 'kloni', subtype: 'user', text: 'tour 1' });
  c.onEv({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: SUITE }] } });
  c.onEv({ type: 'result', is_error: false, result: SUITE });
  c.onEv({ type: 'kloni', subtype: 'user', text: 'suite' });
  c.onEv({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'En cours...' }] } });
  c.onEv({ type: 'kloni', subtype: 'exit', code: 1 });
  c.onEv({ type: 'kloni', subtype: 'replay_end', status: 'stopped' });
  ok('3. replay stopped apres tour 2 sans result : 0 residu du tour 1', bars(c).length === 0, JSON.stringify(bars(c)));
}

// 4) Replay waiting (permission ouverte) : 0 replybar
{
  const c = makeEnv();
  c.onEv({ type: 'kloni', subtype: 'reset', info: { id: 's1' } });
  c.onEv({ type: 'kloni', subtype: 'user', text: 'tour 1' });
  c.onEv({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: SUITE }] } });
  c.onEv({ type: 'result', is_error: false, result: SUITE });
  c.onEv({ type: 'kloni', subtype: 'perm', reqId: 'p1', req: { tool_name: 'Bash', input: {} } });
  c.onEv({ type: 'kloni', subtype: 'replay_end', status: 'waiting' });
  ok('4. replay waiting (permission ouverte) : 0 replybar', bars(c).length === 0, JSON.stringify(bars(c)));
}

// 5) Temoin positif : replay idle dont le dernier evenement est bien le result avec ```suite -> 3 boutons
{
  const c = makeEnv();
  c.onEv({ type: 'kloni', subtype: 'reset', info: { id: 's1' } });
  c.onEv({ type: 'kloni', subtype: 'user', text: 'tour 1' });
  c.onEv({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: SUITE }] } });
  c.onEv({ type: 'result', is_error: false, result: SUITE });
  c.onEv({ type: 'kloni', subtype: 'replay_end', status: 'idle', fin: { pick: 'Brancher mon compte ce soir', close: false, go: '' } });
  ok('5. temoin positif replay idle : 3 boutons affiches', bars(c).length === 1 && bars(c)[0][0] === 'Brancher mon compte ce soir' && bars(c)[0].length === 3, JSON.stringify(bars(c)));
}

// 6) Garde directe dans showReplies() si la session travaille
{
  const c = makeEnv();
  c.st.replaying = false;
  c.setWorking(true);
  c.showReplies(SUITE);
  ok('6. garde showReplies() en working : 0 replybar', bars(c).length === 0, JSON.stringify(bars(c)));
}

// 7) Garde serveur finView(s) (src/26-fin-de-tour.js) : vide si working/starting/waiting, presente si idle
{
  const sctx = { require, path, __dirname: ROOT };
  vm.createContext(sctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', '26-fin-de-tour.js'), 'utf8') + '\n;this.finView = finView; this.setFin = setFin;', sctx);
  const s = { status: 'idle', init: { slash: [] } };
  sctx.setFin(s, SUITE, false);
  ok('7a. finView idle : 3 choix exposes', sctx.finView(s).choices.length === 3, JSON.stringify(sctx.finView(s)));
  s.status = 'working';
  ok('7b. finView working : 0 choix exposes', sctx.finView(s).choices.length === 0 && !sctx.finView(s).close && !sctx.finView(s).go, JSON.stringify(sctx.finView(s)));
  s.status = 'waiting';
  ok('7c. finView waiting : 0 choix exposes', sctx.finView(s).choices.length === 0, JSON.stringify(sctx.finView(s)));
}

console.log(fail ? fail + ' ECHEC(S)' : 'TOUT OK (replybar-en-cours)');
process.exit(fail ? 1 : 0);
