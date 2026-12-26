/**
 * CSS do Vision para navegadores antigos (TVs LG webOS 3–4 e Samsung Tizen 3–4, Chromium 38+).
 *
 * O site usa CSS moderno: variáveis, gap no flex, grid, aspect-ratio, clamp(), :focus-visible...
 * Um navegador antigo descarta a declaração (ou a regra inteira) que não entende, e a tela
 * desmonta. Este plugin do PostCSS acrescenta, no build, o que o navegador antigo precisa,
 * sem mudar nada para os navegadores novos:
 *
 * 1. Antes de cada declaração com var(), clamp(), min(), max(), env() ou dvh entra uma cópia
 *    com o valor já resolvido (variáveis pelo :root, pela própria regra ou pelo arquivo). O
 *    navegador novo fica com a declaração original, que vem depois; o antigo, com a cópia.
 * 2. Regras com seletor que o antigo não lê (:focus-visible, :has, :is, :not composto) ganham
 *    uma cópia só com os seletores que ele lê (:focus-visible vira :focus).
 * 3. Grid vira flex com quebra de linha, gap vira margem e aspect-ratio vira o truque do
 *    padding. Essas regras vêm presas a uma classe no <html> (sem-grid, sem-gap, sem-aspect,
 *    legado) que o index.html só liga quando o navegador não tem o recurso.
 *
 * `inset` vira top/right/bottom/left (igual em qualquer navegador).
 */
import type { AtRule, ChildNode, Container, Declaration, Plugin, Root, Rule } from 'postcss';
import postcss from 'postcss';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Folhas que a TV não usa (ela tem as telas dela em src/tv): seguem sem reserva, para o site não
 * baixar CSS à toa. Tela nova que apareça na TV: tire daqui.
 */
const SO_DO_SITE = /\/(landing\/|admin\/|onboarding\/|trailer\/|styles\/(deitado|login|chat|adm-chat|ajustes|preferencias|busca|mobile-nav|topbar|shell|avisos|barra-generos|comentarios|mais-do-genero|trilho|inicio|telas|cartao-deitado|vod|ficha-pagina|ficha-vs|epoca|efeitos|marca)\.css)/;

/** Tela das TVs: o app roda em 1920 x 1080 lógicos (modo TV). */
const VW = 19.2;
const VH = 10.8;
const REM = 16;

// ---------------------------------------------------------------------------------------
// Texto: separar por vírgula ou espaço fora de parênteses
// ---------------------------------------------------------------------------------------

export function separar(texto: string, sep: ',' | ' '): string[] {
  const partes: string[] = [];
  let nivel = 0;
  let aspas = '';
  let atual = '';
  for (const c of texto) {
    if (aspas) { atual += c; if (c === aspas) aspas = ''; continue; }
    if (c === '"' || c === "'") { aspas = c; atual += c; continue; }
    if (c === '(' || c === '[') nivel++;
    if (c === ')' || c === ']') nivel--;
    const ehSep = sep === ',' ? c === ',' : /\s/.test(c);
    if (ehSep && nivel === 0) {
      if (atual.trim()) partes.push(atual.trim());
      atual = '';
      continue;
    }
    atual += c;
  }
  if (atual.trim()) partes.push(atual.trim());
  return partes;
}

/** Acha `nome(` no texto e devolve início, fim (depois do `)`) e o conteúdo. */
function acharFuncao(texto: string, nomes: string[], de = 0): { ini: number; fim: number; nome: string; dentro: string } | null {
  // Funções de valor (var, calc...) precisam de borda antes do nome; pseudo-classes (:not...) não.
  const borda = nomes[0].startsWith(':') ? '()' : '(^|[^\\w-])';
  const re = new RegExp(`${borda}(${nomes.join('|')})\\(`, 'gi');
  re.lastIndex = de;
  const m = re.exec(texto);
  if (!m) return null;
  const ini = m.index + m[1].length;
  const abre = ini + m[2].length;
  let nivel = 0;
  for (let i = abre; i < texto.length; i++) {
    if (texto[i] === '(') nivel++;
    else if (texto[i] === ')') {
      nivel--;
      if (nivel === 0) return { ini, fim: i + 1, nome: m[2].toLowerCase(), dentro: texto.slice(abre + 1, i) };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Variáveis
// ---------------------------------------------------------------------------------------

export interface MapaDeVariaveis {
  raiz: Map<string, string>;
  qualquer: Map<string, string>;
  /** As classes de cada elemento com display: grid nas folhas da TV (o fim do seletor). */
  grades: string[][];
  /** O que a folha da TV (`.modo-tv .x`) redefine em cada caixa do site (`.x`). */
  naTv: Map<string, Refeita>;
}
interface Refeita { display?: string; direcao?: string; gap?: boolean }

/** As classes do último pedaço do seletor: `.a > .b.c:not(.d)` → `.b`, `.c`. */
export const classesDoFim = (seletor: string): string[] => /[^\s>+~]*$/.exec(seletor.replace(/\([^()]*\)/g, ''))![0].match(/\.[\w-]+/g) ?? [];

/** Lê todas as variáveis definidas nos .css de `pasta`: as do :root/html e as de qualquer regra. */
export function lerVariaveis(pasta: string): MapaDeVariaveis {
  const raiz = new Map<string, string>();
  const qualquer = new Map<string, string>();
  const grades: string[][] = [];
  const naTv = new Map<string, Refeita>();
  const andar = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) andar(p);
      else if (p.endsWith('.css')) {
        const css = postcss.parse(readFileSync(p, 'utf-8'), { from: p });
        css.walkDecls((d) => {
          if (!d.prop.startsWith('--')) return;
          const pai = d.parent as Rule | undefined;
          const sel = pai && pai.type === 'rule' ? pai.selector.trim() : '';
          const ehRaiz = sel === ':root' || sel === 'html' || sel === ':root, html' || sel === 'html, :root';
          const dentroDeMedia = pai?.parent?.type === 'atrule';
          if (ehRaiz && !dentroDeMedia) raiz.set(d.prop, d.value.trim());
          if (!qualquer.has(d.prop)) qualquer.set(d.prop, d.value.trim());
        });
        css.walkRules((r) => {
          for (const s of separar(r.selector, ',')) {
            const x = /^(?:html)?\.modo-tv\s+(.+)$/.exec(s)?.[1];
            if (!x) continue;
            const refeita = naTv.get(x) ?? {};
            r.each((d) => {
              if (d.type !== 'decl') return;
              if (d.prop === 'display') refeita.display = d.value;
              else if (d.prop === 'flex-direction') refeita.direcao = d.value;
              else if (/^(row-|column-)?gap$/.test(d.prop)) refeita.gap = true;
            });
            naTv.set(x, refeita);
          }
        });
        if (!SO_DO_SITE.test(p.replace(/\\/g, '/'))) css.walkDecls('display', (d) => {
          if (/grid/.test(d.value)) for (const s of separar((d.parent as Rule).selector, ',')) if (!PSEUDO_ELEMENTO.test(s) && classesDoFim(s).length) grades.push(classesDoFim(s));
        });
      }
    }
  };
  andar(pasta);
  return { raiz, qualquer, grades, naTv };
}

