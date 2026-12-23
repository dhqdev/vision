/** Onde o painel está: `#usuarios/<id>` abre um usuário; `#usuarios?f=new` filtra a lista. */
export type Aba = "painel" | "assistindo" | "monitoramento" | "atualizacoes" | "mensagens" | "usuarios" | "pagamentos" | "planos" | "acessos" | "erros" | "telegram" | "addons";

export const ABAS_VALIDAS: Aba[] = ["painel", "assistindo", "monitoramento", "atualizacoes", "mensagens", "usuarios", "pagamentos", "planos", "acessos", "erros", "telegram", "addons"];

export interface Rota {
  aba: Aba;
  usuario: string | null;
  filtro: string;
}

export type IrPara = (r: Partial<Rota> & { aba: Aba }) => void;

export function lerRota(): Rota {
  const h = decodeURIComponent(location.hash.slice(1)).replace(/^\//, "");
  const [caminho, qs = ""] = h.split("?");
  const [nome, id] = caminho.split("/");
  const aba = ABAS_VALIDAS.includes(nome as Aba) ? (nome as Aba) : "painel";
  return { aba, usuario: id || null, filtro: new URLSearchParams(qs).get("f") ?? "" };
}

export function hashDa(r: Partial<Rota> & { aba: Aba }): string {
  return `#${r.aba}${r.usuario ? `/${encodeURIComponent(r.usuario)}` : ""}${r.filtro ? `?f=${encodeURIComponent(r.filtro)}` : ""}`;
}
