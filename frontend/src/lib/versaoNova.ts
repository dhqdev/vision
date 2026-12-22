/**
 * O servidor atualiza sozinho, às vezes com o app aberto há dias num aparelho.
 * Um pedaço que só se busca na hora (o player, o chat) pode então não existir
 * mais com o nome antigo, e abrir um canal dava erro. Quando isso acontece, a
 * página recarrega na versão nova, no mesmo lugar em que a pessoa estava.
 */
const RECARREGOU = "vision.recarregou-pedaco";

async function mudouDeVersao(): Promise<boolean> {
  const meu = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute("src");
  if (!meu) return false;
  const r = await fetch("/", { cache: "no-store" });
  return r.ok && !(await r.text()).includes(meu);
}

export function recarregarSeMudouDeVersao(): void {
  window.addEventListener("vite:preloadError", () => {
    // No máximo uma vez por minuto: nunca fica em círculo.
    if (Date.now() - Number(sessionStorage.getItem(RECARREGOU) ?? 0) < 60_000) return;
    void mudouDeVersao().then((mudou) => {
      if (!mudou) return; // foi só a internet: quem pediu mostra o erro e tenta de novo
      sessionStorage.setItem(RECARREGOU, String(Date.now()));
      window.location.reload();
    }).catch(() => undefined);
  });
}
