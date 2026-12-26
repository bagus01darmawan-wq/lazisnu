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

const pushTemplatePages = {
  BA_SIAP: 'setoran',
  PPK_FINAL: 'setoran',
  PENGINGAT_H3: 'setoran',
  MENDEKATI_KUNCI: 'setoran',
  APPROVE_DIMINTA: 'persetujuan',
  APPROVE_ESKALASI: 'persetujuan',
  TUGAS_DIGENERATE: 'persetujuan',
  REOPEN: 'rekap',
  SELISIH_BESAR: 'rekap',
};

function pushDataOf(value) {
  const raw = value && typeof value === 'object' ? value : {};
  const data = {};
  for (const key of ['template', 'entity', 'recipient_user_id']) {
    if (typeof raw[key] === 'string' && raw[key].length <= 200) data[key] = raw[key];
  }
  return data;
}

self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const source = payload && typeof payload === 'object' ? payload : {};
  const title = typeof source.title === 'string' && source.title.trim()
    ? source.title.trim().slice(0, 120) : 'Pemberitahuan Lazisnu';
  const body = typeof source.body === 'string' && source.body.trim()
    ? source.body.trim().slice(0, 300) : 'Buka aplikasi untuk melihat pemberitahuan.';
  const data = pushDataOf(source.data);
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data,
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = pushDataOf(event.notification.data);
  const knownTemplate = Object.hasOwn(pushTemplatePages, data.template);
  const page = knownTemplate ? pushTemplatePages[data.template] : 'beranda';
  const target = new URL('/', self.location.origin);
  if (knownTemplate) {
    target.searchParams.set('notif_template', data.template);
    if (data.recipient_user_id) target.searchParams.set('notif_recipient', data.recipient_user_id);
  }
  target.hash = page;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = clients.find(client => {
      try {
        return new URL(client.url).origin === self.location.origin;
      } catch {
        return false;
      }
    });
    if (existing) {
      await existing.focus();
      existing.postMessage({ type: 'NOTIFICATION_OPEN', ...data });
      return;
    }
    await self.clients.openWindow(target.href);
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
