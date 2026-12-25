/**
 * Um pedido que a tela já fez antes: voltando a ela, o que veio da outra vez aparece na
 * hora, e a resposta nova chega por trás e só troca se mudou. Vale enquanto o app está
 * aberto (trocar de perfil recarrega a página).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, get } from "../api";

interface Lembrado { em: number; dado: unknown }
const lembrados = new Map<string, Lembrado>();
/** As respostas mais antigas saem: a TV tem pouca memória. */
const MAXIMO = 40;
const pedidos = new Map<string, Promise<unknown>>();

function pedir<T>(url: string): Promise<T> {
  let p = pedidos.get(url);
  if (!p) {
    p = get<T>(url).then((dado) => {
      const antes = lembrados.get(url);
      // Igual ao que já se tinha: devolve o mesmo objeto, e a tela nem redesenha.
      const d = antes && JSON.stringify(antes.dado) === JSON.stringify(dado) ? antes.dado : dado;
      lembrados.delete(url);
      lembrados.set(url, { em: Date.now(), dado: d });
      if (lembrados.size > MAXIMO) lembrados.delete(lembrados.keys().next().value as string);
      return d;
    }).finally(() => { pedidos.delete(url); });
    pedidos.set(url, p);
  }
  return p as Promise<T>;
}

/** O que veio da outra vez, se ainda vale (até `validade` ms). */
export function lembrado<T>(url: string, validade = Infinity): T | undefined {
  const l = lembrados.get(url);
  return l && Date.now() - l.em < validade ? (l.dado as T) : undefined;
}

/** O que veio da outra vez, se ainda vale; senão pede. `validade` 0 (as páginas seguintes de uma lista) pede sempre e não guarda. */
export function pedirLembrado<T>(url: string, validade: number): Promise<T> {
  if (!validade) return get<T>(url);
  const l = lembrado<T>(url, validade);
  return l === undefined ? pedir<T>(url) : Promise.resolve(l);
}

/** Deixa a resposta guardada antes de a tela abrir. */
export async function adiantar(url: string): Promise<void> {
  if (!lembrados.has(url)) await pedir(url).catch(() => undefined);
}


/** A pessoa mudou algo (tirou um título da lista): o que está guardado muda junto. */
export function mudarLembrado<T>(url: string, f: (dado: T) => T) {
  const l = lembrados.get(url);
  if (!l) return;
  lembrados.set(url, { em: l.em, dado: f(l.dado as T) });
}

/** O mesmo que useLoad, para um GET. `url` vazia não pede nada; `fresco`: por quanto tempo (ms) o que já veio dispensa pedir de novo. */
export function useLembrado<T>(url: string, fresco = 0) {
  const [resposta, setResposta] = useState<{ url: string; data?: T; erro?: string } | null>(null);
  const [vez, setVez] = useState(0);
  const forcar = useRef(false);
  useEffect(() => {
    if (!url) return;
    const l = lembrados.get(url);
    if (l && !forcar.current && Date.now() - l.em < fresco) return;
    forcar.current = false;
    let vivo = true;
    pedir<T>(url)
      .then((data) => { if (vivo) setResposta((r) => (r?.url === url && r.data === data && !r.erro ? r : { url, data })); })
      .catch((e) => { if (vivo) setResposta({ url, erro: errorMessage(e) }); });
    return () => { vivo = false; };
  }, [url, vez, fresco]);
  const desta = resposta?.url === url ? resposta : null;
  const data = desta?.data ?? (url ? (lembrados.get(url)?.dado as T | undefined) : undefined) ?? null;
  const reload = useCallback(() => { forcar.current = true; setVez((v) => v + 1); }, []);
  return { data, error: data ? null : desta?.erro ?? null, loading: !!url && !data && !desta, reload };
}
