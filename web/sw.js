// Service worker de KloniDesk : rend l'appli installable (telephone, PC) ; aucune mise en cache (toujours la page du serveur).
// Clic sur une notification = ouvre (ou remet devant) KloniDesk sur la bonne session.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* reseau direct : pas de cache */ });
// Notification envoyee par KloniDesk (chiffree de bout en bout) : session qui t'attend ou qui a fini
self.addEventListener('push', e => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch (er) { m = { title: 'KloniDesk', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'KloniDesk', { body: m.body || '', tag: m.tag || undefined, renotify: !!m.tag, icon: '/icon.png', badge: '/icon.png', data: { url: m.url || '/', id: m.id || '' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) { c.postMessage({ kloni: 'open', id: e.notification.data && e.notification.data.id }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
