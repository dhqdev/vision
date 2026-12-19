/**
 * O rádio do app: um <audio> só, fora do React, que continua tocando quando a
 * pessoa troca de tela (a mini barra mostra o que toca). Usa o mesmo motor da
 * TV ao vivo: se a estação cair, tenta a mesma em outro add-on.
 */
import { useSyncExternalStore } from "react";
import type { MetaPreview } from "../types";
import { buscarFontes, tentativasDe, tocarAoVivo, type Fase } from "./aoVivo";

export interface EstadoRadio { estacao: MetaPreview | null; fase: Fase | null; pausado: boolean; volume: number }

let estado: EstadoRadio = { estacao: null, fase: null, pausado: false, volume: Number(localStorage.getItem("vision.radio.volume") ?? 1) || 1 };
const ouvintes = new Set<() => void>();
const mudar = (p: Partial<EstadoRadio>) => { estado = { ...estado, ...p }; ouvintes.forEach((f) => f()); };

let audio: HTMLAudioElement | null = null;
let parar: (() => void) | null = null;
let pedido = 0;

function elemento(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.preload = "none";
    audio.volume = estado.volume;
    audio.addEventListener("pause", () => mudar({ pausado: true }));
    audio.addEventListener("play", () => mudar({ pausado: false }));
  }
  return audio;
}

/** Recentes (as últimas 12 estações tocadas), para o topo da tela do Rádio. */
export function recentes(): MetaPreview[] {
  try { return JSON.parse(localStorage.getItem("vision.radio.recentes") ?? "[]") as MetaPreview[]; } catch { return []; }
}
function lembrar(m: MetaPreview) {
  const { id, type, name, poster, genres } = m;
  const lista = [{ id, type, name, poster, genres }, ...recentes().filter((r) => !(r.id === id && r.type === type))].slice(0, 12);
  localStorage.setItem("vision.radio.recentes", JSON.stringify(lista));
}

export async function tocarRadio(m: MetaPreview) {
  const id = ++pedido;
  parar?.();
  parar = null;
  mudar({ estacao: m, fase: { tipo: "buscando" }, pausado: false });
  lembrar(m);
  try {
    const r = await buscarFontes(m, "radio");
    if (id !== pedido) return;
    parar = tocarAoVivo(elemento(), m.type, tentativasDe(r), (fase) => { if (id === pedido) mudar({ fase }); }, 12000);
    atualizarSessao(m);
  } catch {
    if (id === pedido) mudar({ fase: { tipo: "fora", motivo: "Não deu para buscar as fontes desta estação." } });
  }
}

export function pararRadio() {
  pedido++;
  parar?.();
  parar = null;
  mudar({ estacao: null, fase: null, pausado: false });
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
}

export function alternarPausa() {
  const a = elemento();
  if (estado.fase?.tipo === "bloqueado") { void a.play().catch(() => undefined); return; }
  if (a.paused) void a.play().catch(() => undefined);
  else a.pause();
}

export function volumeRadio(v: number) {
  const a = elemento();
  a.volume = Math.max(0, Math.min(1, v));
  localStorage.setItem("vision.radio.volume", String(a.volume));
  mudar({ volume: a.volume });
}

/** Controles do sistema (tela bloqueada, fone de ouvido). */
function atualizarSessao(m: MetaPreview) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: m.name, artist: "Vision · Rádio", artwork: m.poster ? [{ src: m.poster, sizes: "512x512" }] : [] });
  navigator.mediaSession.setActionHandler("pause", () => elemento().pause());
  navigator.mediaSession.setActionHandler("play", () => void elemento().play());
  navigator.mediaSession.setActionHandler("stop", pararRadio);
}

export function useRadio(): EstadoRadio {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => estado);
}

/** A TV começou a tocar: o rádio para (um som de cada vez). */
export function silenciarRadio() { if (estado.estacao) pararRadio(); }
