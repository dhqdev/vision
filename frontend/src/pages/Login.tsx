import { useState, type FormEvent } from "react";
import { API_BASE, errorMessage, get, post, setSession } from "../api";
import { useLoad } from "../components/ui";
import type { ServerInfo, TokenPair } from "../types";

interface RegisterResult extends TokenPair {
  defaultAddons?: { installed: string[]; failed: Record<string, string> };
}

export default function Login() {
  const info = useLoad(() => get<ServerInfo>("/api/info"), []);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setup = info.data?.setupRequired;
  const effectiveMode = setup ? "register" : mode;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (effectiveMode === "register") {
        const r = await post<RegisterResult>("/api/auth/register", { email, password, name });
        const failed = Object.keys(r.defaultAddons?.failed ?? {});
        if (failed.length) sessionStorage.setItem("vision.notice", `Alguns add-ons padrão não puderam ser instalados: ${failed.join(", ")}`);
        setSession(r);
      } else {
        setSession(await post<TokenPair>("/api/auth/login", { email, password }));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand big">
          <span className="logo">V</span> Vision
        </div>
        {setup ? (
          <p className="muted">Primeiro acesso: a conta criada agora será a <b>administradora</b> do servidor.</p>
        ) : (
          <div className="tabs">
            <button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>
              Entrar
            </button>
            <button type="button" className={mode === "register" ? "active" : ""} onClick={() => setMode("register")} disabled={info.data ? !info.data.registrationOpen : false}>
              Criar conta
            </button>
          </div>
        )}
        {effectiveMode === "register" && (
          <label>
            Nome
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Como quer ser chamado" autoComplete="name" />
          </label>
        )}
        <label>
          E-mail
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <label>
          Senha
          <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={effectiveMode === "register" ? "new-password" : "current-password"} />
        </label>
        {error && <div className="alert error">{error}</div>}
        <button className="btn primary" disabled={busy}>
          {busy ? "Aguarde…" : effectiveMode === "register" ? "Criar conta" : "Entrar"}
        </button>
        {info.error && <div className="alert error">API indisponível: {info.error}</div>}
        {info.data && (
          <p className="muted small center">
            Servidor {info.data.version.version} · {info.data.version.os}/{info.data.version.arch} ·{" "}
            <a href={API_BASE + "/api/docs"} target="_blank" rel="noreferrer">
              documentação da API
            </a>
          </p>
        )}
      </form>
    </div>
  );
}
