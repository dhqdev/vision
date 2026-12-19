/**
 * Estado de uma conversa (usuário com o suporte, ou o suporte com um usuário):
 * carrega, recebe na hora pelo canal ao vivo, manda com bolha otimista e
 * reenvio, marca como lida quando está à vista.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { aoEventoChat } from "./estado";
import {
  ErroChat, apagarMensagem, avisarDigitando, lembrarAnexo, mandarMensagem, marcarLida, novoIdLocal, rotasDo, subirArquivo, verPagina,
  type Lado, type Mensagem, type Pendente, type PessoaDoChat,
} from "./api";

function juntar(lista: Mensagem[], novas: Mensagem[]): Mensagem[] {
  if (!novas.length) return lista;
  const porId = new Map(lista.map((m) => [m.id, m]));
  for (const m of novas) porId.set(m.id, m);
  return [...porId.values()].sort((a, b) => a.id - b.id);
}

export interface Conversa {
  mensagens: Mensagem[]; pendentes: Pendente[]; temMais: boolean; carregando: boolean; erro: string | null;
  /** Até qual mensagem o outro lado já leu (os dois tracinhos). */
  lidaOutroAte: number; digitando: boolean; suporteOnline: boolean;
  /** Do lado do suporte: quem é a pessoa da conversa. */
  pessoa: PessoaDoChat | null;
  enviarTexto(texto: string): void;
  enviarArquivo(a: NonNullable<Pendente["arquivo"]>, texto?: string): void;
  tentarDeNovo(idLocal: string): void;
  descartar(idLocal: string): void;
  carregarMais(): Promise<void>;
  apagar(id: number): Promise<void>;
  digitou(): void;
  recarregar(): void;
}

