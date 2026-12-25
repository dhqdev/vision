#!/bin/bash
# Confere que o instalador montado abre, serve a página dele e fecha quando se pede.
#   apps/testes/abre.sh <programa>
set -euo pipefail
"$1" -versao || true
"$1" -sem-janela -porta 18222 > saida.txt 2>&1 &
pid=$!
for _ in $(seq 1 40); do grep -q "127.0.0.1:18222" saida.txt && break; sleep 0.5; done
url="$(tr -d '\r' < saida.txt | grep -o 'http://127.0.0.1:18222/?t=[0-9a-f]*' | head -1)"
[ -n "$url" ] || { cat saida.txt; exit 1; }
senha="${url##*=}"
# Num arquivo: o grep que acha logo fecha a ponta dele, e o curl que ainda escrevia saía com erro.
curl -fsS "$url" > pagina.txt
grep -q "Vision na TV" pagina.txt
# Sem a senha, ninguém entra.
[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18222/)" = 403 ]
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -d '{}' http://127.0.0.1:18222/procurar)" = 403 ]
(curl -sN -m 3 "http://127.0.0.1:18222/estado?t=$senha" || true) | head -1 | tee estado.txt
grep -q '"fase":"lista"' estado.txt
curl -fsS -X POST -H "X-Vision: $senha" -d '{}' http://127.0.0.1:18222/sair
for _ in $(seq 1 20); do kill -0 $pid 2>/dev/null || { echo "abriu e fechou"; exit 0; }; sleep 0.5; done
echo "não fechou"; kill $pid; exit 1
