/**
 * As imagens do filme para a caixinha sobre a barra de tempo (ControlesTv).
 *
 * A TV tem um decodificador de vídeo só, e o filme está usando: quem tira cada
 * imagem é o servidor, um JPEG do quadro-chave mais perto do ponto. Aqui fica
 * quais pedir, e quando, para a caixinha acompanhar o controle:
 *
 * - segurando a seta, até três a caminho, e cada nova já é a do ponto onde a
 *   pessoa vai estar quando ela chegar: as imagens passam como num folhear;
 * - tocando de uma em uma, a do ponto e, com ela na tela, as dos próximos toques para o mesmo lado;
 * - parada num ponto, a dele na frente de tudo;
 * - num torrent, enquanto a pessoa anda, só as que o servidor já tem na memória:
 *   as outras fariam ele baixar pedaços do filme que ninguém vai ver.
 */
import { mediaUrl } from "../api";
import { chavePerto, indiceDoVideo } from "../lib/quadrosChave";

export interface ImagemDoPonto { img: HTMLImageElement; exata: boolean }

export interface Quadros {
  /** Há imagens para mostrar? (só se sabe depois de lido o índice do arquivo) */
  tem: () => boolean;
  /** Lê o índice: com o filme já andando, para estar pronto na hora de procurar. */
  abrir: () => void;
  /** A pessoa está em `t`; `depois`: os pontos dos próximos passos, se ela continuar. */
  querer: (t: number, depois: number[], segurando: boolean) => void;
  /** O quadro-chave (s) mais perto de `t`. */
  perto: (t: number) => number | null;
  /** A imagem de `t` ou, enquanto ela não chega, a mais perto dela, até `alcance` segundos. */
  imagem: (t: number, alcance: number) => ImagemDoPonto | null;
  /** A pessoa parou num ponto (e não está mais andando na barra). */
  parada: () => boolean;
  /** Acabou a procura: larga o que estava a caminho. */
  soltar: () => void;
  fechar: () => void;
}

/** Quantas ficam prontas na memória da TV (as outras o navegador guarda como arquivo). */
const GUARDADAS = 40;
/** A TV manda um passo a cada 90 ms com a seta apertada (tv/controle.ts). */
const RITMO = 90;
/** Um GIF de um ponto: trocar o endereço por ele cancela o que a imagem baixava, em qualquer navegador. */
const VAZIA = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

