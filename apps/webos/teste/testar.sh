#!/bin/bash
# O app da LG numa TV de mentira (tv.mjs), com o navegador e o Node da época:
#
#   teste/testar.sh 2014|2018|2020 <servidor do Vision> <pasta do site montado> <pasta das fotos>
#
#   2014   webOS 1 e 2 (TVs de 2014 e 2015): o WebKit do PhantomJS e o Node 0.10
#   2018   webOS 3 e 4 (TVs de 2016 a 2019): o Chrome 53 e o Node 0.12
#   2020   webOS 5 em diante: o Chrome de hoje e o Node 8. O site abre direto, sem a ponte
#
# Sai com 77 quando não conseguiu o navegador: nada foi testado. O que baixa fica em MOTORES.
# WEBKIT ou CHROME já prontos (veja tv.mjs) dispensam o download do navegador.
set -euo pipefail
QUAL="$1" SERVIDOR="$(realpath "$2")" SITE="$(realpath "$3")"
mkdir -p "$4"; FOTOS="$(realpath "$4")"
M="${MOTORES:-${XDG_CACHE_HOME:-$HOME/.cache}/vision-lg}"; mkdir -p "$M"
cd "$(dirname "$0")"
export PASTA_TV="${PASTA_TV:-/tmp/tv-lg}"
T="$(mktemp -d)"; TELA=""
trap 'rm -rf "$T"; [ -z "$TELA" ] || kill "$TELA" 2> /dev/null || true' EXIT
sem() { echo "sem $1: nada foi testado"; exit 77; }

baixar() { # <arquivo> <endereço> <sha256>
  [ -f "$M/$1" ] || { curl -fsSL --retry 4 --retry-all-errors --max-time 300 -o "$M/$1.parte" "$2" && mv "$M/$1.parte" "$M/$1"; } || return 1
  echo "$3  $M/$1" | sha256sum -c --quiet || { rm -f "$M/$1"; return 1; }
}
node_da_tv() { # <versão> <sha256>: o pacote do npm traz o arquivo original do nodejs.org
  local d="node-v$1-linux-x64"
  [ -x "$M/$d/bin/node" ] && return
  baixar "node-$1.tgz" "https://registry.npmjs.org/node-linux-x64/-/node-linux-x64-$1.tgz" "$2" || return 1
  mkdir -p "$M/$d/bin"
  case "$1" in
    0.*) tar xzOf "$M/node-$1.tgz" "package/$d.tar.gz" | tar xz -C "$M" "$d/bin/node" ;;
    *) tar xzf "$M/node-$1.tgz" -C "$M/$d" --strip-components=1 package/bin/node ;;
  esac
}
filme() { [ -n "${FILME:-}" ] || command -v ffmpeg > /dev/null || sem "o ffmpeg, que faz o filme do teste"; }

case "$QUAL" in
  2014)
    NODE=0.10.25
    node_da_tv $NODE 145ef788cd931ecfd9d1fd4320865541cc2f5bd2d49c73d04c7f44f52545ee89 || sem "o Node $NODE"
    if [ -z "${WEBKIT:-}" ]; then
      f=phantomjs-binary-2.1.3
      baixar $f.tar.gz https://files.pythonhosted.org/packages/6e/56/c90c7a6f244b62da860a09e275c92631bfe55fbb048717689d8cf77bc673/$f.tar.gz \
        6814d93f6fb4428f964ada42edfca7a3f38e2c8e7dbe69ea10a2c2a8ad3b494c || sem "o navegador de 2014"
      tar xzOf "$M/$f.tar.gz" $f/phantomjs_bin/bin/linux/phantomjs > "$M/phantomjs"
      chmod +x "$M/phantomjs"
      export WEBKIT="$M/phantomjs"
    fi ;;
  2018)
    NODE=0.12.2
    node_da_tv $NODE db9ac4f601a45de8cb9cadcd7013e644d82b5de04e98e05dfe3b2c90d9ad3d24 || sem "o Node $NODE"
    filme
    if [ -z "${DISPLAY:-}" ]; then
      command -v Xvfb > /dev/null || sem "o Xvfb"
      export DISPLAY=:97
      Xvfb $DISPLAY -screen 0 1920x1080x24 -nolisten tcp -ac > /dev/null 2>&1 & TELA=$!
      sleep 2
    fi
    if [ -z "${CHROME:-}" ]; then
      IMAGEM=selenium/standalone-chrome:2.53.1@sha256:5dce4037af88a694b10e92de8deaee1f884d379fc5282bb90ac7f2386bcec1f1
      for n in 1 2 3; do docker pull -q "$IMAGEM" && break; [ $n = 3 ] && sem "o navegador de 2016"; sleep 10; done
      mkdir -p "$PASTA_TV"
      export CHROME="docker run --rm --init --net=host --ipc=host --user=$(id -u):$(id -g) -e HOME=/tmp -e DISPLAY=$DISPLAY -v /tmp/.X11-unix:/tmp/.X11-unix -v $PASTA_TV:$PASTA_TV --entrypoint=/opt/google/chrome/chrome $IMAGEM"
    fi ;;
  2020)
    NODE=8.12.0
    node_da_tv $NODE 3bad57dc71b39f7f388bc2564abda0739e2179d0602b3898d5776e9712c22dbf || sem "o Node $NODE"
    filme
    CHROME="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)}"
    [ -n "$CHROME" ] || sem "o Chrome"
    export DIRETO=1 CHROME="$CHROME --headless=new --hide-scrollbars --ignore-certificate-errors" ;;
  *) echo "use 2014, 2018 ou 2020"; exit 2 ;;
esac

export NODE_TV="$M/node-v$NODE-linux-x64/bin/node"
bash certificados.sh "$T/cert"
"$NODE_TV" ponte.js "$T/cert"
node ponte.js "$T/cert"
node tv.mjs "$SERVIDOR" "$SITE" "$FOTOS"
