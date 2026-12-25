// Gera os ícones dos apps de TV (Android, LG) e do instalador a partir da marca do Vision.
// Uso: NODE_PATH=$(npm root -g) node scripts/marca/gerar_icones_tv.cjs   (precisa do Playwright)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const RAIZ = path.join(__dirname, "..", "..");
const favicon = fs.readFileSync(path.join(RAIZ, "frontend/public/favicon.svg"), "utf8");
const fonte = fs.readdirSync(path.join(RAIZ, "frontend/dist/assets"), { withFileTypes: true }).map((f) => f.name).find((n) => /inter.*latin.*\.woff2$/i.test(n) && !/ext/.test(n));
const letra = fonte ? `@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(RAIZ, "frontend/dist/assets", fonte)).toString("base64")})}` : "";
// Só o V (sem o ladrilho do favicon), no tamanho pedido.
const v = (t) => favicon.replace(/<rect[^>]*\/>/, "").replace(/<g transform="[^"]*">/, "<g>").replace('viewBox="0 0 64 64"', `viewBox="6 5 52 52" width="${t}" height="${t}"`);
const FUNDO = "radial-gradient(90% 120% at 12% 0%,#3b2378 0%,transparent 62%),radial-gradient(80% 110% at 100% 100%,#16306b 0%,transparent 60%),#0b0a12";
const quadrado = (t, frac, fundo, raio) => `<div style="width:${t}px;height:${t}px;border-radius:${raio}px;background:${fundo};display:flex;align-items:center;justify-content:center">${v(t * frac)}</div>`;
const banner = (w, h) => `<div style="width:${w}px;height:${h}px;background:${FUNDO};display:flex;align-items:center;justify-content:center;gap:${w * 0.045}px;font:800 ${w * 0.15}px Inter,sans-serif;letter-spacing:-.03em;color:#fff">${v(w * 0.24)}Vision</div>`;
const A = "apps/android/res/", L = "apps/webos/app/";
const SAIDAS = [
  [A + "mipmap-mdpi/icone.png", 48, 48, quadrado(48, 0.72, FUNDO, 11)],
  [A + "mipmap-xhdpi/icone.png", 96, 96, quadrado(96, 0.72, FUNDO, 22)],
  [A + "mipmap-xxxhdpi/icone.png", 192, 192, quadrado(192, 0.72, FUNDO, 44)],
  [A + "drawable-xxxhdpi/icone_frente.png", 432, 432, quadrado(432, 0.46, "transparent", 0)],
  [A + "drawable-xhdpi/banner.png", 320, 180, banner(320, 180)],
  [A + "drawable-xxxhdpi/banner.png", 640, 360, banner(640, 360)],
  [A + "drawable-nodpi/marca.png", 520, 520, quadrado(520, 0.94, "transparent", 0)],
  [L + "icon.png", 80, 80, quadrado(80, 0.74, FUNDO, 0)],
  [L + "largeIcon.png", 130, 130, quadrado(130, 0.74, FUNDO, 0)],
  [L + "splash.png", 1920, 1080, `<div style="width:1920px;height:1080px;background:#0b0a12;display:flex;align-items:center;justify-content:center">${v(250)}</div>`],
  ["apps/instalador/winres/icone.png", 256, 256, quadrado(256, 0.72, FUNDO, 58)],
  ["apps/instalador/mac/icone.png", 512, 512, `<div style="padding:50px">${quadrado(412, 0.72, FUNDO, 94)}</div>`],
];
(async () => {
  const b = await chromium.launch();
  for (const [arq, w, h, html] of SAIDAS) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(`<style>${letra}*{margin:0;box-sizing:border-box}body{background:transparent}</style>${html}`);
    await p.evaluate(() => document.fonts.ready);
    fs.mkdirSync(path.dirname(path.join(RAIZ, arq)), { recursive: true });
    await p.screenshot({ path: path.join(RAIZ, arq), omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
    await p.close();
  }
  await b.close();
  console.log(SAIDAS.length + " imagens" + (fonte ? "" : " (sem a fonte Inter: rode npm run build antes)"));
})();
