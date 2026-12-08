// Bouton Gmail -> KloniDesk (KDC) dans la barre du fil Gmail (08/12/2026)
// Pose une pastille avec le dernier modele choisi juste avant le bouton Copier de Vmail Plus
// (orderedSib de Vmail Plus saute tout element tiers devant Copier => 0 conflit, 0 clignotement).
// Tout le CSS vit dans des Shadow DOM isoles (aucune interference avec gmail.css de Vmail Plus).
(() => {
  'use strict';
  if (window.__kdGmailLoaded) return;
  window.__kdGmailLoaded = true;

  const DEFAULT_MODEL = { key: 'opus', label: 'Opus', tier: 2, engine: 'claude', model: 'opus', preset: '', account: '' };
  const TIER_COLORS = { 1: '#8a5cc2', 2: '#c2603f', 3: '#3c6db0' };
  const GROUPS = [
    ['Claude', 'Anthropic'],
    ['Codex', 'OpenAI'],
    ['Google', 'Gemini'],
    ['ClaudeG', 'Claude · Google'],
  ];

  let savedModel = Object.assign({}, DEFAULT_MODEL);
  let serverInfo = null;
  let modelsData = null;
  let busy = false;
  let hostEl = null;
  let hostShadow = null;
  let splitEl = null;
  let btnEl = null;
  let arrowEl = null;
  let ctrlHeld = false;
  let overlayEl = null;
  let overlayShadow = null;
  let panelEl = null;
  let toastEl = null;
  let toastTimer = 0;
  let sentTimer = 0;
  let placeTimer = 0;
  let placeRaf = 0;

  // ---------- helpers ----------
  function sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message || 'extension deconnectee' });
          else resolve(res || { ok: false, error: 'reponse vide' });
        });
      } catch (e) {
        resolve({ ok: false, error: e && e.message || 'extension rechargee' });
      }
    });
  }

  function isDark() {
    // Mesure reelle sur la barre du fil (un theme photo sombre de Gmail peut garder une barre claire aux icones foncees)
    try {
      const ref = (hostEl && hostEl.nextElementSibling) || (hostEl && hostEl.parentElement) || document.querySelector('.G-atb .G-tF');
      if (ref) {
        const col = getComputedStyle(ref).color || '';
        const mc = col.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (mc) return (Number(mc[1]) * 0.299 + Number(mc[2]) * 0.587 + Number(mc[3]) * 0.114) > 155;
      }
    } catch (e) { /* repli classe */ }
    return document.documentElement.classList.contains('vmrr-th-dark');
  }

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function tierColor(t) { return TIER_COLORS[Number(t)] || TIER_COLORS[2]; }

  // ---------- detection du fil Gmail ouvert ----------
  function visibleOne(list) {
    for (const el of list) if (el && el.offsetHeight > 0 && el.offsetWidth > 0) return el;
    return null;
  }

  function threadIdShown() {
    for (const msg of document.querySelectorAll('[data-message-id]')) {
      if (!msg.offsetHeight) continue;
      for (let el = msg; el && el !== document.body; el = el.parentElement) {
        if (el.hasAttribute('data-legacy-thread-id')) return el.getAttribute('data-legacy-thread-id') || '';
      }
    }
    const h2 = visibleOne(document.querySelectorAll('h2[data-legacy-thread-id]'));
    return h2 ? (h2.getAttribute('data-legacy-thread-id') || '') : '';
  }

  function threadSubject() {
    const h2 = visibleOne(document.querySelectorAll('h2.hP'));
    return h2 ? h2.textContent.trim().replace(/^\s*\[[^\]]*\]\s*/, '') : '';
  }

  function activeAccountEmail() {
    const mTitle = (document.title || '').match(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
    if (mTitle) return mTitle[1].toLowerCase();
    const accBtn = document.querySelector('a[aria-label*="@"][href*="SignOutOptions"], a[aria-label*="@"][href*="accounts.google"]');
    if (accBtn) {
      const m = (accBtn.getAttribute('aria-label') || '').match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
      if (m) return m[1].toLowerCase();
    }
    return '';
  }

  function gmailIk() {
    for (const s of document.scripts) {
      const txt = s.textContent || '';
      const m = txt.match(/GM_ID_KEY\s*=\s*["']([0-9a-f]+)["']/) || txt.match(/"ik"\s*:\s*"([0-9a-f]{10,16})"/i);
      if (m) return m[1];
    }
    return '';
  }

  function gmailAccountPath() {
    const m = location.pathname.match(/^\/mail\/u\/\d+\//);
    return m ? m[0] : '/mail/u/0/';
  }

  function cleanQuotes(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n'), out = [];
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*>/.test(lines[i])) {
        while (out.length && !out[out.length - 1].trim()) out.pop();
        if (out.length && /[:：]\s*[\u200e\u200f\u202a-\u202e]*\s*$/.test(out[out.length - 1]) && out[out.length - 1].length < 220) {
          out.pop();
          if (out.length && /^[\u200e\u200f\u202a-\u202e\s]*(Le |On |בתאריך|El |Am |Il )/.test(out[out.length - 1]) && out[out.length - 1].length < 220) out.pop();
        }
        continue;
      }
      out.push(lines[i]);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function domFallbackExtract(threadId, subject, accountEmail) {
    const msgs = [...document.querySelectorAll('div.adn[data-legacy-message-id]')].filter(el => el.offsetHeight > 0);
    const blocks = [];
    let lastFrom = '', lastFromName = '';
    for (const m of msgs) {
      const sEl = m.querySelector('span.gD[email]') || m.querySelector('[email]');
      const email = sEl ? (sEl.getAttribute('email') || '') : '';
      const name = sEl ? (sEl.getAttribute('name') || sEl.textContent.replace(/<.*>/, '').trim() || email) : '';
      const dateEl = m.querySelector('span.g3');
      const date = dateEl ? (dateEl.getAttribute('title') || dateEl.textContent.trim()) : '';
      const bodyEl = m.querySelector('.a3s.aiL') || m.querySelector('.a3s');
      let body = '';
      if (bodyEl) {
        const clone = bodyEl.cloneNode(true);
        clone.querySelectorAll('.gmail_quote, .gmail_attr, blockquote, script, style').forEach(x => x.remove());
        body = (clone.innerText || clone.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
      }
      if (email) { lastFrom = email; lastFromName = name; }
      if (body) blocks.push((name || email) + ' <' + email + '> ' + date + '\n' + body);
    }
    if (!blocks.length) return { text: '', count: 0 };
    const head = [subject || 'No Subject', 'Thread-ID: ' + (threadId || ''), 'From: ' + lastFromName + ' <' + lastFrom + '>'];
    if (accountEmail) head.push('To: ' + accountEmail);
    if (blocks.length > 1) head.push('Messages: ' + blocks.length);
    return { text: head.join('\n') + '\n\n' + blocks.join('\n\n---\n\n'), count: blocks.length };
  }

  // Extraction de secours pour une autre boite Gmail (vue impression de Gmail, meme session)
  async function extractThreadFromGmail(threadId, subject, accountEmail) {
    const ik = gmailIk();
    if (ik && threadId) {
      try {
        const url = location.origin + gmailAccountPath() + '?ui=2&ik=' + encodeURIComponent(ik) + '&view=pt&search=all&permthid=' + encodeURIComponent('thread-f:' + threadId) + '&simpl=' + encodeURIComponent('msg-f:' + threadId);
        const r = await fetch(url, { credentials: 'include' });
        if (r.ok) {
          const html = await r.text();
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const tables = [...doc.querySelectorAll('table.message')];
          if (tables.length) {
            const blocks = [];
            let lastFrom = '', lastName = '';
            for (const tb of tables) {
              const firstRow = tb.querySelector('tr');
              const headTxt = firstRow ? (firstRow.textContent || '').replace(/\s+/g, ' ').trim() : '';
              const mAddr = headTxt.match(/^(.*?)\s*<([^>]+@[^>]+)>/);
              const name = mAddr ? mAddr[1].trim() : headTxt.slice(0, 60);
              const email = mAddr ? mAddr[2].trim() : '';
              if (email) { lastFrom = email; lastName = name; }
              const rows = [...tb.querySelectorAll(':scope > tbody > tr, :scope > tr')];
              const bodyCell = rows[rows.length - 1];
              let body = '';
              if (bodyCell) {
                const clone = bodyCell.cloneNode(true);
                clone.querySelectorAll('.gmail_quote, .gmail_attr, blockquote, script, style').forEach(x => x.remove());
                body = cleanQuotes(clone.textContent || '');
              }
              if (body) blocks.push((name || email) + (email ? ' <' + email + '>' : '') + '\n' + body);
            }
            if (blocks.length) {
              const head = [subject || 'No Subject', 'Thread-ID: ' + threadId, 'From: ' + lastName + ' <' + lastFrom + '>'];
              if (accountEmail) head.push('To: ' + accountEmail);
              if (blocks.length > 1) head.push('Messages: ' + blocks.length);
              return { text: head.join('\n') + '\n\n' + blocks.join('\n\n---\n\n'), count: blocks.length };
            }
          }
        }
      } catch (e) { /* repli DOM ci-dessous */ }
    }
    return domFallbackExtract(threadId, subject, accountEmail);
  }

  // ---------- Shadow DOM du bouton dans la barre du fil ----------
  function ensureButton() {
    if (hostEl) return;
    hostEl = document.createElement('span');
    hostEl.id = 'kd-mail-host';
    hostEl.style.cssText = 'display:inline-flex;align-items:center;align-self:center;flex:none;margin:0 6px 0 4px;vertical-align:middle;';
    hostShadow = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; display: inline-flex; align-items: center; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .kd-split {
        --c: #c2603f;
        display: inline-flex; align-items: stretch;
        height: 26px; border-radius: 999px; overflow: hidden;
        border: 1px solid color-mix(in srgb, var(--c) 42%, transparent);
        background: color-mix(in srgb, var(--c) 11%, #ffffff);
        color: color-mix(in srgb, var(--c) 88%, #1a1a1a);
        box-shadow: 0 1px 2px rgba(0,0,0,.05);
        transition: background .14s ease, border-color .14s ease, box-shadow .14s ease;
      }
      .kd-split.dark {
        background: color-mix(in srgb, var(--c) 22%, #232428);
        color: #f3f1ec;
        border-color: color-mix(in srgb, var(--c) 55%, transparent);
      }
      .kd-split:hover {
        border-color: color-mix(in srgb, var(--c) 72%, transparent);
        box-shadow: 0 2px 6px color-mix(in srgb, var(--c) 22%, transparent);
      }
      .kd-split.busy { opacity: .82; }
      .kd-split.sent { --c: #1e8e3e; background: #e6f4ea; color: #137333; border-color: #81c995; }
      .kd-split.dark.sent { background: #1c3a26; color: #81c995; border-color: #34a853; }
      .kd-split.err { --c: #c5221f; background: #fce8e6; color: #a50e0e; border-color: #f28b82; }
      .kd-split.dark.err { background: #3f1d1d; color: #f6aea9; border-color: #ea4335; }
      button.kd-btn, button.kd-arrow {
        display: inline-flex; align-items: center; justify-content: center;
        border: 0; margin: 0; background: transparent; color: inherit;
        font: 600 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        letter-spacing: 0.01em; cursor: pointer; user-select: none; white-space: nowrap;
        transition: background .12s ease, transform .08s ease;
      }
      button.kd-btn { gap: 5px; padding: 0 7px 0 8px; }
      button.kd-arrow {
        padding: 0 7px 0 5px;
        border-left: 1px solid color-mix(in srgb, var(--c) 28%, transparent);
      }
      .kd-split.dark button.kd-arrow { border-left-color: color-mix(in srgb, var(--c) 40%, transparent); }
      button.kd-btn:hover, button.kd-arrow:hover {
        background: color-mix(in srgb, var(--c) 14%, transparent);
      }
      .kd-split.dark button.kd-btn:hover, .kd-split.dark button.kd-arrow:hover {
        background: color-mix(in srgb, var(--c) 24%, transparent);
      }
      button.kd-btn:active, button.kd-arrow:active { transform: translateY(0.5px); }
      .kd-split.busy button { cursor: wait; }
      .kd-split.ctrl-held button.kd-arrow,
      .kd-split.busy button.kd-arrow,
      .kd-split.sent button.kd-arrow { display: none; }
      .kd-split.ctrl-held button.kd-btn,
      .kd-split.busy button.kd-btn,
      .kd-split.sent button.kd-btn { padding-right: 10px; }
      .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--c); flex: none; }
      .spin {
        width: 11px; height: 11px; border: 2px solid color-mix(in srgb, var(--c) 30%, transparent);
        border-top-color: var(--c); border-radius: 50%; animation: kdspin .65s linear infinite; flex: none; display: none;
      }
      .kd-split.busy .dot { display: none; }
      .kd-split.busy .spin { display: inline-block; }
      .lbl { max-width: 110px; overflow: hidden; text-overflow: ellipsis; }
      .caret { opacity: .72; font-size: 9px; line-height: 1; }
      @keyframes kdspin { to { transform: rotate(360deg); } }
    `;
    splitEl = document.createElement('div');
    splitEl.className = 'kd-split';
    btnEl = document.createElement('button');
    btnEl.type = 'button';
    btnEl.className = 'kd-btn';
    btnEl.innerHTML = '<span class="dot"></span><span class="spin"></span><span class="lbl"></span>';
    btnEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey || ctrlHeld) { openModelPanel(); return; }
      launchMail(savedModel, '');
    });
    btnEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModelPanel();
    });
    arrowEl = document.createElement('button');
    arrowEl.type = 'button';
    arrowEl.className = 'kd-arrow';
    arrowEl.setAttribute('aria-label', 'Choisir le modèle KloniDesk');
    arrowEl.title = 'Choisir le modèle KloniDesk';
    arrowEl.innerHTML = '<span class="caret" aria-hidden="true">&#9662;</span>';
    arrowEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModelPanel();
    });
    arrowEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModelPanel();
    });
    splitEl.append(btnEl, arrowEl);
    hostShadow.append(style, splitEl);
    paintButton();
  }

  function setCtrlHeld(on) {
    const v = !!on;
    if (ctrlHeld === v) return;
    ctrlHeld = v;
    if (splitEl) splitEl.classList.toggle('ctrl-held', ctrlHeld);
  }

  function paintButton(state, customText) {
    if (!splitEl || !btnEl) return;
    const dark = isDark();
    splitEl.classList.toggle('dark', dark);
    splitEl.classList.toggle('busy', state === 'busy');
    splitEl.classList.toggle('sent', state === 'sent');
    splitEl.classList.toggle('err', state === 'err');
    splitEl.classList.toggle('ctrl-held', ctrlHeld);
    splitEl.style.setProperty('--c', tierColor(savedModel.tier));
    const lbl = btnEl.querySelector('.lbl');
    if (lbl) lbl.textContent = customText || savedModel.label || 'Opus';
    const srvName = serverInfo && serverInfo.url ? serverInfo.url.replace(/^https?:\/\//, '') : 'KDC';
    btnEl.title = 'Envoyer ce fil à ' + srvName + ' (' + (savedModel.label || 'Opus') + ') · Ctrl+clic, clic droit ou flèche : choisir le modèle';
  }

  // ---------- Shadow DOM panneau modeles + toast sur documentElement ----------
  function ensureOverlay() {
    if (overlayEl) return;
    overlayEl = document.createElement('div');
    overlayEl.id = 'kd-mail-overlay';
    overlayEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483640;';
    overlayShadow = overlayEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      * { box-sizing: border-box; }
      .panel {
        position: fixed; pointer-events: auto;
        width: 348px; max-width: calc(100vw - 16px);
        background: #faf9f6; color: #1f1e1c;
        border: 1px solid #dfdcd3; border-radius: 14px;
        box-shadow: 0 14px 36px rgba(18, 17, 14, .22), 0 2px 8px rgba(18, 17, 14, .08);
        padding: 12px 13px 11px;
        font-size: 12.5px; line-height: 1.35;
        direction: ltr; text-align: left;
      }
      .panel.dark {
        background: #1f2024; color: #eceae4; border-color: #34363d;
        box-shadow: 0 16px 40px rgba(0,0,0,.52);
      }
      .ph { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 9px; }
      .ph-l { display: flex; align-items: center; gap: 7px; min-width: 0; }
      .ph b { font-size: 13px; font-weight: 700; letter-spacing: -.01em; }
      .srv {
        display: inline-flex; align-items: center; gap: 5px;
        font-size: 11px; padding: 2px 7px; border-radius: 999px;
        background: rgba(0,0,0,.05); color: #5b584f; max-width: 155px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .panel.dark .srv { background: rgba(255,255,255,.07); color: #b5b2a8; }
      .srv i { width: 6px; height: 6px; border-radius: 50%; background: #1e8e3e; flex: none; }
      .srv.off i { background: #d97706; }
      .ph-r { display: flex; align-items: center; gap: 4px; }
      .icbtn {
        width: 24px; height: 24px; border: 0; border-radius: 7px; background: transparent;
        color: inherit; opacity: .65; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-size: 13px;
      }
      .icbtn:hover { opacity: 1; background: rgba(0,0,0,.07); }
      .panel.dark .icbtn:hover { background: rgba(255,255,255,.1); }
      .grp { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #7a766b; margin: 8px 0 5px; }
      .panel.dark .grp { color: #9a978e; }
      .grid { display: grid; gap: 6px; }
      .mbtn {
        --c: #c2603f;
        position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 3px;
        padding: 7px 8px 6px; border-radius: 9px;
        border: 1px solid color-mix(in srgb, var(--c) 26%, #d9d5ca);
        background: #ffffff; color: #1f1e1c;
        cursor: pointer; text-align: left;
        transition: border-color .12s, background .12s, transform .08s, box-shadow .12s;
      }
      .panel.dark .mbtn {
        background: #282a30; color: #f1efe9;
        border-color: color-mix(in srgb, var(--c) 35%, #3d4049);
      }
      .mbtn:hover {
        border-color: var(--c);
        background: color-mix(in srgb, var(--c) 8%, #ffffff);
        box-shadow: 0 2px 8px color-mix(in srgb, var(--c) 18%, transparent);
      }
      .panel.dark .mbtn:hover { background: color-mix(in srgb, var(--c) 18%, #282a30); }
      .mbtn.cur {
        border-color: var(--c);
        box-shadow: 0 0 0 1.5px var(--c);
        background: color-mix(in srgb, var(--c) 9%, #ffffff);
      }
      .panel.dark .mbtn.cur { background: color-mix(in srgb, var(--c) 22%, #282a30); }
      .mbtn:active { transform: scale(.98); }
      .mn { font-size: 12px; font-weight: 650; color: inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
      .mm { display: flex; align-items: center; justify-content: space-between; width: 100%; gap: 4px; }
      .mv { font-size: 10px; color: #7a766b; }
      .panel.dark .mv { color: #a3a097; }
      .bars { display: inline-flex; align-items: flex-end; gap: 1.5px; height: 9px; }
      .bars i { width: 2.5px; border-radius: 1px; background: rgba(128,128,128,.24); display: block; }
      .bars i:nth-child(1) { height: 4px; }
      .bars i:nth-child(2) { height: 6.5px; }
      .bars i:nth-child(3) { height: 9px; }
      .bars i.on { background: var(--c); }
      .note-row { margin-top: 10px; padding-top: 9px; border-top: 1px solid #e6e3da; }
      .panel.dark .note-row { border-top-color: #32343c; }
      .note-in {
        width: 100%; padding: 6px 9px; border-radius: 8px;
        border: 1px solid #d5d1c7; background: #ffffff; color: #1f1e1c;
        font: 400 12px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        outline: none;
      }
      .panel.dark .note-in { background: #16171a; color: #f1efe9; border-color: #3a3d46; }
      .note-in:focus { border-color: #8a5cc2; }
      .hint { margin-top: 7px; font-size: 10.5px; color: #7b776c; display: flex; justify-content: space-between; gap: 6px; }
      .panel.dark .hint { color: #949188; }
      .errbox {
        padding: 9px 10px; border-radius: 8px; background: #fce8e6; color: #a50e0e;
        font-size: 12px; margin: 6px 0; display: flex; flex-direction: column; gap: 6px;
      }
      .panel.dark .errbox { background: #3b1c1c; color: #f6aea9; }
      .errbtn {
        align-self: flex-start; border: 0; border-radius: 7px; padding: 5px 10px;
        background: #c2603f; color: #fff; font: 600 11.5px/1 sans-serif; cursor: pointer;
      }
      .loading { padding: 14px 4px; text-align: center; color: #7a766b; font-size: 12px; }
      .toast {
        position: fixed; left: 20px; bottom: 20px; pointer-events: auto;
        display: none; align-items: center; gap: 10px;
        max-width: min(440px, calc(100vw - 32px));
        padding: 10px 13px; border-radius: 11px;
        background: #1f2024; color: #f5f3ee;
        border: 1px solid rgba(255,255,255,.12);
        box-shadow: 0 10px 28px rgba(0,0,0,.32);
        font-size: 12.5px; line-height: 1.35; direction: ltr;
      }
      .toast.show { display: flex; }
      .toast.ok { border-color: rgba(52, 168, 83, .55); }
      .toast.err { border-color: rgba(234, 67, 53, .6); }
      .t-msg { flex: 1; min-width: 0; }
      .t-act {
        border: 0; border-radius: 7px; padding: 5px 10px;
        background: #c2603f; color: #fff; font: 600 12px/1 sans-serif; cursor: pointer; white-space: nowrap;
      }
      .t-act:hover { filter: brightness(1.08); }
      .t-x { border: 0; background: transparent; color: #aaa; cursor: pointer; font-size: 13px; padding: 2px 4px; }
      .t-x:hover { color: #fff; }
    `;
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.innerHTML = '<span class="t-msg"></span><button type="button" class="t-act" style="display:none"></button><button type="button" class="t-x" aria-label="Fermer">&#10005;</button>';
    toastEl.querySelector('.t-x').onclick = hideToast;
    overlayShadow.append(style, toastEl);
    (document.body || document.documentElement).appendChild(overlayEl);
  }

  function showToast(msg, kind, actLabel, onAct, ms) {
    ensureOverlay();
    clearTimeout(toastTimer);
    toastEl.className = 'toast show ' + (kind || '');
    toastEl.querySelector('.t-msg').textContent = msg;
    const act = toastEl.querySelector('.t-act');
    if (actLabel && onAct) {
      act.textContent = actLabel;
      act.style.display = '';
      act.onclick = () => { hideToast(); onAct(); };
    } else {
      act.style.display = 'none';
      act.onclick = null;
    }
    toastTimer = setTimeout(hideToast, ms || 6500);
  }
  function hideToast() { clearTimeout(toastTimer); if (toastEl) toastEl.classList.remove('show'); }

  // ---------- Panneau de choix de modele (Ctrl+clic / clic droit) ----------
  let closeOutside = null, closeEsc = null;
  function closePanel() {
    if (panelEl) { panelEl.remove(); panelEl = null; }
    if (closeOutside) { document.removeEventListener('mousedown', closeOutside, true); closeOutside = null; }
    if (closeEsc) { document.removeEventListener('keydown', closeEsc, true); closeEsc = null; }
  }

  function positionPanel() {
    if (!panelEl || !hostEl) return;
    const r = hostEl.getBoundingClientRect();
    const pw = panelEl.offsetWidth || 348, ph = panelEl.offsetHeight || 280;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
    const top = r.bottom + 8 + ph <= window.innerHeight - 8 ? r.bottom + 8 : Math.max(8, r.top - ph - 8);
    panelEl.style.left = left + 'px';
    panelEl.style.top = top + 'px';
  }

  function renderPanelBody(errMsg, errCf, errUrl) {
    if (!panelEl) return;
    const dark = isDark();
    panelEl.classList.toggle('dark', dark);
    const srvHost = serverInfo && serverInfo.url ? serverInfo.url.replace(/^https?:\/\//, '') : 'KDC';
    const srvOk = !!(serverInfo && serverInfo.connected);
    let h = '<div class="ph"><div class="ph-l"><b>Envoyer à KDC</b><span class="srv' + (srvOk ? '' : ' off') + '" title="' + escHtml(srvHost) + '"><i></i>' + escHtml(srvHost) + '</span></div>'
      + '<div class="ph-r"><button type="button" class="icbtn p-ref" title="Actualiser les modèles">&#8635;</button><button type="button" class="icbtn p-x" aria-label="Fermer">&#10005;</button></div></div>';
    if (errMsg) {
      h += '<div class="errbox"><span>' + escHtml(errMsg) + '</span>'
        + (errCf || errUrl ? '<button type="button" class="errbtn">Ouvrir KDC</button>' : '')
        + '</div>';
    } else if (!modelsData || !Array.isArray(modelsData.models) || !modelsData.models.length) {
      h += '<div class="loading">Chargement des modèles depuis KDC…</div>';
    } else {
      for (const [gKey, gName] of GROUPS) {
        const items = modelsData.models.filter(m => m.group === gKey);
        if (!items.length) continue;
        const cols = Math.min(items.length, 4);
        h += '<div class="grp">' + escHtml(gName) + '</div><div class="grid" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))">';
        for (const m of items) {
          const isCur = m.key === savedModel.key;
          const t = Number(m.tier) || 2;
          const bars = [3, 2, 1].map(n => '<i' + (n >= t ? ' class="on"' : '') + '></i>').join('');
          h += '<button type="button" class="mbtn' + (isCur ? ' cur' : '') + '" style="--c:' + tierColor(t) + '" data-key="' + escHtml(m.key) + '" title="' + escHtml((m.desc || m.label) + ' — Clic : mémoriser et envoyer · Shift+clic : mémoriser seul') + '">'
            + '<span class="mn">' + escHtml(m.label) + '</span>'
            + '<span class="mm"><span class="mv">' + escHtml(m.ver || '') + '</span><span class="bars" aria-hidden="true">' + bars + '</span></span>'
            + '</button>';
        }
        h += '</div>';
      }
      h += '<div class="note-row"><input type="text" class="note-in" placeholder="Consigne facultative (Entrée = envoyer avec ' + escHtml(savedModel.label) + ')…"></div>';
      h += '<div class="hint"><span>Clic : choisir + envoyer</span><span>Shift+clic : mémoriser seul</span></div>';
    }
    panelEl.innerHTML = h;
    panelEl.querySelector('.p-x').onclick = closePanel;
    panelEl.querySelector('.p-ref').onclick = async () => {
      modelsData = null;
      renderPanelBody();
      const r = await sendBg({ op: 'gmail_models' });
      if (r && r.ok && r.data) { modelsData = r.data; if (r.url) serverInfo = Object.assign(serverInfo || {}, { url: r.url, connected: true }); renderPanelBody(); positionPanel(); }
      else { renderPanelBody((r && r.error) || 'Erreur de chargement', !!(r && r.cf), r && r.url); positionPanel(); }
    };
    const eb = panelEl.querySelector('.errbtn');
    if (eb) eb.onclick = () => { closePanel(); sendBg({ op: 'gmail_open', url: errUrl || (serverInfo && serverInfo.url) || '' }); };
    const noteIn = panelEl.querySelector('.note-in');
    if (noteIn) {
      noteIn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const note = noteIn.value.trim();
          closePanel();
          launchMail(savedModel, note);
        }
      });
    }
    panelEl.querySelectorAll('.mbtn').forEach((b) => {
      b.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const m = modelsData && modelsData.models.find(x => x.key === b.dataset.key);
        if (!m) return;
        const note = noteIn ? noteIn.value.trim() : '';
        const chosen = { key: m.key, label: m.label, tier: m.tier || 2, engine: m.engine || 'claude', model: m.model || '', preset: m.preset || '', account: '' };
        savedModel = chosen;
        paintButton();
        sendBg({ op: 'gmail_save_model', model: chosen });
        closePanel();
        if (e.shiftKey) {
          showToast('Modèle mémorisé : ' + chosen.label, 'ok', null, null, 2800);
          return;
        }
        launchMail(chosen, note);
      });
    });
  }

  async function openModelPanel() {
    if (panelEl) { closePanel(); return; }
    ensureOverlay();
    panelEl = document.createElement('div');
    panelEl.className = 'panel';
    panelEl.setAttribute('role', 'dialog');
    panelEl.setAttribute('aria-label', 'Choisir un modèle KloniDesk');
    overlayShadow.appendChild(panelEl);
    renderPanelBody();
    positionPanel();
    closeOutside = (e) => {
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(panelEl) || path.includes(hostEl)) return;
      closePanel();
    };
    closeEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } };
    setTimeout(() => {
      document.addEventListener('mousedown', closeOutside, true);
      document.addEventListener('keydown', closeEsc, true);
    }, 0);
    // Rafraichit les modeles en direct depuis KDC
    const r = await sendBg({ op: 'gmail_models' });
    if (!panelEl) return;
    if (r && r.ok && r.data) {
      modelsData = r.data;
      if (r.url) serverInfo = Object.assign(serverInfo || {}, { url: r.url, connected: true });
      renderPanelBody();
      positionPanel();
    } else if (!modelsData) {
      renderPanelBody((r && r.error) || 'KDC injoignable', !!(r && r.cf), r && r.url);
      positionPanel();
    }
  }

  // ---------- Envoi du fil a KDC ----------
  async function launchMail(chosen, note) {
    if (busy) return;
    const threadId = threadIdShown();
    const subject = threadSubject();
    const accountEmail = activeAccountEmail();
    if (!threadId && !subject) {
      showToast('Ouvre d’abord un mail avant d’envoyer à KDC.', 'err', null, null, 4000);
      return;
    }
    busy = true;
    clearTimeout(sentTimer);
    paintButton('busy', 'Envoi…');
    try {
      const m = chosen || savedModel || DEFAULT_MODEL;
      const mailApiMatches = !!(modelsData && modelsData.mailsReady && modelsData.mailAccount && accountEmail && accountEmail.toLowerCase() === modelsData.mailAccount.toLowerCase());
      let text = '', messages = 0;
      if (!mailApiMatches || !threadId) {
        const ext = await extractThreadFromGmail(threadId, subject, accountEmail);
        text = ext.text;
        messages = ext.count;
      }
      const payload = {
        threadId,
        accountEmail,
        subject,
        text,
        messages,
        modelKey: m.key,
        modelLabel: m.label,
        engine: m.engine,
        model: m.model,
        preset: m.preset,
        account: m.account || '',
        note: note || '',
      };
      let res = await sendBg({ op: 'gmail_launch', payload });
      // Si l'API Gmail cote KDC a echoue et qu'on n'avait pas encore extrait le texte de la page, repli automatique
      if ((!res || !res.ok) && !text && !res?.cf && threadId) {
        const ext = await extractThreadFromGmail(threadId, subject, accountEmail);
        if (ext.text) {
          payload.text = ext.text;
          payload.messages = ext.count;
          res = await sendBg({ op: 'gmail_launch', payload });
        }
      }
      if (res && res.ok) {
        paintButton('sent', '✓ ' + (res.modelLabel || m.label));
        sentTimer = setTimeout(() => paintButton(), 2500);
        const srvUrl = res.serverUrl || (serverInfo && serverInfo.url) || '';
        showToast('Envoyé à KDC (' + (res.modelLabel || m.label) + ') · ' + (res.title || subject || 'Mail'), 'ok', 'Ouvrir', () => {
          sendBg({ op: 'gmail_open', id: res.id, url: srvUrl });
        }, 7000);
      } else {
        paintButton('err', 'Erreur');
        sentTimer = setTimeout(() => paintButton(), 3000);
        const err = (res && res.error) || 'Envoi impossible';
        const srvUrl = (res && res.serverUrl) || (serverInfo && serverInfo.url) || '';
        showToast(err, 'err', (res && res.cf && srvUrl) ? 'Ouvrir KDC' : null, () => {
          sendBg({ op: 'gmail_open', url: srvUrl });
        }, 8000);
      }
    } finally {
      busy = false;
    }
  }

  // ---------- Placement sans conflit avec Vmail Plus ----------
  function placeButton() {
    placeRaf = 0;
    const head = visibleOne(document.querySelectorAll('h2[data-legacy-thread-id]'));
    if (!head) {
      if (hostEl && hostEl.parentElement) hostEl.remove();
      return;
    }
    const bars = [...document.querySelectorAll('.G-atb')].filter(el => el.querySelector('.G-tF'));
    const bar = visibleOne(bars);
    const toolbar = bar && bar.querySelector('.G-tF');
    if (!toolbar) return;
    ensureButton();
    // Vmail Plus : orderedSib saute tout element tiers devant copyButton.
    // Hors fil sur une ligne, placeExpandButton veut rester colle juste avant copyButton => si .vmrr-expbtn est juste devant, on s'ancre devant lui.
    const vmpCopy = toolbar.querySelector('.vmrr-copybtn:not(.vmrr-pdfbtn):not(.vmrr-daybtn):not(.vmrr-printbtn):not(.vmrr-archbtn)');
    if (vmpCopy) {
      const anchor = (vmpCopy.previousElementSibling && vmpCopy.previousElementSibling.classList.contains('vmrr-expbtn')) ? vmpCopy.previousElementSibling : vmpCopy;
      try {
        const ord = getComputedStyle(vmpCopy).order;
        if (ord && ord !== '0') hostEl.style.order = ord;
        else if (hostEl.style.order) hostEl.style.order = '';
      } catch (e) { /* rien */ }
      if (hostEl.parentElement !== toolbar || hostEl.nextElementSibling !== anchor) {
        toolbar.insertBefore(hostEl, anchor);
      }
    } else {
      const nfGroup = toolbar.querySelector('.nf') && toolbar.querySelector('.nf').closest('.G-Ni');
      if (nfGroup && nfGroup.parentElement === toolbar) {
        if (hostEl.parentElement !== toolbar || hostEl.nextElementSibling !== nfGroup) toolbar.insertBefore(hostEl, nfGroup);
      } else if (hostEl.parentElement !== toolbar) {
        toolbar.appendChild(hostEl);
      }
    }
    if (!busy && splitEl && !splitEl.classList.contains('sent') && !splitEl.classList.contains('err')) paintButton();
  }

  function schedulePlace() {
    if (placeRaf) return;
    placeRaf = requestAnimationFrame(placeButton);
    clearTimeout(placeTimer);
    placeTimer = setTimeout(placeButton, 220);
  }

  // ---------- Synchronisation entre onglets Gmail ----------
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.gmailModel && changes.gmailModel.newValue) {
        savedModel = Object.assign({}, DEFAULT_MODEL, changes.gmailModel.newValue);
        if (!busy) paintButton();
      }
      if (changes.gmailModelsCache && changes.gmailModelsCache.newValue && changes.gmailModelsCache.newValue.data) {
        modelsData = changes.gmailModelsCache.newValue.data;
      }
    });
  } catch (e) { /* sans storage */ }

  // ---------- Demarrage ----------
  sendBg({ op: 'gmail_init' }).then((r) => {
    if (r && r.ok) {
      serverInfo = r.server || null;
      if (r.saved) savedModel = Object.assign({}, DEFAULT_MODEL, r.saved);
      if (r.models) modelsData = r.models;
    }
    schedulePlace();
  });

  const obs = new MutationObserver((muts) => {
    for (const m of muts) {
      if (hostEl && (m.target === hostEl || hostEl.contains(m.target))) continue;
      if (overlayEl && (m.target === overlayEl || overlayEl.contains(m.target))) continue;
      schedulePlace();
      return;
    }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('hashchange', () => { closePanel(); schedulePlace(); });
  // Maintien de Ctrl : masque la fleche et transforme tout le bouton en ouverture de la liste des modeles
  window.addEventListener('keydown', (e) => { if (e.key === 'Control' || e.key === 'Meta') setCtrlHeld(true); }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Control' || e.key === 'Meta') setCtrlHeld(false); }, true);
  window.addEventListener('blur', () => setCtrlHeld(false));
  document.addEventListener('visibilitychange', () => { if (document.hidden) setCtrlHeld(false); });
})();
