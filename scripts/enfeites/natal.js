/**
 * Os desenhos do Natal (o festão, as luzinhas, a neve em cima dos cartões, o trenó e a vila), feitos
 * num canvas. Quem os abre num navegador e grava as imagens é o gerar.mjs, nesta pasta.
 * Nada aqui usa Math.random: a mesma semente dá sempre a mesma imagem.
 */
function sorteio(semente) { let s = semente >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const GR = Math.PI / 180;
const tela = (l, a, k = 1) => { const cv = document.createElement('canvas'); cv.width = Math.round(l * k); cv.height = Math.round(a * k); const c = cv.getContext('2d'); c.scale(k, k); return [cv, c]; };

/* ───── O festão: um arco de galhos de pinheiro que se repete ───── */
const F = { l: 480, a: 96, y0: 2, cai: 18 };
const arco = (x) => { const u = (((x % F.l) + F.l) % F.l) / F.l * 2 - 1; return F.y0 + F.cai * (1 - u * u); };
const inclina = (x) => { const d = 1; return Math.atan2(arco(x + d) - arco(x - d), 2 * d); };
const VERDES = [['#05160b', '#071d10', '#0a2715'], ['#0e3a1b', '#124722', '#185428'], ['#1c6630', '#25793a', '#2f8a46'], ['#3f9c55', '#57b06a', '#79c587']];

/** Um raminho: a haste com as agulhas dos dois lados, da ponta para trás. */
function raminho(c, r, x, y, ang, tam, cores, grosso, neve) {
  const n = Math.round(tam / 1.25);
  for (let i = 0; i < n; i++) {
    const t = i / n, bx = x + Math.cos(ang) * tam * t, by = y + Math.sin(ang) * tam * t;
    for (const lado of [-1, 1]) {
      const larg = (1 - t * 0.55) * 13 * (0.55 + r() * 0.75), a = ang + lado * (14 + r() * 58) * GR, dobra = (r() - 0.5) * 3;
      c.strokeStyle = r() < neve ? `rgba(238, 247, 255, ${0.4 + r() * 0.4})` : cores[(r() * cores.length) | 0];
      c.lineWidth = grosso * (0.7 + r() * 0.55);
      c.beginPath(); c.moveTo(bx + (r() - 0.5) * 2, by + (r() - 0.5) * 2);
      c.quadraticCurveTo(bx + Math.cos(a) * larg * 0.5 + dobra, by + Math.sin(a) * larg * 0.5 - dobra, bx + Math.cos(a) * larg, by + Math.sin(a) * larg + larg * 0.14);
      c.stroke();
    }
  }
}
function bola(c, x, y, r, cor, r0) {
  // o ganchinho e a tampa dourada
  c.strokeStyle = '#d9b45a'; c.lineWidth = 1.2; c.beginPath(); c.arc(x, y - r - 3.4, 2, 0, 7); c.stroke();
  c.fillStyle = '#c99a35'; c.fillRect(x - 2.8, y - r - 2.4, 5.6, 3.6); c.fillStyle = '#f7dc93'; c.fillRect(x - 2.8, y - r - 2.4, 2, 3.6);
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.02);
  g.addColorStop(0, cor[0]); g.addColorStop(0.42, cor[1]); g.addColorStop(0.82, cor[2]); g.addColorStop(1, cor[3]);
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  // a luz de baixo e o brilho da janela
  c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = r * 0.12; c.beginPath(); c.arc(x, y, r * 0.8, 20 * GR, 80 * GR); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.ellipse(x - r * 0.36, y - r * 0.42, r * 0.24, r * 0.15, -35 * GR, 0, 7); c.fill();
  c.fillStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.arc(x - r * 0.05, y - r * 0.62, r * 0.07, 0, 7); c.fill();
}
const BOLAS = { rubi: ['#ff9aa0', '#e3202f', '#9c0f1f', '#5d0713'], ouro: ['#fff6d2', '#f2bd45', '#b5771a', '#6e430a'], prata: ['#ffffff', '#c9d6e6', '#7f93ad', '#49586d'], azul: ['#b9e2ff', '#2f8be0', '#17509a', '#0a2a5c'] };
const ONDE = [[64, 'ouro', 8.5, 4], [121, 'rubi', 11.5, 5], [178, 'prata', 7.5, 3], [240, 'ouro', 12.5, 5], [300, 'azul', 8, 4], [359, 'rubi', 11, 6], [417, 'ouro', 8, 4]];

