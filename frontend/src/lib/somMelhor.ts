/**
 * Som melhor no próprio aparelho (Web Audio), como o "Nivelar volume" do Ovion:
 *
 * - Nivelar volume: um compressor suave sobe os diálogos baixos e segura as
 *   explosões (bom para ver de noite ou no celular).
 * - Realçar vozes: um equalizador que destaca a faixa da voz (1–4 kHz) e tira
 *   um pouco do grave que abafa a fala.
 * - Reforço de volume: ganho acima do máximo do aparelho (até 400%), com um
 *   limitador no fim para o som não estourar.
 *
 * Nada disso passa pelo servidor: custa quase nada de processador e vale na hora.
 *
 * Cuidado que manda no código: depois que o vídeo entra no Web Audio, não sai
 * mais. Um vídeo de outro site sem CORS ficaria mudo, e o HLS nativo do Safari
 * também (bug do WebKit). Por isso só entra quando o navegador garante o som:
 * vídeo do próprio Vision com crossorigin ou vídeo por MSE (blob:).
 */

type Ctx = AudioContext;

class SomMelhor {
  private ctx: Ctx | null = null;
  private graveCorte: BiquadFilterNode | null = null;
  private voz: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private ganho: GainNode | null = null;
  private limite: DynamicsCompressorNode | null = null;
  private ligados = new WeakSet<HTMLMediaElement>();
  private nivelar = false;
  private vozes = false;
  private reforco = 1;

  /** Dá para tratar o som deste vídeo sem correr o risco de deixá-lo mudo? */
  podeTratar(video: HTMLVideoElement | null, apple: boolean): boolean {
    if (!video) return false;
    if (this.ligados.has(video)) return true;
    const Classe = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Classe) return false;
    const src = video.currentSrc || video.src;
    if (!src) return false;
    if (src.startsWith("blob:")) return true;
    // HLS tocado pelo próprio Safari: o WebKit entrega silêncio ao Web Audio.
    if (apple && /\.m3u8|\/hls\//i.test(src)) return false;
    try {
      // Do próprio Vision (mesmo endereço) ou de fora com CORS pedido (crossorigin).
      return new URL(src, location.href).origin === location.origin || !!video.crossOrigin;
    } catch {
      return false;
    }
  }

  ajustar(nivelar: boolean, vozes: boolean, reforco = 100): void {
    this.nivelar = nivelar;
    this.vozes = vozes;
    this.reforco = Math.max(1, reforco / 100);
    this.aplicar();
  }

  /** Algum tratamento ligado (só então vale pôr o vídeo no Web Audio). */
  private ativo(): boolean {
    return this.nivelar || this.vozes || this.reforco > 1;
  }

  /** Liga o vídeo à corrente de som (só com um toque da pessoa: o navegador exige). */
  ligar(video: HTMLVideoElement | null, apple: boolean): void {
    if (!video || !this.ativo() || this.ligados.has(video) || !this.podeTratar(video, apple)) {
      void this.ctx?.resume().catch(() => undefined);
      return;
    }
    const ctx = this.criar();
    if (!ctx) return;
    void ctx.resume().then(() => {
      // Contexto parado (sem toque ainda): ligar agora deixaria o vídeo mudo.
      if (ctx.state !== "running" || this.ligados.has(video) || !this.graveCorte) return;
      try {
        ctx.createMediaElementSource(video).connect(this.graveCorte);
        this.ligados.add(video);
        video.addEventListener("play", () => void ctx.resume().catch(() => undefined), { passive: true });
      } catch {
        /* navegador sem suporte: o som segue normal */
      }
    }).catch(() => undefined);
  }

  ligado(video: HTMLVideoElement | null): boolean {
    return !!video && this.ligados.has(video);
  }

  private criar(): Ctx | null {
    if (this.ctx) return this.ctx;
    const Classe = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Classe) return null;
    try {
      const ctx = new Classe();
      this.graveCorte = ctx.createBiquadFilter();
      this.graveCorte.type = "lowshelf";
      this.graveCorte.frequency.value = 180;
      this.voz = ctx.createBiquadFilter();
      this.voz.type = "peaking";
      this.voz.frequency.value = 2600;
      this.voz.Q.value = 0.8;
      this.compressor = ctx.createDynamicsCompressor();
      this.ganho = ctx.createGain();
      // Limitador: com o reforço alto, segura os picos em vez de estourar.
      this.limite = ctx.createDynamicsCompressor();
      this.limite.threshold.value = -2;
      this.limite.knee.value = 0;
      this.limite.ratio.value = 20;
      this.limite.attack.value = 0.003;
      this.limite.release.value = 0.25;
      this.graveCorte.connect(this.voz);
      this.voz.connect(this.compressor);
      this.compressor.connect(this.ganho);
      this.ganho.connect(this.limite);
      this.limite.connect(ctx.destination);
      this.ctx = ctx;
      this.aplicar();
      return ctx;
    } catch {
      return null;
    }
  }

  private aplicar(): void {
    const { ctx, graveCorte, voz, compressor, ganho } = this;
    if (!ctx || !graveCorte || !voz || !compressor || !ganho) return;
    const t = ctx.currentTime;
    graveCorte.gain.setTargetAtTime(this.vozes ? -4 : 0, t, 0.05);
    voz.gain.setTargetAtTime(this.vozes ? 5 : 0, t, 0.05);
    if (this.nivelar) {
      compressor.threshold.setTargetAtTime(-28, t, 0.05);
      compressor.knee.setTargetAtTime(30, t, 0.05);
      compressor.ratio.setTargetAtTime(3, t, 0.05);
      compressor.attack.setTargetAtTime(0.01, t, 0.05);
      compressor.release.setTargetAtTime(0.3, t, 0.05);
      ganho.gain.setTargetAtTime(1.35 * this.reforco, t, 0.05);
    } else {
      compressor.threshold.setTargetAtTime(0, t, 0.05);
      compressor.ratio.setTargetAtTime(1, t, 0.05);
      // A voz realçada sobe o volume: um pouco menos de ganho evita estourar.
      ganho.gain.setTargetAtTime((this.vozes ? 0.85 : 1) * this.reforco, t, 0.05);
    }
  }
}

export const somMelhor = new SomMelhor();
