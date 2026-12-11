// 離線快取：頁面先拿網路上的最新版，沒網路（健身房收訊差）時用快取。
const CACHE = 'gymlog-v5';
const ASSETS = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // Firebase 的程式庫（版本固定）也快取起來，沒網路時 App 照樣能開
  if (req.method === 'GET' && req.url.startsWith('https://www.gstatic.com/firebasejs/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      // no-cache：每次都跟伺服器確認有沒有新版（不然瀏覽器可能拿 10 分鐘內的舊頁面）
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./', copy));
          return res;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});

// 休息結束的推播（後端在休息結束時送來）：一定要跳通知，iPhone 才會一直讓我們推
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {}; }
  e.waitUntil(self.registration.showNotification(d.title || '休息結束，該上了！', {
    body: d.body || '', tag: 'rest', renotify: true, icon: 'icon-192.png', badge: 'icon-192.png', vibrate: [300, 120, 300], data: { url: './#train' },
  }));
});

// 休息結束的通知：點了回到 App
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list[0];
    return c ? c.focus() : self.clients.openWindow('./#train');
  }));
});
