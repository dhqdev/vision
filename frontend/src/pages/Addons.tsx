import { useState, type FormEvent } from "react";
import { del, enc, errorMessage, get, patch, post, put } from "../api";
import { Empty, ErrorBox, Spinner, Toast, useLoad } from "../components/ui";
import type { InstalledAddon, Manifest, RegistryItem } from "../types";

interface InspectResult {
  transportUrl: string;
  manifest?: Manifest;
  lint: { valid: boolean; errors: string[]; warnings: string[] };
  installed: boolean;
  configureUrl?: string;
  error?: string;
}

const CATEGORIES: [string, string][] = [
  ["", "Todas"],
  ["official", "Oficiais"],
  ["streams", "Streams"],
  ["debrid", "Debrid"],
  ["torrent", "Torrent (P2P)"],
  ["catalogs", "Catálogos"],
  ["subtitles", "Legendas"],
  ["anime", "Anime"],
  ["brasil", "Brasil"],
  ["tv", "TV"],
];

export default function Addons() {
  const [tab, setTab] = useState<"installed" | "registry">("installed");
  const [toast, setToast] = useState<string | null>(null);
  return (
    <div className="page">
      <h1>Add-ons</h1>
      <div className="tabs">
        <button className={tab === "installed" ? "active" : ""} onClick={() => setTab("installed")}>
          Instalados
        </button>
        <button className={tab === "registry" ? "active" : ""} onClick={() => setTab("registry")}>
          Registro (mais usados + comunidade)
        </button>
      </div>
      {tab === "installed" ? <Installed onToast={setToast} /> : <Registry onToast={setToast} />}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function Installed({ onToast }: { onToast: (m: string) => void }) {
  const list = useLoad(() => get<{ addons: InstalledAddon[] }>("/api/addons"), []);
  const [url, setUrl] = useState("");
  const [inspect, setInspect] = useState<InspectResult | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      onToast(ok);
      list.reload();
    } catch (e) {
      onToast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  async function doInspect(e: FormEvent) {
    e.preventDefault();
    setInspect(null);
    setBusy(true);
    try {
      setInspect(await post<InspectResult>("/api/addons/inspect", { transportUrl: url }));
    } catch (err) {
      onToast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const addons = list.data?.addons ?? [];
  const move = (i: number, d: number) => {
    const keys = addons.map((a) => a.key);
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    act(() => put("/api/addons/order", { keys }), "Ordem atualizada");
  };

  return (
    <>
      <form className="card install-form" onSubmit={doInspect}>
        <label>
          Instalar pela URL do manifest (https://…/manifest.json ou stremio://…)
          <div className="inline-form">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://torrentio.strem.fun/manifest.json" required />
            <button className="btn" disabled={busy}>
              Verificar
            </button>
            <button type="button" className="btn primary" disabled={busy || !url} onClick={() => act(() => post("/api/addons", { transportUrl: url }), "Add-on instalado")}>
              Instalar
            </button>
          </div>
        </label>
        {inspect && (
          <div className="inspect">
            {inspect.manifest ? (
              <div>
                <b>{inspect.manifest.name}</b> v{inspect.manifest.version} — {inspect.manifest.description}
                <div className="muted small">
                  Tipos: {inspect.manifest.types.join(", ")} · Recursos: {inspect.manifest.resources.map((r) => (typeof r === "string" ? r : r.name)).join(", ")} · Catálogos:{" "}
                  {inspect.manifest.catalogs.length}
                </div>
              </div>
            ) : (
              <div className="alert error">{inspect.error}</div>
            )}
            {inspect.lint.errors.map((e) => (
              <div key={e} className="alert error small">
                {e}
              </div>
            ))}
            {inspect.lint.warnings.map((w) => (
              <div key={w} className="alert info small">
                {w}
              </div>
            ))}
            {inspect.configureUrl && (
              <a href={inspect.configureUrl} target="_blank" rel="noreferrer">
                Página de configuração do add-on ↗
              </a>
            )}
          </div>
        )}
      </form>

      <div className="toolbar">
        <button className="btn" disabled={busy} onClick={() => act(() => post("/api/addons/refresh"), "Manifests atualizados")}>
          Atualizar manifests
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() => confirm("Remover todos os add-ons e reinstalar os padrões?") && act(() => post("/api/addons/reset"), "Add-ons padrão reinstalados")}
        >
          Restaurar padrões
        </button>
      </div>

      {list.loading && <Spinner />}
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {list.data && addons.length === 0 && <Empty>Nenhum add-on instalado.</Empty>}
      <div className="addon-list">
        {addons.map((a, i) => (
          <div key={a.key} className={"addon-card" + (a.enabled ? "" : " disabled")}>
            {a.manifest.logo ? <img className="addon-logo" src={a.manifest.logo} alt="" /> : <div className="addon-logo fallback">{a.manifest.name.slice(0, 1)}</div>}
            <div className="addon-info">
              <div>
                <b>{a.manifest.name}</b> <span className="muted small">v{a.manifest.version}</span> {a.official && <span className="tag good">oficial</span>}{" "}
                {a.protected && <span className="tag">protegido</span>} {a.manifest.behaviorHints?.p2p && <span className="tag warn">P2P</span>}
              </div>
              <div className="muted small clamp">{a.manifest.description}</div>
              <div className="muted small">
                {a.manifest.types.join(", ")} · {a.manifest.resources.map((r) => (typeof r === "string" ? r : r.name)).join(", ")}
              </div>
            </div>
            <div className="addon-actions">
              <button className="btn small ghost" onClick={() => move(i, -1)} disabled={i === 0 || busy} title="Subir prioridade">
                ↑
              </button>
              <button className="btn small ghost" onClick={() => move(i, 1)} disabled={i === addons.length - 1 || busy} title="Descer prioridade">
                ↓
              </button>
              {a.configureUrl && (
                <a className="btn small" href={a.configureUrl} target="_blank" rel="noreferrer">
                  Configurar
                </a>
              )}
              <button className="btn small" disabled={busy} onClick={() => act(() => post(`/api/addons/${enc(a.key)}/refresh`), "Atualizado")}>
                Atualizar
              </button>
              {!a.protected && (
                <button className="btn small" disabled={busy} onClick={() => act(() => patch(`/api/addons/${enc(a.key)}`, { enabled: !a.enabled }), a.enabled ? "Desabilitado" : "Habilitado")}>
                  {a.enabled ? "Desabilitar" : "Habilitar"}
                </button>
              )}
              {!a.protected && (
                <button className="btn small danger" disabled={busy} onClick={() => confirm(`Remover ${a.manifest.name}?`) && act(() => del(`/api/addons/${enc(a.key)}`), "Removido")}>
                  Remover
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function Registry({ onToast }: { onToast: (m: string) => void }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const reg = useLoad(
    () => get<{ total: number; addons: RegistryItem[] }>(`/api/registry?q=${enc(q)}&category=${enc(category)}&source=${enc(source)}&limit=300`),
    [q, category, source],
  );
  const [busy, setBusy] = useState<string | null>(null);

  async function install(item: RegistryItem) {
    setBusy(item.id || item.transportUrl);
    try {
      if (item.source === "curated") await post("/api/addons", { registryId: item.id });
      else await post("/api/addons", { transportUrl: item.transportUrl });
      onToast(`${item.name} instalado`);
      reg.reload();
    } catch (e) {
      onToast(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="filters">
        <input placeholder="Filtrar por nome…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {CATEGORIES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Curados + comunidade</option>
          <option value="curated">Somente curados</option>
          <option value="community">Somente comunidade</option>
        </select>
      </div>
      <p className="muted small">
        Add-ons P2P (torrent) usam BitTorrent: verifique a legislação do seu país. Add-ons debrid exigem uma conta no serviço e são configurados na página do próprio add-on.
      </p>
      {reg.loading && <Spinner />}
      {reg.error && <ErrorBox error={reg.error} onRetry={reg.reload} />}
      {reg.data && <p className="muted small">{reg.data.total} add-ons</p>}
      <div className="addon-list">
        {reg.data?.addons.map((a) => (
          <div key={a.source + (a.id || a.transportUrl)} className="addon-card">
            {a.logo ? <img className="addon-logo" src={a.logo} alt="" /> : <div className="addon-logo fallback">{a.name.slice(0, 1)}</div>}
            <div className="addon-info">
              <div>
                <b>{a.name}</b> {a.official && <span className="tag good">oficial</span>} {a.p2p && <span className="tag warn">P2P</span>}{" "}
                {a.selfHosted && <span className="tag">auto-hospedado</span>} {a.configurationRequired && <span className="tag">requer configuração</span>}
                {a.source !== "curated" && <span className="tag">comunidade</span>}
              </div>
              <div className="muted small">{a.description}</div>
              <div className="muted small">
                {a.categories?.join(" · ")} {a.installCount > 0 && `· ${a.installCount} instalação(ões) neste servidor`}
              </div>
              {a.notes && <div className="muted small">ℹ️ {a.notes}</div>}
            </div>
            <div className="addon-actions">
              {a.homepage && (
                <a className="btn small ghost" href={a.homepage} target="_blank" rel="noreferrer">
                  Site ↗
                </a>
              )}
              {a.configurable && a.transportUrl && (
                <a className="btn small" href={a.transportUrl.replace(/manifest\.json$/, "configure")} target="_blank" rel="noreferrer">
                  Configurar ↗
                </a>
              )}
              {a.installed ? (
                <span className="tag good">instalado</span>
              ) : (
                <button className="btn small primary" disabled={!a.transportUrl || busy !== null} onClick={() => install(a)}>
                  {busy === (a.id || a.transportUrl) ? "Instalando…" : "Instalar"}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
