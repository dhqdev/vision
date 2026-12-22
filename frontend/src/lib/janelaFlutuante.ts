/**
 * A janela flutuante (picture-in-picture) que continua depois de sair do player.
 *
 * O navegador fecha a janela quando o <video> some da página. Por isso, ao
 * sair do player com ela aberta, o player entrega o próprio <video> (com a
 * conexão, o hls.js e a sessão de conversão do servidor ainda vivos) para cá,
 * antes de o React tirar a tela: ele vai para uma caixinha invisível no fim da
 * página e segue tocando enquanto a pessoa navega pelo catálogo. Daqui o
 * progresso continua sendo salvo na biblioteca.
 *
 * Fechar a janela (o X, que pausa) encerra tudo; "voltar para a aba" (o vídeo
 * segue tocando) abre o player de novo, do mesmo ponto. Abrir outro vídeo
 * também fecha esta.
 */

type VideoComPip = HTMLVideoElement & { webkitPresentationMode?: string; webkitSetPresentationMode?: (m: string) => void };

export interface Entrega {
  video: HTMLVideoElement;
  /** Onde o <video> começa no filme (a conversão do servidor começa no meio). */
  inicio: number;
  /** Grava na biblioteca onde parou (segundos do filme). */
  salvar: (t: number) => void;
  /** Abre o player de novo deste ponto ("voltar para a aba"). */
  voltar: (t: number) => void;
  /** O que o player faria ao sair (hls.js, sessão do servidor, aviso de fim): roda quando a janela fecha. */
  encerrar: (() => void)[];
}

let atual: (Entrega & { parar: () => void }) | null = null;

/** O vídeo está na janela flutuante agora (Chrome/Edge/Firefox ou Safari). */
export function emJanelaFlutuante(v: HTMLVideoElement | null): boolean {
  if (!v) return false;
  return document.pictureInPictureElement === v || (v as VideoComPip).webkitPresentationMode === "picture-in-picture";
}

/** Alguma janela flutuante tocando fora do player. */
export const temJanelaFlutuante = () => !!atual;

function guarda(): HTMLElement {
  let el = document.getElementById("vs-janela-guarda");
  if (!el) {
    el = document.createElement("div");
    el.id = "vs-janela-guarda";
    el.setAttribute("aria-hidden", "true");
    // Invisível, mas na página: fora dela o navegador fecha a janela.
    el.style.cssText = "position:fixed;right:0;bottom:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;";
    document.body.appendChild(el);
  }
  return el;
}

/** Recebe o <video> do player que está saindo com a janela flutuante aberta. */
export function entregarParaJanela(e: Entrega) {
  encerrarJanela();
  const v = e.video as VideoComPip;
  // Mudar de lugar na mesma hora (tirar e pôr) não pausa o vídeo.
  guarda().appendChild(v);
  const agora = () => e.inicio + (v.currentTime || 0);
  const salvar = () => { if (v.currentTime > 0) e.salvar(agora()); };
  const relogio = window.setInterval(salvar, 15_000);
  const saiu = () => {
    // Fechar no X pausa o vídeo; "voltar para a aba" mantém tocando.
    const continuar = !v.paused && !v.ended;
    const t = agora();
    salvar();
    encerrarJanela();
    if (continuar) e.voltar(t);
  };
  const safari = () => { if (v.webkitPresentationMode !== "picture-in-picture") saiu(); };
  v.addEventListener("leavepictureinpicture", saiu);
  v.addEventListener("webkitpresentationmodechanged", safari);
  v.addEventListener("pause", salvar);
  v.addEventListener("ended", salvar);
  atual = {
    ...e,
    parar: () => {
      window.clearInterval(relogio);
      v.removeEventListener("leavepictureinpicture", saiu);
      v.removeEventListener("webkitpresentationmodechanged", safari);
      v.removeEventListener("pause", salvar);
      v.removeEventListener("ended", salvar);
    },
  };
}

/** Fecha a janela flutuante que tocava fora do player (se houver) e encerra o vídeo dela. */
export function encerrarJanela() {
  const e = atual;
  if (!e) return;
  atual = null;
  e.parar();
  const v = e.video as VideoComPip;
  if (document.pictureInPictureElement === v) void document.exitPictureInPicture().catch(() => undefined);
  else if (v.webkitPresentationMode === "picture-in-picture") v.webkitSetPresentationMode?.("inline");
  try { v.pause(); } catch { /* já parado */ }
  for (const f of e.encerrar) {
    try { f(); } catch { /* best effort */ }
  }
  v.remove();
}
