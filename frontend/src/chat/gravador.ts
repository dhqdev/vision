/**
 * Gravar áudio no chat. iPhone (Safari, também no app da tela inicial) grava em
 * MP4/AAC; Chrome e Android, em MP4 quando dá e senão WebM/Opus. O formato vai
 * junto do arquivo para o outro lado tocar.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const FORMATOS = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
export const MAX_GRAVACAO_MS = 5 * 60 * 1000;

export function gravacaoDisponivel(): boolean {
  return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

function formato(): string {
  for (const f of FORMATOS) {
    try { if (MediaRecorder.isTypeSupported(f)) return f; } catch { /* navegador antigo */ }
  }
  return '';
}

export interface Gravacao { blob: Blob; tipo: string; duracaoMs: number }

export function useGravador(aoTerminar: (g: Gravacao) => void, aoFalhar: (msg: string) => void) {
  const [gravando, setGravando] = useState(false);
  const [ms, setMs] = useState(0);
  const [nivel, setNivel] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const fluxo = useRef<MediaStream | null>(null);
  const pedacos = useRef<Blob[]>([]);
  const inicio = useRef(0);
  const cancelado = useRef(false);
  const relogio = useRef<ReturnType<typeof setInterval> | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const terminar = useRef(aoTerminar);
  useEffect(() => { terminar.current = aoTerminar; }, [aoTerminar]);

  const limpar = useCallback(() => {
    if (relogio.current) { clearInterval(relogio.current); relogio.current = null; }
    fluxo.current?.getTracks().forEach((t) => t.stop());
    fluxo.current = null;
    void ctx.current?.close().catch(() => { /* já fechado */ });
    ctx.current = null;
    rec.current = null;
    setGravando(false);
    setMs(0);
    setNivel(0);
  }, []);

  useEffect(() => () => { cancelado.current = true; try { rec.current?.stop(); } catch { /* parado */ } limpar(); }, [limpar]);

  const comecar = useCallback(async () => {
    if (rec.current) return;
    if (!gravacaoDisponivel()) { aoFalhar('Este navegador não grava áudio. Atualize o navegador ou mande uma mensagem escrita.'); return; }
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const nome = (e as DOMException)?.name;
      aoFalhar(nome === 'NotAllowedError' || nome === 'SecurityError'
        ? 'Libere o microfone para o Vision nos ajustes do navegador e tente de novo.'
        : 'Não encontrei um microfone neste aparelho.');
      return;
    }
    const f = formato();
    let r: MediaRecorder;
    try {
      r = f ? new MediaRecorder(s, { mimeType: f, audioBitsPerSecond: 64000 }) : new MediaRecorder(s);
    } catch {
      s.getTracks().forEach((t) => t.stop());
      aoFalhar('Não consegui gravar neste navegador.');
      return;
    }
    fluxo.current = s;
    rec.current = r;
    pedacos.current = [];
    cancelado.current = false;
    r.ondataavailable = (e) => { if (e.data?.size) pedacos.current.push(e.data); };
    r.onstop = () => {
      const duracaoMs = Date.now() - inicio.current;
      const tipo = (r.mimeType || f || 'audio/mp4').split(';')[0];
      const blob = new Blob(pedacos.current, { type: tipo });
      const cancelou = cancelado.current;
      limpar();
      if (!cancelou && blob.size > 0 && duracaoMs >= 600) terminar.current({ blob, tipo, duracaoMs });
    };
    // Medidor do volume (a bolinha pulsa com a voz).
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const c = new AC();
      const an = c.createAnalyser();
      an.fftSize = 256;
      c.createMediaStreamSource(s).connect(an);
      ctx.current = c;
      const buf = new Uint8Array(an.frequencyBinCount);
      const medir = () => {
        if (!ctx.current) return;
        an.getByteTimeDomainData(buf);
        let pico = 0;
        for (const v of buf) pico = Math.max(pico, Math.abs(v - 128));
        setNivel(Math.min(1, pico / 64));
        requestAnimationFrame(medir);
      };
      requestAnimationFrame(medir);
    } catch { /* sem medidor */ }
    inicio.current = Date.now();
    // Em pedaços de 1 s: se a aba fechar no meio, o que já gravou não some de uma vez.
    r.start(1000);
    setGravando(true);
    relogio.current = setInterval(() => {
      const passou = Date.now() - inicio.current;
      setMs(passou);
      if (passou >= MAX_GRAVACAO_MS) { try { r.stop(); } catch { /* parado */ } }
    }, 200);
  }, [aoFalhar, limpar]);

  const parar = useCallback(() => {
    cancelado.current = false;
    try { rec.current?.stop(); } catch { limpar(); }
  }, [limpar]);

  const cancelar = useCallback(() => {
    cancelado.current = true;
    try { rec.current?.stop(); } catch { /* parado */ }
    limpar();
  }, [limpar]);

  return { gravando, ms, nivel, comecar, parar, cancelar };
}
