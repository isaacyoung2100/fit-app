// 離線快取：頁面先拿網路上的最新版，沒網路（健身房收訊差）時用快取。
const CACHE = 'gymlog-v6';
const ASSETS = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
// 「我的」裡選主畫面圖示的八張小圖：順便存，少了哪張不影響安裝
const ICONS = ['caramel', 'gold', 'pets', 'navy', 'forest', 'lavender', 'red', 'graphite'].map((k) => `./icons/${k}-180.png`);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS).then(() => Promise.all(ICONS.map((u) => c.add(u).catch(() => {}))))));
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
    const p = new URL(req.url).pathname;
    if (p === '/' || p === '/index.html') {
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
    e.respondWith(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }));
    return;
  }
  // 食物表：網址帶版本（foods.js?v=…），存著就不用再抓；有新版就換掉舊的，沒網路時沒有新版就先用舊的
  if (new URL(req.url).pathname.endsWith('/foods.js')) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then(async (res) => {
      if (res.ok) {
        const copy = res.clone();
        await c.delete(req, { ignoreSearch: true });
        await c.put(req, copy);
      }
      return res;
    }).catch(async (err) => { const old = await c.match(req, { ignoreSearch: true }); if (old) return old; throw err; }))));
    return;
  }
  // 自己網站上的圖（可愛主題的 Lulu、Mimi、主畫面圖示）：先用存著的，同時在背景更新。
  // 瀏覽器自己只會留一小時，不存的話在沒訊號的健身房打開，圖會全部破掉
  if (/\.(png|webp|svg)$/.test(new URL(req.url).pathname)) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(req).then((hit) => {
      const fresh = fetch(req).then((res) => {
        if (res.ok) c.put(req, res.clone());
        return res;
      });
      if (!hit) return fresh;
      e.waitUntil(fresh.catch(() => {}));
      return hit;
    })));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});

// 後端送來的推播：休息結束、好友貼了貼紙。一定要跳通知，iPhone 才會一直讓我們推
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {}; }
  const friend = d.tag === 'friend';
  e.waitUntil(self.registration.showNotification(d.title || (/^zh/i.test(self.navigator.language || '') ? '休息結束，該上了！' : "Rest's over. Time for the next set!"), {
    body: d.body || '', tag: friend ? 'friend' : 'rest', renotify: true, icon: 'icon-192.png', badge: 'icon-192.png',
    vibrate: friend ? [120, 80, 120] : [300, 120, 300], data: { url: friend ? './#friends' : './#train' },
  }));
});

// 點了通知：回到 App（好友的通知打開好友頁）
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './#train';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list[0];
    if (!c) return self.clients.openWindow(url);
    c.postMessage({ go: url.split('#')[1] || '' });
    return c.focus();
  }));
});
