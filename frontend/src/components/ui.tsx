import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage } from "../api";
import { href } from "../router";
import type { MetaPreview } from "../types";
import "../styles/toast.css";

/** Loads data with loading/error state; reload() re-runs the loader. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const run = useCallback(() => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    loader()
      .then((d) => id === seq.current && setData(d))
      .catch((e) => id === seq.current && setError(errorMessage(e)))
      .finally(() => id === seq.current && setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(run, [run]);
  return { data, error, loading, reload: run, setData };
}

export function Spinner({ label = "Carregando…" }: { label?: string }) {
  return (
    <div className="spinner">
      <span className="dot" /> {label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="alert error">
      <span>{error}</span>
      {onRetry && (
        <button className="btn small" onClick={onRetry}>
          Tentar novamente
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function PosterCard({ item, subtitle }: { item: MetaPreview; subtitle?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  const landscape = item.posterShape === "landscape";
  const square = item.posterShape === "square";
  return (
    <a className={"poster-card" + (landscape ? " landscape" : square ? " square" : "")} href={href("detail", item.type, item.id)} title={item.name}>
      <div className="poster">
        {item.poster && !broken ? (
          <img src={item.poster} alt="" loading="lazy" onError={() => setBroken(true)} />
        ) : (
          <div className="poster-fallback">{item.name.slice(0, 2).toUpperCase()}</div>
        )}
        {item.imdbRating && <span className="rating">★ {item.imdbRating}</span>}
      </div>
      <div className="poster-title">{item.name}</div>
      <div className="poster-sub">{subtitle ?? item.releaseInfo}</div>
    </a>
  );
}

export function Row({ title, extra, children }: { title: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="row">
      <div className="row-head">
        <h2>{title}</h2>
        {extra}
      </div>
      <div className="row-items">{children}</div>
    </section>
  );
}

export function formatBytes(n?: number): string {
  if (!n) return "";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export const TYPE_LABELS: Record<string, string> = {
  movie: "Filmes",
  series: "Séries",
  anime: "Animes",
  channel: "Canais",
  tv: "TV",
  other: "Outros",
};

export function typeLabel(t: string): string {
  return TYPE_LABELS[t] ?? t;
}

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 3500);
    return () => clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  const tipo = /erro|falh|não foi|não consegui|inválid|negad/i.test(message) ? "error" : "success";
  return (
    <div className={`toast toast-${tipo}`} onClick={onDone} role="status">
      <div className="toast-icon">
        {tipo === "error" ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="m15 9-6 6M9 9l6 6" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.1V12a10 10 0 1 1-5.9-9.1" /><path d="M22 4 12 14l-3-3" /></svg>
        )}
      </div>
      <span className="toast-message">{message}</span>
    </div>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt("Copie o link:", text);
    return false;
  }
}
