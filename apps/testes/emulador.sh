#!/bin/bash
# O caminho inteiro num Android TV (emulador): o instalador manda o APK, a TV abre o Vision
# deste commit, entra na conta pelo código (lido do QR na tela) e navega pelo controle.
# As fotos de cada passo ficam em /tmp/fotos. Chamado por .github/workflows/apps-tv.yml, com
# /tmp/vision (o servidor), frontend/dist (o site) e /tmp/apk (o APK, que abre 127.0.0.1:18100).
set -uo pipefail
cd "$(dirname "$0")/../.."
F=/tmp/fotos; mkdir -p "$F"; touch "$F/comecou"
falhou=0
adb() { timeout 45 "$(type -P adb)" "$@"; }        # um comando preso não prende o teste
erro() { echo "::error::$*"; falhou=1; }
foto() {
  adb exec-out screencap -p > "$F/$1.png"; echo "foto $1"
  [ -s "$F/$1.png" ] || estaVivo "$1"
}
# O emulador morreu no meio? Os passos seguintes não testariam nada: para aqui, como falha.
estaVivo() {
  for _ in 1 2 3; do sleep 3; adb shell true > /dev/null 2>&1 && return; done
  erro "o emulador morreu antes da foto $1"; kill "$servidor"; exit 1
}
tecla() { for k in "$@"; do adb shell input keyevent "$k"; sleep 0.7; done; }
APP=com.tekvosoft.vision.tv
# O app saiu da frente sem ninguém pedir? Diz quem tirou, e volta para o teste seguir.
naFrente() {
  adb shell dumpsys activity activities 2>/dev/null | grep -E "mResumedActivity|topResumedActivity|mFocusedActivity" | grep -q $APP && return
  echo "::warning::o Vision saiu da frente"; adb logcat -d 2>/dev/null | grep -E "$APP|lowmemorykiller|lmkd|Force stopping" | tail -25 | cut -c1-260
  adb shell dumpsys activity exit-info $APP 2>/dev/null | head -40        # o motivo, no Android 11 ou mais novo
  adb logcat -b crash -d 2>/dev/null | tail -45 | cut -c1-200
  adb shell am start -n $APP/.MainActivity > /dev/null; sleep 12
}
CIMA=19 BAIXO=20 ESQ=21 DIR=22 OK=23 VOLTAR=4

python3 -m pip install --quiet --break-system-packages opencv-python-headless 2>/dev/null || python3 -m pip install --quiet opencv-python-headless
pkill -x vision; sleep 1   # sobra da primeira tentativa
VISION_ADDR=127.0.0.1:18100 VISION_WEB_DIR="$PWD/frontend/dist" VISION_DATA_DIR=/tmp/dados VISION_AUTO_UPDATE=false \
  VISION_TORRENT_ENABLED=false VISION_ALLOW_LOOPBACK=true VISION_SUPERADMIN_EMAIL=tv@example.com VISION_SUPERADMIN_PASSWORD=Emulador-12345 \
  /tmp/vision > "$F/servidor.txt" 2>&1 &
servidor=$!
for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:18100/healthz >/dev/null 2>&1 && break; sleep 1; done

adb devices; adb shell getprop ro.build.version.release; adb shell dumpsys package com.google.android.webview com.android.webview | grep -m1 versionName
# O instalador fala direto com a porta da TV; só cabe um de cada vez.
adb kill-server; sleep 2
(cd apps/instalador && VISION_EMULADOR=127.0.0.1:5555 VISION_APK=/tmp/apk/VisionTV.apk go test -count=1 -timeout 5m -v -run NoEmulador ./motor) | tee "$F/instalador.txt"
[ "${PIPESTATUS[0]}" = 0 ] || erro "o instalador não conseguiu instalar"
adb start-server > /dev/null 2>&1; adb wait-for-device; adb logcat -c 2>/dev/null

