// Alte Version entfernt: Service Worker löscht seine Caches und meldet sich ab.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('tp-')) await caches.delete(k)
  await self.registration.unregister()
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('https://lexsteffes.github.io/Taktiktafel/#/training')
})()))
