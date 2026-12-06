'use strict';
// ---------- Messages ENTRE sessions (23/11, l’auteur : « tu dis tu envoies un message a l'autre session mais je ne vois pas qu'elle le recoit ») ----------
// Un message d'une autre session Claude (outil SendMessage) arrive dans la FILE de la session (ligne « queue-operation enqueue » du journal)
// et n'est lu qu'au tour suivant : si la session attend une reponse (fenetre de questions), il reste en attente, invisible.
// Ici : on lit la fin du journal de chaque session ; message mis en file -> carte « en attente » ; message livre a Claude
// (ligne attachment queued_command) -> la meme carte passe a « lu ». Meme cle (debut du texte) pour relier les deux.
const PEER_RX = /^\s*<cross-session-message[^>]*from-name="([^"]*)"[^>]*>([\s\S]*?)(<\/cross-session-message>|$)/;
function peerKey(text) { let h = 0; const t = String(text).slice(0, 400); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return 'p' + (h >>> 0).toString(36); }
function peerParse(raw) { const m = String(raw || '').match(PEER_RX); if (!m) return null; const t = m[2].trim(); return { from: m[1].slice(0, 80), text: t.length > 20000 ? t.slice(0, 20000) + ' […]' : t, key: peerKey(t) }; } // texte borne (tampon + rejeu a chaque page)
// evenement a partir d'une ligne du journal (sert aussi a la relecture de l'historique, src/08)
function peerEventOf(o) {
  if (!o) return null;
  if (o.type === 'queue-operation' && o.operation === 'enqueue') { const p = peerParse(o.content); if (p) return { type: 'kloni', subtype: 'peer', state: 'attente', from: p.from, text: p.text, key: p.key, ts: o.timestamp }; }
  if (o.type === 'attachment' && o.attachment && o.attachment.type === 'queued_command') { const p = peerParse(o.attachment.prompt); if (p) return { type: 'kloni', subtype: 'peer', state: 'lu', from: p.from, text: p.text, key: p.key, ts: o.timestamp }; }
  return null;
}
function peerScan() {
  for (const s of sessions.values()) {
    if (!s.claudeSession || !s.cwd) continue;
    const f = path.join(PROJECTS_DIR, slugOf(s.cwd), s.claudeSession + '.jsonl');
    let size = 0; try { size = fs.statSync(f).size; } catch (e) { continue; }
    if (s._peerFile !== f) { s._peerFile = f; s._peerOff = Math.max(0, size - 256 * 1024); } // 1er passage : les 256 derniers Ko (un message deja en file, ex. avant une relance du serveur) ; la page fond les doublons (meme cle)
    if (size <= s._peerOff) { if (size < s._peerOff) s._peerOff = size; continue; }
    const CAP = 1024 * 1024, len = Math.min(size - s._peerOff, CAP), b = Buffer.alloc(len); // 1 Mo par passage
    try { const fd = fs.openSync(f, 'r'); fs.readSync(fd, b, 0, len, s._peerOff); fs.closeSync(fd); } catch (e) { continue; }
    const cut = b.lastIndexOf(0x0a); // compte en OCTETS (un debut de lecture au milieu d'un caractere fausserait un compte en lettres)
    if (cut < 0) { if (len === CAP) s._peerOff += len; continue; } // ligne incomplete : on attend la suite ; plus longue que 1 Mo (image, gros resultat) = on la saute, sinon blocage a vie (audit 23/11)
    s._peerOff += cut + 1;
    if (b.indexOf('cross-session-message') < 0) continue; // rien a voir : pas de decodage
    for (const line of b.subarray(0, cut).toString('utf8').split('\n')) {
      if (!line.includes('cross-session-message')) continue;
      let o; try { o = JSON.parse(line); } catch (e) { continue; }
      const ev = peerEventOf(o); if (ev) emit(s, ev);
    }
  }
}
setInterval(() => { try { peerScan(); } catch (e) { /* jamais bloquant */ } }, 3000);
