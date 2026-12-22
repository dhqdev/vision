/**
 * Aba Atualizações: a versão rodando, a última publicada nos pacotes do GitHub (ghcr.io), tudo o que
 * muda até ela (as releases de cada versão), o botão de atualizar e como o servidor troca a versão
 * (o serviço vision-updater, que depois de cada troca limpa o que ficou sem uso no Docker).
 */
import { useEffect, useState, type ReactNode } from "react";
import { adminApi, dataHora, haQuanto, type Atualizacao, type VersaoPublicada } from "./api";
import { avisar, CabecaBloco, tentar, Vazio } from "./pecas";

export type FaseAtualizacao = "enviando" | "reiniciando" | "pronto" | "erro" | "demorou";
export interface Atualizando { fase: FaseAtualizacao; inicio: number; antes: string; mensagem?: string }

const TEXTO_FASE: Record<FaseAtualizacao, string> = {
  enviando: "Atualizando… pedindo a versão nova",
  reiniciando: "Atualizando… baixando, reiniciando e limpando o Docker",
  pronto: "Atualizado! Recarregando o painel…",
  erro: "A atualização falhou",
  demorou: "O servidor ainda não voltou com a versão nova",
};
const DURACAO_ESPERADA = 90_000;

/** Barra de progresso da troca de versão (no topo do painel e na aba). */
export function BarraAtualizacao({ atualizando, info, compacta }: { atualizando: Atualizando | null; info?: Atualizacao | null; compacta?: boolean }) {
  const [agora, setAgora] = useState(() => Date.now());
  const ativa = !!atualizando && !["erro", "demorou"].includes(atualizando.fase);
  useEffect(() => {
    if (!ativa) return;
    const t = window.setInterval(() => setAgora(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [ativa]);
  let tipo: "parada" | "ativa" | "ok" | "erro" = "parada";
  let texto: string;
  let pct = 0;
  if (atualizando) {
    texto = TEXTO_FASE[atualizando.fase];
    if (atualizando.fase === "erro" || atualizando.fase === "demorou") {
      tipo = "erro";
      pct = 100;
      if (atualizando.mensagem) texto += `: ${atualizando.mensagem}`;
    } else if (atualizando.fase === "pronto") {
      tipo = "ok";
      pct = 100;
    } else {
      tipo = "ativa";
      const t = Math.max(0, agora - atualizando.inicio) / DURACAO_ESPERADA;
      pct = Math.min(95, Math.round(95 * (1 - Math.exp(-2.2 * t))));
    }
  } else if (info?.available) {
    texto = "Tem versão nova esperando";
  } else {
    tipo = "ok";
    pct = 100;
    texto = "Em dia";
  }
  return (
    <div className={`adm-barra-atualizacao ${tipo}${compacta ? " compacta" : ""}`} role="status" aria-live="polite">
      <div className="adm-barra-atualizacao-linha"><i aria-hidden="true" /><span>{texto}</span>{tipo === "ativa" && <b>{pct}%</b>}</div>
      <div className="adm-barra-atualizacao-trilho"><div style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/** "819c83a" → o commit no GitHub. */
function Commit({ sha, repo }: { sha: string; repo: string }) {
  return (
    <a className="adm-atu-commit" href={`https://github.com/${repo}/commit/${sha}`} target="_blank" rel="noreferrer" title="Ver o commit no GitHub">
      {sha.slice(0, 7)}
    </a>
  );
}

/** Texto de um item das notas: `código` vira <code>. */
function TextoDaNota({ texto }: { texto: string }) {
  const partes = texto.split(/(`[^`]+`)/g).filter(Boolean);
  return <>{partes.map((p, i) => (p.startsWith("`") && p.endsWith("`") ? <code key={i}>{p.slice(1, -1)}</code> : <span key={i}>{p}</span>))}</>;
}

function NotasDaVersao({ r, repo, destaque }: { r: VersaoPublicada; repo: string; destaque?: string }) {
  return (
    <article className="adm-atu-versao">
      <header>
        <strong>v{r.version}</strong>
        {destaque && <span className="adm-selo roxo">{destaque}</span>}
        <span className="adm-fraco">{r.publishedAt ? `${dataHora(r.publishedAt)} · ${haQuanto(r.publishedAt)}` : ""}</span>
        {r.url && <a className="adm-link" href={r.url} target="_blank" rel="noreferrer">GitHub ↗</a>}
      </header>
      {r.sections.length === 0 ? <p className="adm-fraco">Sem notas para esta versão.</p> : r.sections.map((s) => (
        <div key={s.title} className="adm-atu-secao">
          <h4>{s.title}</h4>
          <ul>
            {s.items.map((c, i) => (
              <li key={i}><TextoDaNota texto={c.text} />{c.commit && <> <Commit sha={c.commit} repo={repo} /></>}</li>
            ))}
          </ul>
        </div>
      ))}
    </article>
  );
}

/** O serviço da stack para copiar, com o botão de copiar. */
function ServicoParaColar({ texto }: { texto: string }) {
  return (
    <div className="adm-bloco-copiar">
      <pre>{texto}</pre>
      <button type="button" className="adm-secundario pequeno"
        onClick={() => void navigator.clipboard?.writeText(texto).then(() => avisar("Serviço copiado"), () => avisar("Não deu para copiar: selecione o texto"))}>
        Copiar
      </button>
    </div>
  );
}

/** "1.27GB" → "1,27 GB" (o Docker escreve no formato inglês). */
function tamanhoDocker(v: string) {
  const m = /^([\d.]+)\s*([kKMGT]?i?B)$/.exec(v.trim());
  if (!m) return v;
  const n = Number(m[1]);
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: n < 10 ? 2 : 1 })} ${m[2].replace(/^k/, "k")}`;
}

/** "imagens 1.27GB, contêineres 12.5kB, volumes 0B, cache 310MB" → um quadrinho por tipo. */
function ResumoDaLimpeza({ texto }: { texto: string }) {
  const partes = texto.split(/,\s*/).map((p) => {
    const i = p.lastIndexOf(" ");
    return i > 0 ? { nome: p.slice(0, i), valor: p.slice(i + 1) } : { nome: p, valor: "" };
  });
  return (
    <div className="adm-atu-limpeza">
      {partes.map((p) => (
        <span key={p.nome} className={/^0\s*B$/.test(p.valor) || p.valor === "pulados" ? "zero" : ""}>
          <b>{p.valor === "pulados" ? "—" : tamanhoDocker(p.valor)}</b>{p.nome}{p.valor === "pulados" ? " (Docker antigo)" : ""}
        </span>
      ))}
    </div>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className="adm-atu-linha"><span>{rotulo}</span><div>{children}</div></div>;
}

export function AtualizacoesAdmin({ info, atualizando, aoAtualizar, aoVerificar, aoMudar }: {
  info: Atualizacao | null; atualizando: Atualizando | null; aoAtualizar: () => void; aoVerificar: () => Promise<void>; aoMudar: (a: Atualizacao) => void;
}) {
  const [conferindo, setConferindo] = useState(false);
  const [mudando, setMudando] = useState(false);
  // Enquanto a aba está aberta, acompanha o vision-updater (pedido na fila, troca em andamento, limpeza).
  useEffect(() => {
    const t = window.setInterval(() => void adminApi.atualizacao().then(aoMudar, () => undefined), 20_000);
    return () => window.clearInterval(t);
  }, [aoMudar]);

  if (!info) return <div className="adm-atu"><section className="adm-bloco"><Vazio texto="Conferindo as versões…" /></section></div>;

  const rodando = !!atualizando && !["erro", "demorou"].includes(atualizando.fase);
  const repo = info.repo || "dhqdev/vision";
  const novas = info.releases ?? [];
  const ultimo = info.updater?.last;
  const [mensagemTroca, limpeza] = (ultimo?.message ?? "").split(" · limpeza: ");
  const servico = info.updaterService ?? "";
  const commit = info.current.commit && !["none", "unknown"].includes(info.current.commit) ? info.current.commit.slice(0, 7) : "";
  const verificar = async () => {
    setConferindo(true);
    await aoVerificar();
    setConferindo(false);
  };
  const sozinho = async (v: boolean) => {
    setMudando(true);
    const r = await tentar(() => adminApi.atualizarSozinho(v), v ? "Atualiza sozinho quando sair versão nova" : "Atualização só pelo botão");
    if (r) aoMudar(r);
    setMudando(false);
  };

  let estado: "nova" | "em-dia" | "atualizando" | "erro" | "dev" = "em-dia";
  let titulo = "Você está na versão mais nova";
  let sub: ReactNode = info.latest ? `A v${info.latest.version} é a última publicada nos pacotes do GitHub.` : "";
  if (atualizando && atualizando.fase !== "erro" && atualizando.fase !== "demorou") {
    estado = "atualizando";
    titulo = atualizando.fase === "pronto" ? "Atualizado!" : `Atualizando para a v${info.latest?.version ?? "nova"}…`;
    sub = "O servidor baixa a imagem nova, reinicia o Vision e limpa o Docker. O painel recarrega sozinho quando ele voltar.";
  } else if (info.error) {
    estado = "erro";
    titulo = "Não deu para conferir agora";
    sub = info.error;
  } else if (info.dev) {
    estado = "dev";
    titulo = "Versão de desenvolvimento";
    sub = `Este servidor roda ${info.current.version}, que não vem dos pacotes: não há o que comparar.`;
  } else if (info.available && info.latest) {
    estado = "nova";
    titulo = `Vision ${info.latest.version} disponível`;
    sub = <>Publicada {info.latest.publishedAt ? `${haQuanto(info.latest.publishedAt)} ` : ""}nos pacotes do GitHub{novas.length > 1 ? <> · <b>{novas.length} versões</b> novas desde a sua</> : ""}.</>;
  }

  return (
    <div className="adm-atu">
      <section className={`adm-atu-heroi ${estado}`}>
        <div className="adm-atu-heroi-topo">
          <div className="adm-atu-heroi-texto">
            <span className="adm-atu-selo"><i aria-hidden="true" />{estado === "nova" ? "Nova versão" : estado === "atualizando" ? "Atualizando" : estado === "erro" ? "Sem resposta" : estado === "dev" ? "Desenvolvimento" : "Em dia"}</span>
            <h2>{titulo}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <div className="adm-atu-acoes">
            {(info.available || atualizando) && info.canUpdate && (
              <button className="adm-primario" disabled={rodando} onClick={aoAtualizar}>
                {rodando ? "Atualizando…" : atualizando ? "Tentar de novo" : `Atualizar para v${info.latest?.version ?? ""}`}
              </button>
            )}
            <button className="adm-secundario" disabled={conferindo || rodando} onClick={() => void verificar()}>{conferindo ? "Conferindo…" : "Verificar agora"}</button>
          </div>
        </div>
        {atualizando && <BarraAtualizacao atualizando={atualizando} info={info} />}
        {atualizando?.fase === "demorou" && <p className="adm-fraco">Confira no Portainer os logs do serviço vision-updater e recarregue a página.</p>}
        <div className="adm-atu-versoes">
          <div>
            <span>Rodando agora</span>
            <strong>v{info.current.version}{commit && <small> · {commit}</small>}</strong>
            <small className="adm-fraco">{info.current.buildDate && info.current.buildDate !== "unknown" ? `construída em ${dataHora(info.current.buildDate)}` : "data da construção desconhecida"}</small>
          </div>
          <span className="adm-atu-seta" aria-hidden="true">→</span>
          <div>
            <span>Última nos pacotes</span>
            <strong>{info.latest ? `v${info.latest.version}` : "—"}</strong>
            <small className="adm-fraco">{info.image ?? "ghcr.io"}{info.checkedAt ? ` · conferido ${haQuanto(info.checkedAt)}` : ""}</small>
          </div>
        </div>
        {info.available && !info.canUpdate && (
          <p className="adm-atu-aviso">Para atualizar por aqui falta o serviço <code>vision-updater</code> na stack (veja abaixo). Até lá: no Portainer, <i>Update the stack</i> com <i>Re-pull image</i>.</p>
        )}
      </section>

      <section className="adm-bloco">
        {novas.length > 0 ? (
          <>
            <CabecaBloco titulo="O que muda ao atualizar" sub={novas.length === 1 ? "Novidades da versão nova." : `Tudo o que saiu entre a v${info.current.version} e a v${novas[0].version}.`} />
            <div className="adm-atu-lista">
              {novas.map((r, i) => <NotasDaVersao key={r.version} r={r} repo={repo} destaque={i === 0 ? "mais nova" : undefined} />)}
            </div>
          </>
        ) : info.installed ? (
          <>
            <CabecaBloco titulo="Novidades da sua versão" sub="O que veio na versão que está rodando." />
            <NotasDaVersao r={info.installed} repo={repo} destaque="rodando" />
          </>
        ) : (
          <>
            <CabecaBloco titulo="O que mudou" />
            <Vazio texto={info.latest?.body ? info.latest.body : "As notas das versões vêm das releases do GitHub e não chegaram agora."} />
          </>
        )}
      </section>

      <section className="adm-bloco">
        <CabecaBloco titulo="Como o servidor atualiza" />
        <div className="adm-atu-linhas">
          <Linha rotulo="Quem troca a versão">
            {info.mode === "atualizador" ? (
              <><span className="adm-selo verde">Ligado</span> serviço <code>vision-updater</code> da stack{info.updater?.version ? ` (versão ${info.updater.version})` : ""}{info.updater?.pending ? " · tem um pedido na fila" : ""}</>
            ) : info.mode === "webhook" ? (
              <><span className="adm-selo verde">Ligado</span> webhook (<code>VISION_UPDATE_WEBHOOK</code>)</>
            ) : (
              <><span className="adm-selo vermelho">Falta</span> nenhum <code>vision-updater</code> respondendo</>
            )}
          </Linha>
          {ultimo && (
            <Linha rotulo="Última troca">
              <span className={`adm-selo ${ultimo.phase === "ok" ? "verde" : ultimo.phase === "erro" ? "vermelho" : "roxo"}`}>
                {ultimo.phase === "ok" ? "Deu certo" : ultimo.phase === "erro" ? "Falhou" : "Em andamento"}
              </span> {haQuanto(ultimo.at)}{mensagemTroca ? `: ${mensagemTroca}` : ""}
            </Linha>
          )}
          <Linha rotulo="Limpeza do Docker">
            {limpeza ? <><span>Na última troca, {haQuanto(ultimo?.at)}, liberou:</span><ResumoDaLimpeza texto={limpeza} /></> : info.mode === "webhook" ? "Quem cuida é a ferramenta do webhook (Portainer, Watchtower…)." : info.updater?.outdated ? "O seu vision-updater é antigo e não limpa: troque pelo serviço abaixo." : "Ainda não rodou."}
            <small className="adm-fraco">Depois de cada atualização o vision-updater apaga os contêineres parados, as imagens sem uso, os volumes anônimos sem uso e o cache de build. Volumes com nome, como o <code>vision_data</code> (o banco do Vision), nunca são apagados.</small>
          </Linha>
          {info.canUpdate && (
            <Linha rotulo="Atualizar sozinho">
              <label className="adm-check">
                <input type="checkbox" checked={!!info.auto} disabled={mudando} onChange={(e) => void sozinho(e.target.checked)} />
                Quando sair versão nova (confere a cada 3 min)
              </label>
            </Linha>
          )}
        </div>
        {info.updater?.outdated && servico && (
          <div className="adm-como adm-atu-passo">
            <strong>O vision-updater da sua stack é de uma versão antiga</strong>
            <span>Ele atualiza, mas não limpa o Docker. No Portainer, troque o serviço <code>updater</code> da stack do Vision por este e clique em <i>Update the stack</i>.</span>
            <ServicoParaColar texto={servico} />
          </div>
        )}
        {!info.canUpdate && servico && (
          <div className="adm-como adm-atu-passo">
            <strong>Falta 1 passo para atualizar por aqui (e sozinho)</strong>
            <span>Cole este serviço na stack do Vision no Portainer (dentro de <code>services:</code>, junto do <code>api</code> e do <code>web</code>) e clique em <i>Update the stack</i>. Ele baixa a imagem nova do GitHub, reinicia o Vision quando o painel pedir e limpa o Docker depois.</span>
            <ServicoParaColar texto={servico} />
          </div>
        )}
      </section>
    </div>
  );
}
