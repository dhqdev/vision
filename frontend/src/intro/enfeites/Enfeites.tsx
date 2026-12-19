/**
 * Os enfeites da época em volta da palavra: varal no alto, pendentes nos
 * lados, desenhos nos cantos de baixo, partículas e extras. As posições saem
 * do tamanho da tela e do aparelho (celular em pé, deitado, tablet, TV) e
 * fogem da área onde o Mochi pula. Tudo anima só transform/opacity em CSS.
 */
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Epoca } from '../epocas';
import { MOMENTO_DO_PINGO } from '../roteiro';
import { TEMAS, type Tema, type TipoPendente, type TipoVaral } from './temas';
import {
  Aranha, Balao, Bandeirinha, Bola, Brilho, Coracao, Estrela, Flamula, Flor, Globo, Grama, Lampada, Lanterna, Lua,
  Mascara, Morcego, Orbita, Ovo, Serpentina, Teia,
} from './arte';
import { AviaoDePapel, BalaoJunino, Borboleta, Bruxa, Carta, Cidade, ConfeteNoChao, Fantasma, Floco, MonteDeNeve, Pipa, Treno } from './mais';
import './enfeites.css';

export type Aparelho = 'celular' | 'tablet' | 'computador' | 'tv';

/** Área da cena (em px da tela) que os enfeites não podem cobrir. */
export type Area = { esq: number; dir: number; topo: number; base: number };

