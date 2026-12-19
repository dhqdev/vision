/**
 * Carregamento e esqueletos (trazidos do Ovion): o cubo violeta girando e os
 * blocos cinza pulsando no lugar das fileiras, grades e textos.
 */
import type { CSSProperties, ReactNode } from "react";
import { useEhCelular } from "./tela";
import "../styles/cubo.css";
import "../styles/esqueleto.css";

type Tamanho = "tela" | "bloco" | "mini";

export function CuboCarregando({ tamanho = "bloco", texto, className }: { tamanho?: Tamanho; texto?: string; className?: string }) {
  return (
    <div className={`cubo-carregando cubo-${tamanho}${className ? ` ${className}` : ""}`} role="status" aria-live="polite" aria-label={texto || "Carregando"}>
      <div className="cubo-palco" aria-hidden="true">
        <div className="cubo">
          <i className="cubo-face cf-frente" />
          <i className="cubo-face cf-tras" />
          <i className="cubo-face cf-cima" />
          <i className="cubo-face cf-baixo" />
          <i className="cubo-face cf-esq" />
          <i className="cubo-face cf-dir" />
        </div>
      </div>
      {texto && <span className="cubo-texto">{texto}</span>}
    </div>
  );
}

type Comum = { rotulo?: string; className?: string };

function Raiz({ rotulo, className, children }: Comum & { children: ReactNode }) {
  return (
    <div className={`esq-raiz${className ? ` ${className}` : ""}`} role="status" aria-live="polite" aria-label={rotulo || "Carregando"}>
      {children}
    </div>
  );
}

const tom = (i: number, n: number) => ({ "--esq-tom": String(Math.max(0.35, 1 - (i / Math.max(1, n)) * 0.7)) }) as CSSProperties;

export function EsqueletoFileiras({ quantas = 2, deitado, rotulo, className }: Comum & { quantas?: number; deitado?: boolean }) {
  const celular = useEhCelular();
  const larga = deitado ?? !celular;
  const n = larga ? 6 : 8;
  return (
    <Raiz rotulo={rotulo} className={`esq-fileiras${className ? ` ${className}` : ""}`}>
      {Array.from({ length: quantas }, (_, k) => (
        <section key={k} className={`fileira esq-fileira${larga ? " fileira-deitada" : ""}`}>
          <header><h2><i className="esq-b esq-titulo" /></h2></header>
          <div className="fileira-trilho">
            {Array.from({ length: n }, (_, i) => <i key={i} className={`esq-b ${larga ? "esq-deitado" : "esq-capa"}`} style={tom(i, n)} />)}
          </div>
        </section>
      ))}
    </Raiz>
  );
}

export function EsqueletoGrade({ quantos = 12, formato = "capa", rotulo, className }: Comum & { quantos?: number; formato?: "capa" | "deitado" | "quadrado" }) {
  return (
    <Raiz rotulo={rotulo} className={`esq-grade esq-grade-${formato}${className ? ` ${className}` : ""}`}>
      {Array.from({ length: quantos }, (_, i) => <i key={i} className="esq-b" style={tom(i % 6, 6)} />)}
    </Raiz>
  );
}

export function EsqueletoLinhas({ linhas = 6, icone = true, formato = "lista", rotulo, className }: Comum & { linhas?: number; icone?: boolean; formato?: "lista" | "conversa" }) {
  return (
    <Raiz rotulo={rotulo} className={`esq-linhas esq-${formato}${className ? ` ${className}` : ""}`}>
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="esq-linha" style={tom(i, linhas)}>
          {icone && <i className="esq-b esq-icone" />}
          <span>
            <i className="esq-b esq-l1" style={{ width: `${[62, 48, 70, 55, 40, 66][i % 6]}%` }} />
            {formato === "lista" && <i className="esq-b esq-l2" style={{ width: `${[38, 30, 44, 26, 34, 40][i % 6]}%` }} />}
          </span>
        </div>
      ))}
    </Raiz>
  );
}

export function EsqueletoTexto({ linhas = 3, rotulo, className }: Comum & { linhas?: number }) {
  return (
    <Raiz rotulo={rotulo} className={`esq-texto${className ? ` ${className}` : ""}`}>
      {Array.from({ length: linhas }, (_, i) => <i key={i} className="esq-b" style={{ width: i === linhas - 1 ? "58%" : `${92 - (i % 3) * 6}%` }} />)}
    </Raiz>
  );
}
