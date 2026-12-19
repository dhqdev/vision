import { useEffect, useState } from "react";
import "./tela-app.css";

/**
 * Réplica da interface do Vision na apresentação (a mesma barra e a mesma
 * disposição das telas Início, Filmes e a ficha com as fontes dos add-ons),
 * preenchida com cartazes desenhados (public/img/capas): títulos inventados,
 * nada de marca ou obra de terceiros.
 */
type Aba = "inicio" | "filmes" | "fontes";
const ORDEM: Aba[] = ["inicio", "filmes", "fontes"];
const ROTULO: Record<Aba, string> = { inicio: "Início", filmes: "Filmes", fontes: "Fontes" };
const img = (nome: string) => `${import.meta.env.BASE_URL}img/capas/${nome}.webp`;

const CARTAZES: [string, string, string][] = [
  ["noite-fria", "Noite Fria", "2026"], ["orbita", "Órbita", "2026"], ["mare-alta", "Maré Alta", "2025"],
  ["ultimo-verao", "Último Verão", "2025"], ["vermelho", "Vermelho", "2026"], ["duna-azul", "Duna Azul", "2024"],
  ["fuga", "Fuga", "2026"], ["horizonte", "Horizonte", "2025"], ["neon", "Neon", "2026"], ["raizes", "Raízes", "2024"],
  ["ecos", "Ecos", "2025"], ["cidade-alta", "Cidade Alta", "2026"], ["ilha", "A Ilha", "2024"], ["ouro-velho", "Ouro Velho", "2025"],
  ["gelo", "Gelo", "2026"], ["a-travessia", "A Travessia", "2026"],
];

const FONTES = [
  { nome: "Add-on de fontes A", q: "4K", info: "HDR · 5.1 · 14,2 GB", cor: "#a78bfa", melhor: true },
  { nome: "Add-on de fontes B", q: "1080p", info: "WEB · 2.1 GB", cor: "#4fe3d0" },
  { nome: "Add-on de fontes C", q: "1080p", info: "x265 · 1.6 GB", cor: "#f59e0b" },
  { nome: "Add-on de fontes A", q: "720p", info: "WEB · 900 MB", cor: "#a78bfa" },
];

function Cartaz({ i, legenda = false }: { i: number; legenda?: boolean }) {
  const [arq, titulo, ano] = CARTAZES[i % CARTAZES.length];
  return (
    <div className="ta-item">
      <span className="ta-capa"><img src={img(arq)} alt="" loading="lazy" decoding="async" draggable={false} /></span>
      {legenda && <><b>{titulo}</b><small>{ano}</small></>}
    </div>
  );
}

function Barra({ aba, escolher }: { aba: Aba; escolher: (a: Aba) => void }) {
  const itens: [string, Aba | null][] = [["Início", "inicio"], ["Filmes", "filmes"], ["Séries", null], ["Minha lista", null], ["Add-ons", null], ["Ajustes", null]];
  return (
    <div className="ta-barra">
      <span className="ta-marca"><i />Vision</span>
      <nav>
        {itens.map(([t, a]) => (
          a
            ? <button key={t} type="button" tabIndex={-1} className={aba === a || (a === "filmes" && aba === "fontes") ? "on" : ""} onClick={() => escolher(a)}>{t}</button>
            : <span key={t}>{t}</span>
        ))}
      </nav>
      <span className="ta-direita"><span className="ta-busca">Buscar filmes, séries…</span><span className="ta-avatar" /><b>20:58</b></span>
    </div>
  );
}

function Inicio() {
  return (
    <div className="ta-miolo ta-inicio">
      <div className="ta-destaque">
        <img src={img("cena-travessia")} alt="" decoding="async" draggable={false} />
        <div>
          <span className="ta-chips"><i>Filme</i><i>2026</i><i>★ 8.1</i><i>Aventura</i></span>
          <strong>A Travessia</strong>
          <p>Quatro amigos cruzam o deserto atrás de um sinal que ninguém mais ouviu.</p>
          <span className="ta-botoes"><span className="ta-play">▶ Assistir</span><span className="ta-sec">+ Minha lista</span></span>
        </div>
      </div>
      <div className="ta-fila">Continuar assistindo</div>
      <div className="ta-capas">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Cartaz key={i} i={i} />)}</div>
    </div>
  );
}

