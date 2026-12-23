#!/usr/bin/env python3
"""Gera docs/API.md a partir de backend/internal/httpapi/openapi.yaml.

Uma seção por tópico (tag), com tabela de rotas e o detalhe de cada uma.
O nível de acesso vem do middleware registrado em server.go.

Uso: python3 scripts/docs/gen_api_md.py   (precisa de PyYAML)
"""
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
API = ROOT / "backend/internal/httpapi"
OUT = ROOT / "docs/API.md"

ACCESS = {
    "authed": "usuário logado",
    "paid": "usuário logado (com assinatura, se a cobrança estiver ligada)",
    "admin": "admin",
    "superadmin": "super admin",
    "panel": "super admin",
}


def access_map():
    src = (API / "server.go").read_text(encoding="utf-8")
    out = {}
    for m in re.finditer(r'm\.Handle(?:Func)?\("([A-Z]+) (/[^"]*)",\s*(.*)\)\s*$', src, re.M):
        method, path, handler = m.group(1), m.group(2), m.group(3)
        # O limite de tentativas pode vir por fora: s.limited(s.authLimit, s.authed(...)).
        w = re.search(r"s\.(authed|paid|admin|superadmin|panel)\(", handler)
        if w:
            out[(method, path)] = ACCESS[w.group(1)]
        elif path.startswith("/api/stream/") and "torrents" not in path and "resolve" not in path:
            out[(method, path)] = "URL assinada"
        else:
            out[(method, path)] = "público"
    return out


def fmt_schema(sch, spec, depth=0):
    if not sch:
        return []
    if "$ref" in sch:
        name = sch["$ref"].rsplit("/", 1)[-1]
        return [f"{'  ' * depth}- objeto `{name}`"]
    lines = []
    props = sch.get("properties") or {}
    req = set(sch.get("required") or [])
    for name, p in props.items():
        t = p.get("type", "objeto" if "$ref" not in p else p["$ref"].rsplit("/", 1)[-1])
        if t == "array":
            it = p.get("items", {})
            t = f"lista de {it.get('type', 'objetos')}"
        extra = []
        if "enum" in p:
            extra.append("valores: " + ", ".join(f"`{e}`" for e in p["enum"]))
        if "example" in p:
            extra.append(f"ex. `{p['example']}`")
        if p.get("description"):
            extra.append(p["description"])
        lines.append(f"{'  ' * depth}- `{name}` ({t}{', obrigatório' if name in req else ''})" + (f": {'; '.join(extra)}" if extra else ""))
    return lines


def main():
    spec = yaml.safe_load((API / "openapi.yaml").read_text(encoding="utf-8"))
    access = access_map()
    params_ref = spec.get("components", {}).get("parameters", {})
    topics = [(t["name"], t.get("description", "")) for t in spec["tags"]]
    by_tag = {name: [] for name, _ in topics}
    for path, ops in spec["paths"].items():
        common = ops.get("parameters", [])
        for method, op in ops.items():
            if method == "parameters":
                continue
            by_tag.setdefault(op["tags"][0], []).append((path, method.upper(), op, common))

    total = sum(len(v) for v in by_tag.values())
    md = [
        "# API do Vision",
        "",
        f"Referência completa das {total} rotas da API, separadas por tópico. Gerada a partir de",
        "[`openapi.yaml`](../backend/internal/httpapi/openapi.yaml) por `scripts/docs/gen_api_md.py`.",
        "A mesma documentação, interativa, fica em `/api/docs` no servidor, e a aba **API** da",
        "interface tem exemplos prontos de cada tópico.",
        "",
        "## Como usar",
        "",
        "- **Autenticação**: `POST /api/auth/login` devolve `accessToken` (1 h) e `refreshToken`. Envie",
        "  `Authorization: Bearer <accessToken>`; quando expirar, troque em `POST /api/auth/refresh`.",
        "- **Acesso**: *público* (sem token), *usuário logado*, *admin*, *super admin* (a conta da",
        "  stack) ou *URL assinada* (links de mídia que a própria API gera, com `exp` e `sig`).",
        "- **Erros**: sempre `{\"error\": {\"code\": \"...\", \"message\": \"...\"}}` com o status HTTP certo",
        "  (400 dados inválidos, 401 sem login, 403 sem permissão, 404 não existe, 409 conflito,",
        "  422 add-on inválido/indisponível, 429 limite de requisições, 502 erro do add-on).",
        "- **JSON** em todas as requisições e respostas (exceto mídia e legendas).",
        "",
        "## Tópicos",
        "",
        "| Tópico | Rotas | Para quê |",
        "|---|---|---|",
    ]
    for name, desc in topics:
        anchor = re.sub(r"[^a-z0-9à-ú -]", "", name.lower()).replace(" ", "-")
        first = desc.strip().splitlines()[0] if desc.strip() else ""
        md.append(f"| [{name}](#{anchor}) | {len(by_tag.get(name, []))} | {first} |")
    md.append("")

    for name, desc in topics:
        routes = by_tag.get(name, [])
        md += [f"## {name}", ""]
        if desc.strip():
            md += [desc.strip(), ""]
        md += ["| Método | Rota | Acesso | O que faz |", "|---|---|---|---|"]
        for path, method, op, _ in routes:
            md.append(f"| `{method}` | `{path}` | {access.get((method, path), 'público')} | {op.get('summary', '')} |")
        md.append("")
        for path, method, op, common in routes:
            md += [f"### `{method} {path}`", "", f"{op.get('summary', '')}  ", f"Acesso: **{access.get((method, path), 'público')}**", ""]
            if op.get("description"):
                md += [op["description"].strip(), ""]
            params = []
            for p in list(common) + list(op.get("parameters", [])):
                if "$ref" in p:
                    p = params_ref.get(p["$ref"].rsplit("/", 1)[-1], {})
                if not p:
                    continue
                sch = p.get("schema", {})
                t = sch.get("type", "")
                extra = []
                if "enum" in sch:
                    extra.append("valores: " + ", ".join(f"`{e}`" for e in sch["enum"]))
                if "default" in sch:
                    extra.append(f"padrão `{sch['default']}`")
                if "example" in sch:
                    extra.append(f"ex. `{sch['example']}`")
                if p.get("description"):
                    extra.append(p["description"])
                where = {"path": "na rota", "query": "na query", "header": "no cabeçalho"}.get(p.get("in"), p.get("in"))
                params.append(f"- `{p['name']}` ({t}, {where}{', obrigatório' if p.get('required') else ''})" + (f": {'; '.join(extra)}" if extra else ""))
            if params:
                md += ["Parâmetros:", ""] + params + [""]
            body = (((op.get("requestBody") or {}).get("content") or {}).get("application/json") or {}).get("schema")
            if body:
                lines = fmt_schema(body, spec)
                if lines:
                    md += ["Corpo (JSON):", ""] + lines + [""]
            resp = op.get("responses") or {}
            if resp:
                md += ["Respostas:", ""]
                for code, r in resp.items():
                    d = r.get("description", "") if isinstance(r, dict) else ""
                    if not d and isinstance(r, dict) and "$ref" in r:
                        d = "erro no formato padrão"
                    md.append(f"- `{code}`: {d}")
                md.append("")
    OUT.write_text("\n".join(md).rstrip() + "\n", encoding="utf-8")
    print(f"{total} rotas, {len(topics)} tópicos → {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
