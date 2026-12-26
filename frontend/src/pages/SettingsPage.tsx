/**
 * Preferências: seções ao lado (no celular, uma barra no alto) e, em cada uma,
 * linhas com o nome, a explicação e o controle. Reprodução e legendas são
 * salvas sozinhas a cada toque; os dados da conta têm o próprio botão.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { del, errorMessage, get, logout, patch, put, setSession, updateUser, veFontes } from "../api";
import { Bandeira } from "../components/Bandeira";
import { CabecaAjustes } from "../components/CabecaAjustes";
import { confirmar, perguntar } from "../components/Dialogo";
import { IconeEscudo, IconeOk, IconePerfis, IconePlay, IconeSair } from "../components/Icones";
import { Segmentado } from "../components/Segmentado";
import { ErrorBox, Spinner, Toast, useLoad } from "../components/ui";
import { OPCOES_LEGENDA, aoMudarAjustes, gravarAjustes, lerAjustes, visualDaLegenda, type EstiloLegenda } from "../lib/ajustesPlayer";
import { esquecerAquecidos } from "../lib/aquecer";
import { IDIOMAS_DE_AUDIO, codigoIdioma, idiomaPreferido, nomeIdioma } from "../lib/idiomas";
import { replaceRoute, withQuery, type Route } from "../router";
import { useEhTablet } from "../trailer/noTablet";
import { escolherModoDoTrailer, useModoDoTrailer } from "../trailer/trailer";
import type { Settings, TokenPair, User } from "../types";
import "../styles/ajustes.css";
import "../styles/preferencias.css";

const QUALIDADES = [
  { valor: "4K", nome: "4K" },
  { valor: "1080p", nome: "Full HD" },
  { valor: "720p", nome: "HD" },
  { valor: "480p", nome: "SD" },
  { valor: "any", nome: "Qualquer" },
] as const;

const ORDENS = [
  { valor: "auto", nome: "Automática" },
  { valor: "addon", nome: "Add-ons" },
  { valor: "quality", nome: "Qualidade" },
  { valor: "seeders", nome: "Seeders" },
  { valor: "size", nome: "Tamanho" },
] as const;
const SOBRE_ORDEM: Record<Settings["streamSort"], string> = {
  auto: "A melhor fonte primeiro, medida pelo próprio Vision (recomendado).",
  addon: "Na ordem em que os add-ons respondem.",
  quality: "A qualidade preferida primeiro.",
  seeders: "Os torrents com mais gente enviando primeiro.",
  size: "Os arquivos maiores primeiro.",
};

/** Os idiomas de legenda que aparecem para escolher (os que a conta já usa entram também). */
const IDIOMAS_DE_LEGENDA = ["pt-BR", "pt-PT", "en", "es", "es-419", "fr", "it", "de", "ja", "ko", "zh", "ru", "ar", "hi", "tr", "pl"];

const emOpcoes = <T extends string>(l: readonly (readonly [T, string])[]) => l.map(([valor, nome]) => ({ valor, nome }));
const COR = emOpcoes(OPCOES_LEGENDA.cor);
const NOME_CURTO: Partial<Record<EstiloLegenda["fundo"], string>> = { translucido: "Translúcido", preto: "Preto" };
const FUNDO = emOpcoes(OPCOES_LEGENDA.fundo).map((o) => ({ ...o, nome: NOME_CURTO[o.valor] ?? o.nome }));
const POSICAO = emOpcoes(OPCOES_LEGENDA.posicao);

const IconeLegenda = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" />
  </svg>
);

type Secao = "reproducao" | "legendas" | "conta" | "seguranca";
const SECOES: { id: Secao; nome: string; icone: ReactNode }[] = [
  { id: "reproducao", nome: "Reprodução", icone: <IconePlay /> },
  { id: "legendas", nome: "Áudio e legendas", icone: <IconeLegenda /> },
  { id: "conta", nome: "Conta", icone: <IconePerfis /> },
  { id: "seguranca", nome: "Senha e segurança", icone: <IconeEscudo /> },
];

