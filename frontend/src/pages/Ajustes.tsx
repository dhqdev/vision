/**
 * Ajustes no layout do Ovion: o cartão da conta no alto e a grade de cartões
 * que levam para as telas do Vision (reprodução e idiomas, add-ons, suporte,
 * assinatura, administração).
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { API_BASE, logout } from "../api";
import { useAssinatura } from "../assinatura/estado";
import { nomeDoPlano, seloDa } from "../assinatura/situacao";
import { BALAO, SeloChat } from "../chat/BotaoChat";
import { abrirChat, useChat } from "../chat/estado";
import { AvisosDeJogos } from "../components/AvisosDeJogos";
import { IconeAddons, IconeAjustes, IconeCodigo, IconeEscudo, IconeLista, IconePerfis, IconeQr, IconeSair, IconeSeta, IconeTv } from "../components/Icones";
import { Avatar } from "../components/shell/Navegacao";
import { Tela } from "../components/shell/Tela";
import { Toast } from "../components/ui";
import { ehIos, instalarApp, jaInstalado, usePodeInstalar } from "../lib/instalar";
import { GradeGeneros } from "../onboarding/GradeGeneros";
import { definirGostos, useGostos } from "../perfis/gostos";
import { climaDaEpoca, ligarEfeitos, useEfeitosLigados } from "../epoca/efeitos";
import { TEMAS } from "../epoca/temas";
import { EPOCAS } from "../epoca/epocas";
import { abrirPerfis, assinar as assinarPerfis, ativo, versaoAtual as versaoDosPerfis } from "../perfis/perfis";
import { navigate } from "../router";
import type { User } from "../types";
import "../styles/ajustes.css";
import "../styles/telas-vs.css";

const IconeCartao = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19M6.5 15h4" />
  </svg>
);

const IconeInstalar = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M12 7v7M9 11l3 3 3-3M10 18.5h4" />
  </svg>
);

function Cartao({ icone, titulo, sobre, aoAbrir, destaque, extra }: {
  icone: ReactNode; titulo: string; sobre: string; aoAbrir: () => void; destaque?: boolean; extra?: ReactNode;
}) {
  return (
    <button type="button" className={`ajc-cartao${destaque ? " destaque" : ""}`} onClick={aoAbrir}>
      <span className="ajc-icone">{icone}{extra}</span>
      <span className="ajc-texto"><strong>{titulo}</strong><span>{sobre}</span></span>
      <span className="ajc-seta vs-ajc-seta" aria-hidden="true"><IconeSeta /></span>
    </button>
  );
}

/** Os gêneros favoritos do perfil (os mesmos do onboarding): montam o "Porque você curte ..." do Início. */
function GostosDoPerfil({ nome }: { nome: string }) {
  const gostos = useGostos();
  const alternar = (id: string) => definirGostos(gostos.includes(id) ? gostos.filter((x) => x !== id) : [...gostos, id]);
  return (
    <section className="ajc-secao ajustes-gostos onb-gostos" id="gostos" aria-labelledby="ajc-secao-gostos">
      <h2 className="ajc-secao-titulo" id="ajc-secao-gostos">Gêneros favoritos</h2>
      <p className="ajustes-dica">
        {gostos.length
          ? `O Início de ${nome} mostra mais ${gostos.length === 1 ? "deste gênero" : "destes gêneros"}. Toque para tirar ou pôr.`
          : `Escolha do que ${nome} mais curte e o Início passa a mostrar mais desses gêneros.`}
      </p>
      <GradeGeneros escolhidos={gostos} aoAlternar={alternar} />
    </section>
  );
}

