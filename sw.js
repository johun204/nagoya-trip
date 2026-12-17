/* 나고야 여행 플래너 — 오프라인 지원 + 즉시 갱신
   - 일정(plan.json·plan-b.json): HTTP 캐시까지 우회(no-store)한 네트워크 우선 → 수정이 바로 보임
   - 앱 셸(index.html·app.js·style.css·manifest·아이콘): ETag 재검증(no-cache) 네트워크 우선 → 온라인이면 항상 최신
   - Leaflet CDN만 캐시 우선(오프라인 지도), 지도 타일은 그대로 통과
   ※ <link>/<script> 요청은 no-cors라 Request 복제 시 캐시 모드가 먹지 않는다 → URL로 새 Request를 만들어 cors 모드로 받는다.
*/
const CACHE = 'nagoya-trip-v7';
// index.html의 ?v= 와 같이 맞춘다 — URL이 바뀌면 브라우저 10분 캐시를 타지 않는다
const ASSETS = ['./', 'index.html', 'style.css?v=7', 'app.js?v=7', 'plan.json', 'plan-b.json', 'manifest.webmanifest?v=7',
  'icon.svg', 'icon-192.png', 'icon-512.png',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'];

const putInCache = (key, res) => {
  const copy = res.clone();
  caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => null);
};
// 같은 오리진 리소스는 정상 응답만 저장(404·오류 페이지가 캐시를 덮지 않게)
const storeFresh = (key, res) => { if (res && res.ok) putInCache(key, res); };

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // 설치 시점의 HTTP 캐시를 물지 않도록 reload로 새로 받는다
    await Promise.all(ASSETS.map(async (a) => {
      try {
        const res = await fetch(new Request(a, { cache: 'reload' }));
        if (res.ok) await c.put(a, res);
      } catch (err) { /* 오프라인이어도 설치는 계속 */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 네트워크 우선: 성공하면 캐시를 갱신하고 그 응답을 쓰고, 실패(오프라인)할 때만 캐시로 대체
function networkFirst(e, cacheMode) {
  const req = new Request(e.request.url, { cache: cacheMode, credentials: 'same-origin' });
  return fetch(req)
    .then((res) => { storeFresh(e.request.url, res); return res; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })
      .then((hit) => hit
        || (e.request.mode === 'navigate' ? caches.match('index.html') : null)
        || new Response('', { status: 504, statusText: 'offline' })));
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  if (url.origin !== self.location.origin) {
    // Leaflet CDN만 캐시 우선(오프라인 지도), 지도 타일 등은 네트워크 그대로
    if (url.hostname === 'unpkg.com' && url.pathname.includes('/leaflet@')) {
      e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        putInCache(e.request, res);
        return res;
      })));
    }
    return;
  }

  // 일정 데이터는 브라우저 HTTP 캐시를 완전히 건너뛴다 — 수정 즉시 반영
  if (/\/plan(-b)?\.json$/.test(url.pathname)) {
    e.respondWith(networkFirst(e, 'no-store'));
    return;
  }

  // 앱 셸도 네트워크 우선(ETag 재검증) — 온라인이면 최신 HTML/JS/CSS, 오프라인일 때만 캐시
  e.respondWith(networkFirst(e, 'no-cache'));
});