/** Uma linha: o nome e a explicação à esquerda, o controle à direita (ou embaixo, com `embaixo`). */
function Linha({ titulo, sobre, embaixo, children }: { titulo: string; sobre?: ReactNode; embaixo?: boolean; children: ReactNode }) {
  return (
    <div className={`pf-linha${embaixo ? " embaixo" : ""}`} role="group" aria-label={titulo}>
      <span className="pf-linha-texto"><strong>{titulo}</strong>{sobre && <small>{sobre}</small>}</span>
      <div className="pf-controle">{children}</div>
    </div>
  );
}

function Chave({ titulo, sobre, ligada, aoMudar }: { titulo: string; sobre?: string; ligada: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <button type="button" className={`pf-linha pf-chave ajc-interruptor-linha${ligada ? " ligado" : ""}`} role="switch" aria-checked={ligada} onClick={() => aoMudar(!ligada)}>
      <span className="pf-linha-texto"><strong>{titulo}</strong>{sobre && <small>{sobre}</small>}</span>
      <span className="ajc-chave" aria-hidden="true"><i /></span>
    </button>
  );
}

/** Menos, o valor e mais: funciona igual no mouse, no toque e no controle da TV. */
function Passo({ rotulo, valor, mostrar, min, max, passo, aoMudar, padrao }: {
  rotulo: string; valor: number; mostrar: string; min: number; max: number; passo: number; padrao: number; aoMudar: (v: number) => void;
}) {
  const ir = (d: number) => aoMudar(Math.min(max, Math.max(min, valor + d)));
  return (
    <div className="pf-passo" role="group" aria-label={rotulo}>
      <button type="button" onClick={() => ir(-passo)} disabled={valor <= min} aria-label={`${rotulo}: diminuir`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" /></svg></button>
      <button type="button" className="pf-passo-valor" onClick={() => aoMudar(padrao)} title="Voltar ao padrão" aria-label={`${rotulo}: ${mostrar}. Voltar ao padrão`}><output>{mostrar}</output></button>
      <button type="button" onClick={() => ir(passo)} disabled={valor >= max} aria-label={`${rotulo}: aumentar`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12" /></svg></button>
    </div>
  );
}

function useEstiloDaLegenda(): [EstiloLegenda, (p: Partial<EstiloLegenda>) => void] {
  const [estilo, setEstilo] = useState(() => lerAjustes().legenda);
  useEffect(() => aoMudarAjustes(() => setEstilo(lerAjustes().legenda)), []);
  return [estilo, (p) => { gravarAjustes({ legenda: { ...lerAjustes().legenda, ...p } }); }];
}

export default function SettingsPage({ route }: { route: Route }) {
  const settings = useLoad(() => get<Settings>("/api/settings"), []);
  const me = useLoad(() => get<User>("/api/me"), []);
  const [form, setForm] = useState<Settings | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [estado, setEstado] = useState<"" | "salvando" | "salvo">("");
  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);

  const pedida = route.query.get("secao") as Secao | null;
  const secao: Secao = SECOES.some((s) => s.id === pedida) ? pedida! : "reproducao";

  // Cada toque vale na hora; o servidor recebe tudo junto meio segundo depois.
  const pendente = useRef<Partial<Settings>>({});
  const relogio = useRef(0);
  const enviar = useCallback(async () => {
    const p = pendente.current;
    pendente.current = {};
    if (!Object.keys(p).length) return;
    setEstado("salvando");
    try {
      const novo = await patch<Settings>("/api/settings", p);
      esquecerAquecidos();
      setForm({ ...novo, ...pendente.current });
      setEstado("salvo");
    } catch (err) {
      setEstado("");
      setToast(`Não foi possível salvar: ${errorMessage(err)}`);
      settings.reload();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const mudar = (p: Partial<Settings>) => {
    setForm((f) => (f ? { ...f, ...p } : f));
    pendente.current = { ...pendente.current, ...p };
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => void enviar(), 450);
  };
  // Saiu da tela no meio do meio segundo: salva antes de ir.
  useEffect(() => () => { window.clearTimeout(relogio.current); void enviar(); }, [enviar]);
  useEffect(() => {
    if (estado !== "salvo") return;
    const t = window.setTimeout(() => setEstado(""), 2200);
    return () => window.clearTimeout(t);
  }, [estado]);

  const restaurar = async () => {
    if (!(await confirmar({ titulo: "Voltar tudo ao padrão?", texto: "Reprodução, áudio e legendas voltam a ser como numa conta nova. Seus títulos e perfis não mudam.", ok: "Restaurar" }))) return;
    window.clearTimeout(relogio.current);
    pendente.current = {};
    try {
      setForm(await del<Settings>("/api/settings"));
      esquecerAquecidos();
      setToast("Padrões restaurados");
    } catch (err) {
      setToast(errorMessage(err));
    }
  };

  return (
    <div className="page pagina-ajustes pf">
      <CabecaAjustes titulo="Preferências">
        <span className={`pf-estado${estado ? " visivel" : ""}`} role="status">{estado === "salvando" ? "Salvando…" : estado ? <><IconeOk tamanho={15} /> Salvo</> : ""}</span>
      </CabecaAjustes>

      <div className="pf-corpo">
        <nav className="pf-lado" aria-label="Seções das preferências">
          {SECOES.map((s) => (
            <button key={s.id} type="button" className={`pf-aba${s.id === secao ? " on" : ""}`} aria-current={s.id === secao ? "page" : undefined}
              onClick={(e) => { replaceRoute(withQuery("/settings", { secao: s.id === "reproducao" ? undefined : s.id })); e.currentTarget.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); }}>
              <span className="pf-aba-icone">{s.icone}</span>
              <span>{s.nome}</span>
            </button>
          ))}
        </nav>

        <div className="pf-miolo" key={secao}>
          {settings.loading && !form && <Spinner />}
          {settings.error && !form && <ErrorBox error={settings.error} onRetry={settings.reload} />}
          {form && secao === "reproducao" && <Reproducao form={form} mudar={mudar} aoRestaurar={restaurar} />}
          {form && secao === "legendas" && <AudioELegendas form={form} mudar={mudar} />}
          {me.data && secao === "conta" && <Conta user={me.data} onToast={setToast} onSaved={me.reload} />}
          {me.data && secao === "seguranca" && <Seguranca onToast={setToast} />}
        </div>
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

interface PropsDeSecao { form: Settings; mudar: (p: Partial<Settings>) => void }

function Reproducao({ form, mudar, aoRestaurar }: PropsDeSecao & { aoRestaurar: () => void }) {
  const tablet = useEhTablet();
  const trailer = useModoDoTrailer();
  return (
    <>
      <section className="card pf-cartao">
        <h2>Vídeo</h2>
        <Linha embaixo titulo="Qualidade preferida" sobre="O Vision começa por ela e desce sozinho se a internet não aguentar.">
          <Segmentado rotulo="Qualidade preferida" valor={form.preferredQuality || "any"} aoEscolher={(q) => mudar({ preferredQuality: q })} opcoes={QUALIDADES} />
        </Linha>
        <Chave titulo="Próximo episódio automático" sobre="Ao terminar um episódio, o seguinte começa sozinho."
          ligada={form.autoplayNextEpisode} aoMudar={(v) => mudar({ autoplayNextEpisode: v })} />
        {tablet && (
          <Chave titulo="Trailer ao abrir um título" sobre="Neste tablet, o trailer passa sem som no alto da página do filme."
            ligada={trailer !== "nao"} aoMudar={(v) => escolherModoDoTrailer(v ? "mudo" : "nao")} />
        )}
      </section>

      {veFontes() && (
        <section className="card pf-cartao">
          <h2>Fontes <small>só o super admin vê</small></h2>
          <Linha embaixo titulo="Ordem das fontes" sobre={SOBRE_ORDEM[form.streamSort]}>
            <Segmentado rotulo="Ordem das fontes" valor={form.streamSort} aoEscolher={(v) => mudar({ streamSort: v })} opcoes={ORDENS} />
          </Linha>
          <Chave titulo="Esconder fontes P2P" sobre="Tira os torrents da lista." ligada={form.hideP2P} aoMudar={(v) => mudar({ hideP2P: v })} />
          <Chave titulo="Preferir conversão no servidor" sobre="Para MKV e HEVC que o aparelho não toca (ffmpeg)." ligada={form.preferTranscode} aoMudar={(v) => mudar({ preferTranscode: v })} />
        </section>
      )}

      <div className="pf-pe"><button type="button" className="btn" onClick={aoRestaurar}>Restaurar padrões</button></div>
    </>
  );
}

function AudioELegendas({ form, mudar }: PropsDeSecao) {
  const [estilo, mudarEstilo] = useEstiloDaLegenda();
  const audio = idiomaPreferido(form.audioLanguage);
  const escolhidas = form.subtitleLanguages;
  // Os que a conta já usa e não estão na lista (um código posto à mão) aparecem também.
  const opcoes = [...IDIOMAS_DE_LEGENDA, ...escolhidas.filter((l) => !IDIOMAS_DE_LEGENDA.some((o) => codigoIdioma(o) === codigoIdioma(l)))];
  const posicaoDe = (l: string) => escolhidas.findIndex((x) => codigoIdioma(x) === codigoIdioma(l));
  const alternar = (l: string) => {
    const i = posicaoDe(l);
    mudar({ subtitleLanguages: i >= 0 ? escolhidas.filter((_, n) => n !== i) : [...escolhidas, l].slice(0, 10) });
  };
  const atraso = form.subtitleOffsetMs;
  return (
    <>
      <section className="card pf-cartao">
        <h2>Áudio</h2>
        <Linha embaixo titulo="Como você prefere assistir" sobre="Sem o idioma escolhido, o Vision toca o áudio original com legenda.">
          <div className="aj-idiomas">
            {IDIOMAS_DE_AUDIO.map(([v, nome, dica]) => (
              <button key={v} type="button" className={`aj-idioma${audio === v ? " on" : ""}`} aria-pressed={audio === v} title={dica} onClick={() => mudar({ audioLanguage: v })}>
                <Bandeira idioma={v} className="aj-bandeira" />
                <span>{nome}</span>
              </button>
            ))}
          </div>
        </Linha>
      </section>

      <section className="card pf-cartao">
        <h2>Legendas</h2>
        <Linha embaixo titulo="Idiomas, na ordem de preferência" sobre="Toque para pôr no fim da fila; toque de novo para tirar.">
          <div className="aj-idiomas">
            {opcoes.map((l) => {
              const i = posicaoDe(l);
              return (
                <button key={l} type="button" className={`aj-idioma${i >= 0 ? " on" : ""}`} aria-pressed={i >= 0} onClick={() => alternar(l)}>
                  <Bandeira idioma={l} className="aj-bandeira" />
                  <span>{nomeIdioma(l)}</span>
                  {i >= 0 && <b className="aj-ordem">{i + 1}</b>}
                </button>
              );
            })}
          </div>
        </Linha>

        <div className="pf-legenda">
          <div className="pf-legenda-opcoes">
            <Linha titulo="Tamanho">
              <Passo rotulo="Tamanho da legenda" valor={form.subtitleSize} mostrar={`${form.subtitleSize}%`} min={50} max={300} passo={10} padrao={100} aoMudar={(v) => mudar({ subtitleSize: v })} />
            </Linha>
            <Linha titulo="Sincronia" sobre={atraso === 0 ? "No tempo do vídeo" : atraso > 0 ? "A legenda aparece depois" : "A legenda aparece antes"}>
              <Passo rotulo="Sincronia da legenda" valor={atraso} mostrar={`${atraso > 0 ? "+" : ""}${(atraso / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} s`} min={-60000} max={60000} passo={250} padrao={0}
                aoMudar={(v) => mudar({ subtitleOffsetMs: v })} />
            </Linha>
            <Linha embaixo titulo="Cor"><Segmentado rotulo="Cor da legenda" valor={estilo.cor} opcoes={COR} aoEscolher={(cor) => mudarEstilo({ cor })} /></Linha>
            <Linha embaixo titulo="Fundo"><Segmentado rotulo="Fundo da legenda" valor={estilo.fundo} opcoes={FUNDO} aoEscolher={(fundo) => mudarEstilo({ fundo })} /></Linha>
            <Linha embaixo titulo="Posição"><Segmentado rotulo="Posição da legenda" valor={estilo.posicao} opcoes={POSICAO} aoEscolher={(posicao) => mudarEstilo({ posicao })} /></Linha>
          </div>
          <figure className="pf-previa" data-posicao={estilo.posicao}>
            <span style={visualDaLegenda(estilo, form.subtitleSize / 100)}>Assim fica a legenda<br />no seu filme.</span>
            <figcaption>Cor, fundo e posição valem neste aparelho</figcaption>
          </figure>
        </div>
      </section>
    </>
  );
}

function Conta({ user, onToast, onSaved }: { user: User; onToast: (m: string) => void; onSaved: () => void }) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [ocupado, setOcupado] = useState(false);
  const mudou = name.trim() !== user.name || email.trim() !== user.email;
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    try {
      updateUser(await patch<User>("/api/me", { name, email }));
      onSaved();
      onToast("Conta atualizada");
    } catch (err) {
      onToast(errorMessage(err));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <form className="card pf-cartao form" onSubmit={salvar}>
      <h2>Sua conta</h2>
      <p className="pf-sobre">
        {user.superAdmin ? "Super admin" : user.role === "admin" ? "Administrador" : "Conta Vision"} desde {new Date(user.createdAt).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" })}
      </p>
      <div className="pf-campos">
        <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
      </div>
      <div className="pf-botoes">
        <button className="btn primary" disabled={!mudou || ocupado}>Salvar</button>
        <button type="button" className="btn" onClick={() => void logout()}><IconeSair /> Sair da conta</button>
      </div>
    </form>
  );
}

function Seguranca({ onToast }: { onToast: (m: string) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const trocar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    try {
      setSession(await put<TokenPair>("/api/me/password", { currentPassword: current, newPassword: next }));
      setCurrent("");
      setNext("");
      onToast("Senha alterada. As outras sessões foram encerradas.");
    } catch (err) {
      onToast(errorMessage(err));
    } finally {
      setOcupado(false);
    }
  };
  const excluir = async () => {
    const senha = await perguntar({
      titulo: "Excluir a conta para sempre?",
      texto: "Os perfis, as listas e o que você estava assistindo somem e não voltam.",
      ok: "Excluir a conta", perigo: true, campo: { rotulo: "Digite sua senha para confirmar", senha: true },
    });
    if (!senha) return;
    try {
      await del("/api/me", { password: senha });
      await logout();
    } catch (err) {
      onToast(errorMessage(err));
    }
  };
  return (
    <>
      <form className="card pf-cartao form" onSubmit={trocar}>
        <h2>Trocar a senha</h2>
        <p className="pf-sobre">Ao trocar, os outros aparelhos pedem a senha nova.</p>
        <div className="pf-campos">
          <label>Senha atual<input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required /></label>
          <label>Senha nova<input type="password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} autoComplete="new-password" placeholder="No mínimo 8 caracteres" required /></label>
        </div>
        <div className="pf-botoes"><button className="btn primary" disabled={!current || next.length < 8 || ocupado}>Trocar senha</button></div>
      </form>
      <section className="card pf-cartao">
        <h2>Excluir a conta</h2>
        <Linha titulo="Apaga tudo o que é seu no Vision" sobre="Perfis, listas e histórico. Não dá para desfazer.">
          <button type="button" className="btn danger" onClick={() => void excluir()}>Excluir conta</button>
        </Linha>
      </section>
    </>
  );
}
