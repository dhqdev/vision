/**
 * Pagar com Pix pelo Mercado Pago: a pessoa paga pelo QR Code (ou copia e cola) no app do banco e o
 * Mercado Pago confirma sozinho; o app pergunta a cada 5 s e libera na hora. Sem comprovante.
 * Usado na tela de bloqueio e em Ajustes › Assinatura.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { buildQrSvg } from "../admin/qrCode";
import { errorMessage } from "../api";
import { ehTv } from "../tv/tv";
import { avisarAssinatura } from "./evento";
import { gerarPix, meusPagamentos, reais, situacaoDoPix, type Pagamento, type PixGerado, type Plano } from "./estado";

export function PagarComPix({ planos = [], planoId, aoTrocarPlano, aoPagar }: {
  /** Com mais de um, aparece a fileira para escolher aqui mesmo. */
  planos?: Plano[];
  /** O plano já escolhido nos cartões. */
  planoId?: number;
  /** "Trocar de plano": volta para os cartões. */
  aoTrocarPlano?: () => void;
  aoPagar?: () => void;
}) {
  const tv = ehTv();
  const [escolhido, setEscolhido] = useState(planoId);
  const [pix, setPix] = useState<PixGerado | null>(null);
  const [erro, setErro] = useState("");
  const [fim, setFim] = useState<"" | "pago" | "venceu">("");
  const [ultimo, setUltimo] = useState<Pagamento | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [rodada, setRodada] = useState(0);
  const campo = useRef<HTMLTextAreaElement>(null);
  const pagou = useRef(aoPagar);
  pagou.current = aoPagar;

  useEffect(() => { void meusPagamentos().then((l) => setUltimo(l[0] ?? null)).catch(() => undefined); }, []);

  useEffect(() => {
    let vivo = true;
    setPix(null);
    setErro("");
    setFim("");
    gerarPix(escolhido)
      .then((p) => vivo && setPix(p))
      .catch((e) => vivo && setErro(errorMessage(e)));
    return () => { vivo = false; };
  }, [escolhido, rodada]);

  // Pergunta a cada 5 s se o banco confirmou (o servidor libera na hora).
  useEffect(() => {
    if (!pix || fim) return;
    let vivo = true;
    const conferir = () => {
      void situacaoDoPix(pix.paymentId).then((r) => {
        if (!vivo) return;
        if (r.payment.status === "approved") {
          setFim("pago");
          avisarAssinatura();
          pagou.current?.();
        } else if (r.payment.status === "refused") {
          setUltimo(r.payment);
          setFim("venceu");
        } else if (r.payment.status === "expired" || Date.now() > pix.expiresAt) setFim("venceu");
      }).catch(() => undefined); // sem rede: tenta de novo
    };
    const t = window.setInterval(conferir, 5000);
    // Voltou do app do banco: confere já.
    const aoVoltar = () => { if (document.visibilityState === "visible") conferir(); };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => { vivo = false; window.clearInterval(t); document.removeEventListener("visibilitychange", aoVoltar); };
  }, [pix, fim]);

  const qr = useMemo(() => (pix ? buildQrSvg(pix.code, 220) : ""), [pix]);

  const copiar = async () => {
    if (!pix) return;
    try {
      await navigator.clipboard.writeText(pix.code);
    } catch {
      // Navegador sem permissão: seleciona o texto e copia do jeito antigo.
      campo.current?.select();
      document.execCommand?.("copy");
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 2500);
  };

  if (fim === "pago") {
    return (
      <div className="px">
        <div className="px-estado pago" role="status">
          <strong>Pagamento confirmado!</strong>
          <span>O banco confirmou o Pix e o seu acesso já está liberado. Bom filme!</span>
        </div>
      </div>
    );
  }

  const deNovo = (texto: string) => <button type="button" className="px-botao principal" data-tv-inicio="" onClick={() => setRodada((n) => n + 1)}>{texto}</button>;
  return (
    <div className="px">
      {ultimo?.status === "refused" && ultimo.reason && (
        <div className="px-estado recusado"><strong>Seu último pagamento não foi aceito</strong><span>{ultimo.reason}</span></div>
      )}
      {aoTrocarPlano && (
        <div className="px-trocar">
          <span>{pix && <>Plano <strong>{pix.planName}</strong></>}</span>
          <button type="button" className="px-link" data-tv-inicio="" onClick={aoTrocarPlano}>Trocar de plano</button>
        </div>
      )}
      {planos.length > 1 && !aoTrocarPlano && (
        <div className="px-planos" role="radiogroup" aria-label="Plano" data-tv-linha="">
          {planos.map((p) => {
            const marcado = (pix?.planId ?? escolhido) === p.id;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={marcado} className={marcado ? "ativo" : ""} onClick={() => { if (!marcado) setEscolhido(p.id); }}>
                <span>{p.name}</span><strong>{reais(p.priceCents)}</strong>
              </button>
            );
          })}
        </div>
      )}
      {erro ? (
        <><p className="px-texto" role="alert">{erro}</p>{deNovo("Tentar de novo")}</>
      ) : fim === "venceu" ? (
        <><p className="px-texto" role="status">Este código Pix não vale mais.</p>{deNovo("Gerar outro Pix")}</>
      ) : pix ? (
        <>
          <div className="px-qr" role="img" aria-label="QR Code do Pix" dangerouslySetInnerHTML={{ __html: qr }} />
          <div className="px-valor"><strong>{reais(pix.priceCents)}</strong><span>{pix.planName} · {pix.days} dias</span></div>
          {tv ? <p className="px-texto">Pague com o app do banco. Em alguns segundos ele confirma e esta TV libera sozinha.</p> : (
            <>
              <button type="button" className="px-botao" onClick={() => void copiar()}>{copiado ? "Código copiado!" : "Copiar código Pix (copia e cola)"}</button>
              <textarea ref={campo} className="px-codigo" readOnly rows={2} value={pix.code} onFocus={(e) => e.currentTarget.select()} aria-label="Código Pix copia e cola" />
              <ol className="px-passos">
                <li>Pague o Pix no app do seu banco (QR Code ou copia e cola).</li>
                <li>Pronto: o banco confirma em segundos e o Vision libera mais {pix.days} dias sozinho. Não precisa de comprovante.</li>
              </ol>
            </>
          )}
        </>
      ) : <p className="px-texto">Gerando o Pix…</p>}
    </div>
  );
}
