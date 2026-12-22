/**
 * A conversa em si (bolhas + campo de escrever), a mesma no app do cliente e no
 * suporte. Texto, foto, vídeo, áudio gravado na hora, PDF e qualquer documento.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  MAX_ANEXO, duracaoLegivel, medirVideo, prepararFoto, rotasDo, tamanhoLegivel, urlDoAnexo,
  type Anexo, type Lado, type Mensagem, type Pendente,
} from './api';
import { gravacaoDisponivel, useGravador } from './gravador';
import type { Conversa as EstadoConversa } from './useConversa';
import '../styles/chat.css';
import { EsqueletoLinhas } from '../components/Carregando';

const tr = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export const IC = {
  mais: <svg viewBox="0 0 24 24" {...tr}><path d="M12 5v14M5 12h14" /></svg>,
  enviar: <svg viewBox="0 0 24 24" {...tr}><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  mic: <svg viewBox="0 0 24 24" {...tr}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>,
  lixo: <svg viewBox="0 0 24 24" {...tr}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>,
  foto: <svg viewBox="0 0 24 24" {...tr}><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-8 8" /></svg>,
  doc: <svg viewBox="0 0 24 24" {...tr}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>,
  play: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5Z" /></svg>,
  pausa: <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>,
  fechar: <svg viewBox="0 0 24 24" {...tr}><path d="M6 6l12 12M18 6 6 18" /></svg>,
  baixar: <svg viewBox="0 0 24 24" {...tr}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>,
  um: <svg viewBox="0 0 16 16" {...tr}><path d="m3.5 8.5 3 3 6-7" /></svg>,
  dois: <svg viewBox="0 0 20 16" {...tr}><path d="m1.5 8.5 3 3 6-7M8.5 11.5l1 0 6-7" /></svg>,
  relogio: <svg viewBox="0 0 16 16" {...tr}><circle cx="8" cy="8" r="6" /><path d="M8 5v3l2 1.5" /></svg>,
  erro: <svg viewBox="0 0 24 24" {...tr}><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.5" /></svg>,
  baixo: <svg viewBox="0 0 24 24" {...tr}><path d="m6 9 6 6 6-6" /></svg>,
};

const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function dia(ms: number): string {
  const d = new Date(ms);
  const hoje = new Date();
  const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return 'Hoje';
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  const mesmoAno = d.getFullYear() === hoje.getFullYear();
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'short', ...(mesmoAno ? {} : { year: 'numeric' }) });
}

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)"'\]])/g;
function TextoComLinks({ texto }: { texto: string }) {
  const partes = texto.split(URL_RE);
  return <>{partes.map((p, i) => (i % 2 === 1
    ? <a key={i} href={p} target="_blank" rel="noreferrer noopener">{p}</a>
    : <span key={i}>{p}</span>))}</>;
}

/* ───────────── anexos ───────────── */

function useUrl(rota: string | null, local?: string): string | null {
  const [url, setUrl] = useState<string | null>(local ?? null);
  useEffect(() => {
    if (local || !rota) return;
    let vivo = true;
    urlDoAnexo(rota).then((u) => { if (vivo) setUrl(u); }).catch(() => { /* fica o espaço */ });
    return () => { vivo = false; };
  }, [rota, local]);
  return url;
}

const proporcao = (l: number, a: number) => (l > 0 && a > 0 ? Math.min(Math.max(l / a, 0.5), 2.2) : 4 / 3);

function Foto({ rota, local, largura, altura, nome, aoAbrir }: { rota: string | null; local?: string; largura: number; altura: number; nome: string; aoAbrir: (url: string) => void }) {
  const url = useUrl(rota, local);
  const [pronta, setPronta] = useState(false);
  return (
    <button type="button" className={`ch-foto${pronta ? ' pronta' : ''}`} style={{ aspectRatio: String(proporcao(largura, altura)) }}
      onClick={() => url && aoAbrir(url)} aria-label={`Abrir foto ${nome}`}>
      {url && <img src={url} alt="" onLoad={() => setPronta(true)} draggable={false} />}
    </button>
  );
}

