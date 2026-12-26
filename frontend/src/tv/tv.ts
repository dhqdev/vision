/**
 * Vision dentro de uma TV: Android TV, Google TV, Fire TV e TV Box (pelo app
 * Vision TV), LG (webOS) e Samsung (Tizen), ou o navegador da TV de qualquer marca.
 *
 * Todas mostram o mesmo app da web. Aqui fica só o que muda: saber em que TV
 * estamos, a área lógica de 1920 x 1080 (o mesmo tamanho de letra e de capa em
 * qualquer resolução), traduzir as teclas do controle e sair do app. Andar com
 * as setas é do controle.ts.
 */
import { avisarPorta, ligarPonte, tentarPelaPonte, versaoDaPonte } from "./ponte";
import { ajustarVhNaTv } from "./vh";

export type MarcaTv = "android" | "webos" | "tizen";

type JanelaTv = Window & {
  tizen?: {
    tvinputdevice?: { registerKey?: (nome: string) => void };
    application?: { getCurrentApplication?: () => { exit: () => void } };
  };
  webOS?: { platformBack?: () => void };
  PalmSystem?: { platformBack?: () => void };
  /** Ponte do app Vision TV para Android (apps/android). */
  VisionApp?: { versao?: () => string; sair?: () => void; telaAcesa?: (sim: boolean) => void; abrirTeclado?: () => void };
  /** O app Android chama no lugar da tecla Voltar, que não chega à página. */
  __visionVoltar?: () => void;
  /** As teclas que o Android não entrega à página (mídia, canal, menu); `repetida`: a pessoa está segurando. */
  __visionTecla?: (nome: string, repetida: boolean) => void;
};

const MARCAS: readonly string[] = ["android", "webos", "tizen"];
const GUARDA = "vision.modo-tv";
const GUARDA_APP = "vision.app-tv";

/**
 * TV Android pelo nome que ela dá: o app Vision TV se anuncia com "VisionTV"; o
 * resto são os nomes dos navegadores das TVs e das TV Box (Android TV, Google
 * TV, Fire TV "AFT…", BRAVIA, Mi Box, Shield, Chromecast).
 */
const UA_ANDROID = /VisionTV|Android ?TV|Google ?TV|\bAFT[A-Z]{1,4}\b|BRAVIA|MiBOX|Mi Box|SHIELD|CrKey|Chromecast|\bAndroid\b.*\b(SMART-?TV|TV ?Box)\b/i;

/** As outras TVs, pelo navegador delas: Hisense e Toshiba (VIDAA), Philips, Panasonic, Sharp, Sony e Samsung de antes do Tizen, Vizio. */
export const UA_OUTRAS = /SMART-?TV|HbbTV|VIDAA|VIERA|NETTV|Opera TV|\bOMI\/|Vewd|TitanOS|AQUOS|Maple|SonyDTV|VIZIO|SmartCast|CE-HTML/i;

const janela = () => window as JanelaTv;

/** `?tv=android` (ou webos, tizen, 1): o app da TV abre o site assim, o da LG com a versão dele (`&app=1.1.0`). `?tv=0` desliga. Vale até fechar. */
function marcaPedida(): MarcaTv | "nao" | null {
  try {
    const endereco = new URLSearchParams(window.location.search);
    const pedido = endereco.get("tv"), app = endereco.get("app") ?? "";
    if (/^[\d.]{1,12}$/.test(app)) sessionStorage.setItem(GUARDA_APP, app);
    if (pedido === "0") sessionStorage.setItem(GUARDA, "nao");
    else if (pedido) {
      const m = MARCAS.indexOf(pedido) >= 0 ? pedido : pedido === "1" ? "android" : "";
      if (m) sessionStorage.setItem(GUARDA, m);
    }
    const guardada = sessionStorage.getItem(GUARDA);
    if (guardada === "nao") return "nao";
    if (guardada && MARCAS.indexOf(guardada) >= 0) return guardada as MarcaTv;
  } catch { /* sem sessionStorage */ }
  return null;
}

