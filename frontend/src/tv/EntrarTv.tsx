/**
 * Entrar no Vision pela TV. O jeito normal é sem digitar: a TV mostra um código
 * (e o QR dele) e espera alguém confirmar no celular (pages/ConectarTv.tsx).
 * Quem preferir usa e-mail e senha.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { buildQrSvg } from "../admin/qrCode";
import { ApiError, errorMessage, post, setSession } from "../api";
import type { TokenPair } from "../types";
import { CenaTv, ClimaTv, MarcaTv } from "./ClimaTv";
import { siteDeVerdade } from "./ponte";

interface Pedido { code: string; secret: string; expiresIn: number; interval: number }

/** O código em dois pedaços, para ler do sofá: "KTX 4M9". */
const emPedacos = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

/** Pede um código e fica perguntando se já confirmaram; vencido ou recusado, pede outro. */
function useCodigo(ligado: boolean) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [aviso, setAviso] = useState("");
  useEffect(() => {
    if (!ligado) return;
    let vivo = true;
    let relogio = 0;
    const depois = (ms: number, f: () => void) => { if (vivo) relogio = window.setTimeout(f, ms); };
    const pedir = async () => {
      try {
        const p = await post<Pedido>("/api/auth/tv");
        if (!vivo) return;
        setPedido(p);
        depois(p.interval * 1000, () => void perguntar(p));
      } catch (e) {
        if (!vivo) return;
        setPedido(null);
        setAviso(errorMessage(e));
        depois(6000, () => void pedir());
      }
    };
    const perguntar = async (p: Pedido) => {
      try {
        const r = await post<TokenPair & { status?: string }>("/api/auth/tv/token", { secret: p.secret });
        if (!vivo) return;
        setAviso("");
        if (r.accessToken) { setSession(r); return; }
      } catch (e) {
        if (!vivo) return;
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 410 || status === 403) {
          setAviso(status === 410 ? "" : e instanceof ApiError && e.code === "account_disabled" ? errorMessage(e) : "O pedido foi recusado no celular. Este é um código novo.");
          void pedir();
          return;
        }
        setAviso(status === 429 ? "" : errorMessage(e)); // a internet piscou: continua perguntando
      }
      depois(p.interval * 1000, () => void perguntar(p));
    };
    void pedir();
    return () => { vivo = false; window.clearTimeout(relogio); };
  }, [ligado]);
  return { pedido, aviso };
}

export function EntrarTv() {
  const [comSenha, setComSenha] = useState(false);
  const { pedido, aviso } = useCodigo(!comSenha);
  const site = siteDeVerdade();
  return (
    <div className="tv-tela tv-entrar">
      <div className="tv-entrar-marca"><MarcaTv tamanho={84} /><span>Vision</span></div>
      {comSenha ? <ComSenha aoVoltar={() => setComSenha(false)} /> : (
        <div className="tv-entrar-codigo">
          <div className="tv-entrar-qr" aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: pedido ? buildQrSvg(`${site}/tv?codigo=${pedido.code}`, 420) : "" }} />
          <div className="tv-entrar-passos">
            <h1>Entre pelo celular</h1>
            <p><b>1</b><span>Aponte a câmera do celular para o código ao lado, ou abra <strong>{site.replace(/^https?:\/\//, "")}/tv</strong></span></p>
            <p><b>2</b><span>Confira se este código aparece no celular:</span></p>
            <div className="tv-entrar-letras" role="status">{pedido ? emPedacos(pedido.code) : "··· ···"}</div>
            <p><b>3</b><span>Toque em <strong>Conectar</strong>. A TV entra sozinha.</span></p>
            {aviso && <p className="tv-entrar-erro" role="alert">{aviso}</p>}
            <button type="button" className="tv-botao" onClick={() => setComSenha(true)} data-tv-inicio="">Entrar com e-mail e senha</button>
          </div>
        </div>
      )}
      <CenaTv />
      {/* Aqui dentro, para o código ficar por cima do que cai (z-index, em styles/tv.css). */}
      <ClimaTv />
    </div>
  );
}

function ComSenha({ aoVoltar }: { aoVoltar: () => void }) {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const volta = useRef(aoVoltar);
  volta.current = aoVoltar;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      volta.current();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);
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
    <form className="tv-entrar-conta" onSubmit={entrar} noValidate>
      <h1>Entrar na sua conta</h1>
      <label><span>E-mail</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="off" data-tv-inicio="" /></label>
      <label><span>Senha</span><input type={ver ? "text" : "password"} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" autoCapitalize="off" /></label>
      <button type="button" className="tv-entrar-ver" aria-pressed={ver} onClick={() => setVer((v) => !v)}>{ver ? "Esconder a senha" : "Mostrar a senha"}</button>
      {erro && <p className="tv-entrar-erro" role="alert">{erro}</p>}
      <button type="submit" className="tv-botao principal" disabled={!email.trim() || !senha}>{indo ? "Entrando…" : "Entrar"}</button>
      <button type="button" className="tv-botao" onClick={aoVoltar}>Entrar pelo celular</button>
    </form>
  );
}
