/**
 * Rádio (e a TV ao vivo antiga; a aba TV agora abre pages/TvAoVivo.tsx, no
 * layout do Ovion): o palco no alto (o canal tocando ali mesmo, ou a estação
 * com o equalizador), a busca e as pílulas dos add-ons, os destaques em
 * fileiras e, ao escolher um add-on, a grade dos canais com os gêneros.
 *
 * Tocar é um clique: as fontes do canal vêm do /api/streams com o nome do
 * canal, e o servidor junta o mesmo canal achado nos outros add-ons. Se uma
 * fonte não responde, a próxima entra sozinha (lib/aoVivo).
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { enc, get, veFontes } from "../api";
import { Fileira } from "../components/Cartoes";
import { CuboCarregando, EsqueletoFileiras, EsqueletoGrade } from "../components/Carregando";
import { chaveCatalogo } from "../components/FileiraCatalogo";
import { Tela } from "../components/shell/Tela";
import { CartaoCanalTv, GradeProgramacao, ProgramacaoDoCanal } from "../components/GuiaTv";
import { ErrorBox, useLoad } from "../components/ui";
import { buscarFontes, tentativasDe, tocarAoVivo, type Fase, type Tentativa } from "../lib/aoVivo";
import { useBoard, visiveis } from "../lib/board";
import { alternarPausa, pararRadio, recentes, silenciarRadio, tocarRadio, useRadio, volumeRadio } from "../lib/radio";
import { replaceRoute, withQuery, type Route } from "../router";
import type { CatalogInfo, CatalogRow, MetaPreview, TvChannel, TvChannelsResponse } from "../types";
import { startPlayback } from "./Detail";
import "../styles/ao-vivo.css";

type Secao = "tv" | "radio";

const TEXTOS: Record<Secao, { titulo: string; sub: string; busca: string; vazio: string; rota: string }> = {
  tv: {
    titulo: "TV ao vivo",
    sub: "Canais abertos, esportes, notícias, filmes e muito mais, com a programação de cada canal. Se um canal cair, o Vision troca sozinho para outra fonte.",
    busca: "Buscar canal (Globo, SporTV, CNN…)",
    vazio: "Nenhum canal disponível agora. Tente de novo daqui a pouco.",
    rota: "/tv",
  },
  radio: {
    titulo: "Rádio",
    sub: "Estações do Brasil e do mundo. A música continua tocando enquanto você navega pelo app.",
    busca: "Buscar estação ou gênero",
    vazio: "Nenhuma estação disponível agora. Tente de novo daqui a pouco.",
    rota: "/radio",
  },
};

/** Cor estável por nome: o fundo do cartão quando o canal não tem logo. */
function corDe(nome: string): string {
  let h = 0;
  for (const c of nome) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `${h}`;
}
const iniciais = (nome: string) =>
  nome.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0)).join("").toUpperCase() || "TV";

function Equalizador() {
  return <span className="av-eq" aria-hidden="true"><i /><i /><i /><i /></span>;
}

export const CartaoCanal = memo(function CartaoCanal({ m, secao, tocando, aoTocar }: { m: MetaPreview; secao: Secao; tocando: boolean; aoTocar: (m: MetaPreview) => void }) {
  const [quebrou, setQuebrou] = useState(false);
  const logo = !quebrou && (m.logo || m.poster);
  return (
    <button type="button" className={`av-cartao av-cartao-${secao}${tocando ? " tocando" : ""}`} onClick={() => aoTocar(m)} title={m.name}
      aria-label={`${tocando ? "Tocando: " : "Tocar "}${m.name}`} aria-pressed={tocando}>
      <span className="av-cartao-logo" style={{ "--matiz": corDe(m.name) } as CSSProperties}>
        {logo
          ? <img src={logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setQuebrou(true)} />
          : <b aria-hidden="true">{iniciais(m.name)}</b>}
        {tocando ? <span className="av-cartao-noar"><Equalizador /> No ar</span> : <span className="av-cartao-play" aria-hidden="true">▶</span>}
      </span>
      <strong className="av-cartao-nome">{m.name}</strong>
      {m.genres?.[0] && <small className="av-cartao-genero">{m.genres.slice(0, 2).join(" · ")}</small>}
    </button>
  );
});

