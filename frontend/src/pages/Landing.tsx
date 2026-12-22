/**
 * Página de apresentação do Vision (a mesma do Ovion, minimalista): um herói
 * com parede de capas em movimento, o app de verdade numa tela que "se
 * levanta" ao rolar, os recursos, os aparelhos e um convite final.
 * Os cartazes são desenhos próprios com títulos inventados. Quem pede menos
 * movimento (prefers-reduced-motion) recebe tudo parado.
 */
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { API_BASE } from "../api";
import { MarcaVision } from "../components/Marca";
import { Aurora, Contador, Esteira, Revelar, TextoBrilhante } from "../landing/Efeitos";
import { TelaDoApp } from "../landing/TelaDoApp";
import { navigate, withQuery } from "../router";
import "../landing/landing.css";
import "../landing/landing-min.css";
import "../landing/landing-vs.css";

const RECURSOS = [
  { titulo: "Todos os add-ons juntos", texto: "Catálogos, fontes e legendas de vários add-ons numa tela só, com a melhor fonte em cima." },
  { titulo: "Continue de onde parou", texto: "Começou no computador? Termine no celular, no mesmo minuto e no mesmo episódio." },
  { titulo: "Uma busca para tudo", texto: "Procure em todos os add-ons instalados ao mesmo tempo, digitando só parte do nome." },
  { titulo: "Legendas do seu jeito", texto: "Escolha o idioma, o tamanho e o atraso. As legendas vêm de todos os add-ons." },
  { titulo: "Fala com a gente", texto: "Mensagens com o suporte dentro do app: texto, foto, vídeo e áudio." },
  { titulo: "Leve de verdade", texto: "Abre num instante no navegador e vira app na tela inicial, sem loja." },
];

const APARELHOS = ["notebook", "computador", "tablet", "iPad", "celular", "iPhone", "Android", "Mac"];

const PECAS = ["Catálogos", "Filmes", "Séries", "Animes", "Canais", "Fontes de vídeo", "Legendas", "Trailers", "Episódios", "Metadados"];
const PECAS_B = ["Busca unificada", "Continuar assistindo", "Minha lista", "Próximo episódio", "Qualidade preferida", "Áudio e idiomas", "Conversão no servidor", "Suporte no app"];

const CAPAS = [
  "noite-fria", "a-travessia", "ultimo-verao", "horizonte", "ecos", "raizes", "mare-alta", "vermelho",
  "orbita", "neon", "gelo", "cidade-alta", "duna-azul", "fuga", "ouro-velho", "ilha",
];

function semMovimento(): boolean {
  try { return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

const entrar = () => navigate("/login");
const cadastrar = () => navigate(withQuery("/login", { conta: "criar" }));

/** Rola até uma seção sem mexer no endereço (o app usa o # para as rotas). */
function irPara(e: MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: semMovimento() ? "auto" : "smooth", block: "start" });
}

function Marca() {
  return (
    <a href="#/" className="marca" aria-label="Vision, página inicial" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
      <MarcaVision tamanho={34} />
      <span>Vision</span>
    </a>
  );
}

function Cabecalho() {
  const [rolou, setRolou] = useState(false);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    const f = () => setRolou(window.scrollY > 24);
    f();
    window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);
  const ancora = (id: string, rotulo: string) => (
    <a href={`#${id}`} onClick={(e) => { setAberto(false); irPara(e, id); }}>{rotulo}</a>
  );
  return (
    <header className={`cab ${rolou ? "rolou" : ""} ${aberto ? "aberto" : ""}`}>
      <div className="cab-miolo">
        <Marca />
        <nav className="cab-nav" aria-label="Principal">
          {ancora("vitrine", "Por dentro")}
          {ancora("recursos", "Recursos")}
          {ancora("aparelhos", "Aparelhos")}
          <a href="#/login" className="cab-nav-app cab-nav-entrar" onClick={(e) => { e.preventDefault(); setAberto(false); entrar(); }}>Entrar</a>
          <a href="#/login?conta=criar" className="cab-nav-app" onClick={(e) => { e.preventDefault(); setAberto(false); cadastrar(); }}>Criar conta</a>
        </nav>
        <div className="cab-ctas">
          <button type="button" className="botao botao-vidro cab-cta" onClick={entrar}>Entrar</button>
          <button type="button" className="botao botao-principal cab-cta" onClick={cadastrar}>Criar conta</button>
        </div>
        <button type="button" className="cab-menu" aria-label="Menu" aria-expanded={aberto} onClick={() => setAberto(!aberto)}><i /><i /><i /></button>
      </div>
    </header>
  );
}

