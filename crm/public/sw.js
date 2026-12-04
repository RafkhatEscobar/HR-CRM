const basePath = new URL(self.registration.scope).pathname.replace(/\/$/, '');
const cachePrefix = `hrflow-static:${basePath}:`;
const cacheName = `${cachePrefix}v10`;
const offlinePage = `${basePath}/offline.html`;
const staticPaths = [
  offlinePage,
  `${basePath}/icons/icon-192.png`,
  `${basePath}/icons/icon-512.png`,
  `${basePath}/icons/icon-maskable-512.png`,
];

function inApp(pathname) {
  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

async function staticResponse(request) {
  return (await caches.open(cacheName)).match(request);
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(staticPaths)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const outdated = keys.filter(key => key !== cacheName && (key.startsWith(cachePrefix) ||
      (basePath === '/voronkahr' && /^hrflow-static-v\d+$/.test(key))));
    await Promise.all(outdated.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Cache only the offline shell and its static images.
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (event.request.mode === 'navigate' && inApp(url.pathname)) {
    event.respondWith(fetch(event.request).catch(async () => await staticResponse(offlinePage) ?? Response.error()));
  } else if (staticPaths.includes(url.pathname)) {
    event.respondWith(staticResponse(event.request).then(response => response ?? fetch(event.request)));
  }
});

self.addEventListener('notificationclick', event => {
  if (!event.notification.tag.startsWith('hr-break-')) return;
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const existing = windows.find(client => {
      const url = new URL(client.url);
      return url.origin === self.location.origin && inApp(url.pathname);
    });
    if (existing) return existing.focus();
    return self.clients.openWindow(new URL(basePath, self.location.origin).href);
  })());
});
