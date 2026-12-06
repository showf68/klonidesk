// Touches du clavier -> evenements CDP (Input.dispatchKeyEvent). « ctrl+a », « Enter », « shift+Tab », « cmd+shift+t »...
const NAMED = {
  enter: ['Enter', 'Enter', 13, '\r'], return: ['Enter', 'Enter', 13, '\r'], tab: ['Tab', 'Tab', 9], backspace: ['Backspace', 'Backspace', 8],
  delete: ['Delete', 'Delete', 46], del: ['Delete', 'Delete', 46], escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27],
  space: [' ', 'Space', 32, ' '], ' ': [' ', 'Space', 32, ' '],
  arrowup: ['ArrowUp', 'ArrowUp', 38], up: ['ArrowUp', 'ArrowUp', 38], arrowdown: ['ArrowDown', 'ArrowDown', 40], down: ['ArrowDown', 'ArrowDown', 40],
  arrowleft: ['ArrowLeft', 'ArrowLeft', 37], left: ['ArrowLeft', 'ArrowLeft', 37], arrowright: ['ArrowRight', 'ArrowRight', 39], right: ['ArrowRight', 'ArrowRight', 39],
  home: ['Home', 'Home', 36], end: ['End', 'End', 35], pageup: ['PageUp', 'PageUp', 33], pagedown: ['PageDown', 'PageDown', 34],
  insert: ['Insert', 'Insert', 45], capslock: ['CapsLock', 'CapsLock', 20], contextmenu: ['ContextMenu', 'ContextMenu', 93],
  shift: ['Shift', 'ShiftLeft', 16], control: ['Control', 'ControlLeft', 17], ctrl: ['Control', 'ControlLeft', 17], alt: ['Alt', 'AltLeft', 18],
  meta: ['Meta', 'MetaLeft', 91], cmd: ['Meta', 'MetaLeft', 91], win: ['Meta', 'MetaLeft', 91],
};
for (let i = 1; i <= 12; i++) NAMED['f' + i] = ['F' + i, 'F' + i, 111 + i];
const MOD = { alt: 1, option: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, command: 4, win: 4, windows: 4, super: 4, shift: 8 };
const PUNCT = { ';': ['Semicolon', 186], '=': ['Equal', 187], ',': ['Comma', 188], '-': ['Minus', 189], '.': ['Period', 190], '/': ['Slash', 191],
  '`': ['Backquote', 192], '[': ['BracketLeft', 219], '\\': ['Backslash', 220], ']': ['BracketRight', 221], "'": ['Quote', 222] };
// Raccourcis d'edition : sous Linux/headless, ctrl+a par evenement brut ne selectionne rien sans la « commande » d'edition
const COMMANDS = { 'ctrl+a': 'selectAll', 'meta+a': 'selectAll', 'ctrl+c': 'copy', 'meta+c': 'copy', 'ctrl+x': 'cut', 'meta+x': 'cut',
  'ctrl+v': 'paste', 'meta+v': 'paste', 'ctrl+z': 'undo', 'meta+z': 'undo', 'ctrl+y': 'redo', 'ctrl+shift+z': 'redo', 'meta+shift+z': 'redo' };

/** « ctrl+shift+t » -> { modifiers, key, code, keyCode, text, commands } ; erreur si touche inconnue */
export function parseCombo(combo) {
  if (combo === ' ') combo = 'space';
  const parts = String(combo).split('+').map(x => x.trim()).filter((x, i, arr) => x !== '' || i === arr.length - 1);
  if (!parts.length) throw new Error('touche vide');
  let last = parts.pop(); if (last === '') last = '+';
  let modifiers = 0; const modNames = [];
  for (const p of parts) { const m = MOD[p.toLowerCase()]; if (m === undefined) throw new Error('modificateur inconnu : ' + p); modifiers |= m; modNames.push(m === 1 ? 'alt' : m === 2 ? 'ctrl' : m === 4 ? 'meta' : 'shift'); }
  let key, code, keyCode, text;
  const low = last.toLowerCase();
  if (NAMED[low] && (last.length > 1 || last === ' ')) { [key, code, keyCode, text] = NAMED[low]; }
  else if (last.length === 1) {
    const ch = last;
    if (/[a-z]/i.test(ch)) { key = (modifiers & 8) ? ch.toUpperCase() : ch; code = 'Key' + ch.toUpperCase(); keyCode = ch.toUpperCase().charCodeAt(0); text = key; }
    else if (/[0-9]/.test(ch)) { key = ch; code = 'Digit' + ch; keyCode = ch.charCodeAt(0); text = ch; }
    else if (PUNCT[ch]) { key = ch; [code, keyCode] = PUNCT[ch]; text = ch; }
    else { key = ch; code = ''; keyCode = 0; text = ch; }
  } else throw new Error('touche inconnue : ' + last + ' (ex. Enter, Tab, Escape, ArrowDown, ctrl+a, F5)');
  if (modifiers & (1 | 2 | 4)) text = undefined; // ctrl+a ne tape pas « a »
  const cmd = COMMANDS[[...new Set(modNames)].sort((a, b) => ['ctrl', 'meta', 'alt', 'shift'].indexOf(a) - ['ctrl', 'meta', 'alt', 'shift'].indexOf(b)).concat(low).join('+')];
  return { modifiers, key, code, keyCode, text, commands: cmd ? [cmd] : undefined };
}

/** modificateurs d'un clic : « ctrl+shift » -> masque CDP */
export function parseModifiers(s) {
  let m = 0;
  for (const p of String(s || '').split('+').map(x => x.trim().toLowerCase()).filter(Boolean)) { const v = MOD[p]; if (v === undefined) throw new Error('modificateur inconnu : ' + p); m |= v; }
  return m;
}
