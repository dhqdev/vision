import { useState, type FormEvent } from "react";
import { API_BASE, rawRequest, type RawResponse } from "../api";
import { CabecaAjustes } from "../components/CabecaAjustes";

// Ready-made requests, one group per API topic (the same topics as
// /api/docs and docs/API.md).
interface Preset {
  method: string;
  path: string;
  desc: string;
  body?: unknown;
  auth?: boolean;
}

const TOPICS: { name: string; access?: string; desc: string; presets: Preset[] }[] = [
  {
    name: "Sistema",
    desc: "Saúde do servidor, versão e recursos.",
    presets: [
      { method: "GET", path: "/healthz", desc: "Servidor no ar", auth: false },
      { method: "GET", path: "/readyz", desc: "Banco de dados pronto", auth: false },
      { method: "GET", path: "/api/version", desc: "Versão e arquitetura", auth: false },
      { method: "GET", path: "/api/info", desc: "Recursos habilitados", auth: false },
    ],
  },
  {
    name: "Autenticação",
    desc: "Login, tokens e a sua conta.",
    presets: [
      { method: "POST", path: "/api/auth/login", desc: "Entrar (devolve os tokens)", body: { email: "voce@exemplo.com", password: "sua-senha" }, auth: false },
      { method: "POST", path: "/api/auth/refresh", desc: "Renovar o token de acesso", body: { refreshToken: "cole-o-refresh-token" }, auth: false },
      { method: "GET", path: "/api/me", desc: "Minha conta" },
      { method: "PATCH", path: "/api/me", desc: "Mudar meu nome", body: { name: "Meu nome" } },
    ],
  },
  {
    name: "Add-ons",
    desc: "Add-ons pessoais e os ativos para todos.",
    presets: [
      { method: "GET", path: "/api/addons/system", desc: "Add-ons ativos para todos (sistema)" },
      { method: "GET", path: "/api/addons", desc: "Meus add-ons pessoais" },
      { method: "POST", path: "/api/addons/inspect", desc: "Verificar um manifest antes de instalar", body: { transportUrl: "https://v3-cinemeta.strem.io/manifest.json" } },
      { method: "POST", path: "/api/addons", desc: "Instalar pelo catálogo", body: { registryId: "opensubtitles-v3" } },
      { method: "POST", path: "/api/addons/refresh", desc: "Atualizar os manifests" },
    ],
  },
  {
    name: "Registro",
    desc: "Catálogo de add-ons por categoria.",
    presets: [
      { method: "GET", path: "/api/registry/categories", desc: "Categorias e quantidades" },
      { method: "GET", path: "/api/registry?category=tv", desc: "Add-ons de TV ao vivo" },
      { method: "GET", path: "/api/registry?category=asian-drama", desc: "Add-ons de doramas" },
      { method: "GET", path: "/api/registry?q=torrentio", desc: "Buscar no catálogo" },
    ],
  },
  {
    name: "Descoberta",
    desc: "Catálogos, busca, detalhes, streams e legendas.",
    presets: [
      { method: "GET", path: "/api/types", desc: "Tipos de conteúdo disponíveis" },
      { method: "GET", path: "/api/catalogs", desc: "Todos os catálogos" },
      { method: "GET", path: "/api/board?type=movie&limit=5", desc: "Página inicial (filmes)" },
      { method: "GET", path: "/api/search?q=matrix", desc: "Buscar títulos" },
      { method: "GET", path: "/api/meta/movie/tt0111161", desc: "Detalhes de um filme" },
      { method: "GET", path: "/api/meta/series/tt0944947", desc: "Detalhes de uma série" },
      { method: "GET", path: "/api/streams/movie/tt0111161", desc: "Fontes de um filme + a melhor escolhida (recommended)" },
      { method: "GET", path: "/api/streams/series/tt0944947:1:1", desc: "Fontes de um episódio" },
      { method: "GET", path: "/api/subtitles/movie/tt0111161", desc: "Legendas" },
    ],
  },
  {
    name: "Biblioteca",
    desc: "Biblioteca, progresso e continuar assistindo.",
    presets: [
      { method: "GET", path: "/api/library", desc: "Minha biblioteca" },
      { method: "GET", path: "/api/library/continue-watching", desc: "Continuar assistindo" },
      { method: "PUT", path: "/api/library/movie/tt0111161", desc: "Adicionar à biblioteca", body: { name: "Um Sonho de Liberdade" } },
      {
        method: "POST",
        path: "/api/library/movie/tt0111161/progress",
        desc: "Salvar progresso",
        body: { name: "Um Sonho de Liberdade", timeOffset: 600000, duration: 8520000 },
      },
    ],
  },
  {
    name: "Configurações",
    desc: "Preferências do usuário.",
    presets: [
      { method: "GET", path: "/api/settings", desc: "Minhas preferências" },
      { method: "PATCH", path: "/api/settings", desc: "Mudar preferências", body: { streamSort: "auto", preferredQuality: "1080p", subtitleLanguages: ["pt-BR", "en"] } },
    ],
  },
  {
    name: "Streaming",
    desc: "Torrent, proxy, legendas e transcodificação.",
    presets: [
      { method: "POST", path: "/api/stream/resolve", desc: "Gerar links de reprodução", body: { url: "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel" } },
      { method: "GET", path: "/api/stream/torrents", desc: "Torrents ativos" },
      { method: "POST", path: "/api/stream/torrents/08ada5a7a6183aae1e09d831df6748d566095a10/inspect", desc: "Arquivos de um torrent" },
    ],
  },
  {
    name: "Admin",
    access: "admin",
    desc: "Estatísticas, usuários e cache.",
    presets: [
      { method: "GET", path: "/api/admin/stats", desc: "Estatísticas do servidor" },
      { method: "GET", path: "/api/admin/users", desc: "Usuários" },
      { method: "GET", path: "/api/registry/sync", desc: "Sincronização das coleções" },
      { method: "POST", path: "/api/admin/cache/purge", desc: "Limpar o cache dos add-ons" },
    ],
  },
  {
    name: "Super Admin",
    access: "super admin",
    desc: "Add-ons para todos, status e o melhor add-on automático.",
    presets: [
      { method: "GET", path: "/api/superadmin/routing", desc: "Melhor add-on agora, por tipo" },
      { method: "GET", path: "/api/superadmin/addons", desc: "Add-ons do sistema e status" },
      { method: "POST", path: "/api/superadmin/addons/check", desc: "Verificar todos agora" },
      { method: "POST", path: "/api/superadmin/addons", desc: "Ativar um add-on para todos", body: { registryId: "opensubtitles-v3", note: "legendas" } },
      { method: "POST", path: "/api/superadmin/catalog/check", desc: "Verificar o catálogo inteiro" },
      { method: "GET", path: "/api/superadmin/catalog/check", desc: "Resultado da verificação do catálogo" },
    ],
  },
];

