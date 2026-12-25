/**
 * A legenda do filme na TV, desenhada pelo Vision. A do navegador (<track>) não
 * aparece em algumas LG (a de 2019, por exemplo), e nas antigas ela não segue o
 * tamanho nem a cor que a pessoa escolheu.
 */
import { useEffect, useState, type RefObject } from "react";
import { tamanhoDaLegenda, visualDaLegenda, type EstiloLegenda } from "../lib/ajustesPlayer";
import { falasEm, lerFalas, type Fala } from "./falas";
import { avisarNaTv } from "./tv";

export interface DadosDaLegenda {
  video: RefObject<HTMLVideoElement | null>;
  /** O arquivo, em WebVTT. */
  endereco: string;
  /** Segundos que a fala espera: o que a pessoa ajustou, menos o ponto do filme em que este vídeo começa. */
  atraso: number;
  estilo: EstiloLegenda;
  escala: number;
  /** Os controles estão à vista: a fala sobe para não ficar embaixo deles. */
  sobe: boolean;
  /** A gaveta dos ajustes está aberta: a fala fica ao lado dela, e a pessoa vê como a legenda está ficando. */
  aoLado: boolean;
  /** Procurando um ponto na barra de tempo: a imagem dele fica no lugar da fala. */
  oculta: boolean;
}

/** O tamanho padrão de uma fala: 5% da altura da tela, como nos navegadores. */
const BASE = 54;

export function LegendaTv({ video, endereco, atraso, estilo, escala, sobe, aoLado, oculta }: DadosDaLegenda) {
  const [falas, setFalas] = useState<Fala[]>([]);
  const [agora, setAgora] = useState<Fala[]>([]);

  useEffect(() => {
    let vivo = true;
    let outra = 0;
    setFalas([]);
    const buscar = (tentativa: number) => {
      fetch(endereco).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).then((t) => {
        const lidas = lerFalas(t);
        if (!lidas.length) throw new Error("vazia");
        if (vivo) setFalas(lidas);
      }).catch(() => {
        if (!vivo) return;
        if (tentativa < 2) outra = window.setTimeout(() => buscar(tentativa + 1), 1500);
        else avisarNaTv("Esta legenda não abriu. Escolha outra em Legendas.");
      });
    };
    buscar(0);
    return () => { vivo = false; window.clearTimeout(outra); };
  }, [endereco]);

  useEffect(() => {
    if (!falas.length) { setAgora([]); return; }
    const ver = () => {
      const v = video.current;
      const novas = v ? falasEm(falas, v.currentTime - atraso) : [];
      setAgora((antes) => (antes.length === novas.length && antes.every((f, i) => f === novas[i]) ? antes : novas));
    };
    ver();
    const t = window.setInterval(ver, 100);
    return () => window.clearInterval(t);
  }, [falas, atraso, video]);

  if (!agora.length || oculta) return null;
  const { color, background, textShadow } = visualDaLegenda(estilo);
  return (
    <div className={`tvp-legenda ${estilo.posicao}${sobe ? " sobe" : ""}${aoLado ? " ao-lado" : ""}`} style={{ fontSize: Math.round(BASE * tamanhoDaLegenda(estilo, escala)) }}>
      {agora.map((f) => f.linhas.map((l, i) => (
        <p key={`${f.de}/${i}`}><span style={{ color, background, textShadow }}>{l.map((t, j) => (t.italico ? <em key={j}>{t.texto}</em> : t.texto))}</span></p>
      )))}
    </div>
  );
}
