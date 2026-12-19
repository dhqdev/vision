# API do Vision

Referência completa das 112 rotas da API, separadas por tópico. Gerada a partir de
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
| [Sistema](#sistema) | 6 | Saúde do servidor, versão, recursos habilitados e esta documentação. |
| [Autenticação](#autenticação) | 8 | Cadastro, login, renovação de tokens e a conta do usuário. |
| [Perfis](#perfis) | 5 | Perfis da conta (até 10), cada um com a própria biblioteca, progresso, ajustes e histórico de busca. O app envia o perfil escolhido no aparelho no cabeçalho `X-Vision-Profile` em todas as chamadas; sem ele (ou com um perfil que não é da conta) vale o perfil principal, cujo id é o do usuário. Perfil Kids: catálogos, busca e board filtrados por gênero até a faixa etária (Livre, 10, 12, 14 ou 16), sem TV ao vivo. |
| [Add-ons](#add-ons) | 11 | Add-ons pessoais do usuário e a lista (somente leitura) dos add-ons do sistema, ativos para todos. |
| [Registro](#registro) | 4 | Catálogo de add-ons: os mais usados, a lista da comunidade do stremio-addons.net e as coleções sincronizadas. |
| [Descoberta](#descoberta) | 16 | Catálogos, busca, detalhes, streams (com a melhor fonte escolhida automaticamente) e legendas, agregando todos os add-ons. |
| [Biblioteca](#biblioteca) | 8 | Biblioteca, progresso de reprodução, continuar assistindo e episódios assistidos. |
| [Configurações](#configurações) | 3 | Preferências do usuário: idiomas, qualidade, legendas, ordem das fontes. |
| [Streaming](#streaming) | 16 | Reprodução: torrent via HTTP, proxy HTTP/HLS, legendas em WebVTT, transcodificação e torrents ativos. |
| [Admin](#admin) | 5 | Administração: estatísticas, usuários e cache. |
| [Mensagens](#mensagens) | 18 | Chat de cada usuário com o suporte (os administradores): texto, fotos, áudios, vídeos curtos e documentos (até 15 MB), confirmação de leitura, "digitando…" e entrega na hora por Server-Sent Events (`GET /api/chat/events`). As rotas `/api/admin/chat/*` são a caixa de entrada do suporte. |
| [Super Admin](#super-admin) | 12 | Add-ons do sistema (ativos para todos), status de cada um, ranking automático do melhor add-on por tipo de conteúdo e verificação do catálogo. Somente a conta definida na stack (VISION_SUPERADMIN_EMAIL / VISION_SUPERADMIN_PASSWORD). |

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

## Autenticação

Cadastro, login, renovação de tokens e a conta do usuário.

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `POST` | `/api/auth/register` | público | Cria uma conta (a primeira conta vira administradora) e instala os add-ons padrão |
| `POST` | `/api/auth/login` | público | Login com e-mail e senha |
| `POST` | `/api/auth/refresh` | público | Troca o refresh token por um novo par (rotação; reutilizar um token revogado encerra todas as sessões) |
| `POST` | `/api/auth/logout` | público | Revoga um refresh token |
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
| `POST` | `/api/profiles/{id}/unlock` | público | Confere o PIN do perfil (antes de entrar ou editar) |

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
Acesso: **público**

Parâmetros:

- `id` (string, na rota, obrigatório)

Corpo (JSON):

- `pin` (string): ex. `1234`

Respostas:

- `200`: PIN certo (ou perfil sem PIN): `{profile}`
- `403`: PIN incorreto (`wrong_pin`)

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
| `GET` | `/api/sections` | usuário logado | Seções do app (Filmes, Séries, Anime, TV ao vivo, Rádio, Mais) com o número de catálogos e add-ons |
| `GET` | `/api/types` | usuário logado | Tipos de conteúdo oferecidos pelos catálogos instalados |
| `GET` | `/api/catalogs` | usuário logado | Todos os catálogos (com extras suportados, gêneros, busca, paginação) |
| `GET` | `/api/board` | usuário logado | Primeira página de cada catálogo que não exige extras (tela inicial) |
| `GET` | `/api/catalog/{addon}/{type}/{id}` | usuário logado | Uma página de um catálogo (Descobrir) |
| `GET` | `/api/search` | usuário logado | Busca em todos os catálogos com suporte a "search" |
| `GET` | `/api/search/history` | usuário logado | Buscas recentes |
| `POST` | `/api/search/history` | usuário logado | Grava um termo no histórico de buscas (sem buscar de novo) |
| `DELETE` | `/api/search/history` | usuário logado | Limpa o histórico de buscas |
| `GET` | `/api/meta/{type}/{id}` | usuário logado | Metadados (primeiro add-on da coleção que responder) + estado na biblioteca |
| `GET` | `/api/trending` | usuário logado | Em alta na semana (TMDB, pt-BR), o fundo da escolha de perfil |
| `GET` | `/api/details/{type}/{id}` | usuário logado | Ficha do TMDB em pt-BR (capa, fundo, logo, sinopse, elenco, trailer, onde assistir) |
| `GET` | `/api/details/{type}/{id}/season/{season}` | usuário logado | Episódios de uma temporada pelo TMDB (títulos e sinopses em pt-BR, imagens, duração) |
| `GET` | `/api/streams/{type}/{id}` | usuário logado | Streams de todos os add-ons, com a melhor fonte já escolhida automaticamente |
| `POST` | `/api/streams/report` | usuário logado | O player informa se a fonte tocou (alimenta o ranking automático) |
| `GET` | `/api/subtitles/{type}/{id}` | usuário logado | Legendas de todos os add-ons (com vttUrl assinada), idiomas preferidos primeiro |

### `GET /api/sections`

Seções do app (Filmes, Séries, Anime, TV ao vivo, Rádio, Mais) com o número de catálogos e add-ons  
Acesso: **usuário logado**

Cada catálogo cai numa seção pelo tipo (`tv`/`channel`/`events` → TV ao vivo, `radio`/`music` →
Rádio, `anime` → Anime) e pelo add-on (Kitsu, catálogos de anime → Anime). O super admin pode
forçar a seção de um add-on do sistema (`PATCH /api/superadmin/addons/{key}`). Só aparecem as
seções que têm catálogos.

Respostas:

- `200`: `{ sections: [{ id, name, live, catalogs, addons }] }`

### `GET /api/types`

Tipos de conteúdo oferecidos pelos catálogos instalados  
Acesso: **usuário logado**

Respostas:

- `200`: OK

### `GET /api/catalogs`

Todos os catálogos (com extras suportados, gêneros, busca, paginação)  
Acesso: **usuário logado**

Parâmetros:

- `type` (string, na query)
- `section` (string, na query): valores: `home`, `movie`, `series`, `anime`, `tv`, `radio`, `other`; Seção do app: `movie`, `series`, `anime`, `tv`, `radio`, `other` ou `home` (filmes + séries + anime)

Respostas:

- `200`: OK

### `GET /api/board`

Primeira página de cada catálogo que não exige extras (tela inicial)  
Acesso: **usuário logado**

Responde em até `VISION_BOARD_TIMEOUT` (padrão 3s): os catálogos que ainda não responderam
voltam com `pending: true` (sem itens) e continuam carregando em segundo plano — peça de novo
a linha em `/api/catalog/...` em alguns segundos. Catálogos já vistos são servidos do cache
mesmo vencidos (e atualizados em segundo plano), e falhas recentes não são repetidas.

Parâmetros:

- `type` (string, na query)
- `section` (string, na query): valores: `home`, `movie`, `series`, `anime`, `tv`, `radio`, `other`; Seção do app: `movie`, `series`, `anime`, `tv`, `radio`, `other` ou `home` (filmes + séries + anime)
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

Parâmetros:

- `q` (string, na query, obrigatório)
- `type` (string, na query)
- `section` (string, na query): valores: `home`, `movie`, `series`, `anime`, `tv`, `radio`, `other`; Seção do app: `movie`, `series`, `anime`, `tv`, `radio`, `other` ou `home` (filmes + séries + anime)
- `limit` (integer, na query): padrão `50`
- `save` (boolean, na query): padrão `True`; `false` não grava o termo no histórico (busca ao vivo, enquanto se digita)

Respostas:

- `200`: Linhas por catálogo + lista mesclada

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

### `GET /api/streams/{type}/{id}`

Streams de todos os add-ons, com a melhor fonte já escolhida automaticamente  
Acesso: **usuário logado**

Para séries use o id do vídeo, ex. `tt0944947:1:1`.

**Escolha automática**: os add-ons são consultados na ordem do ranking do tipo de
conteúdo (o melhor primeiro); os que estão fora do ar são pulados (`skipped`); depois de
`VISION_STREAM_SOFT_TIMEOUT` a resposta sai com o que já foi encontrado e os lentos
terminam em segundo plano (`pending`). Cada stream tem `score` (0–100: ranking do add-on
45%, qualidade perto da preferida 35%, facilidade de tocar 20%) e `playable`.
`recommended` é a melhor fonte que toca no navegador e `alternatives` os índices das
próximas, para o player trocar sozinho se uma falhar. `routing.best` é o add-on líder do tipo.

**Canais (TV ao vivo / rádio)**: com `name` (nome do canal), o mesmo canal é procurado nos
outros add-ons da seção e os streams encontrados entram no fim da lista com `fallback`
(add-on, id e grau de semelhança do nome) — se o canal cair num add-on, o player segue em outro.
`fallbacks` diz quantos foram somados.

**Tamanho**: com `limit`, só as primeiras N fontes voltam (mais a recomendada e as
alternativas); `count` é o total depois dos filtros e `shown` quantas vieram. Um filme
popular passa de 1.800 torrents, e sem `limit` a resposta tem vários MB.

Parâmetros:

- `type` (string, na rota, obrigatório): ex. `movie`
- `id` (string, na rota, obrigatório): ex. `tt0111161`
- `sort` (string, na query): valores: `auto`, `addon`, `quality`, `seeders`, `size`; padrão `auto`
- `quality` (string, na query): valores: `4K`, `1080p`, `720p`, `480p`
- `hideP2P` (boolean, na query)
- `name` (string, na query): nome do canal/estação para buscar o mesmo canal em outros add-ons
- `section` (string, na query): valores: `tv`, `radio`; seção onde procurar o mesmo canal (padrão `tv`)
- `limit` (integer, na query): padrão `0`; máximo de fontes na resposta (0 = todas)
- `year` (integer, na query): ano do filme: arquivos que citam outro ano (a continuação num pacote) perdem pontos na escolha automática

Respostas:

- `200`: OK

### `POST /api/streams/report`

O player informa se a fonte tocou (alimenta o ranking automático)  
Acesso: **usuário logado**

Só add-ons do sistema entram no ranking; relatos sobre outros add-ons são aceitos e ignorados.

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
| `POST` | `/api/stream/resolve` | usuário logado | Gera URLs assinadas para qualquer stream (objeto Stremio, URL, magnet ou info hash) |
| `GET` | `/api/stream/torrents` | usuário logado | Torrents ativos no motor |
| `GET` | `/api/stream/torrents/{infoHash}` | usuário logado | Estatísticas de um torrent (peers, velocidade, arquivos) |
| `DELETE` | `/api/stream/torrents/{infoHash}` | admin | Remove o torrent e seus dados (admin) |
| `POST` | `/api/stream/torrents/{infoHash}/inspect` | usuário logado | Busca os metadados do torrent e lista os arquivos com URLs assinadas |
| `GET` | `/api/stream/torrents/{infoHash}/{fileIdx}/opensubhash` | usuário logado | Hash OpenSubtitles do arquivo (para legendas sincronizadas) |
| `GET` | `/api/stream/torrent/{infoHash}/{fileIdx}` | URL assinada | Mídia: arquivo do torrent via HTTP com Range (URL assinada) |
| `HEAD` | `/api/stream/torrent/{infoHash}/{fileIdx}` | URL assinada | Mídia: tamanho e tipo do arquivo do torrent, sem o conteúdo |
| `GET` | `/api/stream/proxy` | URL assinada | Mídia: proxy HTTP/HLS com cabeçalhos do add-on (URL assinada) |
| `HEAD` | `/api/stream/proxy` | URL assinada | Mídia: cabeçalhos da mídia via proxy, sem o conteúdo |
| `GET` | `/api/stream/subtitles.vtt` | URL assinada | Mídia: converte SRT/ASS/VTT (qualquer codificação, gzip) para WebVTT (URL assinada) |
| `GET` | `/api/stream/transcode` | URL assinada | Mídia: MP4 fragmentado via ffmpeg (URL assinada) |
| `GET` | `/api/stream/probe` | URL assinada | Mídia: ffprobe (codecs, faixas, duração) (URL assinada) |
| `GET` | `/api/stream/hls` | URL assinada | Mídia: inicia uma sessão HLS via ffmpeg para Safari/iPhone (URL assinada) |
| `GET` | `/api/stream/hls/{id}/{file}` | URL assinada | Mídia: playlist e segmentos de uma sessão HLS |
| `DELETE` | `/api/stream/hls/{id}` | URL assinada | Mídia: encerra uma sessão HLS (o player saiu) |

### `POST /api/stream/resolve`

Gera URLs assinadas para qualquer stream (objeto Stremio, URL, magnet ou info hash)  
Acesso: **usuário logado**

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
Acesso: **usuário logado**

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
- `audio` (integer, na query): índice da faixa de áudio
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: video/mp4

### `GET /api/stream/probe`

Mídia: ffprobe (codecs, faixas, duração) (URL assinada)  
Acesso: **URL assinada**

Parâmetros:

- `src` (string, na query, obrigatório)
- `exp` (integer, na query, obrigatório): expiração (unix)
- `sig` (string, na query, obrigatório): assinatura HMAC

Respostas:

- `200`: OK

### `GET /api/stream/hls`

Mídia: inicia uma sessão HLS via ffmpeg para Safari/iPhone (URL assinada)  
Acesso: **URL assinada**

Converte a fonte em HLS (segmentos MP4 fragmentados; HEVC marcado hvc1) e responde quando o primeiro segmento existe (até 2 min num torrent). O Safari exige pedidos por faixa de bytes, que o MP4 progressivo de /api/stream/transcode não atende. Devolve o id da sessão, a playlist (relativa à API), a duração e o ffprobe da fonte.

Parâmetros:

- `src` (string, na query, obrigatório)
- `t` (number, na query): Início em segundos (não assinado)
- `audio` (integer, na query): Faixa de áudio (não assinado)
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
- `section` (string): valores: ``, `movie`, `series`, `anime`, `tv`, `radio`, `other`; Seção do app onde os catálogos aparecem; vazio = automático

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

Para cada tipo (filme, série, anime, TV ao vivo, rádio, música...): o líder atual,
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