function Rodape() {
  return (
    <footer className="rodape">
      <div className="miolo rodape-grade">
        <div>
          <Marca />
          <p className="rodape-selo">Feito no Brasil</p>
        </div>
        <div>
          <h4>Conta</h4>
          <a href="#/login" onClick={(e) => { e.preventDefault(); entrar(); }}>Entrar</a>
          <a href="#/login?conta=criar" onClick={(e) => { e.preventDefault(); cadastrar(); }}>Criar conta</a>
        </div>
        <div>
          <h4>Projeto</h4>
          <a href="#recursos" onClick={(e) => irPara(e, "recursos")}>Recursos</a>
          <a href="/instalar">Vision na TV</a>
          <a href={API_BASE + "/api/docs"} target="_blank" rel="noreferrer">Documentação da API</a>
        </div>
      </div>
      <div className="miolo rodape-fim">
        <span>© {new Date().getFullYear()} Vision. Todos os direitos reservados.</span>
        <span>O Vision funciona com add-ons compatíveis com o Stremio. O conteúdo vem dos add-ons que cada pessoa instala.</span>
      </div>
    </footer>
  );
}

function Capa({ i }: { i: number }) {
  return (
    <span className="lm-capa">
      <img src={`${import.meta.env.BASE_URL}img/capas/${CAPAS[i % CAPAS.length]}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
    </span>
  );
}

/** Parede de capas que corre em colunas, para cima e para baixo. */
function ParedeDeCapas() {
  const colunas = 7;
  return (
    <div className="lm-parede" aria-hidden="true">
      <div className="lm-parede-plano">
        {Array.from({ length: colunas }, (_, c) => {
          const capas = Array.from({ length: 6 }, (_, k) => (c * 5 + k * 3) % CAPAS.length);
          return (
            <div key={c} className={`lm-coluna ${c % 2 ? "sobe" : "desce"}`} style={{ animationDuration: `${46 + (c % 3) * 9}s` }}>
              {[...capas, ...capas].map((i, k) => <Capa key={k} i={i} />)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Progresso (0 a 1) do elemento passando pela tela, para efeitos ao rolar. */
function useProgressoAoRolar<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (semMovimento()) { el.style.setProperty("--p", "1"); return; }
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      const r = el.getBoundingClientRect();
      const h = window.innerHeight || 1;
      const p = Math.min(1, Math.max(0, (h - r.top) / (h * 0.85)));
      el.style.setProperty("--p", p.toFixed(3));
    };
    const pedir = () => { if (!quadro) quadro = requestAnimationFrame(medir); };
    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir);
    return () => {
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", pedir);
      cancelAnimationFrame(quadro);
    };
  }, []);
  return ref;
}

/** Palavra que troca sozinha, de baixo para cima. */
function PalavraGiratoria({ palavras }: { palavras: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (semMovimento()) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % palavras.length), 1900);
    return () => window.clearInterval(t);
  }, [palavras.length]);
  return (
    <span className="lm-giro" aria-live="off">
      <span key={i} className="lm-giro-palavra">{palavras[i]}</span>
    </span>
  );
}

const Peca = ({ nome }: { nome: string }) => <span className="lm-servico" style={{ "--cor": "#a78bfa" } as CSSProperties}>{nome}</span>;

export default function Landing() {
  const vitrine = useProgressoAoRolar<HTMLElement>();
  const holofote = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch") return;
    const li = (e.target as HTMLElement).closest("li");
    if (!li) return;
    const r = li.getBoundingClientRect();
    li.style.setProperty("--hx", `${e.clientX - r.left}px`);
    li.style.setProperty("--hy", `${e.clientY - r.top}px`);
  };

  useEffect(() => {
    const antes = document.title;
    document.title = "Vision — filmes e séries dos seus add-ons, em qualquer tela";
    return () => { document.title = antes; };
  }, []);

  return (
    <div className="landing lm">
      <Cabecalho />
      <main>
        <section className="lm-heroi">
          <ParedeDeCapas />
          <div className="lm-heroi-miolo">
            <span className="lm-etiqueta lm-entra" style={{ animationDelay: "0.05s" }}><i aria-hidden="true" /><TextoBrilhante>Filmes e séries dos seus add-ons</TextoBrilhante></span>
            <h1 className="lm-h1">
              <span className="lm-entra" style={{ animationDelay: "0.15s" }}>Tudo o que você assiste.</span>
              <span className="lm-entra lm-h1-fraco" style={{ animationDelay: "0.3s" }}>Em qualquer tela.</span>
            </h1>
            <p className="lm-entra lm-sub" style={{ animationDelay: "0.45s" }}>Instale os seus add-ons e assista com capas, fichas, legendas e o Continuar assistindo. Comece no computador e termine no celular.</p>
            <div className="lm-acoes lm-entra" style={{ animationDelay: "0.6s" }}>
              <button type="button" className="lm-botao lm-botao-claro" onClick={cadastrar}>Criar conta</button>
              <button type="button" className="lm-botao lm-botao-linha" onClick={entrar}>Entrar</button>
            </div>
            <a href="#vitrine" className="lm-baixar lm-entra" style={{ animationDelay: "0.75s" }} onClick={(e) => irPara(e, "vitrine")}>Ver o app por dentro <span aria-hidden="true">→</span></a>
          </div>
          <a href="#vitrine" className="lm-rolar" aria-label="Ver mais" onClick={(e) => irPara(e, "vitrine")}><span /></a>
        </section>

        <section className="lm-servicos" aria-labelledby="lm-pecas-titulo">
          <div className="lm-servicos-texto">
            <Revelar><p className="lm-rotulo"><TextoBrilhante>Add-ons</TextoBrilhante></p></Revelar>
            <Revelar atraso={80}><h2 className="lm-titulo" id="lm-pecas-titulo">Você escolhe as peças.<br /><span>O Vision junta tudo.</span></h2></Revelar>
            <Revelar atraso={140}><p className="lm-sub">Catálogos, fontes e legendas vêm dos add-ons que você instala. O Vision consulta todos ao mesmo tempo e organiza numa tela só.</p></Revelar>
          </div>
          <Revelar atraso={180} className="lm-servicos-faixas">
            <Esteira rotulo="O que os add-ons trazem" segundos={38} itens={PECAS.map((n) => <Peca key={n} nome={n} />)} />
            <Esteira segundos={46} sentido="direita" itens={PECAS_B.map((n) => <Peca key={n} nome={n} />)} />
          </Revelar>
          <p className="lm-servicos-nota">O Vision não oferece catálogo próprio: o conteúdo vem dos add-ons que cada pessoa instala, e cada um responde pelo que oferece.</p>
        </section>

        <section className="lm-numeros" aria-label="O Vision em números">
          <ul>
            <Revelar como="li"><b><Contador ate={1} /></b><span>busca em todos os add-ons</span></Revelar>
            <Revelar como="li" atraso={90}><b><Contador ate={APARELHOS.length} /></b><span>tipos de aparelho</span></Revelar>
            <Revelar como="li" atraso={180}><b><Contador ate={3} /></b><span>formatos de tela: celular, tablet e notebook</span></Revelar>
            <Revelar como="li" atraso={270}><b><Contador ate={0} /></b><span>anúncios</span></Revelar>
          </ul>
        </section>

        <section className="lm-vitrine" id="vitrine" ref={vitrine} aria-label="O app por dentro">
          <div className="lm-vitrine-texto">
            <Revelar><p className="lm-rotulo">Por dentro</p></Revelar>
            <Revelar atraso={80}><h2 className="lm-titulo">Feito para a tela grande.<br /><span>Pronto para o bolso.</span></h2></Revelar>
          </div>
          <div className="lm-vitrine-palco">
            <div className="lm-vitrine-tv"><TelaDoApp /></div>
          </div>
        </section>

        <section className="lm-secao" id="recursos" aria-labelledby="lm-recursos-titulo">
          <Revelar><p className="lm-rotulo">Recursos</p></Revelar>
          <Revelar atraso={80}><h2 className="lm-titulo" id="lm-recursos-titulo">Sem complicação.<br /><span>Só o que importa.</span></h2></Revelar>
          <ol className="lm-recursos" onPointerMove={holofote}>
            {RECURSOS.map((r, i) => (
              <Revelar key={r.titulo} como="li" atraso={(i % 3) * 90}>
                <span className="lm-num">{String(i + 1).padStart(2, "0")}</span>
                <h3>{r.titulo}</h3>
                <p>{r.texto}</p>
              </Revelar>
            ))}
          </ol>
        </section>

        <section className="lm-secao lm-aparelhos" id="aparelhos" aria-label="Aparelhos">
          <Revelar>
            <h2 className="lm-gigante">
              <span className="lm-gigante-fixo">Funciona no seu</span>
              <PalavraGiratoria palavras={APARELHOS} />
            </h2>
          </Revelar>
          <Revelar atraso={120}>
            <ul className="lm-lista-aparelhos">{APARELHOS.map((a) => <li key={a}>{a}</li>)}</ul>
          </Revelar>
        </section>

        <section className="lm-final">
          <Aurora />
          <Revelar>
            <h2 className="lm-gigante">Pronto para<br /><span>dar o play?</span></h2>
            <p className="lm-sub">Crie sua conta em menos de um minuto.</p>
            <div className="lm-acoes">
              <button type="button" className="lm-botao lm-botao-claro" onClick={cadastrar}>Criar conta</button>
              <button type="button" className="lm-botao lm-botao-linha" onClick={entrar}>Já tenho conta</button>
            </div>
          </Revelar>
        </section>
      </main>
      <Rodape />
    </div>
  );
}
