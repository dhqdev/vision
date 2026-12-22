/**
 * "Mais títulos como este", embaixo dos comentários da ficha: os títulos dos
 * gêneros deste (pela ficha do TMDB, lib/porGenero), numa grade de capas. Os
 * botões de cima trocam para um gênero só. Nada é pedido antes de a seção
 * chegar perto da tela (a ficha abre sem esperar por ela).
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { abrirTitulo } from "../lib/abrir";
import { parecidosCom, titulosDoGenero, type Parecidos, type TipoVod } from "../lib/porGenero";
import type { Genero } from "../onboarding/generos";
import type { MetaPreview } from "../types";
import { CartaoCapa } from "./Cartoes";
import "../styles/mais-do-genero.css";

const QUANTOS = 18;

export function MaisDoGenero({ type, id }: { type: string; id: string }) {
  const raiz = useRef<HTMLElement>(null);
  const [perto, setPerto] = useState(false);
  const [base, setBase] = useState<Parecidos | null>(null);
  const [genero, setGenero] = useState<Genero | null>(null);
  const [doGenero, setDoGenero] = useState<MetaPreview[] | null>(null);

  useEffect(() => {
    const el = raiz.current;
    if (!el || perto) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setPerto(true); io.disconnect(); } }, { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [perto]);

  useEffect(() => {
    setBase(null);
    setGenero(null);
    if (!perto) return;
    let vivo = true;
    parecidosCom(type, id)
      .then((r) => vivo && setBase(r))
      .catch(() => vivo && setBase({ nome: "", itens: [], generos: [] }));
    return () => { vivo = false; };
  }, [perto, type, id]);

  useEffect(() => {
    setDoGenero(null);
    if (!genero) return;
    let vivo = true;
    const tipos: TipoVod[] = type === "series" ? ["series"] : type === "movie" ? ["movie"] : ["movie", "series"];
    titulosDoGenero(genero, tipos)
      .then((l) => vivo && setDoGenero(l.filter((m) => m.id !== id)))
      .catch(() => vivo && setDoGenero([]));
    return () => { vivo = false; };
  }, [genero, type, id]);

  // Sem gênero conhecido e sem nada parecido: a seção não aparece.
  if (base && !base.itens.length && !base.generos.length) return null;
  const itens = genero ? doGenero : base?.itens ?? null;
  const nomes = base?.generos.map((g) => g.nome) ?? [];

  return (
    <section ref={raiz} className="mdg" aria-labelledby="mdg-titulo">
      <header className="mdg-topo">
        <div className="mdg-titulos">
          <h3 id="mdg-titulo">{genero ? `Mais de ${genero.nome}` : "Mais títulos como este"}</h3>
          {!genero && nomes.length > 0 && <p>Do mesmo gênero: {nomes.join(", ").replace(/, ([^,]*)$/, " e $1")}</p>}
        </div>
        {nomes.length > 0 && (
          <div className="mdg-chips" role="tablist" aria-label="Gênero">
            <button type="button" role="tab" aria-selected={!genero} className={!genero ? "on" : ""} onClick={() => setGenero(null)}>Parecidos</button>
            {base?.generos.map((g) => (
              <button key={g.id} type="button" role="tab" aria-selected={genero?.id === g.id} className={genero?.id === g.id ? "on" : ""}
                style={{ "--g1": g.cor[0], "--g2": g.cor[1] } as CSSProperties} onClick={() => setGenero(g)}>
                <i aria-hidden="true" />{g.nome}
              </button>
            ))}
          </div>
        )}
      </header>

      {itens && itens.length === 0 ? (
        <p className="mdg-vazio">Nada deste gênero nos catálogos agora.</p>
      ) : (
        <div className="mdg-grade" aria-busy={!itens}>
          {itens
            ? itens.slice(0, QUANTOS).map((m, i) => (
              <div key={`${m.type}/${m.id}`} className="mdg-item" style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                <CartaoCapa titulo={m.name} capa={m.poster} rotulo={m.releaseInfo} nota={m.imdbRating} aoAbrir={() => abrirTitulo(m)} />
              </div>
            ))
            : Array.from({ length: 12 }, (_, i) => <div key={i} className="mdg-esq" aria-hidden="true"><span /><i /><b /></div>)}
        </div>
      )}
    </section>
  );
}