function FileiraCanais({ row, secao, atual, aoTocar, aoVerTodos }: { row: CatalogRow; secao: Secao; atual: string; aoTocar: (m: MetaPreview) => void; aoVerTodos: () => void }) {
  if (row.pending) return <EsqueletoFileiras quantas={1} deitado rotulo={`Carregando ${row.name}`} className="av-fileira-esq" />;
  return (
    <Fileira className={`av-fileira av-fileira-${secao}`} aoVerTodos={aoVerTodos} rotuloVerTodos="Ver todos"
      titulo={<>{row.name.replace(/^[^\p{L}\p{N}]+/u, "")} {veFontes() && <small className="fileira-origem">{row.addon.name}</small>}</>}>
      {row.items.map((m) => <CartaoCanal key={`${m.type}/${m.id}`} m={m} secao={secao} tocando={atual === `${m.type}/${m.id}`} aoTocar={aoTocar} />)}
    </Fileira>
  );
}

/* ───────────── O palco da TV: o vídeo tocando ali mesmo ───────────── */

function PalcoTv({ canal, aoAnterior, aoProximo, aoFechar }: { canal: MetaPreview; aoAnterior?: () => void; aoProximo?: () => void; aoFechar: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [fase, setFase] = useState<Fase>({ tipo: "buscando" });
  const [mudo, setMudo] = useState(false);
  const [tentativas, setTentativas] = useState<Tentativa[]>([]);
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    let parar: (() => void) | null = null;
    let vivo = true;
    setFase({ tipo: "buscando" });
    silenciarRadio();
    buscarFontes(canal, "tv")
      .then((r) => {
        if (!vivo) return;
        const t = tentativasDe(r);
        setTentativas(t);
        parar = tocarAoVivo(el, canal.type, t, (f) => vivo && setFase(f));
      })
      .catch(() => vivo && setFase({ tipo: "fora", motivo: "Não deu para buscar as fontes deste canal." }));
    return () => { vivo = false; parar?.(); };
  }, [canal, rodada]);

  const telaCheia = () => {
    const el = caixa.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
    else (video.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
  };

  // Abre no player completo (legendas, link para o VLC) com a fonte que está tocando primeiro.
  const abrirNoPlayer = () => {
    const n = fase.tipo === "tocando" ? fase.n - 1 : 0;
    const itens = Array.from(new Set(tentativas.slice(n).map((t) => t.item)));
    if (!itens.length) return;
    startPlayback({ type: canal.type, id: canal.id, videoId: canal.id, name: canal.name, poster: canal.poster, posterShape: "landscape", item: itens[0], alternatives: itens.slice(1) });
  };

  const status = (() => {
    switch (fase.tipo) {
      case "buscando": return <><CuboCarregando tamanho="mini" /><span>Procurando as fontes de <b>{canal.name}</b>…</span></>;
      case "conectando": return (
        <><CuboCarregando tamanho="mini" />
          <span>{veFontes()
            ? (fase.troca ? <>A fonte anterior não respondeu. Tentando <b>{fase.fonte}</b></> : <>Conectando em <b>{fase.fonte}</b></>)
            : (fase.troca ? <>Trocando de fonte para continuar <b>{canal.name}</b>…</> : <>Sintonizando <b>{canal.name}</b>…</>)}
            {veFontes() && <small>fonte {fase.n} de {fase.de}</small>}</span></>
      );
      case "bloqueado": return <button type="button" className="av-botao av-botao-forte" onClick={() => void video.current?.play()}>▶ Tocar {canal.name}</button>;
      case "fora": return (
        <><span className="av-fora">📡</span>
          <span>{canal.name} está fora do ar agora.<small>{veFontes() ? fase.motivo : "Tente de novo em alguns minutos ou escolha outro canal."}</small></span>
          <span className="av-status-acoes">
            <button type="button" className="av-botao" onClick={() => setRodada((r) => r + 1)}>Tentar de novo</button>
            {aoProximo && <button type="button" className="av-botao" onClick={aoProximo}>Próximo canal ›</button>}
          </span></>
      );
      default: return null;
    }
  })();

  return (
    <section className="av-palco av-palco-tv" aria-label={`Tocando ${canal.name}`}>
      <div className="av-tela" ref={caixa} onDoubleClick={telaCheia}>
        <video ref={video} playsInline autoPlay muted={mudo} controls={fase.tipo === "tocando"} />
        {fase.tipo !== "tocando" && <div className="av-status" role="status" aria-live="polite">{status}</div>}
        <span className="av-selo-vivo" aria-hidden="true"><i /> AO VIVO</span>
      </div>
      <div className="av-palco-info">
        <div className="av-palco-canal">
          <span className="av-palco-logo" style={{ "--matiz": corDe(canal.name) } as CSSProperties}>
            {canal.poster || canal.logo ? <img src={canal.logo || canal.poster} alt="" referrerPolicy="no-referrer" /> : <b>{iniciais(canal.name)}</b>}
          </span>
          <div>
            <small>{fase.tipo === "tocando" ? <><Equalizador /> No ar agora</> : "TV ao vivo"}</small>
            <h1>{canal.name}</h1>
            {canal.genres?.length ? <p>{canal.genres.slice(0, 3).join(" · ")}</p> : null}
          </div>
        </div>
        {canal.description && <p className="av-palco-desc">{canal.description}</p>}
        {fase.tipo === "tocando" && veFontes() && <p className="av-palco-fonte">Fonte: {fase.fonte}{fase.de > 1 ? ` · ${fase.de - 1} reserva${fase.de > 2 ? "s" : ""} prontas` : ""}</p>}
        <ProgramacaoDoCanal nome={canal.name} />
        <div className="av-palco-acoes">
          {aoAnterior && <button type="button" className="av-botao" onClick={aoAnterior} title="Canal anterior (↑)">‹ Anterior</button>}
          {aoProximo && <button type="button" className="av-botao" onClick={aoProximo} title="Próximo canal (↓)">Próximo ›</button>}
          <button type="button" className="av-botao" onClick={() => setMudo((v) => !v)}>{mudo ? "🔇 Com som" : "🔊 Sem som"}</button>
          <button type="button" className="av-botao" onClick={telaCheia}>⛶ Tela cheia</button>
          {tentativas.length > 0 && <button type="button" className="av-botao" onClick={abrirNoPlayer}>Abrir no player</button>}
          <button type="button" className="av-botao av-botao-sair" onClick={aoFechar} aria-label="Parar e fechar">✕</button>
        </div>
      </div>
    </section>
  );
}