sleep 4; foto 01-sem-internet                     # o servidor ainda não está ao alcance da TV
adb reverse tcp:18100 tcp:18100
sleep 22; naFrente; foto 02-codigo                          # o app tenta de novo sozinho
codigo=""
for _ in $(seq 1 8); do
  adb exec-out screencap -p > /tmp/qr.png
  codigo="$(python3 -c "
import cv2,re
t=cv2.QRCodeDetector().detectAndDecode(cv2.imread('/tmp/qr.png'))[0]
m=re.search(r'codigo=([A-Z0-9]{6})',t); print(m.group(1) if m else '')")"
  [ -n "$codigo" ] && break; sleep 4
done
if [ -n "$codigo" ]; then
  echo "código na TV: $codigo"
  api() { curl -fsS -H 'Content-Type: application/json' "$@"; }
  ficha="$(api -d '{"email":"tv@example.com","password":"Emulador-12345"}' http://127.0.0.1:18100/api/auth/login | python3 -c 'import json,sys; print(json.load(sys.stdin)["accessToken"])')"
  api -H "Authorization: Bearer $ficha" "http://127.0.0.1:18100/api/auth/tv/$codigo"; echo
  api -H "Authorization: Bearer $ficha" -d '{"allow":true}' "http://127.0.0.1:18100/api/auth/tv/$codigo"
else
  erro "não li o QR code na tela da TV"
fi
sleep 14; foto 03-entrou
tecla $OK; sleep 6; foto 04-inicio
tecla $BAIXO $BAIXO $DIR; sleep 2; foto 05-fileira
tecla $OK; sleep 6; foto 06-streaming
tecla $BAIXO $OK; sleep 9; foto 07-ficha
tecla $OK; sleep 25; foto 08-filme                 # vídeo de verdade, no navegador da TV
tecla $OK; sleep 3; foto 09-controles
tecla $VOLTAR; sleep 1; tecla $VOLTAR; sleep 3; foto 10-saiu-do-filme
# Fecha de vez e abre de novo: tem de voltar com a conta.
adb shell am force-stop $APP; sleep 1; adb shell am start -n $APP/.MainActivity > /dev/null; sleep 13; foto 11-abriu-de-novo
tecla $OK; sleep 5
tecla $ESQ $ESQ $ESQ; sleep 1; foto 12-menu
tecla $BAIXO $BAIXO $BAIXO $BAIXO $OK; sleep 9; foto 13-canais
tecla $OK; sleep 20; foto 14-canal
tecla $VOLTAR; sleep 3; foto 15-lista-no-canal
tecla $VOLTAR $VOLTAR $VOLTAR $VOLTAR; sleep 2; foto 16-saiu

adb logcat -d > "$F/logcat.txt" 2>/dev/null
adb shell dumpsys activity activities > "$F/atividades.txt" 2>/dev/null
grep -E "VisionTV|AndroidRuntime|CONSOLE|Fatal signal" "$F/logcat.txt" | tail -40 | cut -c1-260
grep "\[player\]" "$F/logcat.txt" | head -20 | cut -c1-330
grep "certificado" "$F/logcat.txt" | sort | uniq -c | head -20      # capas de quem o Android antigo não conhece
n="$(grep -c "\[player\] o vídeo não abriu" "$F/logcat.txt")"; [ "$n" -gt 0 ] && echo "::warning::o player desistiu de $n fonte(s) neste passeio"
if grep -A3 "FATAL EXCEPTION" "$F/logcat.txt" | grep -q "$APP"; then erro "o app fechou sozinho"; fi
if grep -q "Uncaught" "$F/logcat.txt"; then erro "erro de JavaScript na TV"; fi
grep -E "/api/stream/|/api/streams/report" "$F/servidor.txt" | sed -E 's/([?&](u|h|sig|src|token)=)[^& "]*/\1…/g' | cut -c1-240 | tail -60      # o que cada fonte respondeu
kill $servidor
exit $falhou