function Video({ rota, local, largura, altura }: { rota: string | null; local?: string; largura: number; altura: number }) {
  const url = useUrl(rota, local);
  return (
    <div className="ch-video" style={{ aspectRatio: String(proporcao(largura, altura)) }}>
      {url && <video src={url} controls playsInline preload="metadata" />}
    </div>
  );
}

const VELOCIDADES = [1, 1.5, 2];
let tocandoAgora: HTMLAudioElement | null = null;

function Audio({ rota, local, duracaoMs }: { rota: string | null; local?: string; duracaoMs: number }) {
  const url = useUrl(rota, local);
  const el = useRef<HTMLAudioElement>(null);
  const [tocando, setTocando] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(duracaoMs / 1000);
  const [vel, setVel] = useState(1);
  const [falhou, setFalhou] = useState(false);
  const alternar = () => {
    const a = el.current;
    if (!a) return;
    if (a.paused) {
      if (tocandoAgora && tocandoAgora !== a) tocandoAgora.pause();
      tocandoAgora = a;
      void a.play().catch(() => setFalhou(true));
    } else a.pause();
  };
  const pular = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = el.current;
    if (!a || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
  };
  const prog = dur ? Math.min(1, pos / dur) : 0;
  if (falhou && url) {
    return <a className="ch-arquivo" href={url} download="audio">{IC.baixar}<span><strong>Áudio</strong><small>Este aparelho não toca este formato. Toque para baixar.</small></span></a>;
  }
  return (
    <div className="ch-audio">
      <button type="button" className="ch-audio-play" onClick={alternar} disabled={!url} aria-label={tocando ? 'Pausar áudio' : 'Tocar áudio'}>
        {tocando ? IC.pausa : IC.play}
      </button>
      <div className="ch-audio-trilho" onPointerDown={pular} role="slider" aria-label="Posição do áudio"
        aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(pos)}>
        <div className="ch-audio-onda" aria-hidden="true">
          {Array.from({ length: 28 }, (_, i) => (
            <i key={i} className={i / 28 < prog ? 'on' : ''} style={{ height: `${30 + ((i * 37) % 11) * 6 + ((i * 13) % 5) * 4}%` }} />
          ))}
        </div>
      </div>
      <div className="ch-audio-lado">
        <span className="ch-audio-tempo">{duracaoLegivel((tocando || pos ? pos : dur) * 1000)}</span>
        <button type="button" className="ch-audio-vel" onClick={() => {
          const n = VELOCIDADES[(VELOCIDADES.indexOf(vel) + 1) % VELOCIDADES.length];
          setVel(n);
          if (el.current) el.current.playbackRate = n;
        }}>{String(vel).replace('.', ',')}×</button>
      </div>
      {url && (
        <audio ref={el} src={url} preload="metadata"
          onPlay={() => setTocando(true)} onPause={() => setTocando(false)}
          onEnded={() => { setTocando(false); setPos(0); }}
          onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (isFinite(d) && d > 0) setDur(d); e.currentTarget.playbackRate = vel; }}
          onError={() => setFalhou(true)} />
      )}
    </div>
  );
}

function extensao(nome: string, tipo: string): string {
  const e = /\.([a-z0-9]{1,5})$/i.exec(nome)?.[1];
  if (e) return e.toUpperCase();
  if (tipo === 'application/pdf') return 'PDF';
  return 'ARQ';
}

