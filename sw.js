/* 나고야 여행 플래너 — 오프라인 캐시 (정적 파일만, 지도 타일·CDN은 제외) */
const CACHE = 'nagoya-trip-v3';
const ASSETS = ['./', 'index.html', 'style.css', 'app.js', 'plan.json', 'plan-b.json', 'manifest.webmanifest', 'icon.svg',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(ASSETS.map((a) => c.add(a).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) {
    // Leaflet CDN만 캐시 우선(오프라인 지도), 지도 타일은 네트워크 그대로
    if (url.hostname === 'unpkg.com' && url.pathname.includes('/leaflet@')) {
      e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => null);
        return res;
      })));
    }
    return;
  }
  // 일정 데이터(plan.json·plan-b.json)는 캐시보다 네트워크를 먼저 본다 — 일정 수정이 바로 보이도록.
  if (/\/plan(-b)?\.json$/.test(url.pathname)) {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => null);
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('plan.json')))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match('index.html'));
    })
  );
});
