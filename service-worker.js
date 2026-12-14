const CACHE_NAME = 'portfolio-pro-v20';
const APP_SHELL = [
  './',
  './index.html',
  './styles/final.html',
  './assets/hero-character-clay-alt-03-hand-resting.png',
  './manifest.webmanifest',
  './favicon.ico',
  './icons/app-icon.svg',
  './icons/app-icon-192.png',
  './icons/app-icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32x32.png',
  './data/meals.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

const putInCache = async (request, response) => {
  if (!response || !response.ok) return response;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response.clone());
  return response;
};

const networkFirst = async (request, fallbackUrl) => {
  try {
    return await putInCache(request, await fetch(request));
  } catch (error) {
    return (await caches.match(request, { ignoreSearch: true }))
      || (fallbackUrl && await caches.match(fallbackUrl, { ignoreSearch: true }))
      || Response.error();
  }
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, './styles/final.html'));
    return;
  }

  if (url.pathname.endsWith('/data/meals.json')) {
    event.respondWith(networkFirst(request, './data/meals.json'));
    return;
  }

  if (url.pathname.includes('/study/')) {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => putInCache(request, response));
    })
  );
});
