# API do Vision

Referência completa das 199 rotas da API, separadas por tópico. Gerada a partir de
[`openapi.yaml`](../backend/internal/httpapi/openapi.yaml) por `scripts/docs/gen_api_md.py`.
A mesma documentação, interativa, fica em `/api/docs` no servidor, e a aba **API** da
interface tem exemplos prontos de cada tópico.

## Como usar

- **Autenticação**: `POST /api/auth/login` devolve `accessToken` (1 h) e `refreshToken`. Envie
  `Authorization: Bearer <accessToken>`; quando expirar, troque em `POST /api/auth/refresh`.
- **Acesso**: *público* (sem token), *usuário logado*, *admin*, *super admin* (a conta da
  stack) ou *URL assinada* (links de mídia que a própria API gera, com `exp` e `sig`).
- **Erros**: sempre `{"error": {"code": "...", "message": "..."}}` com o status HTTP certo
  (400 dados inválidos, 401 sem login, 403 sem permissão, 404 não existe, 409 conflito,
  422 add-on inválido/indisponível, 429 limite de requisições, 502 erro do add-on).
- **JSON** em todas as requisições e respostas (exceto mídia e legendas).

## Tópicos

| Tópico | Rotas | Para quê |
|---|---|---|
| [Sistema](#sistema) | 7 | Saúde do servidor, versão, recursos habilitados e esta documentação. |
| [Autenticação](#autenticação) | 12 | Cadastro, login, renovação de tokens e a conta do usuário. |
| [Perfis](#perfis) | 5 | Perfis da conta (até 10), cada um com a própria biblioteca, progresso, ajustes e histórico de busca. O app envia o perfil escolhido no aparelho no cabeçalho `X-Vision-Profile` em todas as chamadas; sem ele (ou com um perfil que não é da conta) vale o perfil principal, cujo id é o do usuário. Perfil Kids: catálogos, busca e board filtrados por gênero até a faixa etária (Livre, 10, 12, 14 ou 16), sem TV ao vivo. |
| [Assinatura](#assinatura) | 6 | Assinatura da conta e pagamento por Pix pelo Mercado Pago. A cobrança fica desligada até o super admin salvar o Access Token no painel (`/admin` › Pagamentos): sem ele, todos usam o app como sempre. Ligada, cada cliente ganha o teste grátis e depois precisa de um plano; sem assinatura, as rotas que tocam vídeo respondem 402 `subscription_required`. Administradores não pagam. Valores em centavos e datas em milissegundos (Unix). |
| [Add-ons](#add-ons) | 11 | Add-ons pessoais do usuário e a lista (somente leitura) dos add-ons do sistema, ativos para todos. |
| [Registro](#registro) | 4 | Catálogo de add-ons: os mais usados, a lista da comunidade do stremio-addons.net e as coleções sincronizadas. |
| [Descoberta](#descoberta) | 24 | Catálogos, busca, detalhes, streams (com a melhor fonte escolhida automaticamente) e legendas, agregando todos os add-ons. |
| [Notificações](#notificações) | 7 | Avisos no celular (Web Push), mesmo com o app fechado: o perfil escolhe jogos e programas no guia da TV e recebe a notificação minutos antes; o toque abre o canal. |
| [Comentários](#comentários) | 3 | Comentários embaixo de cada filme ou série, com o nome e o avatar do perfil. Perfis Kids não veem nem comentam. |
| [Biblioteca](#biblioteca) | 9 | Biblioteca, progresso de reprodução, continuar assistindo e episódios assistidos. |
| [Configurações](#configurações) | 3 | Preferências do usuário: idiomas, qualidade, legendas, ordem das fontes. |
| [Streaming](#streaming) | 18 | Reprodução: torrent via HTTP, proxy HTTP/HLS, legendas em WebVTT, transcodificação e torrents ativos. |
| [Admin](#admin) | 5 | Administração: estatísticas, usuários e cache. |
| [Mensagens](#mensagens) | 18 | Chat de cada usuário com o suporte (os administradores): texto, fotos, áudios, vídeos curtos e documentos (até 15 MB), confirmação de leitura, "digitando…" e entrega na hora por Server-Sent Events (`GET /api/chat/events`). As rotas `/api/admin/chat/*` são a caixa de entrada do suporte. |
| [Assistir na TV](#assistir-na-tv) | 5 | Jogar para a TV o que passa no celular e controlar a TV por ele. Com o Vision aberto na TV (mesma conta), ela mantém um pedido esperando em `POST /api/remote/tv`; o celular vê as TVs ligadas em `GET /api/remote/tvs` e manda comandos em `POST /api/remote/tvs/{id}`. Nada é guardado: tudo vive na memória enquanto a TV está ligada. |
| [Super Admin](#super-admin) | 12 | Add-ons do sistema (ativos para todos), status de cada um, ranking automático do melhor add-on por tipo de conteúdo e verificação do catálogo. Somente a conta definida na stack (VISION_SUPERADMIN_EMAIL / VISION_SUPERADMIN_PASSWORD). |
| [Painel](#painel) | 43 | Painel separado do super admin (`/admin`): números, gráficos, saúde do servidor, contas (com entrar como o cliente), acessos, sessões, reprodução, erros e atualização. Com a verificação em duas etapas ligada, estas rotas pedem o cabeçalho `X-Vision-2FA` (o `token` devolvido por `/api/superadmin/2fa/verify`); sem ele respondem 403 `2fa` (ou `2fa_setup` quando VISION_ADMIN_2FA_REQUIRED=true e o app ainda não foi ativado). |
| [Telegram](#telegram) | 7 | Arquivo de vídeos num canal do Telegram (MTProto como bot): fila de envio, ajustes, reenviar e apagar. O vídeo arquivado aparece em primeiro lugar na lista de fontes do título, uma vez para cada versão que tem (dublada, original), e toca de `/api/stream/telegram/{id}`, puxando do Telegram só o trecho pedido. Exige VISION_TELEGRAM_BOT_TOKEN, VISION_TELEGRAM_CHANNEL_ID, VISION_TELEGRAM_API_ID e VISION_TELEGRAM_API_HASH. Arquive somente conteúdo próprio ou cujo contrato permita armazenamento e redistribuição. |

## Sistema

Saúde do servidor, versão, recursos habilitados e esta documentação.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/healthz` | público | Liveness |
| `GET` | `/readyz` | público | Readiness (verifica o banco de dados) |
| `GET` | `/api/version` | público | Versão, commit e arquitetura do binário |
| `GET` | `/api/info` | público | Recursos habilitados no servidor (torrent, ffmpeg, cadastro aberto...) |
| `GET` | `/api/docs` | público | Esta documentação (Swagger UI) |
| `GET` | `/api/openapi.yaml` | público | Especificação OpenAPI 3 desta API |
| `POST` | `/api/errors` | público | O app relata um erro (com ou sem login) |

### `GET /healthz`

Liveness  
Acesso: **público**

Respostas:

- `200`: OK

### `GET /readyz`

Readiness (verifica o banco de dados)  
Acesso: **público**

Respostas:

- `200`: Pronto
- `503`: Indisponível

### `GET /api/version`

Versão, commit e arquitetura do binário  
Acesso: **público**

Respostas:

- `200`: OK

### `GET /api/info`

Recursos habilitados no servidor (torrent, ffmpeg, cadastro aberto...)  
Acesso: **público**

Respostas:

- `200`: OK

### `GET /api/docs`

Esta documentação (Swagger UI)  
Acesso: **público**

Respostas:

- `200`: HTML

### `GET /api/openapi.yaml`

Especificação OpenAPI 3 desta API  
Acesso: **público**

Respostas:

- `200`: YAML

### `POST /api/errors`

O app relata um erro (com ou sem login)  
Acesso: **público**

Corpo (JSON):

- `kind` (string): valores: `app`, `reproducao`
- `message` (string, obrigatório)
- `detail` (string)
- `path` (string)
- `platform` (string)

Respostas:

- `204`: OK

## Autenticação

Cadastro, login, renovação de tokens e a conta do usuário.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `POST` | `/api/auth/register` | público | Cria uma conta (a primeira conta vira administradora) e instala os add-ons padrão |
| `POST` | `/api/auth/login` | público | Login com e-mail e senha |
| `POST` | `/api/auth/refresh` | público | Troca o refresh token por um novo par (rotação; reutilizar um token revogado encerra todas as sessões) |
| `POST` | `/api/auth/logout` | público | Revoga um refresh token |
| `POST` | `/api/auth/tv` | público | Começa a entrada por código numa TV |
| `POST` | `/api/auth/tv/token` | público | A TV pergunta se o código já foi confirmado |
| `GET` | `/api/auth/tv/{code}` | usuário logado | Mostra qual aparelho está pedindo para entrar |
| `POST` | `/api/auth/tv/{code}` | usuário logado | Confirma (ou recusa) a entrada da TV na sua conta |
| `GET` | `/api/me` | usuário logado | Usuário atual |
| `PATCH` | `/api/me` | usuário logado | Altera nome e/ou e-mail |
| `DELETE` | `/api/me` | usuário logado | Exclui a própria conta (confirmação com senha) |
| `PUT` | `/api/me/password` | usuário logado | Troca a senha (encerra as outras sessões) |

### `POST /api/auth/register`

Cria uma conta (a primeira conta vira administradora) e instala os add-ons padrão  
Acesso: **público**

Corpo (JSON):

- objeto `Credentials`

Respostas:

- `201`: Conta criada
- `403`: erro no formato padrão
- `409`: erro no formato padrão

### `POST /api/auth/login`

Login com e-mail e senha  
Acesso: **público**

Corpo (JSON):

- objeto `Credentials`

Respostas:

- `200`: Tokens
- `401`: erro no formato padrão
- `429`: erro no formato padrão

### `POST /api/auth/refresh`

Troca o refresh token por um novo par (rotação; reutilizar um token revogado encerra todas as sessões)  
Acesso: **público**

Corpo (JSON):

- objeto `RefreshInput`

Respostas:

- `200`: Novo par
- `401`: erro no formato padrão

### `POST /api/auth/logout`

Revoga um refresh token  
Acesso: **público**

Corpo (JSON):

- objeto `RefreshInput`

Respostas:

- `204`: OK

### `POST /api/auth/tv`

Começa a entrada por código numa TV  
Acesso: **público**

A TV mostra `code` (e um QR code com o endereço `/tv?codigo=CODE`) e guarda `secret` só para ela. Alguém já conectado confirma o código no celular em `POST /api/auth/tv/{code}`. O código vale 10 minutos e, sozinho, não dá acesso a nada.

Respostas:

- `201`: Código criado
- `429`: erro no formato padrão

### `POST /api/auth/tv/token`

A TV pergunta se o código já foi confirmado  
Acesso: **público**

`202` enquanto espera; `200` com os tokens quando alguém confirmou (uma única vez); `403` se foi recusado; `410` se venceu (a TV pede outro código).

Corpo (JSON):

- `secret` (string, obrigatório)

Respostas:

- `200`: Confirmado
- `202`: Esperando a confirmação
- `403`: erro no formato padrão
- `410`: erro no formato padrão

### `GET /api/auth/tv/{code}`

Mostra qual aparelho está pedindo para entrar  
Acesso: **usuário logado**

Parâmetros:

- `code` (string, na rota, obrigatório): O código que está na tela da TV (maiúsculas, minúsculas e traço tanto faz).

Respostas:

- `200`: OK
- `404`: erro no formato padrão

### `POST /api/auth/tv/{code}`

Confirma (ou recusa) a entrada da TV na sua conta  
Acesso: **usuário logado**

Parâmetros:

- `code` (string, na rota, obrigatório): O código que está na tela da TV (maiúsculas, minúsculas e traço tanto faz).

Corpo (JSON):

- `allow` (boolean)

Respostas:

- `204`: OK
- `404`: erro no formato padrão

### `GET /api/me`

Usuário atual  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `PATCH /api/me`

Altera nome e/ou e-mail  
Acesso: **usuário logado**

Corpo (JSON):

- `name` (string)
- `email` (string)

Respostas:

- `200`: OK

### `DELETE /api/me`

Exclui a própria conta (confirmação com senha)  
Acesso: **usuário logado**

Corpo (JSON):

- `password` (string)

Respostas:

- `204`: OK

### `PUT /api/me/password`

Troca a senha (encerra as outras sessões)  
Acesso: **usuário logado**

Corpo (JSON):

- `currentPassword` (string)
- `newPassword` (string)

Respostas:

- `200`: Novo par de tokens

## Perfis

Perfis da conta (até 10), cada um com a própria biblioteca, progresso, ajustes e histórico de busca. O app envia o perfil escolhido no aparelho no cabeçalho `X-Vision-Profile` em todas as chamadas; sem ele (ou com um perfil que não é da conta) vale o perfil principal, cujo id é o do usuário. Perfil Kids: catálogos, busca e board filtrados por gênero até a faixa etária (Livre, 10, 12, 14 ou 16), sem TV ao vivo.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/profiles` | usuário logado | Perfis da conta (o principal primeiro) |
| `POST` | `/api/profiles` | usuário logado | Cria um perfil |
| `PATCH` | `/api/profiles/{id}` | usuário logado | Altera nome, avatar, Kids, faixa etária ou PIN (`pin: ""` remove) |
| `DELETE` | `/api/profiles/{id}` | usuário logado | Exclui o perfil e tudo dele (o principal só sai com a conta) |
| `POST` | `/api/profiles/{id}/unlock` | usuário logado | Confere o PIN do perfil (antes de entrar ou editar) |

### `GET /api/profiles`

Perfis da conta (o principal primeiro)  
Acesso: **usuário logado**

Respostas:

- `200`: `{profiles, max, current}`; `current` é o perfil desta chamada

### `POST /api/profiles`

Cria um perfil  
Acesso: **usuário logado**

Corpo (JSON):

- objeto `ProfileInput`

Respostas:

- `201`: `{profile}`
- `400`: erro no formato padrão
- `409`: A conta já tem 10 perfis (`too_many_profiles`)

### `PATCH /api/profiles/{id}`

Altera nome, avatar, Kids, faixa etária ou PIN (`pin: ""` remove)  
Acesso: **usuário logado**

Parâmetros:

- `id` (string, na rota, obrigatório)

Corpo (JSON):

- objeto `ProfileInput`

Respostas:

- `200`: `{profile}`
- `400`: erro no formato padrão
- `404`: erro no formato padrão

### `DELETE /api/profiles/{id}`

Exclui o perfil e tudo dele (o principal só sai com a conta)  
Acesso: **usuário logado**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `204`: OK
- `404`: erro no formato padrão
- `409`: Perfil principal (`main_profile`)

### `POST /api/profiles/{id}/unlock`

Confere o PIN do perfil (antes de entrar ou editar)  
Acesso: **usuário logado**

Parâmetros:

- `id` (string, na rota, obrigatório)

Corpo (JSON):

- `pin` (string): ex. `1234`

Respostas:

- `200`: PIN certo (ou perfil sem PIN): `{profile}`
- `403`: PIN incorreto (`wrong_pin`)

## Assinatura

Assinatura da conta e pagamento por Pix pelo Mercado Pago. A cobrança fica desligada até o super admin salvar o Access Token no painel (`/admin` › Pagamentos): sem ele, todos usam o app como sempre. Ligada, cada cliente ganha o teste grátis e depois precisa de um plano; sem assinatura, as rotas que tocam vídeo respondem 402 `subscription_required`. Administradores não pagam. Valores em centavos e datas em milissegundos (Unix).

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/billing` | usuário logado | Situação da conta: cobrança ligada, acesso liberado e assinatura |
| `GET` | `/api/billing/plans` | usuário logado | Planos à venda, do mais barato para o mais caro |
| `POST` | `/api/billing/pix` | usuário logado | Gera o Pix de um plano (ou devolve o que ainda está aberto) |
| `GET` | `/api/billing/pix/{id}` | usuário logado | Confere no Mercado Pago se o Pix foi pago e libera os dias |
| `GET` | `/api/billing/payments` | usuário logado | Os últimos 20 pagamentos da conta |
| `POST` | `/api/pagamentos/mercadopago` | público | Aviso do Mercado Pago (webhook) |

### `GET /api/billing`

Situação da conta: cobrança ligada, acesso liberado e assinatura  
Acesso: **usuário logado**

No primeiro uso com a cobrança ligada, o cliente que nunca teve assinatura ganha o teste grátis aqui.

Respostas:

- `200`: enabled, allowed e subscription

### `GET /api/billing/plans`

Planos à venda, do mais barato para o mais caro  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `POST /api/billing/pix`

Gera o Pix de um plano (ou devolve o que ainda está aberto)  
Acesso: **usuário logado**

O código vale 30 minutos. O pagamento se confirma sozinho, sem comprovante.

Corpo (JSON):

- `planId` (integer): Sem ele, o plano mais barato

Respostas:

- `200`: paymentId, code (copia e cola), priceCents, days e expiresAt
- `400`: Plano indisponível
- `409`: A cobrança não está ligada (billing_off)
- `424`: O Mercado Pago recusou ou não respondeu
- `429`: Mais de 20 Pix em 24 horas

### `GET /api/billing/pix/{id}`

Confere no Mercado Pago se o Pix foi pago e libera os dias  
Acesso: **usuário logado**

O app pergunta a cada poucos segundos enquanto mostra o QR Code.

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `200`: payment e allowed
- `404`: Não é um pagamento desta conta

### `GET /api/billing/payments`

Os últimos 20 pagamentos da conta  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `POST /api/pagamentos/mercadopago`

Aviso do Mercado Pago (webhook)  
Acesso: **público**

O aviso só faz o servidor consultar o pagamento no Mercado Pago: nada é aprovado pelo corpo. Com a assinatura secreta salva no painel, o cabeçalho `x-signature` também é conferido.

Parâmetros:

- `data.id` (string, na query)

Respostas:

- `200`: Sempre, para o Mercado Pago não repetir o aviso

## Add-ons

Add-ons pessoais do usuário e a lista (somente leitura) dos add-ons do sistema, ativos para todos.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/addons` | usuário logado | Add-ons instalados, na ordem da coleção (a ordem define a prioridade de meta/streams) |
| `POST` | `/api/addons` | usuário logado | Instala por URL do manifest (http(s):// ou stremio://) ou por id do registro |
| `POST` | `/api/addons/inspect` | usuário logado | Baixa e valida um manifest sem instalar (relatório do linter) |
| `PUT` | `/api/addons/order` | usuário logado | Reordena a coleção |
| `POST` | `/api/addons/refresh` | usuário logado | Atualiza os manifests de todos os add-ons |
| `POST` | `/api/addons/reset` | usuário logado | Remove todos os add-ons e reinstala os padrões |
| `GET` | `/api/addons/system` | usuário logado | Add-ons ativos para todos (sistema), sem as URLs |
| `GET` | `/api/addons/{key}` | usuário logado | Detalhes de um add-on (manifest completo) |
| `PATCH` | `/api/addons/{key}` | usuário logado | Habilita/desabilita |
| `DELETE` | `/api/addons/{key}` | usuário logado | Desinstala (o Cinemeta é protegido) |
| `POST` | `/api/addons/{key}/refresh` | usuário logado | Baixa o manifest novamente |

### `GET /api/addons`

Add-ons instalados, na ordem da coleção (a ordem define a prioridade de meta/streams)  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `POST /api/addons`

Instala por URL do manifest (http(s):// ou stremio://) ou por id do registro  
Acesso: **usuário logado**

Corpo (JSON):

- objeto `AddonInput`

Respostas:

- `201`: Instalado
- `400`: erro no formato padrão
- `422`: erro no formato padrão
- `502`: erro no formato padrão

### `POST /api/addons/inspect`

Baixa e valida um manifest sem instalar (relatório do linter)  
Acesso: **usuário logado**

Corpo (JSON):

- objeto `AddonInput`

Respostas:

- `200`: Manifest e lint

### `PUT /api/addons/order`

Reordena a coleção  
Acesso: **usuário logado**

Corpo (JSON):

- `keys` (lista de string)

Respostas:

- `200`: OK

### `POST /api/addons/refresh`

Atualiza os manifests de todos os add-ons  
Acesso: **usuário logado**

Respostas:

- `200`: Resultado por add-on

### `POST /api/addons/reset`

Remove todos os add-ons e reinstala os padrões  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/addons/system`

Add-ons ativos para todos (sistema), sem as URLs  
Acesso: **usuário logado**

Lista os add-ons do sistema habilitados. As URLs de transporte não são expostas (podem conter chaves).

Respostas:

- `200`: { addons: [{ key, name, version, description, logo, types, resources, online }] }

### `GET /api/addons/{key}`

Detalhes de um add-on (manifest completo)  
Acesso: **usuário logado**

Parâmetros:

- `key` (string, na rota, obrigatório)

Respostas:

- `200`: OK
- `404`: erro no formato padrão

### `PATCH /api/addons/{key}`

Habilita/desabilita  
Acesso: **usuário logado**

Parâmetros:

- `key` (string, na rota, obrigatório)

Corpo (JSON):

- `enabled` (boolean)

Respostas:

- `200`: OK
- `409`: erro no formato padrão

### `DELETE /api/addons/{key}`

Desinstala (o Cinemeta é protegido)  
Acesso: **usuário logado**

Parâmetros:

- `key` (string, na rota, obrigatório)

Respostas:

- `204`: OK
- `409`: erro no formato padrão

### `POST /api/addons/{key}/refresh`

Baixa o manifest novamente  
Acesso: **usuário logado**

Parâmetros:

- `key` (string, na rota, obrigatório)

Respostas:

- `200`: OK

## Registro

Catálogo de add-ons: os mais usados, a lista da comunidade do stremio-addons.net e as coleções sincronizadas.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/registry` | usuário logado | Add-ons curados + coleção comunitária do Stremio, ordenados por popularidade |
| `GET` | `/api/registry/categories` | usuário logado | Categorias do registro |
| `GET` | `/api/registry/sync` | admin | Estado da sincronização comunitária (admin) |
| `POST` | `/api/registry/sync` | admin | Sincroniza agora as coleções comunitárias (admin) |

### `GET /api/registry`

Add-ons curados + coleção comunitária do Stremio, ordenados por popularidade  
Acesso: **usuário logado**

Parâmetros:

- `q` (string, na query)
- `category` (string, na query): valores: `official`, `streams`, `debrid`, `torrent`, `catalogs`, `metadata`, `subtitles`, `anime`, `brasil`, `tv`
- `type` (string, na query): ex. `movie`
- `resource` (string, na query): ex. `stream`
- `source` (string, na query): valores: `curated`, `community`
- `limit` (integer, na query): padrão `200`
- `offset` (integer, na query): padrão `0`

Respostas:

- `200`: OK

### `GET /api/registry/categories`

Categorias do registro  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/registry/sync`

Estado da sincronização comunitária (admin)  
Acesso: **admin**

Respostas:

- `200`: OK

### `POST /api/registry/sync`

Sincroniza agora as coleções comunitárias (admin)  
Acesso: **admin**

Respostas:

- `200`: Resultado por fonte

## Descoberta

Catálogos, busca, detalhes, streams (com a melhor fonte escolhida automaticamente) e legendas, agregando todos os add-ons.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/sections` | usuário logado | Seções do app (Filmes, Séries, Anime, TV ao vivo, Mais) com o número de catálogos e add-ons |
| `GET` | `/api/types` | usuário logado | Tipos de conteúdo oferecidos pelos catálogos instalados |
| `GET` | `/api/tv/channels` | usuário logado | Canais de TV ao vivo por categoria, com o que passa agora e a seguir |
| `GET` | `/api/tv/guide` | usuário logado | Programação de canais, hora a hora (a grade do guia) |
| `GET` | `/api/tv/games` | usuário logado | Jogos das próximas horas nos canais do usuário |
| `GET` | `/api/catalogs` | usuário logado | Todos os catálogos (com extras suportados, gêneros, busca, paginação) |
| `GET` | `/api/board` | usuário logado | Primeira página de cada catálogo que não exige extras (tela inicial) |
| `GET` | `/api/catalog/{addon}/{type}/{id}` | usuário logado | Uma página de um catálogo (Descobrir) |
| `GET` | `/api/search` | usuário logado | Busca em todos os catálogos com suporte a "search" |
| `GET` | `/api/search/suggest` | usuário logado | Sugestões a cada letra, sem esperar os add-ons |
| `GET` | `/api/search/ideas` | usuário logado | Ideias de pedidos para mostrar antes de alguém digitar |
| `GET` | `/api/search/history` | usuário logado | Buscas recentes |
| `POST` | `/api/search/history` | usuário logado | Grava um termo no histórico de buscas (sem buscar de novo) |
| `DELETE` | `/api/search/history` | usuário logado | Limpa o histórico de buscas |
| `GET` | `/api/meta/{type}/{id}` | usuário logado | Metadados (primeiro add-on da coleção que responder) + estado na biblioteca |
| `GET` | `/api/trending` | usuário logado | Em alta na semana (TMDB, pt-BR), o fundo da escolha de perfil |
| `GET` | `/api/details/{type}/{id}` | usuário logado | Ficha do TMDB em pt-BR (capa, fundo, logo, sinopse, elenco, trailer, onde assistir) |
| `GET` | `/api/details/{type}/{id}/season/{season}` | usuário logado | Episódios de uma temporada pelo TMDB (títulos e sinopses em pt-BR, imagens, duração) |
| `GET` | `/api/trailers/{type}/{id}` | usuário logado | Trailers de um título, na ordem em que vale a pena tentar tocar |
| `GET` | `/api/streams/{type}/{id}` | usuário logado (com assinatura, se a cobrança estiver ligada) | Streams de todos os add-ons, com a melhor fonte já escolhida automaticamente |
| `POST` | `/api/streams/report` | usuário logado | O player informa se a fonte tocou (alimenta o ranking automático) |
| `GET` | `/api/subtitles/{type}/{id}` | usuário logado | Legendas de todos os add-ons (com vttUrl assinada), idiomas preferidos primeiro |
| `GET` | `/api/providers` | usuário logado | Os serviços de streaming para navegar no Início (Netflix, Prime Video, Disney+, Max, Apple TV+, Globoplay, Paramount+, Crunchyroll), com logo |
| `GET` | `/api/providers/{id}/titles` | usuário logado | Os títulos mais populares de um serviço de streaming (20 por página), com o id do IMDb que os add-ons conhecem |

### `GET /api/sections`

Seções do app (Filmes, Séries, Anime, TV ao vivo, Mais) com o número de catálogos e add-ons  
Acesso: **usuário logado**

Cada catálogo cai numa seção pelo tipo (`tv`/`channel`/`events` → TV ao vivo, `anime` → Anime)
e pelo add-on (Kitsu, catálogos de anime → Anime). Rádio, música e podcasts (`radio`/`music`)
ficam de fora: não aparecem em nenhuma lista. O super admin pode
forçar a seção de um add-on do sistema (`PATCH /api/superadmin/addons/{key}`). Só aparecem as
seções que têm catálogos.

Respostas:

- `200`: `{ sections: [{ id, name, live, catalogs, addons }] }`

### `GET /api/types`

Tipos de conteúdo oferecidos pelos catálogos instalados  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/tv/channels`

Canais de TV ao vivo por categoria, com o que passa agora e a seguir  
Acesso: **usuário logado**

Junta os canais de todos os add-ons de TV ativos (o mesmo canal em vários add-ons aparece uma
vez; o player acha os outros pelo nome) e separa por categoria: canais abertos, esportes,
notícias, filmes, séries, infantil, documentários, variedades, música, religiosos e outros.
Os brasileiros com programação vêm primeiro. `now`/`next` vêm do guia de programação
(o mesmo do Ovion: `guia.txt` + `epg.json` de `VISION_EPG_URL`, renovado a cada 2 horas).
`pending` > 0: algum add-on ainda está respondendo; peça de novo em alguns segundos.
Cada categoria traz `count` (total) e até `limit` canais; com `category`, só ela, a partir de `skip`.
`countries` traz os países com canais (`code`, `name`, `count`), do Brasil em diante, tirados da lista
aberta do Famelack (`VISION_WORLD_TV_URL`); com `country`, a resposta é um grupo só, com os canais dele.
Os canais que só transmitem pelo YouTube ficam de fora, a não ser com `youtube=1` (a tela diz se o toca).
Em perfis Kids não há países.

Parâmetros:

- `country` (string, na query): código do país (`pt`); usa `limit` e `skip`
- `youtube` (integer, na query): valores: `1`; `1`: inclui os canais que só passam no YouTube
- `category` (string, na query): valores: `abertos`, `esportes`, `noticias`, `filmes`, `series`, `infantil`, `documentarios`, `variedades`, `musica`, `religiosos`, `outros`
- `limit` (integer, na query): padrão `24`; canais por categoria
- `skip` (integer, na query): padrão `0`; com `category` ou `country`: a partir de qual canal

Respostas:

- `200`: OK

### `GET /api/tv/guide`

Programação de canais, hora a hora (a grade do guia)  
Acesso: **usuário logado**

Da última hora até as próximas `hours` horas (padrão 24, máximo 30). `name` pode vir até 80 vezes
(a grade inteira num pedido): `channels` traz a programação de cada um e `programs` a do primeiro.
Canal sem guia devolve lista vazia.

Parâmetros:

- `name` (string, na query, obrigatório): nome do canal (repita para vários)
- `hours` (integer, na query): padrão `24`

Respostas:

- `200`: OK
- `400`: sem nome

### `GET /api/tv/games`

Jogos das próximas horas nos canais do usuário  
Acesso: **usuário logado**

Tirados do guia de programação: "um lado x o outro", corridas e lutas, sem reprises nem melhores
momentos. O mesmo jogo em vários canais aparece uma vez, com todos eles em `channels` (o primeiro é o
que o app abre). `pending` conta os add-ons que ainda não responderam. Vazio em perfis Kids.

Parâmetros:

- `hours` (integer, na query): padrão `30`

Respostas:

- `200`: OK

### `GET /api/catalogs`

Todos os catálogos (com extras suportados, gêneros, busca, paginação)  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na query)
- `section` (string, na query): valores: `home`, `movie`, `series`, `anime`, `tv`, `other`; Seção do app: `movie`, `series`, `anime`, `tv`, `other` ou `home` (filmes + séries + anime)

Respostas:

- `200`: OK

### `GET /api/board`

Primeira página de cada catálogo que não exige extras (tela inicial)  
Acesso: **usuário logado**

Responde em até `VISION_BOARD_TIMEOUT` (padrão 3s), ou já em 1/3 desse tempo se houver pelo
menos 4 fileiras prontas: os catálogos que ainda não responderam
voltam com `pending: true` (sem itens) e continuam carregando em segundo plano — peça de novo
a linha em `/api/catalog/...` em alguns segundos. Catálogos já vistos são servidos do cache
mesmo vencidos (e atualizados em segundo plano), e falhas recentes não são repetidas.

Parâmetros:

- `type` (string, na query)
- `section` (string, na query): valores: `home`, `movie`, `series`, `anime`, `tv`, `other`; Seção do app: `movie`, `series`, `anime`, `tv`, `other` ou `home` (filmes + séries + anime)
- `limit` (integer, na query): padrão `20`; itens por linha
- `perAddon` (integer, na query): no máximo N catálogos de cada add-on (destaques da TV ao vivo)

Respostas:

- `200`: Linhas do board (`rows`, cada uma com `section` e `pending`) e `pending` (quantas ainda carregam)

### `GET /api/catalog/{addon}/{type}/{id}`

Uma página de um catálogo (Descobrir)  
Acesso: **usuário logado**

Parâmetros:

- `addon` (string, na rota, obrigatório): chave do add-on
- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)
- `genre` (string, na query)
- `skip` (integer, na query)
- `search` (string, na query)

Respostas:

- `200`: OK

### `GET /api/search`

Busca em todos os catálogos com suporte a "search"  
Acesso: **usuário logado**

Com o TMDB configurado, entende também um pedido em palavras comuns, digitado ou falado para a TV:
"comédias dos anos 90", "filmes de terror de 2023", "séries coreanas na Netflix", "os melhores filmes
brasileiros", "filmes de Natal", "filmes com Wagner Moura", "parecidos com Matrix". Aí a lista mesclada traz
os títulos que cabem no pedido, e `understood` diz de volta o que foi entendido. O nome de uma pessoa traz
também os títulos dela, e `people` diz quem é (`{ id, name, photo }`).

Parâmetros:

- `q` (string, na query, obrigatório)
- `type` (string, na query)
- `section` (string, na query): valores: `home`, `movie`, `series`, `anime`, `tv`, `other`; Seção do app: `movie`, `series`, `anime`, `tv`, `other` ou `home` (filmes + séries + anime)
- `limit` (integer, na query): padrão `50`
- `save` (boolean, na query): padrão `True`; `false` não grava o termo no histórico (busca ao vivo, enquanto se digita)
- `quick` (boolean, na query): padrão `False`; `true` responde logo com o que já chegou; `pending` diz quantos catálogos faltam (peça de novo)

Respostas:

- `200`: Linhas por catálogo + lista mesclada, a que mais combina primeiro. `corrected` é o termo com os erros de digitação consertados (vazio se não houver); `understood`, o pedido entendido ("Filmes de terror dos anos 90", vazio quando é só um nome); `people`, as pessoas com esse nome; `late`, que os títulos do pedido ainda estão a caminho e o que veio só tem as palavras dele no nome

### `GET /api/search/suggest`

Sugestões a cada letra, sem esperar os add-ons  
Acesso: **usuário logado**

Procura nos títulos que o servidor já viu nos catálogos dos add-ons da pessoa. Aceita erro de digitação,
falta de acento e palavras juntas; entende o ano ("matrix 1999") e "filme"/"série" no meio do termo.
`phrases` completa um pedido que está sendo digitado: "filmes de te" → "Filmes de terror" (só com o TMDB
configurado, e nunca num perfil infantil).

Parâmetros:

- `q` (string, na query, obrigatório)
- `type` (string, na query)
- `section` (string, na query)
- `limit` (integer, na query): padrão `40`

Respostas:

- `200`: `{ query, items, corrected, phrases }`
- `400`: erro no formato padrão

### `GET /api/search/ideas`

Ideias de pedidos para mostrar antes de alguém digitar  
Acesso: **usuário logado**

Frases que a busca entende ("Comédias dos anos 90", "Filmes com Tom Hanks", "Parecidos com Matrix"), outras
a cada dia, com a da época na frente ("Filmes de Natal"). Num perfil infantil, só as de criança. Vazio sem o
TMDB configurado.

Respostas:

- `200`: `{ ideas: ["Filmes de Natal", …] }`

### `GET /api/search/history`

Buscas recentes  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `POST /api/search/history`

Grava um termo no histórico de buscas (sem buscar de novo)  
Acesso: **usuário logado**

Corpo (JSON):

- `q` (string, obrigatório): ex. `matrix`

Respostas:

- `204`: Gravado
- `400`: erro no formato padrão

### `DELETE /api/search/history`

Limpa o histórico de buscas  
Acesso: **usuário logado**

Com `q`, tira só esse termo do histórico; sem ele, limpa tudo.

Parâmetros:

- `q` (string, na query): ex. `matrix`

Respostas:

- `204`: OK

### `GET /api/meta/{type}/{id}`

Metadados (primeiro add-on da coleção que responder) + estado na biblioteca  
Acesso: **usuário logado**

Quando o TMDB está configurado, `details` traz a ficha em português (título, sinopse, elenco
com fotos, direção, classificação indicativa, trailer, logo, onde assistir); fica ausente se o
TMDB não responder a tempo ou não conhecer o título.

Parâmetros:

- `type` (string, na rota, obrigatório): ex. `movie`
- `id` (string, na rota, obrigatório): ex. `tt0111161`

Respostas:

- `200`: `{ meta, details?, library }`
- `404`: erro no formato padrão

### `GET /api/trending`

Em alta na semana (TMDB, pt-BR), o fundo da escolha de perfil  
Acesso: **usuário logado**

Respostas:

- `200`: `{items: [{title, type, year, backdrop, poster, overview, genres, position}]}`
- `503`: TMDB não configurado (`tmdb_disabled`)

### `GET /api/details/{type}/{id}`

Ficha do TMDB em pt-BR (capa, fundo, logo, sinopse, elenco, trailer, onde assistir)  
Acesso: **usuário logado**

`id` é um id IMDb (`tt…`) ou `tmdb:N`. A chave do TMDB fica no servidor
(`VISION_TMDB_KEY`, com reserva em `VISION_TMDB_KEY_RESERVE`) e nunca chega ao navegador.

Parâmetros:

- `type` (string, na rota, obrigatório): valores: `movie`, `series`
- `id` (string, na rota, obrigatório): ex. `tt0133093`

Respostas:

- `200`: Details
- `404`: erro no formato padrão
- `502`: TMDB indisponível
- `503`: TMDB desativado

### `GET /api/details/{type}/{id}/season/{season}`

Episódios de uma temporada pelo TMDB (títulos e sinopses em pt-BR, imagens, duração)  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório): valores: `series`
- `id` (string, na rota, obrigatório): ex. `tt0903747`
- `season` (integer, na rota, obrigatório): ex. `1`

Respostas:

- `200`: `{ episodes: [...] }`
- `404`: erro no formato padrão
- `502`: TMDB indisponível
- `503`: TMDB desativado

### `GET /api/trailers/{type}/{id}`

Trailers de um título, na ordem em que vale a pena tentar tocar  
Acesso: **usuário logado**

São vídeos do YouTube, conferidos um a um: o que saiu do ar ou que o canal não deixa abrir em outros
sites fica de fora. Os em português vêm primeiro e, entre eles, o dublado ou o legendado, conforme o
idioma de áudio do perfil.

Parâmetros:

- `type` (string, na rota, obrigatório): valores: `movie`, `series`
- `id` (string, na rota, obrigatório): ex. `tt0133093`
- `youtube` (string, na query): Vídeos do YouTube que a tela já conhece (os do add-on), separados por vírgula

Respostas:

- `200`: `{ trailers: [{ id, language }] }`, vazio quando não há nenhum
- `401`: erro no formato padrão

### `GET /api/streams/{type}/{id}`

Streams de todos os add-ons, com a melhor fonte já escolhida automaticamente  
Acesso: **usuário logado (com assinatura, se a cobrança estiver ligada)**

Para séries use o id do vídeo, ex. `tt0944947:1:1`.

**Escolha automática**: os add-ons são consultados na ordem do ranking do tipo de
conteúdo (o melhor primeiro); os que estão fora do ar são pulados (`skipped`); depois de
`VISION_STREAM_SOFT_TIMEOUT` a resposta sai com o que já foi encontrado e os lentos
terminam em segundo plano (`pending`). Cada stream tem `score` (0–100: ranking do add-on
45%, qualidade perto da preferida 35%, facilidade de tocar 20%) e `playable`.
`recommended` é a melhor fonte que toca no navegador e `alternatives` os índices das
próximas, para o player trocar sozinho se uma falhar. `routing.best` é o add-on líder do tipo.

**Canais (TV ao vivo)**: com `name` (nome do canal), o mesmo canal é procurado nos
outros add-ons da seção e os streams encontrados entram no fim da lista com `fallback`
(add-on, id e grau de semelhança do nome) — se o canal cair num add-on, o player segue em outro.
`fallbacks` diz quantos foram somados.

**Tamanho**: com `limit`, só as primeiras N fontes voltam (mais a recomendada e as
alternativas); `count` é o total depois dos filtros e `shown` quantas vieram. Um filme
popular passa de 1.800 torrents, e sem `limit` a resposta tem vários MB.

**Dublado ou legendado**: cada fonte de filme/série tem `audio` (`dublado` = áudio em
português: "dublado", "nacional", PT-BR, 🇧🇷 ou "dual áudio" sem outro par de idiomas;
`legendado` = áudio original, o player liga a legenda em português) e `label`, a linha
que o espectador vê ("Full HD · Dublado · 2,1 GB"). `audio.dublado` e `audio.legendado`
são os índices da melhor fonte de cada versão (-1 = nenhuma). A recomendada segue
`?audio=` ou a preferência `audioLanguage` (`pt-BR` = dublado, `original` = legendado),
e as alternativas ficam na mesma versão antes de trocar.

**Idiomas**: cada fonte também tem `lang`, o idioma do áudio (`pt-BR` = dublado,
`original` = legendado, ou `en`, `es`, `fr`, `it`, `de`, `ja`, `ko`, `hi`, `ru`, `zh`, `pt`
quando o nome da fonte cita o idioma) e `langs`, todos os idiomas de áudio que ela cita (uma
fonte multiáudio, 🇬🇧 / 🇪🇸 / 🇫🇷, tem vários: o player escolhe a faixa do arquivo no idioma
pedido). `languages.list` traz a melhor fonte de cada idioma (`lang`, `index`, `count`),
português e original primeiro; uma fonte feita para o idioma vale mais que uma multiáudio, e
`pt` some da lista quando há dublado. `?lang=` ou uma preferência `audioLanguage` com um desses
códigos escolhe a recomendada nesse idioma (sem ele, a original).

**Cliente**: só o super admin vê de onde vêm os vídeos (`sources: true`). Para os outros,
`addons` vem vazio, `routing.best` nulo, e cada fonte sai sem nome de add-on, nome do
arquivo, rastreador ou serviço de debrid; `addon.key` é um apelido opaco que o player
devolve em `/api/streams/report`.

Parâmetros:

- `type` (string, na rota, obrigatório): ex. `movie`
- `id` (string, na rota, obrigatório): ex. `tt0111161`
- `sort` (string, na query): valores: `auto`, `addon`, `quality`, `seeders`, `size`; padrão `auto`
- `quality` (string, na query): valores: `4K`, `1080p`, `720p`, `480p`
- `hideP2P` (boolean, na query)
- `name` (string, na query): nome do canal/estação para buscar o mesmo canal em outros add-ons
- `section` (string, na query): valores: `tv`; seção onde procurar o mesmo canal (padrão `tv`)
- `limit` (integer, na query): padrão `0`; máximo de fontes na resposta (0 = todas)
- `year` (integer, na query): ano do filme: arquivos que citam outro ano (a continuação num pacote) perdem pontos na escolha automática
- `audio` (string, na query): valores: `dublado`, `legendado`; versão preferida para a escolha automática (padrão: a das preferências)
- `lang` (string, na query): valores: `en`, `es`, `fr`, `it`, `de`, `ja`, `ko`, `hi`, `ru`, `zh`, `pt`; idioma do áudio preferido para a escolha automática

Respostas:

- `200`: OK

### `POST /api/streams/report`

O player informa se a fonte tocou (alimenta o ranking automático)  
Acesso: **usuário logado**

Só add-ons do sistema entram no ranking; relatos sobre outros add-ons são aceitos e ignorados. `addonKey` pode ser a chave do add-on ou o apelido opaco que o cliente recebeu.

Corpo (JSON):

- `addonKey` (string, obrigatório)
- `type` (string, obrigatório): ex. `movie`
- `ok` (boolean, obrigatório)

Respostas:

- `204`: Registrado
- `400`: erro no formato padrão

### `GET /api/subtitles/{type}/{id}`

Legendas de todos os add-ons (com vttUrl assinada), idiomas preferidos primeiro  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)
- `videoHash` (string, na query)
- `videoSize` (integer, na query)
- `filename` (string, na query)
- `lang` (string, na query): lista separada por vírgula, ex. pt-BR,en

Respostas:

- `200`: OK

### `GET /api/providers`

Os serviços de streaming para navegar no Início (Netflix, Prime Video, Disney+, Max, Apple TV+, Globoplay, Paramount+, Crunchyroll), com logo  
Acesso: **usuário logado**

Do TMDB, região BR. Lista vazia sem VISION_TMDB_KEY e nos perfis Kids.

Respostas:

- `200`: {providers: [{id, name, logo}]}

### `GET /api/providers/{id}/titles`

Os títulos mais populares de um serviço de streaming (20 por página), com o id do IMDb que os add-ons conhecem  
Acesso: **usuário logado**

Parâmetros:

- `id` (integer, na rota, obrigatório): id do serviço no TMDB
- `type` (string, na query): valores: `movie`, `series`; padrão `movie`
- `page` (integer, na query): padrão `1`

Respostas:

- `200`: {items: [{id, type, name, poster, background, releaseInfo, imdbRating, description}], hasMore}
- `403`: Perfil Kids
- `503`: TMDB não configurado

## Notificações

Avisos no celular (Web Push), mesmo com o app fechado: o perfil escolhe jogos e programas no guia da TV e recebe a notificação minutos antes; o toque abre o canal.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/tv/reminders` | usuário logado | Jogos e programas que o perfil pediu para ser avisado (os que não acabaram) |
| `POST` | `/api/tv/reminders` | usuário logado | Pedir o aviso de um jogo ou programa |
| `DELETE` | `/api/tv/reminders/{id}` | usuário logado | Tirar um aviso |
| `GET` | `/api/push` | usuário logado | Chave pública do servidor (VAPID) e quantos aparelhos o perfil tem |
| `POST` | `/api/push/subscribe` | usuário logado | Inscrever este aparelho (o corpo é a PushSubscription do navegador) |
| `POST` | `/api/push/unsubscribe` | usuário logado | Parar de avisar este perfil neste aparelho (os outros perfis continuam) |
| `POST` | `/api/push/test` | usuário logado | Mandar uma notificação de teste para os aparelhos do perfil |

### `GET /api/tv/reminders`

Jogos e programas que o perfil pediu para ser avisado (os que não acabaram)  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `POST /api/tv/reminders`

Pedir o aviso de um jogo ou programa  
Acesso: **usuário logado**

A notificação sai `tvReminderMinutes` minutos antes (ajuste do perfil, padrão 10) para os aparelhos
inscritos em `/api/push/subscribe`. Se o guia mudar o horário do programa, o aviso acompanha.
Repetir o pedido do mesmo canal e horário atualiza o que já existe.

Corpo (JSON):

- `channelType` (string, obrigatório): ex. `tv`
- `channelId` (string, obrigatório)
- `channelName` (string, obrigatório)
- `channelLogo` (string): https; aparece na notificação
- `title` (string, obrigatório)
- `start` (string, obrigatório)
- `end` (string, obrigatório)

Respostas:

- `201`: Criado
- `400`: dados inválidos
- `403`: perfil Kids
- `409`: já começou, ou o perfil já tem 100 avisos

### `DELETE /api/tv/reminders/{id}`

Tirar um aviso  
Acesso: **usuário logado**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `204`: Removido
- `404`: não existe neste perfil

### `GET /api/push`

Chave pública do servidor (VAPID) e quantos aparelhos o perfil tem  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `POST /api/push/subscribe`

Inscrever este aparelho (o corpo é a PushSubscription do navegador)  
Acesso: **usuário logado**

Só são aceitos os serviços dos navegadores: Google (FCM), Mozilla, Apple e Microsoft. O mesmo aparelho
pode servir a vários perfis da conta. No iPhone e no iPad, a Apple só libera com o app instalado na Tela
de Início (iOS 16.4 ou mais novo).

Corpo (JSON):

- `endpoint` (string, obrigatório)
- `keys` (object, obrigatório)

Respostas:

- `204`: Inscrito
- `400`: inscrição inválida

### `POST /api/push/unsubscribe`

Parar de avisar este perfil neste aparelho (os outros perfis continuam)  
Acesso: **usuário logado**

Corpo (JSON):

- `endpoint` (string, obrigatório)

Respostas:

- `204`: Removido

### `POST /api/push/test`

Mandar uma notificação de teste para os aparelhos do perfil  
Acesso: **usuário logado**

Respostas:

- `200`: `sent`: quantos aparelhos receberam
- `409`: nenhum aparelho inscrito
- `502`: o serviço de notificações não respondeu

## Comentários

Comentários embaixo de cada filme ou série, com o nome e o avatar do perfil. Perfis Kids não veem nem comentam.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/comments/{type}/{id}` | usuário logado | Comentários do título, os mais novos primeiro |
| `POST` | `/api/comments/{type}/{id}` | usuário logado | Comentar (com o nome e o avatar do perfil) |
| `DELETE` | `/api/comments/{id}` | usuário logado | Apagar um comentário (o próprio, ou qualquer um sendo administrador) |

### `GET /api/comments/{type}/{id}`

Comentários do título, os mais novos primeiro  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório): id do título (o da série, não o do episódio)
- `before` (integer, na query): id do comentário mais antigo já mostrado (próxima página)
- `limit` (integer, na query): padrão `20`

Respostas:

- `200`: {comments: [{id, author, avatar, text, spoiler, createdAt, mine, canDelete}], hasMore, total}; num perfil Kids, lista vazia e disabled: true

### `POST /api/comments/{type}/{id}`

Comentar (com o nome e o avatar do perfil)  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório): id do título (o da série, não o do episódio)

Corpo (JSON):

- `text` (string, obrigatório)
- `spoiler` (boolean): o app esconde o texto até a pessoa tocar

Respostas:

- `201`: {comment}
- `400`: erro no formato padrão
- `403`: Perfil Kids
- `429`: Um comentário a cada 15 segundos por perfil (Retry-After)

### `DELETE /api/comments/{id}`

Apagar um comentário (o próprio, ou qualquer um sendo administrador)  
Acesso: **usuário logado**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `204`: Apagado
- `404`: erro no formato padrão

## Biblioteca

Biblioteca, progresso de reprodução, continuar assistindo e episódios assistidos.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/library` | usuário logado | Itens da biblioteca |
| `GET` | `/api/library/continue-watching` | usuário logado | Continuar assistindo |
| `GET` | `/api/library/{type}/{id}` | usuário logado | Um item |
| `PUT` | `/api/library/{type}/{id}` | usuário logado | Adiciona à biblioteca |
| `DELETE` | `/api/library/{type}/{id}` | usuário logado | Remove (mantém histórico) ou apaga de vez com ?purge=true |
| `POST` | `/api/library/{type}/{id}/progress` | usuário logado | Progresso do player (tempos em milissegundos). 70% = assistido; 90% = terminou |
| `POST` | `/api/library/{type}/{id}/watched` | usuário logado | Marca o item (ou episódios) como assistido/não assistido |
| `POST` | `/api/library/{type}/{id}/dismiss` | usuário logado | Tira o item de "continuar assistindo" |
| `POST` | `/api/playback/heartbeat` | usuário logado | Aviso do player enquanto toca (a cada ~30 s); alimenta o painel |

### `GET /api/library`

Itens da biblioteca  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na query)
- `sort` (string, na query): valores: `lastwatched`, `name`, `added`, `timeswatched`
- `includeRemoved` (boolean, na query)
- `includeTemp` (boolean, na query)
- `limit` (integer, na query)
- `offset` (integer, na query)

Respostas:

- `200`: OK

### `GET /api/library/continue-watching`

Continuar assistindo  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/library/{type}/{id}`

Um item  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)

Respostas:

- `200`: OK
- `404`: erro no formato padrão

### `PUT /api/library/{type}/{id}`

Adiciona à biblioteca  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)

Corpo (JSON):

- objeto `MetaInput`

Respostas:

- `200`: OK

### `DELETE /api/library/{type}/{id}`

Remove (mantém histórico) ou apaga de vez com ?purge=true  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)
- `purge` (boolean, na query)

Respostas:

- `200`: Item marcado como removido
- `204`: Apagado

### `POST /api/library/{type}/{id}/progress`

Progresso do player (tempos em milissegundos). 70% = assistido; 90% = terminou  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)

Corpo (JSON):

- objeto `ProgressInput`

Respostas:

- `200`: OK

### `POST /api/library/{type}/{id}/watched`

Marca o item (ou episódios) como assistido/não assistido  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)

Respostas:

- `200`: OK

### `POST /api/library/{type}/{id}/dismiss`

Tira o item de "continuar assistindo"  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na rota, obrigatório)
- `id` (string, na rota, obrigatório)

Respostas:

- `200`: OK

### `POST /api/playback/heartbeat`

Aviso do player enquanto toca (a cada ~30 s); alimenta o painel  
Acesso: **usuário logado**

Soma o tempo assistido (no máximo 75 s por aviso, só com playing=true) na sessão de reprodução e no total do dia. Com ended=true a sessão sai de "assistindo agora". Com o arquivamento automático do Telegram ligado, o stream enviado entra na fila quando a pessoa chega a 20 s tocados (o maior entre `watched` e o tempo somado nos avisos); o envio segue até o fim mesmo que ela pare de assistir. Um título que já toca do canal na versão ouvida (dublada, original) não é enviado de novo.

Corpo (JSON):

- `sessionId` (string, obrigatório)
- `type` (string)
- `id` (string, obrigatório)
- `videoId` (string)
- `name` (string)
- `poster` (string)
- `source` (string): torrent, http, hls, telegram...
- `position` (number)
- `duration` (number)
- `playing` (boolean)
- `watched` (number): Segundos realmente tocados nesta reprodução (contagem do player)
- `ended` (boolean)
- `stream` (object): Stream Stremio em uso (opcional)
- `audio` (string): A versão que se está ouvindo (`pt-BR`, `original`, `es`...): a cópia do Telegram precisa ter esse áudio
- `original` (string): A língua original do título (TMDB: `en`, `ja`...), quando se sabe

Respostas:

- `204`: OK

## Configurações

Preferências do usuário: idiomas, qualidade, legendas, ordem das fontes.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/settings` | usuário logado | Preferências do usuário |
| `PATCH` | `/api/settings` | usuário logado | Altera preferências (merge) |
| `DELETE` | `/api/settings` | usuário logado | Restaura os padrões |

### `GET /api/settings`

Preferências do usuário  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `PATCH /api/settings`

Altera preferências (merge)  
Acesso: **usuário logado**

Corpo (JSON):

- objeto `Settings`

Respostas:

- `200`: OK

### `DELETE /api/settings`

Restaura os padrões  
Acesso: **usuário logado**

Respostas:

- `200`: OK

## Streaming

Reprodução: torrent via HTTP, proxy HTTP/HLS, legendas em WebVTT, transcodificação e torrents ativos.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `POST` | `/api/stream/resolve` | usuário logado (com assinatura, se a cobrança estiver ligada) | Gera URLs assinadas para qualquer stream (objeto Stremio, URL, magnet ou info hash) |
| `GET` | `/api/stream/torrents` | usuário logado | Torrents ativos no motor |
| `GET` | `/api/stream/torrents/{infoHash}` | usuário logado | Estatísticas de um torrent (peers, velocidade, arquivos) |
| `DELETE` | `/api/stream/torrents/{infoHash}` | admin | Remove o torrent e seus dados (admin) |
| `POST` | `/api/stream/torrents/{infoHash}/inspect` | usuário logado (com assinatura, se a cobrança estiver ligada) | Busca os metadados do torrent e lista os arquivos com URLs assinadas |
| `GET` | `/api/stream/torrents/{infoHash}/{fileIdx}/opensubhash` | usuário logado | Hash OpenSubtitles do arquivo (para legendas sincronizadas) |
| `GET` | `/api/stream/torrent/{infoHash}/{fileIdx}` | URL assinada | Mídia: arquivo do torrent via HTTP com Range (URL assinada) |
| `HEAD` | `/api/stream/torrent/{infoHash}/{fileIdx}` | URL assinada | Mídia: tamanho e tipo do arquivo do torrent, sem o conteúdo |
| `GET` | `/api/stream/proxy` | URL assinada | Mídia: proxy HTTP/HLS com cabeçalhos do add-on (URL assinada) |
| `HEAD` | `/api/stream/proxy` | URL assinada | Mídia: cabeçalhos da mídia via proxy, sem o conteúdo |
| `GET` | `/api/stream/subtitles.vtt` | URL assinada | Mídia: converte SRT/ASS/VTT (qualquer codificação, gzip) para WebVTT (URL assinada) |
| `GET` | `/api/stream/transcode` | URL assinada | Mídia: MP4 fragmentado via ffmpeg (URL assinada) |
| `GET` | `/api/stream/probe` | URL assinada | Mídia: ffprobe (codecs, faixas, duração) (URL assinada) |
| `GET` | `/api/stream/telegram/{id}` | URL assinada | Mídia: vídeo do arquivo do Telegram, por trechos (Range; URL assinada) |
| `HEAD` | `/api/stream/telegram/{id}` | URL assinada | Mídia: tamanho do vídeo do arquivo do Telegram |
| `GET` | `/api/stream/hls` | URL assinada | Mídia: inicia uma sessão HLS via ffmpeg para Safari/iPhone (URL assinada) |
| `GET` | `/api/stream/hls/{id}/{file}` | URL assinada | Mídia: playlist e segmentos de uma sessão HLS |
| `DELETE` | `/api/stream/hls/{id}` | URL assinada | Mídia: encerra uma sessão HLS (o player saiu) |

### `POST /api/stream/resolve`

Gera URLs assinadas para qualquer stream (objeto Stremio, URL, magnet ou info hash)  
Acesso: **usuário logado (com assinatura, se a cobrança estiver ligada)**

Corpo (JSON):

- `url` (string): ex. `magnet:?xt=urn:btih:...`
- `stream` (object)
- `videoId` (string): ex. `tt0944947:1:1`

Respostas:

- `200`: OK

### `GET /api/stream/torrents`

Torrents ativos no motor  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/stream/torrents/{infoHash}`

Estatísticas de um torrent (peers, velocidade, arquivos)  
Acesso: **usuário logado**

Parâmetros:

- `infoHash` (string, na rota, obrigatório)

Respostas:

- `200`: OK

### `DELETE /api/stream/torrents/{infoHash}`

Remove o torrent e seus dados (admin)  
Acesso: **admin**

Parâmetros:

- `infoHash` (string, na rota, obrigatório)

Respostas:

- `204`: OK

### `POST /api/stream/torrents/{infoHash}/inspect`

Busca os metadados do torrent e lista os arquivos com URLs assinadas  
Acesso: **usuário logado (com assinatura, se a cobrança estiver ligada)**

Parâmetros:

- `infoHash` (string, na rota, obrigatório)

Respostas:

- `200`: OK
- `504`: erro no formato padrão

### `GET /api/stream/torrents/{infoHash}/{fileIdx}/opensubhash`

Hash OpenSubtitles do arquivo (para legendas sincronizadas)  
Acesso: **usuário logado**

Parâmetros:

- `infoHash` (string, na rota, obrigatório)
- `fileIdx` (integer, na rota, obrigatório)

Respostas:

- `200`: OK

### `GET /api/stream/torrent/{infoHash}/{fileIdx}`

Mídia: arquivo do torrent via HTTP com Range (URL assinada)  
Acesso: **URL assinada**

Parâmetros:

- `infoHash` (string, na rota, obrigatório)
- `fileIdx` (integer, na rota, obrigatório): -1 escolhe o maior vídeo (ou o episódio s/e)
- `tr` (array, na query)
- `s` (integer, na query)
- `e` (integer, na query)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: Arquivo
- `206`: Parte do arquivo
- `403`: erro no formato padrão

### `HEAD /api/stream/torrent/{infoHash}/{fileIdx}`

Mídia: tamanho e tipo do arquivo do torrent, sem o conteúdo  
Acesso: **URL assinada**

Parâmetros:

- `infoHash` (string, na rota, obrigatório)
- `fileIdx` (integer, na rota, obrigatório)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: Cabeçalhos

### `GET /api/stream/proxy`

Mídia: proxy HTTP/HLS com cabeçalhos do add-on (URL assinada)  
Acesso: **URL assinada**

Parâmetros:

- `u` (string, na query, obrigatório)
- `h` (array, na query): cabeçalho de requisição Nome:valor
- `r` (array, na query): cabeçalho de resposta Nome:valor
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: Conteúdo

### `HEAD /api/stream/proxy`

Mídia: cabeçalhos da mídia via proxy, sem o conteúdo  
Acesso: **URL assinada**

Parâmetros:

- `u` (string, na query, obrigatório)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: Cabeçalhos

### `GET /api/stream/subtitles.vtt`

Mídia: converte SRT/ASS/VTT (qualquer codificação, gzip) para WebVTT (URL assinada)  
Acesso: **URL assinada**

Parâmetros:

- `from` (string, na query, obrigatório)
- `offset` (integer, na query): deslocamento em ms
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: text/vtt

### `GET /api/stream/transcode`

Mídia: MP4 fragmentado via ffmpeg (URL assinada)  
Acesso: **URL assinada**

Parâmetros:

- `src` (string, na query, obrigatório)
- `t` (number, na query): início em segundos
- `audio` (integer, na query): índice da faixa de áudio (padrão: a faixa padrão do arquivo)
- `lang` (string, na query): idioma do áudio (ex.: pt-BR, en, original); vale quando `audio` não vem (não assinado)
- `orig` (string, na query): idioma original do título, para `lang=original` (não assinado)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: video/mp4
- `429`: Servidor ocupado com outras conversões (as que só trocam o áudio têm um limite próprio

### `GET /api/stream/probe`

Mídia: ffprobe (codecs, faixas, duração) (URL assinada)  
Acesso: **URL assinada**

`picked` é o índice da faixa de áudio escolhida para `lang`/`orig`. Com `keyframes=1`, responde só `{keyframes: [segundos…], frames}`: os quadros-chave do vídeo, lidos do índice do arquivo (lista vazia quando ele não tem), e se há imagens deles. Com `frame=<segundos>`, responde um JPEG de 448×252 do quadro-chave mais perto daquele ponto, lendo só aquele quadro do arquivo (a prévia da barra de tempo na TV).

Parâmetros:

- `src` (string, na query, obrigatório)
- `lang` (string, na query): idioma do áudio (ex.: pt-BR, en, original); vale quando `audio` não vem (não assinado)
- `orig` (string, na query): idioma original do título, para `lang=original` (não assinado)
- `keyframes` (string, na query): `1`: a lista de quadros-chave, para a miniatura da barra de tempo (não assinado)
- `frame` (number, na query): a imagem deste ponto do vídeo, em segundos (não assinado)
- `near` (string, na query): com `frame`, `1`: só se for fácil; de um torrent, só o que já está na memória (não assinado)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: JSON ou, com `frame`, a imagem
- `404`: Com `frame`: não há imagem deste ponto

### `GET /api/stream/telegram/{id}`

Mídia: vídeo do arquivo do Telegram, por trechos (Range; URL assinada)  
Acesso: **URL assinada**

Parâmetros:

- `id` (integer, na rota, obrigatório)
- `audio` (integer, na query): a faixa de áudio que toca (0, sem nada, é a primeira: a dublada, quando há); sai como a primeira do arquivo, sem converter (não assinado)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: MP4
- `206`: Trecho
- `404`: Não está no arquivo (ou foi apagado do canal; volta para a fila)
- `503`: Arquivo do Telegram desligado

### `HEAD /api/stream/telegram/{id}`

Mídia: tamanho do vídeo do arquivo do Telegram  
Acesso: **URL assinada**

Parâmetros:

- `id` (integer, na rota, obrigatório)
- `audio` (integer, na query): a faixa de áudio que toca (0, sem nada, é a primeira: a dublada, quando há); sai como a primeira do arquivo, sem converter (não assinado)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: OK

### `GET /api/stream/hls`

Mídia: inicia uma sessão HLS via ffmpeg para Safari/iPhone (URL assinada)  
Acesso: **URL assinada**

Converte a fonte em HLS (segmentos MP4 fragmentados; HEVC marcado hvc1) e responde quando o primeiro segmento existe (até 2 min num torrent). O Safari exige pedidos por faixa de bytes, que o MP4 progressivo de /api/stream/transcode não atende. Devolve o id da sessão, a playlist (relativa à API), a duração e o ffprobe da fonte. A sessão fica na memória do servidor, que guarda só os últimos minutos: a linha `#VISION-FROM:<segundos>` da playlist diz desde onde. Para voltar antes disso, peça outra sessão com `t` e `replace`.

Parâmetros:

- `src` (string, na query, obrigatório)
- `t` (number, na query): Início em segundos (não assinado)
- `audio` (integer, na query): Faixa de áudio (não assinado)
- `lang` (string, na query): idioma do áudio (ex.: pt-BR, en, original); vale quando `audio` não vem (não assinado)
- `orig` (string, na query): idioma original do título, para `lang=original` (não assinado)
- `replace` (string, na query): Sessão que esta substitui (um salto no tempo)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: { id, playlist, duration, start, mode, probe }
- `429`: Servidor ocupado com outras conversões
- `502`: O ffmpeg não conseguiu ler a fonte
- `504`: A fonte não começou a tempo

### `GET /api/stream/hls/{id}/{file}`

Mídia: playlist e segmentos de uma sessão HLS  
Acesso: **URL assinada**

O id aleatório da sessão é a credencial; o Safari busca os arquivos por URL relativa.

Parâmetros:

- `id` (string, na rota, obrigatório)
- `file` (string, na rota, obrigatório): ex. `index.m3u8`

Respostas:

- `200`: OK
- `410`: A sessão terminou

### `DELETE /api/stream/hls/{id}`

Mídia: encerra uma sessão HLS (o player saiu)  
Acesso: **URL assinada**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `204`: Encerrada

## Admin

Administração: estatísticas, usuários e cache.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/admin/stats` | admin | Estatísticas do servidor |
| `GET` | `/api/admin/users` | admin | Usuários |
| `PATCH` | `/api/admin/users/{id}` | admin | Altera papel ou bloqueia |
| `DELETE` | `/api/admin/users/{id}` | admin | Exclui um usuário |
| `POST` | `/api/admin/cache/purge` | admin | Limpa o cache de respostas dos add-ons |

### `GET /api/admin/stats`

Estatísticas do servidor  
Acesso: **admin**

Respostas:

- `200`: OK

### `GET /api/admin/users`

Usuários  
Acesso: **admin**

Respostas:

- `200`: OK

### `PATCH /api/admin/users/{id}`

Altera papel ou bloqueia  
Acesso: **admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Corpo (JSON):

- `role` (string): valores: `admin`, `user`
- `disabled` (boolean)

Respostas:

- `200`: OK

### `DELETE /api/admin/users/{id}`

Exclui um usuário  
Acesso: **admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `204`: OK

### `POST /api/admin/cache/purge`

Limpa o cache de respostas dos add-ons  
Acesso: **admin**

Respostas:

- `200`: OK

## Mensagens

Chat de cada usuário com o suporte (os administradores): texto, fotos, áudios, vídeos curtos e documentos (até 15 MB), confirmação de leitura, "digitando…" e entrega na hora por Server-Sent Events (`GET /api/chat/events`). As rotas `/api/admin/chat/*` são a caixa de entrada do suporte.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/chat` | usuário logado | Mensagens da conversa com o suporte |
| `GET` | `/api/chat/summary` | usuário logado | Não lidas e se o suporte está online |
| `GET` | `/api/chat/events` | usuário logado | Eventos na hora (Server-Sent Events) |
| `POST` | `/api/chat/messages` | usuário logado | Envia uma mensagem ao suporte |
| `DELETE` | `/api/chat/messages/{id}` | usuário logado | Apaga uma mensagem própria (até 24 horas) |
| `POST` | `/api/chat/attachments` | usuário logado | Envia um arquivo (corpo cru, até 15 MB) |
| `GET` | `/api/chat/attachments/{id}` | usuário logado | Baixa um arquivo da conversa |
| `POST` | `/api/chat/read` | usuário logado | Marca as mensagens do suporte como lidas |
| `POST` | `/api/chat/typing` | usuário logado | Avisa o suporte que o usuário está digitando |
| `GET` | `/api/admin/chat/conversations` | admin | Caixa de entrada do suporte |
| `GET` | `/api/admin/chat/summary` | admin | Total de mensagens não lidas pelo suporte |
| `GET` | `/api/admin/chat/attachments/{id}` | admin | Baixa um arquivo de qualquer conversa |
| `DELETE` | `/api/admin/chat/messages/{id}` | admin | Apaga uma mensagem do suporte |
| `GET` | `/api/admin/chat/{userId}` | admin | Conversa com um usuário |
| `POST` | `/api/admin/chat/{userId}/messages` | admin | Responde (ou inicia) a conversa com um usuário |
| `POST` | `/api/admin/chat/{userId}/attachments` | admin | Envia um arquivo para a conversa (corpo cru, até 15 MB) |
| `POST` | `/api/admin/chat/{userId}/read` | admin | Marca a conversa como lida pelo suporte |
| `POST` | `/api/admin/chat/{userId}/typing` | admin | Avisa o usuário que o suporte está digitando |

### `GET /api/chat`

Mensagens da conversa com o suporte  
Acesso: **usuário logado**

Página em ordem de envio. `before`: as anteriores a esse id; `after`: as posteriores (até 200).

Parâmetros:

- `before` (integer, na query)
- `after` (integer, na query)
- `limit` (integer, na query): padrão `40`

Respostas:

- `200`: { messages: [ChatMessage], hasMore, readByUserUntil, readBySupportUntil, unread, supportOnline }

### `GET /api/chat/summary`

Não lidas e se o suporte está online  
Acesso: **usuário logado**

Para administradores, `unread` soma as mensagens não lidas de todas as conversas e `support` é true.

Respostas:

- `200`: { unread, supportOnline, support }

### `GET /api/chat/events`

Eventos na hora (Server-Sent Events)  
Acesso: **usuário logado**

Cada evento é um JSON em `data:`. Usuário: `hello`, `message` (nova, ou apagada), `read` (o suporte leu até `until`),
`typing`, `presence` (`supportOnline`). Administradores recebem também `admin-message`, `admin-read`
(`who`: user/support), `admin-typing` e `admin-presence` com o `userId` da conversa.

Respostas:

- `200`: text/event-stream

### `POST /api/chat/messages`

Envia uma mensagem ao suporte  
Acesso: **usuário logado**

`localId` (gerado pelo app) evita duplicar a mensagem quando o envio é repetido. Limite: 30 por minuto.

Corpo (JSON):

- objeto `ChatSend`

Respostas:

- `201`: { message: ChatMessage }
- `200`: Já enviada (mesmo localId): { message }
- `429`: Muitas mensagens seguidas

### `DELETE /api/chat/messages/{id}`

Apaga uma mensagem própria (até 24 horas)  
Acesso: **usuário logado**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `200`: { message: ChatMessage } (deleted: true)
- `409`: Mensagem antiga demais

### `POST /api/chat/attachments`

Envia um arquivo (corpo cru, até 15 MB)  
Acesso: **usuário logado**

O arquivo vai cru no corpo com o `Content-Type` dele. Cabeçalhos opcionais: `X-File-Name` (codificado como URL),
`X-Duration-Ms`, `X-Width`, `X-Height`. Depois mande a mensagem com o `attachmentId`. Limite: 60 por dia.

Respostas:

- `201`: { attachment: ChatAttachment }
- `413`: Arquivo grande demais

### `GET /api/chat/attachments/{id}`

Baixa um arquivo da conversa  
Acesso: **usuário logado**

Parâmetros:

- `id` (integer, na rota, obrigatório)
- `download` (boolean, na query)

Respostas:

- `200`: O arquivo
- `404`: Não encontrado

### `POST /api/chat/read`

Marca as mensagens do suporte como lidas  
Acesso: **usuário logado**

Corpo (JSON):

- `until` (integer): id da última mensagem vista (0 = todas)

Respostas:

- `200`: { ok, until }

### `POST /api/chat/typing`

Avisa o suporte que o usuário está digitando  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/admin/chat/conversations`

Caixa de entrada do suporte  
Acesso: **admin**

Parâmetros:

- `q` (string, na query): filtra por nome ou e-mail

Respostas:

- `200`: { conversations: [{ userId, name, email, lastAt, preview, lastFrom, lastId, unread, readByUserUntil, online }], unread }

### `GET /api/admin/chat/summary`

Total de mensagens não lidas pelo suporte  
Acesso: **admin**

Respostas:

- `200`: { unread }

### `GET /api/admin/chat/attachments/{id}`

Baixa um arquivo de qualquer conversa  
Acesso: **admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)
- `download` (boolean, na query)

Respostas:

- `200`: O arquivo

### `DELETE /api/admin/chat/messages/{id}`

Apaga uma mensagem do suporte  
Acesso: **admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `200`: { message: ChatMessage }

### `GET /api/admin/chat/{userId}`

Conversa com um usuário  
Acesso: **admin**

Parâmetros:

- `userId` (string, na rota, obrigatório)
- `before` (integer, na query)
- `after` (integer, na query)
- `limit` (integer, na query): padrão `40`

Respostas:

- `200`: { user, messages: [ChatMessage], hasMore, readByUserUntil, readBySupportUntil }

### `POST /api/admin/chat/{userId}/messages`

Responde (ou inicia) a conversa com um usuário  
Acesso: **admin**

Parâmetros:

- `userId` (string, na rota, obrigatório)

Corpo (JSON):

- objeto `ChatSend`

Respostas:

- `201`: { message: ChatMessage }

### `POST /api/admin/chat/{userId}/attachments`

Envia um arquivo para a conversa (corpo cru, até 15 MB)  
Acesso: **admin**

Parâmetros:

- `userId` (string, na rota, obrigatório)

Respostas:

- `201`: { attachment: ChatAttachment }

### `POST /api/admin/chat/{userId}/read`

Marca a conversa como lida pelo suporte  
Acesso: **admin**

Parâmetros:

- `userId` (string, na rota, obrigatório)

Corpo (JSON):

- `until` (integer)

Respostas:

- `200`: { ok, until }

### `POST /api/admin/chat/{userId}/typing`

Avisa o usuário que o suporte está digitando  
Acesso: **admin**

Parâmetros:

- `userId` (string, na rota, obrigatório)

Respostas:

- `200`: OK

## Assistir na TV

Jogar para a TV o que passa no celular e controlar a TV por ele. Com o Vision aberto na TV (mesma conta), ela mantém um pedido esperando em `POST /api/remote/tv`; o celular vê as TVs ligadas em `GET /api/remote/tvs` e manda comandos em `POST /api/remote/tvs/{id}`. Nada é guardado: tudo vive na memória enquanto a TV está ligada.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `POST` | `/api/remote/tv` | usuário logado | A TV diz que está ligada e espera comandos (até 25 s) |
| `POST` | `/api/remote/tv/state` | usuário logado | A TV conta o que mudou no player (ou que saiu) |
| `GET` | `/api/remote/tvs` | usuário logado | TVs da conta com o Vision aberto agora |
| `GET` | `/api/remote/tvs/{id}` | usuário logado | Acompanha uma TV |
| `POST` | `/api/remote/tvs/{id}` | usuário logado | Manda um comando para a TV |

### `POST /api/remote/tv`

A TV diz que está ligada e espera comandos (até 25 s)  
Acesso: **usuário logado**

Responde assim que há comandos ou quando alguém abre o controle. `after` é o número do último comando recebido: os que vierem depois dele chegam de novo até a TV confirmar. Quem fecha a conexão sai da lista na hora.

Corpo (JSON):

- `id` (string, obrigatório): Identificador que a TV guarda (8 a 64 letras, números, `-` ou `_`).
- `name` (string): Nome escolhido na TV (até 24 letras); vazio usa a marca.
- `after` (integer)
- `state` (object): O que está passando, para o celular mostrar (até 8 KB).

Respostas:

- `200`: Comandos (ou uma lista vazia)
- `400`: erro no formato padrão
- `429`: erro no formato padrão

### `POST /api/remote/tv/state`

A TV conta o que mudou no player (ou que saiu)  
Acesso: **usuário logado**

Corpo (JSON):

- `id` (string, obrigatório)
- `state` (object)
- `left` (boolean): O app fechou ou foi para o fundo: sai da lista.

Respostas:

- `200`: OK
- `204`: Saiu da lista

### `GET /api/remote/tvs`

TVs da conta com o Vision aberto agora  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/remote/tvs/{id}`

Acompanha uma TV  
Acesso: **usuário logado**

Parâmetros:

- `id` (string, na rota, obrigatório)
- `rev` (integer, na query): O `rev` da última resposta: espera (até 25 s) algo mudar.

Respostas:

- `200`: OK
- `404`: erro no formato padrão

### `POST /api/remote/tvs/{id}`

Manda um comando para a TV  
Acesso: **usuário logado**

`play` abre um título do ponto `position` (`play` é o que o player do app abre, até 128 KB); os outros mexem no que está passando. O título continua no perfil de quem mandou. Espera até 6 s a TV receber: com `taken: false` o comando foi retirado e não acontece depois.

Parâmetros:

- `id` (string, na rota, obrigatório)

Corpo (JSON):

- `type` (string, obrigatório): valores: `play`, `pause`, `resume`, `seek`, `skip`, `next`, `stop`
- `position` (number): Segundos (`play` e `seek`).
- `seconds` (number): Quanto pular, para a frente ou para trás (`skip`).
- `play` (object)

Respostas:

- `200`: OK
- `400`: erro no formato padrão
- `404`: erro no formato padrão

## Super Admin

Add-ons do sistema (ativos para todos), status de cada um, ranking automático do melhor add-on por tipo de conteúdo e verificação do catálogo. Somente a conta definida na stack (VISION_SUPERADMIN_EMAIL / VISION_SUPERADMIN_PASSWORD).

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/superadmin/addons` | super admin | Add-ons do sistema com status (HTTP, latência, teste de streams, disponibilidade) |
| `POST` | `/api/superadmin/addons` | super admin | Ativa um add-on para todos |
| `PUT` | `/api/superadmin/addons/order` | super admin | Ordem dos add-ons do sistema (o primeiro com meta responde os detalhes) |
| `POST` | `/api/superadmin/addons/check` | super admin | Verifica todos os add-ons do sistema agora |
| `GET` | `/api/superadmin/addons/{key}` | super admin | Um add-on do sistema |
| `PATCH` | `/api/superadmin/addons/{key}` | super admin | Ativa/desativa, anota, troca a URL (add-on reconfigurado) ou fixa a seção do app |
| `DELETE` | `/api/superadmin/addons/{key}` | super admin | Remove um add-on do sistema |
| `POST` | `/api/superadmin/addons/{key}/check` | super admin | Verifica um add-on agora |
| `GET` | `/api/superadmin/routing` | super admin | Melhor add-on agora, por tipo de conteúdo (ranking automático) |
| `POST` | `/api/superadmin/routing/reset` | super admin | Zera as medições (o ranking recomeça) |
| `GET` | `/api/superadmin/catalog/check` | super admin | Resultado/progresso da verificação do catálogo inteiro |
| `POST` | `/api/superadmin/catalog/check` | super admin | Inicia (em segundo plano) a verificação de todos os add-ons do catálogo |

### `GET /api/superadmin/addons`

Add-ons do sistema com status (HTTP, latência, teste de streams, disponibilidade)  
Acesso: **super admin**

Respostas:

- `200`: { summary: { total, enabled, online, degraded, offline, unknown, lastCheckAt, checkIntervalSecs }, addons: [SystemAddon] }
- `403`: Não é o super admin

### `POST /api/superadmin/addons`

Ativa um add-on para todos  
Acesso: **super admin**

Informe a URL do manifest ou o id do catálogo. O manifest precisa responder; em seguida o add-on é verificado.

Corpo (JSON):

- `transportUrl` (string)
- `registryId` (string)
- `note` (string)

Respostas:

- `201`: SystemAddon
- `409`: Já é um add-on do sistema
- `422`: manifest_unavailable / self_hosted_addon

### `PUT /api/superadmin/addons/order`

Ordem dos add-ons do sistema (o primeiro com meta responde os detalhes)  
Acesso: **super admin**

Corpo (JSON):

- `keys` (lista de string, obrigatório)

Respostas:

- `200`: Lista atualizada

### `POST /api/superadmin/addons/check`

Verifica todos os add-ons do sistema agora  
Acesso: **super admin**

Respostas:

- `200`: Lista com o status atualizado

### `GET /api/superadmin/addons/{key}`

Um add-on do sistema  
Acesso: **super admin**

Parâmetros:

- `key` (string, na rota, obrigatório)

Respostas:

- `200`: SystemAddon

### `PATCH /api/superadmin/addons/{key}`

Ativa/desativa, anota, troca a URL (add-on reconfigurado) ou fixa a seção do app  
Acesso: **super admin**

Parâmetros:

- `key` (string, na rota, obrigatório)

Corpo (JSON):

- `enabled` (boolean)
- `note` (string)
- `transportUrl` (string)
- `section` (string): valores: ``, `movie`, `series`, `anime`, `tv`, `other`; Seção do app onde os catálogos aparecem; vazio = automático

Respostas:

- `200`: SystemAddon
- `409`: Add-on protegido (Cinemeta) não pode ser desativado

### `DELETE /api/superadmin/addons/{key}`

Remove um add-on do sistema  
Acesso: **super admin**

Parâmetros:

- `key` (string, na rota, obrigatório)

Respostas:

- `204`: OK
- `409`: Add-on protegido

### `POST /api/superadmin/addons/{key}/check`

Verifica um add-on agora  
Acesso: **super admin**

Parâmetros:

- `key` (string, na rota, obrigatório)

Respostas:

- `200`: SystemAddon

### `GET /api/superadmin/routing`

Melhor add-on agora, por tipo de conteúdo (ranking automático)  
Acesso: **super admin**

Para cada tipo (filme, série, anime, TV ao vivo...): o líder atual,
o ranking com as medições (nota 0–100, latência, respostas OK, fontes, qualidade,
reprodução, disjuntor) e as trocas automáticas recentes. A nota vem das buscas reais,
das verificações periódicas e dos relatos do player.

Respostas:

- `200`: { kinds: [{ kind, label, best, ranking }], changes, settings }

### `POST /api/superadmin/routing/reset`

Zera as medições (o ranking recomeça)  
Acesso: **super admin**

Respostas:

- `204`: OK

### `GET /api/superadmin/catalog/check`

Resultado/progresso da verificação do catálogo inteiro  
Acesso: **super admin**

Respostas:

- `200`: { running, startedAt, checkedAt, done, total, online, byCategory: { categoria: [no ar, total] }, items }

### `POST /api/superadmin/catalog/check`

Inicia (em segundo plano) a verificação de todos os add-ons do catálogo  
Acesso: **super admin**

Respostas:

- `202`: { started, status }

## Painel

Painel separado do super admin (`/admin`): números, gráficos, saúde do servidor, contas (com entrar como o cliente), acessos, sessões, reprodução, erros e atualização. Com a verificação em duas etapas ligada, estas rotas pedem o cabeçalho `X-Vision-2FA` (o `token` devolvido por `/api/superadmin/2fa/verify`); sem ele respondem 403 `2fa` (ou `2fa_setup` quando VISION_ADMIN_2FA_REQUIRED=true e o app ainda não foi ativado).

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/superadmin/2fa` | super admin | Estado da verificação em duas etapas (ligada, conferida neste aparelho, aparelhos lembrados) |
| `POST` | `/api/superadmin/2fa/setup` | super admin | Gera o segredo e o link otpauth:// do QR code (ainda não liga) |
| `POST` | `/api/superadmin/2fa/enable` | super admin | Liga com o primeiro código; devolve o token e os 10 códigos de recuperação |
| `POST` | `/api/superadmin/2fa/verify` | super admin | Confere um código (ou de recuperação) e devolve o token para X-Vision-2FA |
| `POST` | `/api/superadmin/2fa/recovery-codes` | super admin | Gera novos códigos de recuperação (os antigos deixam de valer) |
| `POST` | `/api/superadmin/2fa/disable` | super admin | Desliga a verificação (pede um código) |
| `DELETE` | `/api/superadmin/2fa/devices` | super admin | Esquece todos os aparelhos lembrados |
| `DELETE` | `/api/superadmin/2fa/devices/{id}` | super admin | Esquece um aparelho lembrado |
| `GET` | `/api/superadmin/overview` | super admin | Números do painel: contas, assistindo agora, acessos, erros, títulos mais vistos, add-ons, Telegram |
| `GET` | `/api/superadmin/charts` | super admin | Séries por dia (cadastros, logins, falhas, horas, espectadores, erros) e o período anterior |
| `GET` | `/api/superadmin/monitor` | super admin | Saúde do servidor: banco, memória, disco, carga, torrents, ffmpeg, cache, quem assiste |
| `GET` | `/api/superadmin/users` | super admin | Contas com sessões, horas em 30 dias, perfis e quem assiste agora |
| `POST` | `/api/superadmin/users` | super admin | Cria uma conta |
| `GET` | `/api/superadmin/users/{id}` | super admin | Ficha da conta: perfis, sessões, logins, reprodução, uso por dia, biblioteca, conversa |
| `PATCH` | `/api/superadmin/users/{id}` | super admin | Altera nome, e-mail, papel, senha ou bloqueia |
| `DELETE` | `/api/superadmin/users/{id}` | super admin | Apaga a conta e todos os dados |
| `POST` | `/api/superadmin/users/{id}/impersonate` | super admin | Entrar como o cliente: devolve um par de tokens da conta (a sessão fica marcada) |
| `POST` | `/api/superadmin/users/{id}/sessions/revoke` | super admin | Encerra todas as sessões da conta |
| `GET` | `/api/superadmin/sessions` | super admin | Sessões ativas (um aparelho por linha) |
| `DELETE` | `/api/superadmin/sessions/{id}` | super admin | Encerra uma sessão |
| `GET` | `/api/superadmin/logins` | super admin | Tentativas de login (certas e erradas) e falhas por IP |
| `GET` | `/api/superadmin/playback` | super admin | Reproduções recentes (ou só as de agora) |
| `GET` | `/api/superadmin/errors` | super admin | Erros do servidor, do app e da reprodução |
| `DELETE` | `/api/superadmin/errors` | super admin | Apaga todos os erros |
| `DELETE` | `/api/superadmin/errors/{id}` | super admin | Apaga um erro |
| `GET` | `/api/superadmin/update` | super admin | Versão rodando e a última publicada nos pacotes do GitHub (ghcr.io) |
| `POST` | `/api/superadmin/update` | super admin | Atualiza agora (pede ao vision-updater ou chama o webhook) |
| `PATCH` | `/api/superadmin/update` | super admin | Liga ou desliga a atualização sozinha |
| `GET` | `/api/superadmin/plans` | super admin | Todos os planos, com quantos assinantes cada um tem |
| `POST` | `/api/superadmin/plans` | super admin | Cria um plano |
| `PATCH` | `/api/superadmin/plans/{id}` | super admin | Muda um plano (quem já paga continua com o valor dele) |
| `DELETE` | `/api/superadmin/plans/{id}` | super admin | Apaga um plano; com histórico, só tira da venda |
| `GET` | `/api/superadmin/subscriptions` | super admin | Assinaturas, da mais nova para a mais antiga |
| `POST` | `/api/superadmin/subscriptions` | super admin | Dá uma assinatura a uma conta |
| `PATCH` | `/api/superadmin/subscriptions/{id}` | super admin | Muda uma assinatura (suspender, cancelar, reativar, datas, plano, valor) |
| `DELETE` | `/api/superadmin/subscriptions/{id}` | super admin | Apaga uma assinatura |
| `POST` | `/api/superadmin/subscriptions/{id}/renew` | super admin | Soma dias à assinatura e a reativa |
| `GET` | `/api/superadmin/payments` | super admin | Os últimos 300 pagamentos (sem os Pix que não foram pagos) |
| `GET` | `/api/superadmin/billing` | super admin | Configuração da cobrança (o Access Token nunca volta inteiro) |
| `PATCH` | `/api/superadmin/billing` | super admin | Salva o Access Token, a assinatura secreta do webhook e os dias de teste |
| `POST` | `/api/superadmin/billing/check` | super admin | Confere de novo o token salvo |
| `POST` | `/api/superadmin/billing/test-pix` | super admin | Gera um Pix de verdade de R$ 1,00 para testar (não libera dias) |
| `GET` | `/api/superadmin/billing/test-pix/{id}` | super admin | Situação do Pix de teste no Mercado Pago |

### `GET /api/superadmin/2fa`

Estado da verificação em duas etapas (ligada, conferida neste aparelho, aparelhos lembrados)  
Acesso: **super admin**

Respostas:

- `200`: OK

### `POST /api/superadmin/2fa/setup`

Gera o segredo e o link otpauth:// do QR code (ainda não liga)  
Acesso: **super admin**

Respostas:

- `200`: { secret, uri }

### `POST /api/superadmin/2fa/enable`

Liga com o primeiro código; devolve o token e os 10 códigos de recuperação  
Acesso: **super admin**

Corpo (JSON):

- `code` (string)
- `remember` (boolean): Não pedir de novo neste aparelho

Respostas:

- `200`: Estado com token e recoveryCodes
- `400`: Código errado ou vencido (2fa_wrong). Não é 401: a sessão continua valendo.

### `POST /api/superadmin/2fa/verify`

Confere um código (ou de recuperação) e devolve o token para X-Vision-2FA  
Acesso: **super admin**

Corpo (JSON):

- `code` (string)
- `remember` (boolean): Não pedir de novo neste aparelho

Respostas:

- `200`: Estado com token
- `400`: Código errado ou vencido (2fa_wrong). Não é 401: a sessão continua valendo.

### `POST /api/superadmin/2fa/recovery-codes`

Gera novos códigos de recuperação (os antigos deixam de valer)  
Acesso: **super admin**

Respostas:

- `200`: { recoveryCodes }

### `POST /api/superadmin/2fa/disable`

Desliga a verificação (pede um código)  
Acesso: **super admin**

Corpo (JSON):

- `code` (string)

Respostas:

- `200`: OK
- `400`: Código errado ou vencido (2fa_wrong)

### `DELETE /api/superadmin/2fa/devices`

Esquece todos os aparelhos lembrados  
Acesso: **super admin**

Respostas:

- `200`: OK

### `DELETE /api/superadmin/2fa/devices/{id}`

Esquece um aparelho lembrado  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `200`: OK

### `GET /api/superadmin/overview`

Números do painel: contas, assistindo agora, acessos, erros, títulos mais vistos, add-ons, Telegram  
Acesso: **super admin**

Respostas:

- `200`: OK

### `GET /api/superadmin/charts`

Séries por dia (cadastros, logins, falhas, horas, espectadores, erros) e o período anterior  
Acesso: **super admin**

Parâmetros:

- `days` (integer, na query): padrão `30`

Respostas:

- `200`: OK

### `GET /api/superadmin/monitor`

Saúde do servidor: banco, memória, disco, carga, torrents, ffmpeg, cache, quem assiste  
Acesso: **super admin**

Respostas:

- `200`: OK

### `GET /api/superadmin/users`

Contas com sessões, horas em 30 dias, perfis e quem assiste agora  
Acesso: **super admin**

Parâmetros:

- `q` (string, na query)
- `filter` (string, na query): valores: `admins`, `blocked`, `watching`, `inactive`, `new`

Respostas:

- `200`: OK

### `POST /api/superadmin/users`

Cria uma conta  
Acesso: **super admin**

Corpo (JSON):

- `email` (string)
- `name` (string)
- `password` (string)
- `role` (string): valores: `admin`, `user`

Respostas:

- `201`: Criada

### `GET /api/superadmin/users/{id}`

Ficha da conta: perfis, sessões, logins, reprodução, uso por dia, biblioteca, conversa  
Acesso: **super admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `200`: OK

### `PATCH /api/superadmin/users/{id}`

Altera nome, e-mail, papel, senha ou bloqueia  
Acesso: **super admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Corpo (JSON):

- `name` (string)
- `email` (string)
- `role` (string): valores: `admin`, `user`
- `password` (string)
- `disabled` (boolean)

Respostas:

- `200`: OK

### `DELETE /api/superadmin/users/{id}`

Apaga a conta e todos os dados  
Acesso: **super admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `204`: OK

### `POST /api/superadmin/users/{id}/impersonate`

Entrar como o cliente: devolve um par de tokens da conta (a sessão fica marcada)  
Acesso: **super admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `200`: TokenPair

### `POST /api/superadmin/users/{id}/sessions/revoke`

Encerra todas as sessões da conta  
Acesso: **super admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `204`: OK

### `GET /api/superadmin/sessions`

Sessões ativas (um aparelho por linha)  
Acesso: **super admin**

Parâmetros:

- `user` (string, na query)

Respostas:

- `200`: OK

### `DELETE /api/superadmin/sessions/{id}`

Encerra uma sessão  
Acesso: **super admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `204`: OK

### `GET /api/superadmin/logins`

Tentativas de login (certas e erradas) e falhas por IP  
Acesso: **super admin**

Parâmetros:

- `user` (string, na query)
- `failed` (boolean, na query)
- `q` (string, na query)
- `days` (integer, na query)

Respostas:

- `200`: OK

### `GET /api/superadmin/playback`

Reproduções recentes (ou só as de agora)  
Acesso: **super admin**

Parâmetros:

- `user` (string, na query)
- `now` (boolean, na query)

Respostas:

- `200`: OK

### `GET /api/superadmin/errors`

Erros do servidor, do app e da reprodução  
Acesso: **super admin**

Parâmetros:

- `kind` (string, na query): valores: `servidor`, `app`, `reproducao`

Respostas:

- `200`: OK

### `DELETE /api/superadmin/errors`

Apaga todos os erros  
Acesso: **super admin**

Respostas:

- `204`: OK

### `DELETE /api/superadmin/errors/{id}`

Apaga um erro  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `204`: OK

### `GET /api/superadmin/update`

Versão rodando e a última publicada nos pacotes do GitHub (ghcr.io)  
Acesso: **super admin**

Lê as tags da imagem `VISION_UPDATE_IMAGE` (padrão `ghcr.io/dhqdev/vision-api`) e pega a maior versão X.Y.Z. O que muda vem das releases do GitHub (`VISION_UPDATE_REPO`): `releases` traz todas as versões mais novas que a rodando (da mais nova para a mais velha), cada uma com as seções das notas (`sections: [{ title, items: [{ text, commit }] }]`), e `installed` a da versão rodando. `mode` diz como aplicar: `atualizador` (o serviço vision-updater da stack está rodando), `webhook` (VISION_UPDATE_WEBHOOK) ou vazio. `auto`: aplica sozinho quando sai versão nova. `updater.version` é a versão do script do vision-updater e `updater.outdated` diz que ele é antigo (atualiza, mas não limpa o Docker); `updaterService` é o serviço atual para colar na stack (o mesmo de `deploy/swarm/vision.yml`).

Parâmetros:

- `refresh` (boolean, na query): Consulta o registro agora (senão usa o resultado de até 2 min atrás)

Respostas:

- `200`: { current, latest, available, dev, error, checkedAt, image, mode, canUpdate, auto, updater: { alive, pending, last, version, outdated }, releases, installed, updaterService }

### `POST /api/superadmin/update`

Atualiza agora (pede ao vision-updater ou chama o webhook)  
Acesso: **super admin**

O vision-updater baixa as imagens novas, reinicia o web e a API e depois limpa o que ficou sem uso no Docker: contêineres parados, imagens sem uso, volumes anônimos sem uso (Docker 23+; volumes com nome, como o vision_data, nunca) e o cache de build. O resultado aparece em `updater.last.message`.

Respostas:

- `202`: Pedido enviado
- `409`: Sem o serviço vision-updater nem webhook (no_updater)

### `PATCH /api/superadmin/update`

Liga ou desliga a atualização sozinha  
Acesso: **super admin**

Corpo (JSON):

- `auto` (boolean)

Respostas:

- `200`: O mesmo de GET

### `GET /api/superadmin/plans`

Todos os planos, com quantos assinantes cada um tem  
Acesso: **super admin**

Respostas:

- `200`: OK

### `POST /api/superadmin/plans`

Cria um plano  
Acesso: **super admin**

Corpo (JSON):

- `name` (string)
- `description` (string)
- `priceCents` (integer)
- `durationDays` (integer)
- `active` (boolean)

Respostas:

- `201`: O plano
- `400`: Dados inválidos

### `PATCH /api/superadmin/plans/{id}`

Muda um plano (quem já paga continua com o valor dele)  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Corpo (JSON):

- `name` (string)
- `description` (string)
- `priceCents` (integer)
- `durationDays` (integer)
- `active` (boolean)

Respostas:

- `200`: O plano
- `404`: Não existe

### `DELETE /api/superadmin/plans/{id}`

Apaga um plano; com histórico, só tira da venda  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `200`: deactivated diz se só saiu da venda

### `GET /api/superadmin/subscriptions`

Assinaturas, da mais nova para a mais antiga  
Acesso: **super admin**

Parâmetros:

- `userId` (string, na query)

Respostas:

- `200`: OK

### `POST /api/superadmin/subscriptions`

Dá uma assinatura a uma conta  
Acesso: **super admin**

Corpo (JSON):

- `userId` (string)
- `planId` (integer): 0 = sem plano
- `status` (string): valores: `active`, `suspended`, `cancelled`
- `startsAt` (integer)
- `expiresAt` (integer)
- `days` (integer): Conta a partir do início
- `lifetime` (boolean): Não vence
- `priceCents` (integer)
- `note` (string)

Respostas:

- `201`: A assinatura
- `404`: Conta não encontrada

### `PATCH /api/superadmin/subscriptions/{id}`

Muda uma assinatura (suspender, cancelar, reativar, datas, plano, valor)  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Corpo (JSON):

- `planId` (integer): 0 = sem plano
- `status` (string): valores: `active`, `suspended`, `cancelled`
- `startsAt` (integer)
- `expiresAt` (integer)
- `days` (integer): Conta a partir do início
- `lifetime` (boolean): Não vence
- `priceCents` (integer)
- `note` (string)

Respostas:

- `200`: A assinatura
- `400`: Dados inválidos

### `DELETE /api/superadmin/subscriptions/{id}`

Apaga uma assinatura  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `204`: Apagada

### `POST /api/superadmin/subscriptions/{id}/renew`

Soma dias à assinatura e a reativa  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Corpo (JSON):

- `days` (integer): Sem ele, a duração do plano

Respostas:

- `200`: A assinatura

### `GET /api/superadmin/payments`

Os últimos 300 pagamentos (sem os Pix que não foram pagos)  
Acesso: **super admin**

Parâmetros:

- `userId` (string, na query)
- `status` (string, na query): valores: `pending`, `approved`, `refused`, `expired`

Respostas:

- `200`: OK

### `GET /api/superadmin/billing`

Configuração da cobrança (o Access Token nunca volta inteiro)  
Acesso: **super admin**

Respostas:

- `200`: OK

### `PATCH /api/superadmin/billing`

Salva o Access Token, a assinatura secreta do webhook e os dias de teste  
Acesso: **super admin**

O token é conferido no Mercado Pago antes de salvar. Token vazio desliga a cobrança e libera todos.

Corpo (JSON):

- `token` (string): Access Token de produção (APP_USR-…)
- `secret` (string)
- `trialDays` (integer): 0 = sem teste grátis (padrão 1)

Respostas:

- `200`: A configuração
- `400`: Token recusado ou Public Key no lugar dele

### `POST /api/superadmin/billing/check`

Confere de novo o token salvo  
Acesso: **super admin**

Respostas:

- `200`: A configuração, com account ou error

### `POST /api/superadmin/billing/test-pix`

Gera um Pix de verdade de R$ 1,00 para testar (não libera dias)  
Acesso: **super admin**

Respostas:

- `200`: id, code e expiresAt
- `424`: O Mercado Pago recusou ou não respondeu

### `GET /api/superadmin/billing/test-pix/{id}`

Situação do Pix de teste no Mercado Pago  
Acesso: **super admin**

Parâmetros:

- `id` (string, na rota, obrigatório)

Respostas:

- `200`: status

## Telegram

Arquivo de vídeos num canal do Telegram (MTProto como bot): fila de envio, ajustes, reenviar e apagar. O vídeo arquivado aparece em primeiro lugar na lista de fontes do título, uma vez para cada versão que tem (dublada, original), e toca de `/api/stream/telegram/{id}`, puxando do Telegram só o trecho pedido. Exige VISION_TELEGRAM_BOT_TOKEN, VISION_TELEGRAM_CHANNEL_ID, VISION_TELEGRAM_API_ID e VISION_TELEGRAM_API_HASH. Arquive somente conteúdo próprio ou cujo contrato permita armazenamento e redistribuição.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/superadmin/telegram` | super admin | Arquivo do Telegram: configuração, ajustes, fila com progresso, arquivados e falhas |
| `PATCH` | `/api/superadmin/telegram` | super admin | Ajustes: ligado, limites de velocidade (sempre e com alguém assistindo), automático, menu do bot, converter outros formatos |
| `PUT` | `/api/superadmin/telegram/credentials` | super admin | Salva o bot, o canal e o api_id/api_hash digitados no painel |
| `POST` | `/api/superadmin/telegram/check` | super admin | Testa a conexão com o canal |
| `POST` | `/api/superadmin/telegram/files` | super admin | Põe um título na fila de envio (com o stream de onde sai) |
| `POST` | `/api/superadmin/telegram/files/{id}/retry` | super admin | Envia de novo |
| `DELETE` | `/api/superadmin/telegram/files/{id}` | super admin | Tira do arquivo (e apaga a mensagem do canal) |

### `GET /api/superadmin/telegram`

Arquivo do Telegram: configuração, ajustes, fila com progresso, arquivados e falhas  
Acesso: **super admin**

Respostas:

- `200`: OK

### `PATCH /api/superadmin/telegram`

Ajustes: ligado, limites de velocidade (sempre e com alguém assistindo), automático, menu do bot, converter outros formatos  
Acesso: **super admin**

Corpo (JSON):

- `enabled` (boolean)
- `limitMbps` (integer)
- `watchLimitMbps` (integer): Limite do envio enquanto alguém assiste (0 = sem limite; padrão 20)
- `auto` (boolean)
- `bot` (boolean)
- `convert` (boolean): Converte para H.264 vídeo que não é H.264 nem HEVC (pesado; padrão desligado: a fonte não é guardada)

Respostas:

- `200`: OK

### `PUT /api/superadmin/telegram/credentials`

Salva o bot, o canal e o api_id/api_hash digitados no painel  
Acesso: **super admin**

Confere com o Telegram antes de salvar (o token é de um bot, o bot vê o canal e é administrador com permissão de publicar e apagar), guarda no banco e reconecta na hora, sem reiniciar o servidor. Campo vazio mantém o valor atual; `clear: true` desconecta. Depois de salvo pelo painel, as variáveis `VISION_TELEGRAM_*` da stack deixam de valer. O token e o api_hash nunca voltam nas respostas (só uma pista em `credentials`).

Corpo (JSON):

- `botToken` (string)
- `channelId` (string): ex. `-1001234567890`
- `apiId` (integer)
- `apiHash` (string)
- `clear` (boolean)

Respostas:

- `200`: Resumo do Telegram (o mesmo de GET /api/superadmin/telegram)
- `422`: Credencial inválida (telegram_invalid), com a explicação em português
- `502`: O Telegram não respondeu

### `POST /api/superadmin/telegram/check`

Testa a conexão com o canal  
Acesso: **super admin**

Respostas:

- `200`: OK

### `POST /api/superadmin/telegram/files`

Põe um título na fila de envio (com o stream de onde sai)  
Acesso: **super admin**

Corpo (JSON):

- `type` (string)
- `id` (string)
- `videoId` (string)
- `title` (string)
- `category` (string)
- `poster` (string)
- `original` (string): A língua original do título (TMDB: `en`, `ja`...), quando se sabe
- `stream` (object)

Respostas:

- `202`: Na fila

### `POST /api/superadmin/telegram/files/{id}/retry`

Envia de novo  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `204`: OK

### `DELETE /api/superadmin/telegram/files/{id}`

Tira do arquivo (e apaga a mensagem do canal)  
Acesso: **super admin**

Parâmetros:

- `id` (integer, na rota, obrigatório)

Respostas:

- `204`: OK
