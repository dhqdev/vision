/**
 * Ajustes › Assinatura: a situação com os dias que faltam, como renovar (o Pix abre nos últimos
 * 2 dias), a troca de plano e os pagamentos já feitos.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { contaDoAdmin } from "../api";
import { EscolherPlano } from "../assinatura/EscolherPlano";
import {
  conferirAssinatura, DIA, DIAS_PARA_RENOVAR, dataBr, dataHoraBr, meusPagamentos, reais, useAssinatura, usePlanos,
  type Pagamento,
} from "../assinatura/estado";
import { PagarComPix } from "../assinatura/PagarComPix";
import { nomeDoPlano, renovacaoDa, resumoDa, SELO_PAGAMENTO, seloDa, type Selo } from "../assinatura/situacao";
import { abrirChat } from "../chat/estado";
import { CuboCarregando } from "../components/Carregando";
import { Tela } from "../components/shell/Tela";
import type { User } from "../types";
import "../assinatura/assinatura.css";

const SeloDe = ({ s }: { s: Selo }) => <span className={`ca-selo ${s.cor}`}><span className="ca-selo-ponto" aria-hidden="true" />{s.rotulo}</span>;

/** O anel dos dias que faltam (cheio no começo, esvazia até o vencimento). */
function AnelDosDias({ fracao, children }: { fracao: number; children: ReactNode }) {
  const id = useId();
  const r = 52;
  const volta = 2 * Math.PI * r;
  return (
    <div className="asn-anel">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: "var(--asn-cor-a)" }} /><stop offset="1" style={{ stopColor: "var(--asn-cor-b)" }} />
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r={r} className="asn-anel-fundo" />
        <circle cx="60" cy="60" r={r} className="asn-anel-cheio" stroke={`url(#${id})`} strokeDasharray={volta} strokeDashoffset={volta * (1 - Math.min(1, Math.max(0, fracao)))} />
      </svg>
      <div className="asn-anel-texto">{children}</div>
    </div>
  );
}

const Dado = ({ rotulo, children }: { rotulo: string; children: ReactNode }) => <div className="asn-dado"><dt>{rotulo}</dt><dd>{children}</dd></div>;