/* ───────────── O palco do Rádio: a estação tocando ───────────── */

function PalcoRadio() {
  const r = useRadio();
  const m = r.estacao;
  if (!m) return null;
  const f = r.fase;
  const linha = !f ? "" :
    f.tipo === "buscando" ? "Procurando a estação…" :
    f.tipo === "conectando" ? (veFontes() ? (f.troca ? `Trocando de fonte: ${f.fonte} (${f.n}/${f.de})` : `Conectando em ${f.fonte}…`) : f.troca ? "Trocando de fonte…" : "Sintonizando…") :
    f.tipo === "tocando" ? (r.pausado ? "Pausado" : veFontes() ? `No ar · ${f.fonte}` : "No ar") :
    f.tipo === "bloqueado" ? "Toque em ▶ para ouvir" : veFontes() ? `Fora do ar agora — ${f.motivo}` : "Fora do ar agora. Tente de novo em instantes.";
  const tocando = f?.tipo === "tocando" && !r.pausado;
  return (
    <section className="av-palco av-palco-radio" aria-label={`Rádio: ${m.name}`}>
      {m.poster && <img className="av-palco-radio-fundo" src={m.poster} alt="" aria-hidden="true" referrerPolicy="no-referrer" />}
      <div className="av-palco-canal">
        <span className={`av-palco-logo grande${tocando ? " tocando" : ""}`} style={{ "--matiz": corDe(m.name) } as CSSProperties}>
          {m.poster ? <img src={m.poster} alt="" referrerPolicy="no-referrer" /> : <b>{iniciais(m.name)}</b>}
          {tocando && <Equalizador />}
        </span>
        <div>
          <small>{tocando ? "Tocando agora" : "Rádio"}</small>
          <h1>{m.name}</h1>
          <p role="status" aria-live="polite">{(f?.tipo === "buscando" || f?.tipo === "conectando") && <CuboCarregando tamanho="mini" />}{linha}</p>
        </div>
      </div>
      <div className="av-palco-acoes">
        <button type="button" className="av-botao av-botao-forte av-botao-redondo" onClick={alternarPausa} aria-label={tocando ? "Pausar" : "Tocar"}>{tocando ? "❚❚" : "▶"}</button>
        {f?.tipo === "fora" && <button type="button" className="av-botao" onClick={() => void tocarRadio(m)}>Tentar de novo</button>}
        <label className="av-volume" title="Volume">
          <span aria-hidden="true">🔊</span>
          <input type="range" min={0} max={1} step={0.05} value={r.volume} onChange={(e) => volumeRadio(Number(e.target.value))} aria-label="Volume" />
        </label>
        <button type="button" className="av-botao av-botao-sair" onClick={pararRadio} aria-label="Parar o rádio">✕</button>
      </div>
    </section>
  );
}

