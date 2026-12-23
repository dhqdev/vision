/**
 * No celular e no tablet a tela não aproxima nem afasta com dois dedos, como
 * num app. O viewport (index.html) e o touch-action (base.css) já dizem isso; o
 * iPhone e o iPad ignoram os dois no navegador, e lá quem segura é daqui.
 */
export function ligarSemZoom() {
  const segurar = (e: Event) => { if (e.cancelable) e.preventDefault(); };
  // Safari: o gesto de dois dedos tem eventos próprios.
  for (const nome of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(nome, segurar, { passive: false });
  // Só com o segundo dedo na tela: um dedo rolando não espera por ninguém.
  const mover = (e: TouchEvent) => { if (e.touches.length > 1) segurar(e); };
  let ligado = false;
  const conferir = (e: TouchEvent) => {
    const dois = e.touches.length > 1;
    if (dois === ligado) return;
    ligado = dois;
    if (dois) document.addEventListener("touchmove", mover, { passive: false });
    else document.removeEventListener("touchmove", mover);
  };
  for (const nome of ["touchstart", "touchend", "touchcancel"] as const) document.addEventListener(nome, conferir, { passive: true, capture: true });
}
