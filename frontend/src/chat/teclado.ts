import { useLayoutEffect } from 'react';

/** Altura e posição de acordo com a parte visível da tela (teclado aberto no celular). */
export function useAcompanharTeclado(ref: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    const vv = window.visualViewport;
    if (!el) return;
    let quadro = 0;
    const ajustar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const h = vv ? vv.height : window.innerHeight;
        const topo = vv ? Math.max(0, vv.offsetTop) : 0;
        el.style.setProperty('--ch-altura', `${Math.round(h)}px`);
        el.style.setProperty('--ch-topo', `${Math.round(topo)}px`);
        el.classList.toggle('teclado', window.innerHeight - h > 120);
      });
    };
    ajustar();
    vv?.addEventListener('resize', ajustar);
    vv?.addEventListener('scroll', ajustar);
    window.addEventListener('resize', ajustar);
    return () => {
      cancelAnimationFrame(quadro);
      vv?.removeEventListener('resize', ajustar);
      vv?.removeEventListener('scroll', ajustar);
      window.removeEventListener('resize', ajustar);
    };
  }, [ref]);
}