function Arquivo({ a, rota, local, aoAbrirPdf }: { a: Pick<Anexo, 'nome' | 'tipo' | 'tamanho'>; rota: string | null; local?: string; aoAbrirPdf: (url: string, nome: string) => void }) {
  const [url, setUrl] = useState<string | null>(local ?? null);
  const [abrindo, setAbrindo] = useState(false);
  const pdf = a.tipo === 'application/pdf';
  const abrir = async () => {
    let u = url;
    if (!u && rota) {
      setAbrindo(true);
      try { u = await urlDoAnexo(rota); setUrl(u); } catch { setAbrindo(false); return; }
      setAbrindo(false);
    }
    if (!u) return;
    if (pdf) { aoAbrirPdf(u, a.nome); return; }
    const l = document.createElement('a');
    l.href = u; l.download = a.nome || 'arquivo';
    document.body.appendChild(l); l.click(); l.remove();
  };
  return (
    <button type="button" className="ch-arquivo" onClick={() => void abrir()}>
      <span className={`ch-arquivo-ext${pdf ? ' pdf' : ''}`}>{extensao(a.nome, a.tipo)}</span>
      <span className="ch-arquivo-info">
        <strong>{a.nome || 'Arquivo'}</strong>
        <small>{abrindo ? 'Abrindo…' : `${tamanhoLegivel(a.tamanho)} · ${pdf ? 'Toque para ver' : 'Toque para baixar'}`}</small>
      </span>
    </button>
  );
}

function ConteudoDoAnexo({ a, rota, local, aoVer }: { a: Anexo; rota: string | null; local?: string; aoVer: Visor }) {
  if (a.tipo.startsWith('image/') && a.tipo !== 'image/svg+xml' && a.tipo !== 'application/octet-stream') {
    return <Foto rota={rota} local={local} largura={a.largura} altura={a.altura} nome={a.nome} aoAbrir={(u) => aoVer({ url: u, tipo: 'foto', nome: a.nome })} />;
  }
  if (a.tipo.startsWith('audio/')) return <Audio rota={rota} local={local} duracaoMs={a.duracaoMs} />;
  if (a.tipo.startsWith('video/')) return <Video rota={rota} local={local} largura={a.largura} altura={a.altura} />;
  return <Arquivo a={a} rota={rota} local={local} aoAbrirPdf={(u, nome) => aoVer({ url: u, tipo: 'pdf', nome })} />;
}

/* ───────────── visualizador ───────────── */

type AlvoVisor = { url: string; tipo: 'foto' | 'pdf'; nome: string };
type Visor = (a: AlvoVisor) => void;

function Visualizador({ alvo, aoFechar }: { alvo: AlvoVisor; aoFechar: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); aoFechar(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [aoFechar]);
  return (
    <div className="ch-visor" role="dialog" aria-modal="true" aria-label={alvo.nome} onClick={aoFechar}>
      <div className="ch-visor-barra" onClick={(e) => e.stopPropagation()}>
        <span>{alvo.nome}</span>
        <a href={alvo.url} download={alvo.nome || 'arquivo'} aria-label="Baixar">{IC.baixar}</a>
        <button type="button" onClick={aoFechar} aria-label="Fechar">{IC.fechar}</button>
      </div>
      {alvo.tipo === 'foto' ? (
        <img src={alvo.url} alt={alvo.nome} onClick={(e) => e.stopPropagation()} />
      ) : (
        <div className="ch-visor-pdf" onClick={(e) => e.stopPropagation()}>
          <object data={alvo.url} type="application/pdf" aria-label={alvo.nome}>
            <p>Este aparelho não mostra PDF aqui. Use o botão de baixar.</p>
          </object>
        </div>
      )}
    </div>
  );
}

/* ───────────── campo de escrever ───────────── */

export interface ItemMenu { id: string; rotulo: string; icone: ReactNode; aoEscolher: () => void }