function folhaDeAzevinho(c, x, y, ang, t) {
  c.save(); c.translate(x, y); c.rotate(ang);
  const g = c.createLinearGradient(0, -t * 0.4, 0, t * 0.4); g.addColorStop(0, '#3fa45c'); g.addColorStop(0.5, '#1c7039'); g.addColorStop(1, '#0d4421');
  c.fillStyle = g; c.beginPath(); c.moveTo(0, 0);
  c.quadraticCurveTo(t * 0.14, -t * 0.16, t * 0.2, -t * 0.34); c.quadraticCurveTo(t * 0.34, -t * 0.2, t * 0.48, -t * 0.38); c.quadraticCurveTo(t * 0.6, -t * 0.2, t * 0.76, -t * 0.27); c.quadraticCurveTo(t * 0.84, -t * 0.1, t, 0);
  c.quadraticCurveTo(t * 0.84, t * 0.1, t * 0.76, t * 0.27); c.quadraticCurveTo(t * 0.6, t * 0.2, t * 0.48, t * 0.38); c.quadraticCurveTo(t * 0.34, t * 0.2, t * 0.2, t * 0.34); c.quadraticCurveTo(t * 0.14, t * 0.16, 0, 0);
  c.fill(); c.strokeStyle = 'rgba(200,240,210,.55)'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(1, 0); c.lineTo(t * 0.94, 0); c.stroke(); c.restore();
}
/** O laço de fita vermelha, na emenda de dois arcos. */
function laco(c, x, y, t) {
  const fita = (a, b) => { const g = c.createLinearGradient(x, y - t * 0.5, x, y + t * 0.6); g.addColorStop(0, a); g.addColorStop(0.55, b); g.addColorStop(1, '#7c0d1b'); return g; };
  c.save(); c.lineJoin = 'round';
  // as pontas
  for (const l of [-1, 1]) {
    c.fillStyle = fita('#ef3340', '#c5162a'); c.beginPath(); c.moveTo(x + l * t * 0.06, y);
    c.bezierCurveTo(x + l * t * 0.18, y + t * 0.32, x + l * t * 0.3, y + t * 0.5, x + l * t * 0.34, y + t * 0.95);
    c.lineTo(x + l * t * 0.46, y + t * 0.76); c.lineTo(x + l * t * 0.62, y + t * 0.86); c.bezierCurveTo(x + l * t * 0.54, y + t * 0.45, x + l * t * 0.36, y + t * 0.2, x + l * t * 0.14, y - t * 0.04); c.fill();
    c.strokeStyle = 'rgba(255,214,120,.9)'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(x + l * t * 0.17, y + t * 0.12); c.bezierCurveTo(x + l * t * 0.36, y + t * 0.3, x + l * t * 0.5, y + t * 0.5, x + l * t * 0.56, y + t * 0.82); c.stroke();
  }
  // as alças
  for (const l of [-1, 1]) {
    c.fillStyle = fita('#ff5560', '#d11a2d'); c.beginPath(); c.moveTo(x, y);
    c.bezierCurveTo(x + l * t * 0.24, y - t * 0.62, x + l * t * 0.98, y - t * 0.66, x + l * t * 0.94, y - t * 0.1);
    c.bezierCurveTo(x + l * t * 0.94, y + t * 0.36, x + l * t * 0.3, y + t * 0.3, x, y); c.fill();
    c.fillStyle = 'rgba(90,5,18,.62)'; c.beginPath(); c.moveTo(x + l * t * 0.16, y - t * 0.04); c.bezierCurveTo(x + l * t * 0.36, y - t * 0.34, x + l * t * 0.78, y - t * 0.36, x + l * t * 0.78, y - t * 0.08); c.bezierCurveTo(x + l * t * 0.76, y + t * 0.14, x + l * t * 0.38, y + t * 0.12, x + l * t * 0.16, y - t * 0.04); c.fill();
    c.strokeStyle = 'rgba(255,214,120,.95)'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(x + l * t * 0.12, y - t * 0.2); c.bezierCurveTo(x + l * t * 0.36, y - t * 0.58, x + l * t * 0.92, y - t * 0.54, x + l * t * 0.87, y - t * 0.08); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x + l * t * 0.32, y - t * 0.44); c.quadraticCurveTo(x + l * t * 0.58, y - t * 0.56, x + l * t * 0.78, y - t * 0.38); c.stroke();
  }
  const g = c.createRadialGradient(x - t * 0.06, y - t * 0.1, 1, x, y, t * 0.24); g.addColorStop(0, '#ff8a90'); g.addColorStop(0.5, '#d5192c'); g.addColorStop(1, '#8a0f1f');
  c.fillStyle = g; c.beginPath(); c.ellipse(x, y - t * 0.01, t * 0.17, t * 0.2, 0, 0, 7); c.fill(); c.restore();
}
const LUZES = ['#ffc93d', '#ff4a55', '#3fe08a', '#ffd873', '#58b2ff', '#ffc93d', '#ff5a8a', '#c98bff'];
/** Onde fica cada luzinha do arco. O mesmo lugar no festão (apagada) e nas camadas de luz (acesa). */
const lampadas = (() => { const r = sorteio(77), n = 18; return Array.from({ length: n }, (_, i) => { const x = 38 + (i + 0.5) * (F.l - 76) / n + (r() - 0.5) * 7; return { x, y: arco(x) + (i % 2 ? 9 : -1) + (r() - 0.5) * 7 + 4, cor: LUZES[i % LUZES.length] }; }); })();

function festao(k = 1) {
  const [cv, c] = tela(F.l, F.a, k), r = sorteio(2512); c.lineCap = 'round';
  const volta = (f) => { for (const d of [-F.l, 0, F.l]) { c.save(); c.translate(d, 0); f(); c.restore(); } };
  // cada camada, da mais escura (atrás) à mais clara: a mesma lista de raminhos nas três voltas, para emendar
  VERDES.forEach((cores, n) => {
    const passo = [6, 6.5, 8, 15][n], lista = [];
    for (let x = 0; x < F.l; x += passo) for (const lado of [-1, 1]) lista.push({ x: x + (r() - 0.5) * 6, lado, giro: (16 + r() * 48) * lado, tam: [33, 29, 23, 15][n] * (0.75 + r() * 0.5), s: (r() * 1e9) | 0, tras: r() < 0.5 });
    lista.sort((a, b) => a.s - b.s);
    volta(() => lista.forEach((g) => { const y = arco(g.x) + g.lado * [1, 2, 3, 1][n]; raminho(c, sorteio(g.s), g.x, y, inclina(g.x) + (g.tras ? Math.PI : 0) + (g.tras ? -1 : 1) * g.giro * GR, g.tam, cores, [1.8, 1.5, 1.2, 0.95][n], [0, 0, 0.03, 0.22][n]); }));
  });
  // a sombra de baixo e a neve que pousou em cima
  c.globalCompositeOperation = 'source-atop';
  for (let x = 0; x < F.l; x += 2) { const y = arco(x), g = c.createLinearGradient(0, y - 20, 0, y + 36); g.addColorStop(0, 'rgba(210,240,255,.20)'); g.addColorStop(0.4, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,8,6,.55)'); c.fillStyle = g; c.fillRect(x, 0, 2, F.a); }
  // o calor de cada luz nas agulhas em volta
  volta(() => lampadas.forEach((l) => { const g = c.createRadialGradient(l.x, l.y, 1, l.x, l.y, 17); g.addColorStop(0, l.cor + '55'); g.addColorStop(1, l.cor + '00'); c.fillStyle = g; c.fillRect(l.x - 18, l.y - 18, 36, 36); }));
  c.globalCompositeOperation = 'source-over';
  volta(() => ONDE.forEach(([x, qual, raio, desce]) => bola(c, x, arco(x) + 15 + desce + raio * 0.6, raio, BOLAS[qual])));
  // alguns raminhos passam na frente das bolas, para elas ficarem dentro do festão
  volta(() => ONDE.forEach(([x], i) => { for (const l of [-1, 1]) raminho(c, sorteio(900 + i * 7 + l), x + l * 7, arco(x) + 5, (90 - l * 52) * GR, 15, VERDES[2], 1.2, 0.06); }));
  volta(() => lampadas.forEach((l) => { c.fillStyle = '#0c1c12'; c.beginPath(); c.arc(l.x, l.y - 3.4, 2.2, 0, 7); c.fill(); c.fillStyle = l.cor; c.globalAlpha = 0.72; c.beginPath(); c.arc(l.x, l.y, 3.3, 0, 7); c.fill(); c.globalAlpha = 0.9; c.fillStyle = '#fff'; c.beginPath(); c.arc(l.x - 0.9, l.y - 1, 1.1, 0, 7); c.fill(); c.globalAlpha = 1; }));
  // a emenda dos arcos: azevinho, frutinhas e o laço
  volta(() => {
    for (const [dx, dy, a, t] of [[-13, 15, 152, 27], [13, 15, 28, 27], [-9, 23, 118, 22], [9, 23, 62, 22]]) folhaDeAzevinho(c, dx, dy, a * GR, t);
    laco(c, 0, 18, 27);
    for (const [bx, by, br] of [[-5, 34, 3.8], [4.6, 36, 4.2], [0, 29.6, 3.6]]) { const g = c.createRadialGradient(bx - 1.3, by - 1.4, 0.4, bx, by, br); g.addColorStop(0, '#ffd0d0'); g.addColorStop(0.35, '#ee2b39'); g.addColorStop(1, '#8a0c1c'); c.fillStyle = g; c.beginPath(); c.arc(bx, by, br, 0, 7); c.fill(); }
  });
  return cv;
}
/** Uma camada só com as luzinhas acesas de número `n` (de três). */
function luzes(n, k = 1) {
  const [cv, c] = tela(F.l, F.a, k);
  for (const d of [-F.l, 0, F.l]) lampadas.forEach((l, i) => {
    if (i % 3 !== n) return;
    const x = l.x + d, g = c.createRadialGradient(x, l.y, 0, x, l.y, 30);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.09, '#ffffff'); g.addColorStop(0.17, l.cor + 'ee'); g.addColorStop(0.36, l.cor + '66'); g.addColorStop(0.65, l.cor + '1f'); g.addColorStop(1, l.cor + '00');
    c.fillStyle = g; c.beginPath(); c.arc(x, l.y, 30, 0, 7); c.fill();
  });
  return cv;
}

