/**
 * O que o Início mostra, igual no site e na TV (tv/InicioTv.tsx): o destaque
 * do alto, o Continuar assistindo, o Top 10, os gêneros de que o perfil gosta e
 * as fileiras dos catálogos. Cada tela só desenha do seu jeito.
 *
 * As rotas: /api/types, /api/board, /api/library/continue-watching (e o dismiss
 * dele) e /api/details (o destaque em português).
 */
import { useEffect, useMemo, useState } from "react";
import { enc, post } from "../api";
import { generoDoNome, generoPorId, type Genero } from "../onboarding/generos";
import { useGostos } from "../perfis/gostos";
import type { CatalogRow, LibraryItem, MetaPreview, TmdbDetails } from "../types";
import { aquecer } from "./aquecer";
import { useBiblioteca } from "./biblioteca";
import { useBoard, visiveis } from "./board";
import { mudarLembrado, useLembrado } from "./lembrado";
import { parecidosCom, titulosDoGenero } from "./porGenero";

/** "tt123:1:4" → "T1 · E4" (o episódio em que parou). */
export function rotuloEpisodio(item: { id: string; state: { videoId?: string } }): string | null {
  const v = item.state.videoId;
  if (!v || v === item.id) return null;
  const m = /:(\d+):(\d+)$/.exec(v);
  return m ? `T${Number(m[1])} · E${Number(m[2])}` : null;
}

/** O episódio guardado, quando o item é uma série (o filme guarda o próprio id). */
export const videoGuardado = (it: LibraryItem) => (it.state.videoId && it.state.videoId !== it.id ? it.state.videoId : undefined);

export const chaveDe = (m: { type: string; id: string }) => `${m.type}/${m.id}`;

export const fracaoAssistida = (it: LibraryItem) =>
  it.state.duration > 0 ? Math.min(1, it.state.timeOffset / it.state.duration) : undefined;

/** O destaque desta visita: um dos primeiros títulos com imagem larga (fica o mesmo até recarregar). */
let sorteio: number | null = null;
function escolherDestaque(rows: CatalogRow[], preferidos: Genero[]): MetaPreview | null {
  const todos = rows.flatMap((r) => r.items.slice(0, 6)).filter((m) => m.background);
  // Com gêneros favoritos, o destaque sai de um título deles (se algum estiver nas primeiras fileiras).
  const doGosto = preferidos.length ? todos.filter((m) => (m.genres ?? []).some((g) => preferidos.includes(generoDoNome(g)!))) : [];
  const candidatos = (doGosto.length ? doGosto : todos).slice(0, 8);
  if (!candidatos.length) return rows.find((r) => r.items.length)?.items[0] ?? null;
  if (sorteio === null) sorteio = Math.floor(Math.random() * 1000);
  return candidatos[sorteio % candidatos.length];
}

/** As fileiras montadas aqui (as dos gêneros e a dos parecidos) ficam de uma visita para a outra: voltando ao Início, elas já nascem no lugar. */
let generosDaVisita: { de: string; filas: { g: Genero; itens: MetaPreview[] }[] } | null = null;
let parecidosDaVisita: { de: string; nome: string; itens: MetaPreview[] } | null = null;

const CONTINUAR = "/api/library/continue-watching?limit=20";
const MINUTO = 60_000;

