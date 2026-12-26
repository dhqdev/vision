# Arquitetura do Vision

Este documento explica como o Vision foi montado a partir do estudo dos
repositórios da organização Stremio no GitHub, quais regras foram reproduzidas
e por que algumas decisões foram tomadas.

## 1. O que foi estudado no Stremio

| Repositório | O que importa para o Vision |
|---|---|
| `stremio-addon-sdk` | Especificação do protocolo v3: manifest, recursos (`catalog`, `meta`, `stream`, `subtitles`, `addon_catalog`), tipos, `idPrefixes`, extras, `behaviorHints`, formato das respostas. |
| `stremio-core` (Rust) | Regras de negócio: ordem e proteção dos add-ons, quem responde `meta` (o primeiro), agregação de `streams`/`subtitles` (todos), biblioteca (`removed`, `temp`, `timeOffset`, `timesWatched`), limiar de assistido (70%) e de créditos (90%), paginação de catálogos (100), codificação das URLs. |
| `stremio-web` | Fluxo de telas (board, discover, detalhes, player) e uso das rotas — só como referência de comportamento; **nenhum código copiado** (GPL-2.0). |
| `stremio-shell` / `server.js` | O servidor de streaming é distribuído compilado (código fechado). Ele converte torrent em HTTP, escolhe o arquivo do episódio, serve legendas, calcula o hash do OpenSubtitles e faz transcode/HLS. O Vision reimplementa essas funções em Go. |
| `stremio-official-addons`, `stremio-addons` | Add-ons oficiais e coleções da comunidade (`addonscollection.json`, `addon_catalog/all/community.json`). |

## 2. Componentes

```
┌────────────┐   HTTP/JSON    ┌─────────────────────────── vision (Go) ───────────────────────────┐
│  Frontend  │ ─────────────► │ httpapi: middlewares (request id, recover, log, headers, CORS,    │
│ React/Vite │                │          limite de corpo, rate limit, auth JWT, URLs assinadas)   │
│ (nginx)    │ ◄───────────── │                                                                   │
└────────────┘  mídia (Range) │  auth ─ store (SQLite) ─ library                                  │
                              │  addons ─ registry (curado + comunidade)                          │
                              │  aggregator ─► stremio.Client ─► netguard ─► add-ons (HTTP)       │
                              │  streaming: torrent (anacrolix) · proxy · subtitles · transcode   │
                              └──────────────────────────────────────┬────────────────────────────┘
                                                                     │ ffmpeg/ffprobe (opcional)
                                                                     ▼ peers BitTorrent :42069
```

- **`internal/stremio`**: tipos do protocolo, montagem das URLs (com
  `encodeURIComponent` igual ao JS, extras na ordem declarada no manifest),
  normalização de `transportUrl` (`stremio://` → `https://`, remove
  `/manifest.json`), lint do manifest, `RedactURL` para logs e um cliente HTTP
  com cache (TTL por recurso e pelo `Cache-Control` da resposta, que o SDK do
  Stremio gera a partir de `cacheMaxAge`) e coalescência de requisições iguais.
- **`internal/addons`**: coleção por usuário (ordem, ativo/inativo, protegido),
  instalação por URL ou por ID do catálogo, atualização de manifest, catálogo
  curado com 29 add-ons e sincronização das coleções da comunidade.
- **`internal/aggregator`**: chama os add-ons em paralelo com timeout por
  add-on e devolve resultados por add-on (sucesso, erro, tempo).
- **`internal/routing`**: nota de cada add-on do sistema por tipo de conteúdo,
  líder com histerese, disjuntor e histórico de trocas (escolha automática).
- **`internal/library`**: regras de biblioteca e progresso do stremio-core.
- **`internal/streaming`**: motor BitTorrent, proxy de mídia, legendas,
  transcode e assinatura de URLs.
- **`internal/auth`**: bcrypt, JWT de acesso, refresh tokens rotativos.
- **`internal/store`**: SQLite puro Go (sem CGO), migrações versionadas.
- **`internal/netguard`**: dialer que bloqueia SSRF.

## 3. Regras de agregação (iguais ao stremio-core)

1. Só add-ons **ativos** e que declaram o recurso para o tipo e o ID
   (`types` + `idPrefixes`) são consultados — `IsResourceSupported`.
2. **Catálogos**: cada catálogo de cada add-on vira uma linha. Extras
   obrigatórios (`isRequired`) impedem o catálogo de aparecer no board.
   A paginação usa o extra `skip` (inteiro positivo; o Stremio pagina de 100 em 100).
3. **Meta**: tenta os add-ons na ordem da coleção; o **primeiro** que responder
   com `meta` ganha (normalmente o Cinemeta, que é protegido e fica no topo).
4. **Streams e legendas**: todos os add-ons compatíveis respondem em paralelo;
   o resultado é agregado. A API indica de qual add-on veio cada item.
   Diferente do Stremio, o Vision escolhe a fonte pelo usuário (veja a seção
   3.1).
