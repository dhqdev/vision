/**
 * A navegação do app no layout do Ovion: a barra de vidro solta no topo
 * (notebook e tablet), com abas, busca, mensagens, perfil e relógio; e a
 * barra de baixo do celular, só com ícones e a pílula que desliza.
 */
import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { logout } from "../../api";
import { navigate, type Route } from "../../router";
import type { User } from "../../types";
import { BotaoChat } from "../../chat/BotaoChat";
import { useChat } from "../../chat/estado";
import { MarcaVision } from "../Marca";
import {
  IconeAddons, IconeAjustes, IconeBusca, IconeAoVivo, IconeCodigo, IconeEscudo, IconeFilmes, IconeInicio, IconeInicioCheio, IconeLista, IconeMensagens,
  IconeSair, IconeSeries,
} from "../Icones";
import { temSecao, useSecoes } from "../../lib/secoes";
import { poucoMovimento, trocarTela } from "../tela";
import { EnfeiteDaMarca, Luzinhas } from "../../epoca/Ambiente";
import { useClima } from "../../epoca/efeitos";
import { BuscaUniversal } from "./Busca";
import { colunasDaBarra, guardarFotosDaBarra } from "./fotoDaBarra";
import { abrirPerfis, assinar as assinarPerfis, ativo, avatarUrl, versaoAtual as versaoDosPerfis } from "../../perfis/perfis";
import type { Secao } from "./secao";
import "../../styles/topbar.css";
import "../../styles/mobile-nav.css";
import "../../styles/shell.css";

interface Aba { secao: Exclude<Secao, null>; rota: string; rotulo: string; curto?: string; icone: ReactNode; precisa?: string }

/** As abas do app: as seções de conteúdo (só as que têm catálogos) e a Minha lista. */
const ABAS: Aba[] = [
  { secao: "inicio", rota: "/", rotulo: "Início", icone: <IconeInicio /> },
  { secao: "filmes", rota: "/discover?section=movie", rotulo: "Filmes", icone: <IconeFilmes />, precisa: "movie" },
  { secao: "series", rota: "/discover?section=series", rotulo: "Séries", icone: <IconeSeries />, precisa: "series" },
  { secao: "tv", rota: "/tv", rotulo: "TV ao vivo", curto: "TV", icone: <IconeAoVivo />, precisa: "tv" },
  { secao: "lista", rota: "/library", rotulo: "Minha lista", curto: "Lista", icone: <IconeLista /> },
];

/** Quem administra vê os atalhos do sistema; o cliente vê só o conteúdo. */
export const administra = (u: User) => u.role === "admin" || !!u.superAdmin;

function useAbas(): Aba[] {
  const secoes = useSecoes();
  return ABAS.filter((a) => !a.precisa || temSecao(secoes, a.precisa));
}

/** Liga a classe que escurece o fundo atrás da barra quando a página rolou. */
function useFaixaAoRolar() {
  useEffect(() => {
    const h = document.documentElement;
    let marcado = false;
    let pedido = 0;
    const conferir = () => {
      pedido = 0;
      const rolou = (document.scrollingElement || h).scrollTop > 8;
      if (rolou !== marcado) { marcado = rolou; h.classList.toggle("rolou-pagina", rolou); }
    };
    const aoRolar = () => { if (!pedido) pedido = requestAnimationFrame(conferir); };
    conferir();
    window.addEventListener("scroll", aoRolar, { passive: true });
    window.addEventListener("hashchange", aoRolar);
    return () => {
      window.removeEventListener("scroll", aoRolar);
      window.removeEventListener("hashchange", aoRolar);
      if (pedido) cancelAnimationFrame(pedido);
    };
  }, []);
}

const iniciais = (nome: string) => (nome || "?").trim().charAt(0).toUpperCase();

/** O avatar do perfil ativo (o desenho escolhido, ou a inicial do nome). */
export function Avatar({ user, tamanho = 34 }: { user: User; tamanho?: number }) {
  useSyncExternalStore(assinarPerfis, versaoDosPerfis);
  const p = ativo();
  const url = avatarUrl(p.avatar);
  return (
    <span className={`vs-avatar${url ? " com-desenho" : ""}`} style={{ width: tamanho, height: tamanho, fontSize: Math.round(tamanho * 0.42) }} aria-hidden="true">
      {url ? <img src={url} alt="" width={tamanho} height={tamanho} draggable={false} /> : iniciais(p.name || user.name || user.email)}
    </span>
  );
}