function descobrir(): MarcaTv | null {
  if (typeof window === "undefined") return null;
  const pedida = marcaPedida();
  if (pedida === "nao") return null;
  if (pedida) return pedida;
  const ua = navigator.userAgent;
  const w = janela();
  if (/Tizen/i.test(ua) || w.tizen) return "tizen";
  if (/Web0S|webOS|NetCast/i.test(ua) || w.webOS || w.PalmSystem) return "webos";
  if (UA_ANDROID.test(ua) || w.VisionApp) return "android";
  if (UA_OUTRAS.test(ua) && !/Mobile/i.test(ua)) return "android"; // andam igual: setas, OK e Voltar. AQUOS também é celular
  return null;
}

let marca: MarcaTv | null | undefined;
/** Qual TV é esta (null: não é TV). Não muda enquanto a página está aberta. */
export function marcaTv(): MarcaTv | null {
  if (marca === undefined) marca = descobrir();
  return marca;
}
export const ehTv = () => marcaTv() !== null;
/** A versão do app Vision TV instalado ("" fora dele). */
export function versaoDoApp(): string {
  try { return janela().VisionApp?.versao?.() ?? (versaoDaPonte() || sessionStorage.getItem(GUARDA_APP) || ""); } catch { return ""; }
}
/** Dentro do app Vision TV (e não no navegador da TV). */
export const noAppDaTv = () => typeof window !== "undefined" && (!!janela().VisionApp || /VisionTV/i.test(navigator.userAgent));

/* ───────────── A área de 1920 x 1080 ───────────── */

/**
 * O zoom fica no <html>: a janela pode ter 1280, 1920 ou 3840 de largura e o
 * desenho é sempre o mesmo. O teclado da LG encolhe a altura da janela quando
 * abre; aí a conta segue só a largura, senão o app inteiro encolhia.
 */
function ajustarEscala() {
  const largura = window.innerWidth || window.screen?.width || 1920;
  const altura = window.innerHeight || window.screen?.height || 1080;
  const teclado = altura < largura * 0.5;
  const escala = teclado ? largura / 1920 : Math.min(largura / 1920, altura / 1080);
  const zoom = Math.round(Math.max(0.4, Math.min(4, escala)) * 1000) / 1000;
  const estilo = document.documentElement.style as CSSStyleDeclaration & { zoom: string };
  estilo.zoom = zoom === 1 ? "" : String(zoom);
  if (zoom !== 1) ajustarVhNaTv(zoom);
}

/* ───────────── Teclas ───────────── */

/** Voltar: Samsung 10009, LG 461, teclado e Fire TV 27. Em outras marcas é o apagar do teclado (8), fora de um campo. */
const VOLTAR = [10009, 461, 27];
const APAGAR = 8;
const escrevendo = (e: Event) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as Element | null)?.tagName ?? "");
const PLAY = 415;
const PAUSA = 19;
const PLAY_PAUSA = [10252, 179];
const PARAR = 413;
const AVANCAR = [417, 228];
const RETROCEDER = [412, 227];

/** As teclas do controle pelo número: em TV antiga o nome delas vem vazio ou "Unidentified". */
const POR_CODIGO: Record<number, string> = {
  37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown", 13: "Enter",
  33: "PageUp", 34: "PageDown", 427: "ChannelUp", 428: "ChannelDown", // canal + e -: LG; Samsung e as outras
  48: "0", 49: "1", 50: "2", 51: "3", 52: "4", 53: "5", 54: "6", 55: "7", 56: "8", 57: "9",
};

/** Só o que a Samsung entrega se o app pedir. */
const TECLAS_SAMSUNG = [
  "MediaPlay", "MediaPause", "MediaPlayPause", "MediaStop", "MediaFastForward", "MediaRewind", "ChannelUp", "ChannelDown",
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
];

/** `daTv`: apertada por programa. O `isTrusted` diria isso, mas só existe do Chrome 46 em diante (LG de 2018). */
type Tecla = KeyboardEvent & { daTv?: boolean };

/** Aperta uma tecla por programa. Devolve true quando alguém tratou (preventDefault). */
export function apertar(key: string, keyCode: number, alvo: EventTarget | null = document.activeElement): boolean {
  const e: Tecla = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  Object.defineProperty(e, "keyCode", { get: () => keyCode });
  if (e.key !== key) Object.defineProperty(e, "key", { get: () => key }); // antes do Chrome 51 o nome se perdia
  e.daTv = true;
  return !(alvo ?? document).dispatchEvent(e);
}

