/**
 * Onboarding de quem acabou de criar a conta, como no Ovion: boas-vindas, o
 * perfil principal (nome e avatar), quem mais assiste (perfis da família, Kids
 * com faixa etária e PIN), do que a pessoa gosta (os gêneros que montam o
 * "Porque você curte ..." do Início) e "tudo pronto".
 *
 * Abre depois do cadastro (marcado no Login) ou nos primeiros dias de uma conta
 * criada pela administração, no lugar da escolha de perfil. Os perfis usam as
 * rotas de sempre (/api/profiles); os gêneros ficam no aparelho, por perfil.
 */
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { errorMessage } from '../api';
import { MarcaVision } from '../components/Marca';
import { useEhCelular } from '../components/tela';
import { AvatarPerfil } from '../perfis/EscolhaPerfil';
import { EscolherAvatar } from '../perfis/EscolherAvatar';
import { definirGostos, gostosDe } from '../perfis/gostos';
import {
  AVATARES, IDADES_KIDS, MAX_NOME, apagar, assinar, ativo, carregarPerfis, criar, editar, entrar, idAtivo,
  limitePerfis, marcarEscolhido, perfis, versaoAtual, type Perfil,
} from '../perfis/perfis';
import { useVitrine, type ItemVitrine } from '../perfis/vitrine';
import type { User } from '../types';
import { GradeGeneros } from './GradeGeneros';
import { capaDoGenero } from '../lib/capaDoGenero';
import { GENEROS } from './generos';
import { EVENTO_ONBOARDING, concluirOnboarding, onboardingDe } from './estado';
import './onboarding.css';

type Passo = 'boas' | 'perfil' | 'familia' | 'gostos' | 'pronto';
const PASSOS: Passo[] = ['boas', 'perfil', 'familia', 'gostos', 'pronto'];
/** Passos numerados nos pontinhos do topo (perfil, família e gostos). */
const NUMERADOS = PASSOS.length - 2;

export function Onboarding({ user }: { user: User }) {
  const [pendente, setPendente] = useState(() => onboardingDe(user));
  useEffect(() => {
    const f = () => setPendente(onboardingDe(user));
    window.addEventListener(EVENTO_ONBOARDING, f);
    return () => window.removeEventListener(EVENTO_ONBOARDING, f);
  }, [user]);
  useEffect(() => {
    if (!pendente) return;
    void carregarPerfis().catch(() => undefined);
    // As capas dos gêneros já vêm vindo: quando o passo dos gostos abrir, estão prontas.
    for (const g of GENEROS) { const img = new Image(); img.referrerPolicy = 'no-referrer'; img.src = capaDoGenero(g.nome) ?? ''; }
  }, [pendente]);
  if (!pendente) return null;
  // No <body>: fora de qualquer camada da página que desloque o position: fixed.
  return createPortal(<Fluxo user={user} nomeInicial={pendente.nome} />, document.body);
}

/** O perfil principal (o de quem cuida da conta). */
const principal = (): Perfil => perfis().find((p) => p.main) ?? ativo();
const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? '';

/** Altura do teclado do celular em --teclado: os botões presos embaixo sobem junto. */
function useAlturaDoTeclado(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const raiz = document.documentElement;
    if (!vv) return;
    const medir = () => {
      const altura = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      const novo = altura > 80 ? altura : 0;
      raiz.style.setProperty('--teclado', `${novo}px`);
      raiz.classList.toggle('com-teclado', novo > 0);
    };
    medir();
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    return () => {
      vv.removeEventListener('resize', medir);
      vv.removeEventListener('scroll', medir);
      raiz.style.removeProperty('--teclado');
      raiz.classList.remove('com-teclado');
    };
  }, []);
}

