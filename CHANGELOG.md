# Changelog

Todas as mudanças relevantes do Vision ficam registradas aqui.
O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o
projeto usa [Versionamento Semântico](https://semver.org/lang/pt-BR/).

Cada push na `main` gera uma versão nova: o workflow **Release** cria a seção
automaticamente com os commits desde a última tag (e com o que estiver escrito
em `Unreleased`).

## [Unreleased]

## [0.41.0] - 2026-12-26

### Novidades

- **tv:** Países na TV ao vivo, e canais que só passam no YouTube tocam no Vision (fcb1513)
- **tv:** lista de canais de mais de 170 países, lida direto do Famelack (42990b6)

### Correções

- **tv:** a aba Jogos mostrava todos os canais embaixo da lista de jogos (2bd89cd)

## [0.40.0] - 2026-12-26

### Novidades

- **tv:** o trailer toca dentro do Vision também nas LG de 2018 e, onde não toca, passam cenas do filme (e9862d4)

## [0.39.0] - 2026-12-26

### Novidades

- **trailer:** o trailer toca dentro do Vision: sozinho na TV e no tablet, e pelo botão no celular e no computador (8fdaad2)
- **tv:** transições novas, com uma tela passando pela outra e o cartão virando a página do filme (e094d78)
- **busca:** a busca entende pedidos como "comédias dos anos 90" e oferece frases, pessoas e ideias (9f84e48)

### Correções

- **tv:** o ícone da porta de entrada do app da LG tem os cantos arredondados, e o instalador atualiza os apps com a marca nova (13d1b92)
- **tv:** os enfeites do Ano-Novo não derrubam mais o app no Google TV (2b3959c)
- **admin:** numa instalação nova, a página de administração não fica mais em branco até a primeira sincronização dos add-ons (4d7d5d4)
- **tv:** a TV ao vivo não disputa mais o controle com um filme aberto por cima, e as LG de 2014 a 2016 ficam no modo leve (def8672)

### Outras mudanças

- **tv:** o passeio pelas TVs confere o trailer, as ideias da busca e as pessoas (d0a6153)
- busca por pedidos, trailer e transições no README e na arquitetura (2e85073)

## [0.38.1] - 2026-12-25

### Correções

- **ficha:** no tablet, a sinopse não encosta mais nos botões (6624180)
- **busca:** no celular, o alto da busca tem o mesmo fundo da página e o nome comprido não sai do cartão (3857d99)
- **tv:** a neve não passa mais por cima do código de entrar (fd736f4)
- **tv:** a marca da abertura é uma imagem pronta, mais leve para a TV (5b5d9e1)

### Outras mudanças

- **instalador:** a conferência da página não falha mais por corrida entre o curl e o grep (2380f35)
- **tv:** o emulador que morre no meio do teste conta como falha (cc38a56)

## [0.38.0] - 2026-12-25

### Novidades

- cada gênero mostra um filme conhecido que o representa, na TV, no celular e no notebook (226c102)
- festão e vila de Natal também no celular e no notebook (b50b205)
- **tv:** Natal com festão, neve nos cartões, trenó e vila, sem pesar (507fbbe)
- **tv:** enfeites das épocas também no app da TV, com a mesma regra de datas do site (d5f7abb)
- **marca:** marca nova, abstrata, com animação, no site, na TV e nos aplicativos (34cd275)

### Correções

- **tv:** a logo da escolha de perfil não fica mais espremida (0a70412)
- **tv:** a seta anda certo no Início e na busca, menu e cartões maiores, elenco sem vazio embaixo (edfd2f7)

### Outras mudanças

- **tv:** na ponta da fileira, o teste vai antes até o primeiro cartão (1ebdd38)

## [0.37.0] - 2026-12-25

### Novidades

- passar o filme do celular para a TV com um toque, e o celular vira o controle (7333ae0)

### Correções

- **tv:** o 10 do Top 10 cabe no cartão (8fd8e03)
- **tv:** o 10 do Top 10 aparece inteiro na TV (44bb234)

### Outras mudanças

- **torrent:** o teste de quem segue o espectador aguenta uma máquina ocupada (7a3902a)
- **tv:** trocar de tela no app da TV ficou de duas a três vezes mais rápido (2327e81)

## [0.36.0] - 2026-12-25

### Novidades

- **tv:** prévia com a imagem do filme ao avançar e voltar, como na Netflix (72de98c)
- **telegram:** da segunda vez o filme toca do Telegram, dublado ou no idioma original (046b06f)

### Correções

- **tv:** foco sempre à vista, e volume, brilho e listas funcionando nas TVs antigas (91a55fa)
- **player:** se a fonte ou o servidor cai, o filme volta sozinho do mesmo ponto (0ae15de)
- **player:** filme convertido volta com som na hora e com a legenda no ponto certo (b9b441b)
- **torrent:** um filme tocando usa uns 160 MB de memória, em vez de até 1 GB (4335043)

### Outras mudanças

- **tv:** a caixinha com a imagem do filme entra no teste das TVs da LG (3c0ca97)

## [0.35.0] - 2026-12-25

### Novidades

- **lg:** o trailer abre no app do YouTube da TV nas LG de 2014 a 2019 (548f276)
- **instalador:** instala nas LG antigas e explica quando algo não dá certo (3934580)
- **tv:** a legenda é desenhada pelo Vision, igual em toda TV (e09732b)
- **lg:** o app abre o Vision nas LG de 2014 a 2019 (8e1004a)

### Correções

- **tv:** o trailer não abre mais numa tela preta em TV antiga (80baf14)
- **tv:** as proporções 16:9 e 4:3 do vídeo valem nas TVs até 2021 (37a5e68)
- **lg:** logo, capa e foto do elenco sem deformar nas LG de 2014 e 2015 (d7ada21)
- **catalogo:** nota com uma casa decimal em todas as telas (3f12cf3)
- **painel:** TVs aparecem com o nome certo, de qualquer marca (ed6e063)
- **assinatura:** planos e Pix legíveis na TV, com o QR Code inteiro (6fb79fc)
- **tv:** "Não sabe o que ver?" não fecha mais o app nas TVs de antes de 2022 (829b5f4)

### Outras mudanças

- **tv:** as fotos do teste da LG saem no registro da execução (372938e)

## [0.34.0] - 2026-12-24

### Novidades

- **streaming:** nenhum filme passa pelo disco do servidor (30dcb1d)

### Correções

- **busca:** barra alinhada com os resultados e fileiras sem seta sobrando (4dce8d4)

## [0.33.1] - 2026-12-24

### Correções

- **release:** o site é publicado antes da API, para a atualização trocar os dois (e9fc252)

## [0.33.0] - 2026-12-24

### Novidades

- **busca:** topo sem transparência, gêneros com imagem e histórico que apaga um a um (ee42c79)

### Correções

- **tv:** o instalador da LG para de derrubar a instalação no meio (88a56da)

## [0.32.0] - 2026-12-23

- Prévia da barra de tempo bem mais rápida: abre antes de você chegar na barra, vai direto aos quadros que carregam mais depressa (gastando menos internet), mostra na hora o quadro mais próximo e guarda os que já apareceram.
- A barra de tempo e a prévia não somem mais no meio do arraste quando você segura por mais de 3 segundos.
- Nomes em português em todas as telas: cartões, busca, Minha lista, Continuar assistindo e player mostram o mesmo nome da ficha, e o player também usa o nome do episódio em português.
- Busca no celular: a barra fica fixa no alto, sem o botão Voltar e sem o título "Buscar".
- Player: ao avançar ou voltar 10 segundos, o número dentro do círculo não sai mais do lugar no iPhone.
- Pôr na Minha lista ou marcar como visto não recarrega mais a ficha inteira.
- TV: a sinopse não encosta mais na fileira de baixo, o menu aberto não deixa passar o texto de trás, o "Surpreenda-me" já para com o Assistir escolhido, os avisos ficaram num tamanho legível, e o foco continua no botão Minha lista depois de apertá-lo.

### Novidades

- **player:** prévia da barra mais rápida, nomes em português em todas as telas e revisão da TV (b13878e)

### Correções

- **player:** a prévia abre antes mesmo no começo do filme e não some no meio do arraste (5a18971)

## [0.31.0] - 2026-12-23

- Busca: o título é achado pelo nome em português ou em inglês ("fome de poder" ou "the founder"), até com erro de digitação, e aparece com o nome em português. O que não tem a ver com o que foi digitado saiu dos resultados, e o mesmo título não aparece mais repetido.
- Logos de título estragados (letras brancas num retângulo branco) dão lugar ao nome escrito, e os pretos ficam brancos para se ler no fundo escuro. O player mostra o nome em português.
- Escolha um perfil: sem a linha fina em volta do botão; avatares do mesmo tamanho, nomes alinhados, o lápis ao lado do nome, e a lista rola quando há muitos perfis.

### Novidades

- **busca:** acha o título em português ou inglês; logos estragados e tela de perfis (c9dd5a7)

## [0.30.0] - 2026-12-23

- Cobrança por Pix pelo Mercado Pago: a pessoa escolhe o plano, paga pelo QR Code ou copia e cola e o acesso libera sozinho em segundos, no celular, no computador e na TV. Fica desligada até o Access Token ser salvo no painel, em **Pagamentos**.
- Ajustes › Assinatura: quantos dias faltam, renovar nos últimos 2 dias, trocar de plano e ver os pagamentos.
- Painel do administrador: **Pagamentos** (calendário do que entrou, do que vai vencer e de quem não pagou, e a configuração do Mercado Pago), **Planos**, e a assinatura de cada pessoa na ficha dela. Dá para escolher os dias de teste grátis.

### Novidades

- **cobranca:** assinatura por Pix pelo Mercado Pago, com planos, teste grátis e painel (a25b9a8)

## [0.29.3] - 2026-12-23

- Suspender ou apagar uma conta, desconectar os aparelhos ou trocar a senha tira a pessoa na hora, até no meio do filme. Antes, quem já estava dentro continuava assistindo por até uma hora.
- Documentação da API: as rotas que confirmam a TV, conferem o PIN e testam a notificação aparecem como "usuário logado", e as da verificação em duas etapas, como "super admin". Elas sempre exigiram isso; a página dizia "público".

### Correções

- **contas:** suspender, apagar ou desconectar tira a pessoa na hora (7ecb34c)

## [0.29.2] - 2026-12-23

- Player: quando a fonte aceita a conexão e não manda nada, o Vision troca para a próxima em cerca de 25 segundos. Antes eram mais de um minuto e meio em "Preparando o vídeo…".
- Painel do administrador: abrir os gráficos não segura mais as telas nem o ponto salvo de quem está assistindo.
- Legendas: um complemento lento não segura mais as legendas que os outros já entregaram.
- Conta: ela não sai mais sozinha quando o servidor reinicia, quando há duas abas abertas ou quando a senha atual é digitada errada na troca de senha. Os avisos de erro que apareciam em inglês estão em português.
- TV: o Voltar de um gênero, de um streaming ou de um catálogo cai no mesmo cartão de onde a pessoa saiu, e não mais no alto da tela.
- TV: a busca mostra as cinco colunas inteiras, sem cortar a capa da direita, e abrir um gênero deixa o foco nele.

### Correções

- **tv:** o Voltar cai no mesmo cartão, a busca cabe na tela e fonte muda não prende mais o player (15dd941)
- **app:** a conta não sai mais sozinha quando o servidor reinicia ou há duas abas (92235f4)

### Outras mudanças

- **backend:** o painel e as gravações não seguram mais as telas de quem assiste (1b32a19)

## [0.29.1] - 2026-12-23

- Celular deitado: todas as telas foram refeitas para a tela larga e baixa. O menu vai para a lateral, o botão de voltar divide a linha com o título e nada fica por baixo do entalhe do iPhone.
- TV ao vivo com o celular deitado: o canal ocupa a tela toda e continua tocando ao virar. O botão "Canais" abre a lista por cima do vídeo.
- Ficha, Início, sorteio, filtros e guia de programação cabem na tela com o celular deitado, com o Assistir sempre à vista.

### Correções

- **celular:** todas as telas funcionam com o celular deitado, com o ao vivo na tela toda (fc0e49a)

### Outras mudanças

- **streaming:** a referência adulterada é sempre adulterada de verdade (b525d02)
- **changelog:** linhas do celular deitado na versão certa (9833b91)

## [0.29.0] - 2026-12-23

- Busca: os filmes e séries aparecem a cada letra, já na primeira, no celular, no tablet, no computador e na TV. No celular, antes era preciso apertar Enter.
- Busca inteligente: entende erro de digitação ("segrdeo da sera"), falta de acento, palavras juntas ou fora de ordem, o ano, o nome do ator e pedidos como "série vento sul". O que mais combina vem primeiro, e a tela diz quando corrigiu o que foi escrito.
- Comentários: escrever não trava mais. Cada letra custava ao aparelho refazer a página inteira, em qualquer campo do Vision, e os enfeites da época agora esperam enquanto você digita.
- Comentários: o que você publica aparece na hora. Dá para comentar de novo em seguida, e se a internet falhar o texto fica ali, com "Tentar de novo".
- No celular e no tablet, a tela não aproxima nem afasta mais com dois dedos, e tocar no campo de comentar não dá zoom no iPhone.

### Novidades

- **busca:** filmes a cada letra e busca que entende erros; comentar sem travar; sem zoom de dois dedos (9908a34)

## [0.28.1] - 2026-12-23

- Janela flutuante (o quadradinho com o filme): continua tocando depois de sair do player, enquanto você navega pelo Vision. Antes o vídeo congelava ao sair.
- A janela flutuante agora tem botão também no celular e no tablet, no alto do player. Com ela aberta, dá para ir para outro aplicativo e o filme segue.
- No fim do episódio, o próximo entra na mesma janela flutuante. Se a fonte falhar, outra entra no lugar.
- "Voltar para a aba" na janela abre o player do mesmo ponto; fechar no X para o vídeo e deixa você na tela em que estava. Abrir outro título, um canal ou sair da conta fecha a janela.
- Nome, capa e botões do vídeo (pausar, voltar, avançar, próximo) na tela de bloqueio e na notificação do aparelho.
- No player, título comprido não passa mais por baixo dos botões do alto.

### Correções

- **player:** janela flutuante continua ao sair, também no celular e no tablet (61163b2)

## [0.28.0] - 2026-12-23

- Vision na TV pelo notebook: em `vision.tekvosoft.com/instalar` você baixa um programa (Windows, Mac ou Linux) que acha as TVs no seu Wi-Fi e coloca o Vision na que você escolher. Se faltar liberar algo na TV, ele mostra cada passo com desenho e segue sozinho quando você liga.
- App do Vision para Android TV, Google TV, Fire TV e TV Box (Android 5 ou mais novo): fica junto dos outros apps da TV, usa as teclas do controle e abre sempre na última versão, sem reinstalar.
- TV LG: o Vision abre na hora no navegador da TV, ou vira um app dela pelo modo desenvolvedor (o programa guia). TV Samsung: abre no navegador da TV.
- Com vídeo tocando, a TV não apaga a tela; parado, o protetor de tela volta ao normal.
- TV antiga ou fraca: as telas trocam sem animação, a lista de canais aparece por cima do vídeo e as capas carregam até em Android de antes do 7.1, que não conhece os certificados de hoje.
- Na TV, o cartão que sai pela esquerda não passa mais por baixo dos ícones do menu.
- Filmes e séries abrem na primeira fonte que funciona no Android e em TVs: a capa padrão do vídeo falhava ao carregar e o Vision entendia que o filme tinha falhado, descartando uma fonte boa atrás da outra (até 12 segundos) e deixando "Falha ao reproduzir" na tela com o filme já tocando.
- A busca de fontes não termina mais com um link que não toca aqui (página externa, usenet, torrent com o motor desligado): espera o add-on que tem o vídeo de verdade, como o FenixFlix. Aparecem menos títulos com "Nenhuma versão toca".
- Um erro passageiro do vídeo, que se resolve sozinho, não troca mais de fonte (TV, celular e computador). Uma fonte que quebra sem parar passa a vez.
- Ao tentar a mesma fonte pelo servidor, o filme continua do ponto salvo (antes podia voltar ao começo), e um vídeo que travava no meio por queda da conexão retoma sozinho.

### Novidades

- **tv:** app para Android TV e instalador do notebook que acha a TV (c5949de)

### Correções

- **streams:** só uma fonte que toca encerra a espera pelos add-ons (a08e235)
- **player:** capa que falha no Android não é mais tomada por erro do filme (2142b66)
- **player:** fonte que quebra sem parar passa a vez; retomada não conta como tocada (4f6a12e)
- **player:** erro passageiro do vídeo não descarta mais uma fonte boa (25a80cf)
- **tv:** lista de canais aparece por cima do vídeo nas TVs antigas (c9244fa)
- **tv:** capas e site abrem em Android de antes do 7.1, que não conhece a Let's Encrypt (7f890ea)
- **tv:** fileira não passa mais por baixo do menu e fontes repetidas ganham número (22a11b9)

### Outras mudanças

- CHANGELOG das fontes (715e68a)
- **tv:** conta as fontes de que o player desistiu (5f8cf0d)
- **tv:** registra por que um vídeo não abriu (1ed465f)
- **tv:** motivo de o app sair da frente (4f0a7f2)
- CHANGELOG das TVs antigas (ec54880)
- **tv:** abre a janela do instalador no Windows e no Mac e limita o tempo do emulador (daf8a61)
- **tv:** ficha e canal ao vivo no emulador (d13897d)
- **tv:** Vision na TV no README e no CHANGELOG (0a92289)

## [0.27.1] - 2026-12-22

- Rolagem mais leve no celular, no tablet e no computador: o fundo com profundidade é pintado uma vez só (antes era refeito a cada movimento) e a neve, as luzinhas e os enfeites esperam a página parar. O visual continua o mesmo.
- O menu de baixo aparece assim que o app abre, antes de o resto carregar. A barra de gêneros de Filmes, Séries e Anime entra logo que você troca de aba.
- As fileiras longe da tela só são montadas quando você chega perto delas, e a página não muda mais de tamanho enquanto rola.
- A roda do mouse em cima dos filtros ou dos episódios não prende mais a página no meio da rolagem.
- App instalado com internet lenta: abre a versão guardada em menos de um segundo (antes esperava até 4 s) e abre também com o servidor reiniciando.
- Ajustes e Preferências no celular: o vidro ficou igual, mas não pesa mais na rolagem.

### Outras mudanças

- **web:** nginx comprime mais o JS e o CSS da primeira visita (d401059)
- rolagem leve em todas as telas e menu de baixo na hora (300a298)

## [0.27.0] - 2026-12-22

- Entrar na TV sem digitar a senha: ela mostra um código (e um QR code); no celular, é só apontar a câmera ou abrir `vision.tekvosoft.com/tv` e tocar em Conectar. Fica também em Ajustes › Conectar uma TV.

### Novidades

- **tv:** entrar na TV pelo celular, com código e QR code (1c17170)

## [0.26.0] - 2026-12-22

- Vision na TV: abrindo `vision.tekvosoft.com` numa Smart TV (LG, Samsung, Android TV, Google TV, Fire TV ou TV Box), aparece um app feito para a TV e para o controle remoto: Início com destaque e fileiras, Filmes, Séries, Anime, TV ao vivo, Busca com teclado na tela, Minha lista e Ajustes.
- Na TV, tudo funciona com as setas, OK e Voltar: segurar OK abre as opções do título, ▲▼ trocam de canal, os números sintonizam o canal e as teclas de play e pausa do controle funcionam.
- Player da TV com botões grandes: continuar, próximo episódio, áudio, legendas, trocar a fonte e ajustes numa gaveta ao lado.
- Funciona também nas TVs antigas (LG e Samsung a partir de 2016), que recebem uma versão própria do app.
- A TV se atualiza sozinha ao abrir.

### Novidades

- **tv:** app para Smart TV com controle remoto, inclusive TVs antigas (57cb2f6)

## [0.25.0] - 2026-12-22

- Configurações com cara nova: botões e cartões de vidro, transparentes, com luz na borda e manchas de cor atrás. Vale para Ajustes, Preferências, Add-ons, Administração, Perfis e o painel do super admin.
- Preferências refeita: seções ao lado, cada toque é salvo sozinho, idiomas de legenda por toque (na ordem que você quiser) e uma prévia de como a legenda fica.
- As perguntas ("Remover?", "Excluir a conta?") abrem numa janela do próprio Vision, no lugar da caixa do navegador.

### Novidades

- **configurações:** botões de vidro e Preferências refeita, que salva sozinha (c56aab5)

## [0.24.0] - 2026-12-22

- FenixFlix ligado para todos: filmes, séries e animes dublados, sem torrent. Quem o tinha desligado (ou não tinha) recebe ligado uma única vez, na atualização; dá para desligar no painel.

### Novidades

- FenixFlix ligado para todos (dublados sem torrent) (f37b676)

## [0.23.1] - 2026-12-22

- Fileiras que nunca apareciam (TMDB, Iracemaflix): o add-on levava de 16 a 28 s, o Vision desistia aos 15 s e jogava a resposta fora, para sempre. Agora ela termina em segundo plano (até 45 s, `VISION_ADDON_SLOW_TIMEOUT`) e fica no cache.
- Catálogos que vêm com todos os episódios junto (até 10 MB para 20 séries) são guardados enxutos.
- Fontes: os add-ons rápidos, ou que já estão no cache, não ficam mais de fora quando o melhor responde primeiro.
- TV ao vivo: um canal cujo add-on demora a listar as fontes começa pela fonte do mesmo canal em outro add-on.
- Descobrir: a Próxima página funciona também nos catálogos com páginas de menos de 100 itens (Cinemeta, TMDB, Kitsu).
- FenixFlix: novo endereço (o antigo saiu do ar). Continua desligado para quem o tinha desligado: ative de novo no painel.
- Anime Catalogs: voltou a trazer catálogos (sem configuração ele passou a vir vazio).

### Correções

- fileiras e fontes que demoravam ou nunca apareciam (6b440f1)

## [0.23.0] - 2026-12-22

- O vídeo não volta mais para o começo sozinho: acontecia quando o login se renovava (a cada hora), desde a 0.20.0.
- Séries: depois de 3 episódios seguidos sem ninguém mexer (e pelo menos 1h30), o player pergunta "Ainda está assistindo?" antes de continuar.
- Timer para dormir: continua contando quando muda o episódio, a qualidade ou o idioma.

### Novidades

- "Ainda está assistindo?" depois de alguns episódios seguidos sem ninguém mexer (d3f9f47)

### Correções

- o timer para dormir continua valendo no próximo episódio e ao trocar de fonte (5ab138f)
- o vídeo não volta mais para o começo quando o login se renova (728480c)

## [0.22.1] - 2026-12-22

- Séries: o botão Próximo e a reprodução automática seguem por todos os episódios (paravam no segundo), sem sair da tela cheia e sem oferecer o que ainda não estreou.

### Correções

- o Próximo das séries continua em todos os episódios, sem sair da tela cheia (80fe24b)

### Outras mudanças

- nota do Próximo no CHANGELOG (c69fc98)

## [0.22.0] - 2026-12-22

- Avisos no celular: toque no sino de um jogo e receba a notificação minutos antes; o toque nela abre o canal. No iPhone, é preciso instalar o Vision na Tela de Início.
- Enfeites para 22 datas comemorativas, cada uma na sua época.
- Fundo com profundidade em todas as telas.
- O filme abre no idioma escolhido, também nos arquivos com mais de um áudio; um idioma avulso vale só para aquele filme.
- Início e fichas mais rápidos: um add-on lento não segura mais os outros, e os catálogos sobrevivem à atualização do servidor.

### Novidades

- enfeites para 22 datas comemorativas, redesenhados (4d12b4f)
- fundo com profundidade em todas as telas (céu, estrelas, luz e colinas) (b608cfd)
- aviso no celular minutos antes do jogo, e o toque abre o canal (6fd5cad)

### Correções

- mais de duas pessoas ao mesmo tempo podem ver filmes dual no idioma escolhido (070cfd6)
- desligar os avisos num perfil não desliga os dos outros que usam o mesmo celular (bff8e1c)
- a TV ao vivo volta a esperar todos os canais; só o Início e as seções respondem antes (017d3fe)
- o próximo episódio segue no idioma que está tocando, e o avulso fica só no perfil que escolheu (1e14e33)
- ícones dos streamings inteiros no celular e sem setas por cima no toque (91a6e40)
- o idioma avulso escolhido num filme volta quando a pessoa abre ele de novo (facfb0e)
- o player confere o áudio do arquivo sempre, mesmo quando o vídeo para no começo (a5efcfb)
- o áudio do filme toca no idioma escolhido (10100ec)

### Outras mudanças

- o cache dos catálogos vai para o disco aos poucos, sem dobrar a memória (1994dc4)
- o destaque do Início não espera mais o TMDB quando ele demora (77c7bd8)
- avisos de jogos, datas comemorativas e telas rápidas (7cd37a2)
- um add-on lento não segura mais o Início nem a ficha, e os catálogos sobrevivem à atualização (f9c3b2a)

## [0.21.0] - 2026-12-22

### Novidades

- aba de atualizações no super admin, limpeza do Docker a cada troca e marca mais viva (d5b6e2b)

## [0.20.0] - 2026-12-22

### Novidades

- idioma certo, janela flutuante que continua, busca por gênero, nova marca e TV mais rápida (819c83a)

## [0.19.0] - 2026-12-22

### Novidades

- tv na barra do celular, sugestões no player, nova logo e app mais leve (ea5344e)

## [0.18.0] - 2026-12-21

### Novidades

- ficha nova no computador, comentários, streamings no Início e mais (101bf8b)

### Outras mudanças

- API.md com as rotas de comentários e de streamings (316c608)

## [0.17.0] - 2026-12-21

### Novidades

- ajustes do player novos, clima de todas as festas e play mais rápido (f65649e)

## [0.16.0] - 2026-12-21

### Novidades

- player com prévia na barra, layout novo e clima de Natal (88fb1e7)
- vídeo começa mais rápido com o torrent aquecido ao listar as fontes (e3da05d)

## [0.15.0] - 2026-12-21

### Novidades

- TV ao vivo, onboarding e sugestões no layout do Ovion (61da95d)

## [0.14.1] - 2026-12-21

### Correções

- partes do Telegram como vídeos que tocam e envio mais leve na VM (8a1c70f)

## [0.14.0] - 2026-12-20

### Novidades

- vídeo grande vai em partes para o Telegram e o envio pesa pouco no servidor (55dd0f8)

## [0.13.0] - 2026-12-20

### Novidades

- vídeo maior que o limite do Telegram é comprimido para caber (6972975)

### Correções

- arquivo do Telegram mais curto que o original nunca vai para o canal (65e7eba)

## [0.12.0] - 2026-12-19

### Novidades

- Telegram guarda aos 20 s de filme e o envio não pausa mais (1b22745)

### Correções

- Telegram não espera mais ninguém parar de assistir (c7d9431)

## [0.11.0] - 2026-12-19

### Novidades

- Telegram guarda o título assim que alguém dá play (e353153)

## [0.10.0] - 2026-12-19

- Engrenagem do player igual à do Ovion, com abas: Qualidade (trocar entre 4K, Full HD e HD continuando do mesmo ponto, e nitidez), Áudio (dublado ou legendado e as faixas de áudio do arquivo), Legendas (idioma por extenso, sincronia, tamanho, cor, fundo e posição), Velocidade, Imagem (proporção, cores e brilho), Reprodução (nivelar volume, realçar vozes e próximo episódio sozinho) e Avançar e voltar (5 s a 1 min). No computador abre em duas colunas; no celular, uma folha com voltar entre as abas.
- Som e imagem melhores no próprio aparelho, sem pesar o servidor: compressor que sobe diálogos baixos e segura explosões, equalizador que destaca as vozes, realce de nitidez e cores vivas ou de cinema. Os ajustes ficam guardados no aparelho.
- A legenda sobe quando a barra de controles aparece, em vez de ficar atrás dela.

### Novidades

- engrenagem do player com as abas do Ovion e som/imagem melhores (b9031c8)

## [0.9.0] - 2026-12-19

- Cliente não vê mais add-ons, sites nem nomes de arquivo: a ficha mostra só "Assistir", a versão (Dublado ou Legendado) e a qualidade ("Full HD · Dublado · 3,5 GB"). O servidor esconde a origem (chave apelidada e fonte lacrada com AES-GCM) e só o super admin vê as fontes como antes.
- Dublado ou legendado: o servidor separa as fontes pelo áudio (dublado, nacional, PT-BR, dual áudio de add-on brasileiro) e o cliente escolhe a versão na ficha; a escolha fica salva nas configurações. No legendado, a legenda em português liga sozinha.
- Player: avançar e voltar no toque sem a faixa branca atrás.
- Erros tratados com mensagem clara: sem internet (aviso no topo e o vídeo continua sozinho quando a conexão volta), Wi-Fi lento (aviso com "Trocar para HD"), servidor reiniciando e prazo estourado (o app tenta de novo sozinho), fonte que não responde (troca sozinho).
- Celular: botão de voltar no alto de todas as telas e fixo na ficha do filme.
- TV ao vivo com categorias (Canais abertos, Esportes, Notícias, Filmes, Séries, Infantil, Documentários, Variedades, Música, Religiosos) e a programação de cada canal: o que passa agora com o progresso, o que vem a seguir e um guia por horário com a linha do "agora", como no Ovion. Os dados vêm do mesmo guia do Ovion (`VISION_EPG_URL`, padrão `https://canais-saimo.pages.dev/`; `off` desliga), atualizado a cada 2 horas.

### Novidades

- cliente sem add-ons, dublado/legendado, erros tratados e TV com programação (13b024f)

## [0.8.0] - 2026-12-19

- Atualização pelos pacotes do GitHub: o painel compara a versão que está rodando com a maior publicada em `ghcr.io/dhqdev/vision-api` (mostra o texto da novidade) e, com o novo serviço `updater` da stack, o botão "Atualizar agora" baixa as imagens e reinicia o web e a API. Com `VISION_AUTO_UPDATE=true` (padrão) faz isso sozinho a cada versão nova; dá para desligar no painel.
- Telegram configurado pelo painel: token do bot, id do canal, api_id e api_hash são preenchidos na aba Telegram, conferidos com o Telegram (o bot existe, vê o canal e é administrador com permissão de publicar e apagar) e conectados na hora, sem reiniciar. Os segredos não voltam para a tela (só uma pista). As variáveis `VISION_TELEGRAM_*` viram só o valor inicial.

### Novidades

- atualização pelos pacotes do GitHub e Telegram configurado no painel (08c2cb2)

## [0.7.0] - 2026-12-19

- Painel do super admin agora é um sistema à parte em `/admin`, com o visual do painel do Ovion: números e gráficos (tempo assistido por dia, aparelhos, entradas, de onde vem o vídeo, horários de pico), quem está assistindo agora, monitoramento do servidor, mensagens, usuários, acessos, erros, Telegram e add-ons. Funciona no celular com barra inferior e folha "Mais".
- Usuários: busca e filtros (assistindo agora, novos, sem entrar, suspensos), criar conta, suspender, apagar e entrar como o cliente; uma faixa no app leva de volta ao painel. Ficha de cada conta com o que assistiu, perfis, aparelhos, acessos e dados.
- Acessos: todos os logins e tentativas recusadas (com IP e aparelho), aparelhos conectados (derrubar a sessão) e verificação em duas etapas do painel com app autenticador, QR code, códigos de recuperação e aparelhos lembrados (`VISION_ADMIN_2FA_REQUIRED`, `VISION_ADMIN_2FA_REMEMBER_DAYS`).
- O app relata erros de reprodução e de tela para o painel, e o player avisa o servidor a cada 30 s do que está tocando (tempo assistido, "assistindo agora").
- Telegram: o super admin guarda um filme ou episódio num canal privado ("Guardar no Telegram" na fonte) ou deixa o servidor guardar sozinho o que as pessoas assistem; o vídeo volta como a fonte "Vision · Telegram", com avanço e retrocesso. Fila com envio só com ninguém assistindo, limite de velocidade, reenviar e remover; o bot responde `/catalogo` no canal (`VISION_TELEGRAM_*`).
- Atualizar a versão pelo painel: mostra a versão nova do GitHub e chama `VISION_UPDATE_WEBHOOK` (por exemplo o webhook do serviço no Portainer).

### Novidades

- painel do super admin em /admin (visual do Ovion), 2FA e Telegram (e8c5675)

## [0.6.1] - 2026-12-19

- Filmes e séries voltam a tocar no iPhone: o que o Safari não abre direto (MKV, HEVC/x265, áudio AC-3/DTS) agora chega em HLS convertido pelo servidor (`GET /api/stream/hls`), com o HEVC marcado `hvc1` como o iPhone exige. Antes ia num MP4 contínuo sem pedidos por faixa de bytes, que o Safari recusa.
- Escolha automática da fonte pensada para começar rápido: favorece MP4 H.264 leve com muitos seeders e rebaixa REMUX gigante, 4K de 60 GB, HEVC 10-bit, Dolby Vision e áudio sem perdas. Arquivo de outro ano (a continuação dentro de um pacote) também perde pontos (`year=` em `/api/streams`).
- Player: mostra peers e velocidade enquanto o torrent carrega; troca de fonte em 35 s se ninguém compartilha o torrent; no iPhone começa sem som quando o navegador exige um toque ("Ativar o som") em vez de ficar parado; retoma sozinho do mesmo ponto se a conexão cair.
- No Chrome, um MKV que tocava mudo (áudio AC-3/DTS) ou sem imagem passa sozinho para a versão convertida, do mesmo ponto.
- Servidor: resultado do ffprobe guardado por 30 min (a conversão não sonda a fonte de novo) e leitura da fonte a 2× a velocidade do vídeo depois do primeiro minuto.

### Correções

- filmes e séries tocam no iPhone (HLS com hvc1) e a escolha automática prefere fontes que começam rápido (96c12fd)

## [0.6.0] - 2026-12-19

- Perfis na conta, como no OVION: "Escolha um perfil" ao entrar, com os filmes e séries em alta da semana passando atrás (TMDB, `GET /api/trending`), adicionar, gerenciar e editar perfis (nome, avatar entre 130 personagens, PIN de 4 números, apagar). Até 10 por conta.
- Cada perfil tem a própria lista, o próprio "continuar assistindo", ajustes e histórico de busca (rotas `/api/profiles`, cabeçalho `X-Vision-Profile`). O que já existia fica no perfil principal.
- Perfil Kids com faixa etária (Livre, 10, 12, 14, 16): catálogos, Início e busca só com gêneros da faixa, nunca terror nem TV ao vivo; sair dele pede o PIN.
- A animação de entrada do OVION, agora escrevendo VISION: o Mochi quica no "n" e no "o", amassa o "i" e vira o pingo dele, com os enfeites e o som de cada época (Natal, Ano-novo, Carnaval...). Toca ao entrar num perfil; toque ou tecla pula.
- Trocar de perfil pelo menu da conta (computador) e pelos Ajustes (celular).

### Novidades

- perfis na conta (escolha com filmes em alta, Kids com PIN) e a intro do Mochi escrevendo VISION (c474dc1)

## [0.5.1] - 2026-12-19

- Celular muito mais rápido: respostas da API com gzip e catálogos só com o que a tela usa — Início de 878 KB para ~60 KB, ficha de um filme de 6 MB para ~0,5 MB (`limit=` em `/api/streams`, `shown` na resposta).
- Add-on fora do ar não segura mais nenhuma tela: depois da primeira falha ele é tentado de novo só em segundo plano (até 30 min), e a tela abre na hora.
- Destaque do Início em português de verdade (a ficha do TMDB era lida no formato errado) e sem título repetido: pôster sem texto do TMDB (`posterClean`) ou imagem larga com o logo por cima.
- iPhone: sem a faixa vazia no topo, destaque na largura da tela com os botões acima da barra de baixo, catálogos numa linha com rolagem lateral e margens iguais em todas as telas.
- Nomes dos catálogos em português (Populares, Em alta, Lançamentos…), com o add-on quando o nome se repete.

### Outras mudanças

- celular rápido (gzip, catálogos enxutos, fontes limitadas) e iPhone sem quebras (747cd6e)

## [0.5.0] - 2026-12-19

- Telas TV ao vivo e Rádio: canal tocando na própria página (zapping com anterior/próximo, PageUp/PageDown), busca, add-ons, gêneros e "Carregar mais"; se a fonte cair, o mesmo canal é procurado em outro add-on sozinho.
- Rádio que continua tocando ao trocar de tela (mini player, controles do sistema, estações ouvidas por último).
- TV ao vivo tocando de verdade no Chrome/Edge: hls.js sempre que houver MSE (o HLS "nativo" de alguns Chromium falhava); HLS nativo só como reserva.
- Player com modo ao vivo (selo AO VIVO, sem barra de progresso) e nova tentativa pelo servidor antes de trocar de fonte.
- Ficha com dados do TMDB em português: logo, classificação indicativa, elenco com fotos, direção, onde assistir e episódios com nome e sinopse.
- Cliente só vê as telas de conteúdo (Início, Filmes, Séries, Anime, TV ao vivo, Rádio, Minha lista); add-ons e console ficam com a administração.
- Super Admin: seção de cada add-on do sistema e status real do stremio-addons.net (saúde, uptime, verificações de catálogo e stream, estrelas).
- Catálogo da comunidade com 507 add-ons e o status real de cada um no stremio-addons.net.
- Add-ons quebrados nos testes (TMDB Alternatives, FrostStream, MediaFusion, CineTorrent, FenixFlix) desligados uma vez na atualização; o super admin pode religar.
- `perAddon=` em `/api/board`: destaques com poucas listas de cada add-on.

### Novidades

- TV ao vivo e rádio tocando na própria tela, cliente só com conteúdo (b8f060a)

## [0.4.0] - 2026-12-19

- Telas rápidas: catálogos servidos do cache mesmo vencidos (e atualizados em segundo plano), falhas lembradas por 90 s, Início com prazo de 3 s (`pending`) e pré-carregamento a cada 10 min — o Início caiu de ~15 s para menos de 0,1 s.
- Seções Filmes, Séries, Anime, TV ao vivo e Rádio (`GET /api/sections`, `section=` no board, catálogos e busca); o super admin pode fixar a seção de um add-on.
- 18 add-ons novos testados de ponta a ponta (TV ao vivo, rádio, anime, mais fontes) instalados também em instalações antigas; FrostStream no endereço novo.
- TV ao vivo com troca automática: o mesmo canal é procurado nos outros add-ons (`name=` em `/api/streams`).
- Ficha em português pelo TMDB (`/api/details`, `details` em `/api/meta`): sinopse, elenco com fotos, trailer, logo, classificação indicativa, onde assistir.

### Novidades

- telas rápidas, seções (Filmes, Séries, Anime, TV ao vivo, Rádio) e ficha TMDB (f151098)

## [0.3.1] - 2026-12-19

### Outras mudanças

- Traz o layout do Ovion para o Vision (app, landing, chat e PWA) (e10493d)
- Adiciona chat com o suporte (mensagens) no backend (2087a2f)

## [0.3.0] - 2026-12-18

### Novidades

- escolha automática do melhor add-on por tipo de conteúdo e APIs documentadas por tópico (545d8e0)

## [0.2.0] - 2026-12-18

### Novidades

- add-ons do sistema para todos, painel Super Admin e catálogo por categoria (01dbb9f)

## [0.1.0] - 2026-12-18

Primeira versão.

### Backend (Go, binário estático, amd64/arm64/armv7)

- Cliente completo do protocolo de add-ons do Stremio (v3): manifest, `catalog`,
  `meta`, `stream`, `subtitles` e `addon_catalog`, com `idPrefixes`, extras
  (`search`, `genre`, `skip`), codificação compatível com `encodeURIComponent`,
  `stremio://` → `https://` e lint do manifest.
- Agregação igual ao stremio-core: `meta` do primeiro add-on que responder (na
  ordem da coleção do usuário), `streams` e `subtitles` agregados de todos.
- Contas de usuário: JWT de acesso + refresh token rotativo com detecção de
  reuso, primeiro usuário vira admin, troca de senha revoga sessões.
- Coleção de add-ons por usuário: instalar por URL ou pelo catálogo curado,
  inspecionar antes de instalar, reordenar, ativar/desativar, atualizar,
  restaurar padrão.
- Catálogo curado com 29 add-ons populares (oficiais, catálogos, metadados,
  streams, legendas, anime, debrid, torrent e conteúdo brasileiro) e
  sincronização com as coleções da comunidade usadas pelo próprio Stremio.
- Descoberta: tipos, catálogos, board da home, busca em todos os add-ons com
  histórico, detalhes com item da biblioteca.
- Streams ordenados por qualidade/seeders/tamanho/add-on, filtro de P2P,
  qualidade preferida e legendas embutidas; legendas ordenadas pelos idiomas
  preferidos.
- Biblioteca com progresso (regra de assistido em 70% e créditos em 90%),
  “continuar assistindo”, marcar episódios como assistidos e configurações do
  player por usuário.
- Motor BitTorrent próprio (substitui o `server.js` fechado do Stremio):
  streaming com Range, escolha automática do arquivo do episódio, cache com
  limite, encerramento por inatividade, hash do OpenSubtitles.
- Proxy de mídia com URLs assinadas (HMAC), conversão SRT/ASS → WebVTT com
  ajuste de tempo, transcodificação via ffmpeg (áudio sempre, vídeo opcional).
- Segurança: proteção contra SSRF, rate limit por IP e por usuário, limites de
  corpo, cabeçalhos de segurança, URLs de add-ons com chaves mascaradas nos logs.
- Painel admin: estatísticas, usuários (papel, bloqueio, remoção) e limpeza de
  cache.
- OpenAPI 3 + Swagger UI em `/api/docs`.

### Frontend (React + Vite)

- Interface simples em pt-BR para testar todas as rotas: home, descobrir,
  busca, detalhes com temporadas/episódios, player (direto, HLS, transcode,
  YouTube, legendas, retomar, próximo episódio), biblioteca, add-ons, catálogo
  de add-ons, configurações, admin e console de API.

### Infra

- Imagens Docker multi-arch (`linux/amd64`, `linux/arm64`) no GHCR.
- CI no GitHub Actions com testes, cross-compile e smoke test arm64 via QEMU.
- Release automático a cada push na `main`: versão calculada pelos commits,
  tag `vX.Y.Z`, imagens `X.Y.Z`/`X.Y`/`latest`, binários e GitHub Release.
- Stack Docker Swarm + Traefik (`deploy/swarm/vision.yml`) para
  `vision.tekvosoft.com`.

[Unreleased]: https://github.com/dhqdev/vision/compare/v0.41.0...HEAD
[0.41.0]: https://github.com/dhqdev/vision/releases/tag/v0.41.0
[0.40.0]: https://github.com/dhqdev/vision/releases/tag/v0.40.0
[0.39.0]: https://github.com/dhqdev/vision/releases/tag/v0.39.0
[0.38.1]: https://github.com/dhqdev/vision/releases/tag/v0.38.1
[0.38.0]: https://github.com/dhqdev/vision/releases/tag/v0.38.0
[0.37.0]: https://github.com/dhqdev/vision/releases/tag/v0.37.0
[0.36.0]: https://github.com/dhqdev/vision/releases/tag/v0.36.0
[0.35.0]: https://github.com/dhqdev/vision/releases/tag/v0.35.0
[0.34.0]: https://github.com/dhqdev/vision/releases/tag/v0.34.0
[0.33.1]: https://github.com/dhqdev/vision/releases/tag/v0.33.1
[0.33.0]: https://github.com/dhqdev/vision/releases/tag/v0.33.0
[0.32.0]: https://github.com/dhqdev/vision/releases/tag/v0.32.0
[0.31.0]: https://github.com/dhqdev/vision/releases/tag/v0.31.0
[0.30.0]: https://github.com/dhqdev/vision/releases/tag/v0.30.0
[0.29.3]: https://github.com/dhqdev/vision/releases/tag/v0.29.3
[0.29.2]: https://github.com/dhqdev/vision/releases/tag/v0.29.2
[0.29.1]: https://github.com/dhqdev/vision/releases/tag/v0.29.1
[0.29.0]: https://github.com/dhqdev/vision/releases/tag/v0.29.0
[0.28.1]: https://github.com/dhqdev/vision/releases/tag/v0.28.1
[0.28.0]: https://github.com/dhqdev/vision/releases/tag/v0.28.0
[0.27.1]: https://github.com/dhqdev/vision/releases/tag/v0.27.1
[0.27.0]: https://github.com/dhqdev/vision/releases/tag/v0.27.0
[0.26.0]: https://github.com/dhqdev/vision/releases/tag/v0.26.0
[0.25.0]: https://github.com/dhqdev/vision/releases/tag/v0.25.0
[0.24.0]: https://github.com/dhqdev/vision/releases/tag/v0.24.0
[0.23.1]: https://github.com/dhqdev/vision/releases/tag/v0.23.1
[0.23.0]: https://github.com/dhqdev/vision/releases/tag/v0.23.0
[0.22.1]: https://github.com/dhqdev/vision/releases/tag/v0.22.1
[0.22.0]: https://github.com/dhqdev/vision/releases/tag/v0.22.0
[0.21.0]: https://github.com/dhqdev/vision/releases/tag/v0.21.0
[0.20.0]: https://github.com/dhqdev/vision/releases/tag/v0.20.0
[0.19.0]: https://github.com/dhqdev/vision/releases/tag/v0.19.0
[0.18.0]: https://github.com/dhqdev/vision/releases/tag/v0.18.0
[0.17.0]: https://github.com/dhqdev/vision/releases/tag/v0.17.0
[0.16.0]: https://github.com/dhqdev/vision/releases/tag/v0.16.0
[0.15.0]: https://github.com/dhqdev/vision/releases/tag/v0.15.0
[0.14.1]: https://github.com/dhqdev/vision/releases/tag/v0.14.1
[0.14.0]: https://github.com/dhqdev/vision/releases/tag/v0.14.0
[0.13.0]: https://github.com/dhqdev/vision/releases/tag/v0.13.0
[0.12.0]: https://github.com/dhqdev/vision/releases/tag/v0.12.0
[0.11.0]: https://github.com/dhqdev/vision/releases/tag/v0.11.0
[0.10.0]: https://github.com/dhqdev/vision/releases/tag/v0.10.0
[0.9.0]: https://github.com/dhqdev/vision/releases/tag/v0.9.0
[0.8.0]: https://github.com/dhqdev/vision/releases/tag/v0.8.0
[0.7.0]: https://github.com/dhqdev/vision/releases/tag/v0.7.0
[0.6.1]: https://github.com/dhqdev/vision/releases/tag/v0.6.1
[0.6.0]: https://github.com/dhqdev/vision/releases/tag/v0.6.0
[0.5.1]: https://github.com/dhqdev/vision/releases/tag/v0.5.1
[0.5.0]: https://github.com/dhqdev/vision/releases/tag/v0.5.0
[0.4.0]: https://github.com/dhqdev/vision/releases/tag/v0.4.0
[0.3.1]: https://github.com/dhqdev/vision/releases/tag/v0.3.1
[0.3.0]: https://github.com/dhqdev/vision/releases/tag/v0.3.0
[0.2.0]: https://github.com/dhqdev/vision/releases/tag/v0.2.0
[0.1.0]: https://github.com/dhqdev/vision/releases/tag/v0.1.0
