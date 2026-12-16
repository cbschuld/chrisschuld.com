// Retires the service worker left behind by the old Jekyll (Chirpy) site.
// Browsers that still run it check this URL for updates; this version clears
// the old offline cache, unregisters itself and reloads open tabs so they
// load the current site straight from the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach((c) => c.navigate(c.url));
  })());
});
