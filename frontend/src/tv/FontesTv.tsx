/** O áudio e a qualidade na ficha da TV: duas filas de opções grandes. Quem escolhe as fontes é a ficha (Detail). */
import { rotuloDoIdioma } from "../lib/idiomas";
import { Bandeira } from "../components/Bandeira";
import type { StreamItem } from "../types";
import { Fila } from "./Secoes";

export interface DadosDasFontes {
  carregando: boolean;
  erro: string | null;
  tentar: () => void;
  /** Nada para assistir agora. */
  semNada: boolean;
  semTocar: boolean;
  idiomas: { lang: string }[];
  idioma: string | null;
  aoIdioma: (l: string) => void;
  opcoes: StreamItem[];
  escolhida: StreamItem | null;
  aoTocar: (s: StreamItem) => void;
  /** Super admin: o nome de verdade de cada fonte. */
  comNomes: boolean;
}

const nomeDaFonte = (s: StreamItem, comNomes: boolean) =>
  comNomes ? [s.addon.name, s.info.quality, s.audio === "dublado" ? "Dublado" : s.audio ? "Legendado" : ""].filter(Boolean).join(" · ") : s.label || s.info.quality || "Opção";

/** Nomes iguais ganham um número, para dar para escolher entre eles. */
function nomesDasFontes(opcoes: StreamItem[], comNomes: boolean): string[] {
  const vezes = new Map<string, number>();
  return opcoes.map((s) => {
    const nome = nomeDaFonte(s, comNomes), n = (vezes.get(nome) ?? 0) + 1;
    vezes.set(nome, n);
    return n > 1 ? `${nome} · ${n}` : nome;
  });
}

export function FontesTv({ carregando, erro, tentar, semNada, semTocar, idiomas, idioma, aoIdioma, opcoes, escolhida, aoTocar, comNomes }: DadosDasFontes) {
  if (carregando) return <section className="tvf-bloco tvf-fontes"><h2>Áudio e qualidade</h2><p className="tvf-aviso">Preparando o vídeo…</p></section>;
  if (erro || semNada || semTocar) {
    return (
      <section className="tvf-bloco tvf-fontes">
        <h2>{erro ? "Não deu para preparar o vídeo" : "Ainda não dá para assistir"}</h2>
        <p className="tvf-aviso">{erro ? "Confira a internet da TV e tente de novo." : semNada ? "Este título ainda não está disponível. Tente de novo daqui a pouco." : "Nenhuma versão deste título toca nesta TV agora."}</p>
        <Fila><button type="button" className="tv-botao" onClick={tentar}>Tentar de novo</button></Fila>
      </section>
    );
  }
  const nomes = nomesDasFontes(opcoes, comNomes);
  return (
    <section className="tvf-bloco tvf-fontes" data-tv-pilha="" data-tv-aberta="">
      <h2>Áudio e qualidade</h2>
      {idiomas.length > 1 && (
        <Fila rotulo="Idioma do áudio">
          {idiomas.map((o) => {
            const r = rotuloDoIdioma(o.lang);
            return (
              <button key={o.lang} type="button" className="tvf-opcao com-bandeira" aria-pressed={idioma === o.lang} onClick={() => aoIdioma(o.lang)}>
                <span className="tvf-bandeira" aria-hidden="true"><Bandeira idioma={o.lang} /></span>
                <span><b>{r.titulo}</b><small>{r.detalhe}</small></span>
              </button>
            );
          })}
        </Fila>
      )}
      {opcoes.length > 0 && (
        <Fila rotulo="Qualidade">
          {opcoes.map((s, i) => (
            <button key={i} type="button" className="tvf-opcao" onClick={() => aoTocar(s)}>
              <span><b>{nomes[i]}</b><small>{s === escolhida ? "Recomendada para a sua TV" : "Assistir nesta versão"}</small></span>
            </button>
          ))}
        </Fila>
      )}
    </section>
  );
}
