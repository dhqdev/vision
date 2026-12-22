/**
 * A conversa do usuário com o suporte. Celular: tela inteira, acompanhando o
 * teclado (no iPhone o teclado não encolhe a página: a altura vem do
 * visualViewport). Tablet e notebook: painel à direita, por cima do app.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { MarcaVision } from "../components/Marca";
import { ConversaChat, IC } from "./Conversa";
import { fecharChat, useChat, zerarNaoLidas } from "./estado";
import { useConversa } from "./useConversa";
import { useAcompanharTeclado } from "./teclado";
import "../styles/chat.css";

const SUGESTOES = ["Um título não está abrindo", "Quero ajuda com os add-ons", "As legendas não aparecem", "Tenho uma sugestão"];

export default function PainelChat() {
  const raiz = useRef<HTMLDivElement>(null);
  const [visivel, setVisivel] = useState(document.visibilityState === "visible");
  const [saindo, setSaindo] = useState(false);
  const c = useChat();
  const conversa = useConversa("cliente", undefined, visivel);
  useAcompanharTeclado(raiz);

  useEffect(() => {
    const f = () => setVisivel(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  useEffect(() => { if (visivel) zerarNaoLidas(); }, [visivel, conversa.mensagens.length]);

  const fechar = useCallback(() => {
    setSaindo(true);
    setTimeout(fecharChat, 180);
  }, []);

  // Botão voltar (Android, gesto do iPhone no app instalado) fecha a conversa, não o app.
  useEffect(() => {
    let empurrou = false;
    let fechouPeloVoltar = false;
    const aoVoltar = () => { fechouPeloVoltar = true; fechar(); };
    const t = setTimeout(() => {
      history.pushState({ ...(history.state ?? {}), visionChat: 1 }, "");
      empurrou = true;
      window.addEventListener("popstate", aoVoltar);
    }, 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("popstate", aoVoltar);
      if (empurrou && !fechouPeloVoltar && history.state?.visionChat) history.back();
    };
  }, [fechar]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); fechar(); } };
    window.addEventListener("keydown", k);
    document.documentElement.classList.add("ch-aberto");
    return () => { window.removeEventListener("keydown", k); document.documentElement.classList.remove("ch-aberto"); };
  }, [fechar]);

  const online = c.suporteOnline || conversa.suporteOnline;
  const status = conversa.digitando ? "digitando…" : online ? "online agora · responde em minutos" : "deixe sua mensagem: respondemos assim que possível";

  return (
    <div className={`ch-painel-fundo${saindo ? " saindo" : ""}`} onClick={fechar}>
      <div ref={raiz} className={`ch-painel${saindo ? " saindo" : ""}`} role="dialog" aria-modal="true" aria-label="Conversa com o suporte"
        onClick={(e) => e.stopPropagation()}>
        <header className="ch-topo">
          <button type="button" className="ch-topo-voltar" onClick={fechar} aria-label="Fechar conversa">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
          </button>
          <span className={`ch-topo-avatar${online ? " online" : ""}`}><MarcaVision tamanho={26} />{online && <i className="ch-online" />}</span>
          <span className="ch-topo-nome"><strong>Suporte Vision</strong><small className={conversa.digitando ? "digitando" : online ? "online" : ""}>{status}</small></span>
          <button type="button" className="ch-topo-fechar" onClick={fechar} aria-label="Fechar">{IC.fechar}</button>
        </header>
        <ConversaChat conversa={conversa} lado="cliente" visivel={visivel} focar avatarOutra={<MarcaVision tamanho={16} quieta />}
          vazio={(
            <div className="ch-vazio">
              <span className="ch-vazio-marca"><MarcaVision tamanho={44} /></span>
              <h2>Fale com a gente</h2>
              <p>Tire dúvidas, mande uma foto do problema, um vídeo ou um áudio. Respondemos por aqui mesmo.</p>
              <div className="ch-sugestoes">
                {SUGESTOES.map((s) => <button key={s} type="button" onClick={() => conversa.enviarTexto(s)}>{s}</button>)}
              </div>
            </div>
          )} />
      </div>
    </div>
  );
}
