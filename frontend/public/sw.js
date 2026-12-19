/*
 * Service worker do Vision: guarda a casca do app (HTML, JS, CSS, ícones e as
 * capas da apresentação) para ele abrir na hora e poder ser instalado como app.
 *
 * Nada de API, vídeo ou legenda: /api/* sempre vem da rede (catálogos, fontes
 * e o chat têm de estar em dia). A página vem da rede primeiro; sem internet,
 * ou com a rede demorando demais, abre a guardada.
 */
const CACHE = 'vision-casca-v1';
const CASCA = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png'];
const ESPERA_DA_PAGINA_MS = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(CASCA.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

function guardar(req, r) {
  if (r && r.ok && r.type === 'basic') {
    const copia = r.clone();
    caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
  }
  return r;
}

async function paginaRedeOuCache(req) {
  const daRede = fetch(req).then((r) => guardar('/index.html', r));
  const espera = new Promise((ok) => setTimeout(ok, ESPERA_DA_PAGINA_MS, null));
  try {
    const r = await Promise.race([daRede, espera]);
    if (r) return r;
  } catch { /* sem internet */ }
  const guardada = await caches.match('/index.html');
  return guardada || daRede;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return;

  if (req.mode === 'navigate') {
    e.respondWith(paginaRedeOuCache(req));
    return;
  }

  // Arquivos do build têm o hash no nome: o guardado vale para sempre.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/img/')) {
    e.respondWith(caches.match(req).then((achado) => achado || fetch(req).then((r) => guardar(req, r))));
  }
});
