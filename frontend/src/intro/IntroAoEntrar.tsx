/**
 * Quando a intro toca: só quando a pessoa entra num perfil (toca nele na
 * escolha "Quem está assistindo?"). Trocando de perfil, ela toca na hora do
 * toque (assim o som pode tocar), apaga no fim e a página recarrega no perfil
 * novo por baixo, sem tocar de novo.
 */
import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { EVENTO_INTRO, type PedidoIntro } from './pedir';
import { epocaAtual } from './epocas';
import { prepararSomDaIntro } from './som';

/** A intro (desenhos, roteiro, enfeites de cada época) vem à parte, baixada enquanto a escolha de perfil está na tela. */
let IntroPronta: typeof import('./IntroVision').IntroVision | null = null;
const carregarIntro = () => import('./IntroVision').then((m) => { IntroPronta = m.IntroVision; return m; });
const IntroVision = lazy(() => carregarIntro().then((m) => ({ default: m.IntroVision })));

/** Já vai baixando a intro e o som dela (com a escolha de perfil aberta). */
export function preCarregarIntro(): void {
  prepararSomDaIntro(epocaAtual());
  carregarIntro().catch(() => { /* tenta de novo na hora de tocar */ });
}

/** Cobre a tela enquanto o arquivo da intro ainda não chegou. */
const CAPA: CSSProperties = {
  position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000,
  background: 'linear-gradient(170deg, #15103b, #08061c 70%)',
};

export function IntroAoEntrar() {
  const [tocando, setTocando] = useState(false);
  const [depois, setDepois] = useState<{ f: () => void } | null>(null);

  useEffect(() => {
    const tocar = (e: Event) => {
      const pedido = (e as CustomEvent<PedidoIntro>).detail;
      if (pedido) pedido.atendido = true;
      setDepois(pedido?.depois ? { f: pedido.depois } : null);
      setTocando(true);
    };
    window.addEventListener(EVENTO_INTRO, tocar);
    return () => window.removeEventListener(EVENTO_INTRO, tocar);
  }, []);

  if (!tocando) return null;
  const aoAcabar = () => {
    if (depois) depois.f();
    else setTocando(false);
  };
  const chave = depois ? 'trocando' : 'entrando';
  if (IntroPronta) return <IntroPronta key={chave} segurarNoFim={!!depois} aoAcabar={aoAcabar} />;
  return (
    <Suspense fallback={<div style={CAPA} aria-hidden="true" />}>
      <IntroVision key={chave} segurarNoFim={!!depois} aoAcabar={aoAcabar} />
    </Suspense>
  );
}
