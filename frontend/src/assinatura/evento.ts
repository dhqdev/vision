/** A assinatura mudou (pagamento aprovado, o painel mexeu nela, ou o servidor recusou um vídeo): confere de novo. */
export const EVENTO_ASSINATURA = "vision:assinatura";
export const avisarAssinatura = () => window.dispatchEvent(new Event(EVENTO_ASSINATURA));
