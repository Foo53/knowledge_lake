// Service Worker：アプリ本体をキャッシュしてオフラインでも開けるようにする。
// ネットワーク優先（更新がすぐ反映される）。通信できないときだけキャッシュを使う。
// データ（api.github.com）はキャッシュしない。
const VERSION = 'kl-v6';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/main.js',
  './js/util.js',
  './js/github.js',
  './js/store.js',
  './js/state.js',
  './js/kb/core.js',
  './js/kb/genres.js',
  './js/kb/model.js',
  './js/kb/repository.js',
  './js/kb/search.js',
  './js/kb/digest.js',
  './js/kb/visual.js',
  './js/views/body.js',
  './css/visual.css',
  './js/graph/layout.js',
  './js/graph/renderer.js',
  './js/views/galaxy.js',
  './js/views/library.js',
  './js/views/inspector.js',
  './js/views/search.js',
  './js/views/filters.js',
  './js/views/analytics.js',
  './js/views/timeline.js',
  './js/views/workflows.js',
  './js/views/list.js',
  './js/views/detail.js',
  './js/views/add.js',
  './js/views/inbox.js',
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

  const nav = req.mode === 'navigate';
  e.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        // 共有メニューからの起動（?url=... 付き）は index.html として保存しない
        if (res.ok && !(nav && url.search)) cache.put(nav ? './index.html' : req, res.clone());
        return res;
      } catch (err) {
        const cached = await cache.match(nav ? './index.html' : req, { ignoreSearch: nav });
        if (cached) return cached;
        throw err;
      }
    })()
  );
});