/* ───── A neve que se juntou em cima do cartão ───── */
const NEVE = { acima: 16, a: 46 };
function capaDeNeve(l, semente, k = 1) {
  const [cv, c] = tela(l, NEVE.a, k), r = sorteio(semente), ondas = Array.from({ length: 4 }, (_, i) => [(1.3 + i * 1.7 + r()) / l * Math.PI * 2, r() * 7, [2.6, 2, 1.3, 0.8][i]]);
  const morro = (x) => ondas.reduce((s, [f, p, a]) => s + Math.sin(x * f + p) * a, 0);
  // os pingos: onde a neve escorre um pouco mais
  const pingos = []; for (let x = 20 + r() * 26; x < l - 22; x += 26 + r() * 44) pingos.push([x, 6 + r() * 12, 7 + r() * 8]);
  const cima = [], baixo = [];
  for (let x = 0; x <= l; x += 2) {
    const canto = Math.min(1, Math.min(x, l - x) / 26), some = Math.sqrt(Math.max(0, 1 - (1 - canto) ** 2)), quina = 18 - Math.sqrt(Math.max(0, 18 * 18 - Math.max(0, 18 - Math.min(x, l - x)) ** 2));
    cima.push([x, NEVE.acima + quina - (8.5 + morro(x)) * some]);
    const p = pingos.reduce((s, [px, a, w]) => Math.max(s, a * Math.exp(-(((x - px) / w) ** 2) * 1.6)), 0);
    baixo.push([x, NEVE.acima + quina + (4.2 + morro(x * 1.7 + 90) * 0.5 + p) * Math.max(0.12, some)]);
  }
  const forma = (dy = 0) => { c.beginPath(); cima.forEach(([x, y], i) => (i ? c.lineTo(x, y + dy) : c.moveTo(x, y + dy))); [...baixo].reverse().forEach(([x, y]) => c.lineTo(x, y + dy)); c.closePath(); };
  // a sombra na capa do filme, sem borrão: umas cópias mais fundas e fracas
  for (const [dy, a] of [[5, 0.1], [3.5, 0.14], [2, 0.2]]) { c.fillStyle = `rgba(4, 10, 24, ${a})`; forma(dy); c.fill(); }
  const g = c.createLinearGradient(0, 2, 0, NEVE.acima + 20); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#f4f9ff'); g.addColorStop(0.78, '#cfe0f4'); g.addColorStop(1, '#a9c3e4');
  c.fillStyle = g; forma(); c.fill();
  c.save(); forma(); c.clip();
  // o volume: a luz em cima e a sombra azulada na barriga de cada pingo
  c.strokeStyle = 'rgba(120, 155, 205, .5)'; c.lineWidth = 2.4; c.beginPath(); baixo.forEach(([x, y], i) => (i ? c.lineTo(x, y - 0.6) : c.moveTo(x, y - 0.6))); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 3; c.beginPath(); cima.forEach(([x, y], i) => (i ? c.lineTo(x, y + 1.2) : c.moveTo(x, y + 1.2))); c.stroke();
  for (const [px, a] of pingos) { const y = NEVE.acima + a * 0.75; c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(px - 2, y, 2, 3 + a * 0.12, 0.2, 0, 7); c.fill(); }
  c.restore();
  // uns brilhos de gelo
  for (let i = 0; i < l / 60; i++) { const x = 18 + r() * (l - 36), y = NEVE.acima - 3 + r() * 5, t = 1.6 + r() * 1.8; c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(x - t, y); c.lineTo(x + t, y); c.moveTo(x, y - t); c.lineTo(x, y + t); c.stroke(); }
  return cv;
}

