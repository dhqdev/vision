/**
 * A página do título no computador (como nos apps de cinema): o cartão de
 * informações à direita do banner (duração com a hora em que termina, idioma,
 * lançamento, orçamento, bilheteria, coleção) e a fileira dos estúdios.
 */
import { useEffect, useState } from "react";
import { Bandeira } from "./Bandeira";
import { nomeIdioma } from "../lib/idiomas";
import { navigate, withQuery } from "../router";
import type { TmdbDetails } from "../types";

export const duracao = (min?: number) => (!min ? "" : min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? ` ${String(min % 60).padStart(2, "0")}min` : ""}`);

/** A hora agora, atualizada a cada meio minuto (para o "Termina às"). */
function useAgora(intervalo = 30_000): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), intervalo);
    return () => window.clearInterval(t);
  }, [intervalo]);
  return agora;
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** "1999-03-31" → "31 de março de 1999" (a data do lançamento, sem fuso). */
export function dataPorExtenso(iso?: string): string {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
}

const dinheiro = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
export const emDolares = (v?: number) => (v && v > 0 ? dinheiro.format(v) : "");

const SITUACAO: Record<string, string> = {
  "Returning Series": "Em exibição",
  Ended: "Encerrada",
  Canceled: "Cancelada",
  "In Production": "Em produção",
  Planned: "Anunciada",
  Pilot: "Piloto",
  "Post Production": "Em pós-produção",
  Rumored: "Anunciado",
};

export function FichaInfo({ d, serie, faltam, temporadas }: {
  d: TmdbDetails;
  serie: boolean;
  /** Minutos que faltam (filme começado): o "Termina às" conta daqui. */
  faltam?: number;
  temporadas?: number;
}) {
  const agora = useAgora();
  const linhas: { rotulo: string; valor: React.ReactNode }[] = [];
  if (d.runtime) {
    const resto = faltam && faltam > 0 ? faltam : d.runtime;
    linhas.push({
      rotulo: "Duração",
      valor: serie
        ? `${duracao(d.runtime)} por episódio`
        : <>{duracao(d.runtime)} <span className="fi-termina">• Termina às {hora(agora + resto * 60_000)}</span></>,
    });
  }
  if (serie && (temporadas || d.seasons)) {
    const t = temporadas || d.seasons || 0;
    linhas.push({ rotulo: "Temporadas", valor: `${t} temporada${t === 1 ? "" : "s"}${d.episodes ? ` · ${d.episodes} episódios` : ""}` });
  }
  if (d.status && SITUACAO[d.status]) linhas.push({ rotulo: "Situação", valor: SITUACAO[d.status] });
  if (d.originalLanguage) {
    linhas.push({ rotulo: "Idioma original", valor: <span className="fi-idioma"><Bandeira idioma={d.originalLanguage} className="fi-bandeira" />{nomeIdioma(d.originalLanguage)}</span> });
  }
  const outros = (d.spokenLanguages ?? []).filter((l) => l !== d.originalLanguage);
  if (outros.length > 0) linhas.push({ rotulo: "Também falado em", valor: outros.slice(0, 4).map(nomeIdioma).join(", ") });
  if (d.released) linhas.push({ rotulo: serie ? "Estreia" : "Lançamento", valor: dataPorExtenso(d.released) });
  if (serie && d.lastAirDate && d.lastAirDate !== d.released) linhas.push({ rotulo: "Último episódio", valor: dataPorExtenso(d.lastAirDate) });
  if (emDolares(d.budget)) linhas.push({ rotulo: "Orçamento", valor: emDolares(d.budget) });
  if (emDolares(d.revenue)) linhas.push({ rotulo: "Bilheteria", valor: emDolares(d.revenue) });
  if (d.collection) {
    const c = d.collection;
    linhas.push({
      rotulo: "Coleção",
      valor: (
        <button type="button" className="fi-colecao" onClick={() => navigate(withQuery("/search", { q: c.name.replace(/\s*[-–:]?\s*(cole[cç][aã]o|collection)\s*$/i, "") }))} title={`Ver ${c.name}`}>
          {c.poster && <img src={c.poster} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <span>{c.name}</span>
        </button>
      ),
    });
  }
  if (linhas.length === 0) return null;
  return (
    <aside className="fi-cartao" aria-label="Informações">
      <dl>
        {linhas.map((l) => (
          <div key={l.rotulo} className="fi-linha">
            <dt>{l.rotulo}</dt>
            <dd>{l.valor}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

/** Os estúdios (ou o canal da série), com o logo em branco quando há. */
export function Estudios({ lista }: { lista: NonNullable<TmdbDetails["companies"]> }) {
  if (lista.length === 0) return null;
  return (
    <ul className="fi-estudios" aria-label="Produção">
      {lista.slice(0, 6).map((c) => (
        <li key={c.name} title={c.name}>
          {c.logo
            ? <img src={c.logo} alt={c.name} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { const li = e.currentTarget.parentElement; if (li) li.textContent = c.name; }} />
            : <span>{c.name}</span>}
        </li>
      ))}
    </ul>
  );
}
