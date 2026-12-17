const shellPrefix = 'lazisnu-shell-';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    FILES.map(path => new Request(path, { cache: 'reload' })),
  )));
});

self.addEventListener('message', event => {
  if (event.origin !== self.location.origin || event.source?.type !== 'window') return;
  if (event.data?.type === 'ACTIVATE_PWA_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const shells = (await caches.keys()).filter(key => key.startsWith(shellPrefix));
    const current = shells.indexOf(CACHE);
    // Keep the previous shell for clients still running the previous bundle.
    await Promise.all(shells.slice(0, Math.max(0, current - 1)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return await cache.match('/') || fetch(request).catch(() =>
        new Response('Aplikasi belum siap digunakan offline.', { status: 503 }));
    })());
    return;
  }

  if (FILES.includes(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const current = await cache.match(request);
      if (current) return current;
      if (url.pathname.startsWith('/assets/')) {
        const shells = (await caches.keys()).filter(key => key.startsWith(shellPrefix) && key !== CACHE);
        for (const name of shells) {
          const previous = await caches.match(request, { cacheName: name });
          if (previous) return previous;
        }
      }
      return fetch(request);
    })());
  }
});
