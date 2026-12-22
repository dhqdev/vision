#!/bin/bash
#
# Monta o Vision-na-TV-Mac.zip. Só roda num Mac (usa lipo, iconutil e codesign).
#
#   apps/instalador/mac/montar.sh [versao] [pasta-de-saida]
#
# Antes, apps/instalador/pacotes/ precisa ter os apps da TV (apps/montar.sh põe lá).
# A assinatura é "ad hoc" (sem conta paga da Apple): na primeira vez o Mac pede para
# liberar em Ajustes do Sistema › Privacidade e Segurança. A página do Vision explica.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSAO="${1:-0.0.0}"; SAIDA="${2:-../saida}"; mkdir -p "$SAIDA"; SAIDA="$(cd "$SAIDA" && pwd)"
URL="${VISION_URL:-https://vision.tekvosoft.com}"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
APP="$T/Vision na TV.app/Contents"; mkdir -p "$APP/MacOS" "$APP/Resources" "$T/i.iconset"
for a in amd64 arm64; do
  CGO_ENABLED=0 GOOS=darwin GOARCH=$a go build -trimpath -ldflags "-s -w -X main.versao=$VERSAO -X main.site=${URL%/}" -o "$T/$a" .
done
lipo -create -output "$APP/MacOS/vision-na-tv" "$T/amd64" "$T/arm64"
for n in 16 32 128 256; do
  sips -z $n $n mac/icone.png --out "$T/i.iconset/icon_${n}x$n.png" >/dev/null
  sips -z $((n * 2)) $((n * 2)) mac/icone.png --out "$T/i.iconset/icon_${n}x$n@2x.png" >/dev/null
done
iconutil -c icns -o "$APP/Resources/icone.icns" "$T/i.iconset"
cat > "$APP/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.tekvosoft.vision.instalador</string>
  <key>CFBundleName</key><string>Vision na TV</string>
  <key>CFBundleDisplayName</key><string>Vision na TV</string>
  <key>CFBundleExecutable</key><string>vision-na-tv</string>
  <key>CFBundleIconFile</key><string>icone</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSAO</string>
  <key>CFBundleVersion</key><string>$VERSAO</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSLocalNetworkUsageDescription</key><string>Para achar a sua TV no Wi-Fi e mandar o Vision para ela.</string>
  <key>NSBonjourServices</key><array><string>_androidtvremote2._tcp</string><string>_googlecast._tcp</string><string>_adb-tls-connect._tcp</string><string>_adb-tls-pairing._tcp</string><string>_airplay._tcp</string></array>
</dict></plist>
PLIST
codesign --force --deep --sign - "$T/Vision na TV.app"
codesign --verify --deep --strict "$T/Vision na TV.app"
rm -f "$SAIDA/Vision-na-TV-Mac.zip"
ditto -c -k --keepParent "$T/Vision na TV.app" "$SAIDA/Vision-na-TV-Mac.zip"
echo "==> $SAIDA/Vision-na-TV-Mac.zip"
