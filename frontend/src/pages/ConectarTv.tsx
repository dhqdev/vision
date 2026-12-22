/**
 * Conectar uma TV à conta: a pessoa lê o QR code da TV (ou digita o código que
 * aparece nela), confere o aparelho e confirma. O endereço curto é /tv.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { currentUser, enc, errorMessage, get, post } from "../api";
import { MarcaVision } from "../components/Marca";
import { navigate, replaceRoute, useRoute } from "../router";
import "../styles/conectar-tv.css";

interface Aparelho { code: string; device: string; sameNetwork: boolean }

const TAMANHO = 6;
const limpo = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, TAMANHO);

const TV = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="4.5" width="19" height="12.5" rx="2.4" /><path d="M8 20.5h8" />
  </svg>
);
const OK = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.6 4.6L19.4 7.3" /></svg>;

export default function ConectarTv() {
  const route = useRoute();
  const doLink = limpo(route.query.get("codigo") ?? "");
  const [codigo, setCodigo] = useState(doLink);
  const [tv, setTv] = useState<Aparelho | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [fim, setFim] = useState<"" | "conectada" | "recusada">("");
  const campo = useRef<HTMLInputElement>(null);
  const conta = currentUser();

  async function procurar(c: string) {
    if (c.length !== TAMANHO || ocupado) return;
    setOcupado(true);
    setErro("");
    try { setTv(await get<Aparelho>(`/api/auth/tv/${enc(c)}`)); }
    catch (e) { setErro(errorMessage(e)); window.setTimeout(() => campo.current?.focus(), 50); }
    finally { setOcupado(false); }
  }
  async function responder(allow: boolean) {
    if (!tv || ocupado) return;
    setOcupado(true);
    setErro("");
    try {
      await post(`/api/auth/tv/${enc(tv.code)}`, { allow });
      setFim(allow ? "conectada" : "recusada");
    } catch (e) { setErro(errorMessage(e)); setTv(null); setCodigo(""); }
    finally { setOcupado(false); }
  }
  useEffect(() => {
    if (!doLink) return;
    void procurar(doLink);
    replaceRoute("/conectar-tv"); // recarregar a página não repete um código já usado
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const outra = () => { setFim(""); setTv(null); setCodigo(""); setErro(""); };
  return (
    <main className="ctv">
      <header className="ctv-topo">
        <button type="button" onClick={() => navigate("/")} aria-label="Ir para o Vision"><MarcaVision tamanho={30} /> <span>Vision</span></button>
      </header>
      <section className="ctv-cartao" aria-live="polite">
        <div className={`ctv-icone${fim === "conectada" ? " pronto" : ""}`}>{TV}{fim === "conectada" && <i>{OK}</i>}</div>
        {fim ? (
          <>
            <h1>{fim === "conectada" ? "TV conectada" : "Pedido recusado"}</h1>
            <p>{fim === "conectada" ? "Olhe para a TV: ela já está entrando na sua conta." : "Essa TV não entrou na sua conta."}</p>
            <div className="ctv-botoes">
              <button type="button" className="ctv-botao principal" onClick={() => navigate("/")}>Ir para o Vision</button>
              <button type="button" className="ctv-botao" onClick={outra}>Conectar outra TV</button>
            </div>
          </>
        ) : tv ? (
          <>
            <h1>Conectar esta TV?</h1>
            <p>Ela vai entrar na conta <b>{conta?.email}</b>.</p>
            <dl className="ctv-dados">
              <div><dt>Aparelho</dt><dd>{tv.device}</dd></div>
              <div><dt>Código na TV</dt><dd className="ctv-codigo">{tv.code.slice(0, 3)} {tv.code.slice(3)}</dd></div>
            </dl>
            {!tv.sameNetwork && <p className="ctv-alerta">Esta TV está em outra internet. Só conecte se o código acima estiver na tela da sua TV agora.</p>}
            <div className="ctv-botoes">
              <button type="button" className="ctv-botao principal" disabled={ocupado} onClick={() => void responder(true)}>{ocupado ? "Conectando…" : "Conectar"}</button>
              <button type="button" className="ctv-botao" disabled={ocupado} onClick={() => void responder(false)}>Não fui eu</button>
            </div>
          </>
        ) : (
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void procurar(codigo); }}>
            <h1>Conectar uma TV</h1>
            <p>Abra o Vision na TV e digite aqui o código que aparece nela.</p>
            <input ref={campo} className="ctv-campo" value={codigo} autoFocus={!doLink} inputMode="text" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false}
              placeholder="KTX4M9" aria-label="Código da TV" aria-invalid={!!erro}
              onChange={(e) => { const c = limpo(e.target.value); setErro(""); setCodigo(c); if (c.length === TAMANHO && c !== codigo) void procurar(c); }} />
            {erro && <p className="ctv-erro" role="alert">{erro}</p>}
            <div className="ctv-botoes">
              <button type="submit" className="ctv-botao principal" disabled={ocupado || codigo.length !== TAMANHO}>{ocupado ? "Procurando a TV…" : "Continuar"}</button>
              <button type="button" className="ctv-botao" onClick={() => navigate("/instalar")}>Ainda não tenho o Vision na TV</button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