/** Gerador de números "aleatórios" que se repetem (mesma tela, mesmo enfeite). */
function sorteio(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function ItemDoVaral({ tipo, cor, i }: { tipo: TipoVaral; cor: string; i: number }) {
  switch (tipo) {
    case 'lampadas': return <Lampada cor={cor} />;
    case 'bandeirinhas': return <Bandeirinha cor={cor} padrao={i % 4} />;
    case 'flamulas': return <Flamula cor={cor} />;
    case 'coracoes': return <Coracao cor={cor} />;
    case 'estrelas': return <Estrela cor={cor} />;
    case 'flores': return <Flor cor={cor} />;
  }
}

function ItemPendente({ tipo, cor, i }: { tipo: TipoPendente; cor: string; i: number }) {
  switch (tipo) {
    case 'bolas': return <Bola cor={cor} enfeite={i % 4} />;
    case 'estrelas': return <Estrela cor={cor} />;
    case 'globo': return <Globo />;
    case 'mascaras': return <Mascara cor={cor} />;
    case 'lanternas': return <Lanterna cor={cor} />;
    case 'morcegos': return <Morcego />;
    case 'aranhas': return <Aranha />;
    case 'ovos': return <Ovo cor={cor} enfeite={i % 3} />;
    case 'coracoes': return <Coracao cor={cor} />;
    case 'serpentinas': return <Serpentina cor={cor} />;
    case 'flores': return <Flor cor={cor} />;
  }
}

/** Proporção (altura/largura) de cada item, para o tamanho na tela. */
const PROPORCAO: Record<string, number> = {
  lampadas: 40 / 24, bandeirinhas: 40 / 30, flamulas: 38 / 30, coracoes: 30 / 32, estrelas: 1, flores: 1,
  bolas: 74 / 60, globo: 70 / 64, mascaras: 70 / 90, lanternas: 72 / 50, morcegos: 46 / 90, aranhas: 34 / 40, ovos: 52 / 40, serpentinas: 4,
};

type Props = { epoca: Epoca; largura: number; altura: number; aparelho: Aparelho; cena: Area; parado?: boolean };

export function Enfeites({ epoca, largura: w, altura: h, aparelho, cena, parado }: Props) {
  const tema: Tema = TEMAS[epoca];
  const emPe = h > w * 1.05;
  // Unidade de tamanho: um enfeite médio. Na TV e no computador vem da altura; no celular em pé, da largura.
  const u = aparelho === 'tv' ? h * 0.07 : emPe ? Math.min(w * 0.11, h * 0.06) : Math.min(h * 0.075, w * 0.06);
  const pouco = aparelho === 'tv' || aparelho === 'celular';

  const conteudo = useMemo(() => {
    const r = sorteio(w * 7 + h * 13 + epoca.length * 101);
    const pecas: ReactNode[] = [];

    /* ── varal: fio em curva de lado a lado, com os itens pendurados ── */
    if (tema.varal) {
      const fileiras = tema.varal.fileiras ?? 1;
      for (let f = 0; f < fileiras; f++) {
        const y0 = (f === 0 ? -0.2 : 0.35) * u;
        const flecha = Math.min(emPe ? h * 0.05 : h * 0.09, cena.topo * 0.5) * (f === 0 ? 1 : 0.75);
        const larguraItem = u * (tema.varal.tipo === 'lampadas' ? 0.5 : 0.62);
        const passo = larguraItem * (tema.varal.tipo === 'lampadas' ? 2.1 : 1.25);
        const n = Math.max(6, Math.floor(w / passo));
        const yDe = (x: number) => y0 + flecha * (1 - ((2 * x) / w - 1) ** 2);
        const d = Array.from({ length: 25 }, (_, k) => { const x = (k / 24) * w; return `${k ? 'L' : 'M'}${x.toFixed(1)} ${yDe(x).toFixed(1)}`; }).join(' ');
        pecas.push(
          <svg key={`fio${f}`} className="en-fio" width={w} height={flecha + y0 + 10} viewBox={`0 0 ${w} ${flecha + y0 + 10}`}>
            <path d={d} />
          </svg>,
        );
        for (let k = 0; k < n; k++) {
          const x = ((k + (f ? 0 : 0.5)) / n) * w;
          const ang = (Math.atan((-flecha * 4 * ((2 * x) / w - 1)) / w) * 180) / Math.PI;
          const cor = tema.varal.cores[(k + f * 2) % tema.varal.cores.length];
          const alto = larguraItem * (PROPORCAO[tema.varal.tipo] ?? 1);
          const lampada = tema.varal.tipo === 'lampadas';
          pecas.push(
            <div key={`v${f}-${k}`} className={`en-varal ${lampada ? 'en-varal-luz' : ''}`}
              style={{ left: x - larguraItem / 2, top: yDe(x) - (lampada ? 1 : 2), width: larguraItem, height: alto, animationDelay: `${0.05 + (k / n) * 0.5 + f * 0.12}s` }}>
              <div className="en-varal-balanco" style={{ '--ang': `${(-ang * 0.6).toFixed(1)}deg`, '--atraso': `${(-r() * 3).toFixed(2)}s` } as CSSProperties}>
                {lampada && <i className="en-halo" style={{ background: `radial-gradient(closest-side, ${corDoHalo(cor)}, transparent)`, animationDelay: `${(-r() * 2.4).toFixed(2)}s` }} />}
                <ItemDoVaral tipo={tema.varal.tipo} cor={cor} i={k} />
              </div>
            </div>,
          );
        }
      }
    }

    /* ── pendentes: nos lados (no computador e na TV) ou no alto (celular em pé) ── */
    if (tema.pendentes) {
      const margem = Math.max(0, cena.esq - u * 0.3);
      const nosLados = margem > u * 1.4 && !emPe;
      const porLado = nosLados ? (aparelho === 'tv' ? 3 : margem > u * 3.2 ? 3 : 2) : 0;
      const noAlto = nosLados ? 0 : emPe ? 4 : 3;
      const lugares: { x: number; maxY: number }[] = [];
      for (let k = 0; k < porLado; k++) {
        const fx = (k + 0.5) / porLado;
        lugares.push({ x: fx * margem, maxY: h * (0.34 + 0.22 * r()) });
        lugares.push({ x: w - fx * margem, maxY: h * (0.34 + 0.22 * r()) });
      }
      for (let k = 0; k < noAlto; k++) {
        const fx = (k + 0.5) / noAlto;
        lugares.push({ x: fx * w, maxY: Math.max(u * 2.2, cena.topo - u * 0.4) * (0.55 + 0.45 * ((k % 2) ? 0.6 : 1)) });
      }
      lugares.forEach((l, k) => {
        const tipo = tema.pendentes!.mistura && k % 3 === 2 ? tema.pendentes!.mistura : tema.pendentes!.tipo;
        const cor = tema.pendentes!.cores[k % tema.pendentes!.cores.length];
        const tam = u * (tipo === 'serpentinas' ? 0.45 : tipo === 'mascaras' || tipo === 'morcegos' ? 1.25 : tipo === 'globo' ? 1.1 : 0.95) * (0.85 + r() * 0.3);
        const alto = tam * (PROPORCAO[tipo] ?? 1);
        const fio = Math.max(u * 0.6, l.maxY - alto);
        pecas.push(
          <div key={`p${k}`} className="en-pendente" style={{ left: l.x - tam / 2, top: 0, width: tam, height: fio + alto, '--sobe': `${-(fio + alto + 20)}px`, animationDelay: `${0.1 + k * 0.08}s` } as CSSProperties}>
            <div className="en-pendente-balanco" style={{ '--atraso': `${(-r() * 4).toFixed(2)}s`, '--amplitude': `${(2 + r() * 3).toFixed(1)}deg` } as CSSProperties}>
              <i className="en-pendente-fio" style={{ height: fio }} />
              <div className="en-pendente-item" style={{ top: fio, height: alto }}>
                <ItemPendente tipo={tipo} cor={cor} i={k} />
              </div>
            </div>
          </div>,
        );
      });
    }

    /* ── balões subindo dos lados ── */
    if (tema.baloes) {
      const n = pouco ? 6 : 10;
      for (let k = 0; k < n; k++) {
        const ladoEsq = k % 2 === 0;
        const faixa = emPe ? w * 0.5 : Math.max(cena.esq, w * 0.14);
        const x = ladoEsq ? r() * faixa * 0.85 : w - r() * faixa * 0.85;
        const tam = u * (0.9 + r() * 0.6);
        pecas.push(
          <div key={`b${k}`} className="en-balao" style={{ left: x - tam / 2, width: tam, height: tam * 1.32, animationDuration: `${7 + r() * 5}s`, animationDelay: `${-r() * 10}s` }}>
            <Balao cor={tema.baloes.cores[k % tema.baloes.cores.length]} coracao={tema.baloes.coracao} />
          </div>,
        );
      }
    }

    /* ── o chão ── */
    if (tema.chaoDe) {
      const ch = tema.chaoDe;
      if (ch === 'neve') {
        const alto = Math.round(emPe ? h * 0.075 : h * 0.12);
        pecas.push(<div key="chao" className="en-chao" style={{ height: alto }}><MonteDeNeve largura={Math.round(w)} altura={alto} /></div>);
      } else if (ch === 'cidade') {
        const alto = Math.round(emPe ? h * 0.13 : h * 0.22);
        pecas.push(<div key="chao" className="en-chao en-chao-cidade" style={{ height: alto }}><Cidade largura={Math.round(w)} altura={alto} /></div>);
      } else if (ch === 'confete') {
        const alto = Math.round(h * 0.07);
        pecas.push(<div key="chao" className="en-chao" style={{ height: alto }}><ConfeteNoChao largura={Math.round(w)} altura={alto} cores={tema.particulas?.cores ?? ['#ec4899', '#facc15', '#2dd4bf', '#a855f7', '#f97316', '#22c55e']} /></div>);
      } else if (ch === 'nevoa') {
        for (let k = 0; k < 3; k++) {
          pecas.push(<div key={`nv${k}`} className="en-nevoa" style={{ left: w * (k * 0.35 - 0.2), width: w * 0.75, height: h * (0.2 + k * 0.04), animationDuration: `${5 + k * 1.5}s`, animationDelay: `${-k * 1.7}s` }} />);
        }
      } else if (ch === 'jardim') {
        const alto = u * 0.7;
        pecas.push(<div key="grama" className="en-grama" style={{ height: alto }}><Grama largura={Math.round(w / 2)} /></div>);
        const n = pouco ? 7 : 12;
        const paleta = ['rosa', 'vermelho', 'lilas', 'pessego'];
        for (let k = 0; k < n; k++) {
          const tam = u * (0.35 + r() * 0.2);
          pecas.push(<div key={`fl${k}`} className="en-flor-chao" style={{ left: ((k + 0.2 + r() * 0.6) / n) * w - tam / 2, bottom: alto * (0.2 + r() * 0.5), width: tam, height: tam, animationDelay: `${0.2 + r() * 0.6}s` }}><Flor cor={paleta[k % paleta.length]} /></div>);
        }
      }
    }

    /* ── cantos de baixo ── */
    if (tema.cantos) {
      const tam = emPe ? Math.min(w * 0.42, (h - cena.base) * 0.95) : Math.min(h * (aparelho === 'tv' ? 0.3 : 0.34), Math.max(cena.esq * 1.15, w * 0.16));
      tema.cantos.forEach((desenho, k) => {
        pecas.push(
          <div key={`c${k}`} className={`en-canto en-canto-${k ? 'dir' : 'esq'}`} style={{ width: tam, height: tam }}>{desenho}</div>,
        );
      });
      if (tema.grama) pecas.push(<div key="grama" className="en-grama" style={{ height: u * 0.7 }}><Grama largura={Math.round(w / 2)} /></div>);
    }

    /* ── extras ── */
    if (tema.lua) {
      const tam = emPe ? w * 0.42 : h * 0.4;
      pecas.push(<div key="lua" className="en-lua" style={{ width: tam, height: tam, right: emPe ? -tam * 0.1 : w * 0.04, top: emPe ? u * 1.2 : h * 0.02 }}><Lua /></div>);
    }
    if (tema.teias) {
      const tam = u * 2.6;
      pecas.push(<div key="t1" className="en-teia" style={{ width: tam, height: tam }}><Teia /></div>);
      pecas.push(<div key="t2" className="en-teia en-teia-dir" style={{ width: tam, height: tam }}><Teia /></div>);
    }
    if (tema.morcegosVoando) {
      for (let k = 0; k < (pouco ? 2 : 3); k++) {
        const tam = u * (0.9 + r() * 0.5);
        pecas.push(
          <div key={`mv${k}`} className="en-voa" style={{ top: h * (0.08 + r() * 0.22), width: tam, height: tam * 0.5, animationDuration: `${5 + r() * 3}s`, animationDelay: `${0.4 + k * 1.3}s` }}>
            <div className="en-voa-asas"><Morcego /></div>
          </div>,
        );
      }
    }
    if (tema.orbitas) {
      const tam = Math.max(w, h) * 0.55;
      pecas.push(<div key="o1" className="en-orbita" style={{ width: tam, height: tam, left: -tam * 0.45, bottom: -tam * 0.5 }}><Orbita /></div>);
      pecas.push(<div key="o2" className="en-orbita en-orbita-2" style={{ width: tam * 0.8, height: tam * 0.8, right: -tam * 0.35, top: -tam * 0.38 }}><Orbita raio={140} cor="#c4b5fd" /></div>);
    }
    /* ── estrelinhas paradas e luzes desfocadas (fora da área da palavra) ── */
    const foraDaCena = (folga: number): [number, number] => {
      let x = 0, y = 0;
      for (let tentativa = 0; tentativa < 8; tentativa++) {
        x = r() * w;
        y = r() * h;
        if (x < cena.esq - folga || x > cena.dir + folga || y < cena.topo - folga || y > cena.base + folga) break;
      }
      return [x, y];
    };
    if (tema.bokeh) {
      for (let k = 0; k < (pouco ? 5 : 8); k++) {
        const tam = Math.max(w, h) * (0.08 + r() * 0.12);
        const [x, y] = [r() * w, r() * h];
        pecas.push(
          <div key={`bk${k}`} className="en-bokeh" style={{ left: x - tam / 2, top: y - tam / 2, width: tam, height: tam, '--cor': tema.bokeh[k % tema.bokeh.length], animationDuration: `${8 + r() * 6}s`, animationDelay: `${-r() * 10}s` } as CSSProperties} />,
        );
      }
    }
    if (tema.estrelas) {
      for (let k = 0; k < (pouco ? 14 : 24); k++) {
        const tam = u * (0.14 + r() * 0.24);
        const [x, y] = foraDaCena(u * 0.4);
        pecas.push(
          <div key={`e${k}`} className="en-estrela-fixa" style={{ left: x - tam / 2, top: y - tam / 2, width: tam, height: tam, animationDuration: `${1.8 + r() * 2.4}s`, animationDelay: `${-r() * 3}s` }}>
            <Brilho cor={tema.estrelas[k % tema.estrelas.length]} />
          </div>,
        );
      }
    }
    if (tema.fogos) {
      const centros = emPe
        ? [[0.25, 0.14], [0.75, 0.2], [0.5, 0.08]]
        : [[Math.max(0.1, cena.esq / w / 2), 0.22], [1 - Math.max(0.1, cena.esq / w / 2), 0.18], [0.5, 0.1]];
      const cores = ['#f4c542', '#fff3b0', '#c4b5fd', '#f9a8d4', '#7dd3fc'];
      centros.forEach(([fx, fy], k) => {
        const raio = u * (emPe ? 1.4 : 1.9);
        const faiscas = pouco ? 12 : 18;
        // O foguete sobe e estoura no centro do fogo.
        if (tema.passantes?.includes('foguetes')) {
          pecas.push(<div key={`fg${k}`} className="en-foguete" style={{ left: fx * w - 1.5, top: fy * h, height: h - fy * h, animationDelay: `${0.5 + k * 0.9 - 0.55}s` }} />);
        }
        pecas.push(
          <div key={`f${k}`} className="en-fogo" style={{ left: fx * w, top: fy * h, '--raio': `${raio}px`, animationDelay: `${0.5 + k * 0.9}s` } as CSSProperties}>
            {Array.from({ length: faiscas }, (_, i) => (
              <i key={i} style={{ '--a': `${(360 / faiscas) * i}deg`, background: cores[(i + k) % cores.length], animationDelay: `${0.5 + k * 0.9}s` } as CSSProperties} />
            ))}
          </div>,
        );
      });
    }

    /* ── o que passa pela tela ── */
    const passa = new Set(tema.passantes ?? []);
    /** Faixa de altura livre no alto (abaixo do varal), para o que cruza a tela. */
    const ceu = emPe ? Math.max(u * 1.6, cena.topo * 0.5) : Math.max(h * 0.17, u * 1.7);
    if (passa.has('treno')) {
      const larg = u * (emPe ? 2.6 : 3.4);
      pecas.push(
        <div key="treno" className="en-cruza en-cruza-dir" style={{ top: ceu, width: larg, height: larg * 0.3, '--de': `${-larg * 1.1}px`, '--ate': `${w + larg * 0.2}px`, animationDuration: '3.6s', animationDelay: '0.05s' } as CSSProperties}>
          <div className="en-arco">
            <Treno />
            {Array.from({ length: 6 }, (_, k) => (
              <i key={k} className="en-rastro" style={{ left: -k * larg * 0.07, top: larg * (0.17 + (k % 2) * 0.06), width: u * 0.16, height: u * 0.16, animationDelay: `${k * 0.12}s` }}><Brilho cor="#fff3b0" /></i>
            ))}
          </div>
        </div>,
      );
    }
    if (passa.has('bruxa')) {
      // Atravessa da esquerda para a direita e passa na frente da lua perto do fim.
      const larg = u * (emPe ? 1.9 : 2.4);
      const luaTam = emPe ? w * 0.42 : h * 0.4;
      const luaY = (emPe ? u * 1.2 : h * 0.02) + luaTam * 0.45;
      pecas.push(
        <div key="bruxa" className="en-cruza en-vira" style={{ top: luaY - larg * 0.3, width: larg, height: larg * 0.53, '--de': `${-larg}px`, '--ate': `${w + 20}px`, animationDuration: '3.8s', animationDelay: '0s' } as CSSProperties}>
          <div className="en-arco"><Bruxa /></div>
        </div>,
      );
    }
    if (passa.has('fantasmas')) {
      const lugares = emPe
        ? [[w * 0.14, cena.topo - u * 1.5], [w * 0.86, cena.topo - u * 2.2]]
        : [[cena.esq * 0.42, h * 0.5], [w - cena.esq * 0.42, h * 0.44]];
      lugares.forEach(([x, y], k) => {
        const tam = u * (emPe ? 1.1 : 1.5);
        pecas.push(<div key={`fa${k}`} className="en-fantasma" style={{ left: x - tam / 2, top: y - tam / 2, width: tam, height: tam * 1.2, animationDelay: `${0.3 + k * 0.5}s, ${-k * 1.1}s` }}><Fantasma /></div>);
      });
    }
    if (passa.has('borboletas')) {
      const cores = [['#f9a8d4', '#c084fc'], ['#fde68a', '#fb923c'], ['#93c5fd', '#a78bfa']];
      for (let k = 0; k < 3; k++) {
        const tam = u * (0.55 + r() * 0.25);
        const y = emPe ? cena.topo - u * (0.6 + k * 0.7) : h * (0.18 + k * 0.17);
        const vaiDir = k % 2 === 0;
        pecas.push(
          <div key={`bo${k}`} className={`en-cruza ${vaiDir ? 'en-cruza-dir' : 'en-cruza-esq'}`} style={{ top: y, width: tam, height: tam * 0.83, '--de': vaiDir ? `${-tam}px` : `${w}px`, '--ate': vaiDir ? `${w}px` : `${-tam}px`, animationDuration: `${3.3 + r() * 1.2}s`, animationDelay: `${k * 0.25}s` } as CSSProperties}>
            <div className="en-ondula" style={{ animationDelay: `${-r()}s` }}><div className="en-bate" style={{ animationDelay: `${-r() * 0.3}s` }}><Borboleta cores={cores[k]} /></div></div>
          </div>,
        );
      }
    }
    if (passa.has('pipa')) {
      const tam = u * (emPe ? 1.1 : 1.4);
      pecas.push(<div key="pipa" className="en-pipa" style={{ left: emPe ? w * 0.08 : Math.max(w * 0.04, cena.esq * 0.25), top: ceu * 0.9, width: tam, height: tam * 2.5 }}><Pipa /></div>);
    }
    if (passa.has('aviao')) {
      const tam = u * (emPe ? 0.8 : 1);
      pecas.push(
        <div key="aviao" className="en-cruza en-cruza-dir" style={{ top: ceu + u * 0.5, width: tam, height: tam * 0.5, '--de': `${-tam}px`, '--ate': `${w + tam}px`, animationDuration: '3.2s', animationDelay: '0.3s' } as CSSProperties}>
          <div className="en-ondula"><AviaoDePapel /></div>
        </div>,
      );
    }
    if (passa.has('balao-junino')) {
      // Sobem dos lados, por cima dos desenhos dos cantos.
      [[0.1, 0], [0.9, 0.35], [0.24, 0.9], [0.78, 1.3]].forEach(([fx, atraso], k) => {
        const tam = u * (emPe ? 0.75 : 0.95) * (k < 2 ? 1 : 0.75);
        const x = emPe ? fx * w : fx < 0.5 ? Math.min(fx * w, cena.esq * (0.3 + k * 0.15)) : Math.max(fx * w, w - cena.esq * (0.3 + k * 0.12));
        pecas.push(<div key={`bj${k}`} className="en-balao-junino" style={{ left: x - tam / 2, top: h * 0.62, width: tam, height: tam * 1.52, animationDelay: `${atraso}s` }}><BalaoJunino /></div>);
      });
    }
    if (passa.has('cartas')) {
      for (let k = 0; k < 3; k++) {
        const tam = u * (0.6 + r() * 0.2);
        const y = emPe ? cena.topo - u * (0.7 + k * 0.8) : h * (0.2 + k * 0.16);
        pecas.push(
          <div key={`ca${k}`} className="en-cruza en-cruza-dir" style={{ top: y, width: tam, height: tam * 0.7, '--de': `${-tam}px`, '--ate': `${w}px`, animationDuration: `${3 + k * 0.5}s`, animationDelay: `${k * 0.35}s` } as CSSProperties}>
            <div className="en-ondula"><div className="en-gira-leve"><Carta /></div></div>
          </div>,
        );
      }
    }
    if (passa.has('estrela-cadente')) {
      pecas.push(<div key="cad" className="en-cadente" style={{ left: w * 0.78, top: h * 0.08, width: u * 2.6 }} />);
    }
    if (passa.has('canhao-confete')) {
      const cores = tema.particulas?.cores ?? ['#ec4899', '#facc15', '#2dd4bf', '#a855f7', '#f97316', '#22c55e', '#60a5fa'];
      const n = pouco ? 16 : 26;
      [0, 1].forEach((lado) => {
        for (let k = 0; k < n; k++) {
          const ang = (lado ? 180 - (55 + r() * 30) : 55 + r() * 30) * (Math.PI / 180);
          const dist = h * (0.45 + r() * 0.4);
          const tam = u * (0.1 + r() * 0.08);
          pecas.push(
            <i key={`cc${lado}-${k}`} className="en-canhao" style={{
              left: lado ? w * 0.98 : w * 0.02, bottom: 0, width: tam, height: tam * 0.45, background: cores[k % cores.length],
              '--dx': `${(Math.cos(ang) * dist * 0.7).toFixed(0)}px`, '--dy': `${(-Math.sin(ang) * dist).toFixed(0)}px`, '--gira': `${Math.round(r() * 720 - 360)}deg`,
              animationDelay: `${(MOMENTO_DO_PINGO - 0.05 + r() * 0.08).toFixed(2)}s`,
            } as CSSProperties} />,
          );
        }
      });
    }

    /* ── partículas ── */
    if (tema.particulas && !parado) {
      const p = tema.particulas;
      const n = aparelho === 'tv' ? 16 : aparelho === 'celular' ? 22 : aparelho === 'tablet' ? 28 : 38;
      const sobe = p.tipo === 'coracoes' || p.tipo === 'brasas' || p.tipo === 'bolhas' || p.tipo === 'vagalumes';
      for (let k = 0; k < n; k++) {
        // Brasas saem da fogueira (canto esquerdo); o resto se espalha pela tela.
        const x = p.tipo === 'brasas' ? (k % 2 ? w * 0.04 + r() * w * 0.2 : w * 0.76 + r() * w * 0.2) : r() * w;
        const floco = p.tipo === 'neve' && tema.flocos && k % 4 === 0;
        const tam = u * (floco ? 0.22 + r() * 0.14 : p.tipo === 'neve' ? 0.08 + r() * 0.14 : p.tipo === 'poeira' || p.tipo === 'vagalumes' ? 0.05 + r() * 0.07 : p.tipo === 'brasas' ? 0.05 + r() * 0.06 : 0.14 + r() * 0.16);
        const cor = p.cores ? p.cores[k % p.cores.length] : undefined;
        const dur = (sobe ? 5 : 6) + r() * 6;
        pecas.push(
          <div key={`q${k}`} className={`en-part en-part-${p.tipo} ${floco ? 'en-part-floco' : ''} ${sobe ? 'en-sobe' : 'en-cai'}`}
            style={{ left: x, width: tam, height: tam, animationDuration: `${dur}s`, animationDelay: `${-r() * dur}s`, '--balanco': `${(r() * 2 - 1) * u * 0.6}px`, '--cor': cor } as CSSProperties}>
            <i style={{ animationDuration: `${1.4 + r() * 2.2}s`, animationDelay: `${-r() * 2}s` }}>
              {floco ? <Floco /> : p.tipo === 'brilhos' || p.tipo === 'ouro' ? <Brilho cor={cor ?? (k % 3 ? '#f4c542' : '#fff8d6')} /> : p.tipo === 'coracoes' ? <Coracao cor={['vermelho', 'rosa', 'pessego'][k % 3]} /> : null}
            </i>
          </div>,
        );
      }
    }
    return pecas;
  }, [w, h, u, emPe, aparelho, cena.esq, cena.dir, cena.topo, cena.base, epoca, tema, pouco, parado]);

  return <div className={`en en-${epoca} en-${aparelho} ${emPe ? 'en-em-pe' : ''} ${parado ? 'en-parado' : ''}`} aria-hidden="true">{conteudo}</div>;
}

function corDoHalo(cor: string): string {
  const mapa: Record<string, string> = { vermelho: 'rgba(255,80,100,.55)', dourado: 'rgba(255,214,90,.55)', verde: 'rgba(52,211,153,.5)', azul: 'rgba(96,200,255,.5)', violeta: 'rgba(192,132,252,.55)' };
  return mapa[cor] ?? 'rgba(255,255,255,.4)';
}
