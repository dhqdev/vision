/**
 * Um vídeo do YouTube na TV. O player que vai dentro de uma página usa queueMicrotask, que só existe do
 * Chrome 71 em diante: nas LG até 2020, e nas outras TVs da mesma época, ele nem começa. Nessas LG, o app
 * do Vision pede à TV que abra o vídeo no YouTube dela; onde não dá, o trailer vai para o celular (TrailerTv).
 * É o último recurso: antes vem o arquivo de vídeo, que toca em qualquer TV (trailer/trailer.ts).
 */
import { pelaPonte } from "./ponte";

/** O player do YouTube abre neste navegador? Quem responde é uma página vazia: a nossa traz de casa o que falta. */
export function tocaYoutube(): boolean {
  const vazia = document.createElement("iframe");
  vazia.style.display = "none";
  document.body.appendChild(vazia);
  const toca = !!vazia.contentWindow && "queueMicrotask" in vazia.contentWindow;
  vazia.remove();
  return toca;
}

interface PonteDaLg { onservicecallback?: (resposta: string) => void; call: (servico: string, dados: string) => void }
let presa: PonteDaLg | null = null; // solta, a TV recolhe o objeto e a resposta não chega

/** Abre o vídeo no app do YouTube da LG. Devolve false se não é o app da LG, ou se a TV não abriu. */
export function abrirNoYoutube(video: string): Promise<boolean> {
  return new Promise((pronto) => {
    const fim = (abriu: boolean) => { window.clearTimeout(prazo); window.removeEventListener("message", ouvir); pronto(abriu); };
    const ouvir = (e: MessageEvent) => {
      const r = (e.data as { vision?: string } | null)?.vision;
      if (e.source === window.parent && (r === "youtube-abriu" || r === "youtube-nao")) fim(r === "youtube-abriu");
    };
    const prazo = window.setTimeout(() => fim(false), 2500);
    // Pela ponte, quem fala com a TV é a porta de entrada do app; sem ela, esta página mesmo.
    if (pelaPonte() && window.parent !== window) {
      window.addEventListener("message", ouvir);
      window.parent.postMessage({ vision: "youtube", video }, "*");
      return;
    }
    const Ponte = (window as Window & { PalmServiceBridge?: new () => PonteDaLg }).PalmServiceBridge;
    if (!Ponte) { fim(false); return; }
    try {
      presa = new Ponte();
      presa.onservicecallback = (r) => { try { fim((JSON.parse(r) as { returnValue?: boolean }).returnValue !== false); } catch { fim(false); } };
      presa.call("luna://com.webos.applicationManager/launch", JSON.stringify({ id: "youtube.leanback.v4", params: { contentTarget: `v=${video}` } }));
    } catch { fim(false); }
  });
}
