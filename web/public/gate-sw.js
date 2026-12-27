/*
 * Keeps the gate pages (/security/...) opening when the venue has no network.
 * Registered with scope /security/, so it only ever handles the gate pages
 * and the files they load. API calls are never cached here: the page keeps
 * its own copy of the guest list and queues check-ins itself.
 */

const CACHE = 'bidden-gate-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bidden-gate-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isStaticAsset = (url) =>
  url.origin === self.location.origin && url.pathname.startsWith('/_next/static/');

const isFont = (url) =>
  url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

// Pages: network first (so ushers get updates), the saved copy when offline.
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      // One copy per path: ?invitation=... links share the page.
      const url = new URL(request.url);
      cache.put(url.origin + url.pathname, response.clone());
    }
    return response;
  } catch {
    const url = new URL(request.url);
    const cached = await cache.match(url.origin + url.pathname);
    if (cached) return cached;
    // Never opened this exact page: fall back to the event's check-in page.
    const checkin = url.pathname.match(/^\/security\/event\/[^/]+/);
    if (checkin) {
      const fallback = await cache.match(`${url.origin}${checkin[0]}/checkin`);
      if (fallback) return fallback;
    }
    return new Response('<h1>Offline</h1><p>Open the gate page once with a connection so it works offline.</p>', {
      status: 503,
      headers: { 'Content-Type': 'text/html' },
    });
  }
}

// Built JS/CSS and fonts never change at the same URL: cache first.
async function asset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === self.location.origin && url.pathname.startsWith('/security/')) {
    event.respondWith(page(request));
    return;
  }
  if (isStaticAsset(url) || isFont(url)) {
    event.respondWith(asset(request));
  }
});
