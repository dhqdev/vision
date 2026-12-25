/**
 * Perfis da conta (até 10), como num serviço de streaming: cada um com a
 * própria lista, o próprio "continuar assistindo", ajustes e buscas. Moram no
 * servidor (GET/POST/PATCH/DELETE /api/profiles); o aparelho guarda qual
 * perfil está nele e manda em toda chamada (cabeçalho X-Vision-Profile).
 *
 * A escolha "Quem está assistindo?" abre uma vez por aba, ao entrar. Trocar de
 * perfil recarrega a página no perfil novo.
 */
import { currentUser, definirPerfilDasChamadas, del, enc, get, onAuthChange, patch, post } from "../api";
import { CATEGORIAS_AVATAR } from "./avatares.gerados";

export { CATEGORIAS_AVATAR };

export interface Perfil {
  id: string;
  name: string;
  avatar: string;
  kids: boolean;
  maxAge: number;
  main: boolean;
  hasPin: boolean;
  position: number;
}

export interface DadosPerfil {
  name?: string;
  avatar?: string;
  kids?: boolean;
  maxAge?: number;
  /** 4 números; "" tira o PIN. */
  pin?: string;
}

export const MAX_NOME = 20;
export const IDADES_KIDS = [0, 10, 12, 14, 16] as const;
export const EVENTO_ABRIR = "vision-perfis";

export const AVATARES: readonly string[] = CATEGORIAS_AVATAR.reduce<string[]>((l, c) => {
  for (const a of c.avatares) l.push(a.id);
  return l;
}, []);
const VALIDOS = new Set(AVATARES);

export function avatarUrl(avatar: string): string {
  return VALIDOS.has(avatar) ? `/avatares/${avatar}.svg` : "";
}

/* ───────────── estado ───────────── */

const uid = () => currentUser()?.id ?? "";
const chaveAtivo = () => `vision.perfil.${uid()}`;
const chaveLista = () => `vision.perfis.${uid()}`;
const CHAVE_ESCOLHIDO = "vision.perfil-escolhido";

function ler<T>(chave: string, padrao: T): T {
  try {
    const v = localStorage.getItem(chave);
    return v ? (JSON.parse(v) as T) : padrao;
  } catch {
    return padrao;
  }
}
function gravar(chave: string, v: unknown) {
  try {
    localStorage.setItem(chave, JSON.stringify(v));
  } catch {
    /* armazenamento cheio ou bloqueado */
  }
}

let lista: Perfil[] = ler<Perfil[]>(chaveLista(), []);
let maximo = 10;
let versao = 0;
const ouvintes = new Set<() => void>();
const avisar = () => {
  versao++;
  ouvintes.forEach((f) => f());
};

export const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
};
export const versaoAtual = () => versao;

/** O perfil deste aparelho (o principal, que tem o id da conta, se nenhum foi escolhido). */
export function idAtivo(): string {
  return ler<string>(chaveAtivo(), "") || uid();
}

export function perfis(): Perfil[] {
  return lista;
}

export function limitePerfis(): number {
  return maximo;
}

/** O perfil ativo (enquanto a lista não chegou, um principal provisório com o nome da conta). */
export function ativo(): Perfil {
  const id = idAtivo();
  const p = lista.find((x) => x.id === id) ?? lista.find((x) => x.main);
  if (p) return p;
  const u = currentUser();
  return { id: uid(), name: u?.name || u?.email.split("@")[0] || "Perfil", avatar: "", kids: false, maxAge: 12, main: true, hasPin: false, position: 0 };
}

/** O perfil ativo é o principal (quem cuida da conta: só ele mexe em Kids e PIN dos outros). */
export const ehPrincipal = () => ativo().main;

/**
 * Um título que veio do celular toca na TV no perfil de quem mandou, sem trocar
 * o perfil da TV: só as chamadas do player, enquanto ele está aberto.
 */
let emprestado: { id: string } | null = null;
export function emprestarPerfil(id?: string): object | null {
  return (emprestado = id ? { id } : null);
}
export function devolverPerfil(e: object | null) {
  if (emprestado === e) emprestado = null;
}

// Toda chamada à API leva o perfil deste aparelho.
definirPerfilDasChamadas(() => {
  const id = emprestado?.id ?? idAtivo();
  return id && id !== uid() ? id : null;
});

/** Busca os perfis da conta. Um perfil apagado em outro aparelho volta para o principal. */
let pedido: Promise<Perfil[]> | null = null;
export function carregarPerfis(): Promise<Perfil[]> {
  if (!uid()) return Promise.resolve([]);
  pedido ??= get<{ profiles: Perfil[]; max: number }>("/api/profiles")
    .then((r) => {
      lista = r.profiles;
      maximo = r.max || 10;
      gravar(chaveLista(), lista);
      const id = ler<string>(chaveAtivo(), "");
      if (id && !lista.some((p) => p.id === id)) {
        try {
          localStorage.removeItem(chaveAtivo());
        } catch {
          /* nada */
        }
        location.reload();
      }
      avisar();
      return lista;
    })
    .finally(() => {
      pedido = null;
    });
  return pedido;
}

onAuthChange((u) => {
  lista = u ? ler<Perfil[]>(chaveLista(), []) : [];
  if (!u) {
    try {
      sessionStorage.removeItem(CHAVE_ESCOLHIDO);
    } catch {
      /* nada */
    }
  }
  avisar();
});

/* ───────────── escolha ───────────── */

/** A escolha de perfil já foi feita nesta aba (ela abre sozinha uma vez, ao entrar). */
export function jaEscolheu(): boolean {
  try {
    return sessionStorage.getItem(CHAVE_ESCOLHIDO) === "1";
  } catch {
    return true;
  }
}
export function marcarEscolhido(): void {
  try {
    sessionStorage.setItem(CHAVE_ESCOLHIDO, "1");
  } catch {
    /* nada */
  }
}

/** Entra no perfil: o mesmo segue na hora; outro recarrega a página nele. */
export function entrar(id: string): void {
  marcarEscolhido();
  if (id === idAtivo()) return;
  gravar(chaveAtivo(), id);
  location.reload();
}

/** Abre a escolha de perfil (ou já a gerência). */
export function abrirPerfis(modo: "escolher" | "gerenciar" = "escolher"): void {
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR, { detail: modo }));
}

/* ───────────── criar, editar, apagar ───────────── */

export async function criar(dados: DadosPerfil): Promise<Perfil> {
  const r = await post<{ profile: Perfil }>("/api/profiles", dados);
  await carregarPerfis();
  return r.profile;
}

export async function editar(id: string, dados: DadosPerfil): Promise<Perfil> {
  const r = await patch<{ profile: Perfil }>(`/api/profiles/${enc(id)}`, dados);
  await carregarPerfis();
  return r.profile;
}

export async function apagar(id: string): Promise<void> {
  await del(`/api/profiles/${enc(id)}`);
  await carregarPerfis();
}

/** Confere o PIN no servidor. */
export async function conferirPin(id: string, pin: string): Promise<boolean> {
  try {
    await post(`/api/profiles/${enc(id)}/unlock`, { pin });
    return true;
  } catch {
    return false;
  }
}
