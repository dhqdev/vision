/**
 * Safari (iPhone, iPad, Mac; no iPhone todo navegador é Safari por dentro): só
 * toca vídeo progressivo que responde a pedidos por faixa de bytes, e o MP4
 * que o ffmpeg gera ao vivo não responde. Para ele, o que o servidor converte
 * vem em HLS, que o Safari toca nativo (HEVC incluso).
 */
export function ehSafariApple(): boolean {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return true; // iPad "modo computador"
  return /Safari\//.test(ua) && /Apple/.test(navigator.vendor) && !/Chrome|Chromium|Edg|OPR|Android/.test(ua);
}
