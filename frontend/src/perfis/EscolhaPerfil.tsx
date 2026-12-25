/**
 * "Escolha um perfil": abre ao entrar na conta (uma vez por aba) e também pelo
 * menu da conta e pelos Ajustes; é o lugar de criar, editar e apagar perfis.
 * Atrás, os títulos em alta da semana passam um de cada vez.
 *
 * Perfil Kids: sair dele (escolher outro) e gerenciar estando nele pedem o PIN
 * dele. Qualquer perfil com PIN pede o PIN para entrar e editar. Kids escolhe
 * a faixa etária (Livre, 10, 12, 14, 16). Kids, faixa e PIN dos outros perfis:
 * só o perfil principal (de quem cuida da conta) mexe.
 */
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { currentUser, errorMessage } from '../api';
import { MarcaVision } from '../components/Marca';
import { ehTv } from '../epoca/aparelho';
import { pausarClima } from '../epoca/efeitos';
import { enderecoDaImagem } from '../tv/ponte';
import { pedirParaSair } from '../tv/tv';
import { veioDoAviso } from '../lib/avisos';
import { onboardingDe } from '../onboarding/estado';
import {
  AVATARES, EVENTO_ABRIR, IDADES_KIDS, MAX_NOME, apagar, assinar, ativo, avatarUrl, carregarPerfis, criar, editar, ehPrincipal,
  entrar, idAtivo, jaEscolheu, limitePerfis, marcarEscolhido, perfis, versaoAtual, type DadosPerfil, type Perfil,
} from './perfis';
import { PedirCodigo } from './PedirCodigo';
import { EscolherAvatar } from './EscolherAvatar';
import { MIDIA_CARTAZ, cartazGrande, prepararProximaVitrine, trocarDestaque, useDestaque, useVitrine, type ItemVitrine } from './vitrine';
import './perfis.css';

export function AvatarPerfil({ perfil, tamanho = 96 }: { perfil: Pick<Perfil, 'name' | 'avatar'>; tamanho?: number }) {
  const url = avatarUrl(perfil.avatar);
  return (
    <span className="perfil-avatar" style={{ width: tamanho, height: tamanho }}>
      {url
        ? <img src={url} alt="" width={tamanho} height={tamanho} draggable={false} />
        : <span className="perfil-avatar-letra" style={{ fontSize: tamanho * 0.45 }}>{(perfil.name.trim()[0] ?? '?').toUpperCase()}</span>}
    </span>
  );
}

type Modo =
  | 'escolher'
  | 'gerenciar'
  | { editar: Perfil | null; volta?: 'escolher' | 'gerenciar' }
  | { codigo: Perfil; motivo: string; depois: () => void; voltar: Modo };

/** Sair do Kids (e gerenciar estando nele) pede o PIN dele. */
const pedeCodigo = (p: Perfil) => p.kids && p.hasPin;

