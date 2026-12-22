#!/bin/bash
# lance par la CI (emulateur pret) : essai.sh <largeurxhauteur> <densite> [etapes]
adb install -r essai.apk || exit 1
python3 -u android/play/essai.py shots "$1" "$2" "${3:-}" 2>&1 | tee shots.txt
exit "${PIPESTATUS[0]}"
