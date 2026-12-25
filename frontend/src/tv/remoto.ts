/**
 * O lado da TV do "jogar para a TV" (lib/naTv.ts): enquanto o Vision está na
 * tela, um pedido fica esperando no servidor. É ele que diz que a TV está
 * ligada, e a resposta traz o que o celular pediu. Um pedido que espera, e não
 * uma conexão aberta, porque funciona até nas TVs mais antigas.
 */
import { currentUser, post } from "../api";
import { aoMudarNaTv, playerDaTv, type PedidoDaTv } from "../lib/naTv";
import { startPlayback, type PlayState } from "../pages/Detail";
import { avisarNaTv } from "./tv";

const CHAVE_ID = "vision.tv.id";
const CHAVE_NOME = "vision.tv.nome";
export const NOMES_DA_TV = ["", "Sala", "Quarto", "Cozinha", "Escritório"] as const;

const guardado = (k: string) => { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } };
export const nomeDaTv = () => guardado(CHAVE_NOME);
let acordar: () => void = () => undefined;
export function definirNomeDaTv(nome: string) {
  try { localStorage.setItem(CHAVE_NOME, nome); } catch { /* sem espaço */ }
  void contar(true); // sai com o nome antigo e volta com o novo
}

let id = "";
function idDaTv() {
  if (id) return id;
  id = guardado(CHAVE_ID);
  if (!id) {
    id = `tv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    try { localStorage.setItem(CHAVE_ID, id); } catch { /* vale até fechar */ }
  }
  return id;
}

type Recado = PedidoDaTv & { n: number; profile?: string; from?: string };

const estado = () => playerDaTv()?.estado() ?? null;
let acompanhado = false;

/** Conta ao celular o que está passando agora (ou que a TV saiu). */
function contar(saiu = false): Promise<void> {
  return post<{ followed?: boolean } | null>("/api/remote/tv/state", { id: idDaTv(), state: saiu ? null : estado(), left: saiu })
    .then((r) => { if (r) acompanhado = !!r.followed; }, () => undefined);
}

const endereco = (u?: string) => !u || /^(https?:\/\/|\/)/i.test(u);

function abrir(r: Recado & { type: "play" }) {
  const p = r.play as PlayState | undefined;
  const pb = p?.item?.playback;
  if (!p || !p.type || !p.id || !p.videoId || !pb || !["http", "hls", "torrent"].includes(pb.kind) || !endereco(pb.url)) return;
  avisarNaTv(`${/iPhone|iPad|Android/.test(r.from ?? "") ? "Do celular" : "De outro aparelho"}: ${p.name}`, 4000);
  startPlayback({
    ...p, resumeAt: r.position ?? 0, noMeio: true, aviso: undefined, voltarPara: undefined,
    // Continua no "Continuar assistindo" de quem mandou, seja qual for o perfil da TV.
    perfil: r.profile || currentUser()?.id,
  });
}

function fazer(r: Recado) {
  if (r.type === "play") { abrir(r); return; }
  const p = playerDaTv();
  if (!p) return;
  if (r.type === "pause") p.pausar();
  else if (r.type === "resume") p.tocar();
  else if (r.type === "seek") p.irPara(r.position ?? 0);
  else if (r.type === "skip") p.pular(r.seconds ?? 0);
  else if (r.type === "next") p.proximo();
  else if (r.type === "stop") p.parar();
}

/** Fica à escuta até a função devolvida ser chamada. */
export function ligarRemoto(): () => void {
  let vivo = true;
  let depois = 0; // o último recado recebido
  let mudou = 0;
  const espera = (ms: number) => new Promise<void>((r) => { const t = window.setTimeout(r, ms); acordar = () => { clearTimeout(t); r(); }; });
  const voltas = async () => {
    let falhas = 0;
    while (vivo) {
      if (document.hidden) { await espera(60_000); continue; }
      const comecou = Date.now();
      try {
        const r = await post<{ commands: Recado[]; followed: boolean }>("/api/remote/tv", { id: idDaTv(), name: nomeDaTv(), after: depois, state: estado() });
        falhas = 0;
        acompanhado = r.followed;
        if (!vivo) return;
        for (const c of r.commands) {
          depois = Math.max(depois, c.n);
          // Um de cada vez, e o próximo pedido já sai: é ele que diz ao celular que a TV recebeu.
          window.setTimeout(() => { try { fazer(c); } catch { /* o player já saiu */ } }, 0);
        }
        // Um servidor que responde sem esperar não vira uma enxurrada de pedidos.
        if (!r.commands.length && Date.now() - comecou < 500) await espera(1000);
      } catch {
        falhas++;
        await espera(Math.min(30_000, 2000 * falhas));
      }
    }
  };
  void voltas();
  aoMudarNaTv(() => { clearTimeout(mudou); mudou = window.setTimeout(() => { if (vivo) void contar(); }, 120); });
  // Com o controle aberto no celular, a posição vai de tempos em tempos.
  const relogio = window.setInterval(() => { if (acompanhado && !document.hidden && playerDaTv()) void contar(); }, 10_000);
  const visivel = () => { if (document.hidden) void contar(true); else acordar(); };
  const voltou = () => acordar();
  document.addEventListener("visibilitychange", visivel);
  window.addEventListener("online", voltou);
  return () => {
    vivo = false;
    acordar();
    clearInterval(relogio);
    clearTimeout(mudou);
    aoMudarNaTv(() => undefined);
    document.removeEventListener("visibilitychange", visivel);
    window.removeEventListener("online", voltou);
    void contar(true);
  };
}