export function EscolhaPerfil() {
  useSyncExternalStore(assinar, versaoAtual);
  // Logado: pergunta quem está assistindo ao entrar, mesmo com um perfil só.
  // Conta nova: o onboarding abre no lugar dela (e já entra no perfil principal no fim).
  // Veio pelo toque num aviso de jogo: vai direto ao canal, no perfil de sempre (com PIN, pergunta).
  const [aberto, setAberto] = useState(() => {
    if (!currentUser() || jaEscolheu() || (!ehTv() && onboardingDe(currentUser()))) return false;
    if (!veioDoAviso() || ativo().hasPin) return true;
    marcarEscolhido();
    return false;
  });
  // Perfil novo escolhido: a página recarrega nele; os botões ficam travados até lá.
  const [saindo, setSaindo] = useState<string | null>(null);
  const [modo, setModo] = useState<Modo>('escolher');
  // Aberta sozinha ao entrar: não dá para fechar sem escolher.
  const [obrigatoria, setObrigatoria] = useState(aberto);
  // PIN do Kids ativo já digitado nesta abertura (vale para gerenciar e editar).
  const [destrancado, setDestrancado] = useState(false);
  // A linha da coluna de perfis com o foco (teclado ou mouse): fica maior, com o nome e o lápis.
  const [foco, setFoco] = useState<string | null>(null);
  const lista = perfis();
  const atual = idAtivo();
  const perfilAtual = ativo();

  useEffect(() => {
    if (!aberto) return;
    void carregarPerfis().catch(() => { /* fica a lista guardada */ });
  }, [aberto]);

  /** Roda `acao` direto, ou depois do PIN do perfil `p` (Kids) ou de qualquer perfil com PIN (`qualquer`). */
  const comCodigo = useCallback((p: Perfil, motivo: string, acao: () => void, voltar: Modo, qualquer = false) => {
    if (!(qualquer ? p.hasPin : pedeCodigo(p)) || (destrancado && p.id === atual)) { acao(); return; }
    setModo({ codigo: p, motivo, voltar, depois: () => { if (p.id === atual) setDestrancado(true); acao(); } });
  }, [destrancado, atual]);

  useEffect(() => {
    const abrir = (e: Event) => {
      const m = (e as CustomEvent<'escolher' | 'gerenciar'>).detail;
      setObrigatoria(false);
      setDestrancado(false);
      setAberto(true);
      if (m === 'gerenciar') {
        const a = ativo();
        if (pedeCodigo(a)) setModo({ codigo: a, motivo: 'Para gerenciar os perfis, digite o PIN deste perfil Kids.', voltar: 'escolher', depois: () => { setDestrancado(true); setModo('gerenciar'); } });
        else setModo('gerenciar');
      } else setModo('escolher');
    };
    window.addEventListener(EVENTO_ABRIR, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR, abrir);
  }, []);

  const fechar = useCallback(() => {
    if (obrigatoria) return;
    setAberto(false);
    setModo('escolher');
  }, [obrigatoria]);

  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof modo === 'object') setModo('codigo' in modo ? modo.voltar : (modo.volta ?? 'gerenciar'));
      else if (modo === 'gerenciar') setModo('escolher');
      else if (obrigatoria && ehTv()) pedirParaSair(); // sem perfil não há para onde voltar: o Voltar sai do app
      else fechar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [aberto, modo, obrigatoria, fechar]);

  // Esta tela cobre tudo: os enfeites da data, atrás dela, esperam.
  useEffect(() => (aberto ? pausarClima() : undefined), [aberto]);

  // Trava a rolagem da página por baixo.
  useEffect(() => {
    if (!aberto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, [aberto]);

  if (!aberto || !currentUser()) return null;

  const escolher = (p: Perfil) => {
    const ir = () => {
      setModo('escolher');
      setObrigatoria(false);
      marcarEscolhido();
      if (p.id === atual) {
        setAberto(false);
      } else {
        // Outro perfil: a escolha apaga e a página recarrega no perfil novo.
        setSaindo(p.id);
        entrar(p.id);
      }
    };
    // Sair do Kids pede o PIN dele; entrar em perfil com PIN pede o PIN.
    const entrarNo = () => comCodigo(p, `Para entrar no perfil ${p.name}, digite o PIN.`, ir, 'escolher', true);
    if (p.id !== atual) comCodigo(perfilAtual, `Para sair do perfil ${perfilAtual.name}, digite o PIN.`, entrarNo, 'escolher');
    else ir();
  };

  const irGerenciar = () => comCodigo(perfilAtual, 'Para gerenciar os perfis, digite o PIN deste perfil Kids.', () => setModo('gerenciar'), 'escolher');
  const irEditar = (p: Perfil | null, volta: 'escolher' | 'gerenciar' = 'gerenciar') => {
    if (p && p.hasPin) comCodigo(p, `Para editar o perfil ${p.name}, digite o PIN dele.`, () => setModo({ editar: p, volta }), volta, true);
    else setModo({ editar: p, volta });
  };
  // O lápis ao lado do perfil na escolha: edita direto e volta para a escolha.
  const irEditarDireto = (p: Perfil) =>
    comCodigo(perfilAtual, 'Para editar os perfis, digite o PIN deste perfil Kids.', () => irEditar(p, 'escolher'), 'escolher');

  if (typeof modo === 'object' && 'codigo' in modo) {
    return (
      <div className="perfis-fundo" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
        <FundoVitrine apagado />
        <PedirCodigo perfil={modo.codigo} motivo={modo.motivo} aoConfirmar={modo.depois} aoCancelar={() => setModo(modo.voltar)} />
      </div>
    );
  }

  if (modo === 'escolher') {
    const linhaEmFoco = foco && lista.some((p) => p.id === foco) ? foco : (foco === '+' ? '+' : atual);
    const mostrar = lista.length ? lista : [perfilAtual];
    return (
      <div className="perfis-fundo perfis-vitrine" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
        {ehTv() ? <FundoVitrine /> : <FundoVitrine comInfo girar />}
        <div className="perfis-topo-marca" aria-hidden="true"><MarcaVision tamanho={36} /><span>VISION</span></div>
        <aside className="perfis-lado">
          <div className="perfis-lado-marca"><MarcaVision tamanho={38} /><span>VISION</span></div>
          <h1 id="perfis-titulo" className="perfis-lado-titulo">Escolha um perfil</h1>
          <ul className="perfis-lista">
            {mostrar.map((p, i) => (
              <li key={p.id} className={`perfis-linha ${linhaEmFoco === p.id ? 'em-foco' : ''}`} style={{ '--i': i } as React.CSSProperties}
                onFocus={() => setFoco(p.id)} onMouseEnter={() => setFoco(p.id)}>
                <button
                  type="button"
                  className={`perfis-item ${p.id === atual ? 'atual' : ''}`}
                  autoFocus={p.id === atual}
                  disabled={!!saindo}
                  onClick={() => escolher(p)}
                >
                  <span className="perfis-moldura">
                    <AvatarPerfil perfil={p} tamanho={160} />
                    {p.kids && <span className="perfis-selo-kids">KIDS</span>}
                    {p.hasPin && !p.kids && <span className="perfis-selo-pin" aria-label="Com PIN"><IconeCadeado /></span>}
                  </span>
                  <span className="perfis-nome">{p.name}</span>
                </button>
                {/* Depois do avatar no código (o foco começa no avatar), mas à esquerda na tela. */}
                <button type="button" className="perfis-lapis-botao" disabled={!!saindo}
                  aria-label={`Editar o perfil ${p.name}`} tabIndex={linhaEmFoco === p.id ? 0 : -1}
                  onClick={() => irEditarDireto(p)}>
                  <IconeLapis />
                </button>
              </li>
            ))}
            {mostrar.length < limitePerfis() && !perfilAtual.kids && (
              <li className={`perfis-linha perfis-linha-mais ${linhaEmFoco === '+' ? 'em-foco' : ''}`} style={{ '--i': mostrar.length } as React.CSSProperties}
                onFocus={() => setFoco('+')} onMouseEnter={() => setFoco('+')}>
                <button type="button" className="perfis-item perfis-novo" disabled={!!saindo}
                  onClick={() => setModo({ editar: null, volta: 'escolher' })}>
                  <span className="perfis-moldura">
                    <span className="perfis-mais" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
                    </span>
                  </span>
                  <span className="perfis-nome">Adicionar perfil</span>
                </button>
                <span className="perfis-lapis-botao vazio" aria-hidden="true" />
              </li>
            )}
          </ul>
          <div className="perfis-lado-rodape">
            <button type="button" className="perfis-botao discreto" disabled={!!saindo} onClick={irGerenciar}>
              <IconeLapis /> Gerenciar perfis
            </button>
            {!obrigatoria && (
              <button type="button" className="perfis-botao discreto" onClick={fechar}>Fechar</button>
            )}
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="perfis-fundo" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
      <FundoVitrine apagado />
      {typeof modo === 'object' ? (
        <EditarPerfil
          perfil={modo.editar}
          aoVoltar={() => setModo(modo.volta ?? 'gerenciar')}
          aoSalvar={() => setModo(modo.volta ?? 'gerenciar')}
        />
      ) : (
        <div className="perfis-caixa">
          <h1 id="perfis-titulo">Gerenciar perfis</h1>
          <p className="perfis-sub">Escolha um perfil para editar</p>
          <ul className="perfis-grade gerenciando">
            {lista.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`perfis-item editando ${p.id === atual ? 'atual' : ''}`}
                  autoFocus={i === 0}
                  onClick={() => irEditar(p)}
                >
                  <span className="perfis-moldura">
                    <AvatarPerfil perfil={p} tamanho={120} />
                    {p.kids && <span className="perfis-selo-kids">KIDS</span>}
                    {p.hasPin && !p.kids && <span className="perfis-selo-pin" aria-label="Com PIN"><IconeCadeado /></span>}
                    <span className="perfis-lapis" aria-hidden="true"><IconeLapis /></span>
                  </span>
                  <span className="perfis-nome">{p.name}</span>
                </button>
              </li>
            ))}
            {lista.length < limitePerfis() && (
              <li>
                <button type="button" className="perfis-item perfis-novo" onClick={() => irEditar(null)}>
                  <span className="perfis-moldura">
                    <span className="perfis-mais" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
                    </span>
                  </span>
                  <span className="perfis-nome">Novo perfil</span>
                </button>
              </li>
            )}
          </ul>
          {lista.length >= limitePerfis() && <p className="perfis-limite">Cada conta pode ter até {limitePerfis()} perfis.</p>}
          <p className="perfis-ligados">
            Cada perfil tem a própria lista e o próprio "continuar assistindo". Todos ficam ligados à conta
            {currentUser()?.email ? <> <strong>{currentUser()?.email}</strong></> : null}.
          </p>
          <div className="perfis-acoes">
            <button type="button" className="perfis-botao principal" onClick={() => setModo('escolher')}>Pronto</button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * O título em alta atrás da escolha (pôster no celular em pé, cena larga no
 * resto). Com `comInfo`, o nome, os gêneros e a posição dele aparecem por cima;
 * com `girar`, passa para o próximo título de tempos em tempos (a imagem do
 * próximo é baixada antes, e só então a troca acontece, com um esmaecer).
 */
export function FundoVitrine({ apagado = false, comInfo = false, girar = false }: { apagado?: boolean; comInfo?: boolean; girar?: boolean }) {
  const itens = useVitrine();
  const d = useDestaque(itens);
  const [carregou, setCarregou] = useState('');
  // A imagem anterior fica por baixo enquanto a nova aparece.
  const [anterior, setAnterior] = useState<ItemVitrine | null>(null);

  useEffect(() => {
    if (!girar || !d || itens.length < 2) return;
    const top = itens.slice(0, 10);
    let vivo = true;
    const t = window.setTimeout(() => {
      const i = top.findIndex((x) => x.fundo === d.fundo);
      const prox = top[(i + 1) % top.length];
      const img = new Image();
      img.onload = () => { if (!vivo) return; setAnterior(d); trocarDestaque(prox); };
      img.src = enderecoDaImagem(window.matchMedia(MIDIA_CARTAZ).matches ? cartazGrande(prox) : prox.fundo);
    }, ehTv() ? 14000 : 10000);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [girar, d, itens]);

  useEffect(() => {
    if (!anterior) return;
    const t = window.setTimeout(() => setAnterior(null), 1200);
    return () => window.clearTimeout(t);
  }, [anterior]);

  const imagem = (i: ItemVitrine, classe: string, aoCarregar?: () => void) => (
    <picture key={i.fundo}>
      <source media={MIDIA_CARTAZ} srcSet={cartazGrande(i)} />
      <img src={i.fundo} alt="" className={classe} fetchPriority="high" decoding="async" draggable={false} onLoad={aoCarregar} />
    </picture>
  );

  const meta = d ? [d.tipo === 'f' ? 'Filme' : 'Série', d.ano, ...(d.generos ?? [])].filter(Boolean) : [];
  return (
    <>
      <div className={`perfis-cena ${apagado ? 'apagado' : ''}`} aria-hidden="true">
        {anterior && anterior.fundo !== d?.fundo && imagem(anterior, 'pronta saindo')}
        {d && imagem(d, carregou === d.fundo ? 'pronta' : '', () => { setCarregou(d.fundo); prepararProximaVitrine(d, itens); })}
      </div>
      {comInfo && (
        <div key={d?.fundo ?? ''} className={`perfis-cena-info ${d && carregou === d.fundo ? 'pronta' : ''}`} aria-hidden="true">
          {d && <>
            <strong className="perfis-cena-titulo">{d.titulo}</strong>
            {meta.length > 0 && (
              <span className="perfis-cena-meta">
                {meta.map((m, i) => <React.Fragment key={m + i}>{i > 0 && <i aria-hidden="true" />}{m}</React.Fragment>)}
              </span>
            )}
            {d.posicao && d.posicao <= 10 && (
              <span className="perfis-cena-top">
                <b>{d.posicao}º</b>
                {d.posicao === 1 ? 'O mais visto da semana' : `Top ${d.posicao} em alta na semana`}
              </span>
            )}
          </>}
        </div>
      )}
    </>
  );
}

function EditarPerfil({ perfil, aoVoltar, aoSalvar }: { perfil: Perfil | null; aoVoltar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(perfil?.name ?? '');
  const [avatar, setAvatar] = useState(perfil?.avatar || sugestao());
  const [kids, setKids] = useState(perfil?.kids === true);
  const [idade, setIdade] = useState(perfil?.kids ? perfil.maxAge : 12);
  const [codigo, setCodigo] = useState('');
  const [codigo2, setCodigo2] = useState('');
  const [tirar, setTirar] = useState(false);
  const [aviso, setAviso] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const valido = nome.trim().length > 0;
  // Kids, faixa etária e PIN: só o perfil principal (quem cuida da conta) mexe
  // nos dos outros. Os outros editam o nome e o avatar desses perfis.
  const dono = ehPrincipal();
  const ehOPrincipal = perfil?.main === true;
  const podeKids = !ehOPrincipal && dono;
  const travado = !dono && (perfil?.kids === true || ehOPrincipal);
  const temCodigo = !!perfil?.hasPin;
  // Kids sem PIN ainda precisa de um; quem já tem pode manter o dele.
  const precisaCodigo = kids && !temCodigo;
  const podeTirar = temCodigo && !kids;

  useEffect(() => { if (!perfil) campo.current?.focus(); }, [perfil]);

  const salvar = async () => {
    if (!valido) { campo.current?.focus(); return; }
    const dados: DadosPerfil = { name: nome.trim(), avatar };
    if (!travado) {
      if (codigo || codigo2 || precisaCodigo) {
        if (!/^\d{4}$/.test(codigo)) { setAviso(kids ? 'O perfil Kids precisa de um PIN de 4 números.' : 'O PIN tem 4 números.'); return; }
        if (codigo !== codigo2) { setAviso('Os dois números não são iguais.'); return; }
        dados.pin = codigo;
      } else if (tirar && podeTirar) dados.pin = '';
    }
    if (podeKids) { dados.kids = kids; dados.maxAge = idade; }
    setSalvando(true);
    try {
      if (perfil) await editar(perfil.id, dados);
      else await criar(dados);
      aoSalvar();
    } catch (e) {
      setAviso(errorMessage(e));
    } finally {
      setSalvando(false);
    }
  };

  const remover = async () => {
    if (!perfil) return;
    setSalvando(true);
    try {
      await apagar(perfil.id);
      aoSalvar();
    } catch (e) {
      setAviso(errorMessage(e));
      setSalvando(false);
    }
  };

  const so4 = (v: string) => v.replace(/\D/g, '').slice(0, 4);
  const rotuloIdade = (n: number) => (n === 0 ? 'Livre' : `${n} anos`);

  return (
    <div className="perfis-caixa perfis-editar">
      <div className="perfis-editar-lado">
        <h1 id="perfis-titulo">{perfil ? 'Editar perfil' : 'Novo perfil'}</h1>
        <div className="perfis-editar-topo">
          <AvatarPerfil perfil={{ name: nome || '?', avatar }} tamanho={104} />
          <label className="perfis-campo">
            <span>Nome</span>
            <input
              ref={campo}
              value={nome}
              maxLength={MAX_NOME}
              placeholder="Como chamar este perfil"
              onChange={(e) => setNome(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void salvar(); }}
            />
          </label>
        </div>
      </div>
      <div className="perfis-editar-corpo">
        <p className="perfis-sub">Escolha seu personagem</p>
        <EscolherAvatar valor={avatar} aoEscolher={setAvatar} classeGrade="perfis-avatares" />
        {podeKids && (
          <>
            <button type="button" className={`perfis-kids-opcao ${kids ? 'on' : ''}`} aria-pressed={kids}
              onClick={() => { setKids(!kids); setTirar(false); setAviso(''); }}>
              <span className="marca" aria-hidden="true" />
              <span>
                <strong>Perfil Kids</strong>
                <span>Só filmes, séries e animes de gêneros da faixa etária escolhida, sem terror nem TV ao vivo. Sair dele pede o PIN de 4 números.</span>
              </span>
            </button>
            {kids && (
              <>
                <p className="perfis-sub">Faixa etária</p>
                <div className="perfis-idades" role="radiogroup" aria-label="Faixa etária">
                  {IDADES_KIDS.map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={n === idade} className={n === idade ? 'on' : ''}
                      onClick={() => setIdade(n)}>{rotuloIdade(n)}</button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {!dono && !ehOPrincipal && (
          <p className="perfis-sub perfis-so-dono">
            {kids
              ? 'Faixa etária, PIN e apagar este perfil Kids: só no perfil principal, de quem cuida da conta.'
              : 'Perfil Kids e PIN dos outros perfis: só o perfil principal, de quem cuida da conta, cria e muda.'}
          </p>
        )}
        {travado ? (ehOPrincipal && <p className="perfis-sub perfis-so-dono">O PIN do perfil principal só muda dentro dele.</p>) : (<>
          <p className="perfis-sub">{kids ? 'PIN do Kids' : 'PIN do perfil (opcional)'}</p>
          {tirar ? (
            <p className="perfis-sub">O PIN sai ao salvar.</p>
          ) : (
            <div className="perfis-kids-codigos">
              <label className="perfis-campo">
                <span>{temCodigo ? 'Novo PIN (opcional)' : 'PIN (4 números)'}</span>
                <input type="password" inputMode="numeric" maxLength={4} value={codigo} placeholder="••••"
                  onChange={(e) => { setCodigo(so4(e.target.value)); setAviso(''); }} />
              </label>
              <label className="perfis-campo">
                <span>Repita</span>
                <input type="password" inputMode="numeric" maxLength={4} value={codigo2} placeholder="••••"
                  onChange={(e) => { setCodigo2(so4(e.target.value)); setAviso(''); }} />
              </label>
            </div>
          )}
          {podeTirar && (
            <button type="button" className="perfis-botao" onClick={() => { setTirar(!tirar); setCodigo(''); setCodigo2(''); setAviso(''); }}>
              {tirar ? 'Manter o PIN' : 'Tirar o PIN'}
            </button>
          )}
        </>)}
        <p className="perfis-aviso" role="alert">{aviso}</p>
        <div className="perfis-acoes">
          <button type="button" className="perfis-botao principal" disabled={!valido || salvando} onClick={() => void salvar()}>Salvar</button>
          <button type="button" className="perfis-botao" disabled={salvando} onClick={aoVoltar}>Cancelar</button>
          {perfil && !ehOPrincipal && !travado && (
            confirmar ? (
              <button type="button" className="perfis-botao perigo" autoFocus disabled={salvando} onClick={() => void remover()}>
                Apagar mesmo (lista e progresso somem)
              </button>
            ) : (
              <button type="button" className="perfis-botao perigo" onClick={() => setConfirmar(true)}>Apagar perfil</button>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function IconeCadeado() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10" /></svg>
  );
}

function IconeLapis() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /><path d="m13.5 6.5 4 4" /></svg>
  );
}

/** Um avatar que ninguém usa ainda, para o perfil novo já começar diferente. */
function sugestao(): string {
  const usados = new Set(perfis().map((p) => p.avatar));
  return AVATARES.find((a) => !usados.has(a)) ?? AVATARES[0];
}
