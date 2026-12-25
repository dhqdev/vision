import { pelaPonte } from "../tv/ponte";

/**
 * O aparelho diz que está sem rede: nem adianta pedir. Pela ponte da LG antiga (tv/ponte.ts) o
 * palpite do navegador não conta: quem fala com a internet é ela, e responde com o motivo.
 */
export const semRede = () => typeof navigator !== "undefined" && navigator.onLine === false && !pelaPonte();
