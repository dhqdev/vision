/**
 * Os ajustes na TV: as seções à esquerda e, ao lado, as opções grandes. São as
 * mesmas preferências do site (/api/settings), salvas a cada toque. O que pede
 * teclado (e-mail, senha, add-ons, painel) fica no celular e no computador.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage, get, logout, patch } from "../api";
import { useAssinatura, usePlanos } from "../assinatura/estado";
import { PagarComPix } from "../assinatura/PagarComPix";
import { nomeDoPlano, renovacaoDa, resumoDa, seloDa } from "../assinatura/situacao";
import { Bandeira } from "../components/Bandeira";
import { confirmar } from "../components/Dialogo";
import { Avatar } from "../components/shell/Navegacao";
import { climaDaEpoca } from "../epoca/efeitos";
import { EPOCAS } from "../epoca/epocas";
import { TEMAS } from "../epoca/temas";
import { OPCOES_LEGENDA, gravarAjustes, lerAjustes, tamanhoDaLegenda, visualDaLegenda } from "../lib/ajustesPlayer";
import { esquecerAquecidos } from "../lib/aquecer";
import { IDIOMAS_DE_AUDIO, codigoIdioma, idiomaPreferido, nomeIdioma } from "../lib/idiomas";
import { capaDoGenero } from "../lib/capaDoGenero";
import { GENEROS } from "../onboarding/generos";
import { definirGostos, useGostos } from "../perfis/gostos";
import { abrirPerfis, ativo } from "../perfis/perfis";
import { escolherModoDoTrailer, useModoDoTrailer } from "../trailer/trailer";
import type { Settings, User } from "../types";
import "../assinatura/assinatura.css";
import { CenaTv } from "./ClimaTv";
import { escolherModo, useEnfeitesTv, useModoDosEnfeites } from "./enfeites";
import { escolherMovimento, useEscolhaDeMovimento, useMovimento } from "./movimento";
import { NOMES_DA_TV, definirNomeDaTv, nomeDaTv } from "./remoto";
import { avisarNaTv, noAppDaTv, versaoDoApp } from "./tv";

const SECOES = [
  { id: "perfil", nome: "Perfil e conta" },
  { id: "assinatura", nome: "Assinatura" },
  { id: "reproducao", nome: "Reprodução" },
  { id: "audio", nome: "Idioma do áudio" },
  { id: "legendas", nome: "Legendas" },
  { id: "generos", nome: "Gêneros favoritos" },
  { id: "aparencia", nome: "Aparência" },
  { id: "sobre", nome: "Sobre" },
] as const;
type Secao = (typeof SECOES)[number]["id"];

const QUALIDADES = [["any", "Automática"], ["4K", "4K"], ["1080p", "Full HD"], ["720p", "HD"], ["480p", "SD"]] as const;
const PULOS = [[5, "5 s"], [10, "10 s"], [15, "15 s"], [30, "30 s"], [60, "1 min"]] as const;
const TAMANHOS = [[80, "Pequena"], [100, "Normal"], [130, "Grande"], [170, "Enorme"]] as const;
const LINHAS_DE_GENEROS = [0, 4, 8, 12].map((i) => GENEROS.slice(i, i + 4)).filter((l) => l.length);
const LEGENDAS = ["pt-BR", "pt-PT", "en", "es", "fr", "it", "de", "ja", "ko"];

function Escolha<T extends string | number>({ titulo, sobre, valor, opcoes, aoEscolher }: { titulo: string; sobre?: string; valor: T; opcoes: readonly (readonly [T, string])[]; aoEscolher: (v: T) => void }) {
  return (
    <div className="tva-escolha">
      <h3>{titulo}</h3>
      {sobre && <p>{sobre}</p>}
      <div role="group" aria-label={titulo} data-tv-linha="">
        {opcoes.map(([v, nome]) => <button key={v} type="button" className="tva-opcao" aria-pressed={v === valor} onClick={() => aoEscolher(v)}>{nome}</button>)}
      </div>
    </div>
  );
}

/** A situação da assinatura e, quando dá para pagar, o Pix com o QR Code. */
function AssinaturaTv() {
  const a = useAssinatura()?.subscription ?? null;
  const { planos, carregando } = usePlanos();
  const [agora] = useState(() => Date.now());
  const r = renovacaoDa(a, agora);
  return (
    <>
      <p className="tva-nota"><b>{nomeDoPlano(a)}</b> · {seloDa(a).rotulo}<br />{resumoDa(a, r)}</p>
      {r.tipo === "livre" && !carregando && <div className="tva-pix"><PagarComPix planos={planos} planoId={a && !a.trial ? a.planId ?? undefined : undefined} /></div>}
    </>
  );
}

