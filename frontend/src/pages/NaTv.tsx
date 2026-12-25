/**
 * Vision na TV: baixa o programa do notebook, que acha a TV no Wi-Fi e coloca o
 * Vision nela (apps/instalador). O endereço curto é /instalar, e abre sem entrar
 * na conta: quem instala nem sempre é quem assiste.
 */
import { useEffect, useState } from "react";
import { MarcaVision } from "../components/Marca";
import { navigate } from "../router";
import "../styles/na-tv.css";

type Sistema = "windows" | "mac" | "linux" | "celular";
const PROGRAMAS: Record<Exclude<Sistema, "celular">, { nome: string; arquivo: string }> = {
  windows: { nome: "Windows", arquivo: "Vision-na-TV-Windows.exe" },
  mac: { nome: "Mac", arquivo: "Vision-na-TV-Mac.zip" },
  linux: { nome: "Linux", arquivo: "Vision-na-TV-Linux" },
};
const DO_GITHUB = "https://github.com/dhqdev/vision/releases/latest/download/";

function meuSistema(): Sistema {
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "celular";
  return /Windows/i.test(ua) ? "windows" : /Mac OS X|Macintosh/i.test(ua) ? "mac" : "linux";
}

/** Os programas vêm junto com o site; numa instalação feita do código-fonte, do GitHub. */
function useOrigem() {
  const [base, setBase] = useState("/apps/");
  useEffect(() => {
    fetch("/apps/apps.json", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (!j?.apk) throw new Error("sem apps"); }).catch(() => setBase(DO_GITHUB));
  }, []);
  return base;
}

const BAIXAR = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.500-4.500M5 19.500h14" /></svg>;

const PASSOS: [string, string][] = [
  ["Abra o programa no notebook", "Ele não instala nada: é só abrir. O notebook e a TV precisam estar no mesmo Wi-Fi."],
  ["Escolha a sua TV", "Ela aparece sozinha na lista. Se faltar liberar algo na TV, o programa mostra cada passo com desenho."],
  ["Entre pelo celular", "O Vision abre na TV com um código. Aponte a câmera do celular e toque em Conectar."],
];
const TVS: [string, string][] = [
  ["Android TV, Google TV, Fire TV e TV Box", "Recebem o app do Vision, que fica junto dos outros apps da TV."],
  ["LG de 2020 em diante", "Abre na hora no navegador da TV, ou recebe o app."],
  ["LG de 2014 a 2019", "Recebe o app do Vision. O navegador dela é antigo e recusa o site; o app resolve isso."],
  ["Samsung", "Abre no navegador da TV: a Samsung só aceita apps da loja dela."],
  ["Philips, Hisense, Panasonic e outras", "Com Android TV ou Google TV, recebem o app. Nas demais, abra o Vision no navegador da TV."],
  ["Roku e Chromecast antigo", "Não aceitam apps de fora. Um TV Box, uma Fire TV ou um Google TV no HDMI resolve."],
];

export default function NaTv() {
  const meu = meuSistema();
  const base = useOrigem();
  const [baixou, setBaixou] = useState<Exclude<Sistema, "celular"> | "">("");
  const [copiado, setCopiado] = useState(false);
  const curto = `${window.location.host}/instalar`;
  const mandar = () => {
    const url = `${window.location.origin}/instalar`;
    if (navigator.share) { navigator.share({ title: "Vision na TV", url }).catch(() => undefined); return; }
    navigator.clipboard?.writeText(url).then(() => setCopiado(true)).catch(() => undefined);
  };
  const link = (s: Exclude<Sistema, "celular">, classe: string, texto: string) => (
    <a key={s} className={classe} href={base + PROGRAMAS[s].arquivo} download={PROGRAMAS[s].arquivo} onClick={() => setBaixou(s)}>{classe.includes("principal") && BAIXAR}{texto}</a>
  );
  const outros = (["windows", "mac", "linux"] as const).filter((s) => s !== meu);
  const aviso = baixou || (meu === "celular" ? "" : meu);
  return (
    <main className="ntv">
      <header className="ntv-topo"><button type="button" onClick={() => navigate("/")} aria-label="Ir para o Vision"><MarcaVision tamanho={38} /> <span>Vision</span></button></header>
      <div className="ntv-meio">
        <section className="ntv-heroi">
          <div>
            <h1>O Vision na sua TV</h1>
            <p>Um programa para o notebook acha a TV no Wi-Fi e coloca o Vision nela. Você só escolhe a TV.</p>
            {meu === "celular" ? (
              <div className="ntv-celular">
                <p>Abra este endereço no notebook:</p>
                <b>{curto}</b>
                <button type="button" className="ntv-botao principal" onClick={mandar}>{copiado ? "Link copiado" : "Mandar o link para mim"}</button>
              </div>
            ) : (
              <>
                {link(meu, "ntv-botao principal", `Baixar para ${PROGRAMAS[meu].nome}`)}
                <p className="ntv-outros">Também para {link(outros[0], "", PROGRAMAS[outros[0]].nome)} e {link(outros[1], "", PROGRAMAS[outros[1]].nome)}</p>
              </>
            )}
          </div>
          <div className="ntv-tv" aria-hidden="true"><div><MarcaVision tamanho={130} /><span>Vision</span></div></div>
        </section>

        {aviso && aviso !== "linux" && (
          <section className={`ntv-aviso${baixou ? " agora" : ""}`} aria-live="polite">
            <h2>{baixou ? "Baixando. Na primeira vez que abrir:" : "Na primeira vez que abrir"}</h2>
            {aviso === "windows"
              ? <p>O Windows pode mostrar uma tela azul, porque o programa é novo para ele. Toque em <b>Mais informações</b> e depois em <b>Executar assim mesmo</b>. Se ele perguntar sobre a rede, escolha <b>Permitir</b>.</p>
              : <p>Abra o zip e dê dois cliques em <b>Vision na TV</b>. O Mac vai barrar uma vez: vá em <b>Ajustes do Sistema › Privacidade e Segurança</b>, desça e toque em <b>Abrir Mesmo Assim</b>. Se ele perguntar sobre a rede local, escolha <b>Permitir</b>.</p>}
          </section>
        )}
        {aviso === "linux" && <section className="ntv-aviso"><h2>Na primeira vez que abrir</h2><p>Nas propriedades do arquivo, marque <b>Permitir executar</b> e dê dois cliques nele.</p></section>}

        <ol className="ntv-passos">{PASSOS.map(([t, d], i) => <li key={t}><i>{i + 1}</i><h2>{t}</h2><p>{d}</p></li>)}</ol>

        <section className="ntv-tvs">
          <h2>Em quais TVs funciona</h2>
          <dl>{TVS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
          <p>Sem notebook? Na Samsung, na LG de 2020 em diante e em outras TVs com navegador, abra <b>{window.location.host}</b> nele. Em TV Box e Fire TV, dá para baixar o <a href={`${base}VisionTV.apk`} download="VisionTV.apk">app direto na TV</a>.</p>
        </section>
        <p className="ntv-conectar">Já está com o código na TV? <button type="button" onClick={() => navigate("/conectar-tv")}>Conectar a TV</button></p>
      </div>
    </main>
  );
}
