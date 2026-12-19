#!/usr/bin/env python3
"""Gera backend/internal/addons/community_catalog.json a partir do stremio-addons.net.

Fontes:
  1. stremio-addons.net: todas as categorias do site (anime, live tv, radios,
     movies, tv shows...), cada add-on com a URL do manifest, as estrelas e o
     status das verificações reais do site (up/down, uptime de 24 h, 7 e 30
     dias, tempo de resposta e o resultado da última checagem: manifest,
     catálogo, meta e "stream: N tocáveis de M"). Add-ons adultos (nsfw) ficam
     de fora.
  2. scripts/catalog/extra_addons.json: add-ons encontrados em outros lugares
     (README de repositórios, diretórios), cada um com a origem anotada.

Uso:
    python3 scripts/catalog/build_community_catalog.py

Não precisa de chave. O resultado é embutido no binário; o painel do super
admin mostra esse status e também verifica em produção quem está no ar.
"""

from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "backend/internal/addons/community_catalog.json"
EXTRAS = ROOT / "scripts/catalog/extra_addons.json"
CURATED = ROOT / "backend/internal/addons/registry.go"
SITE = "https://stremio-addons.net"

# etiqueta do site → categoria do Vision
CATEGORY = {
    "anime": "anime",
    "asian drama": "asian-drama",
    "bollywood": "bollywood",
    "debrid support": "debrid",
    "http streams": "http",
    "live tv": "tv",
    "metadata": "metadata",
    "misc": "misc",
    "movies": "movies",
    "music": "music",
    "radios": "radios",
    "subtitles": "subtitles",
    "torrents": "torrent",
    "tracking": "tracking",
    "tv shows": "series",
    "usenet": "usenet",
}

UA = {"User-Agent": "Mozilla/5.0 (Vision catalog builder)"}


def flight(url: str) -> str:
    """Os dados que o Next.js do site manda junto com a página."""
    for tentativa in range(3):
        try:
            req = urllib.request.Request(url, headers=UA)
            html = urllib.request.urlopen(req, timeout=40).read().decode("utf-8", "replace")
            partes = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)</script>', html, re.S)
            return "".join(json.loads('"' + p + '"') for p in partes)
        except Exception:  # noqa: BLE001 - rede instável: tenta de novo
            if tentativa == 2:
                raise
            time.sleep(2 + tentativa * 3)
    return ""


def balanced(s: str, start: int) -> str | None:
    depth = 0
    for i in range(start, len(s)):
        if s[i] == "{":
            depth += 1
        elif s[i] == "}":
            depth -= 1
            if depth == 0:
                return s[start : i + 1]
    return None


def list_category(label: str) -> list[str]:
    slugs: list[str] = []
    for page in range(1, 40):
        q = {"categories": label, "sort": "popular"}
        if page > 1:
            q["page"] = str(page)
        s = flight(f"{SITE}/addons?" + urllib.parse.urlencode(q))
        novos = [x for x in dict.fromkeys(re.findall(r'"href":"/addons/([^"/?#]+)"', s)) if x not in slugs]
        if not novos:
            break
        slugs += novos
    return slugs


def resources_of(man: dict) -> list[str]:
    out = []
    for r in man.get("resources") or []:
        n = r if isinstance(r, str) else (r or {}).get("name")
        if n and n not in out:
            out.append(n)
    return out


def detail(slug: str) -> dict | None:
    pat = re.compile(
        r'"manifestUrl":"([^"]+)","repositoryUrl":(null|"[^"]*"),"languageCode":(null|"[^"]*"),"slug":"%s","stars":(\d+),"nsfw":(true|false)'
        % re.escape(slug)
    )
    m = None
    for tentativa in range(4):  # o site limita a taxa: página sem os dados = tenta de novo
        try:
            s = flight(f"{SITE}/addons/{slug}")
        except Exception:  # noqa: BLE001
            s = ""
        m = pat.search(s)
        if m:
            break
        time.sleep(3 + tentativa * 4)
    if not m:
        print(f"  sem dados: {slug}", file=sys.stderr)
        return None
    out: dict = {
        "slug": slug,
        "manifestUrl": m.group(1),
        "repositoryUrl": json.loads(m.group(2)),
        "language": json.loads(m.group(3)),
        "stars": int(m.group(4)),
        "nsfw": m.group(5) == "true",
    }
    i = s.find('"manifest":{"id"')
    if i >= 0:
        raw = balanced(s, s.find("{", i))
        try:
            out["manifest"] = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            out["manifest"] = {}
    i = s.find('"uptime":{"statusPageUrl"')
    if i >= 0:
        raw = balanced(s, s.find("{", i))
        try:
            up = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            up = {}
        checks = up.get("recentChecks") or []
        last = checks[-1] if checks else {}
        uptime = up.get("uptime") or {}
        out["status"] = {
            "health": up.get("health") or "unknown",
            "uptimeDay": uptime.get("day"),
            "uptimeWeek": uptime.get("week"),
            "uptimeMonth": uptime.get("month"),
            "responseTimeMs": up.get("responseTimeMs"),
            "checkedAt": str(last.get("checkedAt") or "").removeprefix("$D") or None,
            "checks": [
                {"condition": c.get("condition", ""), "ok": bool(c.get("success"))}
                for c in last.get("conditions") or []
            ],
            "page": f"{SITE}/addons/{slug}",
        }
    return out


