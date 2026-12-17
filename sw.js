/* Copybook offline cache. Version f4ffd02355: a new version replaces the cache when the app is updated. */
const CACHE = 'copybook-f4ffd02355';
const FILES = ["./", "index.html", "app.js", "data.js", "fonts.css", "icon.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "manifest.webmanifest", "fonts/GolosText-400-cyrillic-ext.woff2", "fonts/GolosText-400-cyrillic.woff2", "fonts/GolosText-400-latin-ext.woff2", "fonts/GolosText-400-latin.woff2", "fonts/GolosText-500-cyrillic-ext.woff2", "fonts/GolosText-500-cyrillic.woff2", "fonts/GolosText-500-latin-ext.woff2", "fonts/GolosText-500-latin.woff2", "fonts/GolosText-600-cyrillic-ext.woff2", "fonts/GolosText-600-cyrillic.woff2", "fonts/GolosText-600-latin-ext.woff2", "fonts/GolosText-600-latin.woff2", "fonts/PTSerif-400-cyrillic-ext.woff2", "fonts/PTSerif-400-cyrillic.woff2", "fonts/PTSerif-400-latin-ext.woff2", "fonts/PTSerif-400-latin.woff2", "fonts/PTSerif-400i-cyrillic-ext.woff2", "fonts/PTSerif-400i-cyrillic.woff2", "fonts/PTSerif-400i-latin-ext.woff2", "fonts/PTSerif-400i-latin.woff2", "fonts/PTSerif-700-cyrillic-ext.woff2", "fonts/PTSerif-700-cyrillic.woff2", "fonts/PTSerif-700-latin-ext.woff2", "fonts/PTSerif-700-latin.woff2"];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('copybook-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
