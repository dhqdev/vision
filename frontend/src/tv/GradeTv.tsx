/**
 * Uma lista comprida de títulos na TV (um gênero, um streaming, a busca, a
 * Minha lista): o título e os filtros ficam parados no alto e as linhas de
 * capas passam por baixo. Chegando perto do fim, pede mais.
 */
import { useMemo, useState, type ReactNode } from "react";
import type { MetaPreview } from "../types";
import { CenaTv } from "./ClimaTv";
import { Fileiras, emLinhas, type CartaoTv, type LinhaTv } from "./Fileiras";
import { useAquecerParado } from "./InicioTv";
import { FundoTv } from "./Vitrine";

export function GradeTv({ topo, itens, antes, carregando, vazio, aoFim, fundo, base = 262 }: {
  topo: ReactNode;
  itens: CartaoTv[];
  /** Fileiras antes da grade (o Continuar assistindo). */
  antes?: LinhaTv[];
  carregando?: boolean;
  vazio?: ReactNode;
  aoFim?: () => void;
  fundo?: string | null;
  base?: number;
}) {
  const [meta, setMeta] = useState<MetaPreview | null>(null);
  useAquecerParado(meta);
  const linhas = useMemo<LinhaTv[]>(() => {
    const out = [...(antes ?? []), ...emLinhas("grade", itens)];
    if (carregando) out.push({ chave: "carregando", formato: "grade", itens: [], pendente: true });
    return out;
  }, [antes, itens, carregando]);
  return (
    <div className="tv-tela tv-grade" onScroll={(e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }}>
      <FundoTv src={meta?.background ?? fundo} apagado />
      <header className="tv-grade-topo">{topo}</header>
      {!carregando && !itens.length && !antes?.length
        ? <><div className="tv-grade-vazia">{vazio}</div><CenaTv /></>
        : <div className="tv-grade-janela"><Fileiras linhas={linhas} base={base} acima=".tv-grade-topo" aoFocar={(c) => setMeta(c.meta ?? null)} aoFim={aoFim} /></div>}
    </div>
  );
}
