/**
 * Gera, a partir do desenho da marca (desenho.mjs), tudo o que a mostra: as folhas do componente do
 * site, a abertura, o favicon, os ícones do site e dos avisos, os dos apps de TV (Android e LG) e os do instalador.
 *
 *   NODE_PATH=$(npm root -g) node scripts/marca/gerar.mjs      (precisa do Playwright e da letra Inter instalada)
 *
 * Mudou a marca? Aumente o número do ICONES em frontend/public/sw.js e o ?v= do index.html e do manifesto:
 * os ícones têm sempre o mesmo nome, e quem já tem o app ficaria com os antigos.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { png } from "../png.mjs";
import { FOLHAS, miolo, svg, umaCor } from "./desenho.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const gravar = (arq, dados) => { fs.mkdirSync(path.dirname(path.join(RAIZ, arq)), { recursive: true }); fs.writeFileSync(path.join(RAIZ, arq), dados); };

/* ───────────── Os SVG ───────────── */

gravar("frontend/src/components/marca/folhas.json", `[\n${FOLHAS.map((f) => "  " + JSON.stringify(f)).join(",\n")}\n]\n`); // Marca.tsx
gravar("frontend/src/components/marca/abertura.svg", `<svg class="marca-vision" data-gesto="entra" viewBox="0 0 64 64">${miolo({ id: "abre", classes: true })}</svg>\n`); // index.html
gravar("frontend/public/icons/marca.svg", svg() + "\n");
const LADRILHO = '<defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d1340"/><stop offset="1" stop-color="#0b0a12"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#f)"/>';
gravar("frontend/public/favicon.svg", svg({ antes: LADRILHO, escala: 0.84 }) + "\n");

// O instalador é uma página só, sem arquivos de fora: a marca vai dentro dela.
const pagina = "apps/instalador/tela/index.html", antes = fs.readFileSync(path.join(RAIZ, pagina), "utf8");
const emEndereco = (s) => `data:image/svg+xml,${s.replace(/"/g, "'").replace(/[%#<>]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`;
gravar(pagina, antes
  .replace(/<link rel="icon" href="[^"]*">/, () => `<link rel="icon" href="${emEndereco(svg({ antes: LADRILHO, escala: 0.84 }))}">`)
  .replace(/(<span class="marca">\s*)<svg[\s\S]*?<\/svg>/, (_, abre) => `${abre}<svg viewBox="0 0 64 64" aria-hidden="true">${miolo()}</svg>`));

/* ───────────── As imagens ───────────── */

let conta = 0;
const marca = (t) => svg({ id: `m${++conta}-`, tamanho: t });
const FUNDO = "radial-gradient(60% 60% at 50% 50%,rgba(124,58,237,.34) 0%,transparent 100%),radial-gradient(90% 120% at 12% 0%,#2f1c66 0%,transparent 62%),radial-gradient(80% 110% at 100% 100%,#132a63 0%,transparent 60%),#0b0a12";
const quadrado = (t, frac, fundo = FUNDO, raio = 0) => `<div style="width:${t}px;height:${t}px;border-radius:${raio}px;background:${fundo};display:flex;align-items:center;justify-content:center">${marca(t * frac)}</div>`;
const banner = (w, h) => `<div style="width:${w}px;height:${h}px;background:${FUNDO};display:flex;align-items:center;justify-content:center;gap:${w * 0.045}px;font:800 ${w * 0.15}px Inter,sans-serif;letter-spacing:-.03em;color:#fff">${marca(w * 0.3)}Vision</div>`;
const W = "frontend/public/icons/", A = "apps/android/res/", L = "apps/webos/app/";
const SAIDAS = [
  [W + "icon-192.png", 192, 192, quadrado(192, 0.8)],
  [W + "icon-512.png", 512, 512, quadrado(512, 0.8)],
  [W + "icon-maskable-512.png", 512, 512, quadrado(512, 0.66)], // o Android corta em círculo: tudo dentro de 80%
  [W + "apple-touch-icon.png", 180, 180, quadrado(180, 0.8)],
  [W + "badge-96.png", 96, 96, umaCor({ tamanho: 96 })],
  [A + "mipmap-mdpi/icone.png", 48, 48, quadrado(48, 0.8, FUNDO, 11)],
  [A + "mipmap-xhdpi/icone.png", 96, 96, quadrado(96, 0.8, FUNDO, 22)],
  [A + "mipmap-xxxhdpi/icone.png", 192, 192, quadrado(192, 0.8, FUNDO, 44)],
  [A + "drawable-xxxhdpi/icone_frente.png", 432, 432, quadrado(432, 0.54, "transparent")],
  [A + "drawable-xhdpi/banner.png", 320, 180, banner(320, 180)],
  [A + "drawable-xxxhdpi/banner.png", 640, 360, banner(640, 360)],
  [A + "drawable-nodpi/marca.png", 520, 520, quadrado(520, 0.96, "transparent")],
  [L + "icon.png", 80, 80, quadrado(80, 0.82)],
  [L + "largeIcon.png", 130, 130, quadrado(130, 0.82)],
  [L + "splash.png", 1920, 1080, `<div style="width:1920px;height:1080px;background:#0b0a12;display:flex;align-items:center;justify-content:center">${marca(300)}</div>`],
  ["apps/instalador/winres/icone.png", 256, 256, quadrado(256, 0.8, FUNDO, 58)],
  ["apps/instalador/mac/icone.png", 512, 512, `<div style="padding:50px">${quadrado(412, 0.8, FUNDO, 94)}</div>`],
];
const navegador = await chromium.launch();
/** A da TV (a abertura e as telas), leve: vai junto com o app na hora de abrir. */
const DA_TV = 360, tela = await navegador.newPage();
gravar(W + "marca-tv.png", png(DA_TV, DA_TV, Buffer.from(await tela.evaluate(async ([desenho, t]) => {
  const img = new Image(); img.src = `data:image/svg+xml,${encodeURIComponent(desenho)}`; await img.decode();
  const cv = document.createElement("canvas"); cv.width = cv.height = t;
  const c = cv.getContext("2d"); c.drawImage(img, 0, 0, t, t);
  const p = c.getImageData(0, 0, t, t).data; let s = "";
  for (let i = 0; i < p.length; i += 32768) s += String.fromCharCode(...p.subarray(i, i + 32768));
  return btoa(s);
}, [svg({ tamanho: DA_TV }), DA_TV]), "base64")));
await Promise.all(SAIDAS.map(async ([arq, w, h, html]) => {
  const p = await navegador.newPage({ viewport: { width: w, height: h } });
  await p.setContent(`<style>*{margin:0;box-sizing:border-box}svg{display:block}body{background:transparent}</style>${html}`);
  gravar(arq, await p.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } }));
  await p.close();
}));
await navegador.close();
console.log(`${SAIDAS.length + 1} imagens e 5 desenhos`);
