/**
 * O desenho da marca do Vision: folhas de luz empilhadas em espiral, cada uma um pouco menor e
 * mais girada que a de baixo, do azul ao rosa, com um ponto de luz no centro. É um olho, uma lente
 * e uma galáxia ao mesmo tempo. Daqui saem o componente do site, o favicon e todos os ícones
 * (gerar.mjs); quem muda a marca muda só aqui.
 */
const n = (v) => String(+v.toFixed(2)).replace(/^(-?)0\./, '$1.');
const cor = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = cor(a), y = cor(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const rampa = (cs, t) => { const x = Math.max(0, Math.min(1, t)) * (cs.length - 1), i = Math.min(cs.length - 2, Math.floor(x)); return mix(cs[i], cs[i + 1], x - i); };
const polar = (r, graus) => [r * Math.cos(graus * Math.PI / 180), r * Math.sin(graus * Math.PI / 180)];

const QUANTAS = 8;
/** Metade da largura e da altura da folha de fora, e o arredondado das pontas dela. */
const LARGURA = 34.4, ALTURA = 21.4, PONTA = 1.6;
/** A folha de fora sobe para a direita; cada uma de dentro gira mais isto. */
export const INICIO = -28, GIRO = 21;
/** De que lado vem a luz (graus) e as cores do lado claro e do escuro, da folha de fora à do centro. */
const LUZ = 135;
const CLARO = ['#63e6ff', '#4f9dff', '#7c86ff', '#b06cff', '#ee6ff0', '#ffc2f2'];
const ESCURO = ['#6a22e0', '#5b21d6', '#7a1fd0', '#a81bb4', '#e0267f', '#ff86bd'];

/** Uma folha deitada, com o centro em (0, 0): dois arcos e as pontas arredondadas. */
function folha(a, b, rp) {
  const r = (a * a + b * b) / (2 * b), cy = r - b;
  const x = Math.sqrt((r - rp) ** 2 - cy * cy), tx = n(x + (x / (r - rp)) * rp), ty = n((cy / (r - rp)) * rp);
  const R = n(r), P = n(rp);
  return `M-${tx}-${ty}A${R} ${R} 0 0 1 ${tx}-${ty}A${P} ${P} 0 0 1 ${tx} ${ty}A${R} ${R} 0 0 1-${tx} ${ty}A${P} ${P} 0 0 1-${tx}-${ty}Z`;
}

/** As folhas, da de fora para a de dentro. `luz`: o começo e o fim do degradê, no espaço da folha (sem o giro). */
export const FOLHAS = Array.from({ length: QUANTAS }, (_, k) => {
  const t = k / (QUANTAS - 1), s = k ? 0.8 * 0.825 ** (k - 1) : 1, giro = INICIO + k * GIRO;
  const a = LARGURA * s, b = (ALTURA + (LARGURA * 0.98 - ALTURA) * 0.75 * t) * s, de = polar(a * 0.98, LUZ + 180 - giro), ate = polar(a * 0.98, LUZ - giro);
  const claro = rampa(CLARO, t), escuro = rampa(ESCURO, t);
  return {
    d: folha(a, b, Math.max(0.35, PONTA * s)), giro, luz: [...de, ...ate].map((v) => +v.toFixed(2)),
    cores: [claro, mix(claro, escuro, 0.5), escuro],
    // A sombra tem a cor da folha de baixo, escurecida: no rosa ela é vinho, no azul é anil.
    sombra: k ? mix(rampa(ESCURO, t - 0.14), '#14063f', 0.55) : '', traco: +(0.9 * (0.5 + s / 2)).toFixed(2),
  };
});
export const NUCLEO = 5.4, HALO = 13;

const degrade = (id, luz, pontos) => `<linearGradient id="${id}" x1="${luz[0]}" y1="${luz[1]}" x2="${luz[2]}" y2="${luz[3]}" gradientUnits="userSpaceOnUse">${pontos}</linearGradient>`;
const pontos = (lista) => lista.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${a}"`}/>`).join('');
const circular = (id, r, lista) => `<radialGradient id="${id}" cx="0" cy="0" r="${r}" gradientUnits="userSpaceOnUse">${pontos(lista)}</radialGradient>`;
/** O halo e o núcleo: as cores deles, para o componente e para os arquivos. */
export const LUZ_HALO = [['0', '#fff', 0.9], ['.42', '#ffbdf3', 0.52], ['1', '#b45cff', 0]], LUZ_NUCLEO = [['.55', '#fff'], ['1', '#ffe9fb']];

/** Por dentro do <svg>: os degradês e as peças. `id`: o começo dos ids; `classes`: com as peças que a animação mexe. */
export function miolo({ id = 'v', classes = false } = {}) {
  const c = (nome, k) => (classes ? ` class="${nome}"${k === undefined ? '' : ` style="--k:${k}"`}` : '');
  const defs = FOLHAS.map((f, k) => degrade(`${id}${k}`, f.luz, pontos([['.1', f.cores[0]], ['.55', f.cores[1]], ['.95', f.cores[2]]]))
    + (k ? degrade(`${id}b${k}`, f.luz, pontos([['.05', '#fff', 0.55], ['.62', '#fff', 0]])) : '')).join('')
    + circular(`${id}h`, HALO, LUZ_HALO) + circular(`${id}n`, NUCLEO, LUZ_NUCLEO);
  const pecas = FOLHAS.map((f, k) => `<g${c('marca-folha', k)}>`
    + (k ? `<path d="${f.d}" transform="translate(.35 .7) rotate(${f.giro})" fill="${f.sombra}" stroke="${f.sombra}" stroke-width="${f.traco}" opacity=".6"/>` : '')
    + `<path d="${f.d}" transform="rotate(${f.giro})" fill="url(#${id}${k})"${k ? ` stroke="url(#${id}b${k})" stroke-width=".45"` : ''}/></g>`).join('');
  return `<defs>${defs}</defs><g transform="translate(32 32)"><g${c('marca-olho')}>${pecas}</g>`
    + `${classes ? `<g transform="rotate(${INICIO})"><path class="marca-onda" d="${FOLHAS[0].d}" fill="none" stroke="#b796ff" opacity="0"/></g>` : ''}`
    + `<g${c('marca-luz')}><circle${c('marca-halo')} r="${HALO}" fill="url(#${id}h)"/><circle r="${NUCLEO}" fill="url(#${id}n)"/></g></g>`;
}
export const svg = ({ tamanho, atributos = '', antes = '', escala = 1, ...op } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"${tamanho ? ` width="${tamanho}" height="${tamanho}"` : ''}${atributos}>${antes}`
  + `${escala === 1 ? miolo(op) : `<g transform="translate(${n(32 - 32 * escala)} ${n(32 - 32 * escala)}) scale(${escala})">${miolo(op)}</g>`}</svg>`;

/** Em uma cor só (o ícone pequeno dos avisos do Android): a folha cheia, com a espiral vazada. */
export function umaCor({ tamanho = 96, cor: c = '#fff' } = {}) {
  const vaos = [1, 3].map((k, i) => `<path d="${FOLHAS[k].d}" transform="rotate(${FOLHAS[k].giro})" fill="#fff" stroke="#000" stroke-width="${[3.6, 3][i]}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-34 -34 68 68" width="${tamanho}" height="${tamanho}"><defs><mask id="m" maskUnits="userSpaceOnUse" x="-34" y="-34" width="68" height="68">`
    + `<path d="${FOLHAS[0].d}" transform="rotate(${INICIO})" fill="#fff"/>${vaos}<circle r="11" fill="#000"/><circle r="6.8" fill="#fff"/></mask></defs><rect x="-34" y="-34" width="68" height="68" fill="${c}" mask="url(#m)"/></svg>`;
}
