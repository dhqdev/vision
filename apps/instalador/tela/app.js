/* A tela do instalador. O programa manda o estado (motor.Estado) e esta página só desenha. */
"use strict";
const SENHA = new URLSearchParams(location.search).get("t") || "";
const tela = document.getElementById("tela"), trilha = document.getElementById("trilha");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  tv: svg('<rect x="2.5" y="4" width="19" height="13" rx="2.4"/><path d="M8 21h8"/>'),
  note: svg('<rect x="4.5" y="4.5" width="15" height="11" rx="1.8"/><path d="M2.5 19.5h19"/>'),
  ok: svg('<path d="m5 12.5 4.6 4.6L19.5 7"/>'),
  aviso: svg('<path d="M12 8v5m0 3.4v.1"/><circle cx="12" cy="12" r="9.2"/>'),
  engrenagem: svg('<circle cx="12" cy="12" r="3.2"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2.1-1.2L14.200 3h-4.400l-.3 2.600a7 7 0 0 0-2.100 1.200l-2.300-.9-2 3.400 2 1.500a7 7 0 0 0 0 2.400l-2 1.500 2 3.400 2.300-.9a7 7 0 0 0 2.100 1.200l.3 2.600h4.400l.3-2.600a7 7 0 0 0 2.100-1.200l2.300.9 2-3.400-2-1.500c.1-.4.1-.8.1-1.200Z"/>'),
};
const V = document.querySelector(".marca svg").outerHTML;

async function pedir(rota, dados) {
  try {
    const r = await fetch(rota, { method: "POST", headers: { "X-Vision": SENHA, "Content-Type": "application/json" }, body: JSON.stringify(dados || {}) });
    return r.ok ? "" : (await r.text()).trim();
  } catch { return "O instalador foi fechado. Abra de novo."; }
}

/* ───────────── A TV desenhada ───────────── */
const visor = (dentro) => `<div class="aparelho" aria-hidden="true"><div class="visor">${dentro}</div></div>`;
const menu = (titulo, linhas, resto = "") => visor(`${resto}<div class="menu"><h2>${titulo}</h2>${linhas.map((l) => {
  const [nome, op = {}] = [].concat(l);
  return `<div class="linha${op.aqui ? " aqui" : ""}"><span>${nome}${op.sub ? `<small>${op.sub}</small>` : ""}</span>${"liga" in op ? `<i class="chave${op.liga ? " ligada" : ""}"></i>` : ""}</div>`;
}).join("")}</div>`);
const inicioTv = visor(`<span class="hora">20:45</span><span class="engrenagem">${I.engrenagem}</span><div class="capas"><i></i><i></i><i></i><i></i><i></i></div>`);
const seteVezes = '<div class="vezes"><b>OK</b>7 vezes</div>';

