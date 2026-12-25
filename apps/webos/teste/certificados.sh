#!/bin/bash
# Certificados de mentira para os testes: uma raiz, uma intermediária e dois sites, outra raiz, que ninguém conhece,
# e um site cujo certificado só vale daqui a anos (é como a TV com a data atrasada vê qualquer site).
#   teste/certificados.sh <pasta>
set -euo pipefail
mkdir -p "$1"; cd "$1"
raiz() { openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 -subj "/O=Teste/CN=$2" -keyout "$1.key" -out "$1.pem" 2>/dev/null; }
raiz raiz "Raiz de teste"; raiz outra-raiz "Outra raiz"
openssl req -newkey rsa:2048 -nodes -subj "/O=Teste/CN=Intermediaria" -keyout meio.key -out meio.csr 2>/dev/null
openssl x509 -req -in meio.csr -CA raiz.pem -CAkey raiz.key -CAcreateserial -days 3650 -sha256 -out meio.pem -extfile <(printf 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n') 2>/dev/null
folha() {
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$2" -keyout "$1.key" -out "$1.csr" 2>/dev/null
  openssl x509 -req -in "$1.csr" -CA meio.pem -CAkey meio.key -CAcreateserial -days 800 -sha256 -out "$1-so.pem" -extfile <(printf 'subjectAltName=DNS:%s,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' "$2") 2>/dev/null
  cat "$1-so.pem" meio.pem > "$1.pem"
}
folha site vision.teste; folha outro outro.teste
openssl req -newkey rsa:2048 -nodes -subj "/CN=futuro.teste" -keyout futuro.key -out futuro.csr 2>/dev/null
: > base.txt; echo 01 > base.srl
printf '%s\n' '[ca]' 'default_ca=c' '[c]' 'database=base.txt' 'serial=base.srl' 'new_certs_dir=.' 'policy=p' 'x509_extensions=e' \
  '[p]' 'commonName=supplied' '[e]' 'subjectAltName=DNS:futuro.teste' 'extendedKeyUsage=serverAuth' > base.cnf
openssl ca -batch -notext -md sha256 -config base.cnf -cert raiz.pem -keyfile raiz.key -startdate 20400101000000Z -enddate 20410101000000Z -in futuro.csr -out futuro.pem 2>/dev/null
