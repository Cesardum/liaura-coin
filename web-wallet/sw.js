const CACHE_NAME = 'liaura-wallet-v45-verified-subaddresses';
const CORE_ASSETS = ['/wallet', '/manifest.json', '/v45-crypto-liaura.bundle.js', '/v45-liaura-signer.js', '/v45-liaura-signer.wasm', '/v45-sync-core-v43.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS.map(url => new Request(url, { cache: 'reload' }))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('liaura-wallet-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.url.includes('/api/')) return;
  const url = new URL(event.request.url);
  if (['/wallet', '/wallet.html', '/v45-crypto-liaura.bundle.js', '/v45-liaura-signer.js', '/v45-liaura-signer.wasm', '/v45-sync-core-v43.js'].includes(url.pathname)) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (!res.ok) return res;
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          return res;
        })
        .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match(event.request)))
    );
    return;
  }
  event.respondWith(fetch(event.request).catch(() => caches.open(CACHE_NAME).then((cache) => cache.match(event.request))));
});
