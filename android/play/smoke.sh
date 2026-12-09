#!/bin/bash
# Essai de demarrage de l'APK de DIFFUSION (celui de la branche klonidesk-apk, exactement le fichier pose sur le telephone) :
# le banc de captures tourne en version de mise au point, sans la reduction du code (R8) ; un oubli de regle R8 ne se voit
# qu'ici. Installe, lance, attend, exige : processus vivant, aucune « FATAL EXCEPTION », ecran de connexion dessine.
# Usage : smoke.sh <apk> <dossier des captures>
set -u
PKG=me.icall.klonidesk; APK=$1; OUT=${2:-shots}; mkdir -p "$OUT"
adb uninstall $PKG >/dev/null 2>&1
adb install -r "$APK" || { echo "SMOKE KO : installation refusee"; exit 1; }
adb logcat -c
adb shell am start -n $PKG/.MainActivity >/dev/null
sleep 15
adb exec-out screencap -p > "$OUT/release_0_demarrage.png"
adb logcat -d > /tmp/smoke-logcat.txt
if grep -q "FATAL EXCEPTION" /tmp/smoke-logcat.txt; then echo "SMOKE KO : plantage"; grep -A30 "FATAL EXCEPTION" /tmp/smoke-logcat.txt | head -80; exit 1; fi
PID=$(adb shell pidof $PKG | tr -d '\r')
[ -n "$PID" ] || { echo "SMOKE KO : processus absent apres 15 s"; grep -i "$PKG" /tmp/smoke-logcat.txt | tail -30; exit 1; }
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
N=$(adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep -c 'text="[^"]')
echo "SMOKE OK : APK de diffusion demarre (pid $PID), $N textes a l'ecran, aucune exception" | tee "$OUT/smoke.txt"
[ "$N" -gt 0 ] || { echo "SMOKE KO : ecran vide"; exit 1; }
adb uninstall $PKG >/dev/null 2>&1
exit 0
