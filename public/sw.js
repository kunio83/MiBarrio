// No offline cache of private pages/API responses. Push works independently of an open tab.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let data;
    try { data = event.data.json(); } catch { return; }
    if (!data || typeof data.recipientId !== 'string') return;
    // Drop queued notifications after logout/account changes, including when a provider already accepted them.
    try {
      const response = await fetch('/api/notifications/identity', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok || (await response.json()).id !== data.recipientId) return;
    } catch { return; }
    const url = /^\/app(?:\?|$)/.test(data.url || '') ? data.url : '/app';
    const panic = data.severity === 'panic';
    await self.registration.showNotification(data.title || 'MiBarrio', { body: data.body || 'Hay un aviso para vos.', icon: '/icons/icon-192.png', badge: '/icon.svg', tag: data.tag, data: { url }, requireInteraction: true, renotify: panic && Boolean(data.tag), vibrate: panic ? [500, 150, 500, 150, 500] : [200, 100, 200], actions: [{ action: 'open', title: 'Ver aviso' }] });
    for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      if (new URL(client.url).origin === self.location.origin) client.postMessage({ type: 'mibarrio-push' });
    }
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const path = event.notification.data?.url;
    const url = new URL(/^\/app(?:\?|$)/.test(path || '') ? path : '/app', self.location.origin).href;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) { await existing.navigate(url); await existing.focus(); } else await self.clients.openWindow(url);
  })());
});