export function criarQuadros(sonda: string, poupar: boolean, aoMudar: () => void): Quadros {
  const juntas = poupar ? 2 : 3;
  let chaves: number[] = [];
  let temImagens = false;
  let lendo = false;
  let tentativas = 0;
  let fechado = false;
  /** Prontas, da usada há mais tempo para a mais recente. */
  const prontas = new Map<number, HTMLImageElement>();
  const voos = new Map<number, { img: HTMLImageElement; perto: boolean; em: number }>();
  /** Sem jeito: o servidor não tira a imagem deste ponto. */
  const negadas = new Set<number>();
  /** Fora da memória do servidor (torrent): só vale pedir com a pessoa parada nela. */
  const longe = new Set<number>();
  let quer: { t: number; depois: number[]; segurando: boolean } | null = null;
  let andando = false;
  let relogio = 0;
  let falhas = 0;
  /** Quanto uma imagem tem levado para chegar (ms). */
  let demora = 300;

  const largar = (i: number) => {
    const v = voos.get(i);
    if (!v) return;
    voos.delete(i);
    v.img.onload = v.img.onerror = null;
    v.img.src = VAZIA;
  };
  const guardar = (i: number, img: HTMLImageElement) => {
    prontas.delete(i);
    prontas.set(i, img);
    if (prontas.size <= GUARDADAS) return;
    let velha = -1;
    prontas.forEach((_img, k) => { if (velha < 0) velha = k; });
    prontas.delete(velha);
  };
  const pedir = (i: number, perto: boolean) => {
    const img = new Image();
    const em = Date.now();
    voos.set(i, { img, perto, em });
    img.onload = () => {
      voos.delete(i);
      falhas = 0;
      demora = demora * 0.6 + (Date.now() - em) * 0.4;
      guardar(i, img);
      aoMudar();
      seguir();
    };
    img.onerror = () => {
      voos.delete(i);
      if (perto) longe.add(i);
      else {
        negadas.add(i);
        // Nenhuma sai deste arquivo: a caixinha volta a mostrar só o tempo.
        if (++falhas >= 4 && !prontas.size) temImagens = false;
        aoMudar();
      }
      seguir();
    };
    img.src = mediaUrl(`${sonda}&frame=${chaves[i]}${perto ? "&near=1" : ""}`);
  };
  const falta = (i: number) => i >= 0 && !prontas.has(i) && !voos.has(i) && !negadas.has(i);

  const seguir = () => {
    if (!quer || !temImagens || fechado) return;
    const aqui = chavePerto(chaves, quer.t);
    if (!andando && !prontas.has(aqui) && !negadas.has(aqui)) {
      // Parada: a imagem daqui passa na frente, e num torrent agora vale baixar o pedaço dela.
      const v = voos.get(aqui);
      if (v && v.perto) largar(aqui);
      if (!voos.has(aqui)) {
        voos.forEach((_v, i) => { if (voos.size >= juntas) largar(i); });
        pedir(aqui, false);
      }
    }
    // A próxima só sai com a daqui pronta: chegando antes, ela aparecia no lugar errado por um instante.
    const resolvida = prontas.has(aqui) || negadas.has(aqui) || (poupar && longe.has(aqui));
    const fila = quer.segurando && andando ? quer.depois.slice(Math.min(6, Math.round(demora / RITMO))) : resolvida ? quer.depois.slice(0, 2) : [quer.t];
    for (const t of fila) {
      if (voos.size >= juntas) return;
      const i = chavePerto(chaves, t);
      if (falta(i) && !(poupar && longe.has(i))) pedir(i, poupar);
    }
  };

  const abrir = () => {
    if (lendo || chaves.length || tentativas > 2 || fechado) return;
    lendo = true;
    tentativas++;
    indiceDoVideo(sonda).then((r) => {
      lendo = false;
      if (fechado) return;
      chaves = r.chaves;
      temImagens = r.imagens && chaves.length > 1;
      aoMudar();
      seguir();
    }).catch(() => { lendo = false; });
  };
  const soltar = () => {
    window.clearTimeout(relogio);
    quer = null;
    andando = false;
    voos.forEach((_v, i) => largar(i));
    longe.clear();
  };

  return {
    abrir,
    soltar,
    tem: () => temImagens,
    parada: () => !andando,
    querer(t, depois, segurando) {
      abrir();
      quer = { t, depois, segurando };
      andando = true;
      window.clearTimeout(relogio);
      relogio = window.setTimeout(() => { andando = false; seguir(); aoMudar(); }, poupar ? 250 : 150);
      if (poupar) {
        // Andou: o pedaço do filme que o servidor baixava para o ponto de antes não serve mais.
        const aqui = chavePerto(chaves, t);
        voos.forEach((v, i) => { if (!v.perto && i !== aqui) largar(i); });
      }
      seguir();
    },
    perto(t) {
      const i = chavePerto(chaves, t);
      return i < 0 ? null : chaves[i];
    },
    imagem(t, alcance) {
      const aqui = chavePerto(chaves, t);
      const exata = prontas.get(aqui);
      if (exata) { guardar(aqui, exata); return { img: exata, exata: true }; }
      let melhor = -1;
      prontas.forEach((_img, i) => {
        const d = Math.abs(chaves[i] - t);
        if (d <= alcance && (melhor < 0 || d < Math.abs(chaves[melhor] - t))) melhor = i;
      });
      return melhor < 0 ? null : { img: prontas.get(melhor)!, exata: false };
    },
    fechar() { fechado = true; soltar(); prontas.clear(); },
  };
}
