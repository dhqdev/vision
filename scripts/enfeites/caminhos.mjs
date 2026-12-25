/**
 * Escreve frontend/src/styles/tv-caminhos.css: o caminho de cada coisa que cai (ou sobe, ou voa) na TV.
 *   node scripts/enfeites/caminhos.mjs
 *
 * Cada peça tem uma animação só, com o caminho e o jeito dela no ar juntos: a neve desce e balança, a
 * folha desce e vira. Com duas animações (uma peça dentro da outra), cada uma era uma camada a mais na
 * placa de vídeo da TV, e cada volta curta acordava a página. As curvas viram uns tantos pontos em linha reta.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const n = (v, casas = 2) => String(+v.toFixed(casas) || 0);
const px = (v) => (Math.round(v) ? `${Math.round(v)}px` : '0');
const seno = (voltas, t) => Math.sin(2 * Math.PI * voltas * t);
const desce = (t, de = -70) => de + (1100 - de) * t;
const saida = [];
/** `partes`: em quantos pedaços a volta se divide; `f(t)`: o que vale em cada ponto, de 0 a 1. */
const caminho = (nome, partes, f) => saida.push(`@-webkit-keyframes ct-${nome} {\n${Array.from({ length: partes + 1 }, (_, i) => `  ${n((100 * i) / partes)}% { ${f(i / partes)} }`).join('\n')}\n}`, `.ct-${nome} { -webkit-animation-name: ct-${nome}; }`);
/** O mesmo caminho e o espelho dele. */
const dos2 = (nome, partes, f) => { caminho(`${nome}-1`, partes, (t) => f(t, 1)); caminho(`${nome}-2`, partes, (t) => f(t, -1)); };
/** Passa pelos pontos da lista (a volta fecha no primeiro), devagar perto de cada um. */
const entre = (lista, t) => { const k = t * lista.length, i = Math.floor(k) % lista.length, u = (1 - Math.cos(Math.PI * (k - Math.floor(k)))) / 2; return lista[i].map((a, j) => a + (lista[(i + 1) % lista.length][j] - a) * u); };
const reta = (pontos, t) => { const i = Math.max(1, pontos.findIndex(([q]) => t <= q)), [t0, a] = pontos[i - 1], [t1, b] = pontos[i]; return a + ((b - a) * (t - t0)) / (t1 - t0); };

dos2('neva', 16, (t, s) => `transform: translate3d(${px(s * 24 * seno(2, t))}, ${px(desce(t, -300))}, 0.01px);`);
dos2('gira', 1, (t, s) => `transform: translate3d(0, ${px(desce(t))}, 0.01px) rotate(${s * 720 * t}deg);`);
dos2('balanca', 24, (t, s) => `transform: translate3d(${px(s * 13 * seno(3, t))}, ${px(desce(t))}, 0.01px) rotate(${n(s * 14 * seno(3, t), 1)}deg);`);
// A pétala e a folha descem varrendo o ar: viram, mostram o lado fino e viram de novo.
const FOLHA = [[0, 0, -20, 1], [26, 6, 48, 0.38], [0, 0, 110, 1], [-26, 6, 48, 0.38]];
dos2('folha', 32, (t, s) => { const [x, y, r, e] = entre(FOLHA, (t * 4) % 1); return `transform: translate3d(${px(s * x)}, ${px(desce(t) + y)}, 0.01px) rotate(${n(s * r, 0)}deg) scale(1, ${n(e)});`; });
// O papel picado gira e vira ao mesmo tempo.
dos2('papel', 16, (t, s) => { const q = Math.round(t * 16); return `transform: translate3d(0, ${px(desce(t))}, 0.01px) rotate(${s * (360 * Math.floor(q / 4) + [0, 80, 170, 270][q % 4])}deg) scale(1, ${q % 2 ? 0.12 : 1});`; });
caminho('pisca', 22, (t) => { const aceso = Math.round(t * 22) % 2; return `opacity: ${aceso ? 1 : 0.35}; transform: translate3d(0, ${px(desce(t))}, 0.01px) scale(${aceso ? '1, 1' : '0.55, 0.55'});`; });
dos2('sobe', 24, (t, s) => `transform: translate3d(${px(s * 13 * seno(3, t))}, ${px(1100 - 1240 * t)}, 0.01px) rotate(${n(s * 14 * seno(3, t), 1)}deg);`);
caminho('brasa', 20, (t) => `opacity: ${n(reta([[0, 0], [0.1, 1], [0.55, 0.85], [1, 0]], t))}; transform: translate3d(${px(9 * seno(2.5, t))}, ${px(reta([[0, 1085], [0.1, 1030], [0.55, 780], [1, 530]], t))}, 0.01px);`);
// Quem voa atravessa a tela de lado; as asas (outra animação, dentro) batem umas vezes e planam.
dos2('voa', 16, (t, s) => `transform: translate3d(${px(s > 0 ? -90 + 2100 * t : 2010 - 2100 * t)}, ${px(26 * seno(2, t))}, 0.01px);`);
caminho('bate', 14, (t) => { const q = Math.round(t * 14); return `transform: translateZ(0.01px) scale(${q < 11 && q % 2 ? 0.35 : 1}, 1);`; });
// O trenó cruza o céu e some; o resto da volta é a espera até passar de novo.
const PASSA = 0.19;
saida.push(`@-webkit-keyframes ct-treno {\n${Array.from({ length: 15 }, (_, i) => { const t = i / 14; return `  ${n(100 * PASSA * t)}% { transform: translate3d(${px(-600 + 2560 * t)}, ${px(34 - 54 * Math.sin(Math.PI * t) + 9 * seno(3.5, t))}, 0.01px) rotate(${n(-1.6 * Math.cos(2 * Math.PI * 3.5 * t), 1)}deg); }`; }).join('\n')}\n  100% { transform: translate3d(1960px, 34px, 0.01px) rotate(0deg); }\n}`);
// As luzinhas do Natal, em três grupos, numa volta de 24 segundos: uma onda, todas juntas, e se revezando depressa.
for (let g = 0; g < 3; g++) {
  const pontos = Array.from({ length: 49 }, (_, i) => { const s = (i % 48) / 2, onda = Math.max(0, Math.cos((2 * Math.PI * (s - g)) / 3)) ** 1.6, juntas = (0.5 - 0.5 * Math.cos((2 * Math.PI * (s - 12)) / 3)) ** 1.2; return [(100 * i) / 48, s < 12 ? 0.12 + 0.88 * onda : s < 18 ? 0.12 + 0.88 * juntas : Math.floor(s) % 3 === g ? 0.1 : 1]; });
  const ficam = [pontos[0]];
  pontos.slice(1, -1).forEach(([x, v], i) => { const [x0, v0] = ficam[ficam.length - 1], [x2, v2] = pontos[i + 2]; if (Math.abs(v0 + ((v2 - v0) * (x - x0)) / (x2 - x0) - v) > 0.03) ficam.push([x, v]); });
  ficam.push(pontos[48]);
  saida.push(`@-webkit-keyframes ct-festa-${g + 1} {\n${ficam.map(([x, v]) => `  ${n(x, 1)}% { opacity: ${n(v)}; }`).join('\n')}\n}`);
}
const arquivo = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/src/styles/tv-caminhos.css');
fs.writeFileSync(arquivo, `/* Escrito por scripts/enfeites/caminhos.mjs: mude lá. Os caminhos do que se mexe nos enfeites da TV (tv-epoca.css). */\n${saida.join('\n')}\n`);
console.log(`${saida.length} regras, ${(fs.statSync(arquivo).size / 1024).toFixed(1)} KB`);