/** `fresco`: por quanto tempo (ms) as fileiras que já vieram dispensam pedir de novo ao voltar para o Início. */
export function useInicio(fresco = 0) {
  useBiblioteca();
  const types = useLembrado<{ types: string[] }>("/api/types", 10 * MINUTO);
  const board = useBoard({ section: "home", limit: 20 }, fresco);
  const cw = useLembrado<{ items: LibraryItem[] }>(CONTINUAR);
  const [tirados, setTirados] = useState<Set<string>>(new Set());

  const semAddons = !!types.data && types.data.types.length === 0;
  const rows = useMemo(() => visiveis(board.rows ?? []), [board.rows]);
  const prontas = useMemo(() => rows.filter((r) => !r.pending), [rows]);
  const gostos = useGostos();
  const generosFav = useMemo(() => gostos.map(generoPorId).filter((g): g is Genero => !!g), [gostos]);
  const destaque = useMemo(() => escolherDestaque(prontas, generosFav), [prontas, generosFav]);
  // O destaque em português (título, sinopse, fundo e logo do TMDB); sem TMDB, fica o do add-on.
  const temFicha = destaque?.type === "movie" || destaque?.type === "series";
  const ficha = useLembrado<{ details: TmdbDetails }>(destaque && temFicha ? `/api/details/${enc(destaque.type)}/${enc(destaque.id)}` : "", 30 * MINUTO);
  const pt = ficha.data?.details ?? null;
  const continuar = (cw.data?.items ?? []).filter((it) => !tirados.has(chaveDe(it)));

  // Espera a ficha (meio segundo) antes de mostrar o destaque: sem isso ele
  // aparecia em inglês e trocava de imagem na frente da pessoa.
  // Com o TMDB lento ou fora do ar, ele aparece com o que o add-on já deu.
  const [semEsperar, setSemEsperar] = useState("");
  const idDestaque = destaque ? chaveDe(destaque) : "";
  useEffect(() => {
    if (!idDestaque) return;
    const t = window.setTimeout(() => setSemEsperar(idDestaque), 700);
    return () => window.clearTimeout(t);
  }, [idDestaque]);
  const fichaPronta = !!destaque && (!temFicha || !ficha.loading || semEsperar === idDestaque);

  const dispensar = async (it: LibraryItem) => {
    setTirados((s) => new Set(s).add(chaveDe(it)));
    mudarLembrado<{ items: LibraryItem[] }>(CONTINUAR, (d) => ({ ...d, items: d.items.filter((x) => chaveDe(x) !== chaveDe(it)) }));
    try {
      await post(`/api/library/${enc(it.type)}/${enc(it.id)}/dismiss`);
    } catch {
      cw.reload();
    }
  };

  const ranking = prontas.find((r) => r.items.length >= 5);

  // "Porque você curte ...": até 4 gêneros favoritos, cada um com os títulos dele.
  const chaveGostos = gostos.join(",");
  const [filasGenero, setFilasGenero] = useState(generosDaVisita);
  useEffect(() => {
    const escolhidos = generosFav.slice(0, 4);
    if (!escolhidos.length) return;
    if (generosDaVisita?.de === chaveGostos) { setFilasGenero(generosDaVisita); return; }
    let vivo = true;
    Promise.all(escolhidos.map(async (g) => ({ g, itens: await titulosDoGenero(g).catch(() => [] as MetaPreview[]) })))
      .then((filas) => {
        const novas = { de: chaveGostos, filas };
        if (filas.some((f) => f.itens.length)) generosDaVisita = novas;
        if (vivo) setFilasGenero(novas);
      });
    return () => { vivo = false; };
  }, [chaveGostos]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sem repetir o Top 10, nem o mesmo título em duas fileiras de gênero.
  const fileirasGenero = useMemo(() => {
    if (!filasGenero || filasGenero.de !== chaveGostos) return [];
    const usados = new Set((ranking?.items ?? []).slice(0, 10).map(chaveDe));
    return filasGenero.filas.map(({ g, itens }) => {
      const novos = itens.filter((m) => !usados.has(chaveDe(m))).slice(0, 20);
      novos.forEach((m) => usados.add(chaveDe(m)));
      return { g, itens: novos };
    }).filter((f) => f.itens.length >= 4);
  }, [filasGenero, chaveGostos, ranking]);

  // O que tem mais chance de tocar (o primeiro do Continuar assistindo e o
  // destaque) já vai sendo preparado: a ficha, as fontes e, no servidor, o
  // começo do torrent. O Assistir então começa quase na hora.
  const primeiro = continuar[0];
  const videoDoPrimeiro = primeiro ? videoGuardado(primeiro) : undefined;
  useEffect(() => {
    if (!primeiro && !destaque) return;
    const t = window.setTimeout(() => {
      if (document.hidden) return;
      if (primeiro) aquecer(primeiro.type, primeiro.id, { video: videoDoPrimeiro });
      if (destaque) aquecer(destaque.type, destaque.id, { ano: destaque.releaseInfo });
    }, 1200);
    return () => window.clearTimeout(t);
  }, [primeiro?.type, primeiro?.id, videoDoPrimeiro, destaque?.type, destaque?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Porque você assistiu ...": o gênero (da ficha do TMDB) do último filme ou série do Continuar assistindo.
  const ultimo = continuar.find((it) => it.type === "movie" || it.type === "series");
  const [parecidos, setParecidos] = useState(parecidosDaVisita);
  useEffect(() => {
    if (!ultimo) return;
    const de = chaveDe(ultimo);
    if (parecidosDaVisita?.de === de) { setParecidos(parecidosDaVisita); return; }
    let vivo = true;
    parecidosCom(ultimo.type, ultimo.id).then((r) => {
      if (r.itens.length < 4) return;
      parecidosDaVisita = { de, nome: r.nome || ultimo.name, itens: r.itens.slice(0, 20) };
      if (vivo) setParecidos(parecidosDaVisita);
    }).catch(() => undefined);
    return () => { vivo = false; };
  }, [ultimo?.type, ultimo?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const doUltimo = parecidos && ultimo && parecidos.de === chaveDe(ultimo) ? parecidos : null;

  return { board, rows, prontas, semAddons, gostos, destaque, pt, fichaPronta, continuar, recarregarContinuar: cw.reload, dispensar, ranking, fileirasGenero, parecidos: doUltimo };
}
