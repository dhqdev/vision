# Vision

[![CI](https://github.com/dhqdev/vision/actions/workflows/ci.yml/badge.svg)](https://github.com/dhqdev/vision/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/dhqdev/vision?include_prereleases)](https://github.com/dhqdev/vision/releases)

Central de mídia self-hosted no estilo do Stremio, que usa **os mesmos add-ons do
ecossistema Stremio** (os listados em [stremio-addons.net](https://stremio-addons.net)
e qualquer outro que siga o protocolo). Funciona em **amd64 e arm64** (Raspberry Pi,
VPS ARM como Oracle Ampere e AWS Graviton) e também em armv7.

- **Backend** em Go — binário estático único, sem dependências além de `ffmpeg`
  (opcional): contas, coleção de add-ons por usuário, agregação, biblioteca,
  progresso, motor BitTorrent, proxy de mídia, legendas e transcodificação.
- **Frontend** em React + Vite — interface simples em pt-BR para testar todas as
  rotas (inclui player e um console de API).
- **Docker multi-arch**, **GitHub Actions** (CI e release automático a cada push) e
  **versionamento semântico**.

> **Aviso legal:** o Vision não hospeda nem indexa conteúdo. Ele só conversa com
> add-ons que você escolhe instalar. Add-ons de torrent/P2P e de debrid ficam no
> catálogo, mas **não** vêm instalados: os padrões são apenas os oficiais do
> Stremio (Cinemeta, OpenSubtitles, WatchHub, YouTube, Public Domain Movies) e o
> Anime Kitsu. Use apenas conteúdo que você tem o direito de acessar; ao usar P2P
> seu IP fica visível para outros peers.

---

## Sumário

- [Início rápido (Docker)](#início-rápido-docker)
- [Rodar sem Docker (binário)](#rodar-sem-docker-binário)
- [Como funciona (estudo do Stremio)](#como-funciona-estudo-do-stremio)
- [Add-ons incluídos](#add-ons-incluídos)
- [Escolha automática do melhor add-on](#escolha-automática-do-melhor-add-on)
- [Vision na TV](#vision-na-tv)
- [Configuração](#configuração)
- [API](#api)
- [Desenvolvimento](#desenvolvimento)
- [Versionamento e releases](#versionamento-e-releases)
- [Estrutura do repositório](#estrutura-do-repositório)

---

## Início rápido (Docker)

```bash
git clone https://github.com/dhqdev/vision.git && cd vision
docker compose up -d
```

Abra `http://localhost:8080`. **A primeira conta criada vira administradora.**
Depois disso você pode fechar o cadastro com `VISION_ALLOW_REGISTRATION=false`.

As imagens `ghcr.io/dhqdev/vision-api` e `ghcr.io/dhqdev/vision-web` são
publicadas para `linux/amd64` e `linux/arm64`. O Docker baixa a variante certa
sozinho, então o mesmo comando funciona num Raspberry Pi 4/5 (64 bits), numa
VPS ARM ou num servidor x86.

| Tag | O que é |
|---|---|
| `latest` | última versão (cada push na `main` gera uma) |
| `0.1.0`, `0.1` | versão fixa / última patch da minor |

```bash
VISION_TAG=0.1.0 docker compose up -d   # fixar uma versão
docker compose up -d --build            # compilar a partir do código
```

**Dicas para arm64 / Raspberry Pi**

- Use um sistema de 64 bits (Raspberry Pi OS 64-bit, Ubuntu Server arm64).
- Libere a porta **42069 TCP/UDP** no roteador/firewall para o BitTorrent ter
  boa velocidade.
- Nenhum filme é gravado no disco: o que está tocando passa só pela memória
  (veja [Nada de filme no disco](#nada-de-filme-no-disco)). O volume `/data`
  guarda o banco de dados e a chave dos tokens; um cartão SD dá conta.
- Por padrão a transcodificação converte **só o áudio** (AC3/DTS/EAC3 → AAC) e
  copia o vídeo, o que é leve até num Pi. Para converter vídeo HEVC → H.264
  (`VISION_TRANSCODE_VIDEO=true`) é preciso uma CPU forte.

**Compilar as imagens com espelhos de registry** (útil se o Docker Hub limitar
downloads):

```bash
docker build --build-arg GO_IMAGE=mirror.gcr.io/library/golang:1.26-alpine \
  --build-arg RUNTIME_IMAGE=mirror.gcr.io/library/alpine:3.22 -t vision-api backend
docker build --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-alpine \
  --build-arg NGINX_IMAGE=mirror.gcr.io/library/nginx:stable-alpine -t vision-web frontend
```

## Rodar sem Docker (binário)

Cada [release](https://github.com/dhqdev/vision/releases) traz binários para
`linux_amd64`, `linux_arm64`, `linux_armv7`, `darwin_arm64`, `darwin_amd64` e
`windows_amd64`, já com a interface web na pasta `web/`:

```bash
tar -xzf vision_0.1.0_linux_arm64.tar.gz && cd vision_0.1.0_linux_arm64
VISION_WEB_DIR=./web ./vision
```

Abra `http://localhost:8080`. Instale `ffmpeg` (`sudo apt install ffmpeg`) se
quiser transcodificação; sem ele o resto funciona normalmente.

Outros comandos:

```bash
./vision --version      # versão, commit, data, arquitetura
./vision healthcheck    # usado pelo HEALTHCHECK do Docker
```

Exemplo de serviço systemd em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md#9-rodando-com-systemd).

## Como funciona (estudo do Stremio)

O Stremio é dividido em: **stremio-core** (Rust, regras de negócio),
**stremio-web/shell** (interface), **server.js** (servidor de streaming,
código fechado) e o **protocolo de add-ons** (aberto, documentado em
`stremio-addon-sdk`). O Vision reimplementa o que é aberto e substitui o que é
fechado:

| Peça do Stremio | No Vision |
|---|---|
| Protocolo de add-ons v3 (`manifest.json`, `/{resource}/{type}/{id}/{extra}.json`) | `internal/stremio` — cliente completo, mesma codificação de URL (`encodeURIComponent`), `stremio://` → `https://`, lint do manifest |
| stremio-core: coleção de add-ons, ordem, add-ons protegidos | `internal/addons` + SQLite por usuário |
| stremio-core: `meta` do primeiro add-on que responde, `streams`/`subtitles` de todos | `internal/aggregator` |
| stremio-core: biblioteca, `timeOffset`, assistido em 70%, créditos em 90%, “continuar assistindo” | `internal/library` |
| stremio-core: catálogos paginados (`skip` de 100), `search`, `genre`, extras obrigatórios | `internal/httpapi/handlers_discover.go` |
| `server.js` (fechado): torrent → HTTP, escolha do arquivo, legendas, transcode, hash OpenSubtitles | `internal/streaming` (anacrolix/torrent + ffmpeg) |
| api.strem.io (contas, sync) | `internal/auth` (JWT + refresh rotativo) |
| Coleções da comunidade (`addonscollection.json`, `addon_catalog`) | sincronizadas no catálogo de add-ons |

Fluxo de um play:

```
Frontend ─► /api/meta/movie/tt123      ─► Cinemeta (primeiro add-on com meta)
         ─► /api/streams/movie/tt123   ─► todos os add-ons com "stream" (em paralelo)
         ◄─ lista ordenada + "playback" pronto (URL assinada)
         ─► /api/stream/torrent/{hash}/{idx}?sig=…   (torrent → HTTP com Range)
            /api/stream/proxy?url=…&sig=…            (HTTP com headers do add-on)
            /api/stream/transcode?…&t=…              (ffmpeg → MP4 fragmentado)
         ─► /api/subtitles/movie/tt123 ─► legendas → /api/stream/subtitles.vtt
         ─► POST /api/library/movie/tt123/progress  (a cada 10 s)
```

Detalhes em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

## Add-ons incluídos

### Add-ons do sistema (já ativos para todos)

No primeiro boot o Vision instala sozinho, para **todos os usuários**:

| Add-on | Para quê |
|---|---|
| Cinemeta *(protegido)*, The Movie Database (TMDB), Streaming Catalogs | catálogos de filmes e séries (Netflix, Prime, Disney+…), em português |
| Anime Kitsu, Anime Catalogs | a seção **Anime** |
| OpenSubtitles v3 | legendas (oficial) |
| Torrentio, Comet, Peerflix, TorrentsDB, Brazuca Torrents | streams de filmes, séries e animes (P2P; com debrid se configurado) |
| FenixFlix | filmes, séries e animes dublados, em HTTP direto (sem torrent) |
| Public Domain Movies, Iracemaflix | filmes livres e nacionais |
| Pluto TV, Tvvio, TVPlay, GuiRepo TV, NTC TV, IPTV (iptv-org), StremTV, All IPTV, Nuvio Live Sports, **Canais do mundo** | a seção **TV ao vivo** (canais brasileiros e do mundo, esportes) |

Cada catálogo cai numa seção do app — **Filmes, Séries, Anime e TV ao vivo**
— pelo tipo e pelo add-on (`GET /api/sections`); o super admin pode fixar a
seção de um add-on no painel. Rádio, música e podcasts ficam de fora (os
catálogos desse tipo não aparecem em lugar nenhum). Na TV ao vivo, se um canal
cair, o player procura **o mesmo canal em outro add-on** e troca sozinho.

Em **TV ao vivo → Países** escolhe-se um país e aparecem os canais dele: mais de 6 mil canais de
mais de 170 países. A lista é a que move o [famelack.com](https://famelack.com)
([famelack/famelack-data](https://github.com/famelack/famelack-data)): o próprio Vision a lê do GitHub a cada
6 horas (só baixa se mudou, e guarda só na memória), sem add-on de fora. Os canais brasileiros dela entram nas
categorias e servem de fonte reserva para os que já existiam. Canais bloqueados fora do país de origem ficam de
fora, e os que só transmitem pelo YouTube tocam no player do YouTube, dentro do Vision (nas TVs em que ele não
funciona, eles não aparecem). Em perfis Kids não há países.

Todos foram testados de ponta a ponta (manifesto → catálogo → detalhes →
stream tocando) e cruzados com o status real do stremio-addons.net. Instalações
antigas recebem os novos add-ons uma única vez, na atualização.

A lista sai de `VISION_SYSTEM_ADDONS` (ids do catálogo ou URLs) e é aplicada só
uma vez: depois quem manda é o painel **Super Admin**. Ficaram de fora o
*Local Files* (só funciona no app desktop do Stremio) e o *Ratings* (precisa
das suas chaves MDBList/TMDB: configure e adicione pelo painel).

### Painel Super Admin

Login e senha definidos na stack (`VISION_SUPERADMIN_EMAIL` /
`VISION_SUPERADMIN_PASSWORD`). O painel é um sistema à parte, em
**`/admin`** (ex.: `https://vision.tekvosoft.com/admin`), com o mesmo visual
do painel do Ovion:

- **Painel**: tempo assistido, quem está assistindo agora, contas ativas,
  cadastros e erros, com gráficos (tempo por dia, aparelhos, entradas, de onde
  vem o vídeo, horários de pico) em 7, 30 ou 90 dias.
- **Assistindo** (ao vivo) e **Monitoramento** (CPU, memória, disco, banco,
  add-ons, Telegram).
- **Mensagens** com os clientes.
- **Usuários**: busca, filtros, criar conta, suspender, apagar e **entrar como
  o cliente** (uma faixa no app leva de volta ao painel); ficha com o que
  assistiu, perfis, aparelhos, acessos e dados.
- **Acessos**: todos os logins, tentativas recusadas (por IP), aparelhos
  conectados (derrubar sessão) e **verificação em duas etapas** do painel (app
  autenticador com QR code, códigos de recuperação, aparelhos lembrados).
- **Erros** que o app relata (reprodução, tela, servidor).
- **Telegram**: guardar filmes e séries num canal privado e tocar de lá
  (abaixo).
- **Add-ons** (a aba de sempre, descrita a seguir) e **atualizar a versão** a
  partir do GitHub.

Não há assinaturas, planos nem pagamentos.

#### Cobrança (Mercado Pago)

O Vision pode cobrar uma assinatura por Pix, com o dinheiro caindo direto na sua conta do Mercado
Pago. **Sem o Access Token salvo, a cobrança fica desligada e ninguém é bloqueado.** Para ligar:

1. No Mercado Pago, em *Suas integrações*, crie uma aplicação e copie o **Access Token** de produção
   (não a Public Key).
2. Em `/admin` › **Pagamentos** › **Configuração**, cole o token: ele é conferido na hora. Ali também
   ficam os dias de teste grátis e um Pix de teste de R$ 1,00.
3. Opcional: cadastre o webhook `https://SEU-ENDERECO/api/pagamentos/mercadopago` (evento
   *Pagamentos*) e salve a assinatura secreta. Sem ele, o app confere o Pix enquanto mostra o QR Code.

Com a cobrança ligada, quem não é administrador ganha o teste grátis uma vez e, depois, precisa de um
plano em dia para assistir. Os preços e as durações ficam em **Planos**.

#### Telegram

Tudo é configurado no painel, na aba **Telegram** (nada na stack): token do
bot, id do canal, `api_id` e `api_hash`. Ao salvar, o Vision confere com o
Telegram se o bot existe, se enxerga o canal e se é administrador com permissão
de publicar e apagar, e conecta na hora, sem reiniciar. Os segredos ficam no
servidor; o painel só mostra uma pista (ex. `123456789:••••abcd`).

Depois, o super admin toca em **Guardar no Telegram** numa fonte (ou o servidor
guarda sozinho o que as pessoas assistem): o vídeo é baixado, preparado (MP4
que começa rápido) e enviado ao canal. Da próxima vez que alguém abrir o
título, ele toca direto do canal, com avanço e retrocesso, sem baixar a fonte
de novo. O bot também responde `/catalogo` no canal.

- **Dublado e original na mesma cópia:** quando a fonte tem os dois áudios, os
  dois vão no vídeo, cada um com o seu idioma, e cada pessoa ouve o que
  prefere sem converter nada. Se a fonte só tinha um e alguém assiste ao outro,
  esse ganha uma cópia também; quando chega uma que tem todos, as repetidas
  saem do canal. As cópias antigas (uma faixa só) descobrem o idioma sozinhas.
- **Fila de um por vez:** só um vídeo é preparado e enviado de cada vez; os
  outros esperam a vez, na ordem em que entraram (o painel mostra a posição).
- **Vídeo maior que 2 GB:** vai em partes cortadas por tempo, na mesma
  passada do ffmpeg e sem recomprimir. Cada parte é um vídeo de verdade no
  canal ("parte 1 de 2", "parte 2 de 2"), com duração e capa próprias, que
  toca sozinho no app do Telegram. No Vision as partes tocam como um filme só:
  o servidor monta só o índice do MP4 juntando o das partes e lê o resto do
  Telegram como está (sem CPU, com avanço e retrocesso em qualquer ponto).
  Vídeos guardados antes no formato antigo (a 2ª parte como arquivo `.002`)
  são refeitos sozinhos a partir do próprio canal.
- **Pouco peso no servidor:** H.264 e HEVC são só copiados (o áudio vira AAC
  quando precisa, o que é leve); ffmpeg roda com a menor prioridade de CPU e
  disco; o vídeo é enviado enquanto é preparado, direto da memória, sem passar
  pelo disco. Vídeo em outro
  formato (MPEG-4, VC-1, AV1…) precisaria ser convertido, o que ocupa a CPU
  por horas: por padrão essa fonte não é guardada, a não ser que você ligue
  **Converter outros formatos** na aba Telegram.

1. Crie um bot no @BotFather (use um bot só do Vision: dois sistemas no mesmo
   bot brigam pelas mensagens).
2. Crie um canal privado e coloque o bot como administrador com permissão de
   publicar e apagar mensagens. O id do canal (`-100…`) aparece encaminhando
   uma mensagem do canal para o @userinfobot.
3. Em https://my.telegram.org → *API development tools*, gere o `api_id` e o
   `api_hash`.
4. Cole os quatro na aba Telegram e clique em **Salvar e conectar**.

As variáveis `VISION_TELEGRAM_*` ainda funcionam como valor inicial, mas,
depois que o painel salva, valem as do painel.

Guarde só o que você tem direito de guardar (conteúdo próprio ou licenciado).

#### Atualização

O Vision confere os **pacotes do GitHub** (as imagens em
`ghcr.io/dhqdev/vision-api`): pega a maior versão publicada e compara com a que
está rodando. Com o serviço `updater` da stack (`deploy/swarm/vision.yml`), o
botão **Atualizar agora** do painel baixa as imagens novas e reinicia o web e a
API; com `VISION_AUTO_UPDATE=true` (padrão) ele faz isso sozinho a cada versão
nova (confere a cada 3 min). O serviço só lê um pedido deixado no volume
`vision_data`; o script dele fica na stack, fora do alcance do app.

#### Aba Add-ons

A aba mostra, para cada add-on do sistema:
status HTTP do manifest (200 ou não), tempo de resposta, teste de streams
(pede os streams de um título conhecido e conta quantos vieram) e
disponibilidade (% de verificações OK). Dá para ativar/desativar, reordenar,
trocar a URL (depois de configurar o add-on), anotar, remover e adicionar novos
para todos. A verificação roda sozinha a cada `VISION_ADDON_CHECK_INTERVAL`.

O botão **Verificar catálogo inteiro** testa todos os add-ons do catálogo a
partir do servidor e mostra quantos estão no ar por categoria, com o botão
*Ativar para todos* em cada um.

### Escolha automática do melhor add-on

O usuário final não escolhe add-on: abre o filme, a série ou o canal
e clica em **▶ Assistir agora**. O servidor decide sozinho.

1. **Nota por tipo de conteúdo.** Cada add-on do sistema recebe uma nota de 0
   a 100 separada para filmes, séries, anime, TV ao vivo...
   A nota soma confiabilidade (40), velocidade (25), quantidade de fontes (20)
   e qualidade (15). Quando o player avisa se o vídeo tocou ou não, isso
   também entra na nota (25%).
2. **De onde vêm as medições.** Cada busca de streams feita pelos usuários
   conta. A verificação automática (`VISION_ADDON_CHECK_INTERVAL`) testa
   também cada tipo: um filme e um episódio conhecidos, e, para TV ao vivo,
   o primeiro item do próprio catálogo do add-on.
3. **Troca automática.** O líder de cada tipo só muda quando outro passa à
   frente com folga (5 pontos). Isso evita ficar trocando por ruído. Se o líder
   cair, a troca é imediata. Toda troca fica no histórico com o motivo.
4. **Disjuntor.** Depois de 3 erros seguidos, o add-on fica de fora por 1 min
   (o tempo dobra a cada nova queda, até 30 min) e depois é testado de novo
   sozinho.
5. **Resposta rápida.** As fontes chegam na ordem do ranking. A resposta sai
   1,5 s depois das primeiras fontes (ou em `VISION_STREAM_SOFT_TIMEOUT`, no
   máximo), sem esperar o add-on mais lento. Quem se atrasou termina em
   segundo plano, entra no cache e na nota.
6. **Plano B no player.** A resposta traz a fonte `recommended` e até 8
   `alternatives`. Se a fonte não abrir ou travar, o player passa sozinho para
   a próxima e avisa o servidor (`POST /api/streams/report`).

No painel Super Admin, o bloco **Melhor add-on agora (automático)** mostra o
líder de cada tipo e o ranking completo (nota, tempo de resposta, % de
respostas OK, fontes, qualidade, % que tocou, medições). Tem também os botões
*Medir agora* e *Zerar medições* e o histórico de trocas. As medições ficam
salvas no banco e sobrevivem a reinícios. Add-ons pessoais não entram no
ranking.

### Catálogo (`GET /api/registry`)

34 add-ons curados + 127 da lista da comunidade do
[stremio-addons.net](https://stremio-addons.net) (a fonte dela é o repositório
[Stremio-Community/stremio-addons-list](https://github.com/Stremio-Community/stremio-addons-list)),
nas mesmas categorias do site: anime, doramas, bollywood, debrid, streams HTTP,
TV ao vivo, metadados, outros, filmes, música, legendas, torrents,
rastreamento, séries e usenet. A lista vem embutida no binário; para atualizar:

```bash
python3 scripts/catalog/build_community_catalog.py
```

As coleções públicas do Stremio também são sincronizadas a cada 12 h e entram
no mesmo catálogo. Qualquer add-on pode ser instalado pela URL do
`manifest.json`.

Add-ons com configuração (Torrentio com debrid, Comet, MediaFusion…) usam a URL
gerada na página `/configure` do próprio add-on. A URL pode conter chaves de
debrid: o Vision mascara nos logs e nunca mostra a URL de um add-on do sistema
para os usuários.

### Avisos de jogos no celular

No guia da TV, o sino em um jogo ou programa pede o aviso: minutos antes de
começar (de 5 min a 1 h, em **Ajustes**), o aparelho recebe uma notificação, e o
toque nela abre o canal já tocando. Funciona por Web Push, sem serviço extra: o
servidor cria as próprias chaves na primeira vez.

- O Vision precisa estar em **HTTPS** (exigência dos navegadores).
- No **iPhone/iPad** (iOS 16.4 ou mais novo) só chega com o Vision instalado:
  Compartilhar → **Adicionar à Tela de Início**.
- O servidor precisa alcançar os serviços de envio dos navegadores
  (`fcm.googleapis.com`, `web.push.apple.com`, `*.push.services.mozilla.com`).

### Datas comemorativas

São 22 datas no ano, cada uma na sua época: a marca, o rodapé e o fundo se
enfeitam sozinhos, no celular, no notebook e na TV. Em **Ajustes** dá para
desligar. Para ver uma fora de época, abra `/?epoca=<nome>` (`natal`, `junina`,
`carnaval`…; a lista está em `frontend/src/epoca/epocas.ts`).

Na TV quem move os enfeites é a placa de vídeo, e só com o controle parado:
apertou uma tecla, eles esperam. O app mede os quadros por segundo e, na TV que não
dá conta, põe menos peças ou só as que não se mexem (`frontend/src/tv/ClimaTv.tsx`).
As imagens do Natal e os caminhos do que cai saem de `scripts/enfeites/gerar.mjs`.

### Gêneros com um filme de verdade

Cada gênero mostra um título que o representa, e não só uma cor: Terror é o balão de
It, Romance é o Titanic. Séries e animes têm os deles. A lista é escolhida a dedo em
`frontend/src/lib/capaDoGenero.ts`; o gênero que não está nela, ou a imagem fora do
ar, fica na cor dele.

### Busca que entende pedidos

Além do nome, a busca entende o que a pessoa pede com as palavras dela: "comédias
dos anos 90", "séries coreanas na Netflix", "os melhores filmes brasileiros",
"filmes de tubarão", "filmes com Tom Hanks", "parecidos com Matrix". Ela diz no
título o que entendeu, completa a frase enquanto se digita ("filmes de te" → "Filmes
de terror"), mostra os atores com aquele nome e, antes de digitar, dá exemplos que
mudam a cada dia. Vale no celular, no computador e na TV, onde poupa de escrever
letra por letra.

Quem lê a frase é o próprio servidor (`backend/internal/phrase`), sem nenhum serviço
de fora; os títulos vêm do TMDB (`backend/internal/tmdb/wishes.go`). Sem o TMDB, a
busca continua pelo nome.

### Trailer

Na TV e no tablet, abriu um título, o trailer começa sozinho atrás do nome dele (no
tablet, sem som: o navegador só deixa o som começar com um toque). No celular e no
computador, ele abre pelo botão **Trailer**. Em **Ajustes** dá para deixar só pelo
botão, em cada aparelho.

O servidor confere os vídeos no YouTube (`backend/internal/trailers`) e a tela toca o
primeiro que abrir, os em português antes. Nenhum vídeo passa pelo servidor.

O player do YouTube não toca em todo navegador de TV: nas LG até 2017 ele nem abre, e nas
de 2018 e 2019 a TV tenta e lembra o que aconteceu (`frontend/src/tv/youtube.ts`). Onde não
toca, a página do título fica com cenas do filme se revezando no fundo, e o botão
**Trailer** abre o app do YouTube da própria TV ou, sem ele, um código para o celular.

### Telas que abrem na hora

As respostas dos catálogos e das fichas ficam em cache e, vencidas, ainda são
mostradas enquanto uma nova é buscada. O cache também fica em
`/data/catalogs.cache`, para o Início abrir cheio logo depois de uma atualização
do servidor. Um add-on lento só atrasa as fileiras dele: as outras aparecem, e a
ficha não espera mais que 1,2 s por ele quando outro add-on já respondeu.

## Vision na TV

Aberto numa TV, o site vira um app feito para o controle remoto
(`frontend/src/tv/`): telas em 1920 x 1080 lógicos, foco pelas setas, teclas de
mídia e de canal, login por código e uma versão própria para navegadores antigos.

As telas entram e saem com um movimento curto, que diz de onde se veio: a ficha
cresce a partir do que estava na tela, e Voltar faz o caminho contrário. Só se mexe o
que a placa de vídeo da TV move sozinha (posição e transparência). O app mede os
quadros por segundo e, na TV que não dá conta, encurta o movimento ou o desliga
(`frontend/src/tv/movimento.ts`); em **Ajustes › Aparência › Transições** a pessoa
escolhe.

No filme, as setas andam pela barra de tempo: ele pausa e uma caixinha mostra a
imagem de cada ponto. **OK** (ou parar de apertar por um instante) continua dali,
e **Voltar** desiste. As imagens são os quadros-chave do próprio arquivo, tirados
na hora pelo servidor (uns 80 ms cada em Full HD) e guardados só na memória. Num
arquivo sem índice, a caixinha mostra só o tempo.

Com o Vision aberto na TV e no celular (tablet ou computador), na mesma conta, o
botão **Assistir na TV** do player passa o filme para ela com um toque, do mesmo
ponto, e o celular vira o controle: pausar, pular, próximo episódio, parar ou
continuar de novo no aparelho. Com mais de uma TV ligada, ou com ela já passando
outra coisa, o app pergunta antes. O que foi visto fica no perfil de quem mandou.
O nome da TV ("Sala", "Quarto") muda em **Ajustes › Perfil e conta**, na própria TV.

Para o cliente, tudo começa em `/instalar`: ele baixa o programa do notebook,
abre e escolhe a TV.

| TV | Como o Vision chega nela |
| --- | --- |
| Android TV, Google TV, Fire TV, TV Box (Android 5+) | `VisionTV.apk`, mandado pela rede (ADB). Só precisa ligar a depuração na TV |
| LG de 2020 em diante (webOS 5+) | no navegador da TV, só aceitando o pedido; ou `VisionTV-LG.ipk` pelo modo desenvolvedor |
| LG de 2014 a 2019 (webOS 1 a 4) | `VisionTV-LG.ipk`, pelo modo desenvolvedor: o navegador dela não conhece mais o certificado do site |
| Samsung (Tizen, 2016+) | no navegador da TV, só aceitando o pedido |
| Philips, Hisense, Panasonic e outras com navegador | digitando o endereço no navegador da TV |
| Roku, Chromecast de antes do Google TV, Fire TV com Vega OS | não aceitam apps de fora |

- `apps/android`: o APK, em Java puro e sem Gradle. Ele abre o site, então cada
  versão nova chega sozinha; o que ele acrescenta é a tela de sem internet, as
  teclas que o Android não entrega à página, a tela acesa durante o vídeo e as
  autoridades de certificado de hoje para Androids de antes do 7.1, que não
  conhecem a Let's Encrypt (`teste/testar.sh` confere o que passa e o que não).
- `apps/webos`: o da LG, em duas partes. O app (`app/`) tenta abrir o site direto;
  se a TV recusa o certificado, ele liga a ponte (`servico/`), um serviço que roda
  dentro da própria TV (Node 0.10 em diante), fala com o site usando os certificados
  de hoje e entrega tudo ao app em `127.0.0.1`: telas, capas e vídeo. A ponte só
  atende o app, renova o prazo do modo desenvolvedor e se encerra quando ele fecha.
  Onde o player do YouTube não toca, é a porta de entrada do app que pede à TV para abrir
  o trailer no YouTube dela (`frontend/src/tv/youtube.ts`).
  As LG de 2014 e 2015 recebem ainda o que falta no navegador delas
  (`frontend/src/legado/tv2014`, `frontend/vite/tv2014.ts`). `teste/testar.sh` abre
  o pacote, roda o serviço e usa o app pelo controle nos navegadores de cada época.
- `apps/instalador`: o programa do notebook, em Go. Acha as TVs (SSDP, mDNS e
  batendo nas portas), fala ADB por conta própria (inclusive o pareamento por
  código do Android 11+), instala na LG pelo modo desenvolvedor e mostra o que ligar
  em cada TV. Se algo falha, diz o que foi, e **Copiar detalhes** junta o que
  aconteceu, sem senhas nem endereços da casa. `go run ./demo` abre as telas com uma
  casa de mentira.
- `apps/montar.sh`: monta tudo em `apps/saida`. Na release, os arquivos vão para o
  site (`/apps/`) e para a página da versão no GitHub.

`VISION_URL=https://meu-dominio bash apps/montar.sh` monta os apps para outro
endereço. Para o APK sair sempre com a mesma assinatura, crie os segredos
`VISION_APK_CHAVE_B64` (um `.jks` em base64, com o alias `vision`) e
`VISION_APK_SENHA` no repositório; sem eles, cada versão tem uma chave própria e o
instalador troca o app antigo pelo novo quando precisa.

## Nada de filme no disco

O Vision não grava filme, série ou pedaço de vídeo no disco do servidor em
nenhum momento:

- **Torrent**: os pedaços ficam na memória só enquanto servem para o que está
  tocando e são trocados pelos próximos. São uns 160 MB para um filme e mais
  96 MB para cada outro assistido ao mesmo tempo (até `VISION_TORRENT_MEMORY`),
  e a memória é devolvida quando a pessoa para de assistir. Voltar para bem
  antes baixa aquele trecho de novo.
- **iPhone, iPad e Safari**: a conversão (HLS) fica na memória, de 48 a 160 MB
  por pessoa assistindo, e o ffmpeg espera quando está adiantado.
- **Telegram**: o vídeo vai para o canal enquanto é preparado, em pedaços de
  512 KB; o que já foi enviado sai da memória na hora. De um torrent, a cópia
  acompanha quem está assistindo, um pouco à frente: cada trecho é baixado uma
  vez só e serve para os dois.
- **Sobras**: ao iniciar e a cada 10 minutos o servidor apaga os filmes que
  versões antigas (até a 0.33) deixaram no volume. O banco, a chave e qualquer
  outro arquivo da pasta ficam como estão. `VISION_TORRENT_MAX_CACHE` e
  `VISION_TORRENT_KEEP_FILES`, daquela época, não têm mais efeito.

O disco guarda o banco de dados (contas, biblioteca, ajustes), a chave dos
tokens e as respostas dos catálogos. Se o servidor usa swap, o sistema pode
levar para ela páginas de memória de qualquer programa, inclusive deste.

## Configuração

Tudo por variável de ambiente; nada é obrigatório.

| Variável | Padrão | Descrição |
|---|---|---|
| `VISION_ADDR` | `:8080` | endereço HTTP |
| `VISION_PUBLIC_URL` | — | URL pública (usada em links absolutos) |
| `VISION_DATA_DIR` | `./data` (`/data` no Docker) | banco SQLite, segredo, catálogos (nunca vídeo) |
| `VISION_WEB_DIR` | — | serve a interface web (pasta `dist`/`web`) no mesmo binário |
| `VISION_JWT_SECRET` | gerado em `data/secret.key` | segredo dos tokens (≥ 32 caracteres) |
| `VISION_SUPERADMIN_EMAIL` / `VISION_SUPERADMIN_PASSWORD` | — | login do super admin (a senha segue a variável a cada boot) |
| `VISION_ADMIN_EMAIL` / `VISION_ADMIN_PASSWORD` | — | cria um admin comum na inicialização |
| `VISION_ALLOW_REGISTRATION` | `true` | permite novos cadastros |
| `VISION_ACCESS_TOKEN_TTL` / `VISION_REFRESH_TOKEN_TTL` | `1h` / `720h` | validade dos tokens |
| `VISION_STREAM_TOKEN_TTL` | `6h` | validade das URLs de mídia assinadas |
| `VISION_CORS_ORIGINS` | `*` | origens permitidas (separadas por vírgula) |
| `VISION_TRUST_PROXY` | `true` | lê o IP real de `X-Real-IP`/`X-Forwarded-For` |
| `VISION_AUTH_RATE_PER_MINUTE` / `VISION_API_RATE_PER_MINUTE` | `20` / `600` | rate limit por IP (auth) e por usuário |
| `VISION_SYSTEM_ADDONS` | lista acima | add-ons do sistema instalados no primeiro boot (ids ou URLs) |
| `VISION_ADDON_CHECK_INTERVAL` | `10m` | verificação automática dos add-ons do sistema (`0` desliga) |
| `VISION_DEFAULT_ADDONS` | — | add-ons pessoais instalados em novas contas |
| `VISION_ADDON_TIMEOUT` | `15s` | timeout por chamada a add-on |
| `VISION_ADDON_SLOW_TIMEOUT` | `45s` | um add-on lento continua carregando em segundo plano até isto, e a resposta fica no cache para a próxima tela |
| `VISION_BOARD_TIMEOUT` | `3s` | o Início e as seções respondem até aqui (ou em 1/3 disso, com 4 fileiras prontas); catálogos lentos chegam depois (`pending`) |
| `VISION_WARM_INTERVAL` | `10m` | pré-carrega os catálogos dos add-ons do sistema em segundo plano (`0` desliga) |
| `VISION_TMDB_KEY` | — | chave(s) da API do TMDB, separadas por vírgula (ficha em português: sinopse, elenco, trailer, logo); `off` desliga o TMDB |
| `VISION_TMDB_KEY_RESERVE` | chave do Ovion | chave reserva, usada quando as outras falham (limite, chave revogada) |
| `VISION_WORLD_TV_URL` | `https://raw.githubusercontent.com/famelack/famelack-data/main/tv/` | lista de canais por país (**TV ao vivo → Países**); aceita uma cópia dela em outro endereço, `off` desliga |
| `VISION_EPG_URL` | `https://canais-saimo.pages.dev/` | guia de programação da TV ao vivo (`guia.txt` + `epg.json`, o mesmo do Ovion); `off` desliga |
| `VISION_STREAM_SOFT_TIMEOUT` | `4s` | espera máxima pelos streams antes de responder (sai 1,5 s após as primeiras fontes; `0` espera todos) |
| `VISION_REGISTRY_SOURCES` | coleções do Stremio | listas da comunidade |
| `VISION_REGISTRY_SYNC_INTERVAL` | `12h` | `0` desativa a sincronização |
| `VISION_CACHE_MAX_ENTRIES` | `5000` | cache de respostas dos add-ons |
| `VISION_ALLOW_PRIVATE_NETWORKS` | `true` | permite add-ons/streams na rede local |
| `VISION_ALLOW_LOOPBACK` | `false` | permite `127.0.0.1` (só para desenvolvimento) |
| `VISION_TORRENT_ENABLED` | `true` | motor BitTorrent |
| `VISION_TORRENT_PORT` | `42069` | porta TCP/UDP dos peers |
| `VISION_TORRENT_MEMORY` | `auto` | o máximo de memória para os pedaços do que está tocando (somando todos; um filme usa uns 160 MB); `auto` usa 1/16 da memória, entre 128 e 512 MB |
| `VISION_TORRENT_IDLE_TIMEOUT` | `5m` | fecha torrents parados |
| `VISION_TORRENT_META_TIMEOUT` | `60s` | espera pelos metadados de um magnet |
| `VISION_TORRENT_MAX_CONNS` | `55` | conexões por torrent |
| `VISION_TORRENT_NO_UPLOAD` | `false` | não semear |
| `VISION_TORRENT_UPLOAD_LIMIT` | `2MiB` | quanto o servidor envia por segundo aos outros peers (um pouco mantém o download rápido; mais só pesa na CPU e na banda); `0` tira o limite |
| `VISION_TRANSCODE_ENABLED` | `auto` | `auto` liga se achar o ffmpeg |
| `VISION_TRANSCODE_VIDEO` | `false` | também converte vídeo para H.264 |
| `VISION_FFMPEG_PATH` / `VISION_FFPROBE_PATH` | `ffmpeg` / `ffprobe` | binários |
| `VISION_LOG_LEVEL` / `VISION_LOG_FORMAT` | `info` / `text` | `debug`… / `json` |
| `VISION_MAX_BODY_BYTES` | `1048576` | tamanho máximo do corpo das requisições |
| `VISION_ADMIN_2FA_REQUIRED` | `false` | `true` obriga o app autenticador para abrir o painel `/admin` |
| `VISION_ADMIN_2FA_REMEMBER_DAYS` | `30` | dias que um aparelho marcado fica sem pedir o código (`0`: pede a cada 12 h) |
| `VISION_PANEL_RETENTION_DAYS` | `180` | dias de histórico de acessos, reproduções e erros |
| `VISION_AUTO_UPDATE` | `true` | aplica sozinho as versões novas publicadas (com o serviço `updater` da stack) |
| `VISION_UPDATE_IMAGE` | `ghcr.io/dhqdev/vision-api` | pacote do GitHub cujas versões são comparadas |
| `VISION_UPDATE_DIR` | `<dados>/updater` | pasta do volume compartilhada com o serviço `updater` |
| `VISION_UPDATE_REPO` | `dhqdev/vision` | repositório com o texto das novidades |
| `VISION_UPDATE_WEBHOOK` | — | opcional: URL chamada para atualizar, no lugar do serviço `updater` |
| `VISION_TELEGRAM_BOT_TOKEN` / `_CHANNEL_ID` / `_API_ID` / `_API_HASH` | — | opcional: valor inicial do Telegram (o normal é preencher na aba Telegram do painel) |
| `VISION_TELEGRAM_MAX_SIZE` | `2000MiB` | tamanho de cada mensagem no canal; um vídeo maior vai em partes cortadas por tempo, sem recomprimir: cada parte toca sozinha no Telegram e o app toca as partes como um filme só |

Imagem `vision-web` (nginx): `VISION_API_UPSTREAM` (padrão `http://api:8080`).

## API

Todas as rotas, separadas em tópicos (Sistema, Autenticação, Add-ons,
Registro, Descoberta, Biblioteca, Configurações, Streaming, Admin e Super
Admin), com o nível de acesso, parâmetros e exemplos, estão em
**[docs/API.md](docs/API.md)**. Esse arquivo é gerado do OpenAPI
(`python3 scripts/docs/gen_api_md.py`) e o CI falha se ficar desatualizado ou
se alguma rota do servidor não estiver documentada.

Documentação interativa em **`/api/docs`** (Swagger UI) e especificação em
`/api/openapi.yaml`. A interface tem também uma aba **API** (console) com as
chamadas prontas, agrupadas pelos mesmos tópicos, para testar com o token da
sessão.

| Grupo | Rotas principais |
|---|---|
| Sistema | `GET /healthz`, `/readyz`, `/api/version`, `/api/info` |
| Auth | `POST /api/auth/register`, `/login`, `/refresh`, `/logout`; `GET/PATCH/DELETE /api/me`; `PUT /api/me/password` |
| Add-ons | `GET/POST /api/addons`, `POST /api/addons/inspect`, `PUT /api/addons/order`, `POST /api/addons/refresh`, `/reset`, `GET/PATCH/DELETE /api/addons/{key}` |
| Catálogo de add-ons | `GET /api/registry?q=&category=&type=&resource=`, `/api/registry/categories`, `GET/POST /api/registry/sync` |
| Descobrir | `GET /api/types`, `/api/catalogs`, `/api/board`, `/api/catalog/{addon}/{type}/{id}?genre=&skip=`, `/api/search?q=`, `/api/search/history` |
| Detalhes | `GET /api/meta/{type}/{id}`, `/api/streams/{type}/{id}?sort=auto&hideP2P=true` (traz `recommended` e `alternatives`), `POST /api/streams/report`, `/api/subtitles/{type}/{id}` |
| Biblioteca | `GET /api/library`, `/api/library/continue-watching`, `PUT/DELETE /api/library/{type}/{id}`, `POST …/progress`, `…/watched`, `…/dismiss`; `GET/PATCH/DELETE /api/settings` |
| Streaming | `POST /api/stream/resolve`, `GET /api/stream/torrent/{hash}/{idx}`, `/api/stream/proxy`, `/api/stream/transcode`, `/api/stream/probe`, `/api/stream/subtitles.vtt`, `/api/stream/torrents…` |
| Admin | `GET /api/admin/stats`, `/api/admin/users`, `PATCH/DELETE /api/admin/users/{id}`, `POST /api/admin/cache/purge` |
| Super Admin | `GET/POST /api/superadmin/addons`, `PUT …/order`, `POST …/check`, `GET/PATCH/DELETE /api/superadmin/addons/{key}`, `POST …/{key}/check`, `GET /api/superadmin/routing`, `POST /api/superadmin/routing/reset`, `GET/POST /api/superadmin/catalog/check` |

Exemplo rápido:

```bash
TOKEN=$(curl -s localhost:8080/api/auth/register -H 'content-type: application/json' \
  -d '{"email":"eu@exemplo.com","password":"senha-bem-forte"}' | jq -r .accessToken)
curl -s localhost:8080/api/search?q=matrix -H "authorization: Bearer $TOKEN" | jq '.merged[0]'
curl -s localhost:8080/api/streams/movie/tt0133093 -H "authorization: Bearer $TOKEN" | jq '.recommended'
```

Erros seguem sempre o formato
`{"error":{"code":"...","message":"..."},"requestId":"..."}`.

## Desenvolvimento

Requisitos: Go 1.26+, Node 22+, `ffmpeg` (opcional).

```bash
cd backend && go run ./cmd/vision          # API em :8080
```

```bash
cd frontend && npm install && npm run dev  # interface em :5173 (proxy para :8080)
```

```bash
cd backend && go vet ./... && go test -race ./...
```

```bash
cd frontend && npm run typecheck && npm run build
```

Para o frontend apontar para outra API: `VISION_API_PROXY=http://host:8080 npm run dev`
(desenvolvimento) ou `VITE_API_URL=https://api.exemplo.com npm run build`.

## Versionamento e releases

**Cada push na `main` gera uma versão nova automaticamente.**

1. O **CI** (`.github/workflows/ci.yml`) roda `gofmt`, `go vet`, testes com
   `-race`, cross-compile (linux amd64/arm64/armv7, macOS, Windows), build do
   frontend, build das imagens `linux/amd64` + `linux/arm64` e um **smoke test do
   container arm64 via QEMU**.
2. Se tudo passar, o **Release** (`.github/workflows/release.yml`) calcula a
   próxima versão pelas mensagens de commit desde a última tag
   ([Conventional Commits](https://www.conventionalcommits.org/pt-br/)):

   | Commit | Versão |
   |---|---|
   | `fix: ...`, `docs: ...`, qualquer outro | patch (`0.1.0` → `0.1.1`) |
   | `feat: ...` | minor (`0.1.1` → `0.2.0`) |
   | `feat!: ...` ou `BREAKING CHANGE:` no corpo | major (`0.2.0` → `1.0.0`) |

3. Atualiza `VERSION`, `frontend/package.json`, a versão do OpenAPI e o
   [`CHANGELOG.md`](CHANGELOG.md) (com a lista de commits), faz o commit
   `chore(release): vX.Y.Z` na `main` e cria a **tag `vX.Y.Z`**.
4. Publica as imagens no GHCR com as tags `X.Y.Z`, `X.Y` e `latest`, gera os
   binários com a interface embutida + `checksums.txt` e cria a **GitHub Release**.

Como o próprio workflow faz um commit na `main`, rode `git pull --rebase` antes
do próximo push. Para enviar algo sem gerar versão, coloque `[skip ci]` na
mensagem do commit. Para forçar minor/major ou um pré-release (`rc.1`), use
*Actions → Release → Run workflow*. Para pular para uma versão específica,
edite o arquivo `VERSION` (ex. `1.0.0`) e faça push: ela é publicada como está.

## Deploy em Docker Swarm + Traefik

A stack pronta para `vision.tekvosoft.com` está em
[`deploy/swarm/vision.yml`](deploy/swarm/vision.yml) (rede `network_public`,
entrypoint `websecure`, certresolver `letsencryptresolver`). Preencha
`VISION_SUPERADMIN_EMAIL`/`VISION_SUPERADMIN_PASSWORD` e faça o deploy:

```bash
docker stack deploy -c deploy/swarm/vision.yml vision
```

O banco é SQLite embutido: é criado sozinho no volume `vision_data` na primeira
inicialização (não precisa de Postgres/Redis). O Traefik manda `/api` e
`/healthz` direto para a API e o resto para a interface web.

## Estrutura do repositório

```
backend/
  cmd/vision/            main: config, serviços, jobs, HTTP
  internal/stremio/      protocolo de add-ons (tipos, URLs, cliente, lint)
  internal/addons/       coleção por usuário, add-ons do sistema, saúde, catálogo
  internal/aggregator/   catálogos, busca, meta, streams, legendas em paralelo
  internal/phrase/       entende a busca em palavras comuns ("comédias dos anos 90")
  internal/tmdb/         fichas, elenco, streaming e os títulos de um pedido
  internal/trailers/     acha o trailer que cada tela consegue tocar
  internal/routing/      nota por tipo, líder automático, disjuntor, histórico
  internal/library/      biblioteca, progresso, configurações do usuário
  internal/streaming/    torrent, proxy, legendas, transcode, URLs assinadas
  internal/auth/         senhas, JWT, refresh tokens
  internal/store/        SQLite (migrações, usuários, add-ons, biblioteca)
  internal/netguard/     proteção contra SSRF
  internal/cache/        cache LRU com TTL
  internal/httpapi/      rotas, middlewares, OpenAPI
frontend/
  src/pages/             telas (home, detalhes, player, add-ons, console…)
  nginx/                 template do nginx da imagem web
  src/tv/                o app da TV (controle remoto, telas, player)
apps/
  android/  webos/       os apps da TV
  instalador/            o programa do notebook que acha a TV
.github/workflows/       ci.yml, release.yml, apps-tv.yml
deploy/swarm/vision.yml  stack Swarm + Traefik
.github/scripts/         cálculo da próxima versão
docs/ARQUITETURA.md      detalhes de arquitetura e decisões
docs/API.md              todas as rotas por tópico (gerado do OpenAPI)
scripts/docs/            gerador do docs/API.md
scripts/marca/           o desenho da marca e o gerador de todos os ícones
scripts/enfeites/        o desenho dos enfeites de Natal
```

## Licença

Código próprio, escrito do zero a partir do protocolo público de add-ons — nenhum
código do stremio-web (GPL-2.0) foi copiado. Defina a licença do projeto
adicionando um arquivo `LICENSE`.

Listas de terceiros usadas pelo Vision:

- Canais por país: *Data sourced from [Famelack](https://famelack.com)*
  ([famelack/famelack-data](https://github.com/famelack/famelack-data), licença MIT, © 2026 Famelack LLC). A licença é
  da lista: cada transmissão é da emissora dela.
- Logos e tipos dos canais: [iptv-org/database](https://github.com/iptv-org/database) (domínio público).
- Bandeiras: [country-flag-icons](https://www.npmjs.com/package/country-flag-icons) (licença MIT, © @catamphetamine).
