#!/bin/bash
#
# Monta o VisionTV.apk (Android TV, Google TV, Fire TV e TV Box; Android 5 ou mais novo).
#
#   apps/android/montar.sh [pasta-de-saida]        (padrão: apps/saida)
#
# Usa as ferramentas do Android SDK direto (aapt2, javac, d8, apksigner): o app não tem
# nenhuma biblioteca, então não precisa do Gradle. O SDK já vem nas máquinas do GitHub
# (ANDROID_HOME); no Ubuntu servem também os pacotes aapt2, dalvik-exchange, zipalign,
# apksigner e android-sdk-platform-23.
#
# VISION_URL   o endereço que o app abre (padrão: https://vision.tekvosoft.com)
# Assinatura   VISION_APK_CHAVE_B64 (um .jks em base64, alias "vision") e VISION_APK_SENHA.
#              Sem eles o app sai com uma chave feita na hora: instala igual, e o instalador
#              do notebook troca a versão antiga pela nova.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
SAIDA="${1:-$AQUI/../saida}"; mkdir -p "$SAIDA"; SAIDA="$(cd "$SAIDA" && pwd)"
URL="${VISION_URL:-https://vision.tekvosoft.com}"; URL="${URL%/}/"
case "$URL" in https://*|http://*) ;; *) echo "VISION_URL precisa começar com https://" >&2; exit 1 ;; esac
CODIGO="$(sed -n 1p "$AQUI/VERSAO")"; NOME="$(sed -n 2p "$AQUI/VERSAO")"

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/lib/android-sdk}}"
FERRAMENTAS="$(ls -d "$SDK"/build-tools/* 2>/dev/null | grep -v -- '-rc' | sort -V | tail -1 || true)"
achar() { if [ -x "$FERRAMENTAS/$1" ]; then echo "$FERRAMENTAS/$1"; else command -v "$1" || true; fi; }
AAPT2="$(achar aapt2)"; ZIPALIGN="$(achar zipalign)"; APKSIGNER="$(achar apksigner)"; D8="$(achar d8)"
JAR="${ANDROID_JAR:-$(ls "$SDK"/platforms/android-[0-9][0-9]/android.jar | sort -V | tail -1)}"
for f in AAPT2 ZIPALIGN APKSIGNER JAR; do [ -n "${!f}" ] || { echo "Falta $f: instale o Android SDK" >&2; exit 1; }; done

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/res/values" "$T/gen" "$T/classes"
printf '<?xml version="1.0" encoding="utf-8"?>\n<resources><string name="servidor" translatable="false">%s</string></resources>\n' "$URL" > "$T/res/values/servidor.xml"

"$AAPT2" compile --dir "$AQUI/res" -o "$T/res1.zip"
"$AAPT2" compile --dir "$T/res" -o "$T/res2.zip"
"$AAPT2" link -o "$T/base.apk" --manifest "$AQUI/AndroidManifest.xml" -I "${JAR##*:}" --java "$T/gen" \
  --min-sdk-version 21 --target-sdk-version 34 --version-code "$CODIGO" --version-name "$NOME" "$T/res1.zip" "$T/res2.zip"
find "$AQUI/src" "$T/gen" -name '*.java' > "$T/fontes"
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$JAR" -d "$T/classes" @"$T/fontes" 2>&1 | grep -v "warning:\|^Note\|^Picked\|warnings$" || true
find "$T/classes" -name '*.class' > "$T/feitas"; [ -s "$T/feitas" ]
if [ -n "$D8" ]; then
  # shellcheck disable=SC2046
  "$D8" --release --min-api 21 --lib "${JAR##*:}" --output "$T" $(cat "$T/feitas")
else
  dalvik-exchange --dex --output="$T/classes.dex" "$T/classes"
fi
(cd "$T" && zip -q base.apk classes.dex)
"$ZIPALIGN" -f 4 "$T/base.apk" "$T/alinhado.apk"

if [ -n "${VISION_APK_CHAVE_B64:-}" ] && [ -n "${VISION_APK_SENHA:-}" ]; then
  printf '%s' "$VISION_APK_CHAVE_B64" | base64 -d > "$T/chave.jks"
else
  echo "    (sem VISION_APK_CHAVE_B64: assinando com uma chave feita agora)"
  VISION_APK_SENHA="$(head -c 24 /dev/urandom | base64 | tr -d '/+=')"
  keytool -genkeypair -keystore "$T/chave.jks" -alias vision -keyalg RSA -keysize 2048 -validity 20000 \
    -storepass "$VISION_APK_SENHA" -keypass "$VISION_APK_SENHA" -dname "CN=Vision TV, C=BR" >/dev/null 2>&1
fi
export VISION_APK_SENHA
"$APKSIGNER" sign --ks "$T/chave.jks" --ks-key-alias vision --ks-pass env:VISION_APK_SENHA --key-pass env:VISION_APK_SENHA \
  --min-sdk-version 21 --out "$SAIDA/VisionTV.apk" "$T/alinhado.apk"
rm -f "$SAIDA/VisionTV.apk.idsig"
"$APKSIGNER" verify --min-sdk-version 21 "$SAIDA/VisionTV.apk"
echo "==> $SAIDA/VisionTV.apk ($(du -k "$SAIDA/VisionTV.apk" | cut -f1) KB, versão $NOME, $URL)"
