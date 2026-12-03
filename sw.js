// Service Worker：アプリ本体をキャッシュしてオフラインでも開けるようにする。
// データ（api.github.com）はキャッシュしない。アプリを更新したら VERSION を上げる。
const VERSION = 'kl-v1';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/main.js',
  './js/util.js',
  './js/github.js',
  './js/store.js',
  './js/views/list.js',
  './js/views/detail.js',
  './js/views/add.js',
  './js/views/settings.js',
  './vendor/marked.esm.js',
  './vendor/purify.es.mjs',
  './icons/icon.svg',
  './icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/__data/')) return;

  // 共有メニューからの起動（?url=... 付き）も同じ index.html を返す
  const key = req.mode === 'navigate' ? './index.html' : req;

  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(key, { ignoreSearch: req.mode === 'navigate' });
      const network = fetch(req)
        .then((res) => {
          if (res.ok && req.mode !== 'navigate') cache.put(req, res.clone());
          if (res.ok && req.mode === 'navigate' && !url.search) cache.put('./index.html', res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
