'use strict';
// ---------- Partager une session en lecture seule (29/11, « go tout ») ----------
// Une page HTML autonome (aucun lien vers KloniDesk, aucun script) avec ce que l’auteur a ecrit et ce que Claude a repondu,
// SECRETS MASQUES (cles d'API, jetons, mots de passe, cles privees, cartes, IBAN, longues suites hexa/base64, jeton KloniDesk).
// l’auteur la telecharge (menu ⋯ > Session > « Partager (lecture seule) ») et la transmet lui-meme : rien n'est publie par KloniDesk.
// Idee : agent-os / yepanywhere (instantane partageable, secrets masques).
const SHARE_MASKS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[cle privee masquee]'],
  [/\b(sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|ya29\.[0-9A-Za-z_-]{20,})\b/g, '[cle masquee]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[jeton masque]'],
  [/\b((?:pass(?:word|wd)?|mot de passe|mdp|secret|token|jeton|api[_-]?key|apikey|client_secret|authorization)\s*[:=]\s*)("[^"]{4,}"|'[^']{4,}'|\S{4,})/gi, '$1[masque]'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/g, 'Bearer [masque]'],
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,4})?\b/g, '[IBAN masque]'],
  [/\b(?:\d{4}[ -]?){3}\d{4}\b/g, '[carte masquee]'],
  [/\b[0-9a-f]{32,}\b/gi, '[valeur masquee]'],
  [/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, '[valeur masquee]'],
];
function shareMask(t) { let s = String(t || ''); if (TOKEN) s = s.split(TOKEN).join('[jeton masque]'); for (const [re, by] of SHARE_MASKS) s = s.replace(re, by); return s; }
function shareEsc(t) { return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
async function shareHtml(s) {
  const file = path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl');
  const text = shareMask(await conversationText(file));
  const blocks = text.split(/^--- /m).filter(b => b.trim()).map(b => {
    const nl = b.indexOf('\n'), who = b.slice(0, nl).replace(/:\s*$/, '').trim(), body = b.slice(nl + 1).trim();
    const me = /^Moi/.test(who);
    const html = shareEsc(body).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/`([^`\n]+)`/g, '<code>$1</code>');
    const paras = html.split('\n').map(l => l.trim() ? '<p dir="auto">' + l + '</p>' : '<p class="sp"></p>').join(''); // dir=auto : chaque ligne hebreu a droite, francais a gauche
    return '<section class="' + (me ? 'me' : 'ai') + '"><h3>' + shareEsc(me ? USER_NAME + (who.includes('pendant') ? ' (pendant le travail)' : '') : who === 'Claude' ? 'Claude' : who) + '</h3><div>' + paras + '</div></section>';
  }).join('\n');
  const title = shareEsc(s.title || 'Session');
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
    + '<title>' + title + '</title><style>'
    + 'body{margin:0;background:#f6f4ef;color:#1d2433;font:16px/1.6 Georgia,"Times New Roman",serif}'
    + 'header{background:#13213c;color:#f3ead8;padding:34px 24px 26px}header .in,main{max-width:860px;margin:auto}'
    + 'header h1{margin:0 0 6px;font-weight:600;font-size:26px;letter-spacing:.01em}header p{margin:0;color:#c9b27c;font:13px system-ui,sans-serif}'
    + 'main{padding:22px 24px 60px}section{background:#fff;border:1px solid #e4dccb;border-radius:12px;padding:14px 18px;margin:14px 0}'
    + 'section.me{background:#eef2f8;border-color:#d3dcea}h3{margin:0 0 6px;font:600 12.5px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#8a7346}'
    + 'section.me h3{color:#3c5a8a}section div p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext}section div p.sp{height:.7em}code{background:#f1ede4;border-radius:4px;padding:0 4px;font-size:.9em}'
    + 'footer{color:#8b8579;font:12px system-ui,sans-serif;text-align:center;padding:0 0 30px}'
    + '</style></head><body><header><div class="in"><h1 dir="auto">' + title + '</h1><p>Lecture seule · exporté le ' + new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) + ' · secrets masqués</p></div></header>'
    + '<main>' + (blocks || '<p>Conversation vide.</p>') + '</main><footer>Copie figée d’une conversation KloniDesk. Aucun lien vers le serveur.</footer></body></html>';
}
