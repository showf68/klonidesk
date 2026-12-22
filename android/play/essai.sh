#!/bin/bash
# lance par la CI (emulateur pret) : essai.sh <largeurxhauteur> <densite> [etapes]
adb install -r essai.apk || exit 1
python3 -u android/play/essai.py shots "$1" "$2" "${3:-}" 2>&1 | tee shots.txt
RC=${PIPESTATUS[0]}
# ici et pas dans une etape suivante : l'emulateur y est deja eteint et adb attendrait pour toujours
timeout 30 adb logcat -d > shots/logcat.txt 2>/dev/null
exit "$RC"