type AcaoDeMidia = "play" | "pausa" | "alternar" | "parar" | "avancar" | "retroceder";
const midias: ((a: AcaoDeMidia) => boolean)[] = [];
/** O player que está na tela trata as teclas de mídia do controle. Devolve como parar. */
export function aoApertarMidia(f: (a: AcaoDeMidia) => boolean): () => void {
  midias.push(f);
  return () => { const i = midias.indexOf(f); if (i >= 0) midias.splice(i, 1); };
}
function midia(a: AcaoDeMidia): boolean {
  for (let i = midias.length - 1; i >= 0; i--) if (midias[i](a)) return true;
  const v = document.querySelector("video");
  if (!v) return false;
  if (a === "play" || (a === "alternar" && v.paused)) void v.play().catch(() => undefined);
  else if (a === "pausa" || a === "parar" || a === "alternar") v.pause();
  else return false;
  return true;
}

let aoVoltarNaTv: (() => void) | null = null;
/** O controle.ts diz o que fazer com o Voltar. */
export function definirVoltar(f: () => void) { aoVoltarNaTv = f; }

function traduzir(e: Tecla) {
  if (e.daTv || e.isTrusted === false) return; // já é uma tecla traduzida por nós
  const n = e.keyCode;
  const certa = POR_CODIGO[n];
  // Num campo de texto o número é uma letra a mais: quem escreve é o navegador.
  if (certa && e.key !== certa && !(certa.length === 1 && escrevendo(e))) {
    e.preventDefault();
    e.stopImmediatePropagation();
    apertar(certa, n, e.target);
    return;
  }
  if (VOLTAR.indexOf(n) >= 0 || e.key === "GoBack" || e.key === "BrowserBack" || (n === APAGAR && !escrevendo(e))) {
    e.preventDefault();
    e.stopImmediatePropagation();
    aoVoltarNaTv?.();
    return;
  }
  const a: AcaoDeMidia | null = n === PLAY || e.key === "MediaPlay" ? "play" : n === PAUSA || e.key === "MediaPause" ? "pausa"
    : PLAY_PAUSA.indexOf(n) >= 0 || e.key === "MediaPlayPause" ? "alternar" : n === PARAR || e.key === "MediaStop" ? "parar"
      : AVANCAR.indexOf(n) >= 0 || e.key === "MediaFastForward" ? "avancar" : RETROCEDER.indexOf(n) >= 0 || e.key === "MediaRewind" ? "retroceder" : null;
  if (a && midia(a)) { e.preventDefault(); e.stopImmediatePropagation(); }
}

const DE_MIDIA: Record<string, AcaoDeMidia> = {
  MediaPlay: "play", MediaPause: "pausa", MediaPlayPause: "alternar", MediaStop: "parar", MediaFastForward: "avancar", MediaRewind: "retroceder",
};
function teclaDoApp(nome: string, repetida: boolean) {
  const a = DE_MIDIA[nome];
  if (a) { if (!repetida || a === "avancar" || a === "retroceder") midia(a); return; }
  if (repetida && nome === "ContextMenu") return;
  apertar(nome, 0, document.querySelector(".dpad-focused") ?? document.activeElement);
}

/* ───────────── A tela acesa e o teclado (app Android) ───────────── */

/** Com vídeo tocando a TV fica acesa; parado, ela apaga e mostra o protetor de tela como sempre. */
function vigiarVideo() {
  let acesa = false;
  const ver = () => {
    const toca = Array.prototype.some.call(document.querySelectorAll("video"), (v: HTMLVideoElement) => !v.paused && !v.ended);
    if (toca === acesa) return;
    acesa = toca;
    try { janela().VisionApp?.telaAcesa?.(toca); } catch { /* app antigo */ }
  };
  document.addEventListener("playing", ver, true);
  document.addEventListener("pause", ver, true);
  document.addEventListener("ended", ver, true);
  window.setInterval(ver, 5000); // o player fechou: o vídeo sai da página sem avisar
}
/** Abre o teclado da TV para o campo que acabou de receber o foco. */
export function pedirTeclado() {
  try { janela().VisionApp?.abrirTeclado?.(); } catch { /* o navegador abre sozinho */ }
}