/** Os enfeites das datas comemorativas (ClimaTv.tsx), que valem para esta TV. */
function AparenciaTv() {
  const transicoes = useEscolhaDeMovimento(), nivel = useMovimento();
  const modo = useModoDosEnfeites();
  const { folego } = useEnfeitesTv();
  const hoje = climaDaEpoca();
  return (
    <>
      <Escolha titulo="Efeitos da época" sobre="Os enfeites das datas comemorativas, como no celular e no computador. Vale só para esta TV." valor={modo}
        opcoes={[["mexe", "Com movimento"], ["parado", "Parados"], ["nao", "Desligados"]]} aoEscolher={escolherModo} />
      <p className="tva-nota">{hoje ? <><b>{TEMAS[hoje].nome}.</b> {TEMAS[hoje].descricao}.</> : `São ${EPOCAS.length} datas no ano, e os enfeites chegam sozinhos uns dias antes de cada uma: neve no Natal, confete no Carnaval, bandeirinhas no São João.`}</p>
      {hoje && modo === "mexe" && folego === 0 && <p className="tva-nota">Esta TV ficou lenta com eles se mexendo, então o Vision os deixou parados. Para tentar de novo, escolha “Com movimento”.</p>}
      <Escolha titulo="Transições" sobre="Como uma tela passa para a outra e como o cartão vira a página do filme. Vale só para esta TV." valor={transicoes}
        opcoes={[["auto", "Automáticas"], ["leve", "Leves"], ["nenhum", "Desligadas"]]} aoEscolher={escolherMovimento} />
      {transicoes === "auto" && nivel !== "completo" && <p className="tva-nota">{nivel === "leve" ? "Esta TV é mais lenta, então o Vision usa as leves." : "Esta TV ficou lenta com elas, então o Vision as desligou."} Para medir de novo, escolha “Automáticas”.</p>}
      <CenaTv />
    </>
  );
}

