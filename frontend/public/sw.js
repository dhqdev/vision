/*
 * Service worker do Vision: guarda a casca do app (HTML, JS, CSS, ícones e as
 * capas da apresentação) para ele abrir na hora e poder ser instalado como app.
 *
 * Nada de API, vídeo ou legenda: /api/* sempre vem da rede (catálogos, fontes
 * e o chat têm de estar em dia).
 *
 * A página (o HTML) é pedida à rede, para uma versão nova entrar logo. Mas quem
 * abre o app não fica esperando: passado um instante, abre a guardada, e a nova
 * vai sendo guardada por trás para a próxima vez. A guardada só vale inteira: ela
 * entra no cache depois de todos os arquivos que usa.
 */
const CACHE = 'vision-casca-v1';
const CASCA = ['/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png'];
const PAGINA = '/index.html';
/** Quanto a abertura espera pela rede antes de usar a página guardada. */
const ESPERA_DA_PAGINA_MS = 600;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.allSettled([
      ...CASCA.map((u) => c.add(new Request(u, { cache: 'reload' }))),
      fetch(new Request(PAGINA, { cache: 'reload' })).then(guardarPagina),
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const n of await caches.keys()) if (n !== CACHE) await caches.delete(n);
    // A página já vai sendo pedida enquanto o service worker acorda.
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});

/** Os arquivos do build citados num texto (o HTML ou o JS), sem repetir. Eles têm o hash no nome. */
const citados = (texto) => [...new Set([...texto.matchAll(/["'`](?:\.\/|\/?assets\/)([\w.-]+\.(?:js|css))["'`]/g)].map((m) => `/assets/${m[1]}`))];
const ehPagina = (r) => r && r.ok && r.type === 'basic' && (r.headers.get('content-type') || '').includes('text/html');

async function garantir(c, url) {
  const tem = await c.match(url);
  if (tem) return tem;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  await c.put(url, r.clone());
  return r;
}

/**
 * Guarda a página, depois dos arquivos dela. Os que ela só busca quando precisa
 * (o player, o chat) vão junto: quem abriu a versão guardada continua com tudo
 * dela, mesmo que o servidor já tenha trocado de versão. O painel do super admin fica de fora.
 */
async function guardarPagina(r) {
  if (!ehPagina(r)) return;
  const html = await r.text();
  const c = await caches.open(CACHE);
  const antes = await c.match(PAGINA);
  const htmlAntes = antes ? await antes.text() : '';
  const diretos = citados(html);
  const precisa = new Set(diretos);
  for (const u of diretos) {
    const arquivo = await garantir(c, u);
    if (!u.endsWith('.js')) continue;
    for (const outro of citados(await arquivo.text())) if (!/\/Admin-/.test(outro)) precisa.add(outro);
  }
  await Promise.all([...precisa].map((u) => garantir(c, u)));
  if (htmlAntes !== html) await c.put(PAGINA, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  // Ficam os arquivos desta versão e os da anterior (que ainda pode estar aberta); o resto sai.
  if (htmlAntes && htmlAntes !== html) {
    for (const u of citados(htmlAntes)) {
      precisa.add(u);
      const arquivo = u.endsWith('.js') && await c.match(u);
      if (arquivo) for (const outro of citados(await arquivo.text())) precisa.add(outro);
    }
    for (const req of await c.keys()) {
      const { pathname } = new URL(req.url);
      if (pathname.startsWith('/assets/') && !precisa.has(pathname)) await c.delete(req);
    }
  }
}

/** A página guardada, e se os arquivos dela estão todos aqui (aí ela abre sem a rede). */
async function paginaGuardada() {
  const c = await caches.open(CACHE);
  const pagina = await c.match(PAGINA);
  if (!pagina) return null;
  const tem = await Promise.all(citados(await pagina.clone().text()).map((u) => c.match(u)));
  return { pagina, inteira: tem.every(Boolean) };
}

async function abrirPagina(e) {
  const daRede = (async () => (await e.preloadResponse) || fetch(e.request))();
  e.waitUntil(daRede.then((r) => guardarPagina(r.clone())).catch(() => { /* sem internet: fica a de antes */ }));
  const guardada = await paginaGuardada();
  if (!guardada) return daRede;
  const espera = guardada.inteira ? new Promise((ok) => setTimeout(ok, ESPERA_DA_PAGINA_MS, null)) : new Promise(() => {});
  const r = await Promise.race([daRede.catch(() => null), espera]);
  // Demorou, caiu, ou o servidor está reiniciando (502, 503).
  return !r || r.status >= 500 ? guardada.pagina : r;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return;

  if (req.mode === 'navigate') {
    e.respondWith(abrirPagina(e));
    return;
  }

  // Arquivos do build têm o hash no nome: o guardado vale para sempre.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/img/')) {
    e.respondWith(caches.match(req).then((achado) => achado || fetch(req).then((r) => {
      if (r.ok && r.type === 'basic') { const copia = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {})); }
      return r;
    })));
  }
});

/* ───────────── Avisos de jogos e programas (Web Push) ───────────── */

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { /* sem conteúdo */ }
  e.waitUntil(self.registration.showNotification(m.title || 'Vision', {
    body: m.body || '',
    icon: m.icon || '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: m.tag || undefined,
    lang: 'pt-BR',
    vibrate: [120, 60, 120],
    data: { url: m.url || '/' },
    actions: m.url && m.url.includes('canal=') ? [{ action: 'abrir', title: 'Assistir' }] : [],
  }));
});

// O toque leva ao canal: na janela do Vision que já estiver aberta, ou numa nova.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aberta = janelas.filter((j) => !new URL(j.url).pathname.startsWith('/admin'))
      .sort((a, b) => Number(b.focused) - Number(a.focused))[0];
    if (aberta) {
      aberta.postMessage({ tipo: 'abrir', url: url.href });
      try { await aberta.focus(); return; } catch { /* não deixou focar: abre outra */ }
    }
    await self.clients.openWindow(url.href);
  })());
});