/* ───── O trenó do Papai Noel ───── */
const TRENO = { l: 560, a: 150 };
function rena(c, x, y, t, giro, pose, lider) {
  c.save(); c.translate(x, y); c.rotate(giro * GR); c.scale(t, t); c.lineCap = 'round'; c.lineJoin = 'round';
  const pelo = c.createLinearGradient(0, 24, 0, 56); pelo.addColorStop(0, '#c08a55'); pelo.addColorStop(0.55, '#96633a'); pelo.addColorStop(1, '#6d4325');
  const perna = (pts, cor, g) => { c.strokeStyle = cor; for (let i = 0; i < pts.length - 1; i++) { c.lineWidth = g * (1 - i * 0.28); c.beginPath(); c.moveTo(...pts[i]); c.lineTo(...pts[i + 1]); c.stroke(); } const [hx, hy] = pts[pts.length - 1]; c.fillStyle = '#2b1a10'; c.beginPath(); c.arc(hx, hy, 2.1, 0, 7); c.fill(); };
  const P = pose ? [[[24, 46], [14, 52], [4, 47]], [[28, 48], [22, 60], [12, 66]], [[62, 45], [76, 44], [88, 36]], [[60, 47], [70, 58], [80, 62]]] : [[[24, 46], [12, 55], [0, 57]], [[28, 48], [24, 61], [18, 72]], [[62, 45], [77, 50], [88, 46]], [[59, 47], [66, 60], [74, 68]]];
  const chifre = (dx, cor, g) => { c.strokeStyle = cor; c.lineWidth = g; for (const p of [[78, 11, 74, 3, 66, 0, 64, -11], [72, 3, 77, 0, 79, -4, 79, -10], [66.5, -3, 70, -6, 71, -10, 70, -15], [75.5, 6, 80, 5, 83, 2, 84, -3]]) { c.beginPath(); c.moveTo(p[0] + dx, p[1]); c.bezierCurveTo(p[2] + dx, p[3], p[4] + dx, p[5], p[6] + dx, p[7]); c.stroke(); } };
  chifre(-4, '#a98553', 2); perna(P[1], '#5d3920', 5.4); perna(P[3], '#5d3920', 5);
  // rabo
  c.fillStyle = '#f0e2cd'; c.beginPath(); c.ellipse(16, 36, 5, 3, -0.7, 0, 7); c.fill();
  c.fillStyle = pelo; c.beginPath(); c.moveTo(18, 43); c.bezierCurveTo(16, 33, 30, 30, 42, 32); c.bezierCurveTo(52, 33, 58, 30, 62, 25); c.lineTo(70, 14); c.bezierCurveTo(72, 9.5, 77, 8, 81, 10); c.lineTo(91, 15); c.bezierCurveTo(94.5, 17, 93.5, 21.5, 90, 21.8); c.lineTo(81, 22.5); c.bezierCurveTo(79, 28, 76, 34, 72.5, 39); c.bezierCurveTo(68, 47, 60, 50, 51, 50); c.bezierCurveTo(40, 50.5, 31, 53, 25, 51.5); c.bezierCurveTo(20, 50, 18.4, 47, 18, 43); c.fill();
  // a barriga e o peito claros
  c.fillStyle = 'rgba(244, 226, 198, .85)'; c.beginPath(); c.moveTo(72.5, 27); c.bezierCurveTo(76, 32, 72, 42, 62, 46); c.bezierCurveTo(64, 40, 66, 33, 72.5, 27); c.fill();
  c.strokeStyle = 'rgba(255, 222, 178, .55)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(22, 35.4); c.bezierCurveTo(30, 31.6, 38, 32.2, 44, 33.2); c.bezierCurveTo(54, 34, 60, 30, 64, 25.4); c.lineTo(71, 15.4); c.stroke();
  perna(P[0], '#8a5a34', 6.2); perna(P[2], '#8a5a34', 5.6);
  // orelha, olho, focinho
  c.fillStyle = '#8a5a34'; c.beginPath(); c.ellipse(72, 11, 5.4, 2.4, 0.5, 0, 7); c.fill();
  c.fillStyle = '#1b0f08'; c.beginPath(); c.arc(82.5, 14.4, 1.5, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(83, 13.9, 0.55, 0, 7); c.fill();
  c.fillStyle = 'rgba(244, 226, 198, .7)'; c.beginPath(); c.ellipse(89.5, 18.4, 3.6, 2.5, 0.35, 0, 7); c.fill();
  chifre(0, '#e8c88f', 2.5);
  if (lider) { const g = c.createRadialGradient(93, 17, 0, 93, 17, 15); g.addColorStop(0, 'rgba(255, 90, 80, .95)'); g.addColorStop(0.3, 'rgba(255, 50, 50, .45)'); g.addColorStop(1, 'rgba(255, 40, 40, 0)'); c.fillStyle = g; c.beginPath(); c.arc(93, 17, 15, 0, 7); c.fill(); c.fillStyle = '#ff2f38'; c.beginPath(); c.arc(93, 17, 3.4, 0, 7); c.fill(); c.fillStyle = '#ffd9d9'; c.beginPath(); c.arc(92, 15.8, 1, 0, 7); c.fill(); } else { c.fillStyle = '#22130b'; c.beginPath(); c.arc(92.6, 17, 2, 0, 7); c.fill(); }
  // o arreio vermelho com guizos
  c.strokeStyle = '#d3202f'; c.lineWidth = 3.2; c.beginPath(); c.moveTo(63, 25.5); c.bezierCurveTo(68, 31, 70, 36, 69, 43); c.stroke(); c.beginPath(); c.moveTo(43, 32.4); c.bezierCurveTo(46, 38, 46, 44, 44, 50.4); c.stroke();
  c.fillStyle = '#ffd666'; for (const [gx, gy] of [[66.4, 29.6], [68.8, 34.6], [69.4, 40], [45, 37], [45.8, 43]]) { c.beginPath(); c.arc(gx, gy, 1.7, 0, 7); c.fill(); }
  c.restore();
}
function treno(k = 1) {
  const [cv, c] = tela(TRENO.l, TRENO.a, k), r = sorteio(24);
  // o rastro de estrelinhas, mais ralo longe
  for (let i = 0; i < 170; i++) {
    const t = r() ** 0.62, x = 4 + t * 196, y = 122 - t * 16 + Math.sin(t * 5) * 6 + (r() - 0.5) * (20 + (1 - t) * 30), s = (0.9 + r() * r() * 4.2) * (0.5 + t * 0.6);
    const cor = ['#fff3c4', '#ffd76a', '#ffffff', '#ffc24a'][(r() * 4) | 0]; c.globalAlpha = 0.25 + t * 0.75; c.fillStyle = cor;
    if (s > 2.2) { // uma estrelinha de quatro pontas
      c.beginPath(); c.moveTo(x, y - s * 2.1); c.quadraticCurveTo(x, y, x + s * 2.1, y); c.quadraticCurveTo(x, y, x, y + s * 2.1); c.quadraticCurveTo(x, y, x - s * 2.1, y); c.quadraticCurveTo(x, y, x, y - s * 2.1); c.fill();
      const g = c.createRadialGradient(x, y, 0, x, y, s * 2.6); g.addColorStop(0, cor + 'aa'); g.addColorStop(1, cor + '00'); c.fillStyle = g; c.beginPath(); c.arc(x, y, s * 2.6, 0, 7); c.fill();
    } else { c.beginPath(); c.arc(x, y, s * 0.62, 0, 7); c.fill(); }
  }
  c.globalAlpha = 1; c.lineCap = 'round'; c.lineJoin = 'round';
  // as renas (da de trás para a da frente) e as rédeas
  const R = [[266, 52, 0], [354, 40, 1], [442, 26, 0]];
  c.strokeStyle = '#7d1420'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(232, 92); c.quadraticCurveTo(300, 98, 330, 86); c.quadraticCurveTo(384, 84, 420, 72); c.quadraticCurveTo(470, 70, 506, 58); c.stroke();
  R.forEach(([x, y, pose], i) => rena(c, x, y, 1.02, -7, pose, i === 2));
  c.strokeStyle = '#ffd666'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(206, 66); c.quadraticCurveTo(280, 84, 338, 62); c.quadraticCurveTo(384, 70, 424, 48); c.quadraticCurveTo(470, 56, 510, 35); c.stroke();
  // o saco de presentes, atrás do Papai Noel
  const saco = c.createRadialGradient(140, 52, 4, 146, 64, 42); saco.addColorStop(0, '#d8a866'); saco.addColorStop(0.6, '#a87440'); saco.addColorStop(1, '#6b4522');
  c.fillStyle = '#2e9e58'; c.fillRect(134, 14, 20, 20); c.fillStyle = '#ffe08a'; c.fillRect(142, 14, 4, 20); c.fillStyle = '#e8485a'; c.save(); c.translate(120, 26); c.rotate(-0.25); c.fillRect(0, 0, 17, 17); c.fillStyle = '#fff'; c.fillRect(7, 0, 3.4, 17); c.restore();
  c.fillStyle = saco; c.beginPath(); c.moveTo(116, 98); c.bezierCurveTo(100, 72, 112, 40, 128, 32); c.bezierCurveTo(140, 27, 158, 28, 166, 38); c.bezierCurveTo(180, 56, 178, 84, 172, 98); c.closePath(); c.fill();
  c.strokeStyle = '#f3d9a4'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(124, 36); c.quadraticCurveTo(144, 42, 165, 37); c.stroke(); c.strokeStyle = 'rgba(70,40,15,.45)'; c.lineWidth = 1.6; for (const p of [[128, 44, 118, 66, 124, 88], [146, 46, 142, 66, 148, 86]]) { c.beginPath(); c.moveTo(p[0], p[1]); c.quadraticCurveTo(p[2], p[3], p[4], p[5]); c.stroke(); }
  // o Papai Noel
  const verm = c.createLinearGradient(170, 40, 214, 96); verm.addColorStop(0, '#f04450'); verm.addColorStop(0.6, '#cf1b2c'); verm.addColorStop(1, '#8f0e1d');
  c.fillStyle = verm; c.beginPath(); c.moveTo(168, 100); c.bezierCurveTo(162, 74, 172, 54, 190, 52); c.bezierCurveTo(208, 52, 217, 72, 214, 100); c.closePath(); c.fill();
  c.fillStyle = '#17161c'; c.fillRect(166, 86, 49, 6.4); c.fillStyle = '#ffd666'; c.fillRect(196, 85, 9, 8.4); c.fillStyle = '#17161c'; c.fillRect(198.4, 87.2, 4.2, 4);
  // braço com a rédea
  c.strokeStyle = '#d9202f'; c.lineWidth = 11; c.beginPath(); c.moveTo(188, 66); c.quadraticCurveTo(196, 76, 208, 68); c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 11; c.beginPath(); c.moveTo(208.5, 67.6); c.lineTo(210.5, 66.4); c.stroke(); c.fillStyle = '#1e7a42'; c.beginPath(); c.arc(215, 64, 5, 0, 7); c.fill();
  // o rosto, a barba e o gorro
  c.fillStyle = '#f6c6a2'; c.beginPath(); c.arc(196, 41, 10.5, 0, 7); c.fill(); c.fillStyle = '#ef8f86'; c.beginPath(); c.arc(203.4, 44, 2.6, 0, 7); c.fill();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(185, 40); c.bezierCurveTo(182, 58, 192, 66, 201, 63); c.bezierCurveTo(209, 60, 211, 52, 208, 46); c.bezierCurveTo(204, 49, 199, 48.6, 197, 46); c.bezierCurveTo(192, 48, 188, 45, 185, 40); c.fill();
  c.strokeStyle = 'rgba(150,175,205,.8)'; c.lineWidth = 1.1; for (const p of [[190, 49, 192, 58], [197, 52, 199, 60], [203, 50, 204, 57]]) { c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(p[2], p[3]); c.stroke(); }
  c.fillStyle = '#2a1a12'; c.beginPath(); c.arc(202, 39, 1.4, 0, 7); c.fill(); c.fillStyle = '#f2a48e'; c.beginPath(); c.arc(206.6, 42, 2.5, 0, 7); c.fill();
  c.fillStyle = verm; c.beginPath(); c.moveTo(184.6, 35); c.bezierCurveTo(182, 18, 170, 13, 160, 18); c.bezierCurveTo(172, 10, 200, 8, 208, 32); c.closePath(); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 6.4; c.beginPath(); c.moveTo(185.6, 36); c.quadraticCurveTo(196, 28.6, 207.4, 32.6); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(160, 19.4, 5, 0, 7); c.fill();
  // o trenó
  const casco = c.createLinearGradient(0, 60, 0, 122); casco.addColorStop(0, '#e8303f'); casco.addColorStop(0.5, '#b91527'); casco.addColorStop(1, '#740a19');
  c.fillStyle = casco; c.beginPath(); c.moveTo(96, 62); c.bezierCurveTo(92, 52, 104, 46, 109, 56); c.bezierCurveTo(115, 74, 126, 82, 150, 83); c.lineTo(196, 83); c.bezierCurveTo(214, 82, 219, 74, 226, 64); c.bezierCurveTo(232, 55, 246, 56, 246, 68); c.bezierCurveTo(246, 76, 238, 78, 235, 74); c.bezierCurveTo(238, 100, 222, 118, 194, 118); c.lineTo(136, 118); c.bezierCurveTo(108, 118, 100, 86, 96, 62); c.fill();
  c.strokeStyle = '#ffd666'; c.lineWidth = 3; c.beginPath(); c.moveTo(98, 60); c.bezierCurveTo(96, 53, 104, 49, 108, 57); c.bezierCurveTo(114, 75, 126, 83.6, 150, 84.4); c.lineTo(196, 84.4); c.bezierCurveTo(214, 83, 219.6, 76, 227, 66); c.bezierCurveTo(232, 58, 243.6, 58.6, 243.8, 67.6); c.bezierCurveTo(243.8, 73, 238.6, 74.6, 236.4, 71); c.stroke();
  c.lineWidth = 1.6; c.beginPath(); c.moveTo(114, 94); c.bezierCurveTo(122, 108, 132, 111, 146, 111); c.lineTo(192, 111); c.bezierCurveTo(212, 110, 224, 100, 227, 86); c.stroke();
  c.fillStyle = '#ffd666'; for (let i = 0; i < 6; i++) { const x = 136 + i * 13.4; c.beginPath(); c.moveTo(x, 92); c.lineTo(x + 4, 97.5); c.lineTo(x, 103); c.lineTo(x - 4, 97.5); c.fill(); }
  c.fillStyle = 'rgba(255,255,255,.22)'; c.beginPath(); c.moveTo(104, 66); c.bezierCurveTo(111, 84, 124, 90, 150, 90); c.lineTo(188, 90); c.bezierCurveTo(150, 94, 116, 96, 104, 66); c.fill();
  // os patins dourados
  const ouro = c.createLinearGradient(0, 118, 0, 140); ouro.addColorStop(0, '#ffe9a6'); ouro.addColorStop(1, '#c98a24'); c.strokeStyle = ouro; c.lineWidth = 4.2; c.beginPath(); c.moveTo(94, 132); c.lineTo(226, 132); c.bezierCurveTo(250, 132, 262, 116, 252, 106); c.bezierCurveTo(246, 101, 238, 106, 242, 112); c.stroke(); c.lineWidth = 3; for (const [a, b] of [[128, 122], [164, 164], [202, 208]]) { c.beginPath(); c.moveTo(a, 117); c.lineTo(b, 131); c.stroke(); }
  return cv;
}

/* ───── A vila de Natal no pé da tela ───── */
const VILA = { l: 1920, a: 240, chao: 40 };
/** Um pinheiro de verdade: andares de galhos, do pé à ponta. enfeitado: bolas, festão e estrela. */
function pinheiro(c, semente, x, base, alto, larg, { enfeitado = false, neve = 0.5, longe = 0 } = {}) {
  const r = sorteio(semente), andares = Math.round(alto / 17), tons = longe ? [['#0c2a24', '#10352d'], ['#174438', '#1d5143'], ['#2b6353', '#37745f']] : [['#071d10', '#0b2816', '#0f321c'], ['#15492a', '#1b5831', '#226839'], ['#2f8248', '#3e9857', '#56ad6b']];
  c.save(); c.lineCap = 'round';
  c.fillStyle = '#4a2d19'; c.fillRect(x - alto * 0.035, base - alto * 0.12, alto * 0.07, alto * 0.13);
  const topo = base - alto, corpo = alto * 0.93;
  for (let i = 0; i <= andares; i++) {
    const t = 1 - i / andares, y = topo + corpo * (0.06 + t * 0.94), meia = larg * 0.5 * (0.05 + t * 0.95) * (0.93 + r() * 0.14), passo = longe ? 7 : 5.2;
    for (let camada = 0; camada < 3; camada++) for (let d = -meia; d <= meia; d += passo * (camada === 2 ? 1.6 : 1)) {
      const f = d / (meia || 1), sai = meia * 0.42 + 8, ang = (90 - f * 62 + (r() - 0.5) * 24) * GR, tam = Math.min(24, sai) * (0.6 + r() * 0.55) * (1 - camada * 0.16);
      raminho(c, r, x + d * 0.8, y - (1 - Math.abs(f)) * 9 - 9 - camada * 3, ang, tam, tons[camada], [1.7, 1.35, 1.05][camada] * (longe ? 0.9 : 1), camada === 2 ? neve * 0.5 : camada === 1 ? neve * 0.07 : 0);
    }
    // a neve deitada na ponta dos galhos de cada andar
    if (neve && i % 2 === 0) for (let d = -meia; d <= meia; d += 15) if (r() < neve) { const f = d / (meia || 1), w = 5 + r() * 7; c.fillStyle = longe ? 'rgba(198, 216, 236, .55)' : `rgba(${r() < 0.5 ? '244, 249, 255' : '214, 229, 246'}, .92)`; c.beginPath(); c.ellipse(x + d * 0.94, y - (1 - Math.abs(f)) * 9 - 7 + Math.abs(f) * 5, w, 2.6 + r() * 1.6, f * 0.42, 0, 7); c.fill(); }
  }
  const luz = [];
  if (enfeitado) {
    const na = (t) => larg * 0.5 * (0.05 + t * 0.95) * 0.86;
    // o cordão dourado, em voltas
    for (let i = 1; i < 6; i++) { const t = i / 6 + 0.03, y = topo + corpo * t, m = na(t); c.strokeStyle = '#ffcf5a'; c.lineWidth = 2.3; c.setLineDash([2.4, 2.2]); c.beginPath(); c.moveTo(x - m, y - 7); c.quadraticCurveTo(x + m * 0.1, y + 13, x + m, y + 1); c.stroke(); c.setLineDash([]); }
    const cores = ['rubi', 'ouro', 'azul', 'prata'];
    for (let i = 0; i < 24; i++) { const t = 0.17 + 0.8 * ((i + 0.5) / 24), m = na(t), px = x + Math.sin(i * 2.4) * m * 0.88, py = topo + corpo * t; bola(c, px, py, 3.7 + t * 2.6, BOLAS[cores[i % 4]]); }
    for (let i = 0; i < 30; i++) { const t = 0.12 + 0.85 * ((i + 0.5) / 30), m = na(t); luz.push([x + Math.sin(i * 1.7 + 1) * m * 0.94, topo + corpo * t - 5, LUZES[i % LUZES.length]]); }
    luz.forEach(([lx, ly, cor]) => { c.fillStyle = cor; c.beginPath(); c.arc(lx, ly, 1.9, 0, 7); c.fill(); });
    // a estrela
    const ex = x, ey = topo + 2, g = c.createRadialGradient(ex, ey, 0, ex, ey, 34); g.addColorStop(0, 'rgba(255, 226, 130, .85)'); g.addColorStop(0.35, 'rgba(255, 205, 90, .32)'); g.addColorStop(1, 'rgba(255, 200, 80, 0)'); c.fillStyle = g; c.beginPath(); c.arc(ex, ey, 34, 0, 7); c.fill();
    c.fillStyle = '#ffdf74'; c.strokeStyle = '#fff6cf'; c.lineWidth = 1.2; c.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, q = k % 2 ? 6.2 : 14; c.lineTo(ex + Math.cos(a) * q, ey + Math.sin(a) * q); } c.closePath(); c.fill(); c.stroke();
  }
  c.restore(); return luz;
}
function boneco(c, x, base, t) {
  c.save(); c.translate(x, base); c.scale(t, t); c.lineCap = 'round';
  const bolaDeNeve = (bx, by, br) => { const g = c.createRadialGradient(bx - br * 0.35, by - br * 0.45, br * 0.1, bx, by, br); g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#eaf2fc'); g.addColorStop(1, '#a9c2e2'); c.fillStyle = g; c.beginPath(); c.arc(bx, by, br, 0, 7); c.fill(); };
  c.strokeStyle = '#5b3a22'; c.lineWidth = 3; for (const p of [[-22, -62, -46, -80, -53, -78], [22, -62, 46, -84, 52, -92]]) { c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(p[2], p[3]); c.stroke(); c.lineWidth = 2; c.beginPath(); c.moveTo(p[2] * 0.86, p[3] * 0.96); c.lineTo(p[4], p[5]); c.stroke(); c.lineWidth = 3; }
  bolaDeNeve(0, -25, 31); bolaDeNeve(0, -66, 23); bolaDeNeve(0, -99, 17.5);
  c.fillStyle = '#23232b'; for (const [a, b, q] of [[0, -74, 2.3], [0, -64, 2.3], [0, -54, 2.3], [-6, -103, 2.2], [6.5, -103, 2.2]]) { c.beginPath(); c.arc(a, b, q, 0, 7); c.fill(); }
  c.fillStyle = '#ff8a2e'; c.beginPath(); c.moveTo(0, -101); c.lineTo(20, -95.4); c.lineTo(0, -94.6); c.fill(); c.strokeStyle = '#23232b'; c.lineWidth = 1.5; c.beginPath(); c.arc(0, -95, 8.4, 0.5, 2.3); c.stroke();
  // cachecol
  c.strokeStyle = '#d3202f'; c.lineWidth = 8.4; c.beginPath(); c.moveTo(-15, -84); c.quadraticCurveTo(0, -76, 15.5, -84); c.stroke(); c.lineWidth = 8; c.beginPath(); c.moveTo(-9, -80); c.quadraticCurveTo(-14, -68, -11, -56); c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 2; for (const [a, b, d, e] of [[-6, -84.4, -5, -76], [5, -84, 6.4, -76], [-16.6, -70, -8.6, -69], [-15.6, -61, -7.4, -61]]) { c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); }
  // cartola
  c.fillStyle = '#1d1c24'; c.beginPath(); c.ellipse(0, -113, 21, 4.6, -0.06, 0, 7); c.fill(); c.fillRect(-13, -139, 26, 26); c.beginPath(); c.ellipse(0, -139, 13, 3, 0, 0, 7); c.fill(); c.fillStyle = '#d3202f'; c.fillRect(-13, -121, 26, 6); c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(-10, -137, 4, 15); c.fillStyle = '#f7fbff'; c.beginPath(); c.ellipse(1, -140, 12, 3.4, 0, 0, 7); c.fill();
  c.restore();
}
function presente(c, x, base, l, a, cor, fita, neve) {
  const g = c.createLinearGradient(x, base - a, x + l, base); g.addColorStop(0, cor[0]); g.addColorStop(1, cor[1]); c.fillStyle = g; c.fillRect(x, base - a, l, a); c.fillStyle = 'rgba(0,0,0,.16)'; c.fillRect(x, base - a + 7, l, 2.4); c.fillStyle = cor[0]; c.fillRect(x - 2.5, base - a - 2, l + 5, 9);
  c.fillStyle = fita; c.fillRect(x + l * 0.42, base - a - 2, l * 0.16, a + 2); c.strokeStyle = fita; c.lineWidth = 3.6; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(x + l / 2, base - a - 2); c.bezierCurveTo(x + l / 2 + s * 5, base - a - 17, x + l / 2 + s * 19, base - a - 15, x + l / 2 + s * 1, base - a - 2); c.stroke(); }
  if (neve) { c.fillStyle = '#f5faff'; c.beginPath(); c.ellipse(x + l * 0.2, base - a - 2, l * 0.2, 2.6, 0, 0, 7); c.fill(); }
}
function casinha(c, x, base) {
  const p = c.createLinearGradient(0, base - 76, 0, base); p.addColorStop(0, '#8a5432'); p.addColorStop(1, '#5a331c'); c.fillStyle = p; c.fillRect(x, base - 70, 148, 72); c.strokeStyle = 'rgba(35,16,6,.42)'; c.lineWidth = 1.6; for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(x, base - 70 + i * 12); c.lineTo(x + 148, base - 70 + i * 12); c.stroke(); }
  // a chaminé e a fumaça
  c.fillStyle = '#8d3b32'; c.fillRect(x + 104, base - 132, 20, 40); c.fillStyle = '#f5faff'; c.beginPath(); c.ellipse(x + 114, base - 132, 14, 5, 0, 0, 7); c.fill(); for (const [dx, dy, q, a] of [[2, -148, 8, 0.24], [9, -163, 11, 0.17], [21, -180, 14, 0.1]]) { c.fillStyle = `rgba(214, 224, 240, ${a})`; c.beginPath(); c.arc(x + 114 + dx, base + dy, q, 0, 7); c.fill(); }
  // o telhado coberto de neve
  c.fillStyle = '#4a2a18'; c.beginPath(); c.moveTo(x - 13, base - 64); c.lineTo(x + 74, base - 122); c.lineTo(x + 161, base - 64); c.fill(); const t = c.createLinearGradient(0, base - 128, 0, base - 58); t.addColorStop(0, '#ffffff'); t.addColorStop(0.7, '#e1ecf9'); t.addColorStop(1, '#a8c1e1'); c.fillStyle = t; c.beginPath(); c.moveTo(x - 18, base - 66); c.quadraticCurveTo(x + 26, base - 110, x + 74, base - 131); c.quadraticCurveTo(x + 122, base - 110, x + 166, base - 66); c.quadraticCurveTo(x + 158, base - 55, x + 146, base - 64); c.quadraticCurveTo(x + 130, base - 79, x + 116, base - 77); c.quadraticCurveTo(x + 96, base - 106, x + 74, base - 104); c.quadraticCurveTo(x + 46, base - 104, x + 34, base - 76); c.quadraticCurveTo(x + 16, base - 76, x + 2, base - 62); c.quadraticCurveTo(x - 11, base - 54, x - 18, base - 66); c.fill();
  // janelas acesas e a porta com guirlanda
  const vidro = (vx, vy, vl, va) => { const g = c.createRadialGradient(vx + vl / 2, vy + va / 2, 1, vx + vl / 2, vy + va / 2, vl * 1.7); g.addColorStop(0, 'rgba(255, 196, 86, .55)'); g.addColorStop(1, 'rgba(255, 180, 70, 0)'); c.fillStyle = g; c.fillRect(vx - vl, vy - va, vl * 3, va * 3); const h = c.createLinearGradient(0, vy, 0, vy + va); h.addColorStop(0, '#fff0b8'); h.addColorStop(1, '#ffb43f'); c.fillStyle = h; c.fillRect(vx, vy, vl, va); c.strokeStyle = '#3e2212'; c.lineWidth = 2.6; c.strokeRect(vx, vy, vl, va); c.lineWidth = 1.7; c.beginPath(); c.moveTo(vx + vl / 2, vy); c.lineTo(vx + vl / 2, vy + va); c.moveTo(vx, vy + va / 2); c.lineTo(vx + vl, vy + va / 2); c.stroke(); c.fillStyle = '#f5faff'; c.fillRect(vx - 3, vy + va, vl + 6, 3.6); };
  vidro(x + 14, base - 51, 28, 25); vidro(x + 106, base - 51, 28, 25); vidro(x + 64, base - 97, 20, 18);
  c.fillStyle = '#7b1c22'; c.fillRect(x + 58, base - 48, 32, 50); c.strokeStyle = '#3e2212'; c.lineWidth = 2.6; c.strokeRect(x + 58, base - 48, 32, 50); c.strokeStyle = '#2f8a46'; c.lineWidth = 4.6; c.beginPath(); c.arc(x + 74, base - 31, 7.4, 0, 7); c.stroke(); c.fillStyle = '#ff4a55'; for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(x + 74 + Math.cos(i * 1.05) * 7.4, base - 31 + Math.sin(i * 1.05) * 7.4, 1.4, 0, 7); c.fill(); } c.fillStyle = '#ffd666'; c.beginPath(); c.arc(x + 84.6, base - 19, 1.7, 0, 7); c.fill();
}
/** Uma colina de neve, com a luz em cima. */
function colina(c, pontos, cima, baixo, a) {
  const y0 = Math.min(...pontos.map((p) => p[1])), g = c.createLinearGradient(0, y0, 0, a); g.addColorStop(0, cima); g.addColorStop(1, baixo); c.fillStyle = g;
  c.beginPath(); c.moveTo(0, a + 2); c.lineTo(...pontos[0]); for (let i = 1; i < pontos.length; i++) { const [px, py] = pontos[i - 1], [x, y] = pontos[i], m = (px + x) / 2; c.bezierCurveTo(m, py, m, y, x, y); } c.lineTo(pontos[pontos.length - 1][0], a + 2); c.fill();
}
let luzesDaArvore = [];
function vila(k = 1) {
  const [cv, c] = tela(VILA.l, VILA.a, k), r = sorteio(1225), A = VILA.a;
  colina(c, [[0, 176], [260, 142], [560, 178], [860, 158], [1180, 180], [1480, 138], [1760, 168], [1920, 150]], 'rgba(96, 126, 178, .42)', 'rgba(70, 96, 150, .5)', A);
  for (const [x, b, h, l, s] of [[70, 176, 82, 50, 1], [126, 170, 104, 60, 2], [404, 182, 70, 42, 3], [446, 186, 92, 52, 4], [960, 184, 74, 44, 5], [1010, 178, 78, 46, 6], [1062, 182, 98, 56, 7], [1262, 184, 86, 50, 8], [1318, 176, 66, 40, 9], [1452, 160, 90, 52, 10]]) pinheiro(c, s, x, b, h, l, { longe: 1, neve: 0.35 });
  colina(c, [[0, 200], [220, 182], [520, 206], [840, 190], [1150, 208], [1500, 178], [1780, 192], [1920, 184]], '#c3d5ec', '#8fabd0', A);
  casinha(c, 1520, 196);
  pinheiro(c, 21, 236, 204, 150, 88, { neve: 0.55 }); pinheiro(c, 22, 1716, 200, 132, 80, { neve: 0.55 }); pinheiro(c, 27, 1468, 200, 112, 70, { neve: 0.6 });
  colina(c, [[0, 214], [300, 202], [640, 216], [980, 204], [1300, 218], [1640, 200], [1920, 210]], '#ffffff', '#c9daf0', A);
  pinheiro(c, 23, 308, 214, 104, 66, { neve: 0.6 });
  luzesDaArvore = pinheiro(c, 24, 1812, 220, 186, 118, { enfeitado: true, neve: 0.16 });
  presente(c, 1752, 224, 34, 26, ['#3f8fe0', '#1c559f'], '#ffffff', 1); presente(c, 1838, 226, 40, 30, ['#e8485a', '#a5182b'], '#ffd666', 0); presente(c, 1796, 230, 30, 20, ['#8b5cf6', '#5b2fc0'], '#ffd666', 0);
  boneco(c, 1046, 222, 1.02); presente(c, 1104, 224, 40, 31, ['#e8485a', '#a5182b'], '#ffd666', 1); presente(c, 1146, 224, 30, 22, ['#36b26a', '#1a7441'], '#fff3c9', 0);
  // a neve do chão, com uns brilhos
  colina(c, [[0, 226], [360, 220], [760, 229], [1120, 222], [1500, 230], [1920, 224]], '#ffffff', '#dbe8f7', A);
  for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.5})`; const x = r() * VILA.l, y = 186 + r() * 40; c.beginPath(); c.arc(x, y, 0.7 + r() * 0.8, 0, 7); c.fill(); }
  return cv;
}
/** Só as luzes acesas da árvore (o recorte dela), para piscarem por cima. */
const ARVORE = { x: 1730, l: 164, a: 240 };
function luzesArvore(k = 1) {
  const [cv, c] = tela(ARVORE.l, ARVORE.a, k);
  luzesDaArvore.forEach(([x, y, cor]) => { const lx = x - ARVORE.x, g = c.createRadialGradient(lx, y, 0, lx, y, 11); g.addColorStop(0, '#ffffff'); g.addColorStop(0.16, '#ffffff'); g.addColorStop(0.3, cor + 'dd'); g.addColorStop(0.6, cor + '44'); g.addColorStop(1, cor + '00'); c.fillStyle = g; c.beginPath(); c.arc(lx, y, 11, 0, 7); c.fill(); });
  return cv;
}
