#!/usr/bin/env python3
"""Calcula a próxima versão do Vision e atualiza os arquivos versionados.

Usado pelo workflow de release (a cada push na main e manualmente):

    python3 .github/scripts/release.py --bump auto [--pre rc.1] [--repo-url URL]

Regras:
- Se a versão do arquivo VERSION ainda não tem tag (primeira release, ou alguém
  editou VERSION à mão), ela é publicada como está.
- Senão, a versão sobe conforme os commits desde a última tag (Conventional
  Commits): "BREAKING CHANGE" ou "tipo!:" → major, "feat:" → minor, resto →
  patch. Sem commits novos (fora os de release), nada é publicado.
- Atualiza VERSION, frontend/package.json, frontend/package-lock.json, a
  versão do OpenAPI e o CHANGELOG (move a seção Unreleased e lista os commits).

Escreve skip, version, tag e prerelease em $GITHUB_OUTPUT (ou na saída padrão).
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEMVER = re.compile(r"^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$")
CONVENTIONAL = re.compile(r"^(\w+)(?:\(([^)]*)\))?(!)?:\s*(.+)$")
RELEASE_COMMIT = re.compile(r"^chore\(release\):")


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, text=True, capture_output=True).stdout


def parse(version: str) -> tuple[int, int, int, str]:
    m = SEMVER.match(version)
    if not m:
        sys.exit(f"versão inválida: {version!r} (esperado X.Y.Z)")
    return int(m[1]), int(m[2]), int(m[3]), m[4] or ""


def commits_since(tag: str) -> list[dict]:
    raw = git("log", f"{tag}..HEAD", "--no-merges", "--format=%h%x1f%s%x1f%b%x1e")
    out = []
    for entry in raw.split("\x1e"):
        entry = entry.strip("\n")
        if not entry:
            continue
        short, subject, body = (entry.split("\x1f") + ["", ""])[:3]
        if RELEASE_COMMIT.match(subject):
            continue
        out.append({"hash": short, "subject": subject.strip(), "body": body})
    return out


def detect_bump(commits: list[dict]) -> str:
    bump = "patch"
    for c in commits:
        m = CONVENTIONAL.match(c["subject"])
        if (m and m[3]) or "BREAKING CHANGE" in c["body"]:
            return "major"
        if m and m[1].lower() == "feat":
            bump = "minor"
    return bump


def next_version(current: str, bump: str) -> str:
    major, minor, patch, pre = parse(current)
    if bump == "major":
        return f"{major + 1}.0.0"
    if bump == "minor":
        return f"{major}.{minor + 1}.0"
    # patch: 0.2.0-rc.1 vira 0.2.0; 0.2.0 vira 0.2.1
    return f"{major}.{minor}.{patch}" if pre else f"{major}.{minor}.{patch + 1}"


def changelog_entries(commits: list[dict]) -> str:
    groups = {"Mudanças incompatíveis": [], "Novidades": [], "Correções": [], "Outras mudanças": []}
    for c in commits:
        m = CONVENTIONAL.match(c["subject"])
        kind, text = (m[1].lower(), m[4]) if m else ("", c["subject"])
        scope = f"**{m[2]}:** " if m and m[2] else ""
        line = f"- {scope}{text} ({c['hash']})"
        if (m and m[3]) or "BREAKING CHANGE" in c["body"]:
            groups["Mudanças incompatíveis"].append(line)
        elif kind == "feat":
            groups["Novidades"].append(line)
        elif kind == "fix":
            groups["Correções"].append(line)
        else:
            groups["Outras mudanças"].append(line)
    parts = [f"### {title}\n\n" + "\n".join(lines) for title, lines in groups.items() if lines]
    return "\n\n".join(parts)


def update_changelog(version: str, commits: list[dict], repo_url: str) -> None:
    path = ROOT / "CHANGELOG.md"
    text = path.read_text(encoding="utf-8")
    if re.search(rf"^## \[{re.escape(version)}\]", text, re.M):
        return  # seção já escrita à mão
    today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()

    unreleased = re.search(r"^## \[Unreleased\][^\n]*\n(.*?)(?=^## \[|^\[[^\]]+\]: |\Z)", text, re.M | re.S)
    manual = unreleased[1].strip() if unreleased else ""
    body = "\n\n".join(p for p in (manual, changelog_entries(commits)) if p) or "- Manutenção."
    section = f"## [{version}] - {today}\n\n{body}\n\n"

    if unreleased:
        text = text[: unreleased.start(1)] + "\n" + section + text[unreleased.end(1):]
    else:
        first = re.search(r"^## \[", text, re.M)
        pos = first.start() if first else len(text)
        text = text[:pos] + f"## [Unreleased]\n\n{section}" + text[pos:]

    if repo_url:
        links = f"[Unreleased]: {repo_url}/compare/v{version}...HEAD\n[{version}]: {repo_url}/releases/tag/v{version}"
        link_re = re.compile(r"^\[Unreleased\]: .*$", re.M)
        if link_re.search(text):
            text = link_re.sub(lambda _: links, text, count=1)
        else:
            text = text.rstrip("\n") + "\n\n" + links + "\n"
    path.write_text(text.rstrip("\n") + "\n", encoding="utf-8")


def update_json_version(path: Path, version: str, lockfile: bool = False) -> None:
    data = json.loads(path.read_text(encoding="utf-8"))
    data["version"] = version
    if lockfile and "" in data.get("packages", {}):
        data["packages"][""]["version"] = version
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def update_files(version: str, commits: list[dict], repo_url: str) -> None:
    (ROOT / "VERSION").write_text(version + "\n", encoding="utf-8")
    update_json_version(ROOT / "frontend/package.json", version)
    lock = ROOT / "frontend/package-lock.json"
    if lock.exists():
        update_json_version(lock, version, lockfile=True)
    openapi = ROOT / "backend/internal/httpapi/openapi.yaml"
    spec = openapi.read_text(encoding="utf-8")
    spec = re.sub(r'^  version: ".*"$', f'  version: "{version}"', spec, count=1, flags=re.M)
    openapi.write_text(spec, encoding="utf-8")
    update_changelog(version, commits, repo_url)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bump", default="auto", choices=["auto", "patch", "minor", "major"])
    ap.add_argument("--pre", default="", help="sufixo de pré-release, ex. rc.1")
    ap.add_argument("--repo-url", default=os.environ.get("REPO_URL", ""))
    args = ap.parse_args()

    current = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    parse(current)
    tags = set(git("tag", "--list", "v*").split())

    if f"v{current}" not in tags:
        # Versão ainda não publicada: usa a do arquivo (primeira release ou edição manual).
        last = sorted((t for t in tags if SEMVER.match(t[1:])), key=lambda t: parse(t[1:])[:3])
        commits = commits_since(last[-1]) if last else []
        version = current
        reason = "versão do arquivo VERSION ainda sem tag"
    else:
        commits = commits_since(f"v{current}")
        if not commits and args.bump == "auto":
            emit(skip=True, reason=f"nenhum commit novo desde v{current}")
            return
        bump = detect_bump(commits) if args.bump == "auto" else args.bump
        version = next_version(current, bump)
        reason = f"bump {bump} a partir de {current} ({len(commits)} commit(s))"

    if args.pre:
        version = f"{parse(version)[0]}.{parse(version)[1]}.{parse(version)[2]}-{args.pre}"
    if f"v{version}" in tags:
        sys.exit(f"a tag v{version} já existe")

    update_files(version, commits, args.repo_url)
    emit(skip=False, version=version, tag=f"v{version}", prerelease=str("-" in version).lower(), reason=reason)


def emit(**values) -> None:
    lines = [f"{k}={str(v).lower() if isinstance(v, bool) else v}" for k, v in values.items()]
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
