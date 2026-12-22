/**
 * As unidades da tela (vh, vw) com o zoom do modo TV.
 *
 * O modo TV encolhe a página com `zoom` no <html> (área de 1920 x 1080, ver
 * ajustarEscala em tv.ts), mas `100vh` continua sendo a altura da janela, e o
 * zoom encolhe essa altura de novo: numa TV de 1280 x 720, `100vh` ocupava só
 * 2/3 da tela. Aqui cada vh/vw das folhas de estilo vira px da área (1vh =
 * 10,8px, 1vw = 19,2px), na própria regra, e as medidas dos @media acompanham o
 * zoom (senão uma TV de 1280 ganhava as regras de tablet). As folhas que chegam depois (telas
 * carregadas sob demanda) passam pelo mesmo ajuste.
 */

const VH = 10.8;
const VW = 19.2;
const TEM_UNIDADE = /\d[dsl]?(vh|vw|vmin|vmax)\b/;
const UNIDADE = /(-?\d*\.?\d+)[dsl]?(vh|vw|vmin|vmax)\b/g;

function emPx(valor: string): string {
  return valor.replace(UNIDADE, (_m, n: string, u: string) => {
    const fator = u === 'vh' || u === 'vmin' ? VH : VW;
    return `${Math.round(parseFloat(n) * fator * 100) / 100}px`;
  });
}

type RegraComEstilo = CSSRule & { style?: CSSStyleDeclaration; cssRules?: CSSRuleList; media?: MediaList };
let zoom = 1;

function ajustarRegras(regras: CSSRuleList | undefined): void {
  if (!regras) return;
  for (let i = 0; i < regras.length; i++) {
    const r = regras[i] as RegraComEstilo;
    const st = r.style;
    if (st && TEM_UNIDADE.test(st.cssText)) {
      const trocas: [string, string, string][] = [];
      for (let k = 0; k < st.length; k++) {
        const prop = st[k];
        const valor = st.getPropertyValue(prop);
        if (TEM_UNIDADE.test(valor)) trocas.push([prop, emPx(valor), st.getPropertyPriority(prop)]);
      }
      for (const [prop, valor, prioridade] of trocas) st.setProperty(prop, valor, prioridade);
    }
    // @media (max-width: 900px): a conta é com a janela de verdade, então a medida encolhe junto com o zoom.
    if (r.media && /\d\s*px/.test(r.media.mediaText)) {
      r.media.mediaText = r.media.mediaText.replace(/(\d*\.?\d+)\s*px/g, (_m, n: string) => `${Math.round(parseFloat(n) * zoom * 100) / 100}px`);
    }
    if (r.cssRules) ajustarRegras(r.cssRules);
  }
}

type NoComFolha = (HTMLLinkElement | HTMLStyleElement) & { __visionVh?: boolean };

function ajustarFolha(no: NoComFolha): void {
  if (no.__visionVh) return;
  const folha = no.sheet as CSSStyleSheet | null;
  if (!folha) return;
  let regras: CSSRuleList | undefined;
  // Folha de outro endereço (fontes do Google): o navegador não deixa ler. Não usa vh.
  try { regras = folha.cssRules; } catch { return; }
  no.__visionVh = true;
  ajustarRegras(regras);
}

function ajustarNo(no: Node): void {
  const el = no as NoComFolha;
  if (el.tagName === 'STYLE') { ajustarFolha(el); return; }
  if (el.tagName === 'LINK' && /stylesheet/i.test((el as HTMLLinkElement).rel)) {
    if (el.sheet) ajustarFolha(el);
    else el.addEventListener('load', () => ajustarFolha(el));
  }
}

let ligado = false;

/** Liga o ajuste (só no navegador da TV; no app a tela já tem 1920 de largura e não há zoom). */
export function ajustarVhNaTv(escala: number): void {
  if (ligado || typeof document === 'undefined') return;
  ligado = true;
  zoom = escala;
  const nos = document.querySelectorAll('link[rel~="stylesheet"], style');
  for (let i = 0; i < nos.length; i++) ajustarNo(nos[i]);
  if (typeof MutationObserver !== 'function') return;
  new MutationObserver((mudancas) => {
    for (const m of mudancas) {
      for (let i = 0; i < m.addedNodes.length; i++) ajustarNo(m.addedNodes[i]);
    }
  }).observe(document.head, { childList: true });
}