const GUIAS = {
  android: [
    { t: "Abra as Configurações da TV", d: "No controle remoto, aperte <b>Início</b> e vá até a <b>engrenagem</b>, no canto de cima da tela.", tv: inicioTv },
    { t: "Entre em Sistema e depois em Sobre", d: "Desça até <b>Sistema</b>, aperte OK e escolha <b>Sobre</b>.", dica: "Em algumas TVs fica em <b>Preferências do dispositivo › Sobre</b>.", tv: menu("Sistema", [["Sobre", { aqui: true }], "Data e hora", "Idioma", "Armazenamento", "Reiniciar"]) },
    { t: "Aperte OK 7 vezes em “Versão do Android TV OS”", d: "É a última linha da lista. Vá apertando até aparecer o aviso <b>“Agora você é um desenvolvedor”</b>.", dica: "O nome também pode ser <b>Build</b> ou <b>Número da versão</b>. Isso só libera um menu a mais: não muda nada na TV.", tv: menu("Sobre", ["Nome do dispositivo", "Modelo", "Versão", ["Versão do Android TV OS", { aqui: true }]], seteVezes) },
    { t: "Ligue a “Depuração USB”", d: "Aperte Voltar uma vez, abra <b>Opções do desenvolvedor</b> e ligue a <b>Depuração USB</b> (ou <b>Depuração ADB</b>).", dica: "Só aparece “Depuração sem fio”? <button class='link' data-vai='codigo'>Use o código dela</button>.", tv: menu("Opções do desenvolvedor", ["Ficar ativo", ["Depuração USB", { aqui: true, liga: true }], ["Depuração sem fio", { liga: false }], ["Verificar apps", { liga: false }]]) },
  ],
  fire: [
    { t: "Abra as Configurações da Fire TV", d: "No controle, aperte <b>Início</b> e vá até a <b>engrenagem</b>, no fim do menu de cima.", tv: inicioTv },
    { t: "Entre em Minha Fire TV e depois em Sobre", d: "Pode aparecer como <b>Dispositivo e software</b> em aparelhos mais antigos.", tv: menu("Minha Fire TV", [["Sobre", { aqui: true }], "Opções do desenvolvedor", "Suspender", "Reiniciar"]) },
    { t: "Aperte OK 7 vezes no nome do aparelho", d: "É a primeira linha, com o nome da sua Fire TV. Vá apertando até aparecer <b>“Você já é um desenvolvedor”</b>.", dica: "Se <b>Opções do desenvolvedor</b> já aparecia no menu, pode pular este passo. Não aconteceu nada? As Fire TV com <b>Vega OS</b> (como a Stick 4K Select, de 2025) só aceitam apps da loja da Amazon.", tv: menu("Sobre", [["Fire TV Stick", { aqui: true }], "Armazenamento", "Verificar atualizações", "Rede"], seteVezes) },
    { t: "Ligue a “Depuração ADB”", d: "Aperte Voltar uma vez, abra <b>Opções do desenvolvedor</b> e ligue a <b>Depuração ADB</b>.", tv: menu("Opções do desenvolvedor", [["Depuração ADB", { aqui: true, liga: true }], ["Instalar apps desconhecidos", {}]]) },
  ],
  lg: [
    { t: "Crie uma conta grátis de desenvolvedor da LG", d: "No computador ou no celular, abra <b>webostv.developer.lge.com</b> e crie a conta em <b>Sign in › Create account</b>.", dica: "Se você já tem uma conta LG, use a mesma.", tv: visor('<div class="meio"><p>webostv.developer.lge.com</p><span class="num" style="letter-spacing:0;font-size:1.8em">Create account</span></div>') },
    { t: "Instale o app “Developer Mode” na TV", d: "Na TV, abra a <b>LG Content Store</b>, procure por <b>Developer Mode</b>, instale, abra e entre com a conta que você criou.", dica: (tv) => `Não achou? Procure pelo nome em inglês, na busca da loja. Se a loja da sua TV não tiver mais esse app, ${tv.antiga ? "um TV Box, uma Fire TV ou um Google TV ligado no HDMI resolve" : "volte e use <b>Abrir agora na TV</b>"}.`, tv: visor('<div class="meio"><p>LG Content Store</p><span class="num" style="letter-spacing:0;font-size:1.8em">Developer Mode</span><div class="opcoes"><span class="aqui">Instalar</span></div></div>') },
    { t: "Ligue o “Dev Mode Status”", d: "Dentro do Developer Mode, ligue <b>Dev Mode Status</b>. A TV reinicia sozinha.", dica: "O tempo que aparece em <b>Remain Session</b> é o prazo da LG. O Vision renova ele sozinho.", tv: menu("Developer Mode", [["Dev Mode Status", { aqui: true, liga: true }], ["Key Server", { liga: false }]]) },
    { t: "Ligue o “Key Server” e digite a Passphrase", d: "Abra o Developer Mode de novo, ligue <b>Key Server</b> e copie aqui as 6 letras e números da <b>Passphrase</b>, iguais às da TV.", frase: true, tv: menu("Developer Mode", [["Dev Mode Status", { liga: true }], ["Key Server", { aqui: true, liga: true }], ["Passphrase", { sub: "A1b2C3" }]]) },
  ],
};

