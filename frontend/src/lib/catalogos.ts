/**
 * Os catálogos de cada seção (Filmes, Séries, Anime): de onde saem os gêneros e
 * os filtros da barra de baixo. Ficam guardados no aparelho, por perfil, porque
 * quase nunca mudam: a barra aparece junto com a tela, sem esperar o servidor,
 * e a resposta nova chega por trás e só troca o que mudou.
 */
import { useEffect, useState } from "react";
import { errorMessage, get } from "../api";
import { idAtivo } from "../perfis/perfis";
import { withQuery } from "../router";
import type { CatalogInfo } from "../types";

const GUARDA = "vision.catalogos.v1";
type Guardados = Record<string, { catalogs: CatalogInfo[]; em: number }>;
let guardados: Guardados | null = null;
function ler(): Guardados {
  if (guardados) return guardados;
  try { guardados = JSON.parse(localStorage.getItem(GUARDA) ?? "{}") as Guardados; } catch { guardados = {}; }
  return guardados;
}
const chaveDe = (secao: string) => `${idAtivo()}|${secao}`;

function guardar(chave: string, catalogs: CatalogInfo[]) {
  const g = ler();
  g[chave] = { catalogs, em: Date.now() };
  // Só as 9 mais recentes (três seções de três perfis).
  for (const k of Object.keys(g).sort((a, b) => g[b].em - g[a].em).slice(9)) delete g[k];
  try { localStorage.setItem(GUARDA, JSON.stringify(g)); } catch { /* armazenamento cheio: fica só na memória */ }
}

const pedidos = new Map<string, Promise<CatalogInfo[]>>();
/** Pede ao servidor (quem pedir ao mesmo tempo divide a resposta) e guarda. */
export function pedirCatalogos(secao: string): Promise<CatalogInfo[]> {
  const chave = chaveDe(secao);
  let p = pedidos.get(chave);
  if (!p) {
    p = get<{ catalogs: CatalogInfo[] }>(withQuery("/api/catalogs", { section: secao || undefined }))
      .then(({ catalogs }) => {
        const antes = ler()[chave]?.catalogs;
        // Igual ao que já se tinha: devolve o mesmo objeto, e a tela nem redesenha.
        if (antes && JSON.stringify(antes) === JSON.stringify(catalogs)) return antes;
        guardar(chave, catalogs);
        return catalogs;
      })
      .finally(() => { pedidos.delete(chave); });
    pedidos.set(chave, p);
  }
  return p;
}

/** Os catálogos da seção: na hora, se este aparelho já os viu; se não, quando chegarem. */
export function useCatalogos(secao: string) {
  const chave = chaveDe(secao);
  const [resposta, setResposta] = useState<{ chave: string; catalogs?: CatalogInfo[]; erro?: string } | null>(null);
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let vivo = true;
    const antes = ler()[chave]?.catalogs;
    pedirCatalogos(secao)
      .then((catalogs) => { if (vivo && catalogs !== antes) setResposta({ chave, catalogs }); })
      .catch((e) => { if (vivo) setResposta({ chave, erro: errorMessage(e) }); });
    return () => { vivo = false; };
  }, [chave, secao, vez]);
  const desta = resposta?.chave === chave ? resposta : null;
  const data = desta?.catalogs ?? ler()[chave]?.catalogs ?? null;
  return {
    data,
    /** Só conta como erro se não há nada para mostrar. */
    error: data ? null : desta?.erro ?? null,
    loading: !data && !desta,
    reload: () => { setResposta(null); setVez((v) => v + 1); },
  };
}

/** Com o app já aberto e parado, busca os das outras abas: a primeira visita também é na hora. */
export function adiantarCatalogos(secoes: string[]) {
  for (const s of secoes) if (!ler()[chaveDe(s)]) void pedirCatalogos(s).catch(() => undefined);
}
