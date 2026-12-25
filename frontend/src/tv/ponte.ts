/**
 * O Vision aberto pela ponte do app da LG antiga (apps/webos/servico/ponte.js).
 *
 * Até o webOS 4 a TV recusa os certificados de hoje, então quem busca o site é o serviço do
 * app: a página vem de http://127.0.0.1 e fica num quadro, dentro da porta de entrada dele
 * (apps/webos/app/index.html). Muda pouco: o endereço que se mostra à pessoa, as imagens de
 * fora, que a TV também recusaria, e os recados para a porta de entrada.
 */
interface Ponte { site: string; versao?: string }
const ponte = () => (typeof window === "undefined" ? undefined : (window as Window & { VISION_PONTE?: Ponte }).VISION_PONTE);

export const pelaPonte = () => !!ponte()?.site;
/** O app da TV que trouxe a página ("" fora da ponte). */
export const versaoDaPonte = () => ponte()?.versao ?? "";
/** O endereço do Vision na internet. Pela ponte, o da página só existe dentro da TV. */
export const siteDeVerdade = () => ponte()?.site || window.location.origin;

/** De onde baixar esta imagem: pela ponte, as de outros sites passam por ela. */
export function enderecoDaImagem(url: string): string {
  if (!pelaPonte() || !/^https?:\/\//i.test(url) || url.indexOf(`${window.location.origin}/`) === 0) return url;
  return `/_ponte/imagem?u=${encodeURIComponent(url)}`;
}

/** A imagem falhou vindo direto: tenta de novo pela ponte. Devolve false quando não há o que tentar. */
export function tentarPelaPonte(img: HTMLImageElement): boolean {
  const de = img.getAttribute("src") ?? "";
  const novo = enderecoDaImagem(de);
  if (novo === de) return false;
  img.setAttribute("src", novo);
  return true;
}

/** Um recado para a porta de entrada do app: "abriu" ou "sair". Devolve false fora da ponte. */
export function avisarPorta(recado: "abriu" | "sair"): boolean {
  if (!pelaPonte() || window.parent === window) return false;
  window.parent.postMessage({ vision: recado }, "*");
  return true;
}

/**
 * Um vídeo do YouTube no app do YouTube da TV: o player que vai dentro de uma página é feito para
 * navegadores de hoje, e o da LG antiga pode não abrir. Devolve false fora da ponte, ou se a TV não
 * abriu (não tem o app).
 */
export function abrirNoYoutube(video: string): Promise<boolean> {
  if (!pelaPonte() || window.parent === window) return Promise.resolve(false);
  return new Promise((pronto) => {
    const fim = (abriu: boolean) => { window.clearTimeout(prazo); window.removeEventListener("message", ouvir); pronto(abriu); };
    const ouvir = (e: MessageEvent) => {
      const r = (e.data as { vision?: string } | null)?.vision;
      if (e.source === window.parent && (r === "youtube-abriu" || r === "youtube-nao")) fim(r === "youtube-abriu");
    };
    const prazo = window.setTimeout(() => fim(false), 5000);
    window.addEventListener("message", ouvir);
    window.parent.postMessage({ vision: "youtube", video }, "*");
  });
}

let vigiando = false;
/** A LG de 2014 não deixa trocar o .src: o endereço muda logo depois de escrito, antes de o pedido sair. */
function vigiarEnderecos() {
  if (vigiando) return;
  vigiando = true;
  new MutationObserver((mudancas) => {
    for (const m of mudancas) if (m.target instanceof HTMLImageElement) tentarPelaPonte(m.target);
  }).observe(document, { attributes: true, attributeFilter: ["src"], subtree: true });
}

/** Liga o que muda (uma vez, antes de montar o app). Fora da ponte não faz nada. */
export function ligarPonte() {
  if (!pelaPonte()) return;
  // O React escreve o endereço da <img> de dois jeitos (setAttribute e .src). Trocar aqui vale para o
  // app inteiro; é em cada imagem porque o navegador da LG de 2016 não deixa mudar o .src no protótipo.
  const criar = document.createElement;
  const escrever = Element.prototype.setAttribute;
  document.createElement = function (this: Document, ...a: [string]) {
    const el = criar.apply(this, a);
    if (el instanceof HTMLImageElement) {
      el.setAttribute = (nome: string, valor: string) => escrever.call(el, nome, nome === "src" ? enderecoDaImagem(String(valor)) : valor);
      try {
        Object.defineProperty(el, "src", { configurable: true, get: () => el.currentSrc || el.getAttribute("src") || "", set: (v: string) => el.setAttribute("src", v) });
      } catch { vigiarEnderecos(); }
    }
    return el;
  } as typeof document.createElement;
  // O serviço do app caiu e voltou: é como a internet voltar, e o player e o chat já sabem retomar.
  window.addEventListener("message", (e) => {
    if (e.source === window.parent && (e.data as { vision?: string } | null)?.vision === "ponte-voltou") window.dispatchEvent(new Event("online"));
  });
}