function Filmes() {
  const cats: [string, string, number[]][] = [["Filmes", "Populares", [0, 1, 2, 3]], ["Séries", "Populares", [8, 11, 9, 4]], ["Filmes", "Em destaque", [12, 13, 5, 7]], ["Séries", "Em destaque", [14, 6, 10, 15]]];
  return (
    <div className="ta-miolo ta-filmes">
      <div className="ta-busca-grande">Buscar em todos os add-ons…</div>
      <div className="ta-fila">Catálogos dos add-ons</div>
      <div className="ta-categorias">
        {cats.map(([t, n, capas], i) => (
          <div key={t + n} className={`ta-categoria ${i === 0 ? "on" : ""}`}>
            <span className="ta-colagem">{capas.map((k) => <img key={k} src={img(CARTAZES[k][0])} alt="" loading="lazy" decoding="async" draggable={false} />)}</span>
            <b>{t}</b><small>{n}</small>
          </div>
        ))}
      </div>
      <div className="ta-fila">Populares</div>
      <div className="ta-capas">{[8, 1, 6, 4, 13, 11, 2, 9, 0].map((i) => <Cartaz key={i} i={i} legenda />)}</div>
    </div>
  );
}

/** A ficha com as fontes de todos os add-ons juntas, a melhor em cima. */
function Fontes() {
  const [atual, setAtual] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setAtual((a) => (a + 1) % FONTES.length), 1500);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="ta-miolo ta-aovivo">
      <div className="ta-lista">
        <div className="ta-lista-topo"><strong>Fontes</strong><span>{FONTES.length}</span></div>
        <div className="ta-secoes"><span className="on">Todas</span><span>4K</span><span>1080p</span><span>720p</span></div>
        {FONTES.map((f, i) => (
          <div key={i} className={`ta-canal ${i === atual ? "on" : ""}`}>
            <span className="ta-num">{i + 1}</span>
            <span className="ta-logo" style={{ background: `linear-gradient(140deg, ${f.cor}, ${f.cor}99)` }}>{f.q}</span>
            <div><b>{f.nome}{f.melhor ? " · melhor" : ""}</b><small>{f.info}</small><i style={{ width: `${100 - i * 18}%` }} /></div>
          </div>
        ))}
      </div>
      <div className="ta-ver">
        <div className="ta-video">
          <img src={img("cena-noite-fria")} alt="" decoding="async" draggable={false} className="on" />
          <span className="ta-vivo">▶ TOCANDO</span>
        </div>
        <div className="ta-info">
          <small>Filme · 2026</small>
          <strong>Noite Fria</strong>
          <span>{FONTES[atual].q} · {FONTES[atual].info} · legendas em português</span>
          <span className="ta-barrinha"><i style={{ width: "38%" }} /></span>
        </div>
      </div>
    </div>
  );
}

/** A tela com o app; troca sozinha e aceita clique nas abas. */
export function TelaDoApp() {
  const [aba, setAba] = useState<Aba>("inicio");
  const [parado, setParado] = useState(false);
  useEffect(() => {
    if (parado || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(() => setAba((a) => ORDEM[(ORDEM.indexOf(a) + 1) % ORDEM.length]), 6000);
    return () => window.clearTimeout(t);
  }, [aba, parado]);
  return (
    <div className="ta" onPointerEnter={() => setParado(true)} onPointerLeave={() => setParado(false)}>
      <div className="ta-tela">
        <Barra aba={aba} escolher={setAba} />
        <div className="ta-palco" key={aba}>
          {aba === "inicio" && <Inicio />}
          {aba === "filmes" && <Filmes />}
          {aba === "fontes" && <Fontes />}
        </div>
      </div>
      <div className="ta-pe" />
      <div className="ta-pontos" aria-hidden="true">
        {ORDEM.map((a) => <button key={a} type="button" tabIndex={-1} className={a === aba ? "on" : ""} onClick={() => setAba(a)}>{ROTULO[a]}</button>)}
      </div>
    </div>
  );
}
