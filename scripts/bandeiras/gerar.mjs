/**
 * Junta as bandeiras dos países numa imagem só (a TV ao vivo, em "Países"). Emoji de bandeira não serve: no
 * Windows e nas TVs antigas ele aparece como duas letras.
 *
 *   npm pack country-flag-icons && tar xzf country-flag-icons-*.tgz      (licença MIT, © @catamphetamine)
 *   NODE_PATH=$(npm root -g) node scripts/bandeiras/gerar.mjs <pasta "package" dele>
 *
 * Os países são os de backend/internal/worldtv/countries.go.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { png } from "../png.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."), DE = path.join(process.argv[2] ?? "package", "3x2");
const lista = /`\n([^`]+)`/.exec(fs.readFileSync(path.join(RAIZ, "backend/internal/worldtv/countries.go"), "utf8"))[1];
const paises = lista.split(";").map((x) => x.trim().slice(0, 2)).filter((c) => fs.existsSync(path.join(DE, `${c}.svg`)));
/** Cada bandeira tem 72×48 na imagem e 36×24 na tela (na TV, 72×48). */
const COLUNAS = 16, L = 72, A = 48;

const b = await chromium.launch();
const p = await b.newPage();
const altura = Math.ceil(paises.length / COLUNAS) * A;
const pontos = await p.evaluate(async ({ svgs, COLUNAS, L, A, altura }) => {
  const c = document.createElement("canvas");
  c.width = COLUNAS * L;
  c.height = altura;
  const x = c.getContext("2d");
  await Promise.all(svgs.map(async (s, i) => {
    const im = new Image();
    im.src = `data:image/svg+xml;base64,${s}`;
    await im.decode();
    x.drawImage(im, (i % COLUNAS) * L, Math.floor(i / COLUNAS) * A, L, A);
  }));
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let t = "";
  for (let i = 0; i < d.length; i += 32768) t += String.fromCharCode(...d.subarray(i, i + 32768));
  return btoa(t);
}, { COLUNAS, L, A, altura, svgs: paises.map((c) => fs.readFileSync(path.join(DE, `${c}.svg`)).toString("base64").replace(/\s/g, "")) });
await b.close();
fs.mkdirSync(path.join(RAIZ, "frontend/src/components/bandeiras"), { recursive: true });
const imagem = png(COLUNAS * L, altura, Buffer.from(pontos, "base64"));
fs.writeFileSync(path.join(RAIZ, "frontend/src/components/bandeiras/paises.png"), imagem);
fs.writeFileSync(path.join(RAIZ, "frontend/src/components/bandeiras/paises.json"), JSON.stringify(paises.join("")) + "\n");
console.log(`${paises.length} bandeiras, ${Math.round(imagem.length / 1024)} KB`);
