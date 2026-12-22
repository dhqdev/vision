/**
 * Perguntas do app numa janela de vidro, no lugar do confirm() e do prompt()
 * do navegador (que destoam, somem em alguns apps instalados e não obedecem ao
 * controle da TV):
 *
 *   if (await confirmar({ titulo: "Remover o add-on?", ok: "Remover", perigo: true })) ...
 *   const senha = await perguntar({ titulo: "Excluir a conta", campo: { rotulo: "Sua senha", senha: true } });
 *
 * <RaizDialogos /> fica montado no App e mostra uma pergunta por vez.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import "../styles/dialogo.css";

export interface Pergunta {
  titulo: string;
  texto?: string;
  ok?: string;
  cancelar?: string;
  perigo?: boolean;
  /** `vazio`: aceita responder sem nada escrito (apagar uma anotação). */
  campo?: { rotulo: string; valor?: string; senha?: boolean; dica?: string; vazio?: boolean };
}

interface Aberta extends Pergunta { responder: (v: string | null) => void }

let mostrar: ((p: Aberta) => void) | null = null;

/** O que a pessoa digitou ("" sem campo), ou null se desistiu. */
export function perguntar(p: Pergunta): Promise<string | null> {
  return new Promise((responder) => {
    if (mostrar) mostrar({ ...p, responder });
    else responder(null);
  });
}

export const confirmar = async (p: Omit<Pergunta, "campo">): Promise<boolean> => (await perguntar(p)) !== null;

export function RaizDialogos() {
  const [p, setP] = useState<Aberta | null>(null);
  useEffect(() => {
    mostrar = (nova) => setP((antes) => { antes?.responder(null); return nova; });
    return () => { mostrar = null; };
  }, []);
  if (!p) return null;
  const fechar = (v: string | null) => { setP(null); p.responder(v); };
  return createPortal(<Janela key={p.titulo + (p.texto ?? "")} p={p} aoFechar={fechar} />, document.body);
}

function Janela({ p, aoFechar }: { p: Aberta; aoFechar: (v: string | null) => void }) {
  const caixa = useRef<HTMLFormElement>(null);
  const [valor, setValor] = useState(p.campo?.valor ?? "");
  const [antes] = useState(() => document.activeElement as HTMLElement | null);

  useEffect(() => {
    const el = caixa.current;
    // Com campo, já dá para digitar; sem campo, o foco fica no botão que não estraga nada.
    (el?.querySelector<HTMLElement>("input") ?? el?.querySelector<HTMLElement>(p.perigo ? "[data-desistir]" : "[type=submit]"))?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); aoFechar(null); return; }
      if (e.key !== "Tab" || !el) return;
      const itens = [...el.querySelectorAll<HTMLElement>("input, button:not(:disabled)")];
      const i = itens.indexOf(document.activeElement as HTMLElement);
      const alvo = e.shiftKey ? (i <= 0 ? itens.length - 1 : i - 1) : (i + 1) % itens.length;
      e.preventDefault();
      itens[alvo]?.focus();
    };
    window.addEventListener("keydown", tecla, true);
    return () => {
      window.removeEventListener("keydown", tecla, true);
      if (antes?.isConnected) antes.focus();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const falta = !!p.campo && !p.campo.vazio && !valor.trim();
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (falta) return;
    aoFechar(p.campo ? valor : "");
  };
  return (
    <div className="dlg-fundo" onPointerDown={(e) => { if (e.target === e.currentTarget) aoFechar(null); }}>
      <form ref={caixa} className="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-titulo" aria-describedby={p.texto ? "dlg-texto" : undefined} onSubmit={enviar}>
        <h2 id="dlg-titulo">{p.titulo}</h2>
        {p.texto && <p id="dlg-texto">{p.texto}</p>}
        {p.campo && (
          <label>
            <span>{p.campo.rotulo}</span>
            <input type={p.campo.senha ? "password" : "text"} value={valor} placeholder={p.campo.dica} autoComplete={p.campo.senha ? "current-password" : "off"}
              onChange={(e) => setValor(e.target.value)} />
          </label>
        )}
        <div className="dlg-botoes">
          <button type="button" className="dlg-botao" data-desistir onClick={() => aoFechar(null)}>{p.cancelar ?? "Cancelar"}</button>
          <button type="submit" className={`dlg-botao ${p.perigo ? "perigo" : "principal"}`} disabled={falta}>{p.ok ?? "Continuar"}</button>
        </div>
      </form>
    </div>
  );
}
