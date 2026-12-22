/**
 * O Vision da TV está sempre na versão mais nova: ao abrir, ao voltar do menu
 * da TV e de tempos em tempos ele pergunta ao servidor qual é a página atual.
 * Mudou: recarrega, mas nunca no meio de um vídeo nem de quem está escolhendo.
 */
import { aoTeclar } from "./controle";

const TEMPO = 20 * 60_000;
const PARADO = 90_000;
const SCRIPT = /\/assets\/index-[\w-]+\.js/;

const daPagina = () => {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
  return s ? SCRIPT.exec(s.src)?.[0] ?? "" : "";
};

export function manterAtualizado(): void {
  const atual = daPagina();
  if (!atual) return; // desenvolvimento
  const abriu = Date.now();
  let tecla = 0;
  let mudou = false;
  let ultima = 0;
  aoTeclar(() => { tecla = Date.now(); return false; });

  const livre = () => !document.querySelector("video") && (!tecla ? true : Date.now() - tecla > PARADO);
  const trocar = () => { if (mudou && livre()) window.location.reload(); };
  /** Uma recarga por versão: se um cache no caminho insistir na antiga, a TV não fica recarregando sem parar. */
  const primeiraVez = (nova: string) => {
    try {
      if (sessionStorage.getItem("vision.recarregou") === nova) return false;
      sessionStorage.setItem("vision.recarregou", nova);
      return true;
    } catch { return false; }
  };
  const perguntar = () => {
    if (mudou) { trocar(); return; }
    if (document.hidden || Date.now() - ultima < 30_000) return;
    ultima = Date.now();
    void fetch("/index.html", { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).then((html) => {
      const nova = SCRIPT.exec(html)?.[0] ?? "";
      mudou = !!nova && nova !== atual && primeiraVez(nova);
      trocar();
    }).catch(() => undefined);
  };
  window.setTimeout(perguntar, 1500);
  window.setInterval(() => { if (mudou) trocar(); else if (Date.now() - Math.max(ultima, abriu) > TEMPO) perguntar(); }, 30_000);
  document.addEventListener("visibilitychange", perguntar);
}
