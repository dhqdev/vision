/** A assinatura em palavras: o selo, a frase e quando o Pix da renovação abre. */
import { DIA, DIAS_PARA_RENOVAR, dataBr, dataHoraBr, type Assinatura, type Pagamento } from "./estado";

export interface Selo { rotulo: string; cor: "verde" | "amarelo" | "vermelho" | "cinza" | "azul" }

export function seloDa(a: Assinatura | null): Selo {
  if (!a) return { rotulo: "Sem assinatura", cor: "cinza" };
  if (a.state === "active") {
    if (a.daysLeft === null) return { rotulo: "Ativa", cor: "verde" };
    if (a.daysLeft <= 1) return { rotulo: "Vence em menos de 1 dia", cor: "amarelo" };
    return a.daysLeft <= 7 ? { rotulo: `Vence em ${a.daysLeft} dias`, cor: "amarelo" } : { rotulo: "Ativa", cor: "verde" };
  }
  const nomes = { expired: "Vencida", suspended: "Suspensa", cancelled: "Cancelada", scheduled: "Agendada" };
  return { rotulo: nomes[a.state], cor: a.state === "scheduled" ? "azul" : "vermelho" };
}

export const nomeDoPlano = (a: Assinatura | null) => (!a ? "Sem assinatura" : a.trial ? "Teste grátis" : a.planName || "Personalizada");

/** Já dá para pagar? O teste grátis e quem venceu pagam quando quiserem; a renovação, nos últimos dias. */
export type Renovacao = { tipo: "livre" } | { tipo: "espera"; em: number } | { tipo: "nada"; texto: string };

export function renovacaoDa(a: Assinatura | null, agora: number): Renovacao {
  if (a?.state === "suspended") return { tipo: "nada", texto: "Sua assinatura está suspensa. Fale com o suporte para reativar." };
  if (a?.state === "scheduled") return { tipo: "nada", texto: `Sua assinatura começa em ${dataBr(a.startsAt)}. Não precisa pagar agora.` };
  if (!a || a.trial || a.state !== "active") return { tipo: "livre" };
  if (a.expiresAt === null) return { tipo: "nada", texto: "Sua assinatura não vence, então não precisa pagar." };
  const em = a.expiresAt - DIAS_PARA_RENOVAR * DIA;
  return agora >= em ? { tipo: "livre" } : { tipo: "espera", em };
}

export function resumoDa(a: Assinatura | null, r: Renovacao): string {
  if (!a) return "Você ainda não tem uma assinatura. Para liberar o acesso, pague o Pix aqui.";
  if (r.tipo === "nada") return r.texto;
  if (a.state === "expired") return `${a.trial ? "Seu teste grátis acabou" : "Sua assinatura venceu"} em ${dataBr(a.expiresAt ?? 0)}. Pague o Pix aqui para voltar a assistir.`;
  if (a.state === "cancelled") return "Sua assinatura foi cancelada. Pague o Pix aqui para assinar de novo.";
  if (a.trial) return `Você está no teste grátis até ${dataHoraBr(a.expiresAt ?? 0)}. Para continuar depois, pague o Pix aqui.`;
  if (r.tipo === "livre") return "Sua assinatura está acabando. O Pix da renovação já está liberado: renove para não perder o acesso.";
  return "Tudo certo! Sua assinatura está em dia.";
}

export const SELO_PAGAMENTO: Record<Pagamento["status"], Selo> = {
  approved: { rotulo: "Aprovado", cor: "verde" },
  refused: { rotulo: "Recusado", cor: "vermelho" },
  pending: { rotulo: "Esperando o Pix", cor: "amarelo" },
  expired: { rotulo: "Pix vencido", cor: "cinza" },
};