function Fluxo({ user, nomeInicial }: { user: User; nomeInicial: string }) {
  useSyncExternalStore(assinar, versaoAtual);
  const [passo, setPasso] = useState<Passo>('boas');
  const [direcao, setDirecao] = useState<1 | -1>(1);
  const [raiz, setRaiz] = useState<HTMLElement | null>(null);
  const vitrine = useVitrine();
  const i = PASSOS.indexOf(passo);
  useAlturaDoTeclado();

  const ir = (p: Passo) => { setDirecao(PASSOS.indexOf(p) >= i ? 1 : -1); setPasso(p); };
  const proximo = () => ir(PASSOS[Math.min(i + 1, PASSOS.length - 1)]);
  const voltar = () => ir(PASSOS[Math.max(i - 1, 0)]);

  const terminar = () => {
    concluirOnboarding(user);
    marcarEscolhido();
    const p = principal();
    // Entrando no app (no perfil principal, se outro estava ativo).
    if (p.id !== idAtivo()) entrar(p.id);
  };

  // Trava a rolagem da página por baixo.
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, []);

  return (
    <AlvoDoRodape.Provider value={raiz}>
      <div ref={setRaiz} className={`onb onb-passo-${passo}`} role="dialog" aria-modal="true" aria-label="Bem-vindo ao Vision">
        <ParedeDeCartazes itens={vitrine} forte={passo === 'boas' || passo === 'pronto'} />
        <header className="onb-topo">
          {i > 0 && passo !== 'pronto'
            ? <button type="button" className="onb-voltar" onClick={voltar} aria-label="Voltar" data-focusable="true"><IconeVoltar /></button>
            : <span className="onb-marca"><MarcaVision tamanho={38} /><span>VISION</span></span>}
          {passo !== 'boas' && passo !== 'pronto' && (
            <ol className="onb-pontos" aria-label={`Passo ${i} de ${NUMERADOS}`}>
              {Array.from({ length: NUMERADOS }, (_, k) => k + 1).map((n) => <li key={n} className={n < i ? 'feito' : n === i ? 'atual' : ''} />)}
            </ol>
          )}
          {passo !== 'pronto' && (
            <button type="button" className="onb-pular" onClick={() => ir('pronto')} data-focusable="true">Pular</button>
          )}
        </header>
        <main key={passo} className={`onb-palco ${direcao > 0 ? 'vai' : 'volta'}`}>
          {passo === 'boas' && <PassoBoas nome={nomeInicial} aoSeguir={proximo} />}
          {passo === 'perfil' && <PassoPerfil nomeInicial={nomeInicial} aoSeguir={proximo} aoVoltar={voltar} />}
          {passo === 'familia' && <PassoFamilia aoSeguir={proximo} aoVoltar={voltar} />}
          {passo === 'gostos' && <PassoGostos aoSeguir={proximo} aoVoltar={voltar} />}
          {passo === 'pronto' && <PassoPronto aoTerminar={terminar} />}
        </main>
      </div>
    </AlvoDoRodape.Provider>
  );
}

/* ───────────── fundo: colunas de cartazes em alta, deslizando ───────────── */

const COLUNAS = 6;
function cartazesDaParede(itens: ItemVitrine[]): string[][] {
  const cartazes = itens.map((x) => x.cartaz).filter(Boolean);
  return Array.from({ length: COLUNAS }, (_, c) => (cartazes.length
    ? Array.from({ length: 6 }, (_, k) => cartazes[(c * 3 + k * 5) % cartazes.length])
    : Array.from({ length: 6 }, () => '')));
}