/** O menu do perfil (avatar no topo): a conta, os atalhos de quem administra e Sair. */
function MenuPerfil({ user, aoFechar }: { user: User; aoFechar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fora = (e: PointerEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && !caixa.current?.contains(alvo) && !alvo.closest(".barra-perfil")) aoFechar();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); aoFechar(); } };
    document.addEventListener("pointerdown", fora, true);
    window.addEventListener("keydown", tecla);
    window.addEventListener("hashchange", aoFechar);
    return () => {
      document.removeEventListener("pointerdown", fora, true);
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("hashchange", aoFechar);
    };
  }, [aoFechar]);
  const ir = (rota: string) => { aoFechar(); navigate(rota); };
  return (
    <div className="vs-menu-perfil" ref={caixa} role="menu">
      <div className="vs-menu-conta">
        <Avatar user={user} tamanho={40} />
        <span><strong>{ativo().name || user.name || user.email.split("@")[0]}{ativo().kids ? " · Kids" : ""}</strong><small>{user.email}</small></span>
      </div>
      <button role="menuitem" onClick={() => { aoFechar(); abrirPerfis("escolher"); }}><IconePerfis /> Trocar de perfil</button>
      <button role="menuitem" onClick={() => { aoFechar(); abrirPerfis("gerenciar"); }}><IconeLapisPerfil /> Gerenciar perfis</button>
      <hr />
      <button role="menuitem" onClick={() => ir("/ajustes")}><IconeAjustes /> Ajustes</button>
      <button role="menuitem" onClick={() => ir("/settings")}><IconeFilmes /> Reprodução e idiomas</button>
      {administra(user) && <button role="menuitem" onClick={() => ir("/addons")}><IconeAddons /> Meus add-ons</button>}
      {user.role === "admin" && <button role="menuitem" onClick={() => ir("/messages")}><IconeMensagens /> Mensagens dos usuários</button>}
      {user.role === "admin" && <button role="menuitem" onClick={() => ir("/admin")}><IconeEscudo /> Administração</button>}
      {user.superAdmin && <button role="menuitem" onClick={() => { aoFechar(); location.href = "/admin"; }}><IconeEscudo /> Painel do super admin</button>}
      {administra(user) && <button role="menuitem" onClick={() => ir("/console")}><IconeCodigo /> Console da API</button>}
      <hr />
      <button role="menuitem" className="perigo" onClick={() => { aoFechar(); void logout(); }}><IconeSair /> Sair</button>
    </div>
  );
}

