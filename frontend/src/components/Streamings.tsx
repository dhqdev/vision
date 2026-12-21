/**
 * Navegar por streaming: os serviços (Netflix, Prime Video, Disney+…) em
 * quadrados arredondados com o nome embaixo, como uma fileira do Início.
 * Tocar abre a página do serviço com os filmes e as séries dele.
 */
import { useSyncExternalStore } from "react";
import { get } from "../api";
import { navigate } from "../router";
import { Fileira } from "./Cartoes";
import "../styles/streaming.css";

export interface Servico { id: number; name: string; logo?: string }

/** Os nomes como as pessoas falam (o TMDB usa "Amazon Prime Video", "Disney Plus"…). */
const NOMES: Record<number, string> = { 8: "Netflix", 119: "Prime Video", 337: "Disney+", 1899: "Max", 350: "Apple TV+", 307: "Globoplay", 531: "Paramount+", 283: "Crunchyroll" };
export const nomeDoServico = (s: Servico) => NOMES[s.id] ?? s.name;

// A lista é a mesma no app inteiro: pedida uma vez por sessão.
let servicos: Servico[] | null = null;
let pedido: Promise<void> | null = null;
const ouvintes = new Set<() => void>();
function carregar() {
  if (pedido) return;
  pedido = get<{ providers: Servico[] }>("/api/providers")
    .then((r) => { servicos = r.providers; })
    .catch(() => { servicos = []; })
    .finally(() => ouvintes.forEach((f) => f()));
}
const assinar = (f: () => void) => { ouvintes.add(f); carregar(); return () => { ouvintes.delete(f); }; };
export const useServicos = () => useSyncExternalStore(assinar, () => servicos);

export function LogoDoServico({ s, className = "" }: { s: Servico; className?: string }) {
  return (
    <span className={`st-logo ${className}`}>
      {s.logo ? <img src={s.logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : <span>{nomeDoServico(s).charAt(0)}</span>}
    </span>
  );
}

export function FileiraStreaming() {
  const lista = useServicos();
  if (!lista || lista.length === 0) return null;
  return (
    <Fileira titulo="Navegar por streaming" className="fileira-streaming">
      {lista.map((s) => (
        <button key={s.id} type="button" className="st-servico" onClick={() => navigate(`/streaming/${s.id}`)} title={`Ver o que tem na ${nomeDoServico(s)}`}>
          <LogoDoServico s={s} />
          <span className="st-nome">{nomeDoServico(s)}</span>
        </button>
      ))}
    </Fileira>
  );
}
