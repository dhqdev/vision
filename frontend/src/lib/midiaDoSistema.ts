/**
 * O vídeo nos controles do aparelho (tela de bloqueio, notificação, fone e a
 * janela flutuante): nome, capa e os botões. É por aqui também que o navegador
 * abre a janela flutuante sozinho quando a pessoa sai do app, onde ele deixa.
 */
export interface AcoesDeMidia {
  play: () => void;
  pause: () => void;
  /** Ausentes no ao vivo. */
  pular?: (s: number) => void;
  irPara?: (t: number) => void;
  proximo?: () => void;
  janela?: () => void;
}

type Acao = MediaSessionAction | "enterpictureinpicture";

const definir = (a: Acao, f: ((d: MediaSessionActionDetails) => void) | null) => {
  try { navigator.mediaSession.setActionHandler(a as MediaSessionAction, f); } catch { /* o navegador não tem este botão */ }
};

export function nomearMidia(m: { titulo: string; detalhe?: string; capa?: string }) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: m.detalhe || m.titulo, artist: m.detalhe ? m.titulo : "Vision", artwork: m.capa ? [{ src: m.capa }] : [] });
  } catch { /* capa com endereço que ele não aceita */ }
}

/** O vídeo foi embora: o nome dele não fica na tela de bloqueio. */
export function esquecerMidia() {
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
}

export function ligarMidia(acoes: () => AcoesDeMidia, tem: { tempo: boolean; proximo: boolean; janela: boolean }): () => void {
  if (!("mediaSession" in navigator)) return () => undefined;
  const lista: [Acao, ((d: MediaSessionActionDetails) => void) | null][] = [
    ["play", () => acoes().play()],
    ["pause", () => acoes().pause()],
    ["seekbackward", tem.tempo ? (d) => acoes().pular?.(-(d.seekOffset || 10)) : null],
    ["seekforward", tem.tempo ? (d) => acoes().pular?.(d.seekOffset || 10) : null],
    ["seekto", tem.tempo ? (d) => { if (d.seekTime !== undefined) acoes().irPara?.(d.seekTime); } : null],
    ["nexttrack", tem.proximo ? () => acoes().proximo?.() : null],
    ["enterpictureinpicture", tem.janela ? () => acoes().janela?.() : null],
  ];
  for (const [a, f] of lista) definir(a, f);
  return () => { for (const [a] of lista) definir(a, null); };
}

export function posicaoDaMidia(t: number, total: number, velocidade: number) {
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
  try {
    if (total > 0 && isFinite(total)) navigator.mediaSession.setPositionState({ duration: total, position: Math.min(Math.max(0, t), total), playbackRate: velocidade || 1 });
    else navigator.mediaSession.setPositionState();
  } catch { /* valores que ele não aceita */ }
}
