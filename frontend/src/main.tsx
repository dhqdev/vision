import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./lib/instalar";
import { confirmarNotificacoes, ouvirToqueNaNotificacao } from "./lib/avisos";
import { ouvirErrosDoApp } from "./lib/erros";
import { ligarLuzDoVidro } from "./lib/luzDoVidro";
import "./styles/base.css";
import "./styles.css";
import "./styles/transicao.css";
import "./styles/telas-vs.css";
import "./styles/layout.css";
import "./styles/efeitos.css";
import "./styles/vidro.css";

ouvirErrosDoApp();
ligarLuzDoVidro();
if (!/^\/admin(\/|$)/.test(window.location.pathname)) {
  ouvirToqueNaNotificacao();
  window.setTimeout(() => void confirmarNotificacoes(), 6000);
}

/* O painel do super admin é um sistema à parte, em /admin (carregado só lá). */
const Admin = lazy(() => import("./admin/Admin"));
const noPainel = /^\/admin(\/|$)/.test(window.location.pathname);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {noPainel ? (
      <Suspense fallback={<div className="adm-portao" aria-busy="true" />}>
        <Admin />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);

// App instalável (PWA): o service worker guarda só a casca; a API vem sempre da rede.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}
