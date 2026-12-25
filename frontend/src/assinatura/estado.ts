/**
 * A assinatura da conta e o pagamento por Pix (Mercado Pago): os tipos, as chamadas e a
 * situação que o app inteiro acompanha. Com a cobrança desligada no painel, nada disto aparece.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { currentUser, get, post } from "../api";
import { EVENTO_ASSINATURA } from "./evento";

export interface Assinatura {
  id: number;
  userId: string;
  email: string;
  userName: string;
  planId: number | null;
  planName: string;
  planPriceCents: number;
  planDays: number;
  status: "active" | "suspended" | "cancelled";
  startsAt: number;
  /** null = não vence. */
  expiresAt: number | null;
  priceCents: number;
  trial: boolean;
  note: string;
  createdAt: number;
  updatedAt: number;
  state: "active" | "scheduled" | "expired" | "suspended" | "cancelled";
  daysLeft: number | null;
}

export interface Plano {
  id: number;
  name: string;
  description: string;
  priceCents: number;
  durationDays: number;
  active: boolean;
  subscribers: number;
}

export interface Pagamento {
  id: number;
  userId: string;
  email?: string;
  userName?: string;
  planId: number | null;
  planName: string;
  priceCents: number;
  days: number;
  status: "pending" | "approved" | "refused" | "expired";
  reason: string;
  createdAt: number;
  decidedAt: number | null;
}

export interface PixGerado {
  paymentId: number;
  planId: number;
  planName: string;
  days: number;
  priceCents: number;
  /** O copia e cola. */
  code: string;
  expiresAt: number;
}

/** A situação da conta: a cobrança está ligada? esta conta pode assistir agora? */
export interface Situacao {
  enabled: boolean;
  allowed: boolean;
  subscription: Assinatura | null;
}

export const gerarPix = (planId?: number) => post<PixGerado>("/api/billing/pix", planId ? { planId } : {});
export const situacaoDoPix = (id: number) => get<{ payment: Pagamento; allowed: boolean }>(`/api/billing/pix/${id}`);
export const meusPagamentos = () => get<{ payments: Pagamento[] }>("/api/billing/payments").then((r) => r.payments);
const planosAVenda = () => get<{ plans: Plano[] }>("/api/billing/plans").then((r) => r.plans);

/** Renovação: o Pix abre quando faltam 2 dias ou menos para a assinatura paga vencer. */
export const DIAS_PARA_RENOVAR = 2;
export const DIA = 86_400_000;

/** "R$ 1.234,50". À mão: nas TVs de 2016 o navegador escrevia "R$1234,5". */
export const reais = (c: number) => { const [inteiro, centavos] = (Math.abs(c) / 100).toFixed(2).split("."); return `${c < 0 ? "-" : ""}R$\u00a0${inteiro.replace(/\B(?=(\d{3})+$)/g, ".")},${centavos}`; };
export const dataBr = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
export const dataHoraBr = (ms: number) => `${dataBr(ms)} às ${new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;

/* ───────────── a situação, uma só para o app inteiro ───────────── */

const CACHE = "vision.assinatura";
interface Guardada { de: string; situacao: Situacao }

function lerCache(): Guardada | null {
  try {
    const g = JSON.parse(localStorage.getItem(CACHE) ?? "null") as Guardada | null;
    return g?.de && g.situacao ? g : null;
  } catch {
    return null;
  }
}

let guardada = lerCache();
const ouvintes = new Set<() => void>();
const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
};

/** Pergunta ao servidor. Sem rede fica o que já se sabia: quem decide se o vídeo toca é ele. */
export async function conferirAssinatura(): Promise<void> {
  const de = currentUser()?.id;
  if (!de) return;
  let situacao: Situacao;
  try {
    situacao = await get<Situacao>("/api/billing");
  } catch {
    return;
  }
  if (currentUser()?.id !== de) return;
  if (guardada?.de === de && JSON.stringify(guardada.situacao) === JSON.stringify(situacao)) return;
  guardada = { de, situacao };
  try {
    localStorage.setItem(CACHE, JSON.stringify(guardada));
  } catch {
    /* modo privado */
  }
  ouvintes.forEach((f) => f());
}

/** A situação da conta que está usando o app (null: ainda não se sabe). */
export function useAssinatura(): Situacao | null {
  const g = useSyncExternalStore(assinar, () => guardada);
  return g && g.de === currentUser()?.id ? g.situacao : null;
}

/**
 * Acompanha a assinatura com o app aberto: ao entrar, ao voltar para o app, quando o servidor avisa
 * e de tempos em tempos (bloqueado, a cada 30 s: a pessoa paga no celular e a TV libera sozinha).
 * Devolve a situação só quando a conta está bloqueada.
 */
export function useBloqueio(userId: string | undefined): Situacao | null {
  const s = useAssinatura();
  const bloqueado = !!userId && !!s && !s.allowed;
  useEffect(() => {
    if (!userId) return;
    void conferirAssinatura();
    const t = window.setInterval(() => void conferirAssinatura(), bloqueado ? 30_000 : 5 * 60_000);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void conferirAssinatura();
    };
    const aoMudar = () => void conferirAssinatura();
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener(EVENTO_ASSINATURA, aoMudar);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener(EVENTO_ASSINATURA, aoMudar);
    };
  }, [userId, bloqueado]);
  return bloqueado ? s : null;
}

/** Os planos à venda, do mais barato ao mais caro. */
export function usePlanos(): { planos: Plano[]; carregando: boolean } {
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [carregando, setCarregando] = useState(true);
  useEffect(() => {
    let vivo = true;
    planosAVenda()
      .then((p) => vivo && setPlanos(p))
      .catch(() => undefined) // sem lista: o Pix usa o plano padrão
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, []);
  return { planos, carregando };
}
