import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { del, enc, errorMessage, get, patch, post, put } from "../api";
import { Empty, ErrorBox, Spinner, Toast, useLoad } from "../components/ui";
import type { AddonHealth, RegistryCategory, RegistryCheck, RegistryHealth, SystemAddon, SystemSummary } from "../types";

// Super admin panel: the add-ons active for every user, their health
// (HTTP status of the manifest, latency, sample stream request, uptime) and a
// check of the whole catalog to see which add-ons are up right now.

export default function SuperAdmin() {
  const [toast, setToast] = useState<string | null>(null);
  const cats = useLoad(() => get<{ categories: RegistryCategory[] }>("/api/registry/categories"), []);
  const labels = useMemo(() => Object.fromEntries((cats.data?.categories ?? []).map((c) => [c.id, c.label])), [cats.data]);
  const [systemVersion, setSystemVersion] = useState(0);
  return (
    <div className="page">
      <h1>Super Admin</h1>
      <p className="muted">
        Os <b>add-ons do sistema</b> ficam ativos para todos os usuários, antes dos add-ons pessoais de cada um. A saúde de cada um é verificada automaticamente
        (manifest com HTTP 200, tempo de resposta e um pedido de streams de teste).
      </p>
      <SystemAddons onToast={setToast} version={systemVersion} />
      <CatalogCheck onToast={setToast} labels={labels} onSystemChange={() => setSystemVersion((v) => v + 1)} />
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function ago(iso?: string): string {
  if (!iso) return "nunca";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `há ${s}s`;
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} d`;
}

function host(u: string): string {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
}

function HealthBadge({ h }: { h: AddonHealth }) {
  switch (h.state) {
    case "online":
      return <span className="tag good">{h.status} · online</span>;
    case "degraded":
      return <span className="tag warn">{h.status} · streams com erro</span>;
    case "offline":
      return (
        <span className="tag bad" title={h.error}>
          {h.status || "sem resposta"} · offline
        </span>
      );
    default:
      return <span className="tag">não verificado</span>;
  }
}

function StreamTest({ h }: { h: AddonHealth }) {
  if (!h.checkedAt || h.state === "offline") return <span className="muted">—</span>;
  if (!h.streamTested) return <span className="muted small">não se aplica</span>;
  if (h.streamStatus !== 200) return <span className="tag warn">HTTP {h.streamStatus || "erro"}</span>;
  return (
    <span className={"tag " + (h.streamCount > 0 ? "good" : "warn")} title={`${h.streamLatencyMs} ms`}>
      {h.streamCount} stream(s)
    </span>
  );
}

function SystemAddons({ onToast, version }: { onToast: (m: string) => void; version: number }) {
  const list = useLoad(() => get<{ summary: SystemSummary; addons: SystemAddon[] }>("/api/superadmin/addons"), [version]);
  const [busy, setBusy] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");

  const act = async (id: string, fn: () => Promise<unknown>, ok: string): Promise<boolean> => {
    setBusy(id);
    try {
      await fn();
      onToast(ok);
      list.reload();
      return true;
    } catch (e) {
      onToast(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await act("add", () => post("/api/superadmin/addons", { transportUrl: url, note }), "Add-on ativado para todos")) {
      setUrl("");
      setNote("");
    }
  }

  const addons = list.data?.addons ?? [];
  const sum = list.data?.summary;
  const move = (i: number, d: number) => {
    const keys = addons.map((a) => a.key);
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    act("order", () => put("/api/superadmin/addons/order", { keys }), "Ordem atualizada");
  };
  const editUrl = (a: SystemAddon) => {
    const nu = window.prompt(
      `Nova URL do manifest de ${a.name}.\nUse depois de configurar o add-on (a página de configuração gera uma URL nova com as suas opções/chaves).`,
      a.transportUrl,
    );
    if (nu && nu.trim() !== a.transportUrl) act(a.key, () => patch(`/api/superadmin/addons/${enc(a.key)}`, { transportUrl: nu.trim() }), "URL atualizada");
  };
  const editNote = (a: SystemAddon) => {
    const n = window.prompt(`Anotação para ${a.name}:`, a.note);
    if (n !== null) act(a.key, () => patch(`/api/superadmin/addons/${enc(a.key)}`, { note: n }), "Anotação salva");
  };

  return (
    <section className="card">
      <div className="row-head">
        <h2>Add-ons do sistema</h2>
        <button className="btn primary" disabled={busy !== null} onClick={() => act("all", () => post("/api/superadmin/addons/check"), "Verificação concluída")}>
          {busy === "all" ? "Verificando…" : "Verificar todos agora"}
        </button>
      </div>
      {sum && (
        <div className="stats">
          <Stat label="Add-ons do sistema" value={`${sum.enabled} ativos de ${sum.total}`} />
          <Stat label="Online (HTTP 200)" value={<span className="good-text">{sum.online}</span>} />
          <Stat label="Streams com erro" value={<span className="warn-text">{sum.degraded}</span>} />
          <Stat label="Offline" value={<span className="bad-text">{sum.offline}</span>} />
          <Stat
            label="Última verificação"
            value={`${ago(sum.lastCheckAt)}${sum.checkIntervalSecs > 0 ? ` · automática a cada ${Math.round(sum.checkIntervalSecs / 60)} min` : " · automática desligada"}`}
          />
        </div>
      )}
      {list.loading && !list.data && <Spinner />}
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {list.data && addons.length === 0 && <Empty>Nenhum add-on do sistema. Adicione pela URL abaixo ou pelo catálogo.</Empty>}
      {addons.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Add-on</th>
                <th>Status</th>
                <th>Resposta</th>
                <th>Teste de streams</th>
                <th>Disponibilidade</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {addons.map((a, i) => (
                <tr key={a.key} className={a.enabled ? "" : "disabled"}>
                  <td className="nowrap">
                    <button className="btn small ghost" onClick={() => move(i, -1)} disabled={i === 0 || busy !== null} title="Subir prioridade">
                      ↑
                    </button>
                    <button className="btn small ghost" onClick={() => move(i, 1)} disabled={i === addons.length - 1 || busy !== null} title="Descer prioridade">
                      ↓
                    </button>
                  </td>
                  <td>
                    <div className="addon-cell">
                      {a.logo ? <img className="addon-logo small" src={a.logo} alt="" /> : <div className="addon-logo small fallback">{a.name.slice(0, 1)}</div>}
                      <div>
                        <b>{a.name}</b> {a.version && <span className="muted small">v{a.version}</span>} {a.protected && <span className="tag">protegido</span>}
                        {!a.enabled && <span className="tag">desativado</span>}
                        <div className="muted small" title={a.transportUrl}>
                          {host(a.transportUrl)} · {a.types.join(", ")} · {a.resources.join(", ")}
                        </div>
                        {a.note && <div className="small">📝 {a.note}</div>}
                        {a.health.error && <div className="bad-text small">{a.health.error}</div>}
                      </div>
                    </div>
                  </td>
                  <td>
                    <HealthBadge h={a.health} />
                    <div className="muted small">{ago(a.health.checkedAt)}</div>
                  </td>
                  <td className="nowrap">{a.health.checkedAt ? `${a.health.latencyMs} ms` : "—"}</td>
                  <td>
                    <StreamTest h={a.health} />
                  </td>
                  <td className="nowrap">
                    {a.health.uptime >= 0 ? `${a.health.uptime.toFixed(0)}%` : "—"}
                    <div className="muted small">
                      {a.health.checksOk}/{a.health.checksTotal} · último OK {ago(a.health.lastOkAt)}
                    </div>
                  </td>
                  <td className="right">
                    <button className="btn small" disabled={busy !== null} onClick={() => act(a.key, () => post(`/api/superadmin/addons/${enc(a.key)}/check`), `${a.name} verificado`)}>
                      {busy === a.key ? "…" : "Verificar"}
                    </button>
                    {a.configureUrl && (
                      <a className="btn small" href={a.configureUrl} target="_blank" rel="noreferrer">
                        Configurar ↗
                      </a>
                    )}
                    <button className="btn small" disabled={busy !== null} onClick={() => editUrl(a)}>
                      URL
                    </button>
                    <button className="btn small" disabled={busy !== null} onClick={() => editNote(a)}>
                      Nota
                    </button>
                    {!a.protected && (
                      <button
                        className="btn small"
                        disabled={busy !== null}
                        onClick={() => act(a.key, () => patch(`/api/superadmin/addons/${enc(a.key)}`, { enabled: !a.enabled }), a.enabled ? "Desativado para todos" : "Ativado para todos")}
                      >
                        {a.enabled ? "Desativar" : "Ativar"}
                      </button>
                    )}
                    {!a.protected && (
                      <button
                        className="btn small danger"
                        disabled={busy !== null}
                        onClick={() => confirm(`Remover ${a.name} do sistema? Ele deixa de valer para todos os usuários.`) && act(a.key, () => del(`/api/superadmin/addons/${enc(a.key)}`), "Removido")}
                      >
                        Remover
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form className="inline-form add-system" onSubmit={add}>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="URL do manifest (https://…/manifest.json ou stremio://…)" required />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anotação (opcional)" />
        <button className="btn primary" disabled={busy !== null || !url}>
          {busy === "add" ? "Adicionando…" : "Adicionar para todos"}
        </button>
      </form>
      <p className="muted small">
        Para add-ons configuráveis (Torrentio com debrid, MediaFusion, Ratings…): abra “Configurar ↗”, gere a URL com as suas opções e cole em “URL”. A URL completa
        só aparece aqui; os usuários veem apenas o nome do add-on.
      </p>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="stat">
      <div className="muted small">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}

function CatalogCheck({ onToast, labels, onSystemChange }: { onToast: (m: string) => void; labels: Record<string, string>; onSystemChange: () => void }) {
  const st = useLoad(() => get<RegistryCheck>("/api/superadmin/catalog/check"), []);
  const [category, setCategory] = useState("");
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [activated, setActivated] = useState<Set<string>>(new Set());
  const running = st.data?.running ?? false;
  const { reload } = st;

  // Poll while a check is running.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(reload, 2000);
    return () => clearInterval(t);
  }, [running, reload]);

  async function start() {
    try {
      await post("/api/superadmin/catalog/check");
      reload();
    } catch (e) {
      onToast(errorMessage(e));
    }
  }

  async function activate(it: RegistryHealth) {
    setBusy(it.id);
    try {
      await post("/api/superadmin/addons", { registryId: it.id });
      onToast(`${it.name} ativado para todos`);
      setActivated((prev) => new Set(prev).add(it.id));
      onSystemChange();
    } catch (e) {
      onToast(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const data = st.data;
  const checked = Boolean(data?.checkedAt || data?.startedAt);
  const byCat = Object.entries(data?.byCategory ?? {}).sort((a, b) => (labels[a[0]] ?? a[0]).localeCompare(labels[b[0]] ?? b[0]));
  const items = (data?.items ?? []).filter(
    (it) =>
      (!category || it.categories.includes(category)) &&
      (!onlyOnline || it.online) &&
      (!q || it.name.toLowerCase().includes(q.toLowerCase()) || it.id.includes(q.toLowerCase())),
  );
  const pct = data && data.total > 0 ? Math.round(((data.done ?? 0) * 100) / data.total) : 0;

  return (
    <section className="card">
      <div className="row-head">
        <h2>Catálogo: quem está no ar</h2>
        <button className="btn primary" disabled={running} onClick={start}>
          {running ? `Verificando… ${pct}%` : "Verificar catálogo inteiro"}
        </button>
      </div>
      <p className="muted small">
        Testa o manifest de todos os add-ons do catálogo ({data?.total ?? "…"}: os mais usados + a lista da comunidade do stremio-addons.net) a partir deste
        servidor. Leva cerca de 1 minuto.
      </p>
      {st.error && <ErrorBox error={st.error} onRetry={reload} />}
      {running && (
        <div className="progress">
          <div style={{ width: pct + "%" }} />
        </div>
      )}
      {data && !checked && <Empty>Nenhuma verificação ainda. Clique em “Verificar catálogo inteiro”.</Empty>}
      {data && checked && (
        <>
          <div className="stats">
            <Stat label="No ar" value={`${data.online ?? 0} de ${data.done ?? 0} verificados`} />
            <Stat label="Verificado" value={running ? "em andamento…" : ago(data.checkedAt)} />
          </div>
          {byCat.length > 0 && (
            <div className="chips">
              <button className={"chip" + (category === "" ? " active" : "")} onClick={() => setCategory("")}>
                Todas
              </button>
              {byCat.map(([c, [on, total]]) => (
                <button key={c} className={"chip" + (category === c ? " active" : "")} onClick={() => setCategory(c)}>
                  {labels[c] ?? c} <span className={on >= 10 ? "good-text" : on > 0 ? "warn-text" : "bad-text"}>{on}</span>/{total}
                </button>
              ))}
            </div>
          )}
          <div className="filters inline">
            <input placeholder="Filtrar por nome…" value={q} onChange={(e) => setQ(e.target.value)} />
            <label className="check">
              <input type="checkbox" checked={onlyOnline} onChange={(e) => setOnlyOnline(e.target.checked)} /> Somente no ar
            </label>
            <span className="muted small">{items.length} add-ons</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Add-on</th>
                  <th>Status</th>
                  <th>Resposta</th>
                  <th>Categorias</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.source + it.id}>
                    <td>
                      <b>{it.name}</b> {it.version && <span className="muted small">v{it.version}</span>} {it.source !== "curated" && <span className="tag">comunidade</span>}
                      {it.configurationRequired && <span className="tag">requer configuração</span>}
                      {it.selfHosted && <span className="tag">auto-hospedado</span>}
                      <div className="muted small">
                        {it.transportUrl ? host(it.transportUrl) : it.selfHosted ? "precisa de instância própria" : "pegue a URL do manifest no Site ↗ e cole em “Adicionar para todos”"}
                      </div>
                    </td>
                    <td>
                      {!it.transportUrl ? (
                        <span className="muted small">—</span>
                      ) : it.status === 0 && !it.error ? (
                        <span className="muted small">{running ? "na fila…" : "—"}</span>
                      ) : it.online ? (
                        <span className="tag good">{it.status} · no ar</span>
                      ) : (
                        <span className="tag bad" title={it.error}>
                          {it.status || "sem resposta"} · fora
                        </span>
                      )}
                      {it.error && <div className="muted small clamp">{it.error}</div>}
                    </td>
                    <td className="nowrap">{it.latencyMs > 0 ? `${it.latencyMs} ms` : "—"}</td>
                    <td className="small">{it.categories.map((c) => labels[c] ?? c).join(" · ")}</td>
                    <td className="right">
                      {it.homepage && (
                        <a className="btn small ghost" href={it.homepage} target="_blank" rel="noreferrer">
                          Site ↗
                        </a>
                      )}
                      {it.configurable && it.transportUrl && (
                        <a className="btn small" href={it.transportUrl.replace(/manifest\.json$/, "configure")} target="_blank" rel="noreferrer">
                          Configurar ↗
                        </a>
                      )}
                      {it.inSystem || activated.has(it.id) ? (
                        <span className="tag good">ativo para todos</span>
                      ) : (
                        it.transportUrl &&
                        !it.configurationRequired && (
                          <button className="btn small primary" disabled={busy !== null || !it.online} title={it.online ? "" : "Fora do ar na última verificação"} onClick={() => activate(it)}>
                            {busy === it.id ? "Ativando…" : "Ativar para todos"}
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