export default function AssinaturaPagina({ user }: { user: User }) {
  const s = useAssinatura();
  const { planos } = usePlanos();
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([]);
  const [conferindo, setConferindo] = useState(false);
  const [trocaPara, setTrocaPara] = useState<number | null>(null);
  const [agora, setAgora] = useState(() => Date.now());

  const atualizar = useCallback(async () => {
    setConferindo(true);
    await conferirAssinatura();
    await meusPagamentos().then(setPagamentos).catch(() => undefined);
    setAgora(Date.now());
    setConferindo(false);
  }, []);
  useEffect(() => { void atualizar(); }, [atualizar]);

  const corpo = () => {
    if (!s) return <CuboCarregando texto="Conferindo a sua assinatura" />;
    if (!s.enabled || user.role === "admin") {
      return <section className="asn-bloco"><p className="asn-nota">{s.enabled ? "Administradores usam o app sem assinatura." : "Este servidor não cobra assinatura: aproveite!"}</p></section>;
    }
    const a = s.subscription;
    const r = renovacaoDa(a, agora);
    const selo = seloDa(a);
    const emDia = !!a && a.state === "active";
    const renova = emDia && !a.trial;
    const visita = !!contaDoAdmin();
    const total = a?.expiresAt ? a.expiresAt - a.startsAt : 0;
    const passou = total > 0 && a ? Math.min(1, Math.max(0, (agora - a.startsAt) / total)) : 0;
    const dias = emDia ? a.daysLeft ?? 0 : 0;
    const faltam = r.tipo === "espera" ? Math.ceil((r.em - agora) / DIA) : 0;
    return (
      <>
        <section className={`asn-heroi ${selo.cor}`}>
          {a?.expiresAt ? <AnelDosDias fracao={emDia ? 1 - passou : 0}><strong>{dias}</strong><span>{dias === 1 ? "dia restante" : "dias restantes"}</span></AnelDosDias> : <span className="asn-heroi-icone" aria-hidden="true">{a ? "∞" : "+"}</span>}
          <div className="asn-heroi-texto">
            <div className="asn-heroi-topo"><small>Seu plano</small><SeloDe s={selo} /></div>
            <h2>{nomeDoPlano(a)}</h2>
            <p>{resumoDa(a, r)}</p>
            <div className="ca-acoes">
              <button type="button" className="ca-botao" onClick={abrirChat}>Falar com o suporte</button>
              <button type="button" className="ca-botao" onClick={() => void atualizar()} disabled={conferindo}>{conferindo ? "Conferindo…" : "Conferir de novo"}</button>
            </div>
          </div>
        </section>

        {a && (
          <dl className="asn-dados">
            <Dado rotulo="Valor">{a.trial || !a.priceCents ? "Grátis" : reais(a.priceCents)}{!a.trial && a.planDays > 0 && <small> a cada {a.planDays} dias</small>}</Dado>
            <Dado rotulo="Começou em">{dataBr(a.startsAt)}</Dado>
            <Dado rotulo="Vencimento">{a.expiresAt ? dataHoraBr(a.expiresAt) : "Sem vencimento"}</Dado>
          </dl>
        )}

        {r.tipo !== "nada" && (
          <section className="asn-bloco">
            <div className="asn-bloco-topo"><div><h2>{renova ? "Renovar a assinatura" : "Assinar com Pix"}</h2><p>Tudo pelo app, em 3 passos.</p></div></div>
            <ol className="asn-passos">
              <li><i>1</i><strong>Pague o Pix</strong><span>Pelo QR Code ou pelo copia e cola, no app do seu banco.</span></li>
              <li><i>2</i><strong>O banco confirma</strong><span>Em alguns segundos, sem mandar comprovante.</span></li>
              <li><i>3</i><strong>Dias liberados</strong><span>O acesso libera sozinho, nesta tela.</span></li>
            </ol>
            <div className="asn-regra">
              <p>{renova
                ? <>O Pix da renovação abre quando faltarem <strong>{DIAS_PARA_RENOVAR} dias</strong> para a assinatura vencer. Os dias novos entram depois do vencimento atual: você não perde nenhum dia.</>
                : <>Agora você já pode pagar. Nas próximas renovações, o Pix abre quando faltarem <strong>{DIAS_PARA_RENOVAR} dias</strong> para a assinatura vencer.</>}</p>
            </div>
            {r.tipo === "espera" ? (
              <div className="asn-trava" role="status">
                <div className="asn-trava-texto">
                  <strong>Pix liberado em {dataHoraBr(r.em)}</strong>
                  <span>{faltam <= 1 ? "Abre em menos de 1 dia." : `Faltam ${faltam} dias para abrir.`} Volte aqui nessa data para pagar.</span>
                </div>
              </div>
            ) : visita ? <p className="asn-nota">Você está na conta desta pessoa: só ela pode pagar.</p>
              : <div className="asn-pix"><PagarComPix planos={planos} planoId={renova ? a.planId ?? undefined : undefined} aoPagar={() => void atualizar()} /></div>}
          </section>
        )}

        {renova && planos.length > 1 && (
          <section className="asn-bloco">
            <div className="asn-bloco-topo">
              <div>
                <h2>Trocar de plano</h2>
                <p>O novo plano vale na hora em que o Pix é confirmado. Você paga o valor dele, e os dias que ainda faltam no atual continuam: os do novo entram depois.</p>
              </div>
            </div>
            {trocaPara !== null
              ? <div className="asn-pix"><PagarComPix key={trocaPara} planoId={trocaPara} aoTrocarPlano={() => setTrocaPara(null)} aoPagar={() => { setTrocaPara(null); void atualizar(); }} /></div>
              : <EscolherPlano planos={planos} atualId={a.planId} bloquearAtual rotulo="Mudar para este" previa={visita} aoEscolher={(p) => setTrocaPara(p.id)} />}
          </section>
        )}

        {pagamentos.length > 0 && (
          <section className="asn-bloco">
            <div className="asn-bloco-topo"><div><h2>Seus pagamentos</h2></div></div>
            <ul className="asn-historico">
              {pagamentos.slice(0, 6).map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>{p.planName || "Pix"} · {reais(p.priceCents)}</strong>
                    <small>{dataHoraBr(p.decidedAt ?? p.createdAt)}{p.status === "approved" ? ` · +${p.days} dias` : p.reason ? ` · ${p.reason}` : ""}</small>
                  </div>
                  <SeloDe s={SELO_PAGAMENTO[p.status]} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    );
  };

  return (
    <Tela className="tela-ajustes-vs">
      <div className="tela-miolo ajustes">
        <h1 className="tela-titulo ajustes-titulo">Assinatura</h1>
        <div className="asn">{corpo()}</div>
      </div>
    </Tela>
  );
}
