const CACHE_NAME = 'omnisix-pwa-v39';
const STATIC_ASSETS = [
  '/manifest.json',
  '/app-icon.png',
  '/app-icon-round.png',
  '/pro-theme.css',
  '/pro-ui.js',
  '/gemini-voices-ui.js',
  '/meta-cloud-ui.js',
  '/saas-power-ui.js',
  '/delivery-settings-ui.js',
  '/whatzi_theme.css',
  '/whatzi_suite.css',
  '/mobile-fix.css',
  '/mobile-app-ui.css',
  '/mobile-app-ui.js',
  '/whatsapp-inbox.css',
  '/whatsapp-inbox.js',
  '/working-hours-ui.js',
  '/pwa-install.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws') || url.pathname.startsWith('/media/')) {
    return;
  }

  // Network-first for HTML & JS; cache fallback for offline resilience
  const isHtmlNav =
    req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');
  const fetchInput = isHtmlNav ? new Request(req, { cache: 'no-store' }) : req;

  event.respondWith(
    fetch(fetchInput)
      .then((res) => {
        if (res && res.ok && STATIC_ASSETS.includes(url.pathname)) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'OmniSix AI Cloud Alert',
    body: 'New customer activity received.',
    tag: 'omnisix-push',
    url: '/portal',
    icon: '/app-icon.png',
    badge: '/app-icon-round.png'
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = Object.assign(payload, parsed || {});
    } catch (_) {
      payload.body = event.data.text() || payload.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'OmniSix AI', {
      body: payload.body || '',
      icon: payload.icon || '/app-icon.png',
      badge: payload.badge || '/app-icon-round.png',
      tag: payload.tag || 'omnisix-push',
      renotify: true,
      data: { url: payload.url || '/portal' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/portal';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if (client && 'focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
