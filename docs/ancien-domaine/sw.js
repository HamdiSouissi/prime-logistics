/* Ancienne adresse : ce service worker remplace celui de l'application, vide ses caches et se retire.
   Les données locales du téléphone (IndexedDB) ne sont pas touchées. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const nom of await caches.keys()) await caches.delete(nom);
    await self.registration.unregister();
  })());
});
