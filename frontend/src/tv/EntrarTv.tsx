/** Entrar no Vision pela TV: e-mail e senha com o teclado dela. */
import { useState, type FormEvent } from "react";
import { errorMessage, post, setSession } from "../api";
import { MarcaVision } from "../components/Marca";
import type { TokenPair } from "../types";

export function EntrarTv() {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (indo) return;
    setIndo(true);
    setErro("");
    try { setSession(await post<TokenPair>("/api/auth/login", { email: email.trim(), password: senha })); }
    catch (er) { setErro(errorMessage(er)); }
    finally { setIndo(false); }
  }
  return (
    <div className="tv-tela tv-entrar">
      <div className="tv-entrar-marca"><MarcaVision tamanho={64} /><span>Vision</span></div>
      <form className="tv-entrar-conta" onSubmit={entrar} noValidate>
        <h1>Entrar na sua conta</h1>
        <label><span>E-mail</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="off" data-tv-inicio="" /></label>
        <label><span>Senha</span><input type={ver ? "text" : "password"} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" autoCapitalize="off" /></label>
        <button type="button" className="tv-entrar-ver" aria-pressed={ver} onClick={() => setVer((v) => !v)}>{ver ? "Esconder a senha" : "Mostrar a senha"}</button>
        {erro && <p className="tv-entrar-erro" role="alert">{erro}</p>}
        <button type="submit" className="tv-botao principal" disabled={!email.trim() || !senha}>{indo ? "Entrando…" : "Entrar"}</button>
      </form>
    </div>
  );
}
