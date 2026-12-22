/**
 * A ordem dos resultados da busca: os add-ons devolvem cada um na sua ordem e o
 * servidor junta tudo; aqui o que tem o nome igual ao digitado vem primeiro,
 * depois o que começa com ele, o que tem uma palavra que começa com ele e, por
 * último, o resto (na ordem de antes).
 */
const sem = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function ordenarPorRelevancia<T extends { name: string }>(itens: readonly T[], termo: string): T[] {
  const t = sem(termo);
  if (!t) return [...itens];
  const nota = (nome: string) => {
    const n = sem(nome);
    if (n === t) return 0;
    if (n.startsWith(t)) return 1;
    if (n.split(" ").some((p) => p.startsWith(t))) return 2;
    if (n.includes(t)) return 3;
    return 4;
  };
  return itens.map((m, i) => ({ m, i, n: nota(m.name) })).sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.m);
}
