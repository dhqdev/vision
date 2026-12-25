import { defineConfig, type Plugin } from "vite";
import legacy from "@vitejs/plugin-legacy";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cssLegado, lerVariaveis } from "./vite/cssLegado";
import { polyfillsEs5 } from "./vite/polyfillsEs5";
import { polyfillsTv } from "./vite/polyfillsTv";
import { semImportDeData } from "./vite/semImportDeData";
import { tv2014 } from "./vite/tv2014";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

// Em desenvolvimento, /api e /healthz vão para o backend Go (porta 8080).
// Use VISION_API_PROXY para apontar para outro endereço.
const target = process.env.VISION_API_PROXY ?? "http://localhost:8080";

const aqui = (caminho: string) => fileURLToPath(new URL(caminho, import.meta.url));

/** A marca da abertura vai dentro do index.html, para aparecer antes de qualquer outro arquivo (o desenho sai de scripts/marca). */
const marcaNaAbertura = (): Plugin => ({
  name: "vision-abertura",
  transformIndexHtml: (html) => html.replace("<!--marca-->", () => readFileSync(aqui("./src/components/marca/abertura.svg"), "utf-8").trim()),
});

/**
 * TVs: as LG (webOS 3 em diante) e Samsung (Tizen 3 em diante) têm navegadores
 * de 2014 a 2018, que não leem o pacote moderno. O plugin-legacy monta um
 * segundo pacote, em ES5, que só elas baixam (`nomodule`), e o cssLegado põe no
 * CSS as reservas que elas precisam. As LG de 2014 e 2015 (webOS 1 e 2) usam o
 * mesmo pacote, com o que o tv2014 junta. Quem tem navegador novo segue como antes.
 */
export default defineConfig({
  plugins: [
    react(),
    marcaNaAbertura(),
    legacy({
      // Os outros entram pelo CSS, que é um só para todos: sem eles o iPhone perderia os prefixos do vidro.
      targets: ["chrome >= 38", "firefox >= 78", "safari >= 14", "ios >= 14"],
      modernTargets: ["chrome >= 68", "edge >= 79", "firefox >= 78", "safari >= 14", "ios >= 14"],
      // Lista escrita à mão: a automática troca funções nativas por versões lentas (vite/polyfillsTv.ts).
      polyfills: false,
      additionalLegacyPolyfills: [
        ...polyfillsTv,
        aqui("./src/legado/polyfills.js"),
        aqui("./src/legado/observadorLeve.js"),
        aqui("./src/legado/pacotes.js"),
      ],
    }),
    polyfillsEs5(),
    semImportDeData(),
    tv2014(),
  ],
  css: { postcss: { plugins: [cssLegado(lerVariaveis(aqui("./src")))] } },
  define: {
    __APP_VERSION__: JSON.stringify(process.env.VITE_APP_VERSION ?? pkg.version),
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target, changeOrigin: true },
      "/healthz": { target, changeOrigin: true },
    },
  },
  build: {
    sourcemap: false,
    // Terser: o minificador padrão reescreve o pacote antigo com sintaxe que as TVs não leem.
    minify: "terser",
    // O navegador moderno já faz sozinho, e no antigo ele baixaria também o pacote moderno.
    modulePreload: { polyfill: false },
    // hls.js (~580 kB) is loaded on demand by the player only.
    chunkSizeWarningLimit: 700,
  },
});
