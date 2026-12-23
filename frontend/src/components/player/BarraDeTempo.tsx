/**
 * A barra de tempo do player: fina, cresce ao passar o mouse ou segurar, mostra
 * até onde já carregou e, acima do ponteiro (ou do dedo), a miniatura do filme
 * naquele ponto com o tempo. Arrastando, mostra também quanto vai pular.
 */
import { useEffect, useRef, useState } from "react";
import { PreviaQuadro, type FontePrevia } from "./PreviaQuadro";

export const formatarTempo = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};

interface Props {
  total: number;
  atual: number;
  /** Quanto já carregou, em % (0 a 100). */
  carregado: number;
  aoIrPara: (t: number) => void;
  /** Segurando a barra (o player esconde o resto da interface). */
  aoSegurar?: (sim: boolean) => void;
  previa: FontePrevia | null;
  /** O filme tem reserva carregada: a prévia pode adiantar quadros (ou, com `soAbrir`, só abrir a fonte). */
  folga: (soAbrir?: boolean) => boolean;
}

const SO_TOQUE = typeof window !== "undefined" && !!window.matchMedia?.("(hover: none)").matches;
const MEIA_PREVIA = 104; // metade da largura da prévia (px), para não sair da tela

export function BarraDeTempo({ total, atual, carregado, aoIrPara, aoSegurar, previa, folga }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [largura, setLargura] = useState(0);
  const [dedo, setDedo] = useState(false);
  const [aquecida, setAquecida] = useState(false);

  // Mexeu no player com o filme já tocando: a prévia abre a fonte antes de a
  // pessoa chegar na barra. Quem só assiste não baixa nada a mais.
  const tocou = atual > 0;
  useEffect(() => {
    if (!previa || !tocou || aquecida) return;
    let ate = 0, relogio = 0;
    // Sem folga agora, tenta de novo enquanto os controles estão na tela.
    const tentar = () => {
      relogio = 0;
      if (folga(true)) setAquecida(true);
      else if (Date.now() < ate) relogio = window.setTimeout(tentar, 400);
    };
    const mexeu = () => { ate = Date.now() + 3200; if (!relogio) tentar(); };
    window.addEventListener("pointermove", mexeu, { passive: true });
    window.addEventListener("pointerdown", mexeu, { passive: true });
    return () => {
      window.clearTimeout(relogio);
      window.removeEventListener("pointermove", mexeu);
      window.removeEventListener("pointerdown", mexeu);
    };
  }, [!!previa, tocou, aquecida, folga]); // eslint-disable-line react-hooks/exhaustive-deps

  const fracao = (x: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !r.width) return 0;
    if (r.width !== largura) setLargura(r.width);
    return Math.max(0, Math.min(1, (x - r.left) / r.width));
  };

  const alvo = arrastando ?? sobre;
  const tocado = total ? Math.min(100, ((arrastando !== null ? arrastando * total : atual) / total) * 100) : 0;
  const tempoAlvo = alvo !== null ? alvo * total : 0;
  const diferenca = arrastando !== null ? tempoAlvo - atual : 0;
  const x = alvo !== null ? alvo * largura : 0;
  const meia = dedo ? MEIA_PREVIA + 16 : MEIA_PREVIA;
  const esquerda = largura > meia * 2 ? Math.max(meia, Math.min(largura - meia, x)) : largura / 2;
  const mostrar = alvo !== null && total > 0;

  const soltar = (aplicar: boolean, clientX?: number) => {
    if (arrastando === null) return;
    if (aplicar && clientX !== undefined) aoIrPara(fracao(clientX) * total);
    setArrastando(null);
    aoSegurar?.(false);
  };

  return (
    <div
      ref={ref}
      className={`pv-barra${arrastando !== null ? " arrastando" : ""}${sobre !== null ? " sobre" : ""}${dedo ? " dedo" : ""}`}
      role="slider"
      aria-label="Progresso"
      tabIndex={0}
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(atual)}
      aria-valuetext={`${formatarTempo(atual)} de ${formatarTempo(total)}`}
      onPointerMove={(e) => {
        if (arrastando !== null) { setArrastando(fracao(e.clientX)); return; }
        if (e.pointerType === "mouse") setSobre(fracao(e.clientX));
      }}
      onPointerLeave={() => setSobre(null)}
      onPointerDown={(e) => {
        if (!total || (e.pointerType === "mouse" && e.button !== 0)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDedo(e.pointerType !== "mouse");
        setArrastando(fracao(e.clientX));
        aoSegurar?.(true);
      }}
      onPointerUp={(e) => soltar(true, e.clientX)}
      onPointerCancel={() => soltar(false)}
      onLostPointerCapture={() => soltar(false)}
    >
      <div className="pv-barra-trilho">
        <div className="pv-barra-carregado" style={{ width: `${Math.max(carregado, tocado)}%` }} />
        {sobre !== null && arrastando === null && <div className="pv-barra-mira" style={{ width: `${sobre * 100}%` }} />}
        <div className="pv-barra-tocado" style={{ width: `${tocado}%` }} />
      </div>
      <div className="pv-barra-bolinha" style={{ left: `${tocado}%` }} />
      <div className={`pv-previa${mostrar ? " visivel" : ""}`} style={{ left: esquerda }} aria-hidden="true">
        {previa && <PreviaQuadro fonte={previa} tempo={tempoAlvo} total={total} ativa={mostrar} aquecida={aquecida} toque={dedo || SO_TOQUE} folga={folga} />}
        <span className="pv-previa-tempo">
          {formatarTempo(tempoAlvo)}
          {arrastando !== null && Math.abs(diferenca) >= 1 && (
            <small>{diferenca > 0 ? "+" : "−"}{formatarTempo(Math.abs(diferenca))}</small>
          )}
        </span>
      </div>
    </div>
  );
}
