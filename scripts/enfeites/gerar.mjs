/**
 * Desenha as imagens do Natal (natal.js) e grava em frontend/src/enfeites/natal: as da TV em PNG, no
 * tamanho exato em que aparecem, e as do site (site/) em WebP e no dobro, para a tela do celular. Só
 * precisa rodar de novo quando o desenho mudar. Na raiz do projeto, com o Playwright instalado na máquina:
 *   NODE_PATH=$(npm root -g) node scripts/enfeites/gerar.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const { chromium } = createRequire(import.meta.url)('playwright');
const aqui = path.dirname(fileURLToPath(import.meta.url)), saida = path.join(aqui, '../../frontend/src/enfeites/natal');

/** O nome de cada imagem e a conta que a desenha. As luzes da árvore vêm depois da vila, que é quem as põe no lugar. */
const IMAGENS = {
  'festao': 'festao()', 'luzes-0': 'luzes(0)', 'luzes-1': 'luzes(1)', 'luzes-2': 'luzes(2)',
  'neve-larga-0': 'capaDeNeve(464, 11)', 'neve-larga-1': 'capaDeNeve(464, 29)', 'neve-larga-2': 'capaDeNeve(464, 43)',
  'neve-0': 'capaDeNeve(272, 5)', 'neve-1': 'capaDeNeve(272, 8)', 'neve-2': 'capaDeNeve(272, 17)',
  'treno': 'treno()', 'vila': 'vila()', 'vila-luzes': 'luzesArvore()',
};
/** As do site, no dobro do tamanho. No celular só cabe a ponta direita da vila (a casa e a árvore): uma imagem só com ela. */
const DO_SITE = {
  'festao': 'festao(2)', 'luzes-0': 'luzes(0, 2)', 'luzes-1': 'luzes(1, 2)', 'luzes-2': 'luzes(2, 2)',
  'vila': 'vila(2)', 'vila-luzes': 'luzesArvore(2)', 'vila-celular': 'recorte(vila(2), 1120 * 2, 800 * 2)',
};

const TABELA = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (d) => { let r = 0xffffffff; for (const v of d) r = TABELA[(r ^ v) & 255] ^ (r >>> 8); return ~r >>> 0; };
const parte = (tipo, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(tipo, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
/** Um PNG menor que o do navegador: 64 tons por cor (não se vê a diferença) e, em cada linha, o filtro que comprime mais. */
function png(l, a, p) {
  for (let i = 0; i < p.length; i += 4) { if (!p[i + 3]) p[i] = p[i + 1] = p[i + 2] = 0; else for (let k = 0; k < 3; k++) p[i + k] = Math.min(255, Math.round(p[i + k] / 4) * 4); }
  const n = l * 4, b = Buffer.alloc((n + 1) * a);
  for (let y = 0; y < a; y++) {
    let melhor = Infinity, linha = null, qual = 0;
    for (let f = 0; f < 5; f++) {
      const t = Buffer.alloc(n); let soma = 0;
      for (let i = 0; i < n; i++) {
        const e = i > 3 ? p[y * n + i - 4] : 0, c = y ? p[(y - 1) * n + i] : 0, ec = y && i > 3 ? p[(y - 1) * n + i - 4] : 0;
        const q = e + c - ec, pe = Math.abs(q - e), pc = Math.abs(q - c), pec = Math.abs(q - ec), prev = [0, e, c, (e + c) >> 1, pe <= pc && pe <= pec ? e : pc <= pec ? c : ec][f];
        t[i] = p[y * n + i] - prev; soma += t[i] < 128 ? t[i] : 256 - t[i];
      }
      if (soma < melhor) { melhor = soma; linha = t; qual = f; }
    }
    b[y * (n + 1)] = qual; linha.copy(b, y * (n + 1) + 1);
  }
  const h = Buffer.alloc(13); h.writeUInt32BE(l); h.writeUInt32BE(a, 4); h[8] = 8; h[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte('IHDR', h), parte('IDAT', zlib.deflateSync(b, { level: 9, memLevel: 9 })), parte('IEND', Buffer.alloc(0))]);
}

const navegador = await chromium.launch(), pagina = await navegador.newPage();
await pagina.addScriptTag({ content: fs.readFileSync(path.join(aqui, 'natal.js'), 'utf8') });
fs.mkdirSync(saida, { recursive: true });
let total = 0;
for (const [nome, conta] of Object.entries(IMAGENS)) {
  const { l, a, d } = await pagina.evaluate(`(() => { const cv = ${conta}, p = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let s = ''; for (let i = 0; i < p.length; i += 32768) s += String.fromCharCode(...p.subarray(i, i + 32768)); return { l: cv.width, a: cv.height, d: btoa(s) }; })()`);
  const arquivo = png(l, a, Buffer.from(d, 'base64'));
  fs.writeFileSync(path.join(saida, `${nome}.png`), arquivo);
  total += arquivo.length;
  console.log(`${nome}.png ${l}x${a} ${(arquivo.length / 1024).toFixed(1)} KB`);
}
fs.mkdirSync(path.join(saida, 'site'), { recursive: true });
// Na TV o festão nasce da borda da tela, cortado por ela; no site ele fica solto embaixo da barra: mais baixo na imagem, inteiro.
await pagina.goto('about:blank');
const inteiro = fs.readFileSync(path.join(aqui, 'natal.js'), 'utf8').replace('a: 96, y0: 2,', 'a: 112, y0: 18,');
await pagina.addScriptTag({ content: inteiro });
await pagina.addScriptTag({ content: `function recorte(de, x, l) { const cv = document.createElement('canvas'); cv.width = l; cv.height = de.height; cv.getContext('2d').drawImage(de, -x, 0); return cv; }` });
for (const [nome, conta] of Object.entries(DO_SITE)) {
  const arquivo = Buffer.from((await pagina.evaluate(`${conta}.toDataURL('image/webp', 0.84)`)).split(',')[1], 'base64');
  fs.writeFileSync(path.join(saida, 'site', `${nome}.webp`), arquivo);
  total += arquivo.length;
  console.log(`site/${nome}.webp ${(arquivo.length / 1024).toFixed(1)} KB`);
}
console.log(`${(total / 1024).toFixed(0)} KB no total`);
await navegador.close();
