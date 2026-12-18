#!/usr/bin/env python3
"""Gera backend/internal/addons/community_catalog.json.

Fontes:
  1. Issues aprovadas e abertas da lista da comunidade Stremio
     (github.com/Stremio-Community/stremio-addons-list), a mesma base do
     stremio-addons.net. As etiquetas das issues são as categorias do site
     (anime, live tv, torrents...). Issues adultas (nsfw) ficam de fora.
  2. scripts/catalog/extra_addons.json: add-ons encontrados em outros lugares
     (README de repositórios, diretórios), cada um com a origem anotada.

Uso (precisa do gh autenticado ou de GITHUB_TOKEN):
    python3 scripts/catalog/build_community_catalog.py

O resultado é embutido no binário. O painel do super admin verifica em
produção quais desses add-ons estão no ar.
"""

from __future__ import annotations

import html
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "backend/internal/addons/community_catalog.json"
EXTRAS = ROOT / "scripts/catalog/extra_addons.json"
CURATED = ROOT / "backend/internal/addons/registry.go"
REPO = "Stremio-Community/stremio-addons-list"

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
    "video games": "misc",
}
EXCLUDE = {"nsfw", "invalid addon url", "addon inactive", "addon manifest unreachable", "duplicate", "addon blocked", "pending approval"}


def search_issues(query: str) -> list[dict]:
    items, page = [], 1
    while True:
        params = {"q": query, "per_page": "100", "page": str(page), "sort": "reactions", "order": "desc"}
        if shutil.which("gh"):
            args = ["gh", "api", "-X", "GET", "search/issues"] + sum((["-f", f"{k}={v}"] for k, v in params.items()), [])
            data = json.loads(subprocess.run(args, check=True, capture_output=True, text=True).stdout)
        else:
            req = urllib.request.Request("https://api.github.com/search/issues?" + urllib.parse.urlencode(params))
            if os.environ.get("GITHUB_TOKEN"):
                req.add_header("Authorization", "Bearer " + os.environ["GITHUB_TOKEN"])
            data = json.load(urllib.request.urlopen(req, timeout=30))
        items += data["items"]
        if len(data["items"]) < 100:
            return items
        page += 1


def section(body: str, title: str) -> str:
    m = re.search(r"###\s*" + re.escape(title) + r"\s*\n(.*?)(?=\n###\s|\Z)", body or "", re.S)
    return m.group(1).strip() if m else ""


def clean_text(md: str, limit: int = 240) -> str:
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", md)  # imagens
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)  # links → texto
    t = re.sub(r"<[^>]+>", " ", t)
    t = re.sub(r"https?://\S+", " ", t)
    t = re.sub(r"^[#>*\-\s]+", "", t, flags=re.M)
    t = re.sub(r"[*_`~|]", "", html.unescape(t))
    t = re.sub(r"\s+", " ", t).strip()
    if t.lower() in {"no response", "_no response_", "n/a", "-"}:
        return ""
    if len(t) > limit:
        cut = t[:limit]
        dot = max(cut.rfind(". "), cut.rfind("! "))
        t = cut[: dot + 1] if dot > 80 else cut.rstrip() + "…"
    return t


def clean_name(title: str) -> str:
    t = re.sub(r"[\U000E0000-\U000E007F]", "", title)  # tags de bandeira
    t = re.sub(r"\s+", " ", t).strip(" -|")
    return t or title.strip()


def normalize_url(u: str) -> str:
    u = u.strip().strip("<>()[]`\"'")
    if u.startswith("stremio://"):
        u = "https://" + u[len("stremio://"):]
    return u


def slug(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s[:48] or "addon"


def curated_urls_and_ids() -> tuple[set[str], set[str]]:
    src = CURATED.read_text(encoding="utf-8")
    return set(re.findall(r'TransportURL:\s*"([^"]+)"', src)), set(re.findall(r'ID:\s*"([^"]+)"', src))


def main() -> None:
    curated_urls, used_ids = curated_urls_and_ids()
    issues = search_issues(f"repo:{REPO} is:issue is:open label:approved")
    print(f"{len(issues)} issues aprovadas", file=sys.stderr)

    entries, seen_urls = [], set(curated_urls)
    for rank, it in enumerate(issues):
        labels = {l["name"] for l in it["labels"]}
        if labels & EXCLUDE:
            continue
        m = re.search(r"(?:https?|stremio)://\S+", section(it.get("body") or "", "Addon Manifest URL"))
        if not m:
            continue
        url = normalize_url(m.group(0))
        if not url.endswith("manifest.json") or url in seen_urls:
            continue
        seen_urls.add(url)
        name = clean_name(it["title"])
        cats = sorted({CATEGORY[l] for l in labels if l in CATEGORY}) or ["misc"]
        entry_id = slug(name)
        while entry_id in used_ids:
            entry_id += "-" + str(it["number"])
        used_ids.add(entry_id)
        entries.append({
            "id": entry_id,
            "name": name,
            "description": clean_text(section(it.get("body") or "", "Addon Description")),
            "transportUrl": url,
            "categories": cats,
            "popularity": 100 + rank,
            "p2p": "torrent" in cats,
            "reactions": it["reactions"]["total_count"],
            "source": it["html_url"],
        })

    for i, e in enumerate(json.loads(EXTRAS.read_text(encoding="utf-8"))):
        url = normalize_url(e.get("transportUrl", "")) if e.get("transportUrl") else ""
        if url and url in seen_urls:
            continue
        seen_urls.add(url)
        entry_id = slug(e["name"])
        while entry_id in used_ids:
            entry_id += "-x"
        used_ids.add(entry_id)
        entries.append({
            "id": entry_id,
            "name": e["name"],
            "description": e.get("description", ""),
            "transportUrl": url,
            "homepage": e.get("homepage", ""),
            "categories": sorted({CATEGORY.get(c, c) for c in e["categories"]}),
            "popularity": 500 + i,
            "p2p": "torrents" in e["categories"],
            "configurationRequired": bool(e.get("configurationRequired")),
            "selfHosted": bool(e.get("selfHosted")),
            "notes": e.get("notes", ""),
            "source": e.get("source", ""),
        })

    OUT.write_text(json.dumps(entries, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    counts: dict[str, int] = {}
    for e in entries:
        for c in e["categories"]:
            counts[c] = counts.get(c, 0) + 1
    print(f"{len(entries)} add-ons → {OUT.relative_to(ROOT)}", file=sys.stderr)
    print(json.dumps(dict(sorted(counts.items())), ensure_ascii=False), file=sys.stderr)


if __name__ == "__main__":
    main()
