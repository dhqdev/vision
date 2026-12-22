/** Segurar o OK num título: o que dá para fazer com ele, num painel do lado. */
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { enc, post } from "../api";
import { IconeInfo, IconeMais, IconeOk, IconePlay } from "../components/Icones";
import { abrirTitulo, assistir } from "../lib/abrir";
import { alternarNaLista, naLista, useBiblioteca } from "../lib/biblioteca";
import { chaveDe } from "../lib/inicio";
import type { MetaPreview } from "../types";
import { aoVoltar } from "./controle";
import { avisarNaTv } from "./tv";

export interface Opcoes {
  meta: MetaPreview;
  video?: string;
  /** Tirar do Continuar assistindo. */
  aoTirar?: () => void;
}

const IconeX = () => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;
const IconeOlho = () => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>;

function Botao({ icone, children, aoClicar, inicio }: { icone: ReactNode; children: ReactNode; aoClicar: () => void; inicio?: boolean }) {
  return <button type="button" className="tv-opcao" data-tv-inicio={inicio ? "" : undefined} onClick={aoClicar}>{icone}<span>{children}</span></button>;
}

export function OpcoesTv({ de, aoFechar }: { de: Opcoes; aoFechar: () => void }) {
  useBiblioteca();
  const { meta: m, video, aoTirar } = de;
  const guardado = naLista(m.type, m.id);
  useEffect(() => aoVoltar(() => { aoFechar(); return true; }), [aoFechar]);
  const visto = () => {
    aoFechar();
    void post(`/api/library/${enc(m.type)}/${enc(m.id)}/watched`, { watched: true, name: m.name, poster: m.poster, posterShape: m.posterShape })
      .then(() => { avisarNaTv("Marcado como visto"); aoTirar?.(); }).catch(() => avisarNaTv("Não deu para marcar agora"));
  };
  return createPortal(
    <div className="tv-opcoes" role="dialog" aria-modal="true" aria-label={`Opções de ${m.name}`} onClick={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className="tv-opcoes-painel">
        <h2>{m.name}</h2>
        <div data-tv-coluna="">
          <Botao icone={<IconePlay />} inicio aoClicar={() => { aoFechar(); assistir(m.type, m.id, video, m.releaseInfo); }}>{video || aoTirar ? "Continuar assistindo" : "Assistir"}</Botao>
          <Botao icone={<IconeInfo />} aoClicar={() => { aoFechar(); abrirTitulo(m); }}>Mais informações</Botao>
          <Botao icone={guardado ? <IconeOk /> : <IconeMais />} aoClicar={() => {
            void alternarNaLista(m).then((sim) => avisarNaTv(sim ? "Guardado na Minha lista" : "Tirado da Minha lista")).catch(() => avisarNaTv("Não deu para mudar a lista agora"));
            aoFechar();
          }}>{guardado ? "Tirar da Minha lista" : "Pôr na Minha lista"}</Botao>
          {m.type === "movie" && <Botao icone={<IconeOlho />} aoClicar={visto}>Já vi este filme</Botao>}
          {aoTirar && <Botao icone={<IconeX />} aoClicar={() => { aoTirar(); aoFechar(); }}>Tirar do Continuar assistindo</Botao>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** O painel de opções de uma tela: `abrir` vai nos cartões, `painel` no fim dela. */
export function useOpcoes() {
  const [de, setDe] = useState<Opcoes | null>(null);
  return { abrir: setDe, painel: de && <OpcoesTv key={chaveDe(de.meta)} de={de} aoFechar={() => setDe(null)} /> };
}