export const BarraTopo = memo(function BarraTopo({ secao, user }: { secao: Secao; user: User }) {
  const barra = useRef<HTMLElement>(null);
  const [aperto, setAperto] = useState(0);
  const [menu, setMenu] = useState(false);
  const clima = useClima();
  useFaixaAoRolar();

  // Mede a largura que a barra pediria em cada nível de aperto e escolhe o primeiro que cabe.
  useLayoutEffect(() => {
    const el = barra.current;
    if (!el) return;
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      if (el.classList.contains("buscando") || el.classList.contains("busca-fechando")) return;
      const disponivel = el.clientWidth;
      if (!disponivel) return;
      const antes = el.className;
      const largura = el.style.width;
      el.style.width = "max-content";
      let escolhido = 2;
      for (const n of [0, 1]) {
        el.classList.remove("aperto-1", "aperto-2");
        if (n) el.classList.add(`aperto-${n}`);
        if (el.offsetWidth <= disponivel) { escolhido = n; break; }
      }
      el.style.width = largura;
      el.className = antes;
      setAperto(escolhido);
    };
    const pedir = () => { if (!quadro) quadro = requestAnimationFrame(medir); };
    medir();
    const ro = new ResizeObserver(pedir);
    ro.observe(el);
    const direita = el.querySelector(".barra-direita");
    const mo = new MutationObserver(pedir);
    if (direita) mo.observe(direita, { childList: true, subtree: true });
    window.addEventListener("resize", pedir);
    document.fonts?.ready.then(pedir).catch(() => undefined);
    return () => { ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", pedir); if (quadro) cancelAnimationFrame(quadro); };
  }, []);

  const abas = useAbas();
  const indiceAtual = abas.findIndex((a) => a.secao === secao);

  // A pílula branca desliza até a aba aberta (medida depois de cada troca e de cada aperto).
  const abasRef = useRef<HTMLElement>(null);
  const [pilula, setPilula] = useState<{ x: number; w: number; primeira: boolean; some: boolean } | null>(null);
  useLayoutEffect(() => {
    const nav = abasRef.current;
    if (!nav) return;
    const medir = () => {
      const el = nav.querySelector<HTMLElement>("button.on");
      setPilula((p) => (el ? { x: el.offsetLeft, w: el.offsetWidth, primeira: !p || p.some, some: false } : p ? { ...p, some: true } : null));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [secao, aperto, abas.length]);

  // O layout novo: a marca sozinha à esquerda; à direita o balão do suporte e a
  // pílula com as abas, a busca e o perfil (onde a neve do Natal se acumula).
  return (
    <>
      <div className="barra-topo-veu" aria-hidden="true" />
      <header ref={barra} className={`barra-topo${aperto ? ` aperto-${aperto}` : ""}`} role="banner">
        <button className="barra-logo" onClick={(e) => { e.currentTarget.blur(); navigate("/"); }} aria-label="Vision — início">
          <span className="barra-logo-marca">
            <MarcaVision tamanho={30} />
            {clima && <EnfeiteDaMarca clima={clima} />}
          </span>
          <span>Vision</span>
        </button>

        <div className="barra-lado">
          <BotaoChat />
          <div className="barra-pilula" data-neve="topo">
            <nav ref={abasRef} className={`barra-abas${pilula && !pilula.some ? " com-pilula" : ""}`} aria-label="Seções">
              {pilula && (
                <span className={`barra-abas-pilula${pilula.primeira ? " sem-animacao" : ""}${pilula.some ? " some" : ""}`} aria-hidden="true"
                  style={{ width: pilula.w, transform: `translateX(${pilula.x}px)` }} />
              )}
              {abas.map((a, n) => (
                <button
                  key={a.rota}
                  className={a.secao === secao ? "on" : ""}
                  aria-current={a.secao === secao ? "page" : undefined}
                  aria-label={a.rotulo}
                  title={a.rotulo}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    trocarTela(() => navigate(a.rota), indiceAtual < 0 || indiceAtual === n ? 0 : n > indiceAtual ? 1 : -1);
                  }}
                >
                  {a.icone}
                  <span>{a.rotulo}</span>
                </button>
              ))}
            </nav>
            <span className="barra-divisor" aria-hidden="true" />
            <div className="barra-direita">
              <BuscaUniversal variante="topo" />
              <button className={`barra-ajustes${secao === "ajustes" ? " on" : ""}`} onClick={(e) => { e.currentTarget.blur(); navigate("/ajustes"); }}
                aria-label="Ajustes" title="Ajustes" aria-current={secao === "ajustes" ? "page" : undefined}>
                <IconeAjustes />
              </button>
              <button className="barra-perfil" onClick={(e) => { e.currentTarget.blur(); setMenu((v) => !v); }}
                title={`Conta: ${user.name || user.email}`} aria-label="Abrir o menu da conta" aria-expanded={menu}>
                <Avatar user={user} tamanho={32} />
              </button>
            </div>
            {clima && <Luzinhas clima={clima} quantas={22} className="barra-luzinhas" />}
          </div>
        </div>
        {menu && <MenuPerfil user={user} aoFechar={() => setMenu(false)} />}
      </header>
    </>
  );
});

/**
 * No celular, a barra de baixo: Início, Filmes, Séries, TV ao vivo, Buscar e
 * Minha lista (o Anime fica dentro de Séries; os Ajustes, no avatar do Início).
 */
const ICONE_CELULAR: Partial<Record<Exclude<Secao, null>, ReactNode>> = { inicio: <IconeInicioCheio /> };
const BUSCA_CELULAR: Aba = { secao: "busca", rota: "/search", rotulo: "Buscar", icone: <IconeBusca /> };
const NA_BARRA_DO_CELULAR = new Set<Secao>(["inicio", "filmes", "series", "tv", "lista"]);
/** Quantas colunas a aba aberta ocupa na barra de baixo (as outras ocupam uma). */
const LARGURA_DA_ABERTA = 2.1;

