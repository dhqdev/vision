/** Pede a intro (o Mochi escrevendo VISION) ao entrar num perfil. */
export const EVENTO_INTRO = 'vision-intro';

export type PedidoIntro = {
  /** Chamado no fim da intro (ou quando ela é pulada), com a intro ainda na tela: para trocar de perfil por baixo. */
  depois?: () => void;
  /** Marcado por quem tocou a intro. */
  atendido?: boolean;
};

/** Toca a intro agora. Com `depois`, ela fica na marca pronta no fim e chama `depois` (troca de perfil). */
export function pedirIntro(depois?: () => void): void {
  const pedido: PedidoIntro = { depois };
  window.dispatchEvent(new CustomEvent<PedidoIntro>(EVENTO_INTRO, { detail: pedido }));
  // Ninguém para tocar: segue direto.
  if (!pedido.atendido) depois?.();
}
