/** Gráficos do Painel do super admin, em SVG puro (sem biblioteca): barras, área, rosca e faísca. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { COR } from './cores';

function useLargura<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setLargura(el.clientWidth);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, largura] as const;
}

/** Teto "redondo" do eixo (1, 2, 2,5, 5 × 10^n) para as linhas de grade caírem em números bonitos. */
function tetoBonito(max: number) {
  if (max <= 0) return 2;
  const base = 10 ** Math.floor(Math.log10(max));
  // A linha do meio também cai num número inteiro (nada de "12,5 logins").
  for (const m of [1, 2, 2.5, 4, 5, 6, 8, 10]) if (m * base >= max && (base < 1 || (m * base) % 2 === 0)) return m * base;
  return 10 * base;
}

/** Teto para tempos (segundos): meia hora, 1 h, 2 h... e o meio também cai redondo (nada de "0 min · 0 min · 0 min"). */
const TETOS_TEMPO = [1800, 3600, 7200, 10800, 14400, 21600, 28800, 43200, 86400];
function tetoDeTempo(max: number) {
  for (const t of TETOS_TEMPO) if (t >= max) return t;
  return Math.ceil(max / 172800) * 172800;
}

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2026-12-14" → "14 dez" (curto, para o eixo) ou "seg, 14 dez" (dica). */
function rotuloDia(dia: string, longo = false) {
  const [a, m, d] = dia.split('-').map(Number);
  const curto = `${d} ${MESES[m - 1]}`;
  return longo ? `${DIAS_SEMANA[new Date(a, m - 1, d).getDay()]}, ${curto}` : curto;
}

export interface Serie { nome: string; cor: string }
export interface Ponto { dia: string; valores: number[] }

interface PropsEixo {
  pontos: Ponto[];
  series: Serie[];
  /** Formata valores do eixo e da dica. */
  formatar: (v: number) => string;
  /** Formato curto para o eixo Y (padrão: `formatar`). */
  formatarEixo?: (v: number) => string;
  altura?: number;
  /** Linhas extras na dica (ex.: GB junto das horas). */
  extra?: (i: number) => ReactNode;
  /** Os valores são segundos: o eixo usa horas redondas. */
  tempo?: boolean;
  rotulo: string;
}

const MARGEM = { cima: 10, dir: 8, baixo: 24, esq: 48 };

/** Dica flutuante que segue o ponto em foco, presa dentro do gráfico. */
function Dica({ x, largura, children }: { x: number; largura: number; children: ReactNode }) {
  const lado = x > largura * 0.62 ? 'esq' : 'dir';
  return (
    <div className={`adm-graf-dica ${lado}`} style={{ left: x }} role="status">
      {children}
    </div>
  );
}

function Eixos({ larg, alt, teto, formatarEixo, pontos, passo, x }: {
  larg: number; alt: number; teto: number; formatarEixo: (v: number) => string; pontos: Ponto[]; passo: number; x: (i: number) => number;
}) {
  const grade = [0, 0.5, 1];
  const a = alt - MARGEM.cima - MARGEM.baixo;
  return (
    <>
      {grade.map((g) => {
        const y = MARGEM.cima + a - a * g;
        return (
          <g key={g}>
            <line x1={MARGEM.esq} x2={larg - MARGEM.dir} y1={y} y2={y} className={g === 0 ? 'adm-graf-base' : 'adm-graf-grade'} />
            <text x={MARGEM.esq - 8} y={y} dy="0.35em" textAnchor="end" className="adm-graf-eixo">{formatarEixo(teto * g)}</text>
          </g>
        );
      })}
      {pontos.map((p, i) => (i % passo === 0 || i === pontos.length - 1) && (i === pontos.length - 1 || pontos.length - 1 - i >= passo * 0.6) ? (
        <text key={p.dia} x={x(i)} y={alt - 6} textAnchor="middle" className="adm-graf-eixo">{rotuloDia(p.dia)}</text>
      ) : null)}
    </>
  );
}

