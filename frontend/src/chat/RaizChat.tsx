/**
 * Monta o chat no app: a conversa (baixada só quando abre) e o aviso de mensagem
 * nova com o chat fechado.
 */
import { lazy, Suspense, useEffect } from "react";
import { MarcaVision } from "../components/Marca";
import { useTemConta } from "./BotaoChat";
import { abrirChat, dispensarAviso, iniciarEstadoChat, useChat } from "./estado";
import "../styles/raiz-chat.css";

const PainelChat = lazy(() => import("./PainelChat"));

export function RaizChat() {
  const c = useChat();
  const conta = useTemConta();
  useEffect(() => { iniciarEstadoChat(); }, []);

  useEffect(() => {
    if (!c.chegou) return;
    try { navigator.vibrate?.(18); } catch { /* sem vibração */ }
    const t = setTimeout(dispensarAviso, 7000);
    return () => clearTimeout(t);
  }, [c.chegou]);

  if (!conta) return null;
  const m = c.chegou;
  const previa = m ? (m.texto || (m.anexo?.tipo.startsWith("audio/") ? "🎤 Áudio" : m.anexo?.tipo.startsWith("image/") ? "📷 Foto"
    : m.anexo?.tipo.startsWith("video/") ? "🎬 Vídeo" : m.anexo ? `📎 ${m.anexo.nome}` : "Nova mensagem")) : "";
  return (
    <>
      {c.aberto && !c.suporte && <Suspense fallback={null}><PainelChat /></Suspense>}
      {m && !c.aberto && (
        <button type="button" className="ch-chegou" onClick={abrirChat}>
          <span className="ch-chegou-marca"><MarcaVision tamanho={26} /></span>
          <span className="ch-chegou-texto"><strong>{m.de === "sistema" ? "Vision" : "Suporte Vision"}</strong><span>{previa}</span></span>
          <span className="ch-chegou-x" role="button" aria-label="Dispensar" onClick={(e) => { e.stopPropagation(); dispensarAviso(); }}>×</span>
        </button>
      )}
    </>
  );
}
