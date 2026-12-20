#!/bin/bash
# Mise a jour automatique de KloniDesk sur le serveur (timer systemd klonidesk-update, toutes les 5 min, utilisateur klonidesk).
# - avance le depot qui contient ce script en avance rapide SEULEMENT (jamais de fusion, jamais d'ecrasement d'un changement local) ;
# - page (web/ : index.html + css/ + js/) : rien a faire, elle est relue a chaque chargement (F5) ;
# - code serveur (kloni.js, src/, server/, tools/) : relance quand plus aucune session ne travaille (restart-when-idle).
# 06/12 : chemins tires de l'emplacement du script (KD = dossier de kloni.js) : marche dans SOFTWARES/KloniDesk comme a la racine
# du depot public. Tout est dans main() : bash lit le script en entier avant que la mise a jour ne le remplace.
set -u
main() {
  local KD LOG OLD NEW CHG SRV
  KD="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" || exit 1
  LOG="$HOME/.local/share/klonidesk/auto-update.log"
  cd "$KD" || exit 1
  git fetch -q origin main 2>>"$LOG" || { echo "$(date -Is) fetch KO" >>"$LOG"; exit 0; }
  OLD=$(git rev-parse HEAD); NEW=$(git rev-parse origin/main)
  [ "$OLD" = "$NEW" ] && exit 0
  if ! git merge -q --ff-only origin/main 2>>"$LOG"; then echo "$(date -Is) avance rapide impossible (changement local ?) : rien touche" >>"$LOG"; exit 0; fi
  # Si HEAD est deja en avance sur origin/main, git merge --ff-only rend 0 sans bouger HEAD :
  # sans ce controle, le diff inverse (HEAD -> origin/main) relancait le serveur toutes les 5 min (incident 20/12/2026).
  NEW=$(git rev-parse HEAD)
  [ "$OLD" = "$NEW" ] && exit 0
  CHG=$(git diff --name-only "$OLD" "$NEW" -- .)                        # chemins relatifs a KD (pathspec) ; affiches depuis la racine du depot
  SRV=$(git diff --name-only "$OLD" "$NEW" -- kloni.js src server tools)
  echo "$(date -Is) $OLD -> $NEW : $(echo "$CHG" | tr '\n' ' ')" >>"$LOG"
  if [ -n "$SRV" ]; then
    pgrep -u "$(id -u)" -f restart-when-idle.js >/dev/null || \
      setsid nohup node "$KD/tools/restart-when-idle.js" >>"$LOG" 2>&1 < /dev/null &
  fi
  exit 0
}
main "$@"
