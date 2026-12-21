/**
 * O clima da época por cima do app, em pixel: no Natal a neve cai devagar e
 * os flocos que tocam o alto das peças marcadas com data-neve (a barra do
 * topo, a barra do celular, o rodapé) ficam ali, formando um montinho que
 * cresce aos poucos. Na virada do ano cai confete dourado. Um canvas só, sem
 * capturar toque nem clique; para quando a aba some e fica de fora no player.
 */
import { useEffect, useRef } from 'react';
import { ehTv } from './aparelho';
import type { Clima } from './efeitos';
import '../styles/epoca.css';

/** Lado do "pixel" da neve acumulada, em px da tela. */
const CELULA = 3;
/** Altura máxima do montinho, em células. */
const MONTE_MAX = 3;

interface Floco {
  x: number; y: number; vy: number; vx: number;
  fase: number; giro: number; amp: number;
  tam: number; brilho: boolean; alfa: number; cor: string;
}

interface Monte { chave: string; largura: number; h: Float32Array }

/** Os montinhos ficam guardados enquanto o app está aberto (trocar de tela não derrete a neve). */
const montes = new Map<string, Monte>();

function monteDe(chave: string, largura: number): Monte {
  const cols = Math.max(1, Math.ceil(largura / CELULA));
  const antes = montes.get(chave);
  if (antes && antes.h.length === cols) return antes;
  const h = new Float32Array(cols);
  if (antes) {
    // A peça mudou de largura (busca aberta, janela): estica o que já tinha.
    for (let i = 0; i < cols; i++) h[i] = antes.h[Math.min(antes.h.length - 1, Math.floor((i / cols) * antes.h.length))];
  } else {
    // Já começa com uma camada fina e irregular, como se tivesse nevado antes.
    for (let i = 0; i < cols; i++) h[i] = 0.5 + 0.6 * Math.abs(Math.sin(i * 0.37) + Math.sin(i * 0.11 + 1.3)) * 0.5 + Math.random() * 0.35;
  }
  const m = { chave, largura, h };
  montes.set(chave, m);
  return m;
}

const CORES_CONFETE = ['#f6c453', '#ffe08a', '#d9dde3', '#f4a7b9', '#fff4cf'];

function novoFloco(clima: Clima, w: number, h: number, noTopo: boolean): Floco {
  const brilho = clima === 'neve' && Math.random() < 0.22;
  const tam = clima === 'confete' ? 3 + Math.round(Math.random() * 2) : brilho ? 2 : Math.random() < 0.55 ? 2 : 3;
  const perto = tam >= 3 ? 1 : 0.75;
  return {
    x: Math.random() * w,
    y: noTopo ? -10 - Math.random() * 40 : Math.random() * h,
    vy: (clima === 'confete' ? 42 : 20) + Math.random() * 22 * perto,
    vx: -3 + Math.random() * 7,
    fase: Math.random() * Math.PI * 2,
    giro: 0.5 + Math.random() * 0.8,
    amp: 6 + Math.random() * 14,
    tam,
    brilho,
    alfa: clima === 'confete' ? 0.95 : brilho ? 0.9 : 0.45 + Math.random() * 0.5,
    cor: clima === 'confete' ? CORES_CONFETE[Math.floor(Math.random() * CORES_CONFETE.length)] : '#ffffff',
  };
}

interface Peca { el: HTMLElement; monte: Monte; x: number; topo: number; w: number; alto: number; raio: number }

/** Quanto a borda arredondada abaixa o alto da peça na coluna i. */
function curva(p: Peca, i: number): number {
  if (p.raio <= 0) return 0;
  const centro = i * CELULA + CELULA / 2;
  const d = Math.min(centro, p.w - centro);
  if (d >= p.raio) return 0;
  const r = p.raio;
  return r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d)));
}

function medirPecas(antes: Map<HTMLElement, Peca>): Peca[] {
  const lista: Peca[] = [];
  document.querySelectorAll<HTMLElement>('[data-neve]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 4) return;
    const chave = el.dataset.neve || 'peca';
    let raio = antes.get(el)?.raio;
    if (raio === undefined) raio = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    lista.push({ el, monte: monteDe(chave, r.width), x: r.left, topo: r.top, w: r.width, alto: r.height, raio: Math.min(raio, r.height / 2) });
  });
  return lista;
}

