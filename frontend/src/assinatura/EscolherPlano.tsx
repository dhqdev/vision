/**
 * Os planos que o super admin deixou ativos (painel › Planos), em cartões: a pessoa escolhe um e
 * o Pix sai com o valor e os dias dele. Usado na tela de bloqueio e em Ajustes › Assinatura.
 */
import { reais, type Plano } from "./estado";

const porMes = (p: Plano) => Math.round((p.priceCents * 30) / (p.durationDays || 30));

function duracao(dias: number): string {
  if (dias >= 360 && dias <= 370) return "1 ano";
  if (dias % 30 === 0) return dias === 30 ? "1 mês" : `${dias / 30} meses`;
  return dias === 1 ? "1 dia" : `${dias} dias`;
}

export function EscolherPlano({ planos, atualId, aoEscolher, rotulo = "Pagar com Pix", previa, bloquearAtual }: {
  planos: Plano[];
  /** O plano em que a pessoa está (marcado como "Seu plano"). */
  atualId?: number | null;
  aoEscolher: (p: Plano) => void;
  rotulo?: string;
  /** Só mostra (o super admin na conta da pessoa): os botões não geram cobrança. */
  previa?: boolean;
  /** Trocar de plano: o plano atual não se escolhe de novo. */
  bloquearAtual?: boolean;
}) {
  if (planos.length === 0) return null;
  const base = porMes(planos.reduce((a, b) => (a.durationDays <= b.durationDays ? a : b)));
  const maisBarato = planos.reduce((a, b) => (porMes(b) < porMes(a) ? b : a));
  // "Melhor preço" só quando um plano sai mesmo mais barato por mês; com o mesmo preço, nenhum selo.
  const melhor = planos.length > 1 && porMes(maisBarato) < base ? maisBarato : null;
  return (
    <div className="pl" role="list" aria-label="Planos" data-tv-linha="">
      {planos.map((p, k) => {
        const mes = porMes(p);
        const economia = base > 0 && mes < base ? Math.round((1 - mes / base) * 100) : 0;
        const atual = atualId === p.id;
        const destaque = melhor?.id === p.id;
        const travado = atual && bloquearAtual;
        return (
          <div key={p.id} role="listitem" className={`pl-cartao${destaque ? " destaque" : ""}${atual ? " atual" : ""}`} style={{ animationDelay: `${k * 70}ms` }}>
            {destaque && <span className="pl-selo">Melhor preço</span>}
            {atual && <span className="pl-selo atual">Seu plano</span>}
            <div className="pl-topo"><strong className="pl-nome">{p.name}</strong><span className="pl-dur">{duracao(p.durationDays)}</span></div>
            <div className="pl-preco">
              <strong>{reais(p.priceCents)}</strong>
              {p.durationDays > 31 && <small>{reais(mes)}/mês{economia > 0 ? ` · economize ${economia}%` : ""}</small>}
            </div>
            <p className="pl-desc">{p.description}</p>
            <button type="button" className={`pl-botao${destaque || !melhor ? " principal" : ""}`} disabled={previa || travado} onClick={() => aoEscolher(p)}>
              {travado ? "Plano atual" : rotulo}
            </button>
          </div>
        );
      })}
    </div>
  );
}
