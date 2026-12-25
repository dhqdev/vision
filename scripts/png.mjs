/** O PNG das imagens que a TV baixa: as antigas não abrem WebP. */
import zlib from 'node:zlib';

const TABELA = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (d) => { let r = 0xffffffff; for (const v of d) r = TABELA[(r ^ v) & 255] ^ (r >>> 8); return ~r >>> 0; };
const parte = (tipo, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(tipo, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
/** Um PNG menor que o do navegador (`p`: os pontos da imagem, em RGBA): 64 tons por cor (não se vê a diferença) e, em cada linha, o filtro que comprime mais. */
export function png(l, a, p) {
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
