// finalX (OU-37): one notification per order (tag includes the order id), and tapping it
// opens that order instead of the home page.
self.addEventListener('push', (event) => {
  let data = {
    title: 'Your order is ready!',
    body: 'Please collect your order from the counter.',
  };
  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text();
    }
  }
  const orderId = data.orderId || data.order_id || '';
  const tag = data.tag || (orderId ? `orderustaad-ready-${orderId}` : `orderustaad-ready-${Date.now()}`);
  const url = data.url || (orderId ? `/?track=${encodeURIComponent(orderId)}` : '/');

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag,
      renotify: true,
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url, orderId },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  const abs = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if (client.url === abs && 'focus' in client) return client.focus();
      }
      for (const client of clientsList) {
        if ('navigate' in client && 'focus' in client) {
          return client.navigate(abs).then((c) => (c ? c.focus() : undefined));
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(abs);
    })
  );
});
