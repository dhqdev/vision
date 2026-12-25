#!/bin/bash
#
# Monta o VisionTV-LG.ipk (LG webOS): o app (app/) e o serviço da ponte (servico/), que leva
# o Vision às TVs que não reconhecem mais os certificados da internet.
#
#   apps/webos/montar.sh [pasta-de-saida]          (padrão: apps/saida)
#
# VISION_URL     o endereço que o app abre (padrão: https://vision.tekvosoft.com)
# VISION_RAIZES  um .pem a mais para a ponte aceitar (só nos testes)
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
SAIDA="${1:-$AQUI/../saida}"; mkdir -p "$SAIDA"; SAIDA="$(cd "$SAIDA" && pwd)"
URL="${VISION_URL:-https://vision.tekvosoft.com}"; URL="${URL%/}"
ID=com.tekvosoft.vision
VERSAO="$(cat "$AQUI/VERSAO")"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
D="$T/data/usr/palm/applications/$ID"; P="$T/data/usr/palm/packages/$ID"; S="$T/data/usr/palm/services/$ID.service"
mkdir -p "$D" "$P" "$S" "$T/control"

sed "s/%VERSAO%/$VERSAO/" "$AQUI/app/appinfo.json" > "$D/appinfo.json"
sed "s#%SITE%#$URL#; s/%VERSAO%/$VERSAO/" "$AQUI/app/index.html" > "$D/index.html"
cp "$AQUI"/app/{icon,largeIcon,splash}.png "$D/"

cp "$AQUI"/servico/{services.json,package.json,servico.js,ponte.js} "$S/"
printf '{"site":"%s","versao":"%s"}\n' "$URL" "$VERSAO" > "$S/config.json"
# As autoridades de certificado de hoje: a mesma lista do app Android.
cat "$AQUI/../android/res/raw/raizes.pem" ${VISION_RAIZES:+"$VISION_RAIZES"} > "$S/raizes.pem"

# Daqui para baixo, o mesmo formato, campo a campo, do ares-package da LG: é o que o instalador
# das TVs espera. O aviso dela sobre "requiredACG" fica de fora de propósito: só as TVs de 2026
# conhecem esse campo, e declarar é o que faz a TV começar a barrar pedidos do app.
printf '{\n  "id": "%s",\n  "version": "%s",\n  "app": "%s",\n  "services": [\n    "%s.service"\n  ]\n}\n' "$ID" "$VERSAO" "$ID" "$ID" > "$P/packageinfo.json"
cat > "$T/control/control" <<CONTROLE
Package: $ID
Version: $VERSAO
Section: misc
Priority: optional
Architecture: all
Installed-Size: $(find "$T/data" -type f -exec cat {} + | wc -c | tr -d ' ')
Maintainer: Vision
Description: Vision
webOS-Package-Format-Version: 2
webOS-Packager-Version: x.y.x
CONTROLE
printf '2.0\n' > "$T/debian-binary"
# Datas, donos e permissões fixos: o mesmo código dá sempre o mesmo pacote.
QUANDO=1700000000
empacotar() { tar --format=ustar --sort=name --mtime=@$QUANDO --owner=0 --group=0 --numeric-owner --mode='u=rwX,go=rX' -C "$T/$1" -cf - "$2" | gzip -n > "$T/$1.tar.gz"; }
empacotar control control
empacotar data usr
# O arquivo .ipk é um "ar" de três partes. O comando ar põe uma barra no fim dos nomes; o da LG, não.
parte() {
  local n; n="$(wc -c < "$T/$1" | tr -d ' ')"
  printf '%-16s%-12s%-6s%-6s%-8s%-10s`\n' "$1" $QUANDO 0 0 100644 "$n"
  cat "$T/$1"
  if [ $((n % 2)) = 1 ]; then echo; fi
}
{ printf '!<arch>\n'; parte debian-binary; parte control.tar.gz; parte data.tar.gz; } > "$SAIDA/VisionTV-LG.ipk"
echo "==> $SAIDA/VisionTV-LG.ipk ($(du -k "$SAIDA/VisionTV-LG.ipk" | cut -f1) KB, versão $VERSAO, $URL)"
