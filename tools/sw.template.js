/* 오프라인 캐시용 서비스 워커 (tools/gen_sw.py 가 생성 — 직접 고치지 말 것) */
const VERSION = '__VERSION__';
const CACHE = 'pdf-tool-' + VERSION;
const ASSETS = __ASSETS__;

async function tell(msg) {
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg);
}

async function sha16(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  let s = ''; for (let i = 0; i < 8; i++) s += d[i].toString(16).padStart(2, '0');
  return s;
}

// 설치(새 버전 받기): 이미 받아 둔 예전 버전 캐시에서 내용 해시가 같은 파일은 그대로 옮기고,
// 바뀐 파일만 네트워크에서 받는다. 받은 파일도 해시를 확인해 버전이 섞이지 않게 한다.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const olds = [];
    for (const k of await caches.keys()) if (k.startsWith('pdf-tool-') && k !== CACHE) olds.push(await caches.open(k));
    const update = olds.length > 0;
    let done = 0, fetched = 0;
    for (const [url, hash] of ASSETS) {
      if (!(await cache.match(url))) {
        let res = null;
        for (const oc of olds) {
          const r = await oc.match(url);
          if (!r) continue;
          const buf = await r.arrayBuffer();
          if ((await sha16(buf)) === hash) { res = new Response(buf, { status: r.status, statusText: r.statusText, headers: r.headers }); break; }
        }
        if (!res) {
          // 주소 뒤에 해시를 붙여 중간 캐시(CDN)의 예전 파일을 피한다
          const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'v=' + hash, { cache: 'reload' });
          if (!r.ok) throw new Error('받기 실패: ' + url);
          const buf = await r.arrayBuffer();
          if ((await sha16(buf)) !== hash) throw new Error('내용 불일치(배포 중일 수 있음): ' + url);
          res = new Response(buf, { status: r.status, statusText: r.statusText, headers: r.headers });
          fetched++;
        }
        await cache.put(url, res);
      }
      done++;
      if (done % 10 === 0 || done === ASSETS.length) tell({ type: 'progress', done, total: ASSETS.length, update, fetched });
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('pdf-tool-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
    tell({ type: 'ready', version: VERSION });
  })());
});

self.addEventListener('message', async (event) => {
  if (event.data && event.data.type === 'status' && event.ports[0]) {
    const cache = await caches.open(CACHE);
    const keys = await cache.keys();
    event.ports[0].postMessage({ ready: keys.length >= ASSETS.length, version: VERSION });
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
