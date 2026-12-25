/**
 * A conta sem assinatura em dia: em vez do app, o porquê, os planos e o Pix. Pagou, o app abre
 * sozinho (aqui e nos outros aparelhos da conta). A mesma tela serve a TV.
 */
import { useEffect, useRef, useState } from "react";
import { contaDoAdmin, logout } from "../api";
import { abrirChat } from "../chat/estado";
import { CuboCarregando } from "../components/Carregando";
import { confirmar } from "../components/Dialogo";
import { MarcaVision } from "../components/Marca";
import { ehTv } from "../tv/tv";
import type { User } from "../types";
import { EscolherPlano } from "./EscolherPlano";
import { conferirAssinatura, dataBr, usePlanos, type Assinatura } from "./estado";
import { PagarComPix } from "./PagarComPix";
import "./assinatura.css";

function motivo(a: Assinatura | null): { titulo: string; texto: string } {
  if (!a) return { titulo: "Escolha o seu plano", texto: "Sua conta está pronta. Escolha um plano e pague com Pix: o acesso libera na hora." };
  if (a.state === "suspended") return { titulo: "Assinatura suspensa", texto: "Sua assinatura está suspensa. Fale com o suporte para reativar." };
  if (a.state === "scheduled") return { titulo: "Falta pouco", texto: `Sua assinatura começa em ${dataBr(a.startsAt)}.` };
  if (a.state === "cancelled") return { titulo: "Assinatura cancelada", texto: "Escolha um plano e pague com Pix para assinar de novo." };
  if (a.trial) return { titulo: "Seu teste grátis acabou", texto: "Gostou? Escolha um plano e pague com Pix para continuar assistindo." };
  return { titulo: "Sua assinatura venceu", texto: `Ela venceu em ${a.expiresAt ? dataBr(a.expiresAt) : "—"}. Pague com Pix e volte a assistir na hora.` };
}

export function TelaBloqueio({ user, assinatura: a }: { user: User; assinatura: Assinatura | null }) {
  const { planos, carregando } = usePlanos();
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const tv = ehTv();
  const { titulo, texto } = motivo(a);
  // Suspensa ou para começar: quem resolve é o suporte, não um pagamento.
  const paga = a?.state !== "suspended" && a?.state !== "scheduled";
  // O super admin vendo a conta da pessoa vê os cartões, mas não gera cobrança no nome dela.
  const previa = !!contaDoAdmin();
  const cartoes = paga && planos.length > 0 && escolhido === null && (previa || planos.length > 1);
  // TV lenta: os planos chegam depois. O foco, que esperava no rodapé, vai para eles.
  const pagar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tv && !carregando && document.activeElement?.closest(".asb-rodape")) pagar.current?.querySelector<HTMLElement>("button")?.focus();
  }, [tv, carregando]);
  const sair = async () => {
    if (!tv || await confirmar({ titulo: "Sair do Vision nesta TV?", texto: "Os outros aparelhos continuam conectados.", ok: "Sair" })) void logout();
  };
  const conferir = async () => {
    setConferindo(true);
    await conferirAssinatura();
    setConferindo(false);
  };
  return (
    <main className={`asb${cartoes ? " com-planos" : ""}`}>
      <div className="asb-cartao">
        <div className="asb-info">
          <MarcaVision tamanho={84} />
          <h1>{titulo}</h1>
          <p>{texto}</p>
        </div>
        {paga && (
          <div ref={pagar} className="asb-pagar" data-tv-esquerda=".asb-rodape">
            {carregando ? <CuboCarregando texto="Buscando os planos" />
              : cartoes ? (
                <>
                  <EscolherPlano planos={planos} atualId={a && !a.trial ? a.planId : null} previa={previa} aoEscolher={(p) => setEscolhido(p.id)} />
                  {previa && <p className="pl-previa">Você está na conta desta pessoa: só ela pode pagar.</p>}
                </>
              ) : !previa && (
                <PagarComPix key={escolhido ?? 0} planoId={escolhido ?? undefined} aoTrocarPlano={planos.length > 1 ? () => setEscolhido(null) : undefined} />
              )}
          </div>
        )}
        <div className="asb-rodape">
          {tv ? <p>Dúvidas? Abra o Vision no celular, com esta mesma conta, e fale com o suporte.</p>
            : <button type="button" className="px-zap" onClick={abrirChat}>Falar com o suporte</button>}
          <p>Conectado como <strong>{user.email}</strong></p>
          <div data-tv-coluna="" data-tv-direita=".asb-pagar">
            <button type="button" className="px-link" disabled={conferindo} onClick={() => void conferir()}>{conferindo ? "Conferindo…" : "Já paguei: conferir de novo"}</button>
            <button type="button" className="px-link" onClick={() => void sair()}>Sair da conta</button>
          </div>
        </div>
      </div>
    </main>
  );
}
