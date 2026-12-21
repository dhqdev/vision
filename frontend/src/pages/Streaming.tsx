/**
 * A página de um serviço de streaming: o logo, Filmes | Séries e os títulos
 * mais populares dele no Brasil (do TMDB), que abrem a ficha de sempre.
 */
import { useEffect, useState } from "react";
import { errorMessage, get } from "../api";
import { EsqueletoGrade } from "../components/Carregando";
import { Segmentado } from "../components/Segmentado";
import { LogoDoServico, nomeDoServico, useServicos } from "../components/Streamings";
import { Tela } from "../components/shell/Tela";
import { ErrorBox } from "../components/ui";
import { goBack, replaceRoute, withQuery, type Route } from "../router";
import { Capa } from "./Discover";
import type { MetaPreview } from "../types";
import "../styles/vod.css";
import "../styles/telas-vs.css";

const TIPOS = [{ valor: "movie", nome: "Filmes" }, { valor: "series", nome: "Séries" }] as const;

export default function Streaming({ route }: { route: Route }) {
  const id = Number(route.parts[1]);
  const tipo = route.query.get("type") === "series" ? "series" : "movie";
  const servicos = useServicos();
  const s = servicos?.find((x) => x.id === id);
  // A lista e a página valem para um serviço e um tipo: trocar de tipo volta à página 1 sem pedir a 2 do outro.
  const chave = `${id}/${tipo}`;
  const [lista, setLista] = useState<{ chave: string; itens: MetaPreview[] }>({ chave, itens: [] });
  const [pag, setPag] = useState({ chave, n: 1 });
  const itens = lista.chave === chave ? lista.itens : [];
  const pagina = pag.chave === chave ? pag.n : 1;
  const [mais, setMais] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const [passando, setPassando] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro(null);
    get<{ items: MetaPreview[]; hasMore: boolean }>(withQuery(`/api/providers/${id}/titles`, { type: tipo, page: pagina }))
      .then((r) => {
        if (!vivo) return;
        setLista((l) => {
          const antes = pagina === 1 || l.chave !== chave ? [] : l.itens;
          return { chave, itens: [...antes, ...r.items.filter((m) => !antes.some((x) => x.id === m.id))] };
        });
        setMais(r.hasMore);
      })
      .catch((e) => vivo && setErro(errorMessage(e)))
      .finally(() => vivo && setCarregando(false));
    return () => { vivo = false; };
  }, [id, tipo, chave, pagina, vez]);

  const nome = s ? nomeDoServico(s) : "Streaming";
  const fundo = passando ?? itens.find((m) => m.background)?.background ?? null;
  return (
    <Tela className="tela-catalogo tela-streaming">
      <div className="vod-catalog">
        <div className="vod-fundo-destaque" aria-hidden="true">
          {fundo && <img key={fundo} src={fundo} alt="" referrerPolicy="no-referrer" className={passando ? "" : "idle"} />}
          <div className="vod-fundo-destaque-veu-horiz" />
          <div className="vod-fundo-destaque-veu-vert" />
        </div>
        <header className="st-topo">
          <button type="button" className="vs-voltar-secao" onClick={() => goBack("/")}>‹ Início</button>
          <div className="st-topo-linha">
            {s && <LogoDoServico s={s} className="grande" />}
            <div className="st-topo-texto">
              <h1 className="tela-titulo">{nome}</h1>
              <p className="tela-sub">Os mais vistos no Brasil agora</p>
            </div>
          </div>
          <Segmentado rotulo="Tipo" valor={tipo} opcoes={TIPOS} aoEscolher={(t) => replaceRoute(withQuery(`/streaming/${id}`, { type: t === "series" ? "series" : undefined }))} />
        </header>
        <div className="vod-conteudo-grade">
          {erro && <ErrorBox error={erro} onRetry={() => setVez((v) => v + 1)} />}
          {itens.length > 0 && (
            <div className="vod-grade-cards">
              {itens.map((m) => <Capa key={`${m.type}/${m.id}`} m={m} aoPassar={setPassando} />)}
            </div>
          )}
          {carregando && <EsqueletoGrade quantos={pagina === 1 ? 18 : 6} rotulo="Carregando os títulos" formato="capa" />}
          {!carregando && !erro && itens.length === 0 && <p className="vod-aviso">Nada por aqui agora.</p>}
          {!carregando && mais && (
            <div className="vs-paginas">
              <button type="button" className="st-mais" onClick={() => setPag({ chave, n: pagina + 1 })}>Carregar mais</button>
            </div>
          )}
        </div>
      </div>
    </Tela>
  );
}
