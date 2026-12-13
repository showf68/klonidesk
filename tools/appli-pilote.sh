#!/usr/bin/env bash
# Pilotage de l'appli Android a distance (12/12/2026, src/54-pilotage-appli.js + RemoteCtl.kt).
# L'utilisateur doit l'avoir autorise (Accueil > Pilotage à distance, ou « ask » = demande par notification) et l'appli doit etre ouverte.
#   appli-pilote.sh list
#   appli-pilote.sh ask   <appareil> [minutes] [raison]
#   appli-pilote.sh shot  <appareil>                  -> chemin du PNG
#   appli-pilote.sh tap   <appareil> X Y              (pixels de la derniere capture) puis capture
#   appli-pilote.sh swipe <appareil> X Y X2 Y2 [ms]   puis capture
#   appli-pilote.sh back  <appareil>                  puis capture
#   appli-pilote.sh text  <appareil> "texte latin"    puis capture
#   appli-pilote.sh page  <appareil> N                (-1 mails, 0 sessions, 1 discussion, 2 infos, 3 accueil) puis capture
# <appareil> = identifiant ou morceau du nom (ex. Xiaomi, M5S).
set -u
CFG="${KLONI_DATA:-$HOME/.local/share/klonidesk}/server.json"
T=$(node -e "console.log(require('$CFG').token)") || exit 2
PORT=$(node -e "console.log(require('$CFG').port||47999)" 2>/dev/null || echo 47999)
B="http://127.0.0.1:$PORT"
get() { curl -s --max-time 50 -H "X-Kloni-Token: $T" "$B$1"; }
post() { curl -s --max-time 30 -H "X-Kloni-Token: $T" -H "Content-Type: application/json" -d "$2" "$B$1"; }
dev() { get /api/app/remote-list | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const l=JSON.parse(d),q=process.argv[1].toLowerCase();const m=l.filter(x=>x.id===q||x.name.toLowerCase().includes(q)).sort((a,b)=>(b.seen||0)-(a.seen||0));if(!m.length){console.error('appareil introuvable');process.exit(3)}console.log(m[0].id)})" "$1"; }
cmd() { # $1 = appareil, $2 = JSON de l'ordre
  local r id; r=$(post /api/app/remote-cmd "$(node -e "const o=JSON.parse(process.argv[2]);o.dev=process.argv[1];console.log(JSON.stringify(o))" "$1" "$2")")
  id=$(node -e "const o=JSON.parse(process.argv[1]);if(!o.id){console.error(o.error||process.argv[1]);process.exit(4)}console.log(o.id)" "$r") || exit 4
  r=$(get "/api/app/remote-wait?id=$id")
  node -e "const o=JSON.parse(process.argv[1]);if(!o.ok){console.error('ECHEC : '+(o.error||'?'));process.exit(5)}if(o.file)console.log(o.file+'  ('+o.w+'x'+o.h+')');else console.log('ok')" "$r"
}
a="${1:-list}"; shift || true
case "$a" in
  list) get /api/app/remote-list | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{for(const x of JSON.parse(d))console.log((x.pilotage?'PILOTABLE ':'          ')+x.id+'  '+x.name+'  vu '+new Date(x.seen||0).toISOString().slice(0,16)+(x.fcm?'':'  (sans notifications)'))})";;
  ask) D=$(dev "$1") || exit 3; post /api/app/remote-ask "$(node -e "console.log(JSON.stringify({dev:process.argv[1],minutes:Number(process.argv[2]||30),why:process.argv[3]||''}))" "$D" "${2:-30}" "${3:-}")"; echo;;
  shot) D=$(dev "$1") || exit 3; cmd "$D" '{"type":"shot"}';;
  tap) D=$(dev "$1") || exit 3; cmd "$D" "{\"type\":\"tap\",\"x\":$2,\"y\":$3}" >/dev/null && cmd "$D" '{"type":"shot"}';;
  swipe) D=$(dev "$1") || exit 3; cmd "$D" "{\"type\":\"swipe\",\"x\":$2,\"y\":$3,\"x2\":$4,\"y2\":$5,\"ms\":${6:-350}}" >/dev/null && cmd "$D" '{"type":"shot"}';;
  back) D=$(dev "$1") || exit 3; cmd "$D" '{"type":"back"}' >/dev/null && cmd "$D" '{"type":"shot"}';;
  text) D=$(dev "$1") || exit 3; cmd "$D" "$(node -e "console.log(JSON.stringify({type:'text',text:process.argv[1]}))" "$2")" >/dev/null && cmd "$D" '{"type":"shot"}';;
  page) D=$(dev "$1") || exit 3; cmd "$D" "{\"type\":\"page\",\"n\":$2}" >/dev/null && cmd "$D" '{"type":"shot"}';;
  *) sed -n '2,13p' "$0"; exit 1;;
esac
