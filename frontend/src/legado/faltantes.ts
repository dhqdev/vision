/**
 * O pouco que falta no navegador de TVs de 2018 a 2021 (Chrome 68 a 91), que
 * rodam o pacote moderno. As mais antigas têm a lista completa em
 * vite/polyfillsTv.ts. Navegador novo só faz as perguntas e segue.
 */
const por = (alvo: object, nome: string, valor: unknown) => {
  if (!(nome in alvo)) Object.defineProperty(alvo, nome, { value: valor, configurable: true, writable: true });
};

por(Array.prototype, "flat", function (this: unknown[], fundo = 1): unknown[] {
  return this.reduce<unknown[]>((a, x) => a.concat(fundo > 1 && Array.isArray(x) ? (x as unknown[]).flat(fundo - 1) : x), []);
});
por(Array.prototype, "flatMap", function (this: unknown[], f: (x: unknown, i: number, l: unknown[]) => unknown, eu?: unknown): unknown[] {
  return this.map(f, eu).flat();
});
por(Array.prototype, "at", function (this: unknown[], i: number): unknown { return this[i < 0 ? this.length + i : i]; });
por(Object, "fromEntries", (pares: Iterable<[string, unknown]>) => {
  const o: Record<string, unknown> = {};
  for (const [k, v] of pares) o[k] = v;
  return o;
});
por(Object, "hasOwn", (o: object, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k));
por(String.prototype, "replaceAll", function (this: string, a: string, b: string) { return this.split(a).join(b); });
por(Promise, "allSettled", (l: Iterable<unknown>) => Promise.all(Array.from(l, (p) => Promise.resolve(p).then(
  (value) => ({ status: "fulfilled", value }), (reason: unknown) => ({ status: "rejected", reason })))));
por(window, "globalThis", window);
por(window, "queueMicrotask", (f: () => void) => { void Promise.resolve().then(f); });

// "há 3 dias", "ontem" (Chrome 71): a TV fala português, então a frase é montada aqui.
if (typeof Intl !== "undefined") {
  const NOMES: Record<string, [string, string]> = {
    second: ["segundo", "segundos"], minute: ["minuto", "minutos"], hour: ["hora", "horas"], day: ["dia", "dias"],
    week: ["semana", "semanas"], month: ["mês", "meses"], year: ["ano", "anos"],
  };
  por(Intl, "RelativeTimeFormat", class {
    format(valor: number, unidade: string): string {
      const u = unidade.replace(/s$/, "");
      if (u === "day" && Math.abs(valor) < 2) return valor < 0 ? "ontem" : valor > 0 ? "amanhã" : "hoje";
      if (u === "second" && !valor) return "agora";
      const n = Math.abs(valor);
      const nome = (NOMES[u] ?? [u, u])[n === 1 ? 0 : 1];
      return valor < 0 ? `há ${n} ${nome}` : `em ${n} ${nome}`;
    }
  });
}

export {};
