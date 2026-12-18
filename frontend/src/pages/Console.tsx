import { useState, type FormEvent } from "react";
import { API_BASE, rawRequest, type RawResponse } from "../api";

// Ready-made requests to explore the API quickly.
const PRESETS: { group: string; method: string; path: string; body?: unknown; auth?: boolean }[] = [
  { group: "Sistema", method: "GET", path: "/healthz", auth: false },
  { group: "Sistema", method: "GET", path: "/api/version", auth: false },
  { group: "Sistema", method: "GET", path: "/api/info", auth: false },
  { group: "Conta", method: "GET", path: "/api/me" },
  { group: "Add-ons", method: "GET", path: "/api/addons" },
  { group: "Add-ons", method: "POST", path: "/api/addons/inspect", body: { transportUrl: "https://v3-cinemeta.strem.io/manifest.json" } },
  { group: "Add-ons", method: "POST", path: "/api/addons", body: { registryId: "cinemeta" } },
  { group: "Add-ons", method: "POST", path: "/api/addons/refresh" },
  { group: "Registro", method: "GET", path: "/api/registry?category=streams" },
  { group: "Registro", method: "GET", path: "/api/registry/categories" },
  { group: "Descoberta", method: "GET", path: "/api/types" },
  { group: "Descoberta", method: "GET", path: "/api/catalogs" },
  { group: "Descoberta", method: "GET", path: "/api/board?type=movie&limit=5" },
  { group: "Descoberta", method: "GET", path: "/api/search?q=matrix" },
  { group: "Descoberta", method: "GET", path: "/api/meta/movie/tt0111161" },
  { group: "Descoberta", method: "GET", path: "/api/meta/series/tt0944947" },
  { group: "Descoberta", method: "GET", path: "/api/streams/movie/tt0111161?sort=quality" },
  { group: "Descoberta", method: "GET", path: "/api/streams/series/tt0944947:1:1" },
  { group: "Descoberta", method: "GET", path: "/api/subtitles/movie/tt0111161" },
  { group: "Biblioteca", method: "GET", path: "/api/library" },
  { group: "Biblioteca", method: "GET", path: "/api/library/continue-watching" },
  { group: "Biblioteca", method: "PUT", path: "/api/library/movie/tt0111161", body: { name: "Um Sonho de Liberdade" } },
  {
    group: "Biblioteca",
    method: "POST",
    path: "/api/library/movie/tt0111161/progress",
    body: { name: "Um Sonho de Liberdade", timeOffset: 600000, duration: 8520000 },
  },
  { group: "Configurações", method: "GET", path: "/api/settings" },
  { group: "Configurações", method: "PATCH", path: "/api/settings", body: { streamSort: "quality", subtitleLanguages: ["pt-BR", "en"] } },
  { group: "Streaming", method: "POST", path: "/api/stream/resolve", body: { url: "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel" } },
  { group: "Streaming", method: "GET", path: "/api/stream/torrents" },
  { group: "Streaming", method: "POST", path: "/api/stream/torrents/08ada5a7a6183aae1e09d831df6748d566095a10/inspect" },
  { group: "Admin", method: "GET", path: "/api/admin/stats" },
  { group: "Admin", method: "GET", path: "/api/admin/users" },
  { group: "Admin", method: "GET", path: "/api/registry/sync" },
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

  const groups = Array.from(new Set(PRESETS.map((p) => p.group)));

  return (
    <div className="page console">
      <h1>Console da API</h1>
      <p className="muted">
        Teste qualquer rota com o seu token atual. Documentação completa (OpenAPI/Swagger):{" "}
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
          {groups.map((g) => (
            <div key={g}>
              <div className="preset-group">{g}</div>
              {PRESETS.filter((p) => p.group === g).map((p) => (
                <button
                  key={p.method + p.path}
                  className="preset"
                  onClick={() => {
                    setMethod(p.method);
                    setPath(p.path);
                    setBody(p.body ? JSON.stringify(p.body, null, 2) : "");
                    setAuth(p.auth !== false);
                  }}
                >
                  <span className={"method " + p.method.toLowerCase()}>{p.method}</span> {p.path}
                </button>
              ))}
            </div>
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
