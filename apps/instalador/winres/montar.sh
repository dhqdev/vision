#!/bin/bash
# Gera o rsrc_windows_amd64.syso: ícone, nome e versão que o Windows mostra no programa.
set -euo pipefail
cd "$(dirname "$0")/.."
NUM="$(printf '%s' "${1:-0.0.0}" | grep -oE '^[0-9]+\.[0-9]+\.[0-9]+' || echo 0.0.0).0"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
cp winres/icone.png "$T/icone.png"
python3 - "$T/winres.json" "$NUM" <<'PY'
import json, sys
arq, num = sys.argv[1:]
json.dump({
  "RT_GROUP_ICON": {"APP": {"0000": "icone.png"}},
  # asInvoker: não pede administrador (sem isto, o Windows desconfia do nome e pede).
  "RT_MANIFEST": {"#1": {"0409": {
    "identity": {"name": "Tekvosoft.VisionNaTV", "version": num}, "description": "Vision na TV",
    "minimum-os": "win10", "execution-level": "as invoker", "dpi-awareness": "per monitor v2", "long-path-aware": True, "use-common-controls-v6": True}}},
  "RT_VERSION": {"#1": {"0000": {
    "fixed": {"file_version": num, "product_version": num},
    "info": {"0416": {"ProductName": "Vision na TV", "FileDescription": "Vision na TV", "CompanyName": "Vision", "ProductVersion": num, "FileVersion": num, "OriginalFilename": "Vision-na-TV-Windows.exe", "LegalCopyright": ""}}}}},
}, open(arq, "w"))
PY
unset GOOS GOARCH
go run github.com/tc-hib/go-winres@v0.3.3 make --in "$T/winres.json" --out rsrc --arch amd64
