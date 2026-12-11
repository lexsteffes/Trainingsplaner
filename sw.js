/* Der Trainingsplaner ist umgezogen in die Taktiktafel.
   Dieser Service Worker ersetzt den alten: er löscht dessen Offline-Speicher,
   meldet sich ab und schickt offene Fenster zur Taktiktafel. */
const TARGET = 'https://lexsteffes.github.io/Taktiktafel/#/training';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => /^tp-v/.test(k)).map((k) => caches.delete(k)));
    await self.registration.unregister();
    const wins = await self.clients.matchAll({ type: 'window' });
    for (const w of wins) { try { await w.navigate(TARGET); } catch (err) { /* egal */ } }
  })());
});