/* ───────────── Sair ───────────── */

/** Fecha o app e volta ao menu da TV. */
export function sairDoApp() {
  const w = janela();
  try { if (w.VisionApp?.sair) { w.VisionApp.sair(); return; } } catch { /* tenta o próximo */ }
  try { if (w.tizen?.application?.getCurrentApplication) { w.tizen.application.getCurrentApplication().exit(); return; } } catch { /* tenta o próximo */ }
  if (avisarPorta("sair")) return; // LG antiga: quem fala com a TV é a porta de entrada do app
  // LG: platformBack volta ao menu; window.close() fazia a TV fechar e reabrir o app.
  try {
    if (w.webOS?.platformBack) { w.webOS.platformBack(); return; }
    if (w.PalmSystem?.platformBack) { w.PalmSystem.platformBack(); return; }
  } catch { /* tenta o próximo */ }
  try { window.close(); } catch { /* o navegador da TV não deixa: fica aberto */ }
}

let ultimoVoltar = 0;
/** Voltar na tela inicial: o primeiro avisa, o segundo (em até 2,5 s) sai. */
export function pedirParaSair() {
  const agora = Date.now();
  if (agora - ultimoVoltar < 2500) { sairDoApp(); return; }
  ultimoVoltar = agora;
  avisarNaTv("Aperte Voltar de novo para sair do Vision", 2500);
}

/** Um aviso curto no pé da tela. */
export function avisarNaTv(texto: string, ms = 2600) {
  document.querySelector(".tv-aviso")?.remove();
  const el = document.createElement("div");
  el.className = "tv-aviso";
  el.setAttribute("role", "status");
  el.textContent = texto;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), ms);
}

/* ───────────── Ligar ───────────── */

/**
 * TV antiga ou fraca: transições leves (movimento.ts) e enfeites mais simples (enfeites.ts). Sem "Chrome" no
 * nome do navegador, é o WebKit das primeiras LG e Samsung (2014 a 2016), as mais fracas de todas.
 */
function tvLenta(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number };
  const chrome = Number(/Chrome\/(\d+)/.exec(n.userAgent)?.[1] ?? 0);
  return chrome < 60 || (n.hardwareConcurrency || 4) <= 2 || (n.deviceMemory ?? 4) <= 1;
}

let ligado = false;
/** Liga o modo TV (uma vez, antes de montar o app). Fora da TV não faz nada. */
export function ligarTv() {
  const m = marcaTv();
  if (ligado || !m) return;
  ligado = true;
  ligarPonte();
  document.documentElement.classList.add("modo-tv", `tv-${m}`);
  if (tvLenta()) document.documentElement.classList.add("tv-lenta");
  // Sem isto a TV Box abre com 960 px (tela 1080p com densidade 2) e entravam as regras de tablet.
  document.querySelector('meta[name="viewport"]')?.setAttribute("content", "width=1920, user-scalable=no");
  ajustarEscala();
  window.addEventListener("resize", ajustarEscala);
  // Algumas TVs só informam o tamanho final da janela depois de abrir.
  window.setTimeout(ajustarEscala, 800);
  window.setTimeout(ajustarEscala, 3000);
  if (m === "tizen") {
    for (const t of TECLAS_SAMSUNG) {
      try { janela().tizen?.tvinputdevice?.registerKey?.(t); } catch { /* tecla que esta TV não tem */ }
    }
  }
  window.addEventListener("keydown", traduzir, true);
  // Capa que não carregou some (a TV antiga desenha um ícone quebrado no lugar).
  const capa = (e: Event) => {
    const el = e.target;
    if (!(el instanceof HTMLImageElement)) return;
    // Pela ponte há uma segunda chance: quem desenhou a imagem só fica sabendo se ela falhar de novo.
    if (e.type === "error" && tentarPelaPonte(el)) { e.stopPropagation(); return; }
    el.style.visibility = e.type === "error" ? "hidden" : "";
  };
  document.addEventListener("error", capa, true);
  document.addEventListener("load", capa, true);
  janela().__visionVoltar = () => aoVoltarNaTv?.();
  janela().__visionTecla = teclaDoApp;
  if (janela().VisionApp?.telaAcesa) vigiarVideo();
}
