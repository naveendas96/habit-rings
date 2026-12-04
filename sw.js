// Habit Rings service worker: shows push reminders and opens the app when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {title: 'Habit Rings', body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Habit Rings', {
    body: d.body || '', tag: d.tag || undefined, icon: 'icon.svg', badge: 'icon.svg', data: {url: './'}
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const c of all) if ('focus' in c) return c.focus();
    return self.clients.openWindow(e.notification.data?.url || './');
  })());
});
