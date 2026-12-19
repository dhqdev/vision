// Erros do app e do player vão para o painel do super admin (aba Erros).
// Pouco e sem repetir: no máximo 10 por sessão e o mesmo erro só uma vez.
import { rawRequest } from "../api";

const enviados = new Set<string>();
let total = 0;

export function relatarErro(kind: "app" | "reproducao", message: string, detail = ""): void {
  const chave = `${kind}|${message}`;
  if (!message || enviados.has(chave) || total >= 10) return;
  enviados.add(chave);
  total++;
  const corpo = JSON.stringify({ kind, message: message.slice(0, 500), detail: detail.slice(0, 4000), path: location.pathname + location.hash.split("?")[0] });
  void rawRequest("POST", "/api/errors", corpo).catch(() => undefined);
}

let ligado = false;
/** Erros não tratados do app (telas que quebram, promessas sem catch). */
export function ouvirErrosDoApp(): void {
  if (ligado || typeof window === "undefined") return;
  ligado = true;
  window.addEventListener("error", (e) => {
    // Imagens e scripts de terceiros que não carregaram não interessam.
    if (!e.message || e.message === "Script error.") return;
    relatarErro("app", e.message, e.error instanceof Error ? e.error.stack ?? "" : `${e.filename}:${e.lineno}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    if (r instanceof Error && r.name === "AbortError") return;
    // Falhas de rede e respostas da API já são tratadas nas telas.
    if (r && typeof r === "object" && "status" in r) return;
    relatarErro("app", r instanceof Error ? r.message : String(r), r instanceof Error ? r.stack ?? "" : "");
  });
}