5. **Busca**: catálogos com extra `search` de todos os add-ons; os resultados
   são devolvidos por linha (`rows`) e mesclados sem duplicatas (`merged`).
   O termo passa antes por `internal/phrase`: se for um pedido ("terror dos anos
   90", "filmes com Tom Hanks"), `internal/tmdb` acha os títulos que cabem nele, e
   eles vêm na frente dos que só têm aquelas palavras no nome.

### 3.1 Escolha automática da fonte (`internal/routing`)

- **Medições**: cada chamada de streams de um add-on do sistema (por usuários
  ou pela verificação periódica) registra o tempo, se deu erro, quantas
  fontes vieram e a melhor qualidade (4K, 1080p, 720p, SD). O player informa
  se a fonte tocou (`POST /api/streams/report`).
- **Nota (0–100) por tipo**: confiabilidade 40, velocidade 25
  (`1/(1+latência/2s)`), fontes 20 (escala log), qualidade 15. Os relatos do
  player pesam 25% quando existem. Com poucas medições, a nota é puxada para
  40 (prior), para um único acerto não virar líder.
- **Líder**: troca quando outro add-on supera o líder por 5 pontos (depois de
  3 medições do líder), ou na hora se o líder estiver com o disjuntor aberto.
  As trocas ficam no histórico (100 últimas) com o motivo.
- **Disjuntor**: 3 erros seguidos abrem o circuito por 1 min, dobrando até
  30 min. Depois desse tempo, uma chamada de teste decide se o circuito
  fecha. Com o circuito aberto, o add-on não é chamado, a menos que todos
  estejam abertos.
- **Resposta**: os add-ons são chamados na ordem do ranking, sem depender da
  conexão do cliente. A resposta sai 1,5 s depois das primeiras fontes ou no
  `VISION_STREAM_SOFT_TIMEOUT`. Os atrasados terminam em segundo plano e
  alimentam o cache e a nota.
- **Fonte recomendada**: `0,45·nota do add-on + 35·proximidade da qualidade
  preferida + 20·tocável no navegador`. A resposta traz `recommended` e
  `alternatives`; o player troca sozinho de fonte se a atual falhar ou travar
  (30 s, ou 90 s para torrent).
- **Persistência**: o estado vai para a tabela `app_state`
  (`routing_stats`) a cada 2 min e no desligamento.

## 4. Biblioteca e progresso

- Item da biblioteca: `type`, `id`, `name`, `poster`, `removed`, `temp`,
  `state` (`timeOffset`, `duration`, `videoId`, `timesWatched`,
  `flaggedWatched`, `lastWatched`, `watched` por episódio…).
- Assistir algo que não está na biblioteca cria um item `temp` (aparece em
  “continuar assistindo”, mas não na biblioteca).
- Passou de **70%** da duração → conta como assistido (`timesWatched++`).
  Passou de **90%** (créditos) → o progresso zera para o próximo play.
- Remover marca `removed=true` (o histórico continua); `?purge=true` apaga.

## 5. Streaming

Toda URL de mídia gerada pela API é **assinada** (HMAC-SHA256 com `exp`), porque
`<video>`/`<track>` não enviam o header `Authorization`. Os parâmetros `t`
(posição do transcode) e `audio` ficam fora da assinatura para o player poder
pular no tempo sem pedir nova URL.

| Tipo de stream do add-on | Como o Vision toca |
|---|---|
| `infoHash` (+ `fileIdx`, `sources`) | `/api/stream/torrent/{hash}/{idx}` — anacrolix/torrent com leitura priorizada a partir do Range pedido; trackers de `sources` + públicos; escolhe o arquivo do episódio pelo nome (S01E02, 1x02…) quando `fileIdx` falta. |
| `url` HTTP(S) | Direto, ou via `/api/stream/proxy` quando o add-on exige headers (`behaviorHints.proxyHeaders`) ou `notWebReady`. |
| `ytId` | iframe do YouTube. |
| `externalUrl` | link externo. |
| Áudio/vídeo incompatível com o navegador | `/api/stream/transcode` → ffmpeg gera MP4 fragmentado; por padrão copia o vídeo e converte o áudio para AAC; com `VISION_TRANSCODE_VIDEO=true` converte para H.264. |
| Legendas SRT/ASS/VTT, qualquer encoding | `/api/stream/subtitles.vtt` converte para WebVTT, detecta Latin-1/UTF-8 e aplica `offset`. |

O hash do OpenSubtitles (`videoHash` + `videoSize`) é calculado lendo o
início e o fim do arquivo do torrent, igual ao `server.js`, para que add-ons de
legendas encontrem a legenda certa.

Os pedaços ficam só na memória, com um limite para todos os torrents juntos: os
que ninguém está lendo dão lugar aos próximos (`internal/streaming/torrentmem.go`).
O limite acompanha quantos torrents alguém está assistindo (64 MB + 96 MB para
cada um, até `VISION_TORRENT_MEMORY`), e o envio ao Telegram anda no máximo
48 MB à frente de quem assiste, para que cada trecho seja baixado uma vez só
(`torrentwatch.go`). As sessões HLS (`hlsmem.go`) e o envio ao
Telegram (`internal/ramfile`) também não passam pelo disco. Torrents sem leitura
são fechados após `VISION_TORRENT_IDLE_TIMEOUT`.

## 6. Segurança

- **SSRF**: add-ons e streams são URLs arbitrárias. O `netguard` resolve o DNS
  e bloqueia, no momento da conexão, endereços link-local e de metadados de
  nuvem (`169.254.0.0/16`, `fe80::/10`…) sempre; loopback só com
  `VISION_ALLOW_LOOPBACK`; redes privadas são permitidas por padrão (add-ons
  self-hosted na LAN) e podem ser bloqueadas com
  `VISION_ALLOW_PRIVATE_NETWORKS=false`.
- **Segredos dos add-ons**: URLs de add-ons configuráveis carregam chaves de
  debrid no caminho. Elas ficam só na coleção do dono e passam por `RedactURL`
  em logs e mensagens de erro.
- **Tokens**: acesso curto (1 h), refresh rotativo (30 dias) com detecção de
  reuso — reutilizar um refresh já trocado revoga todas as sessões do usuário.
  Trocar a senha ou desativar o usuário também revoga tudo.
- **Rate limit** por IP nas rotas de autenticação e por usuário no resto. Atrás
  de proxy, o IP vem de `X-Real-IP` ou do último salto do `X-Forwarded-For`
  (o primeiro é controlado pelo cliente).
- Limite de corpo, cabeçalhos de segurança, `no-store` nas respostas JSON.

## 7. Banco de dados

SQLite (`modernc.org/sqlite`, sem CGO — por isso o binário é estático e
cross-compila para arm64/armv7 sem toolchain C). Tabelas:

| Tabela | Conteúdo |
|---|---|
| `users` | e-mail, hash bcrypt, papel (`admin`/`user`), desativado |
| `refresh_tokens` | hash do token, user agent, expiração, revogação |
| `user_addons` | coleção por usuário: URL, manifest, ordem, ativo, protegido |
| `library_items` | biblioteca + estado de reprodução |
| `user_settings` | idiomas de legenda/áudio, qualidade, ordenação, P2P… |
| `search_history` | últimas buscas |
| `registry_community` | add-ons sincronizados das coleções da comunidade |

As migrações ficam em `backend/internal/store/migrations` e são aplicadas na
inicialização (`schema_migrations`).

## 8. Build, imagens e arm64

- O Go compila no `$BUILDPLATFORM` (rápido, sem QEMU) para `TARGETARCH`
  (`GOARM` vem de `TARGETVARIANT`); só o estágio final (`apk add ffmpeg`) roda
  na arquitetura de destino.
- A imagem `vision-api` roda como usuário sem privilégios (`uid 10001`), com
  volume `/data` e `HEALTHCHECK` embutido (`vision healthcheck`).
- A imagem `vision-web` é nginx com template (`envsubst`): serve o SPA com
  cache imutável em `/assets/`, faz proxy de `/api/` com buffering desligado e
  timeouts longos para streaming.
- O CI faz um smoke test do container **arm64 sob QEMU** antes de publicar.

## 9. Rodando com systemd

```ini
# /etc/systemd/system/vision.service
[Unit]
Description=Vision
After=network-online.target
Wants=network-online.target

[Service]
User=vision
WorkingDirectory=/opt/vision
Environment=VISION_DATA_DIR=/var/lib/vision
Environment=VISION_WEB_DIR=/opt/vision/web
Environment=VISION_LOG_FORMAT=json
ExecStart=/opt/vision/vision
Restart=on-failure
StateDirectory=vision
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd --system --home /var/lib/vision vision
sudo systemctl daemon-reload && sudo systemctl enable --now vision
```

## 10. Atrás de um proxy reverso (Caddy/nginx/Traefik)

- Repasse `/api/` sem buffering e com timeouts longos (streams duram horas).
- Envie `X-Real-IP`/`X-Forwarded-For` (o Vision confia neles com
  `VISION_TRUST_PROXY=true`, o padrão — desligue se expuser o binário direto).
- Defina `VISION_PUBLIC_URL` com a URL pública e, se o frontend estiver em outro
  domínio, `VISION_CORS_ORIGINS`.

## 11. Limitações conhecidas

- Não há sincronização com contas `api.strem.io` (a biblioteca é local).
- Sem HLS adaptativo próprio: o transcode gera um único MP4 fragmentado; para
  pular no tempo o player reabre a URL com `t=`.
- Add-ons que dependem de serviços externos (debrid, indexadores) só funcionam
  se o servidor tiver acesso de rede a eles.
