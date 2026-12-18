import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

// Em desenvolvimento, /api e /healthz vão para o backend Go (porta 8080).
// Use VISION_API_PROXY para apontar para outro endereço.
const target = process.env.VISION_API_PROXY ?? "http://localhost:8080";

export default defineConfig({
  plugins: [react()],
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
    target: "es2022",
    sourcemap: false,
    // hls.js (~580 kB) is loaded on demand by the player only.
    chunkSizeWarningLimit: 700,
  },
});