/** Variáveis da própria regra e do arquivo, para as que mudam de componente para componente. */
interface Contexto {
  regra: Map<string, string>;
  arquivo: Map<string, string>;
  global: MapaDeVariaveis;
}

function resolverVariaveis(valor: string, ctx: Contexto, profundidade = 0): string | null {
  if (profundidade > 12) return null;
  let saida = valor;
  for (let guarda = 0; guarda < 200; guarda++) {
    const f = acharFuncao(saida, ['var']);
    if (!f) break;
    const [nomeBruto, ...resto] = separar(f.dentro, ',');
    const nome = (nomeBruto ?? '').trim();
    const reserva = resto.length ? f.dentro.slice(f.dentro.indexOf(',') + 1).trim() : null;
    let achado = ctx.regra.get(nome) ?? ctx.arquivo.get(nome) ?? ctx.global.raiz.get(nome) ?? ctx.global.qualquer.get(nome) ?? null;
    if (achado !== null && achado.includes('var(')) achado = resolverVariaveis(achado, ctx, profundidade + 1);
    if (achado === null && reserva !== null) achado = resolverVariaveis(reserva, ctx, profundidade + 1);
    if (achado === null) return null;
    saida = saida.slice(0, f.ini) + achado + saida.slice(f.fim);
  }
  return saida;
}

// ---------------------------------------------------------------------------------------
// clamp / min / max / env / calc: calcula em px quando dá (tela de TV 1920 x 1080)
// ---------------------------------------------------------------------------------------

