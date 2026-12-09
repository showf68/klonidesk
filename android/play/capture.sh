#!/bin/bash
# Captures de l'appli sur l'emulateur (CI) : petit ecran F21 (480x640) puis telephone courant, clair puis sombre.
# Prerequis : emulateur demarre, play/mock.js lance, APK debug (-PserverUrl=http://10.0.2.2:8787) installe.
set -u
PKG=me.icall.klonidesk; OUT=${1:-shots}; mkdir -p "$OUT"
prefs() { printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?><map><string name="token">demo-token-demo-token-demo-token-demo-token-0</string><string name="email">demo@example.com</string><boolean name="watch" value="false" /></map>' > /tmp/kloni.xml
  adb push /tmp/kloni.xml /data/local/tmp/kloni.xml >/dev/null; adb shell "run-as $PKG sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/kloni.xml shared_prefs/kloni.xml'"; }
shot() { sleep "$2"; adb exec-out screencap -p > "$OUT/$1.png"; echo "capture $1 $(stat -c %s "$OUT/$1.png")"; }
go() { adb shell am force-stop $PKG; adb shell am start -n $PKG/.MainActivity "$@" >/dev/null; }
# toucher un element par son TEXTE (arbre uiautomator : Compose expose les textes) : coordonnees justes sur toutes les tailles d'ecran
tapText() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  local b; b=$(adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep -F 'text="' | grep -F "$1" | head -1 | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  [ -n "$b" ] || { echo "pas trouve : $1"; return 1; }
  set -- $b; adb shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 ))
}
swipeRight() { local s; s=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1); local W=${s%x*} H=${s#*x}; adb shell input swipe $((W / 5)) $((H / 2)) $((W * 85 / 100)) $((H / 2)) 250; }
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null
adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0
for size in "f21 480x640 240" "phone 1080x2340 440"; do
  set -- $size; name=$1; adb shell wm size $2; adb shell wm density $3
  for mode in no yes; do
    adb shell cmd uimode night $mode; t=$([ $mode = yes ] && echo sombre || echo clair)
    adb shell pm clear $PKG >/dev/null; prefs
    go --ez sessions true; shot "${name}_${t}_1_sessions" 6
    # audit 25/11 : le jeton pose EN CLAIR ci-dessus (ancienne version) doit etre passe dans le coffre de cles Android des la 1re lecture
    adb shell "run-as $PKG cat shared_prefs/kloni.xml" > /tmp/kloni-apres.xml 2>/dev/null
    echo "jeton ${name}_${t} : chiffre=$(grep -c 'name="token.enc"' /tmp/kloni-apres.xml) en_clair=$(grep -c 'name="token"' /tmp/kloni-apres.xml)" | tee -a "$OUT/jeton.txt"
    go --es open s1; shot "${name}_${t}_2_conversation" 6
    go --es open s1 --ez info true; shot "${name}_${t}_3_infos" 5
    go --ez settings true; shot "${name}_${t}_4_reglages" 4
    go --ez superchrome true; shot "${name}_${t}_5_superchrome" 7
    go --ez tasks true; shot "${name}_${t}_11_taches" 5
    adb shell input tap $(( $(adb shell wm size | grep -o "[0-9]*x[0-9]*" | tail -1 | cut -dx -f1) * 93 / 100 )) $(( $(adb shell wm density | grep -o "[0-9]*" | tail -1) * 40 / 160 + $(adb shell wm density | grep -o "[0-9]*" | tail -1) * 24 / 160 )); shot "${name}_${t}_12_tache_nouvelle" 3; adb shell input keyevent KEYCODE_BACK
    # 22/11 : mails (liste, labels, fil, choix IA), fiche d'un compte, vue Agents
    go --ez sessions true; sleep 5; swipeRight; shot "${name}_${t}_6_mails" 4
    tapText "traiting" && shot "${name}_${t}_6b_labels" 2; adb shell input keyevent KEYCODE_BACK
    tapText "Facture de novembre" && shot "${name}_${t}_7_mail_fil" 4
    tapText "Lancer l" && shot "${name}_${t}_8_mail_ia" 3
    go --es open s1 --ez info true; sleep 5; s=$(adb shell wm size | grep -o "[0-9]*x[0-9]*" | tail -1); adb shell input swipe $((${s%x*} / 2)) $((${s#*x} * 8 / 10)) $((${s%x*} / 2)) $((${s#*x} * 2 / 10)) 300; sleep 1; tapText "principal" && shot "${name}_${t}_9_compte" 3
    go --es open s1; sleep 6; tapText "Explorer les journaux" && shot "${name}_${t}_10_agent" 2
    adb shell am force-stop $PKG; adb shell pm clear $PKG >/dev/null; go; shot "${name}_${t}_0_connexion" 4
  done
done
adb shell wm size reset; adb shell wm density reset
