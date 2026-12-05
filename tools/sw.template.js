/* 오프라인 캐시용 서비스 워커 (tools/gen_sw.py 가 생성 — 직접 고치지 말 것) */
const VERSION = '__VERSION__';
const CACHE = 'pdf-tool-' + VERSION;
const ASSETS = __ASSETS__;

async function tell(msg) {
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    let done = 0;
    // 하나씩 받아 진행 상황을 알린다. 하나라도 실패하면 설치 실패(불완전한 오프라인 방지).
    for (const url of ASSETS) {
      if (!(await cache.match(url))) {
        const res = await fetch(url, { cache: 'reload' });
        if (!res.ok) throw new Error('캐시 실패: ' + url);
        await cache.put(url, res);
      }
      done++;
      if (done % 10 === 0 || done === ASSETS.length) tell({ type: 'progress', done, total: ASSETS.length });
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('pdf-tool-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
    tell({ type: 'ready' });
  })());
});

self.addEventListener('message', async (event) => {
  if (event.data && event.data.type === 'status' && event.ports[0]) {
    const cache = await caches.open(CACHE);
    const keys = await cache.keys();
    event.ports[0].postMessage({ ready: keys.length >= ASSETS.length });
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const index = await cache.match('index.html');
      try { return await fetch(req); } catch { if (index) return index; throw new Error('offline'); }
    }
    return fetch(req);
  })());
});
