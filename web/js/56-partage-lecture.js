'use strict';
// ---------- Partager la session en lecture seule (29/11, « go tout ») ----------
// Menu ⋯ > Session > « Partager (lecture seule) » : telecharge une page HTML autonome, secrets masques (src/42-partage-lecture.js).
// Rien n'est publie : l’auteur transmet le fichier lui-meme (mail, WhatsApp...).
if (!EMBED) {
  const b = el('button', 'tbtn', 'Partager (lecture seule)'); b.id = 'sharebtn'; b.title = 'Télécharge une copie lisible de cette conversation, secrets masqués, à transmettre à quelqu’un';
  const anchor = document.getElementById('chgbtn'); if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor.nextSibling); else $('#morepop .tmenu').appendChild(b);
  b.onclick = async () => {
    if (!cur) { toast('Ouvre d’abord une session'); return; }
    try {
      const r = await fetch('/api/share?id=' + encodeURIComponent(cur), { headers: { 'X-Kloni-Token': TOKEN } });
      if (!r.ok) { toast('Partage impossible (' + r.status + ')'); return; }
      const blob = await r.blob(), cd = r.headers.get('Content-Disposition') || '', m = cd.match(/filename\*=UTF-8''([^;]+)/);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = m ? decodeURIComponent(m[1]) : 'session (lecture seule).html';
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      toast('Copie en lecture seule téléchargée (secrets masqués)');
    } catch (e) { toast('Échec : ' + e.message); }
  };
}
