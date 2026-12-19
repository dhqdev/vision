/**
 * Instalar o Vision como app (PWA): guarda o pedido do navegador
 * (beforeinstallprompt) para o cartão "Instalar o app" dos Ajustes.
 */
import { useSyncExternalStore } from "react";

interface PedidoInstalar extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let pedido: PedidoInstalar | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    pedido = e as PedidoInstalar;
    avisar();
  });
  window.addEventListener("appinstalled", () => {
    pedido = null;
    avisar();
  });
}

export const ehIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export const jaInstalado = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** true quando o navegador oferece instalar agora. */
export function usePodeInstalar(): boolean {
  return useSyncExternalStore(
    (f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; },
    () => pedido !== null,
  );
}

export async function instalarApp(): Promise<boolean> {
  if (!pedido) return false;
  const p = pedido;
  await p.prompt();
  const { outcome } = await p.userChoice;
  if (outcome === "accepted") { pedido = null; avisar(); }
  return outcome === "accepted";
}
