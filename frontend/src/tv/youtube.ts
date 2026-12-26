/**
 * Um vídeo do YouTube na TV. O player que vai dentro de uma página é o mesmo do site, e as TVs antigas o
 * abrem ou não conforme a idade: do Chrome 71 em diante (LG de 2020), sempre; antes do 47 (LG até 2017),
 * nunca. No meio, só tentando: esta TV guarda o que aconteceu. Onde não toca, o app do Vision pede à LG que
 * abra o vídeo no YouTube dela; sem isso, o trailer vai para o celular (TrailerTv).
 */
import { pelaPonte } from "./ponte";
import { ehTv } from "./tv";

/** O player do YouTube toca aqui? */
export type Youtube = "sim" | "talvez" | "nao";
const CHAVE = "vision.youtube";
/** O YouTube muda, e às vezes quem falhou foi a internet: depois disto a TV tenta outra vez. */
const TENTAR_DE_NOVO = 3 * 86_400_000;

let navegador: Youtube | undefined;
/** Quem responde é uma página vazia: a nossa traz de casa o que falta nas TVs antigas. */
function doNavegador(): Youtube {
  if (!ehTv()) return "sim";
  const vazia = document.createElement("iframe");
  vazia.style.display = "none";
  document.body.appendChild(vazia);
  const w = vazia.contentWindow as { queueMicrotask?: unknown; Array: ArrayConstructor } | null;
  const r = !w ? "talvez" : w.queueMicrotask ? "sim" : "includes" in w.Array.prototype ? "talvez" : "nao";
  document.body.removeChild(vazia);
  return r;
}
export function youtubeAqui(): Youtube {
  navegador ??= doNavegador();
  if (navegador !== "talvez") return navegador;
  try {
    const [r, em] = (localStorage.getItem(CHAVE) ?? "").split(" ");
    if (r === "sim" || (r === "nao" && Date.now() - Number(em) < TENTAR_DE_NOVO)) return r;
  } catch { /* sem armazenamento: tenta sempre */ }
  return "talvez";
}
/** O player tocou um vídeo, ou nem começou. Só interessa onde não dava para saber. */
export function guardarYoutube(tocou: boolean) {
  if (youtubeAqui() !== "talvez") return;
  try { localStorage.setItem(CHAVE, `${tocou ? "sim" : "nao"} ${Date.now()}`); } catch { /* sem espaço: tenta de novo na próxima */ }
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