/** Avalia uma expressão de comprimento em px. Devolve null se depender de % ou de algo desconhecido. */
function avaliar(expr: string): number | null {
  const tokens = expr.match(/-?\d*\.?\d+(?:e-?\d+)?[a-z%]*|[()+\-*/,]|[a-z-]+(?=\()/gi);
  if (!tokens) return null;
  let i = 0;
  const numero = (t: string): number | null => {
    const m = /^(-?\d*\.?\d+(?:e-?\d+)?)([a-z%]*)$/i.exec(t);
    if (!m) return null;
    const n = parseFloat(m[1]);
    switch (m[2].toLowerCase()) {
      case '': return n;
      case 'px': return n;
      case 'rem': case 'em': return n * REM;
      case 'vw': case 'dvw': case 'svw': case 'lvw': return n * VW;
      case 'vh': case 'dvh': case 'svh': case 'lvh': return n * VH;
      case 'vmin': return n * Math.min(VW, VH);
      case 'vmax': return n * Math.max(VW, VH);
      default: return null;
    }
  };
  const fator = (): number | null => {
    const t = tokens[i];
    if (t === undefined) return null;
    if (t === '(') { i++; const v = soma(); if (tokens[i] !== ')') return null; i++; return v; }
    if (t === '-') { i++; const v = fator(); return v === null ? null : -v; }
    if (/^[a-z-]+$/i.test(t) && tokens[i + 1] === '(') {
      const nome = t.toLowerCase();
      i += 2;
      const args: (number | null)[] = [];
      for (;;) {
        args.push(soma());
        if (tokens[i] === ',') { i++; continue; }
        if (tokens[i] === ')') { i++; break; }
        return null;
      }
      if (args.some((a) => a === null)) return null;
      const v = args as number[];
      if (nome === 'calc') return v[0];
      if (nome === 'min') return Math.min(...v);
      if (nome === 'max') return Math.max(...v);
      if (nome === 'clamp' && v.length === 3) return Math.max(v[0], Math.min(v[1], v[2]));
      return null;
    }
    i++;
    return numero(t);
  };
  const produto = (): number | null => {
    let v = fator();
    while (v !== null && (tokens[i] === '*' || tokens[i] === '/')) {
      const op = tokens[i++];
      const d = fator();
      if (d === null) return null;
      v = op === '*' ? v * d : v / d;
    }
    return v;
  };
  const soma = (): number | null => {
    let v = produto();
    while (v !== null && (tokens[i] === '+' || tokens[i] === '-')) {
      const op = tokens[i++];
      const d = produto();
      if (d === null) return null;
      v = op === '+' ? v + d : v - d;
    }
    return v;
  };
  const r = soma();
  return i === tokens.length && r !== null && Number.isFinite(r) ? r : null;
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/** Troca clamp/min/max/env por um valor que o Chromium 38 lê e achata calc dentro de calc. */
function baixarFuncoes(valor: string): string {
  let saida = valor;
  // env(safe-area-inset-*, reserva): TV não tem entalhe.
  for (let g = 0; g < 50; g++) {
    const f = acharFuncao(saida, ['env']);
    if (!f) break;
    const partes = separar(f.dentro, ',');
    saida = saida.slice(0, f.ini) + (partes[1] ?? '0px') + saida.slice(f.fim);
  }
  for (let g = 0; g < 100; g++) {
    const f = acharFuncao(saida, ['clamp', 'min', 'max']);
    if (!f) break;
    const texto = saida.slice(f.ini, f.fim);
    const v = avaliar(texto);
    let troca: string;
    if (v !== null) troca = px(v);
    else {
      const args = separar(f.dentro, ',');
      if (f.nome === 'clamp') troca = args[1] ?? args[0] ?? '0';
      else troca = args.find((a) => !/%/.test(a)) ?? args[0] ?? '0';
      if (/[+*/]|\s-\s/.test(troca)) troca = `calc(${troca})`;
    }
    saida = saida.slice(0, f.ini) + troca + saida.slice(f.fim);
  }
  // calc(...) que dá para calcular vira px; calc dentro de calc vira parênteses.
  for (let de = 0, g = 0; g < 200; g++) {
    const f = acharFuncao(saida, ['calc'], de);
    if (!f) break;
    const v = /%/.test(f.dentro) ? null : avaliar(f.dentro);
    const interno = f.dentro.replace(/(^|[^\w-])calc\(/gi, '$1(');
    const troca = v !== null ? px(v) : `calc(${interno})`;
    saida = saida.slice(0, f.ini) + troca + saida.slice(f.fim);
    de = f.ini + troca.length;
  }
  return saida
    .replace(/(\d)(dvh|svh|lvh)\b/g, '$1vh')
    .replace(/(\d)(dvw|svw|lvw)\b/g, '$1vw');
}

const PRECISA_BAIXAR = /\b(var|clamp|min|max|env)\(|\d(dvh|svh|lvh|dvw|svw|lvw)\b/i;
const JUNTA = /^(color|fill|stroke|filter|text-shadow|caret-color)$/i;

// ---------------------------------------------------------------------------------------
// Seletores
// ---------------------------------------------------------------------------------------

/** Pseudo :not() com um seletor simples só (CSS3) é lido pelo Chromium 38. */
function notSimples(arg: string): boolean {
  return /^(\.[\w-]+|#[\w-]+|[a-z][\w-]*|\*|\[[^\]]+\]|:[\w-]+(\([^()]*\))?)$/i.test(arg.trim());
}

/**
 * Reescreve um seletor para o navegador antigo.
 * Devolve: o mesmo seletor (já lido), um reescrito (que só deve valer no antigo) ou null (sem jeito).
 */
function seletorAntigo(sel: string): { s: string; reescrito: boolean } | null {
  if (/:(has|focus-within)\(|:focus-within\b|:(user-invalid|user-valid|modal|popover-open)\b/i.test(sel)) return null;
  let s = sel;
  let reescrito = false;
  // :is() / :where() com lista: abre em vários seletores (só o primeiro nível).
  const f = acharFuncao(s, [':is', ':where', ':matches', ':-webkit-any']);
  if (f) {
    const opcoes = separar(f.dentro, ',');
    const abertos = opcoes.map((o) => s.slice(0, f.ini) + o + s.slice(f.fim));
    const conv = abertos.map(seletorAntigo);
    if (conv.some((c) => c === null)) return null;
    return { s: conv.map((c) => c!.s).join(', '), reescrito: true };
  }
  // :not(a, b) → :not(a):not(b); :not(composto) não tem como.
  for (let de = 0, g = 0; g < 20; g++) {
    const n = acharFuncao(s, [':not'], de);
    if (!n) break;
    const args = separar(n.dentro, ',');
    if (args.every(notSimples)) {
      if (args.length > 1) {
        const troca = args.map((a) => `:not(${a})`).join('');
        s = s.slice(0, n.ini) + troca + s.slice(n.fim);
        reescrito = true;
        de = n.ini + troca.length;
      } else de = n.fim;
    } else return null;
  }
  if (/:focus-visible\b/i.test(s)) { s = s.replace(/:focus-visible\b/gi, ':focus'); reescrito = true; }
  if (/::placeholder\b/i.test(s)) { s = s.replace(/::placeholder\b/gi, '::-webkit-input-placeholder'); reescrito = true; }
  return { s, reescrito };
}

/** Prende o seletor a uma classe do <html>: `html.sem-grid .x`. */
export function prender(sel: string, classe: string): string {
  if (!sel.trim()) return '';
  return separar(sel, ',').map((s) => {
    const t = s.trim();
    if (/^:root\b/i.test(t)) return t.replace(/^:root/i, `html.${classe}`);
    if (/^html\b/i.test(t)) return t.replace(/^html/i, `html.${classe}`);
    // modo-tv, tv-<marca> e tv-canal-cheio ficam no próprio <html>: `html.sem-gap .modo-tv .x` não acharia nada.
    if (/^\.(modo-tv|tv-canal-cheio|tv-(webos|tizen|android))\b(?!-)/.test(t)) return `html.${classe}${t}`;
    return `html.${classe} ${t}`;
  }).join(', ');
}

/** Seletor que já termina num pseudo-elemento (`.x::after`): nada pode vir depois dele. */
const PSEUDO_ELEMENTO = /::|:(before|after|first-line|first-letter)\b/i;

/**
 * Aplica um sufixo a cada seletor da lista (`.a, .b` + ` > *` → `.a > *, .b > *`). Pula os
 * que têm pseudo-elemento: `.x::after > *` e `.x::before::before` são CSS inválido (e um
 * pseudo-elemento não tem filhos nem ::before próprio).
 */
function cadaUm(sel: string, sufixo: string): string {
  return separar(sel, ',').filter((s) => !PSEUDO_ELEMENTO.test(s)).map((s) => s + sufixo).join(', ');
}

// ---------------------------------------------------------------------------------------
// Grid, gap e aspect-ratio
// ---------------------------------------------------------------------------------------

interface Faixa { tipo: 'fr' | 'fixo' | 'auto'; fr?: number; valor?: string; min0?: boolean }

function lerFaixas(valor: string): { faixas: Faixa[] } | { auto: string } | null {
  const v = valor.trim();
  const rep = /^repeat\(\s*(auto-fill|auto-fit)\s*,\s*minmax\(\s*([^,]+?)\s*,\s*[\d.]*fr\s*\)\s*\)$/i.exec(v);
  if (rep) return { auto: rep[2] };
  const faixas: Faixa[] = [];
  for (const parte of separar(v, ' ')) {
    const r = /^repeat\(\s*(\d+)\s*,\s*(.+)\)$/i.exec(parte);
    if (r) {
      const dentro = lerFaixas(r[2]);
      if (!dentro || !('faixas' in dentro)) return null;
      for (let k = 0; k < Number(r[1]); k++) faixas.push(...dentro.faixas);
      continue;
    }
    const mm = /^minmax\(\s*([^,]+?)\s*,\s*(.+)\)$/i.exec(parte);
    const alvo = mm ? mm[2].trim() : parte;
    const fr = /^([\d.]+)fr$/i.exec(alvo);
    if (fr) faixas.push({ tipo: 'fr', fr: parseFloat(fr[1]), min0: mm ? /^0(px)?$/.test(mm[1].trim()) : true });
    else if (/^(auto|min-content|max-content|fit-content.*)$/i.test(alvo)) faixas.push({ tipo: 'auto' });
    else faixas.push({ tipo: 'fixo', valor: alvo });
  }
  return faixas.length ? { faixas } : null;
}

function lerGap(decls: Map<string, string>): { linha: string; coluna: string } | null {
  const gap = decls.get('gap') ?? decls.get('grid-gap');
  let linha = decls.get('row-gap') ?? decls.get('grid-row-gap');
  let coluna = decls.get('column-gap') ?? decls.get('grid-column-gap');
  if (gap) {
    const p = separar(gap, ' ');
    linha = linha ?? p[0];
    coluna = coluna ?? p[1] ?? p[0];
  }
  if (!linha && !coluna) return null;
  return { linha: linha ?? '0px', coluna: coluna ?? '0px' };
}

const ehZero = (v: string) => /^0(px|rem|em)?$/.test(v.trim());

function regra(sel: string, decls: Record<string, string | undefined>): Rule {
  const r = postcss.rule({ selector: sel });
  for (const [prop, value] of Object.entries(decls)) if (value !== undefined) r.append({ prop, value });
  return r;
}

/**
 * O seletor termina numa tag sem ::before (img, video...). É a tag, e não o fim do nome de uma
 * classe: ".cartao-capa-img" é uma <div> e precisa da reserva da proporção.
 */
const SUBSTITUIDO = /(^|[\s>+~])(img|video|iframe|canvas|svg|picture)([.:#[][^\s>+~]*)?\s*$/i;

const FLEX = (v: string) => ({ '-webkit-box-flex': undefined, '-webkit-flex': v, flex: v });

// ---------------------------------------------------------------------------------------
// O plugin
// ---------------------------------------------------------------------------------------

interface InfoSeletor { posicao?: string; display?: string; direcao?: string; quebra?: string; gap?: { linha: string; coluna: string } }

export function cssLegado(global: MapaDeVariaveis): Plugin {
  return {
    postcssPlugin: 'vision-css-legado',
    OnceExit(root: Root) {
      if (SO_DO_SITE.test((root.source?.input.file ?? '').replace(/\\/g, '/'))) return;
      const arquivo = new Map<string, string>();
      const info = new Map<string, InfoSeletor>();
      const comAntes = new Set<string>();
      const comDepois = new Set<string>();
      // 1ª passada: variáveis do arquivo e o display de cada seletor (fora de @media).
      root.walkRules((r) => {
        if ((r.parent as AtRule | undefined)?.type === 'atrule' && /keyframes/i.test((r.parent as AtRule).name)) return;
        const decls = new Map<string, string>();
        r.each((n) => { if (n.type === 'decl') decls.set(n.prop.toLowerCase(), n.value); });
        for (const [p, v] of decls) if (p.startsWith('--') && !arquivo.has(p)) arquivo.set(p, v);
        for (const s of separar(r.selector, ',')) {
          const base = s.replace(/::?(before|after)$/i, '');
          if (base !== s) (/before$/i.test(s) ? comAntes : comDepois).add(base);
          const atual = info.get(s) ?? {};
          if (decls.has('display') && !atual.display) atual.display = decls.get('display');
          if (decls.has('flex-direction') && !atual.direcao) atual.direcao = decls.get('flex-direction');
          if (decls.has('flex-wrap') && !atual.quebra) atual.quebra = decls.get('flex-wrap');
          if (decls.has('position') && !atual.posicao) atual.posicao = decls.get('position');
          const g = lerGap(decls);
          if (g && !atual.gap) atual.gap = g;
          info.set(s, atual);
        }
      });

      const regras: Rule[] = [];
      root.walkRules((r) => { regras.push(r); });

      for (const r of regras) {
        const pai = r.parent as Container | undefined;
        if (!pai || ((pai as AtRule).type === 'atrule' && /keyframes/i.test((pai as AtRule).name))) continue;

        const decls = new Map<string, string>();
        const varsDaRegra = new Map<string, string>();
        r.each((n) => {
          if (n.type !== 'decl') return;
          decls.set(n.prop.toLowerCase(), n.value);
          if (n.prop.startsWith('--')) varsDaRegra.set(n.prop, n.value);
        });
        const ctx: Contexto = { regra: varsDaRegra, arquivo, global };
        const resolver = (v: string): string => {
          if (!PRECISA_BAIXAR.test(v)) return v;
          const semVar = v.includes('var(') ? resolverVariaveis(v, ctx) : v;
          return semVar === null ? v : baixarFuncoes(semVar);
        };

        // 1. Declarações: inset, place-*, e a cópia já resolvida antes da original.
        r.each((n: ChildNode) => {
          if (n.type !== 'decl') return;
          const d = n as Declaration;
          const prop = d.prop.toLowerCase();
          if (prop.startsWith('--')) return;
          if (prop === 'inset') {
            const p = separar(d.value, ' ');
            const [t, rt = t, b = t, l = rt] = p;
            for (const [lado, valor] of [['top', t], ['right', rt], ['bottom', b], ['left', l]] as const) {
              const reserva = resolver(valor);
              if (reserva !== valor && !PRECISA_BAIXAR.test(reserva)) d.cloneBefore({ prop: lado, value: reserva });
              d.cloneBefore({ prop: lado, value: valor });
            }
            d.remove();
            return;
          }
          if (prop === 'place-items' && !decls.has('align-items')) d.cloneBefore({ prop: 'align-items', value: separar(d.value, ' ')[0] });
          if (prop === 'place-content') {
            const [a, j = a] = separar(d.value, ' ');
            if (!decls.has('align-content')) d.cloneBefore({ prop: 'align-content', value: a });
            if (!decls.has('justify-content')) d.cloneBefore({ prop: 'justify-content', value: j });
          }
          if (prop === 'place-self' && !decls.has('align-self')) d.cloneBefore({ prop: 'align-self', value: separar(d.value, ' ')[0] });
          // width: max-content e parecidos só com prefixo até o Chrome 46.
          if (/^(min-|max-)?(width|height)$/.test(prop) && /^(max|min|fit)-content$/.test(d.value)) { d.cloneBefore({ value: `-webkit-${d.value}` }); return; }
          if (!PRECISA_BAIXAR.test(d.value)) return;
          const novo = resolver(d.value);
          if (novo === d.value || PRECISA_BAIXAR.test(novo)) return;
          const anterior = d.prev();
          if (anterior && anterior.type === 'decl' && anterior.prop.toLowerCase() === prop) return;
          d.cloneBefore({ value: novo });
        });

        // 2. Seletores que o antigo não lê.
        const lista = separar(r.selector, ',');
        const lidos: string[] = [];
        const reescritos: string[] = [];
        const doFoco: string[] = [];
        let mudou = false;
        for (const s of lista) {
          const c = seletorAntigo(s);
          if (!c) { mudou = true; continue; }
          if (!c.reescrito) { lidos.push(c.s); continue; }
          mudou = true;
          (/:focus-visible\b/i.test(s) && !/\.modo-tv\b/.test(s) ? doFoco : reescritos).push(c.s);
        }
        if (mudou) {
          if (lidos.length) r.cloneBefore({ selector: lidos.join(', ') });
          if (reescritos.length) r.cloneBefore({ selector: prender(reescritos.join(', '), 'legado') });
          // O foco na TV tem destaque próprio (.dpad-focused, tv/controle.ts). Com a força do html.legado
          // esta reserva ganhava dele, e a linha escolhida ficava com letra escura em fundo escuro.
          if (doFoco.length) r.cloneBefore({ selector: prender(doFoco.join(', '), 'legado:not(.modo-tv)') });
        }

        // Daqui para baixo, só o que o antigo lê do seletor.
        const selBase = [...lidos, ...reescritos, ...doFoco].join(', ');
        if (!selBase) continue;
        const novas: Rule[] = [];
        const display = decls.get('display') ?? separar(selBase, ',').map((s) => info.get(s)?.display).find(Boolean) ?? '';
        const temGrid = /grid/.test(display) || decls.has('grid-template-columns');
        const g = lerGap(decls) ?? (temGrid ? separar(selBase, ',').map((s) => info.get(s)?.gap).find(Boolean) ?? null : null);
        const gr = g ? { linha: resolver(g.linha), coluna: resolver(g.coluna) } : { linha: '0px', coluna: '0px' };

        // A folha da TV já refez esta caixa: a reserva da do site não vale lá. Sem isto ela ganhava da
        // folha da TV, e os botões dos ajustes do player ficavam grudados uns nos outros.
        const reserva = (sel: string, classe: string, refez: (x: Refeita) => boolean | undefined) => separar(sel, ',').map((s) => {
          const x = global.naTv.get(s.replace(/ > \*.*$/, ''));
          return prender(s, x && refez(x) ? `${classe}:not(.modo-tv)` : classe);
        }).join(', ');
        const semGrid = (sel: string) => reserva(sel, 'sem-grid', (x) => !!x.display);
        const semGap = (sel: string, direcao = '') => reserva(sel, 'sem-gap', (x) => x.gap || (!!x.display && !/flex|grid/.test(x.display)) || (!!x.direcao && !!direcao && x.direcao !== direcao));

        // 3. Grid → flex (html.sem-grid).
        if (temGrid) {
          const colunas = decls.has('grid-template-columns') ? lerFaixas(resolver(decls.get('grid-template-columns')!)) : null;
          const fluxoColuna = /column/.test(decls.get('grid-auto-flow') ?? '');
          const inline = /inline/.test(display);
          const centro = /center/.test(decls.get('place-items') ?? '');
          const umaColuna = !colunas || ('faixas' in colunas && colunas.faixas.length === 1 && colunas.faixas[0].tipo !== 'fixo');
          const cont: Record<string, string | undefined> = {};
          if (/grid/.test(decls.get('display') ?? '') || decls.has('grid-template-columns')) {
            cont.display = inline ? '-webkit-inline-flex' : '-webkit-flex';
            cont['display '] = inline ? 'inline-flex' : 'flex';
          }
          // Moldura com proporção (capa, miniatura): os filhos ficam um por cima do outro, e a reserva
          // da proporção é um ::before. Em coluna, ele empurraria a imagem para baixo; em linha, não.
          const moldura = umaColuna && decls.has('aspect-ratio');
          if (moldura) { cont['-webkit-flex-direction'] = 'row'; cont['flex-direction'] = 'row'; }
          else if (umaColuna && !fluxoColuna) { cont['-webkit-flex-direction'] = 'column'; cont['flex-direction'] = 'column'; }
          else { cont['-webkit-flex-wrap'] = fluxoColuna ? 'nowrap' : 'wrap'; cont['flex-wrap'] = fluxoColuna ? 'nowrap' : 'wrap'; }
          if (centro) {
            cont['-webkit-align-items'] = 'center'; cont['align-items'] = 'center';
            cont['-webkit-justify-content'] = 'center'; cont['justify-content'] = 'center';
          }
          if (decls.has('justify-items') && umaColuna) { const j = decls.get('justify-items')!; cont['-webkit-align-items'] = j; cont['align-items'] = j; }
          if (Object.keys(cont).length) {
            const c = regra(semGrid(selBase), {});
            for (const [p, v] of Object.entries(cont)) if (v) c.append({ prop: p.trim(), value: v });
            novas.push(c);
          }
          const filhos = semGrid(cadaUm(selBase, ' > *:nth-child(n)'));
          if (umaColuna && !fluxoColuna) {
            // Quem diz que é uma coluna só desfaz as larguras das colunas de uma regra anterior (ex.: 3 que
            // viram 1 no @media). Quem não diz deixa a largura e a margem que o filho já tem.
            // (Na moldura com proporção quem manda na largura é a imagem, que a enche.)
            if (!moldura) novas.push(regra(filhos, { ...FLEX('0 0 auto'), ...(colunas ? { width: 'auto', 'margin-right': '0', 'margin-bottom': '0' } : {}) }));
            novas.push(regra(semGrid(cadaUm(selBase, ' > * + *')), { 'margin-top': ehZero(gr.linha) ? undefined : gr.linha }));
          } else if (fluxoColuna) {
            novas.push(regra(semGrid(cadaUm(selBase, ' > * + *')), { 'margin-left': ehZero(gr.coluna) ? undefined : gr.coluna }));
          } else if (colunas && 'auto' in colunas) {
            novas.push(regra(filhos, { ...FLEX('0 0 auto'), width: colunas.auto, 'margin-right': gr.coluna, 'margin-bottom': gr.linha, 'box-sizing': 'border-box' }));
          } else if (colunas && 'faixas' in colunas) {
            const fx = colunas.faixas;
            const n = fx.length;
            const somaFr = fx.reduce((a, f) => a + (f.tipo === 'fr' ? f.fr! : 0), 0) || 1;
            const fixos = fx.filter((f) => f.tipo === 'fixo').map((f) => f.valor!);
            const resto = `(100% - ${n - 1} * ${gr.coluna}${fixos.length ? ` - ${fixos.join(' - ')}` : ''})`;
            novas.push(regra(filhos, { 'margin-right': gr.coluna, 'margin-bottom': gr.linha, 'box-sizing': 'border-box', 'min-width': '0' }));
            fx.forEach((f, k) => {
              const sel = semGrid(cadaUm(selBase, ` > *:nth-child(${n}n+${k + 1})`));
              const ultimo = k === n - 1 ? '0' : undefined;
              if (f.tipo === 'fr') novas.push(regra(sel, { ...FLEX('0 0 auto'), width: `calc(${resto} * ${Math.round((f.fr! / somaFr) * 10000) / 10000}${n > 1 ? ' - 1px' : ''})`, 'margin-right': ultimo }));
              else if (f.tipo === 'fixo') novas.push(regra(sel, { ...FLEX('0 0 auto'), width: f.valor, 'margin-right': ultimo }));
              else novas.push(regra(sel, { ...FLEX('0 0 auto'), 'margin-right': ultimo }));
            });
          }
        }

        // Quem tira do grid (display: none, block...) um elemento que outra regra pôs nele: a do grid ganhou
        // força com o html.sem-grid, e esta precisa ganhar a mesma. Sem isto, "Selecione um canal" aparecia
        // por trás dos canais da TV.
        if (/^(none|block|inline|inline-block)$/i.test(decls.get('display') ?? '')) {
          const saem = separar(selBase, ',').filter((s) => !PSEUDO_ELEMENTO.test(s) && global.grades.some((g) => g.every((c) => classesDoFim(s).includes(c))));
          if (saem.length) novas.push(regra(prender(saem.join(', '), 'sem-grid'), { display: decls.get('display') }));
        }

        // Filhos que ocupam a linha inteira do grid.
        const gc = decls.get('grid-column') ?? decls.get('grid-area') ?? '';
        if (/-1|span\s*([2-9]|\d\d)|\/\s*span/.test(gc)) {
          novas.push(regra(prender(selBase, 'sem-grid'), { ...FLEX('0 0 100%'), width: '100%', 'max-width': '100%', 'margin-right': '0' }));
        }

        // 4. Gap no flex (html.sem-gap): vira margem entre os filhos.
        if (!temGrid && g && /flex|^$/.test(display) && !/^(block|inline|none|contents|table)/.test(display)) {
          const direcao = decls.get('flex-direction') ?? separar(selBase, ',').map((s) => info.get(s)?.direcao).find(Boolean) ?? 'row';
          const quebra = decls.get('flex-wrap') ?? separar(selBase, ',').map((s) => info.get(s)?.quebra).find(Boolean) ?? 'nowrap';
          if (/wrap/.test(quebra) && !/nowrap/.test(quebra)) {
            novas.push(regra(semGap(cadaUm(selBase, ' > *'), direcao), {
              'margin-right': ehZero(gr.coluna) ? undefined : gr.coluna,
              'margin-bottom': ehZero(gr.linha) ? undefined : gr.linha,
            }));
          } else if (/column/.test(direcao)) {
            if (!ehZero(gr.linha)) novas.push(regra(semGap(cadaUm(selBase, ' > * + *'), direcao), { [/reverse/.test(direcao) ? 'margin-bottom' : 'margin-top']: gr.linha }));
          } else if (!ehZero(gr.coluna)) {
            novas.push(regra(semGap(cadaUm(selBase, ' > * + *'), direcao), { [/reverse/.test(direcao) ? 'margin-right' : 'margin-left']: gr.coluna }));
          }
        }

        // 4b. O mínimo automático do flex (html.sem-min). No navegador de hoje um item de flex nunca
        // encolhe menos que o seu conteúdo; no Chromium 38 encolhe até zero: as linhas de canal
        // ficavam com 19 px, umas sobre as outras, e os textos saíam dos botões. Quem pede para
        // encolher (min-width, overflow, largura máxima) continua encolhendo.
        const FORTE = 'sem-min.sem-min.sem-min';
        if (!temGrid && /flex/.test(display) && (decls.has('display') || decls.has('flex-direction') || decls.has('flex-wrap'))) {
          const direcao = decls.get('flex-direction') ?? separar(selBase, ',').map((s) => info.get(s)?.direcao).find(Boolean) ?? 'row';
          const quebra = decls.get('flex-wrap') ?? separar(selBase, ',').map((s) => info.get(s)?.quebra).find(Boolean) ?? 'nowrap';
          if (/column/.test(direcao)) novas.push(regra(prender(cadaUm(selBase, ' > *'), 'sem-min'), { '-webkit-flex-shrink': '0', 'flex-shrink': '0' }));
          else if (!/^wrap/.test(quebra)) novas.push(regra(prender(cadaUm(selBase, ' > *'), 'sem-min'), { 'min-width': '-webkit-min-content' }));
        }
        const semPseudo = cadaUm(selBase, '');
        if (semPseudo) {
          const corta = (p: string) => /hidden|auto|scroll|clip/.test(`${decls.get('overflow') ?? ''} ${decls.get(p) ?? ''}`);
          const solto: Record<string, string | undefined> = {};
          if (decls.has('min-width')) solto['min-width'] = resolver(decls.get('min-width')!);
          else if (corta('overflow-x') || /^100%$/.test(decls.get('width') ?? '') || /\d/.test(decls.get('max-width') ?? '')) solto['min-width'] = '0';
          else {
            // Largura certa em px: o conteúdo não a aumenta (um nome comprido alargava o cartão).
            const px = /^([\d.]+)px$/.exec(resolver(decls.get('width') ?? ''));
            if (px) solto['min-width'] = parseFloat(px[1]) <= 120 ? `${px[1]}px` : '0';
          }
          if (!decls.has('flex') && !decls.has('flex-shrink') && (corta('overflow-y') || /^0/.test(decls.get('min-height') ?? ''))) { solto['-webkit-flex-shrink'] = '1'; solto['flex-shrink'] = '1'; }
          if (Object.keys(solto).length) novas.push(regra(prender(semPseudo, FORTE), solto));
        }

        // Margem automática (empurra para o canto) não pode perder para a margem do gap.
        const margem = decls.get('margin') ?? '';
        const autoEsq = /auto/.test(decls.get('margin-left') ?? '') || /^(\S+\s+auto|\S+\s+\S+\s+\S+\s+auto)$/.test(margem.trim()) || margem.trim() === 'auto';
        const autoTopo = /auto/.test(decls.get('margin-top') ?? '') || /^auto/.test(margem.trim());
        if (autoEsq || autoTopo) {
          novas.push(regra(prender(selBase, 'legado'), {
            'margin-left': autoEsq ? 'auto !important' : undefined,
            'margin-top': autoTopo ? 'auto !important' : undefined,
          }));
        }

        // 5. aspect-ratio → padding no ::before (html.sem-aspect). Se a tela já usa o ::after do
        // elemento (degradê, moldura), o ::before basta: só falta o elemento conter o float.
        // Sem a reserva, a capa fica com 3 px de altura e as fileiras parecem vazias.
        const ar = decls.get('aspect-ratio');
        if (ar && !/^auto$/.test(decls.get('height') ?? 'auto')) {
          // altura declarada: a proporção não manda.
        } else if (ar) {
          const m = /^\s*([\d.]+)\s*(?:\/\s*([\d.]+))?\s*$/.exec(resolver(ar));
          const emColuna = /flex/.test(display) && /column/.test(decls.get('flex-direction') ?? '');
          const alvos = emColuna ? [] : separar(selBase, ',').filter((s) => !SUBSTITUIDO.test(s) && !/::?(before|after)\s*$/i.test(s) && !comAntes.has(s));
          if (m && alvos.length) {
            const proporcao = (parseFloat(m[2] ?? '1') / parseFloat(m[1])) * 100;
            novas.push(regra(prender(cadaUm(alvos.join(', '), '::before'), 'sem-aspect'), {
              content: "''", float: 'left', width: '0', 'padding-top': `${Math.round(proporcao * 1000) / 1000}%`,
            }));
            const livres = alvos.filter((s) => !comDepois.has(s));
            const ocupados = alvos.filter((s) => comDepois.has(s));
            if (livres.length) novas.push(regra(prender(cadaUm(livres.join(', '), '::after'), 'sem-aspect'), { content: "''", display: 'table', clear: 'both' }));
            // A imagem enche a moldura. Com a altura vinda do ::before, "height: 100%" não vale nada
            // no navegador antigo. Os quadrados são logotipos, com tamanho próprio.
            const comPosicao = alvos.filter((s) => /relative|absolute|fixed/.test(decls.get('position') ?? info.get(s)?.posicao ?? ''));
            if (proporcao !== 100 && comPosicao.length) {
              novas.push(regra(prender(cadaUm(comPosicao.join(', '), ' > img'), 'sem-aspect'), {
                position: 'absolute', top: '0', left: '0', width: '100%', height: '100%',
              }));
            }
            if (ocupados.length && !/hidden|auto|scroll/.test(decls.get('overflow') ?? '')) novas.push(regra(prender(ocupados.join(', '), 'sem-aspect'), { overflow: 'hidden' }));
          }
        }

        // As regras novas vêm logo depois da original (mesmo @media, mesma ordem).
        let depois: ChildNode = r;
        for (const nova of novas) {
          if (nova.nodes.length === 0 || !nova.selector.trim()) continue;
          depois.after(nova);
          depois = nova;
        }
      }

      // 6. O minificador (Lightning CSS) junta as duas declarações destas propriedades e fica só com a de
      // var(): no navegador antigo o texto perdia a cor. A reserva vai para uma regra antes, com um
      // seletor a mais ("._", que não existe) para ele não juntar as regras. A força não muda.
      root.walkRules((r) => {
        if ((r.parent as AtRule | undefined)?.type === 'atrule' && /keyframes/i.test((r.parent as AtRule).name)) return;
        const reservas: Declaration[] = [];
        r.each((n) => {
          const antes = n.prev();
          if (n.type === 'decl' && JUNTA.test(n.prop) && PRECISA_BAIXAR.test(n.value) && antes?.type === 'decl' && antes.prop === n.prop) reservas.push(antes);
        });
        if (reservas.length) r.before(postcss.rule({ selector: `${r.selector}, ._`, nodes: reservas }));
      });
    },
  };
}