export function AjustesTv({ user }: { user: User }) {
  const [secao, setSecao] = useState<Secao>("perfil");
  const [form, setForm] = useState<Settings | null>(null);
  const [erro, setErro] = useState(false);
  const [local, setLocal] = useState(lerAjustes);
  const gostos = useGostos();
  const cobra = !!useAssinatura()?.enabled && user.role !== "admin";
  const perfil = ativo();

  const carregar = useCallback(() => { setErro(false); get<Settings>("/api/settings").then(setForm).catch(() => setErro(true)); }, []);
  useEffect(carregar, [carregar]);

  // Cada toque vale na hora; o servidor recebe tudo junto logo depois.
  const pendente = useRef<Partial<Settings>>({});
  const relogio = useRef(0);
  const enviar = useCallback(() => {
    window.clearTimeout(relogio.current);
    const p = pendente.current;
    pendente.current = {};
    if (!Object.keys(p).length) return;
    void patch<Settings>("/api/settings", p).then((novo) => { esquecerAquecidos(); setForm({ ...novo, ...pendente.current }); })
      .catch((e) => { avisarNaTv(`Não deu para salvar: ${errorMessage(e)}`); carregar(); });
  }, [carregar]);
  useEffect(() => enviar, [enviar]);
  const mudar = (p: Partial<Settings>) => {
    setForm((f) => (f ? { ...f, ...p } : f));
    pendente.current = { ...pendente.current, ...p };
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(enviar, 400);
  };
  const legenda = (p: Partial<typeof local.legenda>) => setLocal(gravarAjustes({ legenda: { ...lerAjustes().legenda, ...p } }));

  const [nomeTv, setNomeTv] = useState(nomeDaTv);
  const trailer = useModoDoTrailer();

  const conteudo = (): ReactNode => {
    if (secao === "perfil") {
      return (
        <>
          <div className="tva-conta">
            <Avatar user={user} tamanho={132} />
            <div><strong>{perfil.name || user.name || "Perfil"}{perfil.kids ? " · Kids" : ""}</strong><span>{user.email}</span></div>
          </div>
          <div className="tva-lista" data-tv-coluna="" data-tv-memoria="">
            <button type="button" className="tva-linha" onClick={() => abrirPerfis("escolher")}><b>Trocar de perfil</b><small>Cada pessoa com a própria lista e o próprio Continuar assistindo</small></button>
            <button type="button" className="tva-linha" onClick={() => abrirPerfis("gerenciar")}><b>Gerenciar perfis</b><small>Nome, avatar, Kids e PIN</small></button>
            <button type="button" className="tva-linha" onClick={async () => {
              if (await confirmar({ titulo: "Sair do Vision nesta TV?", texto: "Os outros aparelhos continuam conectados.", ok: "Sair" })) void logout();
            }}><b>Sair desta conta</b><small>Só nesta TV; os outros aparelhos continuam conectados</small></button>
          </div>
          <Escolha titulo="Nome desta TV" sobre="É assim que ela aparece no celular quando você joga um filme para ela." valor={nomeTv}
            opcoes={NOMES_DA_TV.map((n) => [n, n || "Automático"] as const)} aoEscolher={(n) => { definirNomeDaTv(n); setNomeTv(n); }} />
        </>
      );
    }
    if (secao === "assinatura") return <AssinaturaTv />;
    if (secao === "generos") {
      return (
        <>
          <p className="tva-nota">O Início de {perfil.name || "este perfil"} mostra mais do que você marcar aqui.</p>
          {LINHAS_DE_GENEROS.map((linha) => <div key={linha[0].id} className="tva-generos" data-tv-linha="">
            {linha.map((g) => {
              const on = gostos.indexOf(g.id) >= 0;
              return (
                <button key={g.id} type="button" className="tva-genero" aria-pressed={on} style={{ background: `linear-gradient(135deg, ${g.cor[0]}, ${g.cor[1]})` }}
                  onClick={() => definirGostos(on ? gostos.filter((x) => x !== g.id) : [...gostos, g.id])}>
                  <img src={capaDoGenero(g.nome)} alt="" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={(e) => { e.currentTarget.style.display = "none"; }} />
                  <span>{g.nome}</span>{on && <i>✓</i>}
                </button>
              );
            })}
          </div>)}
        </>
      );
    }
    if (secao === "aparencia") return <AparenciaTv />;
    if (secao === "sobre") {
      const app = versaoDoApp();
      return (
        <>
          <p className="tva-nota">Vision {__APP_VERSION__}{app ? ` · app da TV ${app}` : noAppDaTv() ? " · app da TV" : ""}</p>
          <p className="tva-nota">O Vision se atualiza sozinho: ao abrir, ele já vem na versão mais nova.</p>
          <div className="tva-lista" data-tv-coluna="">
            <button type="button" className="tva-linha" onClick={() => window.location.reload()}><b>Recarregar agora</b><small>Se algo travou, isto abre tudo de novo</small></button>
          </div>
        </>
      );
    }
    if (erro) return <><p className="tva-nota">Não deu para abrir as suas preferências. Confira a internet da TV.</p><div data-tv-linha=""><button type="button" className="tv-botao" onClick={carregar}>Tentar de novo</button></div></>;
    if (!form) return <p className="tva-nota">Carregando…</p>;
    if (secao === "reproducao") {
      return (
        <>
          <Escolha titulo="Qualidade preferida" sobre="O Vision começa por ela e desce sozinho se a internet não aguentar." valor={form.preferredQuality || "any"} opcoes={QUALIDADES} aoEscolher={(v) => mudar({ preferredQuality: v })} />
          <Escolha titulo="Próximo episódio" valor={form.autoplayNextEpisode ? "sim" : "nao"} opcoes={[["sim", "Começa sozinho"], ["nao", "Pergunta antes"]]} aoEscolher={(v) => mudar({ autoplayNextEpisode: v === "sim" })} />
          <Escolha titulo="Trailer ao abrir um título" sobre="Um instante depois de o título abrir, o trailer passa atrás das informações. Vale só para esta TV." valor={trailer} opcoes={[["som", "Com som"], ["mudo", "Sem som"], ["nao", "Desligado"]]} aoEscolher={escolherModoDoTrailer} />
          <Escolha titulo="Avançar e voltar" sobre="Quanto cada toque nas setas pula no vídeo." valor={local.pulo} opcoes={PULOS} aoEscolher={(v) => setLocal(gravarAjustes({ pulo: v }))} />
        </>
      );
    }
    if (secao === "audio") {
      const audio = idiomaPreferido(form.audioLanguage);
      return (
        <>
          <p className="tva-nota">Sem o idioma escolhido, o Vision toca o áudio original com legenda.</p>
          <div className="tva-lista" data-tv-coluna="">
            {IDIOMAS_DE_AUDIO.map(([v, nome, dica]) => (
              <button key={v} type="button" className="tva-linha com-bandeira" aria-pressed={audio === v} onClick={() => mudar({ audioLanguage: v })}>
                <span className="tvf-bandeira" aria-hidden="true"><Bandeira idioma={v} /></span><span><b>{nome}</b>{dica && <small>{dica}</small>}</span><i>✓</i>
              </button>
            ))}
          </div>
        </>
      );
    }
    const primeira = form.subtitleLanguages[0];
    const idioma = primeira ? LEGENDAS.find((l) => codigoIdioma(l) === codigoIdioma(primeira)) ?? primeira : "";
    const perto = TAMANHOS.reduce((a, b) => (Math.abs(b[0] - form.subtitleSize) < Math.abs(a[0] - form.subtitleSize) ? b : a))[0];
    return (
      <>
        <div className="tva-previa"><span style={{ ...visualDaLegenda(local.legenda), fontSize: Math.round(28 * tamanhoDaLegenda(local.legenda, form.subtitleSize / 100)) }}>Assim fica a legenda no seu filme.</span></div>
        <Escolha titulo="Idioma" valor={idioma} opcoes={(LEGENDAS.indexOf(idioma) < 0 && idioma ? [idioma, ...LEGENDAS] : LEGENDAS).map((l) => [l, nomeIdioma(l)] as const)}
          aoEscolher={(l) => mudar({ subtitleLanguages: [l, ...form.subtitleLanguages.filter((x) => codigoIdioma(x) !== codigoIdioma(l))].slice(0, 10) })} />
        <Escolha titulo="Tamanho" valor={perto} opcoes={TAMANHOS} aoEscolher={(v) => mudar({ subtitleSize: v })} />
        <Escolha titulo="Cor" valor={local.legenda.cor} opcoes={OPCOES_LEGENDA.cor} aoEscolher={(cor) => legenda({ cor })} />
        <Escolha titulo="Fundo" valor={local.legenda.fundo} opcoes={OPCOES_LEGENDA.fundo} aoEscolher={(fundo) => legenda({ fundo })} />
        <Escolha titulo="Posição" valor={local.legenda.posicao} opcoes={OPCOES_LEGENDA.posicao} aoEscolher={(posicao) => legenda({ posicao })} />
      </>
    );
  };

  return (
    <div className="tv-tela tva">
      <div className="tva-lado">
        <h1>Ajustes</h1>
        <div data-tv-coluna="" data-tv-direita=".tva-miolo" data-tv-memoria="" data-tv-inicio="">
          {SECOES.filter((s) => cobra || s.id !== "assinatura").map((s) => (
            <button key={s.id} type="button" className="tvv-cat" aria-pressed={s.id === secao} onFocus={() => setSecao(s.id)} onClick={() => setSecao(s.id)}>{s.nome}</button>
          ))}
        </div>
      </div>
      <div key={secao} className="tva-miolo" data-tv-pilha="" data-tv-rola="" data-tv-esquerda=".tva-lado">
        {conteudo()}
      </div>
    </div>
  );
}