/* ───────────── O que cada erro quer dizer ───────────── */
const ERROS = {
  sem_tv: ["Não achei uma TV nesse endereço", "Confira o IP na TV (Configurações › Rede) e se ela está ligada, no mesmo Wi-Fi do computador."],
  recusado: ["A TV não liberou o computador", "Quando a pergunta aparecer na TV, escolha <b>Permitir</b> (ou <b>Sim</b>). Se ela já sumiu, é só tentar de novo."],
  caiu: ["A conexão com a TV caiu", "Deixe a TV ligada e tente de novo. Se o Wi-Fi dela for fraco, aproxime do roteador."],
  sem_app: ["Não deu para baixar o app", "Confira a internet do computador e tente de novo."],
  espaco: ["A TV está sem espaço", "Apague um app que você não usa na TV e tente de novo. O Vision ocupa menos de 1 MB."],
  antiga: ["Esta TV é antiga demais para o app", "O app precisa do Android 5 ou mais novo. Um TV Box, uma Fire TV ou um Google TV ligado no HDMI resolve."],
  bloqueada: ["A TV bloqueou a instalação", "Em <b>Opções do desenvolvedor</b>, ligue <b>Instalar via USB</b> (se houver) e desligue <b>Verificar apps por USB</b>. Se a TV perguntar algo durante a instalação, escolha <b>Instalar</b>."],
  instalar: ["A TV não instalou o app", "Tente de novo. Se repetir, reinicie a TV e tente outra vez."],
  sem_resposta: ["A TV não respondeu", "Confira se ela está ligada e no mesmo Wi-Fi. Vale desligar a TV da tomada por 10 segundos e tentar de novo."],
  sem_modo_dev: ["O modo desenvolvedor não respondeu", "No app Developer Mode da TV, confira se <b>Dev Mode Status</b> está ligado. Ao ligar, a TV reinicia. Se já estava, desligue a TV da tomada por 10 segundos e tente de novo."],
  sem_chave: ["O Key Server está desligado", "No app Developer Mode da TV, ligue <b>Key Server</b> e deixe essa tela aberta. Se já estava ligado, desligue e ligue de novo."],
  frase: ["A Passphrase não confere", "São as 6 letras e números que aparecem em <b>Passphrase</b>, no app Developer Mode da TV. Já tentei com maiúsculas, minúsculas e letras parecidas, como O e 0: confira uma por uma."],
};
const INSTALAR_LG = ["A TV não instalou o app", "Tentei duas vezes. Desligue a TV da tomada por 10 segundos, ligue e tente de novo. Se repetir, copie os detalhes e mande para quem cuida do Vision."];
/* O app está na TV, mas ela não chega no Vision. */
const ACESSO = {
  internet: ["O app está na TV, mas ela está sem internet", "Confira o Wi-Fi nas configurações da TV. O Vision abre sozinho quando a internet voltar."],
  data: ["O app está na TV, mas a data dela está errada", "Acerte o dia, o mês e o ano nas configurações da TV (Geral › Hora). Com a data errada, ela recusa qualquer site."],
  certificado: ["O app está na TV, mas ela não reconheceu o site", "Confira se a data da TV está certa, nas configurações dela. Se estiver, copie os detalhes e mande para quem cuida do Vision."],
  fora: ["O app está na TV, mas o Vision não respondeu", "O site pode estar atualizando. O app tenta de novo sozinho: é só deixar a TV ligada."],
};

const NOMES = { android: "Android TV", fire: "Fire TV", lg: "LG", samsung: "Samsung", roku: "Roku", cast: "Chromecast", outra: "TV" };
const LOGOS = { android: "Android", fire: "Fire", lg: "LG", samsung: "Samsung", roku: "Roku", cast: "Cast", outra: "TV" };
const descricao = (tv) => [tv.marca && tv.marca.toLowerCase() !== (NOMES[tv.tipo] || "").toLowerCase() ? tv.marca : "", NOMES[tv.tipo], tv.modelo, tv.ano].filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).join(" · ");
const semAcao = { roku: 1, cast: 1, outra: 1 };
function situacao(tv) {
  if (semAcao[tv.tipo]) return ["nao", "Veja o que dá para fazer"];
  if (tv.tipo === "lg" || tv.tipo === "samsung") return ["", tv.tipo === "lg" && tv.antiga ? "Recebe o app do Vision" : "Pronta para abrir o Vision"];
  return tv.aberta || tv.portaSemFio ? ["", "Pronta para receber o app"] : ["falta", "Falta liberar na TV"];
}