/** O clima das datas comemorativas: dá para desligar (fica guardado neste aparelho). */
function EfeitosDaEpoca() {
  const ligado = useEfeitosLigados();
  const agora = climaDaEpoca();
  const detalhe = agora
    ? `${TEMAS[agora].nome}: ${TEMAS[agora].descricao.charAt(0).toLowerCase()}${TEMAS[agora].descricao.slice(1)}`
    : `Neve no Natal, confete no Carnaval, bandeirinhas no São João: ${EPOCAS.length} datas no ano, sempre uns dias antes de cada uma`;
  return (
    <section className="ajc-secao" aria-labelledby="ajc-secao-aparencia">
      <h2 className="ajc-secao-titulo" id="ajc-secao-aparencia">Aparência</h2>
      <button type="button" className={`ajc-interruptor${ligado ? " ligado" : ""}`} role="switch" aria-checked={ligado} onClick={() => ligarEfeitos(!ligado)}>
        <span className="ajc-interruptor-texto"><strong>Efeitos da época</strong><small>{detalhe}</small></span>
        <span className="ajc-chave" aria-hidden="true"><i /></span>
      </button>
    </section>
  );
}

export default function Ajustes({ user }: { user: User }) {
  const chat = useChat();
  const assinatura = useAssinatura();
  const podeInstalar = usePodeInstalar();
  const [aviso, setAviso] = useState<string | null>(null);
  const admin = user.role === "admin";
  const papel = user.superAdmin ? "Super admin" : admin ? "Administrador" : "Conta Vision";
  const mostrarInstalar = !jaInstalado() && (podeInstalar || ehIos());
  useSyncExternalStore(assinarPerfis, versaoDosPerfis);
  const perfil = ativo();
  // Vindo do convite do Início (/ajustes?secao=gostos): já desce até os gêneros.
  useEffect(() => {
    if (!/[?&]secao=gostos\b/.test(location.hash)) return;
    const t = window.setTimeout(() => document.getElementById("gostos")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <Tela className="tela-ajustes-vs">
      <div className="tela-miolo ajustes">
        <h1 className="tela-titulo ajustes-titulo">Ajustes</h1>

        <section className="ajc-perfil" aria-label="Sua conta">
          <div className="ajc-perfil-avatar"><Avatar user={user} tamanho={84} /></div>
          <span className="ajc-perfil-divisor" aria-hidden="true" />
          <div className="ajc-perfil-texto">
            <small>Quem está assistindo</small>
            <strong>{perfil.name || user.name || user.email}{perfil.kids ? " · Kids" : ""}</strong>
            <span className="vs-ajc-email">{user.email}</span>
            <span className="ajc-selo">{papel}</span>
          </div>
          <div className="ajc-perfil-lado">
            <span className="ajc-estado on"><i /> Conectado</span>
            <div className="ajc-perfil-botoes">
              <button type="button" className="ajc-botao" onClick={() => abrirPerfis("escolher")}>Trocar de perfil</button>
              <button type="button" className="ajc-botao" onClick={() => navigate("/settings")}><IconeAjustes /> Preferências</button>
              <button type="button" className="ajc-botao ajc-sair" onClick={() => void logout()} title="Sair" aria-label="Sair da conta"><IconeSair /></button>
            </div>
          </div>
        </section>

        <section className="ajc-secao" aria-labelledby="ajc-secao-assistir">
          <h2 className="ajc-secao-titulo" id="ajc-secao-assistir">Assistir</h2>
          <nav className="ajc-grade" aria-label="Assistir">
            <Cartao destaque icone={<IconeAjustes />} titulo="Reprodução e idiomas"
              sobre="Legendas, áudio, qualidade preferida, ordem das fontes e próximo episódio" aoAbrir={() => navigate("/settings")} />
            {(admin || user.superAdmin) && (
              <Cartao icone={<IconeAddons />} titulo="Meus add-ons" sobre="Add-ons pessoais além dos do sistema (catálogos, fontes e legendas)"
                aoAbrir={() => navigate("/addons")} />
            )}
            <Cartao icone={<IconeLista />} titulo="Minha lista" sobre="Os títulos guardados, o Continuar assistindo e o histórico"
              aoAbrir={() => navigate("/library")} />
            <Cartao icone={<IconePerfis />} titulo="Perfis" sobre="Até 10 perfis na conta, cada um com a própria lista; Kids com faixa etária e PIN"
              aoAbrir={() => abrirPerfis("gerenciar")} />
            {assinatura?.enabled && !admin && (
              <Cartao icone={<IconeCartao />} titulo="Assinatura"
                sobre={`${nomeDoPlano(assinatura.subscription)} · ${seloDa(assinatura.subscription).rotulo}. Pagar com Pix, trocar de plano e ver os pagamentos`}
                aoAbrir={() => navigate("/assinatura")} />
            )}
            <Cartao icone={<IconeTv />} titulo="Vision na TV" sobre="Baixe no notebook o programa que acha a sua TV e coloca o Vision nela"
              aoAbrir={() => navigate("/instalar")} />
            <Cartao icone={<IconeQr />} titulo="Conectar uma TV" sobre="Entre na TV sem digitar a senha: é só o código que aparece nela"
              aoAbrir={() => navigate("/conectar-tv")} />
          </nav>
        </section>

        <GostosDoPerfil nome={perfil.name || user.name || "este perfil"} />

        {!perfil.kids && <AvisosDeJogos aoAvisar={setAviso} />}

        <EfeitosDaEpoca />

        <section className="ajc-secao" aria-labelledby="ajc-secao-ajuda">
          <h2 className="ajc-secao-titulo" id="ajc-secao-ajuda">Ajuda</h2>
          <nav className="ajc-grade" aria-label="Ajuda">
            {admin ? (
              <Cartao icone={<span className="vs-ajc-balao">{BALAO}</span>} extra={<SeloChat n={chat.naoLidas} />} titulo="Mensagens dos usuários"
                sobre={chat.naoLidas ? `${chat.naoLidas} ${chat.naoLidas === 1 ? "mensagem nova" : "mensagens novas"} para responder` : "Responder quem escreveu para o suporte"}
                aoAbrir={() => navigate("/messages")} />
            ) : (
              <Cartao icone={<span className="vs-ajc-balao">{BALAO}</span>} extra={<SeloChat n={chat.naoLidas} />} titulo="Falar com o suporte"
                sobre={chat.naoLidas ? `${chat.naoLidas} ${chat.naoLidas === 1 ? "resposta nova" : "respostas novas"} do suporte` : chat.suporteOnline ? "O suporte está online agora" : "Mande uma mensagem, foto ou áudio"}
                aoAbrir={abrirChat} />
            )}
            {mostrarInstalar && (
              <Cartao icone={<IconeInstalar />} titulo="Instalar o app" sobre="Vision na tela inicial do celular, do tablet ou do computador"
                aoAbrir={async () => {
                  if (podeInstalar) {
                    if (await instalarApp()) setAviso("Pronto! O Vision foi instalado.");
                  } else {
                    setAviso("No iPhone e no iPad: toque em Compartilhar e depois em “Adicionar à Tela de Início”.");
                  }
                }} />
            )}
          </nav>
        </section>

        {(admin || user.superAdmin) && (
          <section className="ajc-secao" aria-labelledby="ajc-secao-adm">
            <h2 className="ajc-secao-titulo" id="ajc-secao-adm">Administração</h2>
            <nav className="ajc-grade" aria-label="Administração">
              {admin && <Cartao icone={<IconeEscudo />} titulo="Administração" sobre="Usuários, add-ons do servidor e saúde do sistema" aoAbrir={() => navigate("/admin")} />}
              {user.superAdmin && <Cartao icone={<IconeEscudo />} titulo="Painel do super admin" sobre="Usuários, acessos, Telegram e o servidor inteiro" aoAbrir={() => { location.href = "/admin"; }} />}
              <Cartao icone={<IconeCodigo />} titulo="Console da API" sobre="Testar as rotas do Vision direto do navegador" aoAbrir={() => navigate("/console")} />
            </nav>
          </section>
        )}

        <p className="vs-ajustes-rodape">
          Vision web {__APP_VERSION__} · compatível com add-ons do Stremio ·{" "}
          <a href={API_BASE + "/api/docs"} target="_blank" rel="noreferrer">Documentação da API</a>
        </p>
      </div>
      <Toast message={aviso} onDone={() => setAviso(null)} />
    </Tela>
  );
}
