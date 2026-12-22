import { startTransition, useEffect, useState } from "react";

/** O respiro entre uma leva e a próxima: dá tempo de atender o dedo e desenhar. */
const RESPIRO_MS = 32;

/**
 * Monta uma lista comprida aos poucos: na hora, só os `cabem` primeiros (o que a
 * tela mostra); o resto, de `leva` em `leva`, nos intervalos. A tela aparece e já
 * responde ao toque, em vez de esperar por dezenas de cartões que ninguém vê ainda.
 * Devolve quantos itens podem ser montados agora.
 */
export function useAosPoucos(total: number, cabem: number, leva = 1): number {
  const [n, setN] = useState(cabem);
  useEffect(() => {
    if (n >= total) return;
    const t = window.setTimeout(() => startTransition(() => setN((v) => v + leva)), RESPIRO_MS);
    return () => window.clearTimeout(t);
  }, [n, total, leva]);
  return Math.min(n, total);
}