function Legenda({ series, totais, formatar }: { series: Serie[]; totais?: number[]; formatar?: (v: number) => string }) {
  if (series.length < 2) return null;
  return (
    <ul className="adm-graf-legenda">
      {series.map((s, i) => (
        <li key={s.nome}><i style={{ background: s.cor }} />{s.nome}{totais && formatar && <b>{formatar(totais[i])}</b>}</li>
      ))}
    </ul>
  );
}

/**
 * Tabela escondida com os mesmos números, para leitor de tela. Fica dentro de uma <div>
 * escondida: a <table> não aceita altura de 1 px nem corta o que sobra, e cada uma
 * esticava a página por baixo do painel (ao rolar, a lateral subia e sobrava um vão vazio).
 */
function TabelaOculta({ rotulo, pontos, series, formatar }: { rotulo: string; pontos: Ponto[]; series: Serie[]; formatar: (v: number) => string }) {
  return (
    <div className="adm-so-leitor">
      <table>
        <caption>{rotulo}</caption>
        <thead><tr><th>Dia</th>{series.map((s) => <th key={s.nome}>{s.nome}</th>)}</tr></thead>
        <tbody>{pontos.map((p) => <tr key={p.dia}><td>{rotuloDia(p.dia, true)}</td>{p.valores.map((v, i) => <td key={i}>{formatar(v)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Barras por dia; com mais de uma série, empilhadas (2 px de respiro entre os pedaços). */
export function GraficoBarras({ pontos, series, formatar, formatarEixo, altura = 200, extra, rotulo, tempo }: PropsEixo) {
  const [ref, larg] = useLargura<HTMLDivElement>();
  const [foco, setFoco] = useState<number | null>(null);
  const totais = pontos.map((p) => p.valores.reduce((a, b) => a + b, 0));
  const teto = (tempo ? tetoDeTempo : tetoBonito)(Math.max(0, ...totais));
  const n = pontos.length;
  const areaL = Math.max(0, larg - MARGEM.esq - MARGEM.dir);
  const banda = n ? areaL / n : 0;
  const barra = Math.max(2, Math.min(28, banda * 0.68));
  const x = (i: number) => MARGEM.esq + banda * i + banda / 2;
  const a = altura - MARGEM.cima - MARGEM.baixo;
  const passo = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(areaL / 64))));
  const raio = Math.min(4, barra / 2);

  return (
    <div className="adm-graf" ref={ref}>
      <Legenda series={series} totais={series.map((_, s) => pontos.reduce((t, p) => t + p.valores[s], 0))} formatar={formatar} />
      {larg > 0 && (
        <svg width={larg} height={altura} role="img" aria-label={rotulo}
          onMouseLeave={() => setFoco(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const i = Math.floor((e.clientX - r.left - MARGEM.esq) / banda);
            setFoco(i >= 0 && i < n ? i : null);
          }}>
          <Eixos larg={larg} alt={altura} teto={teto} formatarEixo={formatarEixo ?? formatar} pontos={pontos} passo={passo} x={x} />
          {foco !== null && <rect x={MARGEM.esq + banda * foco} y={MARGEM.cima} width={banda} height={a} className="adm-graf-faixa" />}
          {pontos.map((p, i) => {
            let base = MARGEM.cima + a;
            const pedacos = p.valores.map((v, s) => ({ v, s })).filter((x) => x.v > 0);
            return (
              <g key={p.dia} className={foco !== null && foco !== i ? 'apagado' : ''}>
                {pedacos.map(({ v, s }, k) => {
                  const h = Math.max(2, (v / teto) * a);
                  const y = base - h;
                  const ultimo = k === pedacos.length - 1;
                  const desenho = ultimo
                    ? `M${x(i) - barra / 2},${base} v${-(h - raio)} q0,${-raio} ${raio},${-raio} h${barra - 2 * raio} q${raio},0 ${raio},${raio} v${h - raio} z`
                    : `M${x(i) - barra / 2},${base} v${-h} h${barra} v${h} z`;
                  base = y - (ultimo ? 0 : 2);
                  return <path key={s} d={desenho} fill={series[s].cor} />;
                })}
              </g>
            );
          })}
        </svg>
      )}
      {foco !== null && (
        <Dica x={x(foco)} largura={larg}>
          <strong>{rotuloDia(pontos[foco].dia, true)}</strong>
          {series.map((s, k) => (
            <span key={s.nome}>{series.length > 1 && <i style={{ background: s.cor }} />}{series.length > 1 ? `${s.nome}: ` : ''}<b>{formatar(pontos[foco].valores[k])}</b></span>
          ))}
          {extra?.(foco)}
        </Dica>
      )}
      <TabelaOculta rotulo={rotulo} pontos={pontos} series={series} formatar={formatar} />
    </div>
  );
}

/** Linha com área (uma série), cruz de foco e dica. */
export function GraficoArea({ pontos, series, formatar, formatarEixo, altura = 200, extra, rotulo, tempo }: PropsEixo) {
  const [ref, larg] = useLargura<HTMLDivElement>();
  const [foco, setFoco] = useState<number | null>(null);
  const id = useId().replace(/:/g, '');
  const valores = pontos.map((p) => p.valores[0]);
  const teto = (tempo ? tetoDeTempo : tetoBonito)(Math.max(0, ...valores));
  const n = pontos.length;
  const areaL = Math.max(0, larg - MARGEM.esq - MARGEM.dir);
  const x = (i: number) => MARGEM.esq + (n > 1 ? (areaL * i) / (n - 1) : areaL / 2);
  const a = altura - MARGEM.cima - MARGEM.baixo;
  const y = (v: number) => MARGEM.cima + a - (v / teto) * a;
  const passo = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(areaL / 64))));
  const linha = valores.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = n ? `${linha} L${x(n - 1)},${MARGEM.cima + a} L${x(0)},${MARGEM.cima + a} Z` : '';
  const cor = series[0].cor;

  return (
    <div className="adm-graf" ref={ref}>
      {larg > 0 && (
        <svg width={larg} height={altura} role="img" aria-label={rotulo}
          onMouseLeave={() => setFoco(null)}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const i = Math.round(((e.clientX - r.left - MARGEM.esq) / (areaL || 1)) * (n - 1));
            setFoco(Math.min(n - 1, Math.max(0, i)));
          }}>
          <defs>
            <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={cor} stopOpacity="0.35" />
              <stop offset="100%" stopColor={cor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <Eixos larg={larg} alt={altura} teto={teto} formatarEixo={formatarEixo ?? formatar} pontos={pontos} passo={passo} x={x} />
          <path d={area} fill={`url(#g${id})`} />
          <path d={linha} fill="none" stroke={cor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {foco !== null && (
            <>
              <line x1={x(foco)} x2={x(foco)} y1={MARGEM.cima} y2={MARGEM.cima + a} className="adm-graf-cruz" />
              <circle cx={x(foco)} cy={y(valores[foco])} r="5" fill={cor} className="adm-graf-marca" />
            </>
          )}
        </svg>
      )}
      {foco !== null && (
        <Dica x={x(foco)} largura={larg}>
          <strong>{rotuloDia(pontos[foco].dia, true)}</strong>
          <span><b>{formatar(valores[foco])}</b></span>
          {extra?.(foco)}
        </Dica>
      )}
      <TabelaOculta rotulo={rotulo} pontos={pontos} series={series} formatar={formatar} />
    </div>
  );
}

/** Rosca com o total no meio e a legenda ao lado (nome, quantidade e %). */
export function Rosca({ partes, rotuloTotal }: { partes: { nome: string; valor: number; cor: string }[]; rotuloTotal: string }) {
  const [foco, setFoco] = useState<number | null>(null);
  const total = partes.reduce((t, p) => t + p.valor, 0);
  const R = 64;
  const E = 16;
  const circ = 2 * Math.PI * R;
  const respiro = partes.length > 1 ? 3 : 0;
  let acumulado = 0;
  return (
    <div className="adm-rosca">
      <svg viewBox="0 0 160 160" width="160" height="160" role="img" aria-label={`${rotuloTotal}: ${total}`}>
        <circle cx="80" cy="80" r={R} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={E} />
        {total > 0 && partes.map((p, i) => {
          const comp = (p.valor / total) * circ;
          const traco = Math.max(0.5, comp - respiro);
          const el = (
            <circle key={p.nome} cx="80" cy="80" r={R} fill="none" stroke={p.cor} strokeWidth={foco === i ? E + 4 : E}
              strokeDasharray={`${traco} ${circ - traco}`} strokeDashoffset={-acumulado} transform="rotate(-90 80 80)"
              className={foco !== null && foco !== i ? 'apagado' : ''}
              onMouseEnter={() => setFoco(i)} onMouseLeave={() => setFoco(null)} />
          );
          acumulado += comp;
          return el;
        })}
        <text x="80" y="76" textAnchor="middle" className="adm-rosca-total">{foco !== null ? partes[foco].valor : total}</text>
        <text x="80" y="96" textAnchor="middle" className="adm-rosca-rotulo">{foco !== null ? partes[foco].nome : rotuloTotal}</text>
      </svg>
      <ul className="adm-graf-legenda vertical">
        {partes.map((p, i) => (
          <li key={p.nome} onMouseEnter={() => setFoco(i)} onMouseLeave={() => setFoco(null)} className={foco === i ? 'ativo' : ''}>
            <i style={{ background: p.cor }} /><span>{p.nome}</span>
            <b>{p.valor}</b><small>{total ? Math.round((p.valor / total) * 100) : 0}%</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Mini linha para dentro de um cartão (sem eixos). */
export function Faisca({ valores, cor = COR.acento }: { valores: number[]; cor?: string }) {
  const id = useId().replace(/:/g, '');
  if (valores.length < 2) return null;
  const L = 120;
  const A = 34;
  const max = Math.max(1, ...valores);
  const pts = valores.map((v, i) => [(L * i) / (valores.length - 1), A - 2 - (v / max) * (A - 4)]);
  const linha = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg className="adm-faisca" viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`f${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={cor} stopOpacity="0.3" />
          <stop offset="100%" stopColor={cor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${linha} L${L},${A} L0,${A} Z`} fill={`url(#f${id})`} />
      <path d={linha} fill="none" stroke={cor} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** "+12% vs. 30 dias antes": seta e cor dizem se melhorou (para falhas, subir é ruim). */
export function Variacao({ atual, anterior, menorMelhor, periodo }: { atual: number; anterior: number; menorMelhor?: boolean; periodo: string }) {
  if (!anterior && !atual) return <small className="adm-var neutro">sem movimento</small>;
  if (!anterior) return <small className={`adm-var ${menorMelhor ? 'ruim' : 'bom'}`}>▲ novo vs. {periodo} antes</small>;
  const pct = Math.round(((atual - anterior) / anterior) * 100);
  if (pct === 0) return <small className="adm-var neutro">= {periodo} antes</small>;
  const subiu = pct > 0;
  const bom = menorMelhor ? !subiu : subiu;
  return <small className={`adm-var ${bom ? 'bom' : 'ruim'}`}>{subiu ? '▲' : '▼'} {Math.abs(pct)}% vs. {periodo} antes</small>;
}

/** Número que sobe até o valor quando aparece (respeita "reduzir movimento"). */
export function NumeroAnimado({ valor, formatar = (v) => String(Math.round(v)) }: { valor: number; formatar?: (v: number) => string }) {
  const [mostrado, setMostrado] = useState(valor);
  const anterior = useRef(0);
  useEffect(() => {
    const de = anterior.current;
    anterior.current = valor;
    if (de === valor || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setMostrado(valor); return; }
    const inicio = performance.now();
    let quadro = 0;
    const passo = (t: number) => {
      const p = Math.min(1, (t - inicio) / 700);
      setMostrado(de + (valor - de) * (1 - (1 - p) ** 3));
      if (p < 1) quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [valor]);
  return <>{formatar(mostrado)}</>;
}