function ParedeDeCartazes({ itens, forte }: { itens: ItemVitrine[]; forte: boolean }) {
  return (
    <div className={`onb-parede ${forte ? 'forte' : ''}`} aria-hidden="true">
      <div className="onb-parede-giro">
        {cartazesDaParede(itens).map((daColuna, c) => (
          <div key={c} className={`onb-coluna ${c % 2 ? 'sobe' : 'desce'}`} style={{ '--d': `${38 + c * 4}s` } as CSSProperties}>
            {[...daColuna, ...daColuna].map((url, k) => (
              <span key={k} className="onb-cartaz">{url && <img src={url} alt="" draggable={false} referrerPolicy="no-referrer" />}</span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────── passos ───────────── */

function PassoBoas({ nome, aoSeguir }: { nome: string; aoSeguir: () => void }) {
  const primeiro = primeiroNome(nome);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => { botao.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="onb-boas">
      <MarcaVision tamanho={128} className="onb-marca-grande" />
      <h1>{primeiro ? <>Oi, <span className="onb-grad">{primeiro}</span></> : <>Bem-vindo ao <span className="onb-grad">Vision</span></>}</h1>
      <p>Vamos deixar tudo com a sua cara.</p>
      <Rodape>
        <button ref={botao} type="button" className="onb-botao" onClick={aoSeguir} data-focusable="true">Começar</button>
      </Rodape>
    </section>
  );
}

/** Onde o rodapé vai no celular: direto na raiz do onboarding (o cartão tem blur e animação, que prenderiam o position: fixed). */
const AlvoDoRodape = createContext<HTMLElement | null>(null);
/** Os botões do passo: no celular ficam presos embaixo, largos, e sobem com o teclado. */
function Rodape({ aoVoltar, children }: { aoVoltar?: () => void; children: ReactNode }) {
  const alvo = useContext(AlvoDoRodape);
  const celular = useEhCelular();
  const rodape = (
    <div className="onb-rodape" data-rodape-teclado>
      {aoVoltar && <button type="button" className="onb-botao secundario onb-rodape-voltar" onClick={aoVoltar} data-focusable="true">Voltar</button>}
      {children}
    </div>
  );
  return celular && alvo ? createPortal(rodape, alvo) : rodape;
}

function PassoPerfil({ nomeInicial, aoSeguir, aoVoltar }: { nomeInicial: string; aoSeguir: () => void; aoVoltar: () => void }) {
  const p = principal();
  const [nome, setNome] = useState(() => (p.name && p.name !== 'Perfil' ? p.name : primeiroNome(nomeInicial)).slice(0, MAX_NOME));
  const [avatar, setAvatar] = useState(p.avatar);
  const [pulso, setPulso] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const campo = useRef<HTMLInputElement>(null);
  const valido = nome.trim().length > 0;
  const salvar = async () => {
    if (!valido) { campo.current?.focus(); return; }
    setSalvando(true);
    setAviso('');
    try {
      if (nome.trim() !== p.name || avatar !== p.avatar) await editar(p.id, { name: nome.trim(), avatar });
      aoSeguir();
    } catch (e) {
      setAviso(errorMessage(e));
    } finally {
      setSalvando(false);
    }
  };
  return (
    <section className="onb-cartao">
      <h2>Seu perfil</h2>
      <div className="onb-perfil-preview">
        <span key={pulso} className="onb-avatar-grande"><AvatarPerfil perfil={{ name: nome || '?', avatar }} tamanho={112} /></span>
        <input ref={campo} className="onb-campo" value={nome} maxLength={MAX_NOME} placeholder="Seu nome"
          onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void salvar(); }} data-focusable="true" />
      </div>
      <EscolherAvatar valor={avatar} aoEscolher={(a) => { setAvatar(a); setPulso((n) => n + 1); }} classeGrade="onb-avatares" comAtraso />
      {aviso && <p className="onb-aviso" role="alert">{aviso}</p>}
      <Rodape aoVoltar={aoVoltar}>
        <button type="button" className="onb-botao" disabled={!valido || salvando} onClick={() => void salvar()} data-focusable="true">
          {salvando ? 'Salvando…' : 'Continuar'}
        </button>
      </Rodape>
    </section>
  );
}

function PassoFamilia({ aoSeguir, aoVoltar }: { aoSeguir: () => void; aoVoltar: () => void }) {
  const lista = perfis();
  const limite = limitePerfis();
  const [nome, setNome] = useState('');
  const [kids, setKids] = useState(false);
  const [idade, setIdade] = useState<number>(12);
  const [pin, setPin] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const vaga = lista.length < limite;
  const adicionar = async () => {
    const limpo = nome.trim();
    if (!limpo || ocupado) return;
    if (pin && !/^\d{4}$/.test(pin)) { setAviso('O PIN tem 4 números.'); return; }
    const usados = new Set(perfis().map((p) => p.avatar));
    const avatar = AVATARES.find((a) => !usados.has(a)) ?? AVATARES[lista.length % AVATARES.length] ?? '';
    setOcupado(true);
    try {
      await criar({ name: limpo, avatar, ...(kids ? { kids: true, maxAge: idade } : {}), ...(pin ? { pin } : {}) });
      setNome(''); setKids(false); setPin(''); setAviso('');
    } catch (e) {
      setAviso(errorMessage(e));
    } finally {
      setOcupado(false);
    }
  };
  const tirar = async (p: Perfil) => {
    try { await apagar(p.id); } catch (e) { setAviso(errorMessage(e)); }
  };
  return (
    <section className="onb-cartao">
      <h2>Quem mais assiste?</h2>
      <p className="onb-sub">Cada pessoa com a própria lista e o próprio Continuar assistindo.</p>
      <ul className="onb-familia">
        {lista.map((p, k) => (
          <li key={p.id} style={{ '--k': k } as CSSProperties}>
            <span className="onb-familia-avatar">
              <AvatarPerfil perfil={p} tamanho={84} />
              {p.kids && <span className="onb-selo-kids">KIDS</span>}
              {!p.main && (
                <button type="button" className="onb-tirar" aria-label={`Tirar ${p.name}`} onClick={() => void tirar(p)} data-focusable="true">×</button>
              )}
            </span>
            <span className="onb-familia-nome">{p.name}</span>
          </li>
        ))}
      </ul>
      {vaga ? (
        <form className="onb-adicionar" onSubmit={(e) => { e.preventDefault(); void adicionar(); }}>
          <div className="onb-adicionar-linha">
            <input className="onb-campo" value={nome} maxLength={MAX_NOME} placeholder="Nome" onChange={(e) => setNome(e.target.value)} data-focusable="true" />
            <button type="submit" className="onb-botao secundario onb-mais" disabled={!nome.trim() || ocupado} aria-label="Adicionar perfil" data-focusable="true">+</button>
          </div>
          <label className={`onb-chave ${kids ? 'on' : ''}`}>
            <input type="checkbox" checked={kids} onChange={(e) => { setKids(e.target.checked); setAviso(''); }} />
            <span className="onb-chave-trilho" aria-hidden="true" />
            <span>Kids</span>
          </label>
          {kids && (
            <div className="onb-adicionar-linha">
              <select className="onb-campo" value={idade} onChange={(e) => setIdade(Number(e.target.value))} aria-label="Faixa etária">
                {IDADES_KIDS.map((n) => <option key={n} value={n}>{n === 0 ? 'Livre' : `Até ${n} anos`}</option>)}
              </select>
              <input className="onb-campo onb-pin" type="password" inputMode="numeric" maxLength={4} placeholder="PIN (opcional)"
                value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} data-focusable="true" />
            </div>
          )}
        </form>
      ) : (
        <p className="onb-sub">A conta tem até {limite} perfis.</p>
      )}
      {aviso && <p className="onb-aviso" role="alert">{aviso}</p>}
      <Rodape aoVoltar={aoVoltar}>
        <button type="button" className="onb-botao" onClick={aoSeguir} data-focusable="true">{lista.length > 1 ? 'Continuar' : 'Só eu'}</button>
      </Rodape>
    </section>
  );
}

function PassoGostos({ aoSeguir, aoVoltar }: { aoSeguir: () => void; aoVoltar: () => void }) {
  const id = principal().id;
  const [escolhidos, setEscolhidos] = useState<string[]>(() => gostosDe(id));
  const alternar = (g: string) => setEscolhidos((l) => (l.includes(g) ? l.filter((x) => x !== g) : [...l, g]));
  const salvar = () => {
    definirGostos(escolhidos, id);
    aoSeguir();
  };
  const faltam = Math.max(0, 3 - escolhidos.length);
  return (
    <section className="onb-cartao onb-gostos">
      <div className="onb-gostos-topo">
        <h2>Do que você gosta?</h2>
        <span className={`onb-contador ${faltam === 0 ? 'ok' : ''}`} aria-live="polite">{escolhidos.length}/3+</span>
      </div>
      <GradeGeneros escolhidos={escolhidos} aoAlternar={alternar} />
      <Rodape aoVoltar={aoVoltar}>
        <button type="button" className="onb-botao" disabled={faltam > 0} onClick={salvar} data-focusable="true">
          {faltam > 0 ? `Escolha mais ${faltam}` : 'Continuar'}
        </button>
      </Rodape>
    </section>
  );
}

function PassoPronto({ aoTerminar }: { aoTerminar: () => void }) {
  const lista = perfis();
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => { botao.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="onb-pronto">
      <span className="onb-check" aria-hidden="true"><IconeCheck /></span>
      <h1>Tudo pronto!</h1>
      <ul className="onb-pronto-perfis">
        {lista.map((p, k) => (
          <li key={p.id} style={{ '--k': k } as CSSProperties}><AvatarPerfil perfil={p} tamanho={72} /><span>{p.name}</span></li>
        ))}
      </ul>
      <Rodape>
        <button ref={botao} type="button" className="onb-botao" onClick={aoTerminar} data-focusable="true">Começar a assistir</button>
      </Rodape>
    </section>
  );
}

/* ───────────── ícones ───────────── */

function IconeVoltar() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>;
}
function IconeCheck() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}
