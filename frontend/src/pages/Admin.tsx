import { useState } from "react";
import { del, enc, errorMessage, get, patch, post } from "../api";
import { CabecaAjustes } from "../components/CabecaAjustes";
import { confirmar } from "../components/Dialogo";
import { ErrorBox, Spinner, Toast, formatBytes, useLoad } from "../components/ui";
import type { User } from "../types";

interface Stats {
  version: { version: string; commit: string; arch: string };
  schemaVersion: string;
  uptimeSeconds: number;
  users: number;
  addonInstalls: Record<string, number>;
  communityAddons: number;
  addonCache: { entries: number; max: number; hits: number; misses: number };
  torrents: { enabled: boolean; active?: number; downloadSpeed?: number; listenPort?: number };
  transcode: boolean;
  runtime: { go: string; os: string; arch: string; cpus: number; goroutines: number; heapAllocBytes: number; sysBytes: number };
}

interface Torrent {
  infoHash: string;
  name: string;
  hasMetadata: boolean;
  length: number;
  progress: number;
  downloadSpeed: number;
  peers: number;
  seeders: number;
  readers: number;
}

interface SyncResult {
  source: string;
  count: number;
  skipped: number;
  error?: string;
  syncedAt: string;
}

export default function Admin() {
  const stats = useLoad(() => get<Stats>("/api/admin/stats"), []);
  const users = useLoad(() => get<{ users: User[] }>("/api/admin/users"), []);
  const torrents = useLoad(() => get<{ torrents: Torrent[]; listenPort: number }>("/api/stream/torrents").catch(() => null), []);
  const sync = useLoad(() => get<{ sources: string[]; interval: string; lastSync: SyncResult[] }>("/api/registry/sync"), []);
  const [toast, setToast] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const act = async (fn: () => Promise<unknown>, ok: string, reload: () => void) => {
    try {
      await fn();
      setToast(ok);
      reload();
    } catch (e) {
      setToast(errorMessage(e));
    }
  };

  return (
    <div className="page">
      <CabecaAjustes titulo="Administração" />
      {stats.loading && <Spinner />}
      {stats.error && <ErrorBox error={stats.error} />}
      {stats.data && (
        <div className="stats">
          <Stat label="Versão" value={`${stats.data.version.version} (${stats.data.runtime.arch})`} />
          <Stat label="Uptime" value={`${Math.floor(stats.data.uptimeSeconds / 3600)}h ${Math.floor((stats.data.uptimeSeconds % 3600) / 60)}min`} />
          <Stat label="Usuários" value={stats.data.users} />
          <Stat label="Add-ons comunitários" value={stats.data.communityAddons} />
          <Stat label="Cache de add-ons" value={`${stats.data.addonCache.entries}/${stats.data.addonCache.max} · ${stats.data.addonCache.hits} hits`} />
          <Stat label="Torrents ativos" value={stats.data.torrents.enabled ? `${stats.data.torrents.active ?? 0} · ${formatBytes(stats.data.torrents.downloadSpeed)}/s` : "desativado"} />
          <Stat label="Transcodificação" value={stats.data.transcode ? "ffmpeg disponível" : "indisponível"} />
          <Stat label="Memória" value={`${formatBytes(stats.data.runtime.heapAllocBytes)} heap · ${stats.data.runtime.goroutines} goroutines`} />
        </div>
      )}
      <div className="toolbar">
        <button className="btn" onClick={() => act(() => post("/api/admin/cache/purge"), "Cache limpo", stats.reload)}>
          Limpar cache dos add-ons
        </button>
        <button
          className="btn"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            await act(() => post("/api/registry/sync"), "Registro comunitário sincronizado", () => {
              sync.reload();
              stats.reload();
            });
            setSyncing(false);
          }}
        >
          {syncing ? "Sincronizando…" : "Sincronizar registro comunitário"}
        </button>
      </div>

      {sync.data && (
        <section className="card">
          <h2>Registro comunitário</h2>
          <p className="muted small">Intervalo automático: {sync.data.interval === "0s" ? "desativado" : sync.data.interval}</p>
          {sync.data.sources.map((s) => {
            const r = sync.data!.lastSync.find((x) => x.source === s);
            return (
              <div key={s} className="small">
                <code>{s}</code> — {r ? (r.error ? <span className="bad-text">erro: {r.error}</span> : `${r.count} add-ons (${r.skipped} ignorados)`) : "ainda não sincronizado"}
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <h2>Usuários</h2>
        {users.error && <ErrorBox error={users.error} />}
        <table className="table">
          <thead>
            <tr>
              <th>Nome</th>
              <th>E-mail</th>
              <th>Papel</th>
              <th>Último login</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.data?.users.map((u) => (
              <tr key={u.id} className={u.disabled ? "disabled" : ""}>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td>{u.role}</td>
                <td>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("pt-BR") : "—"}</td>
                <td className="right">
                  <button className="btn small" onClick={() => act(() => patch(`/api/admin/users/${enc(u.id)}`, { role: u.role === "admin" ? "user" : "admin" }), "Papel alterado", users.reload)}>
                    {u.role === "admin" ? "Tornar usuário" : "Tornar admin"}
                  </button>
                  <button className="btn small" onClick={() => act(() => patch(`/api/admin/users/${enc(u.id)}`, { disabled: !u.disabled }), u.disabled ? "Desbloqueado" : "Bloqueado", users.reload)}>
                    {u.disabled ? "Desbloquear" : "Bloquear"}
                  </button>
                  <button className="btn small danger" onClick={async () => {
                    if (await confirmar({ titulo: `Excluir ${u.email}?`, texto: "A conta, os perfis e as listas dela somem.", ok: "Excluir", perigo: true })) void act(() => del(`/api/admin/users/${enc(u.id)}`), "Usuário excluído", users.reload);
                  }}>
                    Excluir
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Motor de torrent {torrents.data && <span className="muted small">porta {torrents.data.listenPort}</span>}</h2>
        {torrents.data === null && !torrents.loading && <p className="muted">Streaming de torrent desativado neste servidor.</p>}
        {torrents.data && torrents.data.torrents.length === 0 && <p className="muted">Nenhum torrent ativo.</p>}
        {torrents.data && torrents.data.torrents.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Progresso</th>
                <th>Velocidade</th>
                <th>Peers</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {torrents.data.torrents.map((t) => (
                <tr key={t.infoHash}>
                  <td title={t.infoHash}>{t.name || t.infoHash}</td>
                  <td>
                    {(t.progress * 100).toFixed(1)}% de {formatBytes(t.length)}
                  </td>
                  <td>{formatBytes(t.downloadSpeed)}/s</td>
                  <td>
                    {t.peers} ({t.seeders} seeds) · {t.readers} leitor(es)
                  </td>
                  <td className="right">
                    <button className="btn small danger" onClick={() => act(() => del(`/api/stream/torrents/${t.infoHash}`), "Torrent removido", torrents.reload)}>
                      Remover
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <button className="btn small" onClick={torrents.reload}>
          Atualizar
        </button>
      </section>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <div className="muted small">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}
