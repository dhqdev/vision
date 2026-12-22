#!/bin/bash
#
# Monta os apps do Vision que o site serve em /apps/ e que vão na release:
#
#   VisionTV.apk                     Android TV, Google TV, Fire TV e TV Box
#   VisionTV-LG.ipk                  LG (webOS), pelo modo desenvolvedor
#   Vision-na-TV-Windows.exe         o instalador: acha a TV e manda o app para ela
#   Vision-na-TV-Linux
#   Vision-na-TV-Mac.zip             (montado à parte, num Mac: apps/instalador/mac/montar.sh)
#   apps.json                        o que há em cada um (o instalador confere por aqui)
#
#   apps/montar.sh [versao]
#
# Precisa do Android SDK (veja apps/android/montar.sh) e do Go. VISION_URL troca o endereço.
set -euo pipefail
cd "$(dirname "$0")"
VERSAO="${1:-dev}"
URL="${VISION_URL:-https://vision.tekvosoft.com}"; URL="${URL%/}"
export VISION_URL="$URL"
mkdir -p saida
bash android/montar.sh saida
bash webos/montar.sh saida

soma() { sha256sum "$1" | cut -d' ' -f1; }
lg="$(cat webos/VERSAO)"; IFS=. read -r a b c <<<"$lg"
cat > saida/apps.json <<FICHA
{
  "apk": {"codigo": $(sed -n 1p android/VERSAO), "versao": "$(sed -n 2p android/VERSAO)", "sha256": "$(soma saida/VisionTV.apk)"},
  "ipk": {"codigo": $((a * 10000 + b * 100 + c)), "versao": "$lg", "sha256": "$(soma saida/VisionTV-LG.ipk)"}
}
FICHA

# Os apps da TV vão dentro do instalador: ele funciona mesmo que o site esteja fora do ar.
cp saida/VisionTV.apk saida/VisionTV-LG.ipk saida/apps.json instalador/pacotes/
cd instalador
export CGO_ENABLED=0
X="-s -w -X main.versao=$VERSAO -X main.site=$URL"
bash winres/montar.sh "$VERSAO"
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "$X -H windowsgui" -o ../saida/Vision-na-TV-Windows.exe .
GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "$X" -o ../saida/Vision-na-TV-Linux .
cd ..
ls -la saida
