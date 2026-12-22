import { useState, type FormEvent } from "react";
import { API_BASE, errorMessage, get, post, setSession } from "../api";
import { MarcaVision } from "../components/Marca";
import { useLoad } from "../components/ui";
import { navigate, useRoute } from "../router";
import "../landing/landing-min.css";
import "../styles/login.css";
import type { ServerInfo, TokenPair } from "../types";
import { marcarOnboarding } from "../onboarding/estado";

interface RegisterResult extends TokenPair {
  defaultAddons?: { installed: string[]; failed: Record<string, string> };
}

export default function Login() {
  const info = useLoad(() => get<ServerInfo>("/api/info"), []);
  const route = useRoute();
  const [mode, setMode] = useState<"login" | "register">(() => (route.query.get("conta") === "criar" ? "register" : "login"));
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
        marcarOnboarding(email, name);
        const failed = Object.keys(r.defaultAddons?.failed ?? {});
        if (failed.length) sessionStorage.setItem("vision.notice", "Alguns catálogos ainda estão sendo preparados. Se algo faltar, volte em instantes.");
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
    <div className="lm vs-login">
      <ParedeLogin />
      <a href="#/" className="vs-login-voltar" onClick={(e) => { e.preventDefault(); navigate("/"); }} aria-label="Voltar à apresentação">
        <MarcaVision tamanho={34} /> <span>Vision</span>
      </a>
      <form className="vs-login-cartao lm-entra" onSubmit={submit}>
        <MarcaVision tamanho={56} className="vs-login-marca" />
        <h1>{setup ? "Bem-vindo ao Vision" : effectiveMode === "register" ? "Criar sua conta" : "Entrar no Vision"}</h1>
        <p className="vs-login-sub">
          {setup
            ? "Primeiro acesso: a conta criada agora será a administradora do servidor."
            : route.parts[0] === "conectar-tv" ? "Entre na sua conta para conectar a TV."
            : effectiveMode === "register" ? "Leva menos de um minuto." : "Filmes e séries dos seus add-ons, em qualquer tela."}
        </p>
        {!setup && (
          <div className="vs-login-abas" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>
              Entrar
            </button>
            <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "on" : ""} onClick={() => setMode("register")}
              disabled={info.data ? !info.data.registrationOpen : false} title={info.data && !info.data.registrationOpen ? "O cadastro está fechado neste servidor" : undefined}>
              Criar conta
            </button>
          </div>
        )}
        {effectiveMode === "register" && (
          <label className="vs-campo">
            <span>Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Como quer ser chamado" autoComplete="name" />
          </label>
        )}
        <label className="vs-campo">
          <span>E-mail</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="voce@exemplo.com" />
        </label>
        <label className="vs-campo">
          <span>Senha</span>
          <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={effectiveMode === "register" ? "new-password" : "current-password"} placeholder={effectiveMode === "register" ? "No mínimo 8 caracteres" : ""} />
        </label>
        {error && <div className="vs-login-erro" role="alert">{error}</div>}
        {info.error && <div className="vs-login-erro" role="alert">Servidor indisponível: {info.error}</div>}
        <button className="lm-botao lm-botao-claro vs-login-botao" disabled={busy}>
          {busy ? <span className="vs-login-girando" aria-label="Aguarde" /> : effectiveMode === "register" ? "Criar conta" : "Entrar"}
        </button>
        {info.data && (
          <p className="vs-login-rodape">
            Servidor {info.data.version.version} ·{" "}
            <a href={API_BASE + "/api/docs"} target="_blank" rel="noreferrer">documentação da API</a>
          </p>
        )}
      </form>
    </div>
  );
}

const CAPAS = ["noite-fria", "a-travessia", "ultimo-verao", "horizonte", "ecos", "raizes", "mare-alta", "vermelho", "orbita", "neon", "gelo", "cidade-alta", "duna-azul", "fuga", "ouro-velho", "ilha"];

/** A parede de capas da apresentação, mais escura, atrás do cartão de vidro. */
function ParedeLogin() {
  return (
    <div className="lm-parede vs-login-parede" aria-hidden="true">
      <div className="lm-parede-plano">
        {Array.from({ length: 7 }, (_, c) => {
          const capas = Array.from({ length: 6 }, (_, k) => (c * 5 + k * 3) % CAPAS.length);
          return (
            <div key={c} className={`lm-coluna ${c % 2 ? "sobe" : "desce"}`} style={{ animationDuration: `${52 + (c % 3) * 9}s` }}>
              {[...capas, ...capas].map((i, k) => (
                <span key={k} className="lm-capa"><img src={`${import.meta.env.BASE_URL}img/capas/${CAPAS[i]}.webp`} alt="" loading="lazy" decoding="async" draggable={false} /></span>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
