/** Minha lista na TV: o Continuar assistindo e tudo o que foi guardado. As mesmas rotas do site (/api/library). */
import { useMemo, useState } from "react";
import { enc, post } from "../api";
import { rotuloTipo } from "../components/Cartoes";
import { abrirTitulo, assistir } from "../lib/abrir";
import { naLista, useBiblioteca } from "../lib/biblioteca";
import { chaveDe, fracaoAssistida, rotuloEpisodio, videoGuardado } from "../lib/inicio";
import { mudarLembrado, useLembrado } from "../lib/lembrado";
import { navigate } from "../router";
import type { LibraryItem, MetaPreview } from "../types";
import { CONTINUAR_DA_LISTA } from "./adiantar";
import type { LinhaTv } from "./Fileiras";
import { GradeTv } from "./GradeTv";
import { useOpcoes } from "./OpcoesTv";
import { Pilulas } from "./Pilulas";

const TIPOS: [string, string][] = [["", "Tudo"], ["movie", "Filmes"], ["series", "Séries"], ["anime", "Anime"]];
const ORDENS: [string, string][] = [["lastwatched", "Vistos por último"], ["added", "Guardados por último"], ["name", "De A a Z"]];
const meta = (it: LibraryItem): MetaPreview => ({ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape });

export function ListaTv() {
  const versao = useBiblioteca();
  const [tipo, setTipo] = useState("");
  const [ordem, setOrdem] = useState("lastwatched");
  const lib = useLembrado<{ items: LibraryItem[] }>(`/api/library?sort=${ordem}${tipo ? `&type=${enc(tipo)}` : ""}`);
  const cw = useLembrado<{ items: LibraryItem[] }>(CONTINUAR_DA_LISTA);
  const { abrir, painel } = useOpcoes();
  const [tirados, setTirados] = useState<Set<string>>(new Set());

  const continuar = useMemo<LinhaTv[]>(() => {
    const itens = (cw.data?.items ?? []).filter((it) => !tirados.has(`cw/${chaveDe(it)}`) && (!tipo || it.type === tipo));
    if (!itens.length) return [];
    return [{
      chave: "continuar", titulo: "Continuar assistindo", formato: "deitado",
      itens: itens.map((it) => {
        const video = videoGuardado(it);
        const m = meta(it);
        const tirar = () => {
          setTirados((s) => new Set(s).add(`cw/${chaveDe(it)}`));
          mudarLembrado<{ items: LibraryItem[] }>(CONTINUAR_DA_LISTA, (d) => ({ ...d, items: d.items.filter((x) => chaveDe(x) !== chaveDe(it)) }));
          void post(`/api/library/${enc(it.type)}/${enc(it.id)}/dismiss`).catch(() => cw.reload());
        };
        return { chave: `cw/${chaveDe(it)}`, nome: it.name, meta: m, linha: rotuloEpisodio(it) ?? rotuloTipo(it.type), progresso: fracaoAssistida(it), aoAbrir: () => assistir(it.type, it.id, video), aoSegurar: () => abrir({ meta: m, video, aoTirar: tirar }) };
      }),
    }];
  }, [cw.data, tirados, tipo, abrir]); // eslint-disable-line react-hooks/exhaustive-deps

  const guardados = useMemo(() => (lib.data?.items ?? []).filter((it) => !versao || naLista(it.type, it.id)).map((it) => {
    const m = meta(it);
    return {
      chave: chaveDe(it), nome: it.name, meta: m, linha: rotuloEpisodio(it) ?? rotuloTipo(it.type), progresso: it.state.timeOffset > 0 ? fracaoAssistida(it) : undefined,
      aoAbrir: () => abrirTitulo(m), aoSegurar: () => abrir({ meta: m, video: videoGuardado(it) }),
    };
  }), [lib.data, abrir, versao]);

  const pilulas = [
    ...TIPOS.map(([v, n]) => ({ id: `t${v}`, nome: n, ativa: tipo === v, aoEscolher: () => setTipo(v) })),
  ];
  const nomeOrdem = ORDENS.find(([v]) => v === ordem)?.[1] ?? "";
  const proximaOrdem = () => setOrdem(ORDENS[(ORDENS.findIndex(([v]) => v === ordem) + 1) % ORDENS.length][0]);
  return (
    <>
      <GradeTv
        topo={<><h1>Minha lista</h1><Pilulas rotulo="Filtros" itens={[...pilulas, { id: "ordem", nome: <>Ordem: <b>{nomeOrdem}</b></>, aoEscolher: proximaOrdem }]} /></>}
        antes={continuar} itens={guardados} carregando={(lib.loading && !lib.data) || (cw.loading && !cw.data)}
        vazio={lib.error
          ? <><h2>Não deu para abrir a sua lista</h2><p>{lib.error}</p><button type="button" className="tv-botao principal" onClick={lib.reload}>Tentar de novo</button></>
          : <><h2>Nada por aqui ainda</h2><p>Segure OK em um título, ou abra a ficha dele, e escolha “Pôr na Minha lista”.</p><button type="button" className="tv-botao principal" onClick={() => navigate("/")}>Explorar o Início</button></>}
      />
      {painel}
    </>
  );
}