/* ───────────── A tela ───────────── */

export default function AoVivo({ route, secao }: { route: Route; secao: Secao }) {
  const textos = TEXTOS[secao];
  const q = route.query;
  const addonSel = q.get("addon") ?? "";
  const catalogoSel = q.get("catalog") ?? "";
  const genero = q.get("genre") ?? "";
  const termoUrl = q.get("q") ?? "";
  const [termo, setTermo] = useState(termoUrl);
  const [canal, setCanal] = useState<MetaPreview | null>(null);
  const radio = useRadio();

  useEffect(() => setTermo(termoUrl), [termoUrl]);
  const ehTv = secao === "tv";
  const fontes = veFontes();
  const catSel = q.get("cat") ?? "";
  const vendoGuia = q.get("view") === "guia";

  // TV: os canais de todos os add-ons juntos, por categoria, com o que passa agora.
  const tv = useLoad(() => (ehTv && !addonSel ? get<TvChannelsResponse>("/api/tv/channels?limit=20") : Promise.resolve(null)), [ehTv, addonSel]);
  const tentativasTv = useRef(0);
  useEffect(() => {
    if (!tv.data?.pending || tentativasTv.current >= 3) return;
    const t = window.setTimeout(() => { tentativasTv.current++; tv.reload(); }, 4000);
    return () => window.clearTimeout(t);
  }, [tv.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Uma categoria inteira, em grade, com "Carregar mais".
  const [maisCat, setMaisCat] = useState<TvChannel[]>([]);
  const [carregandoCat, setCarregandoCat] = useState(false);
  const catPag = useLoad(async () => {
    setMaisCat([]);
    if (!ehTv || !catSel || addonSel || termoUrl) return null;
    return get<TvChannelsResponse>(withQuery("/api/tv/channels", { category: catSel, limit: 60 }));
  }, [ehTv, catSel, addonSel, termoUrl]);
  const catAtual = catPag.data?.categories[0];
  const canaisCat = useMemo(() => [...(catAtual?.channels ?? []), ...maisCat], [catAtual, maisCat]);
  const carregarMaisCat = async () => {
    if (carregandoCat) return;
    setCarregandoCat(true);
    try {
      const r = await get<TvChannelsResponse>(withQuery("/api/tv/channels", { category: catSel, limit: 60, skip: canaisCat.length }));
      setMaisCat((a) => [...a, ...(r.categories[0]?.channels ?? [])]);
    } finally {
      setCarregandoCat(false);
    }
  };
  const categoriasTv = tv.data?.categories ?? [];
  const nomeCat = categoriasTv.find((c) => c.id === catSel)?.name ?? catAtual?.name ?? "";
  // A grade de programação: os canais que têm guia (da categoria, ou de todas).
  const canaisGuia = useMemo(
    () => (catSel ? canaisCat : categoriasTv.flatMap((c) => c.channels)).filter((c) => c.now || c.next).slice(0, 80),
    [catSel, canaisCat, categoriasTv],
  );
  const ir = useCallback((p: Record<string, string | undefined>) => replaceRoute(withQuery(textos.rota, p)), [textos.rota]);

  const catalogs = useLoad(() => get<{ catalogs: CatalogInfo[] }>(withQuery("/api/catalogs", { section: secao })), [secao]);
  const porAddon = useMemo(() => {
    const m = new Map<string, { nome: string; logo?: string; catalogos: CatalogInfo[] }>();
    for (const c of catalogs.data?.catalogs ?? []) {
      if (!c.boardEligible && !c.supportsGenre) continue;
      const g = m.get(c.addon.key) ?? { nome: c.addon.name.replace(/^[^\p{L}\p{N}]+/u, ""), logo: c.addon.logo, catalogos: [] };
      g.catalogos.push(c);
      m.set(c.addon.key, g);
    }
    return m;
  }, [catalogs.data]);
  const addon = addonSel ? porAddon.get(addonSel) : undefined;
  const catalogo = addon ? addon.catalogos.find((c) => chaveCatalogo(c) === catalogoSel) ?? addon.catalogos[0] : undefined;
  const generoObrigatorio = catalogo?.extra.some((e) => e.name === "genre" && e.isRequired);
  const generoEfetivo = genero || (generoObrigatorio ? catalogo?.genres?.[0] ?? "" : "");

  // Destaques: até 2 catálogos de cada add-on, em fileiras.
  const destaques = useBoard(!ehTv && !addonSel && !termoUrl ? { section: secao, perAddon: 3, limit: 40 } : null);
  const fileiras = visiveis(destaques.rows ?? []);

  // Um catálogo, em grade, com "Carregar mais".
  const [mais, setMais] = useState<MetaPreview[]>([]);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const pagina = useLoad(async () => {
    setMais([]);
    if (!catalogo || termoUrl) return null;
    const path = `/api/catalog/${enc(catalogo.addon.key)}/${enc(catalogo.type)}/${enc(catalogo.id)}`;
    return get<{ row: CatalogRow }>(withQuery(path, { genre: generoEfetivo || undefined }));
  }, [catalogo?.addon.key, catalogo?.type, catalogo?.id, generoEfetivo, termoUrl]);
  const itensGrade = useMemo(() => {
    const vistos = new Set<string>();
    return [...(pagina.data?.row.items ?? []), ...mais].filter((m) => { const k = `${m.type}/${m.id}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
  }, [pagina.data, mais]);
  const carregarMais = async () => {
    if (!catalogo || carregandoMais) return;
    setCarregandoMais(true);
    try {
      const path = `/api/catalog/${enc(catalogo.addon.key)}/${enc(catalogo.type)}/${enc(catalogo.id)}`;
      const r = await get<{ row: CatalogRow }>(withQuery(path, { genre: generoEfetivo || undefined, skip: itensGrade.length }));
      setMais((a) => [...a, ...r.row.items]);
      if (!r.row.items.length) pagina.setData((d) => d && { row: { ...d.row, hasMore: false } });
    } finally {
      setCarregandoMais(false);
    }
  };

  // Busca dentro da seção.
  const busca = useLoad(async () => {
    if (!termoUrl) return null;
    return get<{ merged: MetaPreview[] }>(withQuery("/api/search", { q: termoUrl, section: secao, limit: 60, save: false }));
  }, [termoUrl, secao]);

  // A lista que está na tela, para o anterior/próximo (zapping).
  const naTela = useMemo<MetaPreview[]>(() => {
    if (termoUrl) return busca.data?.merged ?? [];
    if (addonSel) return itensGrade;
    if (ehTv && catSel) return canaisCat;
    if (ehTv) return categoriasTv.flatMap((c) => c.channels);
    return fileiras.flatMap((r) => r.items);
  }, [termoUrl, busca.data, addonSel, itensGrade, fileiras, ehTv, catSel, canaisCat, categoriasTv]);

  const atual = secao === "tv" ? (canal ? `${canal.type}/${canal.id}` : "") : (radio.estacao ? `${radio.estacao.type}/${radio.estacao.id}` : "");
  const indice = naTela.findIndex((m) => `${m.type}/${m.id}` === atual);

  const tocar = useCallback((m: MetaPreview) => {
    if (secao === "radio") { void tocarRadio(m); return; }
    setCanal(m);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [secao]);
  const zapear = useCallback((passo: number) => {
    if (!naTela.length) return;
    const n = indice < 0 ? 0 : (indice + passo + naTela.length) % naTela.length;
    if (secao === "radio") void tocarRadio(naTela[n]);
    else setCanal(naTela[n]);
  }, [naTela, indice, secao]);

  // ↑/↓ trocam de canal (como no controle remoto), fora dos campos de texto.
  useEffect(() => {
    if (secao !== "tv" || !canal) return;
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA")) return;
      if (e.key === "PageUp" || (e.key === "ArrowUp" && e.altKey)) { e.preventDefault(); zapear(-1); }
      if (e.key === "PageDown" || (e.key === "ArrowDown" && e.altKey)) { e.preventDefault(); zapear(1); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [secao, canal, zapear]);

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const t = termo.trim();
    ir({ q: t || undefined });
  };

  const ouvidas = secao === "radio" && !addonSel && !termoUrl ? recentes() : [];
  const totalCanais = catalogs.data ? Array.from(porAddon.values()).reduce((n, a) => n + a.catalogos.length, 0) : 0;

  return (
    <Tela className={`tela-aovivo tela-aovivo-${secao}`}>
      {secao === "tv" && canal
        ? <PalcoTv key={`${canal.type}/${canal.id}`} canal={canal} aoFechar={() => setCanal(null)}
            aoAnterior={naTela.length > 1 ? () => zapear(-1) : undefined} aoProximo={naTela.length > 1 ? () => zapear(1) : undefined} />
        : secao === "radio" && radio.estacao
          ? <PalcoRadio />
          : (
            <header className="av-capa">
              <span className="av-capa-selo"><i /> {secao === "tv" ? "Ao vivo" : "Rádio"}</span>
              <h1>{textos.titulo}</h1>
              <p>{textos.sub}</p>
              {ehTv && tv.data && tv.data.total > 0 && (
                <small>{tv.data.total.toLocaleString("pt-BR")} canais{tv.data.guide?.channels ? ` · programação de ${tv.data.guide.channels} canais` : ""}{fontes ? ` · ${porAddon.size} add-ons` : ""}</small>
              )}
              {!ehTv && fontes && catalogs.data && porAddon.size > 0 && <small>{porAddon.size} add-ons · {totalCanais} listas de estações</small>}
            </header>
          )}

      <nav className="av-barra" aria-label={`Filtros de ${textos.titulo}`}>
        <form className="av-busca" role="search" onSubmit={buscar}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" value={termo} onChange={(e) => setTermo(e.target.value)} placeholder={textos.busca} aria-label={textos.busca} enterKeyHint="search" />
          {termoUrl && <button type="button" onClick={() => { setTermo(""); ir({}); }} aria-label="Limpar a busca">×</button>}
        </form>
        <div className="av-pilulas" role="group" aria-label={ehTv ? "Categorias" : "Listas"}>
          <button type="button" className={!addonSel && !termoUrl && !catSel && !vendoGuia ? "on" : ""} onClick={() => ir({})}>Destaques</button>
          {ehTv && (
            <button type="button" className={vendoGuia && !addonSel ? "on" : ""} onClick={() => ir({ view: "guia", cat: catSel || undefined })}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2.5" /><path d="M3 9h18M8 2.5v3M16 2.5v3M7 13h4M7 17h7" /></svg>
              Guia de programação
            </button>
          )}
          {ehTv && categoriasTv.map((c) => (
            <button key={c.id} type="button" className={catSel === c.id && !addonSel ? "on" : ""} onClick={() => ir({ cat: c.id, view: vendoGuia ? "guia" : undefined })}>{c.name}</button>
          ))}
          {(!ehTv || fontes) && ehTv && porAddon.size > 0 && <span className="vs-pilula-divisor" aria-hidden="true" />}
          {(!ehTv || fontes) && Array.from(porAddon.entries()).map(([k, a]) => (
            <button key={k} type="button" className={addonSel === k ? "on" : ""} onClick={() => ir({ addon: k })} title={`${a.catalogos.length} lista(s)`}>
              {fontes && a.logo && <img src={a.logo} alt="" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
              {fontes ? a.nome : a.catalogos[0]?.name.replace(/^[^\p{L}\p{N}]+/u, "") || a.nome}
            </button>
          ))}
        </div>
      </nav>

      <div className="av-conteudo">
        {catalogs.error && <ErrorBox error={catalogs.error} onRetry={catalogs.reload} />}
        {!ehTv && catalogs.data && porAddon.size === 0 && <div className="tela-vazio"><h2>Nada por aqui ainda</h2><p>{textos.vazio}</p></div>}

        {/* TV: destaques por categoria, uma categoria inteira ou a grade de programação */}
        {ehTv && !termoUrl && !addonSel && (
          <>
            {tv.loading && !tv.data && <EsqueletoFileiras quantas={3} deitado rotulo="Carregando os canais" />}
            {tv.error && <ErrorBox error={tv.error} onRetry={tv.reload} />}
            {tv.data && tv.data.total === 0 && <div className="tela-vazio"><h2>Nada por aqui ainda</h2><p>{textos.vazio}</p></div>}
            {vendoGuia && tv.data && (
              <>
                <h2 className="av-titulo">Guia de programação{nomeCat ? ` · ${nomeCat}` : ""}</h2>
                {catSel && catPag.loading
                  ? <EsqueletoGrade quantos={6} formato="deitado" rotulo="Carregando os canais" />
                  : <GradeProgramacao canais={canaisGuia} tocando={atual} aoTocar={tocar} />}
              </>
            )}
            {!vendoGuia && catSel && (
              <>
                <h2 className="av-titulo">{nomeCat}{catAtual ? <small className="fileira-origem"> {catAtual.count.toLocaleString("pt-BR")} canais</small> : null}</h2>
                {catPag.loading && <EsqueletoGrade quantos={12} formato="deitado" rotulo="Carregando os canais" />}
                {catPag.error && <ErrorBox error={catPag.error} onRetry={catPag.reload} />}
                <div className="av-grade-canais">
                  {canaisCat.map((c) => <CartaoCanalTv key={`${c.type}/${c.id}`} c={c} tocando={atual === `${c.type}/${c.id}`} aoTocar={tocar} />)}
                </div>
                {catAtual && canaisCat.length < catAtual.count && (
                  <div className="av-mais"><button type="button" className="av-botao" onClick={() => void carregarMaisCat()} disabled={carregandoCat}>{carregandoCat ? "Carregando…" : "Carregar mais"}</button></div>
                )}
              </>
            )}
            {!vendoGuia && !catSel && categoriasTv.map((c) => (
              <Fileira key={c.id} className="av-fileira av-fileira-tv gt-fileira" aoVerTodos={() => ir({ cat: c.id })} rotuloVerTodos="Ver todos"
                titulo={<>{c.name} <small className="fileira-origem">{c.count.toLocaleString("pt-BR")} canais</small></>}>
                {c.channels.map((ch) => <CartaoCanalTv key={`${ch.type}/${ch.id}`} c={ch} tocando={atual === `${ch.type}/${ch.id}`} aoTocar={tocar} />)}
              </Fileira>
            ))}
          </>
        )}

        {/* Busca */}
        {termoUrl && (
          <>
            <h2 className="av-titulo">Resultados para “{termoUrl}”</h2>
            {busca.loading && <EsqueletoGrade quantos={12} formato={secao === "tv" ? "deitado" : "quadrado"} rotulo="Buscando" />}
            {busca.error && <ErrorBox error={busca.error} onRetry={busca.reload} />}
            {busca.data && busca.data.merged.length === 0 && <p className="av-aviso">Nenhum {secao === "tv" ? "canal" : "estação"} com esse nome. Tente outra palavra.</p>}
            <div className={`av-grade av-grade-${secao}`}>
              {(busca.data?.merged ?? []).map((m) => <CartaoCanal key={`${m.type}/${m.id}`} m={m} secao={secao} tocando={atual === `${m.type}/${m.id}`} aoTocar={tocar} />)}
            </div>
          </>
        )}

        {/* Destaques (rádio) */}
        {!ehTv && !termoUrl && !addonSel && (
          <>
            {ouvidas.length > 0 && (
              <Fileira className={`av-fileira av-fileira-${secao}`} titulo="Ouvidas por último">
                {ouvidas.map((m) => <CartaoCanal key={`${m.type}/${m.id}`} m={m} secao={secao} tocando={atual === `${m.type}/${m.id}`} aoTocar={tocar} />)}
              </Fileira>
            )}
            {destaques.loading && !destaques.rows && <EsqueletoFileiras quantas={3} deitado rotulo="Carregando os canais" />}
            {destaques.error && <ErrorBox error={destaques.error} onRetry={destaques.reload} />}
            {fileiras.map((row) => (
              <FileiraCanais key={chaveCatalogo(row)} row={row} secao={secao} atual={atual} aoTocar={tocar}
                aoVerTodos={() => ir({ addon: row.addon.key, catalog: chaveCatalogo(row) })} />
            ))}
            {destaques.rows && fileiras.length === 0 && porAddon.size > 0 && <p className="av-aviso">As estações ainda estão carregando. Escolha uma lista nas opções acima.</p>}
          </>
        )}

        {/* Um add-on: suas listas, os gêneros e a grade */}
        {!termoUrl && addonSel && (
          <>
            {catalogs.data && !addon && <p className="av-aviso">{fontes ? "Esse add-on não está mais ativo." : "Esta lista não está mais disponível."}</p>}
            {addon && addon.catalogos.length > 1 && (
              <div className="av-pilulas av-pilulas-sub" role="group" aria-label="Listas">
                {addon.catalogos.map((c) => (
                  <button key={chaveCatalogo(c)} type="button" className={catalogo && chaveCatalogo(c) === chaveCatalogo(catalogo) ? "on" : ""}
                    onClick={() => ir({ addon: addonSel, catalog: chaveCatalogo(c) })}>{c.name.replace(/^[^\p{L}\p{N}]+/u, "")}</button>
                ))}
              </div>
            )}
            {catalogo?.supportsGenre && catalogo.genres && catalogo.genres.length > 0 && (
              <div className="pilulas vs-generos av-generos" role="group" aria-label="Gêneros">
                {!generoObrigatorio && <button type="button" className={generoEfetivo === "" ? "on" : ""} onClick={() => ir({ addon: addonSel, catalog: catalogoSel || undefined })}>Todos</button>}
                {catalogo.genres.map((g) => (
                  <button key={g} type="button" className={generoEfetivo === g ? "on" : ""} onClick={() => ir({ addon: addonSel, catalog: catalogoSel || undefined, genre: g })}>{g}</button>
                ))}
              </div>
            )}
            {pagina.loading && <EsqueletoGrade quantos={18} formato={secao === "tv" ? "deitado" : "quadrado"} rotulo="Carregando os canais" />}
            {pagina.error && <ErrorBox error={pagina.error} onRetry={pagina.reload} />}
            {pagina.data?.row.error && <p className="av-aviso">{fontes ? "Este add-on não respondeu agora. Tente outro nas pílulas acima — o Vision volta a tentar sozinho." : "Esta lista não carregou agora. Tente outra nas opções acima — o Vision volta a tentar sozinho."}</p>}
            {!pagina.loading && (
              <div className={`av-grade av-grade-${secao}`}>
                {itensGrade.map((m) => <CartaoCanal key={`${m.type}/${m.id}`} m={m} secao={secao} tocando={atual === `${m.type}/${m.id}`} aoTocar={tocar} />)}
              </div>
            )}
            {pagina.data && !pagina.data.row.error && itensGrade.length === 0 && <p className="av-aviso">Nada nesta lista agora.</p>}
            {catalogo?.supportsSkip && pagina.data?.row.hasMore && (
              <div className="av-mais"><button type="button" className="av-botao" onClick={() => void carregarMais()} disabled={carregandoMais}>{carregandoMais ? "Carregando…" : "Carregar mais"}</button></div>
            )}
          </>
        )}
      </div>
    </Tela>
  );
}
