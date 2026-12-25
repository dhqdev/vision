import "./legado/faltantes";
import { lazy, StrictMode, Suspense, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { NO_DEDO } from "./components/tela";
import "./lib/instalar";
import { confirmarNotificacoes, ouvirToqueNaNotificacao } from "./lib/avisos";
import { ouvirErrosDoApp } from "./lib/erros";
import { ligarLuzDoVidro } from "./lib/luzDoVidro";
import { ligarSemZoom } from "./lib/semZoom";
import { recarregarSeMudouDeVersao } from "./lib/versaoNova";
import { carregarTelasDaTv } from "./tv/carregar";
import { manterAtualizado } from "./tv/atualizar";
import { ligarControle } from "./tv/controle";
import { avisarPorta } from "./tv/ponte";
import { ehTv, ligarTv } from "./tv/tv";
import "./styles/base.css";
import "./styles.css";
import "./styles/transicao.css";
import "./styles/telas-vs.css";
import "./styles/layout.css";
import "./styles/efeitos.css";
import "./styles/marca.css";
import "./styles/vidro.css";
import "./styles/deitado.css";

/* O painel do super admin é um sistema à parte, em /admin (carregado só lá). */
const Admin = lazy(() => import("./admin/Admin"));
const noPainel = /^\/admin(\/|$)/.test(window.location.pathname);
const naTv = ehTv() && !noPainel;

// O endereço curto /tv: na TV abre o app dela; no celular, a tela de conectar a TV.
if (/^\/tv\/?$/.test(window.location.pathname)) {
  const codigo = new URLSearchParams(window.location.search).get("codigo");
  window.history.replaceState(window.history.state, "", naTv ? "/" : `/#/conectar-tv${codigo ? `?codigo=${encodeURIComponent(codigo)}` : ""}`);
}

// O endereço curto /instalar: o programa do notebook que coloca o Vision na TV.
if (/^\/instalar\/?$/.test(window.location.pathname)) window.history.replaceState(window.history.state, "", naTv ? "/" : "/#/instalar");

ouvirErrosDoApp();
// Em classe, e não body:has(:fullscreen) no CSS: com ele, cada letra digitada em
// qualquer campo fazia o navegador reavaliar o estilo da página inteira.
for (const nome of ["fullscreenchange", "webkitfullscreenchange"]) {
  document.addEventListener(nome, () => document.body.classList.toggle("em-tela-cheia", !!(document.fullscreenElement ?? (document as { webkitFullscreenElement?: Element }).webkitFullscreenElement)));
}
recarregarSeMudouDeVersao();
if (naTv) ligarTv();
else {
  ligarLuzDoVidro();
  if (NO_DEDO) ligarSemZoom();
}
if (!noPainel && !naTv) {
  ouvirToqueNaNotificacao();
  window.setTimeout(() => void confirmarNotificacoes(), 6000);
}

/** O app montou: a marca da abertura (index.html, styles/marca.css) sai de cena. Quem abriu rápido nem chegou a ver. */
function FimDaAbertura() {
  useEffect(() => {
    const el = document.getElementById("abertura");
    if (!el) return;
    if (Number(getComputedStyle(el).opacity) < 0.1) { el.remove(); return; }
    el.className = "sai";
    window.setTimeout(() => el.remove(), 480);
  }, []);
  return null;
}

const montar = (app: ReactNode) => createRoot(document.getElementById("root")!).render(<StrictMode>{app}<FimDaAbertura /></StrictMode>);
if (noPainel) {
  montar(<Suspense fallback={<div className="adm-portao" aria-busy="true" />}><Admin /></Suspense>);
} else if (naTv) {
  // A TV tem as telas próprias dela (tv/AppTv.tsx) e o controle remoto.
  void carregarTelasDaTv().then(({ AppTv }) => { montar(<AppTv />); ligarControle(); manterAtualizado(); avisarPorta("abriu"); });
} else if (document.getElementById("foto-da-barra") && !document.hidden) {
  // Com a foto da barra na tela (index.html), o app deixa ela ser pintada primeiro:
  // montar tudo ocupa o aparelho por um tempo e seguraria esse quadro.
  requestAnimationFrame(() => window.setTimeout(() => montar(<App />)));
} else {
  montar(<App />);
}

// App instalável (PWA): o service worker guarda só a casca; a API vem sempre da rede.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}
