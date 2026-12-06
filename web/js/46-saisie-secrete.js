'use strict';
// ---------- Fenetre de saisie securisee (22/11) : phrase d'un coffre GPG demandee par serveur (src/30-saisie-secrete.js) ----------
// Quand gpg-agent a besoin d'une phrase sur ce serveur, le pinentry de KloniDesk cree une demande ; elle s'affiche ici (page du PC,
// KloniDesk Cloud, navigateur du telephone). La phrase est tapee ICI, jamais dans la conversation (le journal d'une session est sur
// disque) ; elle part au serveur en HTTPS et n'est gardee qu'en memoire jusqu'a ce que le pinentry la lise (une seule fois).
// 22/11 (l’auteur) :
//  - SEULEMENT « Veuillez entrer le mot de passe » (plus le texte technique de gpg) ;
//  - un champ que Chrome / le gestionnaire de mots de passe Google ne reconnait PAS comme mot de passe (type=text masque par CSS,
//    nom aleatoire) : plus de proposition de completer ni d'enregistrer ;
//  - « ca doit bloquer que la session en cours, pas tout le systeme » : plus de voile sur toute la page. Une petite carte en bas a
//    droite ; si la demande vient d'une AUTRE session que celle affichee, juste une pastille « Mot de passe demande par … » (clic =
//    aller a cette session). Le champ ne prend le clavier que dans la session qui a demande.
if (!EMBED) {
  let shown = '', mode = '', busy = false, req = null;
  const close = () => { const m = $('#pinmodal'); if (m) m.remove(); shown = ''; mode = ''; };
  function render(r) {
    const mine = !r.sid || r.sid === cur, want = mine ? 'card' : 'chip';
    if (shown === r.id && mode === want) return;
    const keep = $('#pinmodal .pini'), typed = keep ? keep.value : '';
    close(); shown = r.id; mode = want; req = r;
    const m = el('div', ''); m.id = 'pinmodal';
    if (!mine) {
      m.className = 'chip';
      m.innerHTML = '<button type="button" class="pinchip"><span>\u{1F512}</span><b>Mot de passe demandé</b><small></small></button>';
      m.querySelector('small').textContent = r.stitle ? '« ' + r.stitle + ' » · ouvrir' : 'ouvrir';
      m.querySelector('button').onclick = () => { if (r.sid && sessions.some(s => s.id === r.sid)) openSession(r.sid); setTimeout(poll, 300); };
      document.body.appendChild(m);
      return;
    }
    const fid = 'k' + Math.random().toString(36).slice(2, 10);
    m.innerHTML = '<form class="pinbox" autocomplete="off" data-lpignore="true"><div class="pinh"><span>\u{1F512}</span><b>Mot de passe</b></div>'
      + '<div class="pind">Veuillez entrer le mot de passe.</div><div class="pine"></div>'
      + '<input type="text" class="pini" name="' + fid + '" id="' + fid + '" autocomplete="off" data-lpignore="true" data-1p-ignore data-form-type="other" spellcheck="false" autocapitalize="off" autocorrect="off" inputmode="text" aria-label="Mot de passe">'
      + '<div class="pinr"><button type="button" class="pinno">Annuler</button><button type="submit" class="pinok">Valider</button></div></form>';
    // une 2e demande apres un refus de gpg (« Bad Passphrase (try 2 of 3) ») = mot de passe faux : le dire simplement
    m.querySelector('.pine').textContent = r.error ? 'Mot de passe incorrect, réessayez.' : '';
    const inp = m.querySelector('.pini'); inp.value = typed;
    const answer = async (cancel) => {
      if (busy) return; busy = true;
      try { const x = await api('/api/pin/answer', cancel ? { id: r.id, cancel: true } : { id: r.id, value: inp.value }); inp.value = ''; if (x.error) toast(x.error); }
      catch (e) { toast('Echec : ' + e.message); }
      busy = false; close();
    };
    m.querySelector('form').onsubmit = e => { e.preventDefault(); if (inp.value) answer(false); };
    m.querySelector('.pinno').onclick = () => answer(true);
    m.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') answer(true); });
    document.body.appendChild(m);
    // prendre le clavier seulement si personne n'ecrit ailleurs
    const ae = document.activeElement;
    if (!ae || ae === document.body || ae === input && !input.value.trim()) setTimeout(() => inp.focus(), 50);
  }
  async function poll() {
    if (document.hidden || busy) return;
    try {
      const x = await api('/api/pin/pending'); const list = (x && x.list) || [];
      if (!list.length) { if (shown) close(); return; }
      render(list[0]);
    } catch (e) { /* serveur en relance */ }
  }
  kPendOn(poll); setInterval(() => { if (!kPend.ok) poll(); }, 2500); setInterval(poll, 30000); document.addEventListener('visibilitychange', poll);
  // changer de session : la carte devient pastille (ou l'inverse) tout de suite
  const _openPin = openSession;
  openSession = function () { const r = _openPin.apply(this, arguments); if (req && shown) setTimeout(() => render(req), 50); return r; };
}