def write(entries: list[dict]) -> None:
    """Uma entrada por linha: compacto e com diffs legíveis."""
    linhas = ",\n".join(json.dumps(e, ensure_ascii=False, separators=(",", ":")) for e in entries)
    OUT.write_text("[\n" + linhas + "\n]\n")


def curated_urls() -> set[str]:
    return set(re.findall(r'TransportURL:\s*"([^"]+)"', CURATED.read_text()))


def slug_id(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "addon"


def main() -> int:
    by_slug: dict[str, set[str]] = {}
    for label in CATEGORY:
        for sl in list_category(label):
            by_slug.setdefault(sl, set()).add(CATEGORY[label])
        print(f"{label}: {sum(1 for v in by_slug.values() if CATEGORY[label] in v)}", file=sys.stderr)
    with ThreadPoolExecutor(3) as ex:
        details = list(ex.map(detail, sorted(by_slug)))
    skip = curated_urls()
    entries: list[dict] = []
    seen_url: set[str] = set()
    for d in sorted((d for d in details if d), key=lambda d: -d["stars"]):
        url = d["manifestUrl"].replace("stremio://", "https://")
        if d["nsfw"] or url in skip or url in seen_url:
            continue
        seen_url.add(url)
        man = d.get("manifest") or {}
        hints = man.get("behaviorHints") or {}
        res = resources_of(man)
        cats = sorted(by_slug[d["slug"]])
        if "subtitles" in res and "subtitles" not in cats:
            cats.append("subtitles")
        name = (man.get("name") or d["slug"]).strip()
        desc = re.sub(r"\s+", " ", man.get("description") or "").strip()
        entries.append(
            {
                "id": d["slug"],
                "name": name,
                "description": desc[:400],
                "transportUrl": url,
                "homepage": d.get("repositoryUrl") or "",
                "categories": cats,
                "types": [t for t in man.get("types") or [] if isinstance(t, str)],
                "resources": res,
                "languages": [d["language"]] if d.get("language") else [],
                "p2p": "torrent" in cats,
                "configurable": bool(hints.get("configurable")),
                "configurationRequired": bool(hints.get("configurationRequired")),
                "stars": d["stars"],
                "siteStatus": d.get("status"),
                "source": f"{SITE}/addons/{d['slug']}",
            }
        )
    # Popularidade = posição por estrelas, depois dos curados.
    for n, e in enumerate(entries):
        e["popularity"] = 100 + n
    if EXTRAS.exists():
        for x in json.loads(EXTRAS.read_text()):
            url = x.get("transportUrl") or ""
            if not url or url in seen_url or url in skip:
                continue
            seen_url.add(url)
            cats = sorted({CATEGORY.get(c, c) for c in x.get("categories", [])})
            entries.append(
                {
                    "id": slug_id(x["name"]),
                    "name": x["name"],
                    "description": x.get("description", ""),
                    "transportUrl": url,
                    "categories": cats,
                    "types": [],
                    "resources": [],
                    "p2p": "torrent" in cats,
                    "popularity": 100 + len(entries),
                    "source": x.get("source", ""),
                }
            )
    ids: set[str] = set()
    for e in entries:  # ids únicos
        base, n = e["id"], 2
        while e["id"] in ids:
            e["id"], n = f"{base}-{n}", n + 1
        ids.add(e["id"])
    write(entries)
    up = sum(1 for e in entries if (e.get("siteStatus") or {}).get("health") == "up")
    print(f"{len(entries)} add-ons ({up} no ar segundo o site) → {OUT.relative_to(ROOT)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