export default function Console() {
  const [method, setMethod] = useState("GET");
  const [path, setPath] = useState("/api/info");
  const [body, setBody] = useState("");
  const [auth, setAuth] = useState(true);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<RawResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (body.trim()) JSON.parse(body);
      setRes(await rawRequest(method, path, ["GET", "HEAD"].includes(method) ? undefined : body.trim() || undefined, auth));
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page console">
      <CabecaAjustes titulo="Console da API" />
      <p className="muted">
        Teste qualquer rota com o seu token atual. As rotas estão separadas por tópico, iguais à documentação completa (OpenAPI/Swagger):{" "}
        <a href={API_BASE + "/api/docs"} target="_blank" rel="noreferrer">
          /api/docs
        </a>{" "}
        ·{" "}
        <a href={API_BASE + "/api/openapi.yaml"} target="_blank" rel="noreferrer">
          openapi.yaml
        </a>
      </p>
      <div className="console-layout">
        <aside className="presets">
          {TOPICS.map((t, i) => (
            <details key={t.name} className="preset-topic" open={i < 5}>
              <summary className="preset-group">
                {t.name} {t.access && <span className="tag">{t.access}</span>}
                <div className="muted small">{t.desc}</div>
              </summary>
              {t.presets.map((p) => (
                <button
                  key={p.method + p.path}
                  className="preset"
                  title={p.desc}
                  onClick={() => {
                    setMethod(p.method);
                    setPath(p.path);
                    setBody(p.body ? JSON.stringify(p.body, null, 2) : "");
                    setAuth(p.auth !== false);
                  }}
                >
                  <span className={"method " + p.method.toLowerCase()}>{p.method}</span> {p.path}
                  <div className="muted small">{p.desc}</div>
                </button>
              ))}
            </details>
          ))}
        </aside>
        <div className="console-main">
          <form className="card" onSubmit={send}>
            <div className="inline-form">
              <select value={method} onChange={(e) => setMethod(e.target.value)} style={{ width: 110 }}>
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <input value={path} onChange={(e) => setPath(e.target.value)} className="mono" />
              <button className="btn primary" disabled={busy}>
                {busy ? "…" : "Enviar"}
              </button>
            </div>
            <label className="check">
              <input type="checkbox" checked={auth} onChange={(e) => setAuth(e.target.checked)} /> enviar Authorization: Bearer
            </label>
            {!["GET", "HEAD"].includes(method) && (
              <textarea className="mono" rows={8} value={body} onChange={(e) => setBody(e.target.value)} placeholder='{"chave": "valor"}' />
            )}
          </form>
          {err && <div className="alert error">{err}</div>}
          {res && (
            <div className="card">
              <div className="response-head">
                <span className={"status " + (res.ok ? "good" : "bad")}>{res.status}</span>
                <span className="muted small">{res.durationMs} ms</span>
                {res.headers["x-request-id"] && <span className="muted small">request {res.headers["x-request-id"]}</span>}
              </div>
              <pre className="mono response">{typeof res.body === "string" ? res.body : JSON.stringify(res.body, null, 2)}</pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