/** A barra de baixo do celular, a mesma em todas as telas — como nos apps. */
export const NavegacaoMobile = memo(function NavegacaoMobile({ secao, route }: { secao: Secao; route: Route }) {
  const chat = useChat();
  const abas = useAbas();
  const clima = useClima();
  const naBarra = abas.filter((a) => NA_BARRA_DO_CELULAR.has(a.secao));
  // A busca fica antes da Minha lista (o último ícone, como nos apps).
  const lista = naBarra.findIndex((a) => a.secao === "lista");
  const comBusca = lista >= 0 ? [...naBarra.slice(0, lista), BUSCA_CELULAR, ...naBarra.slice(lista)] : [...naBarra, BUSCA_CELULAR];
  const ITENS_CELULAR = comBusca.map((a) => ({ ...a, icone: ICONE_CELULAR[a.secao] ?? a.icone }));
  const indiceDaRota = ITENS_CELULAR.findIndex((i) => i.secao === secao);
  const chaveRota = route.path + "?" + route.query.toString();
  const [pedido, setPedido] = useState<{ para: number; de: string } | null>(null);
  const indice = pedido && pedido.de === chaveRota ? pedido.para : indiceDaRota;
  const trocando = useRef(0);
  useEffect(() => () => cancelAnimationFrame(trocando.current), []);

  // FLIP: as colunas mudam na hora e cada ícone sai de onde estava e desliza
  // até o lugar novo, só com transform (roda no compositor, sem travar).
  const navRef = useRef<HTMLElement>(null);
  const posicoes = useRef<number[] | null>(null);
  const medirPosicoes = () => [...(navRef.current?.querySelectorAll<HTMLElement>(".navegacao-mobile-conteudo") ?? [])].map((e) => e.getBoundingClientRect().left);
  useLayoutEffect(() => {
    const els = [...(navRef.current?.querySelectorAll<HTMLElement>(".navegacao-mobile-conteudo") ?? [])];
    const agora = els.map((e) => e.getBoundingClientRect().left);
    const antes = posicoes.current;
    posicoes.current = agora;
    if (!antes || antes.length !== agora.length || poucoMovimento()) return;
    els.forEach((e, n) => {
      const dx = antes[n] - agora[n];
      if (Math.abs(dx) < 0.5) return;
      e.animate([{ transform: `translateX(${dx}px)` }, { transform: "translateX(0)" }], { duration: 420, easing: "cubic-bezier(0.3, 1.1, 0.4, 1)" });
    });
  }, [indice, ITENS_CELULAR.length]);
  useEffect(() => {
    const f = () => { posicoes.current = medirPosicoes(); };
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  // Com a tela já parada, guarda a foto da barra: na próxima abertura ela aparece antes do app.
  const rotas = ITENS_CELULAR.map((i) => i.rota).join("|");
  useEffect(() => {
    const t = window.setTimeout(() => { if (navRef.current) guardarFotosDaBarra(navRef.current, rotas.split("|"), LARGURA_DA_ABERTA); }, 3000);
    return () => window.clearTimeout(t);
  }, [rotas, clima]);

  return (
    <>
      <div className="ilha-ovion" aria-hidden="true" />
      {/* "tocada": o nome da aba só entra animado depois de um toque (ao abrir, ele já está lá). */}
      <nav ref={navRef} className={`navegacao-mobile${pedido ? " tocada" : ""}`} aria-label="Seções" data-neve={clima ? "baixo" : undefined}
        style={{
          "--itens": ITENS_CELULAR.length, "--ativo": Math.max(0, indice), "--f": indice < 0 ? 1 : LARGURA_DA_ABERTA,
          gridTemplateColumns: colunasDaBarra(ITENS_CELULAR.length, indice, LARGURA_DA_ABERTA),
        } as React.CSSProperties}>
        <span className={`navegacao-mobile-indicador${indice < 0 ? " some" : ""}`} aria-hidden="true" />
        {ITENS_CELULAR.map((item, n) => {
          const ativa = n === indice;
          return (
            <button
              key={item.rota}
              type="button"
              data-rota={item.rota}
              className={`navegacao-mobile-item${ativa ? " ativa" : ""}`}
              aria-current={item.secao === secao ? "page" : undefined}
              aria-label={item.rotulo}
              title={item.rotulo}
              onClick={() => {
                (document.activeElement as HTMLElement | null)?.blur?.();
                const aqui = "#" + item.rota === window.location.hash || (item.rota === "/" && (window.location.hash === "" || window.location.hash === "#/"));
                if (aqui) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
                const de = indiceDaRota;
                posicoes.current = medirPosicoes(); // de onde cada ícone sai (mesmo no meio de outra animação)
                flushSync(() => setPedido({ para: n, de: chaveRota }));
                cancelAnimationFrame(trocando.current);
                trocando.current = requestAnimationFrame(() => {
                  window.setTimeout(() => {
                    trocarTela(() => navigate(item.rota), de < 0 || de === n ? 0 : n > de ? 1 : -1);
                  }, 0);
                });
              }}
            >
              <span className="navegacao-mobile-conteudo">
                {item.icone}
                <span className="navegacao-mobile-rotulo" aria-hidden="true">{item.curto ?? item.rotulo}</span>
              </span>
              {/* Mensagem nova: um ponto no Início (o avatar de lá abre os Ajustes, com "Falar com o suporte"). */}
              {item.secao === "inicio" && chat.naoLidas > 0 && <span className="ch-ponto" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>
    </>
  );
});

function IconePerfis() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" /><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14.2c2.4-.3 4.1 1.2 4.6 4" />
    </svg>
  );
}

function IconeLapisPerfil() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /><path d="m13.5 6.5 4 4" />
    </svg>
  );
}
