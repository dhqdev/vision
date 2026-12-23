/**
 * A janela flutuante (picture-in-picture), que continua depois de sair do player.
 *
 * O <video> não pode mudar de lugar na página (o navegador pausa) nem sumir dela
 * (a janela fecha). Por isso, ao sair do player com a janela aberta, o App deixa
 * o player inteiro montado, escondido: o progresso, a troca de fonte e o próximo
 * episódio seguem funcionando.
 *
 * Trocar de vídeo (próximo episódio, outra fonte) refaz o <video>. O que sai
 * espera aqui, parado, segurando a janela, até o novo carregar e entrar no lugar:
 * com uma janela já aberta, o navegador não pede outro toque.
 */

type VideoComPip = HTMLVideoElement & {
  webkitPresentationMode?: string;
  webkitSetPresentationMode?: (m: string) => void;
  webkitSupportsPresentationMode?: (m: string) => boolean;
};

/** A janela fechou: `continuar` diz se a pessoa quer seguir vendo ("voltar para a aba") ou fechou no X. */
export const EVENTO_JANELA_FECHOU = "vision-janela-fechou";

/** Quanto a janela espera o próximo vídeo antes de desistir. */
const ESPERA_DO_PROXIMO_MS = 60_000;
/** Quanto o vídeo novo toca sem recarregar antes de entrar na janela. */
const FIRMAR_MS = 700;

interface Espera { video: HTMLVideoElement; encerrar: (() => void)[]; soltar: () => void; /** O novo está firmando para entrar no lugar. */ passando?: boolean; trocando?: boolean }
let esperando: Espera | null = null;
/** A janela está sendo fechada de propósito: o vídeo que sair não a segura. */
let largando = false;

/** O aparelho abre a janela flutuante. */
export function temPip(): boolean {
  if (document.pictureInPictureEnabled) return true;
  const v = document.createElement("video") as VideoComPip;
  return !!v.webkitSupportsPresentationMode?.("picture-in-picture");
}

/** O vídeo está na janela flutuante agora (Chrome/Edge/Android ou Safari). */
export function emJanelaFlutuante(v: HTMLVideoElement | null): boolean {
  if (!v) return false;
  return document.pictureInPictureElement === v || (v as VideoComPip).webkitPresentationMode === "picture-in-picture";
}

const videoDoPlayer = () => document.querySelector<HTMLVideoElement>(".player-casca video.movie-video");

/** Há uma janela flutuante do player (mesmo que esperando o próximo vídeo). */
export const janelaAberta = () => !!esperando || emJanelaFlutuante(videoDoPlayer());

export async function abrirPip(v: HTMLVideoElement): Promise<void> {
  if (v.requestPictureInPicture && document.pictureInPictureEnabled) await v.requestPictureInPicture();
  else (v as VideoComPip).webkitSetPresentationMode?.("picture-in-picture");
}

export async function fecharPip(v: HTMLVideoElement): Promise<void> {
  if (document.pictureInPictureElement === v) await document.exitPictureInPicture();
  else if (emJanelaFlutuante(v)) (v as VideoComPip).webkitSetPresentationMode?.("inline");
}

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

const avisar = (continuar: boolean) => window.dispatchEvent(new CustomEvent(EVENTO_JANELA_FECHOU, { detail: { continuar } }));

/** O vídeo do player saiu da janela. Fechar no X também pausa, às vezes um instante depois. */
export function saiuDaJanela(v: HTMLVideoElement) {
  window.setTimeout(() => {
    if (!janelaAberta()) avisar(v.isConnected && !v.paused && !v.ended);
  }, 250);
}

/** O player vai montar um vídeo: volta a valer a passagem da janela de um para o outro. */
export const novoVideo = () => { largando = false; };

/** O <video> vai sair da página para entrar outro: fica parado na janela. Devolve onde pôr o que ele encerraria. */
export function segurarJanela(v: HTMLVideoElement): (() => void)[] | null {
  if (largando || !emJanelaFlutuante(v)) return null;
  soltarEspera();
  v.pause();
  guarda().appendChild(v);
  const encerrar: (() => void)[] = [];
  const fechou = () => { if (!emJanelaFlutuante(v) && !esperando?.trocando) { soltarEspera(); avisar(false); } };
  const desistir = window.setTimeout(() => void encerrarJanela(), ESPERA_DO_PROXIMO_MS);
  v.addEventListener("leavepictureinpicture", fechou);
  v.addEventListener("webkitpresentationmodechanged", fechou);
  esperando = {
    video: v, encerrar,
    soltar: () => {
      window.clearTimeout(desistir);
      v.removeEventListener("leavepictureinpicture", fechou);
      v.removeEventListener("webkitpresentationmodechanged", fechou);
    },
  };
  return encerrar;
}

function soltarEspera() {
  const e = esperando;
  if (!e) return;
  esperando = null;
  e.soltar();
  for (const f of e.encerrar) {
    try { f(); } catch { /* o vídeo já ia embora */ }
  }
  e.video.remove();
}

/** O vídeo novo carregou: entra na janela que o de antes segurava. */
export async function assumirJanela(novo: HTMLVideoElement) {
  const e = esperando;
  if (!e || e.passando) return;
  e.passando = true;
  // Logo que toca, o vídeo ainda pode recarregar (acertar a faixa, o ponto). Pedir
  // a janela nessa hora faz o navegador fechá-la: espera firmar, com o antigo segurando.
  let recarregou = false;
  const emptied = () => { recarregou = true; };
  novo.addEventListener("emptied", emptied);
  while (esperando === e && novo.isConnected && emJanelaFlutuante(e.video)) {
    recarregou = false;
    await new Promise((ok) => window.setTimeout(ok, FIRMAR_MS));
    if (recarregou || novo.readyState < 2 || esperando !== e) continue;
    e.trocando = true; // a janela muda de dono: o antigo "sair" dela não é a pessoa fechando
    await abrirPip(novo).catch(() => undefined);
    e.trocando = false;
    if (emJanelaFlutuante(novo)) break;
  }
  novo.removeEventListener("emptied", emptied);
  e.passando = false;
  if (esperando !== e || !novo.isConnected) return; // já veio outro vídeo no lugar deste
  soltarEspera();
  // Este navegador não deixou passar de um para o outro: a janela fechou.
  if (!emJanelaFlutuante(novo)) saiuDaJanela(novo);
}

/** Fecha a janela e para o vídeo dela (abriu outro vídeo ou um canal, saiu da conta). */
export function encerrarJanela() {
  if (!janelaAberta()) return;
  largando = true;
  const v = videoDoPlayer();
  if (v) {
    v.pause();
    void fecharPip(v).catch(() => undefined);
  }
  if (esperando) {
    const parado = esperando.video;
    void fecharPip(parado).catch(() => undefined);
    soltarEspera();
  }
  avisar(false);
}
