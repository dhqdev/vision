/**
 * Aviso de conexão em todas as telas: sem internet (fica até voltar) e
 * "conexão de volta" por alguns segundos. O player tem o aviso próprio.
 */
import { useEffect, useState } from "react";
import { semRede } from "../../lib/rede";
import { ehTv } from "../../tv/tv";

export function AvisoConexao() {
  const [estado, setEstado] = useState<"ok" | "sem" | "voltou">(() => (semRede() ? "sem" : "ok"));
  useEffect(() => {
    let t = 0;
    const caiu = () => { window.clearTimeout(t); setEstado("sem"); };
    const voltou = () => {
      setEstado("voltou");
      t = window.setTimeout(() => setEstado("ok"), 3500);
    };
    window.addEventListener("offline", caiu);
    window.addEventListener("online", voltou);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("offline", caiu);
      window.removeEventListener("online", voltou);
    };
  }, []);
  if (estado === "ok") return null;
  return (
    <div className={`vs-conexao ${estado}`} role="status" aria-live="polite">
      <span className="vs-conexao-ponto" aria-hidden="true" />
      {estado === "voltou" ? "Conexão de volta." : `Sem internet. Confira o Wi-Fi ou ${ehTv() ? "o cabo de rede da TV" : "os dados móveis"}.`}
    </div>
  );
}
