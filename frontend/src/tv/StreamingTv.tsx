/** Um serviço de streaming na TV: o logo, Filmes | Séries e os mais vistos dele no Brasil. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorMessage, get } from "../api";
import { LogoDoServico, nomeDoServico, useServicos } from "../components/Streamings";
import { useBiblioteca } from "../lib/biblioteca";
import { replaceRoute, withQuery, type Route } from "../router";
import type { MetaPreview } from "../types";
import { GradeTv } from "./GradeTv";
import { cartaoDe } from "./InicioTv";
import { useOpcoes } from "./OpcoesTv";
import { Pilulas } from "./Pilulas";

export function StreamingTv({ route }: { route: Route }) {
  useBiblioteca();
  const id = Number(route.parts[1]);
  const tipo = route.query.get("type") === "series" ? "series" : "movie";
  const s = useServicos()?.find((x) => x.id === id);
  const { abrir, painel } = useOpcoes();
  const [vez, setVez] = useState(0);
  const de = `${id}/${tipo}/${vez}`;
  const [e, setE] = useState<{ de: string; itens: MetaPreview[]; pagina: number; mais: boolean; erro: string | null }>({ de, itens: [], pagina: 0, mais: true, erro: null });
  const a = e.de === de ? e : { de, itens: [] as MetaPreview[], pagina: 0, mais: true, erro: null as string | null };
  const pedindo = useRef("");
  const pedir = useCallback((pagina: number) => {
    const k = `${de}/${pagina}`;
    if (pedindo.current === k) return;
    pedindo.current = k;
    get<{ items: MetaPreview[]; hasMore: boolean }>(withQuery(`/api/providers/${id}/titles`, { type: tipo, page: pagina }))
      .then((r) => setE((x) => {
        const antes = x.de === de ? x.itens : [];
        return { de, itens: [...antes, ...r.items.filter((m) => !antes.some((y) => y.id === m.id))], pagina, mais: r.hasMore, erro: null };
      }))
      .catch((er) => setE((x) => ({ de, itens: x.de === de ? x.itens : [], pagina, mais: false, erro: errorMessage(er) })));
  }, [de, id, tipo]);
  useEffect(() => { pedir(1); }, [pedir]);
  const cartoes = useMemo(() => a.itens.map((m) => cartaoDe(m, abrir)), [a.itens, abrir]);
  const ir = (t: string) => replaceRoute(withQuery(`/streaming/${id}`, { type: t === "series" ? "series" : undefined }));
  return (
    <>
      <GradeTv
        topo={<><div className="tv-grade-marca">{s && <LogoDoServico s={s} />}<h1>{s ? nomeDoServico(s) : "Streaming"}<small>Os mais vistos no Brasil agora</small></h1></div>
          <Pilulas rotulo="Tipo" itens={[{ id: "movie", nome: "Filmes", ativa: tipo === "movie", aoEscolher: () => ir("movie") }, { id: "series", nome: "Séries", ativa: tipo === "series", aoEscolher: () => ir("series") }]} /></>}
        base={290} itens={cartoes} carregando={a.mais && !a.erro} aoFim={() => { if (a.mais && a.pagina) pedir(a.pagina + 1); }}
        vazio={a.erro
          ? <><h2>Não deu para carregar agora</h2><p>{a.erro}</p><button type="button" className="tv-botao principal" onClick={() => setVez((v) => v + 1)}>Tentar de novo</button></>
          : <h2>Nada por aqui agora</h2>}
      />
      {painel}
    </>
  );
}