/* ───────────── As telas ───────────── */
let passo = 0;
const TELAS = {
  lista(e) {
    if (!e.tvs.length) {
      return `<section class="centro"><div class="radar"><i></i><i></i><i></i>${I.tv}</div>
        <h1>${e.semRede ? "O computador está sem rede" : "Procurando a sua TV"}</h1>
        <p class="sub">${e.semRede ? "Conecte o computador no mesmo Wi-Fi da TV. Eu continuo procurando." : "Deixe a TV ligada, no mesmo Wi-Fi do computador. Ela aparece aqui sozinha."}</p>${ajuda()}</section>`;
    }
    return `<section><div class="topo"><div><h1>Em qual TV você quer o Vision?</h1><p class="sub">Escolha a sua TV. Eu cuido do resto.</p></div>
      <span class="busca"><i class="pulso"></i>Procurando mais TVs…</span></div>
      <div class="tvs">${e.tvs.map((tv) => { const [c, s] = situacao(tv); return `<button class="tv" data-tv="${esc(tv.ip)}"><span class="tela-marca">${LOGOS[tv.tipo]}</span><span><strong>${esc(tv.nome)}</strong><small>${esc(descricao(tv))}</small><em class="${c}">${s}</em></span></button>`; }).join("")}</div>${ajuda()}</section>`;
  },
  passos(e) {
    const g = GUIAS[e.tv.tipo === "fire" ? "fire" : "android"];
    return guia(g, e, `<div class="espera vidro"><i class="pulso"></i><span>De olho na <b>${esc(e.tv.nome)}</b>. Assim que você ligar, eu sigo sozinho.</span></div>`);
  },
  passoslg(e) {
    return guia(GUIAS.lg, e, e.tv.aberta ? `<div class="espera vidro"><i class="pulso"></i><span>O modo desenvolvedor da TV já está ligado.${passo < 3 ? " <button class='link' data-passo='3'>Ir para o último passo</button>" : ""}</span></div>` : "");
  },
  codigo(e) {
    const anuncia = !!e.tv.portaParear, pedePorta = e.erro === "sem_porta";
    return `<section class="guia"><div><h1>Digite o código que está na TV</h1>
      <p class="sub">Na TV, em <b>Opções do desenvolvedor</b>, ligue a <b>Depuração sem fio</b>, entre nela e escolha <b>Parear com código</b>. Aparecem 6 números.</p>
      <form data-form="parear"><div class="codigo">${[1, 2, 3, 4, 5, 6].map((n) => `<input inputmode="numeric" maxlength="1" autocomplete="off" aria-label="Número ${n}">`).join("")}</div>
      ${pedePorta ? `<p class="dica">Não achei a porta sozinho. No endereço que aparece embaixo do código, digite os números depois dos <b>dois-pontos</b>: <input name="porta" inputmode="numeric" maxlength="5" placeholder="41235" style="width:110px;margin-left:6px"></p>` : ""}
      <p class="erro-campo" role="alert" style="margin-top:14px;min-height:22px">${e.erro === "codigo" ? "Esse código não confere. A TV troca o código a cada vez: feche e abra “Parear com código” na TV." : ""}</p>
      <div class="botoes" style="margin-top:8px"><button class="forte">Conectar</button><button type="button" class="simples" data-vai="tentar">Voltar</button></div></form>
      ${anuncia ? `<div class="espera vidro"><i class="pulso"></i><span>A TV está mostrando o código agora.</span></div>` : ""}</div>
      ${visor('<div class="meio"><p>Código de pareamento do Wi-Fi</p><span class="num">482 913</span><p>Endereço IP e porta: 192.168.0.20:41235</p></div>')}</section>`;
  },
  escolha(e) {
    const tv = e.tv, lg = tv.tipo === "lg", velha = lg && tv.antiga;
    const quando = tv.ano ? `é de ${tv.ano}` : "é de antes de 2020";
    const sub = velha ? `Esta LG ${quando}: o navegador dela não conhece mais os certificados de segurança da internet. O app do Vision leva os certificados novos com ele.`
      : lg ? "Na LG há dois jeitos de ter o Vision." : "A Samsung só aceita apps da loja dela, então o Vision abre no navegador da TV, com o controle remoto funcionando igual.";
    const abrir = `<button class="escolha" data-vai="navegador">${lg && !velha ? '<span class="selo">Mais rápido</span>' : ""}<strong>${velha ? "Tentar abrir agora" : "Abrir agora na TV"}</strong><p>${velha ? "Se o app já estiver na TV, ele abre. Se não, tento o navegador dela, que pode recusar a página." : `A TV pergunta uma vez se permite e abre o Vision no navegador dela. ${lg ? "" : "Depois é só salvar nos favoritos da TV."}`}</p><small>Uns 10 segundos</small></button>`;
    const app = `<button class="escolha" data-vai="passos-lg">${velha ? '<span class="selo">O certo para esta TV</span>' : ""}<strong>Instalar o app</strong><p>O Vision fica junto dos outros apps da TV, com ícone. Precisa ligar o modo desenvolvedor da LG, e eu mostro cada passo.${lg && !velha && !tv.versao && !tv.ano ? " Em LG de 2019 ou antes, é o jeito que funciona." : ""}</p><small>Uns 10 minutos, uma vez só</small></button>`;
    return `<section><h1>${esc(tv.nome)}</h1><p class="sub">${sub}</p>
      <div class="escolhas">${!lg ? abrir : velha ? app + abrir : abrir + app}</div>
      ${tv.tipo === "samsung" && tv.antiga ? `<p class="dica">Esta Samsung ${quando}: se o navegador dela avisar que não conhece o certificado do site, escolha <b>Continuar</b>. Se a página não abrir, um TV Box, uma Fire TV ou um Google TV ligado no HDMI resolve.</p>` : ""}
      <div class="botoes"><button class="simples" data-vai="procurar">Escolher outra TV</button></div></section>`;
  },
  trabalhando(e) {
    const t = {
      procurando: ["Procurando a TV", "Um instante."], conectando: ["Conectando na TV", "Um instante."], pareando: ["Conferindo o código", "Deixe o código aberto na TV."],
      enviando: ["Mandando o Vision para a TV", "Deixe a TV ligada."], instalando: ["Instalando", "Se a TV perguntar algo, escolha <b>Instalar</b> ou <b>Permitir</b>."], abrindo: ["Abrindo o Vision", "Olhe para a TV."],
    }[e.etapa] || ["Só um instante", ""];
    return `<section class="centro"><div class="viagem">${I.note}<span><i></i><i></i><i></i></span>${I.tv}</div><h1>${t[0]}</h1><p class="sub">${t[1]}</p>
      <div class="barra${e.etapa === "enviando" && e.progresso ? "" : " vai"}" role="progressbar"><i style="width:${Math.round((e.progresso || 0) * 100)}%"></i></div>
      <div class="botoes"><button class="simples" data-vai="procurar">Cancelar</button></div></section>`;
  },
  aceitar(e) {
    const p = {
      lg: ["Vision", "Este dispositivo quer se conectar à TV.", "", ["Não", "Sim"]],
      samsung: ["Permitir que o dispositivo se conecte?", "Vision", "", ["Negar", "Permitir"]],
    }[e.tv.tipo] || ["Permitir a depuração USB?", `Vision@${esc(e.computador)}`, "Sempre permitir deste computador", ["Cancelar", "Permitir"]];
    const sempre = p[2] ? "Marque <b>Sempre permitir</b> e escolha <b>Permitir</b>" : `Escolha <b>${p[3][1]}</b>`;
    return `<section class="guia"><div><h1>Olhe para a TV e aceite</h1><p class="sub">Apareceu uma pergunta na tela dela. ${sempre} com o controle remoto.</p>
      <div class="espera vidro"><i class="pulso"></i><span>Esperando você aceitar. Depois eu sigo sozinho.</span></div>
      <div class="botoes"><button data-vai="tentar">Não apareceu nada</button><button class="simples" data-vai="procurar">Cancelar</button></div></div>
      ${visor(`<div class="pergunta"><div><h2>${p[0]}</h2><p>${p[1]}</p></div>${p[2] ? `<span class="caixa">${p[2]}</span>` : ""}<div class="opcoes"><span>${p[3][0]}</span><span class="aqui">${p[3][1]}</span></div></div>`)}</section>`;
  },
  pronto(e) {
    const app = e.modo === "app", lg = e.tv.tipo === "lg", curto = esc(e.site.replace(/^https?:\/\//, "")) + "/tv";
    const falta = ACESSO[e.acesso];
    const recado = (t, d, b = "") => `<div class="seguro vidro"><span><b>${t}</b>${d}</span>${b}</div>`;
    return `<section class="centro"><span class="icone-grande${falta ? " ruim" : ""}">${falta ? I.aviso : I.ok}</span><h1>${falta ? falta[0] : "Pronto! O Vision está na sua TV"}</h1>
      <p class="sub">${falta ? falta[1] : `A TV está mostrando um código. Aponte a câmera do celular para o QR code, ou abra <b>${curto}</b>, e toque em <b>Conectar</b>. ${app ? "O Vision fica na lista de apps da TV e se atualiza sozinho." : "Salve a página nos favoritos do navegador da TV para abrir de novo com um toque."}`}</p>
      <div class="botoes">${falta ? `<button class="forte" data-vai="instalar-lg">Tentar de novo</button>${copiar(e)}<button class="simples" data-vai="procurar">Escolher outra TV</button>`
        : '<button class="forte" data-vai="procurar">Colocar em outra TV</button><button data-vai="sair">Fechar</button>'}</div>
      ${lg && app ? recado("Deixe o modo desenvolvedor da TV ligado", "Se ele for desligado, a LG apaga o app. O prazo dele o Vision renova sozinho.") : ""}
      ${lg && !app ? recado("A TV mostrou um aviso de certificado ou uma tela em branco?", "O navegador dela é antigo. O app do Vision resolve isso.", '<button data-vai="passos-lg">Instalar o app</button>') : ""}
      ${e.tv.tipo === "samsung" ? recado("A TV mostrou um aviso de certificado?", "Escolha <b>Continuar</b>. Se a página não abrir, um TV Box, uma Fire TV ou um Google TV no HDMI resolve.") : ""}
      ${e.podeFechar ? recado("Desligar a depuração da TV", "O Vision continua funcionando. É mais seguro deixar desligada quando não estiver usando.", '<button data-vai="desligar">Desligar</button>') : ""}
      ${e.fechada ? recado("Depuração desligada", "A TV voltou a ficar como antes, com o Vision instalado.") : ""}</section>`;
  },
  naoda(e) {
    const site = esc(e.site.replace(/^https?:\/\//, ""));
    const t = {
      roku: ["A TV Roku não aceita apps de fora", "A Roku só instala apps da loja dela e não tem navegador. Um TV Box, uma Fire TV ou um Google TV ligado no HDMI dessa TV resolve: conecte e escolha ele aqui."],
      cast: ["Este Chromecast só recebe transmissão", "Ele é de antes do Google TV e não instala apps. Pelo computador, abra o Vision no Chrome e use <b>Transmitir guia</b>. Para ter o app na TV, use um TV Box, uma Fire TV ou um Google TV."],
    }[e.tv.tipo] || ["Esta TV não deixa instalar daqui", `Abra o <b>navegador da TV</b> e entre em <b>${site}</b>. O Vision reconhece a TV e já abre no modo dela.`];
    return `<section class="centro"><span class="icone-grande ruim">${I.aviso}</span><h1>${t[0]}</h1><p class="sub">${t[1]}</p><div class="botoes"><button class="forte" data-vai="procurar">Escolher outra TV</button></div></section>`;
  },
  erro(e) {
    const naLg = e.tv?.tipo === "lg";
    const [t, d] = naLg && e.erro === "instalar" ? INSTALAR_LG : ERROS[e.erro] || ERROS.instalar;
    const passos = naLg && /^(sem_modo_dev|sem_chave|frase|instalar|espaco)$/.test(e.erro);
    return `<section class="centro"><span class="icone-grande ruim">${I.aviso}</span><h1>${t}</h1><p class="sub">${d}</p>
      <div class="botoes"><button class="forte" data-vai="${passos ? "passos-lg" : "tentar"}">Tentar de novo</button>${copiar(e)}<button class="simples" data-vai="procurar">Escolher outra TV</button></div>
      ${e.detalhe && /^(instalar|bloqueada|espaco)$/.test(e.erro) ? `<p class="detalhe">${esc(e.detalhe)}</p>` : ""}</section>`;
  },
};

function guia(g, e, rodape) {
  passo = Math.min(passo, g.length - 1);
  const p = g[passo], ultimo = passo === g.length - 1;
  return `<section class="guia"><div><span class="passo-n">Passo ${passo + 1} de ${g.length}</span><h1>${p.t}</h1><p class="sub">${p.d}</p>${p.dica ? `<p class="dica">${typeof p.dica === "function" ? p.dica(e.tv) : p.dica}</p>` : ""}
    ${p.frase ? '<form data-form="frase" class="frase"><input name="frase" maxlength="12" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="A1b2C3" aria-label="Passphrase"><div class="botoes"><button class="forte">Instalar na TV</button><button type="button" class="simples" data-passo="' + (passo - 1) + '">Voltar</button></div></form>'
      : `<div class="botoes">${ultimo ? "" : `<button class="forte" data-passo="${passo + 1}">Fiz isso</button>`}${passo ? `<button class="${ultimo ? "" : "simples"}" data-passo="${passo - 1}">Voltar</button>` : `<button class="simples" data-vai="procurar">Escolher outra TV</button>`}<span class="pontos">${g.map((_, i) => `<i class="${i === passo ? "agora" : ""}"></i>`).join("")}</span></div>`}
    ${rodape}</div>${p.tv}</section>`;
}
const copiar = (e) => (e.detalhes ? '<button data-copiar="">Copiar detalhes</button>' : "");
const ajuda = () => `<details class="vidro" ${ajudaAberta ? "open" : ""} style="text-align:left;width:100%;max-width:640px"><summary>Minha TV não apareceu</summary><ul>
  <li>A TV e o computador precisam estar no <b>mesmo Wi-Fi</b>. Rede de visitantes não serve.</li><li>Se usa <b>VPN</b> no computador, desligue durante a instalação.</li><li>Se o Windows perguntar se permite o acesso à rede, toque em <b>Permitir</b>.</li></ul>
  <form data-form="endereco"><input name="ip" placeholder="IP da TV: 192.168.0.20" inputmode="decimal" autocomplete="off" aria-label="IP da TV" value="${esc(ipDigitado)}"><button>Usar este IP</button><span class="erro-campo" role="alert"></span></form></details>`;
let ajudaAberta = false, ipDigitado = "";

/* ───────────── Desenhar só o que mudou ───────────── */
const ETAPAS = ["Escolher a TV", "Liberar", "Instalar"];
const NA_TRILHA = { lista: 0, naoda: 0, passos: 1, codigo: 1, escolha: 1, passoslg: 1, aceitar: 1, trabalhando: 2, erro: 2, pronto: 3 };
let ultimo = "", faseAntes = "", tvAntes = "", estado = null;
function desenhar(e, forcar) {
  const antes = estado;
  estado = e;
  const quem = e.tv ? e.tv.ip : "";
  if (e.fase !== faseAntes && !(e.fase === "passos" && tvAntes === quem && passo > 0)) passo = e.fase === "passoslg" && e.tv?.aberta ? 3 : 0;
  // Só o progresso andou: mexe na barra, sem redesenhar.
  if (!forcar && antes && e.fase === "trabalhando" && faseAntes === "trabalhando" && antes.etapa === e.etapa && !!antes.progresso === !!e.progresso) {
    const b = tela.querySelector(".barra i");
    if (b) b.style.width = Math.round((e.progresso || 0) * 100) + "%";
    return;
  }
  const html = TELAS[e.fase](e);
  if (html === ultimo && !forcar) return;
  const mesma = e.fase === faseAntes && !forcar;
  const foco = mesma && document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  const campo = foco && tela.contains(foco) ? { seletor: foco.dataset?.tv ? `[data-tv="${CSS.escape(foco.dataset.tv)}"]` : foco.dataset?.vai ? `[data-vai="${foco.dataset.vai}"]` : foco.name ? `[name="${foco.name}"]` : "", valor: foco.value } : null;
  // Enquanto a pessoa digita o código ou a Passphrase, a tela não muda debaixo dela.
  const digitando = mesma && /^(codigo|passoslg)$/.test(e.fase) && antes.erro === e.erro && [...tela.querySelectorAll("input")].some((i) => i.value || i === document.activeElement);
  if (digitando) return;
  tela.classList.toggle("quieto", mesma);
  ultimo = html;
  tela.innerHTML = html;
  faseAntes = e.fase;
  tvAntes = quem;
  if (campo?.seletor) { const c = tela.querySelector(campo.seletor); if (c) { if ("value" in c && campo.valor) c.value = campo.valor; c.focus({ preventScroll: true }); } }
  else if (!mesma) (tela.querySelector("form:not(details form) input") || tela.querySelector("button.forte"))?.focus({ preventScroll: true });
  const n = NA_TRILHA[e.fase];
  trilha.innerHTML = ETAPAS.map((t, i) => `<li class="${i < n ? "feita" : i === n ? "agora" : ""}"${i === n ? ' aria-current="step"' : ""}><b>${i < n ? "✓" : i + 1}</b><span>${t}</span></li>`).join("");
}

/* ───────────── O que a pessoa faz ───────────── */
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b) return;
  if (b.dataset.tv) { void pedir("/escolher", { ip: b.dataset.tv }); return; }
  if (b.dataset.passo) { passo = +b.dataset.passo; desenhar(estado, true); return; }
  if ("copiar" in b.dataset) { void copiarDetalhes(b); return; }
  if (!b.dataset.vai) return;
  if (b.dataset.vai === "sair") { void pedir("/sair").then(fechar); return; }
  b.disabled = true;
  void pedir("/" + b.dataset.vai).then(() => { b.disabled = false; });
});
/** O que aconteceu com a TV, para mandar a quem cuida do Vision (motor/registro.go: sem nenhuma senha). */
async function copiarDetalhes(b) {
  const texto = estado?.detalhes || "";
  try { await navigator.clipboard.writeText(texto); b.textContent = "Copiado"; } catch {
    const c = document.createElement("textarea");
    c.className = "detalhe";
    c.readOnly = true;
    c.value = texto;
    b.closest("section").append(c);
    c.select();
  }
}
function fechar() {
  window.close();
  fonte.close();
  tela.innerHTML = '<section class="centro"><h1>Pode fechar esta janela</h1><p class="sub">Bom filme!</p></section>';
}
document.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target, erro = f.querySelector(".erro-campo");
  if (f.dataset.form === "endereco") { ipDigitado = f.ip.value; const r = await pedir("/endereco", { ip: f.ip.value }); if (r && erro) erro.textContent = "Use o IP da TV na sua rede, como 192.168.0.20."; }
  if (f.dataset.form === "frase" && f.frase.value.trim()) void pedir("/instalar-lg", { frase: f.frase.value });
  if (f.dataset.form === "parear") {
    const codigo = [...f.querySelectorAll(".codigo input")].map((i) => i.value).join("");
    if (!/^\d{6}$/.test(codigo)) { erro.textContent = "O código tem 6 números."; return; }
    void pedir("/parear", { codigo, porta: Number(f.porta?.value) || 0 });
  }
});
document.addEventListener("toggle", (ev) => { if (ev.target.tagName === "DETAILS") { ajudaAberta = ev.target.open; ultimo = ""; } }, true);
// O código pula de caixa sozinho, aceita colar e envia no sexto número.
document.addEventListener("input", (ev) => {
  const i = ev.target.closest(".codigo input");
  if (!i) return;
  i.value = i.value.replace(/\D/g, "");
  if (!i.value) return;
  if (i.nextElementSibling) i.nextElementSibling.focus();
  else if (!i.form.porta || i.form.porta.value) i.form.requestSubmit();
  else i.form.porta.focus();
});
document.addEventListener("keydown", (ev) => {
  const i = ev.target.closest?.(".codigo input");
  if (i && ev.key === "Backspace" && !i.value && i.previousElementSibling) { i.previousElementSibling.value = ""; i.previousElementSibling.focus(); ev.preventDefault(); }
});
document.addEventListener("paste", (ev) => {
  const i = ev.target.closest?.(".codigo input");
  const n = i && ev.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
  if (!n) return;
  ev.preventDefault();
  const l = [...i.parentElement.children];
  [...n].forEach((c, k) => { l[k].value = c; });
  if (n.length === 6) i.form.requestSubmit(); else l[n.length].focus();
});

const fonte = new EventSource("/estado?t=" + encodeURIComponent(SENHA));
fonte.onmessage = (ev) => desenhar(JSON.parse(ev.data));
fonte.onerror = () => {
  if (fonte.readyState === EventSource.CLOSED) tela.innerHTML = '<section class="centro"><h1>O instalador foi fechado</h1><p class="sub">Abra o programa de novo para continuar.</p></section>';
};