export function Ambiente({ clima }: { clima: Clima }) {
  const tela = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = tela.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const calmo = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1;
    const ajustar = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    ajustar();

    const quantos = () => {
      const n = Math.round((w * h) / (clima === 'confete' ? 26000 : 13000));
      return Math.max(clima === 'confete' ? 18 : 28, Math.min(ehTv() ? 40 : 100, n));
    };
    let flocos: Floco[] = calmo ? [] : Array.from({ length: quantos() }, () => novoFloco(clima, w, h, false));
    let pecas: Peca[] = [];
    let porEl = new Map<HTMLElement, Peca>();
    let quadro = 0;
    let ultimo = performance.now();
    let medidoEm = 0;

    const pousar = (p: Peca, x: number) => {
      const m = p.monte.h;
      const i = Math.max(0, Math.min(m.length - 1, Math.floor((x - p.x) / CELULA)));
      const teto = (j: number) => MONTE_MAX * (curva(p, j) > p.raio * 0.5 ? 0.35 : 1);
      // O floco cai num ponto e espalha um pouco para os lados (o montinho fica arredondado).
      const somar = (j: number, q: number) => { if (j >= 0 && j < m.length) m[j] = Math.min(teto(j), m[j] + q); };
      somar(i, 0.55);
      somar(i - 1, 0.22);
      somar(i + 1, 0.22);
      // Neve não fica em pé: se uma coluna passou muito da vizinha, escorrega.
      for (const j of [i - 1, i, i + 1]) {
        if (j <= 0 || j >= m.length - 1) continue;
        for (const k of [j - 1, j + 1]) if (m[j] - m[k] > 1.2) { const d = (m[j] - m[k]) / 3; m[j] -= d; m[k] += d; }
      }
    };

    const desenharMontes = () => {
      if (clima !== 'neve') return;
      for (const p of pecas) {
        const m = p.monte.h;
        if (p.topo > h + 20 || p.topo + p.alto < -20) continue;
        for (let i = 0; i < m.length; i++) {
          const celulas = Math.round(m[i]);
          if (!celulas) continue;
          const x = Math.round(p.x + i * CELULA);
          const base = Math.round(p.topo + curva(p, i)) + 1;
          const largura = Math.min(CELULA, Math.ceil(p.x + p.w - x));
          if (largura <= 0) continue;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x, base - celulas * CELULA, largura, celulas * CELULA - 1);
          ctx.fillStyle = 'rgba(196, 214, 236, 0.95)';
          ctx.fillRect(x, base - 2, largura, 2);
        }
      }
    };

    const desenharFloco = (f: Floco, t: number) => {
      const x = Math.round(f.x + Math.sin(f.fase) * f.amp);
      const y = Math.round(f.y);
      if (clima === 'confete') {
        // O papelzinho vira no ar: a altura encolhe e cresce.
        const alto = Math.max(1, Math.round(f.tam * Math.abs(Math.cos(f.fase * 2.2))));
        ctx.globalAlpha = f.alfa;
        ctx.fillStyle = f.cor;
        ctx.fillRect(x, y, f.tam, alto);
        return;
      }
      ctx.fillStyle = f.cor;
      if (f.brilho) {
        ctx.globalAlpha = f.alfa * (0.55 + 0.45 * Math.abs(Math.sin(t * 0.002 + f.fase)));
        const s = f.tam;
        ctx.fillRect(x, y - s, s, s * 3);
        ctx.fillRect(x - s, y, s * 3, s);
      } else {
        ctx.globalAlpha = f.alfa;
        ctx.fillRect(x, y, f.tam, f.tam);
      }
    };

    const passo = (t: number) => {
      quadro = requestAnimationFrame(passo);
      const dt = Math.min(0.05, (t - ultimo) / 1000);
      ultimo = t;
      if (t - medidoEm > 120) {
        medidoEm = t;
        pecas = medirPecas(porEl);
        porEl = new Map(pecas.map((p) => [p.el, p]));
      }
      ctx.clearRect(0, 0, w, h);
      for (let n = 0; n < flocos.length; n++) {
        const f = flocos[n];
        const yAntes = f.y + f.tam;
        f.y += f.vy * dt;
        f.x += f.vx * dt;
        f.fase += f.giro * dt;
        const x = f.x + Math.sin(f.fase) * f.amp;
        const yAgora = f.y + f.tam;
        let fim = f.y > h + 8 || x < -30 || x > w + 30;
        if (!fim) {
          for (const p of pecas) {
            if (x < p.x || x >= p.x + p.w) continue;
            const i = Math.floor((x - p.x) / CELULA);
            const sup = p.topo + curva(p, i) - (clima === 'neve' ? p.monte.h[i] * CELULA : 0);
            if (yAntes <= sup && yAgora >= sup) {
              if (clima === 'neve') pousar(p, x);
              fim = true;
              break;
            }
            // Por baixo da peça (ela subiu com a rolagem por cima do floco): some sem aparecer em cima dela.
            if (yAgora > sup && f.y < p.topo + p.alto) { fim = true; break; }
          }
        }
        if (fim) { flocos[n] = novoFloco(clima, w, h, true); continue; }
        desenharFloco(f, t);
      }
      ctx.globalAlpha = 1;
      desenharMontes();
    };

    // Menos movimento (pedido do sistema): sem flocos caindo, só a neve parada no alto das barras.
    const estatico = () => {
      pecas = medirPecas(porEl);
      porEl = new Map(pecas.map((p) => [p.el, p]));
      ctx.clearRect(0, 0, w, h);
      desenharMontes();
    };

    const comecar = () => {
      if (quadro) return;
      ultimo = performance.now();
      if (calmo) { quadro = requestAnimationFrame(() => { quadro = 0; estatico(); }); return; }
      quadro = requestAnimationFrame(passo);
    };
    const parar = () => { cancelAnimationFrame(quadro); quadro = 0; };
    const aoMudarVisibilidade = () => (document.hidden ? parar() : comecar());
    const aoRedimensionar = () => {
      ajustar();
      const alvo = quantos();
      if (!calmo && flocos.length !== alvo) {
        flocos = flocos.slice(0, alvo);
        while (flocos.length < alvo) flocos.push(novoFloco(clima, w, h, false));
      }
      medidoEm = 0;
      if (calmo) comecar();
    };
    const aoRolar = () => { if (calmo) comecar(); };

    comecar();
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    window.addEventListener('resize', aoRedimensionar);
    window.addEventListener('scroll', aoRolar, { passive: true });
    return () => {
      parar();
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      window.removeEventListener('resize', aoRedimensionar);
      window.removeEventListener('scroll', aoRolar);
    };
  }, [clima]);

  return <canvas ref={tela} className={`ambiente-epoca clima-${clima}`} aria-hidden="true" />;
}