export function useConversa(lado: Lado, usuarioId: string | undefined, visivel: boolean): Conversa {
  const chave = `${lado}:${usuarioId ?? ""}`;
  const rotasRef = useRef(rotasDo(lado, usuarioId));
  rotasRef.current = rotasDo(lado, usuarioId);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [temMais, setTemMais] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [lidaOutroAte, setLidaOutroAte] = useState(0);
  const [digitando, setDigitando] = useState(false);
  const [suporteOnline, setSuporteOnline] = useState(false);
  const [pessoa, setPessoa] = useState<PessoaDoChat | null>(null);
  const [versao, setVersao] = useState(0);
  const ultimaId = useRef(0);
  const lidaMinha = useRef(0);
  const fimDigitando = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { ultimaId.current = mensagens.length ? mensagens[mensagens.length - 1].id : 0; }, [mensagens]);
  useEffect(() => () => { if (fimDigitando.current) clearTimeout(fimDigitando.current); }, []);

  useEffect(() => {
    if (lado === "admin" && !usuarioId) return;
    let vivo = true;
    setCarregando(true);
    setErro(null);
    setMensagens([]);
    setPendentes([]);
    setDigitando(false);
    setPessoa(null);
    lidaMinha.current = 0;
    verPagina(rotasRef.current.ver)
      .then((p) => {
        if (!vivo) return;
        setMensagens(p.mensagens);
        setTemMais(p.temMais);
        setLidaOutroAte(lado === "cliente" ? p.lidaAdminAte : p.lidaClienteAte);
        lidaMinha.current = lado === "cliente" ? p.lidaClienteAte : p.lidaAdminAte;
        setSuporteOnline(!!p.suporteOnline);
        setPessoa(p.pessoa ?? null);
      })
      .catch((e) => { if (vivo) setErro(e instanceof Error ? e.message : "Não consegui abrir a conversa"); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [chave, versao, lado, usuarioId]);

  const buscarNovas = useCallback(() => {
    if (carregando) return;
    void verPagina(rotasRef.current.ver, ultimaId.current ? { depois: ultimaId.current } : {}).then((p) => {
      setMensagens((l) => juntar(l, p.mensagens));
      setLidaOutroAte((a) => Math.max(a, lado === "cliente" ? p.lidaAdminAte : p.lidaClienteAte));
      if (p.suporteOnline !== undefined) setSuporteOnline(p.suporteOnline);
    }).catch(() => { /* tenta na próxima */ });
  }, [lado, carregando]);

  useEffect(() => {
    const digitandoAgora = () => {
      setDigitando(true);
      if (fimDigitando.current) clearTimeout(fimDigitando.current);
      fimDigitando.current = setTimeout(() => setDigitando(false), 5000);
    };
    const parar = aoEventoChat((ev) => {
      if (ev.t === "religou") { buscarNovas(); return; }
      if (lado === "cliente") {
        if (ev.t === "chat") {
          const m = ev.m;
          setMensagens((l) => juntar(l, [m]));
          setPendentes((p) => p.filter((x) => x.idLocal !== m.idLocal));
          if (m.de !== "cliente") setDigitando(false);
        } else if (ev.t === "chat-lida") {
          setLidaOutroAte((a) => Math.max(a, ev.ate));
        } else if (ev.t === "chat-digitando") {
          digitandoAgora();
        } else if (ev.t === "presenca") {
          setSuporteOnline(ev.suporteOnline);
        }
        return;
      }
      if (!("usuarioId" in ev) || ev.usuarioId !== usuarioId) return;
      if (ev.t === "chat-adm") {
        const m = ev.m;
        setMensagens((l) => juntar(l, [m]));
        setPendentes((p) => p.filter((x) => x.idLocal !== m.idLocal));
        if (m.de === "cliente") setDigitando(false);
      } else if (ev.t === "chat-adm-lida" && ev.quem === "cliente") {
        setLidaOutroAte((a) => Math.max(a, ev.ate));
      } else if (ev.t === "chat-adm-digitando") {
        digitandoAgora();
      } else if (ev.t === "chat-adm-presenca") {
        setPessoa((p) => (p ? { ...p, online: ev.online } : p));
      }
    });
    const aoVoltar = () => { if (document.visibilityState === "visible") buscarNovas(); };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      parar();
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [lado, usuarioId, buscarNovas]);

  useEffect(() => {
    if (!visivel || carregando) return;
    const outro = mensagens.filter((m) => m.de !== lado);
    const ate = outro.length ? outro[outro.length - 1].id : 0;
    if (ate <= lidaMinha.current) return;
    const marcar = () => {
      if (document.visibilityState !== "visible") return;
      lidaMinha.current = ate;
      void marcarLida(rotasRef.current.lida, ate).catch(() => { lidaMinha.current = 0; });
    };
    marcar();
    document.addEventListener("visibilitychange", marcar);
    return () => document.removeEventListener("visibilitychange", marcar);
  }, [visivel, carregando, mensagens, lado, chave]);

  const mudarPendente = (idLocal: string, parcial: Partial<Pendente>) =>
    setPendentes((l) => l.map((p) => (p.idLocal === idLocal ? { ...p, ...parcial } : p)));

  const despachar = useCallback(async (p: Pendente) => {
    const rotas = rotasRef.current;
    mudarPendente(p.idLocal, { erro: null, progresso: 0 });
    try {
      let anexoId: number | undefined;
      if (p.arquivo) {
        const a = await subirArquivo(rotas.anexos, p.arquivo.blob, {
          tipo: p.arquivo.tipo, nome: p.arquivo.nome, duracaoMs: p.arquivo.duracaoMs, largura: p.arquivo.largura, altura: p.arquivo.altura,
        }, (x) => mudarPendente(p.idLocal, { progresso: x }));
        anexoId = a.id;
        lembrarAnexo(rotas.anexo(a.id), p.arquivo.url);
      }
      const { mensagem } = await mandarMensagem(rotas.mandar, { texto: p.texto || undefined, anexoId, idLocal: p.idLocal });
      setMensagens((l) => juntar(l, [mensagem]));
      setPendentes((l) => l.filter((x) => x.idLocal !== p.idLocal));
    } catch (e) {
      mudarPendente(p.idLocal, { erro: e instanceof ErroChat || e instanceof Error ? e.message : "Não foi", progresso: 0 });
    }
  }, []);

  const enviarTexto = useCallback((texto: string) => {
    const t = texto.trim();
    if (!t) return;
    const p: Pendente = { idLocal: novoIdLocal(), texto: t, criadoEm: Date.now(), progresso: 0, erro: null };
    setPendentes((l) => [...l, p]);
    void despachar(p);
  }, [despachar]);

  const enviarArquivo = useCallback((arquivo: NonNullable<Pendente["arquivo"]>, texto = "") => {
    const p: Pendente = { idLocal: novoIdLocal(), texto: texto.trim(), criadoEm: Date.now(), arquivo, progresso: 0, erro: null };
    setPendentes((l) => [...l, p]);
    void despachar(p);
  }, [despachar]);

  const pendRef = useRef(pendentes);
  useEffect(() => { pendRef.current = pendentes; }, [pendentes]);
  const tentarDeNovo = useCallback((idLocal: string) => {
    const p = pendRef.current.find((x) => x.idLocal === idLocal);
    if (p) void despachar(p);
  }, [despachar]);

  const descartar = useCallback((idLocal: string) => {
    setPendentes((l) => {
      const p = l.find((x) => x.idLocal === idLocal);
      if (p?.arquivo) URL.revokeObjectURL(p.arquivo.url);
      return l.filter((x) => x.idLocal !== idLocal);
    });
  }, []);

  const carregarMais = useCallback(async () => {
    const primeira = mensagens[0]?.id;
    if (!primeira || !temMais) return;
    const p = await verPagina(rotasRef.current.ver, { antes: primeira });
    setMensagens((l) => juntar(l, p.mensagens));
    setTemMais(p.temMais);
  }, [mensagens, temMais]);

  const apagar = useCallback(async (id: number) => {
    const { mensagem } = await apagarMensagem(rotasRef.current.apagar(id));
    setMensagens((l) => juntar(l, [mensagem]));
  }, []);

  const digitou = useCallback(() => avisarDigitando(rotasRef.current.digitando), []);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  return {
    mensagens, pendentes, temMais, carregando, erro, lidaOutroAte, digitando, suporteOnline, pessoa,
    enviarTexto, enviarArquivo, tentarDeNovo, descartar, carregarMais, apagar, digitou, recarregar,
  };
}
