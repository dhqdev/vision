#!/bin/bash
#
# Monta o VisionTV-LG.ipk (LG webOS 3 ou mais novo).
#
#   apps/webos/montar.sh [pasta-de-saida]          (padrão: apps/saida)
#
# VISION_URL   o endereço que o app abre (padrão: https://vision.tekvosoft.com)
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
SAIDA="${1:-$AQUI/../saida}"; mkdir -p "$SAIDA"; SAIDA="$(cd "$SAIDA" && pwd)"
URL="${VISION_URL:-https://vision.tekvosoft.com}"; URL="${URL%/}"
ID=com.tekvosoft.vision
VERSAO="$(cat "$AQUI/VERSAO")"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
D="$T/data/usr/palm/applications/$ID"; P="$T/data/usr/palm/packages/$ID"
mkdir -p "$D" "$P" "$T/control"
sed "s/%VERSAO%/$VERSAO/" "$AQUI/appinfo.json" > "$D/appinfo.json"
sed "s#%SITE%#$URL#" "$AQUI/index.html" > "$D/index.html"
cp "$AQUI"/{icon,largeIcon,splash}.png "$D/"
printf '{"app":"%s","id":"%s","loc_name":"Vision","vendor":"Vision","version":"%s"}\n' "$ID" "$ID" "$VERSAO" > "$P/packageinfo.json"
cat > "$T/control/control" <<CONTROLE
Package: $ID
Version: $VERSAO
Section: misc
Priority: optional
Architecture: all
Installed-Size: $(du -sk "$T/data" | cut -f1)
Maintainer: Vision
Description: Vision
webOS-Package-Format-Version: 2
webOS-Packager-Version: x.y.x
CONTROLE
printf '2.0\n' > "$T/debian-binary"
# Datas e donos fixos: o mesmo código dá sempre o mesmo pacote.
empacotar() { tar --sort=name --mtime=@1700000000 --owner=0 --group=0 --numeric-owner -C "$T/$1" -cf - "$2" | gzip -n > "$T/$1.tar.gz"; }
empacotar control ./control
empacotar data ./usr
rm -f "$SAIDA/VisionTV-LG.ipk"
(cd "$T" && ar rcD "$SAIDA/VisionTV-LG.ipk" debian-binary control.tar.gz data.tar.gz)
echo "==> $SAIDA/VisionTV-LG.ipk ($(du -k "$SAIDA/VisionTV-LG.ipk" | cut -f1) KB, versão $VERSAO, $URL)"