/** Um varal de luzinhas de pixel, pendurado embaixo de uma peça (pisca devagar). */
export function Luzinhas({ clima, quantas = 18, className = '' }: { clima: Clima; quantas?: number; className?: string }) {
  const arcos = Array.from({ length: quantas }, (_, i) => `M${i * 20} 1 Q${i * 20 + 10} 9 ${i * 20 + 20} 1`).join(' ');
  return (
    <span className={`luzinhas clima-${clima} ${className}`.trim()} aria-hidden="true" style={{ '--quantas': quantas } as React.CSSProperties}>
      <svg viewBox={`0 0 ${quantas * 20} 10`} preserveAspectRatio="none"><path d={arcos} /></svg>
      {Array.from({ length: quantas }, (_, i) => <i key={i} style={{ '--n': i } as React.CSSProperties} />)}
    </span>
  );
}

/* O gorro, desenhado célula a célula: R vermelho, D sombra, W pelúcia, S sombra da pelúcia. */
const GORRO = [
  '..........WW..',
  '.........WWWW.',
  '......RRRWWWW.',
  '.....RRRRRWW..',
  '....RRRRRRRD..',
  '...RRRRRRRRD..',
  '..RRRRRRRRRRD.',
  '..RRRRRRRRRRD.',
  '.WWWWWWWWWWWWW',
  'WWWWWWWWWWWWWW',
  '.SSSSSSSSSSSS.',
];
const COR_GORRO: Record<string, string> = { R: '#e23b3b', D: '#a51f2a', W: '#ffffff', S: '#d6dee8' };

/** O gorro de Papai Noel que fica torto em cima da marca, no Natal. */
export function GorroNatal({ className = '' }: { className?: string }) {
  const rects: React.ReactNode[] = [];
  GORRO.forEach((linha, y) => {
    for (let x = 0; x < linha.length; x++) {
      const c = COR_GORRO[linha[x]];
      if (c) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.04} height={1.04} fill={c} />);
    }
  });
  return (
    <svg className={`gorro-natal ${className}`.trim()} viewBox={`0 0 ${GORRO[0].length} ${GORRO.length}`} shapeRendering="crispEdges" aria-hidden="true">
      {rects}
    </svg>
  );
}
