#!/bin/bash
# Mise a jour automatique de KloniDesk sur le serveur (timer systemd klonidesk-update, toutes les 5 min, utilisateur klonidesk).
# - avance ~/dev/SOFTWARES en avance rapide SEULEMENT (jamais de fusion, jamais d'ecrasement d'un changement local) ;
# - page (web/ : index.html + css/ + js/) : rien a faire, elle est relue a chaque chargement (F5) ;
# - code serveur (kloni.js, src/, server/, tools/) : relance quand plus aucune session ne travaille (restart-when-idle).
set -u
REPO="$HOME/dev/SOFTWARES"
LOG="$HOME/.local/share/klonidesk/auto-update.log"
cd "$REPO" || exit 1
git fetch -q origin main 2>>"$LOG" || { echo "$(date -Is) fetch KO" >>"$LOG"; exit 0; }
OLD=$(git rev-parse HEAD); NEW=$(git rev-parse origin/main)
[ "$OLD" = "$NEW" ] && exit 0
if ! git merge -q --ff-only origin/main 2>>"$LOG"; then echo "$(date -Is) avance rapide impossible (changement local ?) : rien touche" >>"$LOG"; exit 0; fi
CHG=$(git diff --name-only "$OLD" "$NEW" -- KloniDesk/)
echo "$(date -Is) $OLD -> $NEW : $(echo "$CHG" | tr '\n' ' ')" >>"$LOG"
if echo "$CHG" | grep -qE '^KloniDesk/(kloni\.js|src/|server/|tools/)'; then
  pgrep -u "$(id -u)" -f restart-when-idle.js >/dev/null || \
    setsid nohup node "$REPO/KloniDesk/tools/restart-when-idle.js" >>"$LOG" 2>&1 < /dev/null &
fi
exit 0