function Compositor({ conversa, itensExtras, aoErro, focarAoAbrir }: {
  conversa: EstadoConversa; itensExtras?: ItemMenu[]; aoErro: (m: string) => void; focarAoAbrir?: boolean;
}) {
  const [texto, setTexto] = useState('');
  const [menu, setMenu] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const midia = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);
  const podeGravar = useMemo(gravacaoDisponivel, []);
  const toque = useMemo(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches, []);

  const gravador = useGravador(
    (g) => {
      const ext = g.tipo.includes('webm') ? 'webm' : g.tipo.includes('ogg') ? 'ogg' : 'm4a';
      conversa.enviarArquivo({ blob: g.blob, tipo: g.tipo, nome: `audio-${Date.now()}.${ext}`, url: URL.createObjectURL(g.blob), duracaoMs: g.duracaoMs, largura: 0, altura: 0 });
    },
    aoErro,
  );

  // Altura do campo acompanha o texto (até 6 linhas).
  useLayoutEffect(() => {
    const t = campo.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 148)}px`;
  }, [texto]);

  useEffect(() => {
    // No celular o teclado não sobe sozinho (cobriria a conversa ao abrir).
    if (focarAoAbrir && !toque) campo.current?.focus({ preventScroll: true });
  }, [focarAoAbrir, toque]);

  const mandar = () => {
    if (!texto.trim()) return;
    conversa.enviarTexto(texto);
    setTexto('');
    // Mantém o teclado aberto no celular (o foco não sai do campo).
    campo.current?.focus({ preventScroll: true });
  };

  const arquivos = async (lista: FileList | File[] | null) => {
    const fs = Array.from(lista ?? []);
    let legenda = texto.trim();
    for (const f of fs.slice(0, 10)) {
      if (f.size > MAX_ANEXO) { aoErro(`“${f.name}” passa de 15 MB.`); continue; }
      try {
        if (f.type.startsWith('image/') && !/svg/.test(f.type)) {
          const p = await prepararFoto(f);
          if (p.blob.size > MAX_ANEXO) { aoErro(`“${f.name}” passa de 15 MB.`); continue; }
          conversa.enviarArquivo({ ...p, url: URL.createObjectURL(p.blob), duracaoMs: 0 }, legenda);
        } else if (f.type.startsWith('video/')) {
          const m = await medirVideo(f);
          conversa.enviarArquivo({ blob: f, tipo: f.type, nome: f.name || 'video.mp4', url: URL.createObjectURL(f), ...m }, legenda);
        } else {
          conversa.enviarArquivo({ blob: f, tipo: f.type || 'application/octet-stream', nome: f.name || 'arquivo', url: URL.createObjectURL(f), duracaoMs: 0, largura: 0, altura: 0 }, legenda);
        }
        if (legenda) { legenda = ''; setTexto(''); }
      } catch (e) {
        aoErro(e instanceof Error ? e.message : 'Não consegui anexar este arquivo');
      }
    }
  };

  // Colar foto (Ctrl+V) no notebook.
  const colar = (e: React.ClipboardEvent) => {
    const fs = Array.from(e.clipboardData?.files ?? []);
    if (fs.length) { e.preventDefault(); void arquivos(fs); }
  };

  const itens: ItemMenu[] = [
    { id: 'midia', rotulo: 'Foto ou vídeo', icone: IC.foto, aoEscolher: () => midia.current?.click() },
    { id: 'doc', rotulo: 'Documento ou PDF', icone: IC.doc, aoEscolher: () => docs.current?.click() },
    ...(itensExtras ?? []),
  ];

  if (gravador.gravando) {
    return (
      <div className="ch-compor gravando">
        <button type="button" className="ch-redondo" onClick={gravador.cancelar} aria-label="Descartar áudio">{IC.lixo}</button>
        <div className="ch-gravando">
          <span className="ch-gravando-ponto" style={{ transform: `scale(${1 + gravador.nivel * 0.9})` }} />
          <span className="ch-gravando-tempo">{duracaoLegivel(gravador.ms)}</span>
          <span className="ch-gravando-dica">Gravando…</span>
        </div>
        <button type="button" className="ch-redondo ch-enviar" onClick={gravador.parar} aria-label="Enviar áudio" data-vibrar="confirmar">{IC.enviar}</button>
      </div>
    );
  }

  return (
    <div className="ch-compor">
      <input ref={midia} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { void arquivos(e.target.files); e.target.value = ''; }} />
      <input ref={docs} type="file" multiple hidden onChange={(e) => { void arquivos(e.target.files); e.target.value = ''; }} />
      <div className="ch-mais-caixa">
        <button type="button" className={`ch-redondo ch-mais${menu ? ' aberto' : ''}`} onClick={() => setMenu((v) => !v)}
          aria-label="Anexar" aria-expanded={menu}>{IC.mais}</button>
        {menu && (
          <>
            <div className="ch-menu-fundo" onClick={() => setMenu(false)} />
            <div className="ch-menu" role="menu">
              {itens.map((i) => (
                <button key={i.id} type="button" role="menuitem" onClick={() => { setMenu(false); i.aoEscolher(); }}>
                  <span className="ch-menu-icone">{i.icone}</span>{i.rotulo}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <textarea ref={campo} className="ch-campo" rows={1} value={texto} placeholder="Mensagem"
        enterKeyHint={toque ? 'enter' : 'send'} maxLength={4000} aria-label="Escreva uma mensagem"
        onChange={(e) => { setTexto(e.target.value); if (e.target.value.trim()) conversa.digitou(); }}
        onPaste={colar}
        onKeyDown={(e) => {
          // No notebook Enter manda (Shift+Enter quebra a linha); no celular Enter quebra a linha.
          if (e.key === 'Enter' && !e.shiftKey && !toque && !e.nativeEvent.isComposing) { e.preventDefault(); mandar(); }
        }} />
      {texto.trim() || !podeGravar ? (
        <button key="enviar" type="button" className="ch-redondo ch-enviar ch-troca" onClick={mandar} disabled={!texto.trim()} aria-label="Enviar"
          onPointerDown={(e) => e.preventDefault()}>{IC.enviar}</button>
      ) : (
        <button key="mic" type="button" className="ch-redondo ch-mic ch-troca" onClick={() => void gravador.comecar()} aria-label="Gravar áudio">{IC.mic}</button>
      )}
    </div>
  );
}

/* ───────────── a conversa ───────────── */

type Item =
  | { k: 'dia'; id: string; rotulo: string }
  | { k: 'm'; id: string; m: Mensagem; primeira: boolean; ultima: boolean }
  | { k: 'p'; id: string; p: Pendente; primeira: boolean; ultima: boolean };

export function ConversaChat({ conversa, lado, usuarioId, visivel, vazio, itensExtras, aviso, aoAviso, focar, avatarOutra }: {
  conversa: EstadoConversa; lado: Lado; usuarioId?: string; visivel: boolean; vazio?: ReactNode;
  /** A carinha de quem está do outro lado, ao lado da última bolha de cada sequência dela. */
  avatarOutra?: ReactNode;
  itensExtras?: ItemMenu[];
  /** Aviso de erro vindo de fora (o painel ou o app mostram no mesmo lugar). */
  aviso?: string | null; aoAviso?: (m: string | null) => void; focar?: boolean;
}) {
  const rotas = rotasDo(lado, usuarioId);
  const lista = useRef<HTMLDivElement>(null);
  const noFim = useRef(true);
  const alturaAntes = useRef<number | null>(null);
  const [verNovas, setVerNovas] = useState(false);
  const [visor, setVisor] = useState<AlvoVisor | null>(null);
  const [acao, setAcao] = useState<Mensagem | null>(null);
  const [avisoLocal, setAvisoLocal] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const mostrarAviso = useCallback((m: string | null) => { if (aoAviso) aoAviso(m); else setAvisoLocal(m); }, [aoAviso]);
  const textoAviso = aviso ?? avisoLocal;

  useEffect(() => {
    if (!textoAviso) return;
    const t = setTimeout(() => mostrarAviso(null), 5000);
    return () => clearTimeout(t);
  }, [textoAviso, mostrarAviso]);

  const { mensagens, pendentes, lidaOutroAte } = conversa;
  const itens = useMemo(() => {
    const r: Item[] = [];
    let ultimoDia = '';
    type Base = { de: string; em: number };
    const todos: ({ m: Mensagem } | { p: Pendente })[] = [...mensagens.map((m) => ({ m })), ...pendentes.map((p) => ({ p }))];
    const base = (x: { m: Mensagem } | { p: Pendente }): Base => ('m' in x ? { de: x.m.de, em: x.m.criadoEm } : { de: lado, em: x.p.criadoEm });
    todos.forEach((x, i) => {
      const b = base(x);
      const d = new Date(b.em).toDateString();
      if (d !== ultimoDia) { r.push({ k: 'dia', id: `d${d}`, rotulo: dia(b.em) }); ultimoDia = d; }
      const ant = i > 0 ? base(todos[i - 1]) : null;
      const prox = i < todos.length - 1 ? base(todos[i + 1]) : null;
      const junto = (o: Base | null) => !!o && o.de === b.de && Math.abs(o.em - b.em) < 5 * 60_000 && new Date(o.em).toDateString() === d && b.de !== 'sistema';
      const primeira = !junto(ant), ultima = !junto(prox);
      if ('m' in x) r.push({ k: 'm', id: `m${x.m.id}`, m: x.m, primeira, ultima });
      else r.push({ k: 'p', id: `p${x.p.idLocal}`, p: x.p, primeira, ultima });
    });
    return r;
  }, [mensagens, pendentes, lado]);

  // Fica grudado no fim quando chega coisa nova; ao carregar as antigas, não pula.
  useLayoutEffect(() => {
    const el = lista.current;
    if (!el) return;
    if (alturaAntes.current !== null) {
      el.scrollTop += el.scrollHeight - alturaAntes.current;
      alturaAntes.current = null;
      return;
    }
    const ultimo = itens[itens.length - 1];
    const minha = ultimo && ((ultimo.k === 'p') || (ultimo.k === 'm' && ultimo.m.de === lado && Date.now() - ultimo.m.criadoEm < 10_000));
    if (noFim.current || minha) { el.scrollTop = el.scrollHeight; setVerNovas(false); }
    else if (ultimo) setVerNovas(true);
  }, [itens, lado]);

  // Fotos que carregam depois mudam a altura: continua no fim.
  useEffect(() => {
    const el = lista.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (noFim.current) el.scrollTop = el.scrollHeight; });
    const dentro = el.firstElementChild;
    if (dentro) ro.observe(dentro);
    ro.observe(el);
    return () => ro.disconnect();
  }, [conversa.carregando]);

  useEffect(() => { if (visivel && lista.current) lista.current.scrollTop = lista.current.scrollHeight; }, [visivel]);

  const carregandoMais = useRef(false);
  const aoRolar = () => {
    const el = lista.current;
    if (!el) return;
    noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (noFim.current) setVerNovas(false);
    if (el.scrollTop < 200 && conversa.temMais && !carregandoMais.current) {
      carregandoMais.current = true;
      alturaAntes.current = el.scrollHeight;
      void conversa.carregarMais().catch(() => { alturaAntes.current = null; }).finally(() => { carregandoMais.current = false; });
    }
  };

  const irProFim = () => {
    const el = lista.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setVerNovas(false);
  };

  // Segurar (celular) ou botão direito (notebook) numa mensagem: copiar ou apagar.
  const segurar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abrirAcoes = (m: Mensagem) => { if (!m.apagada && m.de !== 'sistema') setAcao(m); };
  const toques = (m: Mensagem) => ({
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); abrirAcoes(m); },
    onTouchStart: () => { segurar.current = setTimeout(() => abrirAcoes(m), 500); },
    onTouchEnd: () => { if (segurar.current) clearTimeout(segurar.current); },
    onTouchMove: () => { if (segurar.current) clearTimeout(segurar.current); },
  });

  const podeApagar = (m: Mensagem) => m.de === lado && (lado === 'admin' || Date.now() - m.criadoEm < 24 * 3600_000);

  // As mensagens que chegam (ou saem) com a conversa aberta entram com uma animação;
  // as que já estavam lá quando ela abriu, não.
  const jaEstavam = useRef<number | null>(null);
  if (jaEstavam.current === null && !conversa.carregando) {
    jaEstavam.current = conversa.mensagens.reduce((mx, m) => Math.max(mx, m.id), 0);
  }
  const chegou = (id: number) => jaEstavam.current !== null && id > jaEstavam.current;

  const marcaLeitura = (m: Mensagem) => (m.id <= lidaOutroAte
    ? <span className="ch-lida sim" aria-label="Lida">{IC.dois}</span>
    : <span className="ch-lida" aria-label="Enviada">{IC.um}</span>);

  return (
    <div className={`ch-conversa${arrastando ? ' arrastando' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setArrastando(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setArrastando(false); }}
      onDrop={(e) => {
        e.preventDefault(); setArrastando(false);
        const fs = Array.from(e.dataTransfer?.files ?? []);
        if (fs.length) window.dispatchEvent(new CustomEvent('vision-chat-soltou', { detail: fs }));
      }}>
      <div className="ch-lista" ref={lista} onScroll={aoRolar} data-carregando-mais={conversa.temMais ? '1' : undefined}>
        <div className="ch-lista-dentro">
          {conversa.carregando && <EsqueletoLinhas linhas={5} formato="conversa" rotulo="Carregando as mensagens" />}
          {conversa.erro && !conversa.carregando && (
            <div className="ch-erro-carregar"><p>{conversa.erro}</p><button type="button" onClick={conversa.recarregar}>Tentar de novo</button></div>
          )}
          {!conversa.carregando && !conversa.erro && itens.length === 0 && vazio}
          {conversa.temMais && !conversa.carregando && <div className="ch-mais-antigas">Carregando mensagens antigas…</div>}
          {itens.map((it) => {
            if (it.k === 'dia') return <div key={it.id} className="ch-dia"><span>{it.rotulo}</span></div>;
            if (it.k === 'm') {
              const m = it.m;
              if (m.de === 'sistema') {
                return <div key={it.id} className="ch-sistema"><span>{m.texto}</span><time>{hora(m.criadoEm)}</time></div>;
              }
              const minha = m.de === lado;
              const so = !m.texto && !!m.anexo && /^(image|video)\//.test(m.anexo.tipo) && m.anexo.tipo !== 'application/octet-stream';
              return (
                <div key={it.id} className={`ch-msg ${minha ? 'minha' : 'outra'}${it.primeira ? ' primeira' : ''}${it.ultima ? ' ultima' : ''}${chegou(m.id) && !m.idLocal ? ' chegou' : ''}${!minha && avatarOutra ? ' com-avatar' : ''}`}>
                  {!minha && avatarOutra && it.ultima && <span className="ch-msg-avatar" aria-hidden="true">{avatarOutra}</span>}
                  <div className={`ch-bolha${so ? ' so-midia' : ''}${m.apagada ? ' apagada' : ''}`} {...toques(m)}>
                    {m.apagada ? <span className="ch-apagada">Mensagem apagada</span> : (
                      <>
                        {m.anexo && <ConteudoDoAnexo a={m.anexo} rota={rotas.anexo(m.anexo.id)} aoVer={setVisor} />}
                        {m.texto && <p className="ch-texto"><TextoComLinks texto={m.texto} /></p>}
                      </>
                    )}
                    <span className="ch-meta"><time>{hora(m.criadoEm)}</time>{minha && !m.apagada && marcaLeitura(m)}</span>
                  </div>
                </div>
              );
            }
            const p = it.p;
            const a = p.arquivo;
            const so = !p.texto && !!a && /^(image|video)\//.test(a.tipo);
            return (
              <div key={it.id} className={`ch-msg minha pendente chegou${it.primeira ? ' primeira' : ''}${it.ultima ? ' ultima' : ''}${p.erro ? ' com-erro' : ''}`}>
                <div className={`ch-bolha${so ? ' so-midia' : ''}`}>
                  {a && <ConteudoDoAnexo a={{ id: 0, tipo: a.tipo, nome: a.nome, tamanho: a.blob.size, duracaoMs: a.duracaoMs, largura: a.largura, altura: a.altura }}
                    rota={null} local={a.url} aoVer={setVisor} />}
                  {a && !p.erro && p.progresso < 1 && (
                    <span className="ch-progresso" aria-label="Enviando"><i style={{ width: `${Math.max(4, p.progresso * 100)}%` }} /></span>
                  )}
                  {p.texto && <p className="ch-texto"><TextoComLinks texto={p.texto} /></p>}
                  <span className="ch-meta"><time>{hora(p.criadoEm)}</time><span className="ch-lida">{p.erro ? IC.erro : IC.relogio}</span></span>
                </div>
                {p.erro && (
                  <div className="ch-falhou">
                    <span>{p.erro}</span>
                    <button type="button" onClick={() => conversa.tentarDeNovo(p.idLocal)}>Tentar de novo</button>
                    <button type="button" onClick={() => conversa.descartar(p.idLocal)}>Descartar</button>
                  </div>
                )}
              </div>
            );
          })}
          {conversa.digitando && (
            <div className={`ch-msg outra primeira ultima chegou${avatarOutra ? ' com-avatar' : ''}`}>
              {avatarOutra && <span className="ch-msg-avatar" aria-hidden="true">{avatarOutra}</span>}
              <div className="ch-bolha ch-digitando" aria-label="Digitando"><span /><span /><span /></div>
            </div>
          )}
        </div>
      </div>
      {verNovas && <button type="button" className="ch-ver-novas" onClick={irProFim} aria-label="Ir para as mensagens novas">{IC.baixo}</button>}
      {textoAviso && <div className="ch-aviso" role="status">{textoAviso}</div>}
      <Soltar conversa={conversa} aoErro={mostrarAviso} />
      <Compositor conversa={conversa} itensExtras={itensExtras} aoErro={mostrarAviso} focarAoAbrir={focar} />
      {visor && <Visualizador alvo={visor} aoFechar={() => setVisor(null)} />}
      {acao && (
        <div className="ch-acoes-fundo" onClick={() => setAcao(null)}>
          <div className="ch-acoes" role="menu" onClick={(e) => e.stopPropagation()}>
            {acao.texto && (
              <button type="button" role="menuitem" onClick={() => { void navigator.clipboard?.writeText(acao.texto).catch(() => { /* sem permissão */ }); setAcao(null); mostrarAviso('Texto copiado'); }}>
                Copiar texto
              </button>
            )}
            {podeApagar(acao) && (
              <button type="button" role="menuitem" className="perigo" onClick={() => {
                const m = acao; setAcao(null);
                void conversa.apagar(m.id).catch((e) => mostrarAviso(e instanceof Error ? e.message : 'Não consegui apagar'));
              }}>Apagar para todos</button>
            )}
            <button type="button" role="menuitem" onClick={() => setAcao(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Arquivos soltos em cima da conversa (notebook): manda como se tivesse escolhido no "+". */
function Soltar({ conversa, aoErro }: { conversa: EstadoConversa; aoErro: (m: string) => void }) {
  useEffect(() => {
    const f = async (e: Event) => {
      for (const arq of ((e as CustomEvent<File[]>).detail ?? []).slice(0, 10)) {
        if (arq.size > MAX_ANEXO) { aoErro(`“${arq.name}” passa de 15 MB.`); continue; }
        try {
          if (arq.type.startsWith('image/') && !/svg/.test(arq.type)) {
            const p = await prepararFoto(arq);
            conversa.enviarArquivo({ ...p, url: URL.createObjectURL(p.blob), duracaoMs: 0 });
          } else {
            const m = arq.type.startsWith('video/') ? await medirVideo(arq) : { largura: 0, altura: 0, duracaoMs: 0 };
            conversa.enviarArquivo({ blob: arq, tipo: arq.type || 'application/octet-stream', nome: arq.name, url: URL.createObjectURL(arq), ...m });
          }
        } catch (err) { aoErro(err instanceof Error ? err.message : 'Não consegui anexar'); }
      }
    };
    window.addEventListener('vision-chat-soltou', f);
    return () => window.removeEventListener('vision-chat-soltou', f);
  }, [conversa, aoErro]);
  return null;
}
