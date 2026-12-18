/* Service Worker：快取介面檔案供離線開啟；查詢資料一律即時取得，不快取。 */
const VERSION = 'ipq-v1';
const SHELL = [
  './', 'index.html', 'css/style.css', 'js/i18n.js', 'js/sources.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon.svg',
  'i18n/zh-TW.json', 'i18n/en.json', 'i18n/ja.json', 'i18n/ko.json', 'i18n/es.json', 'i18n/fr.json',
  'i18n/de.json', 'i18n/pt.json', 'i18n/ru.json', 'i18n/vi.json', 'i18n/th.json', 'i18n/id.json'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // 只處理同網域的 GET；第三方 API 與 /cdn-cgi/ 直接走網路
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/cdn-cgi/')) return;
  // 網路優先，失敗時用快取（確保更新能即時生效）
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
