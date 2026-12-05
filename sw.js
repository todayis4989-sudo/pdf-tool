/* 오프라인 캐시용 서비스 워커 (tools/gen_sw.py 가 생성 — 직접 고치지 말 것) */
const VERSION = 'd87a8ed8bae6';
const CACHE = 'pdf-tool-' + VERSION;
const ASSETS = [
"./",
".nojekyll",
"app.css",
"app.js",
"imgpdf.js",
"licenses.html",
"manifest.webmanifest",
"ocrlayer.js",
"pdfcore.js",
"preprocess.js",
"scan.js",
"icons/icon-192-maskable.png",
"icons/icon-192.png",
"icons/icon-512-maskable.png",
"icons/icon-512.png",
"lib/fflate.LICENSE",
"lib/fflate.min.js",
"lib/fontkit.LICENSE",
"lib/fontkit.umd.min.js",
"lib/pdf-lib.LICENSE.md",
"lib/pdf-lib.min.js",
"lib/fonts/NanumGothic.LICENSE",
"lib/fonts/NanumGothic.ttf",
"lib/fonts/NotoSansCJK.LICENSE",
"lib/fonts/NotoSansCJKkr-Regular.ttf",
"lib/pdfjs/LICENSE",
"lib/pdfjs/pdf.min.mjs",
"lib/pdfjs/pdf.worker.min.mjs",
"lib/pdfjs/cmaps/78-EUC-H.bcmap",
"lib/pdfjs/cmaps/78-EUC-V.bcmap",
"lib/pdfjs/cmaps/78-H.bcmap",
"lib/pdfjs/cmaps/78-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/78-RKSJ-V.bcmap",
"lib/pdfjs/cmaps/78-V.bcmap",
"lib/pdfjs/cmaps/78ms-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/78ms-RKSJ-V.bcmap",
"lib/pdfjs/cmaps/83pv-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/90ms-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/90ms-RKSJ-V.bcmap",
"lib/pdfjs/cmaps/90msp-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/90msp-RKSJ-V.bcmap",
"lib/pdfjs/cmaps/90pv-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/90pv-RKSJ-V.bcmap",
"lib/pdfjs/cmaps/Add-H.bcmap",
"lib/pdfjs/cmaps/Add-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/Add-RKSJ-V.bcmap",
"lib/pdfjs/cmaps/Add-V.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-0.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-1.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-2.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-3.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-4.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-5.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-6.bcmap",
"lib/pdfjs/cmaps/Adobe-CNS1-UCS2.bcmap",
"lib/pdfjs/cmaps/Adobe-GB1-0.bcmap",
"lib/pdfjs/cmaps/Adobe-GB1-1.bcmap",
"lib/pdfjs/cmaps/Adobe-GB1-2.bcmap",
"lib/pdfjs/cmaps/Adobe-GB1-3.bcmap",
"lib/pdfjs/cmaps/Adobe-GB1-4.bcmap",
"lib/pdfjs/cmaps/Adobe-GB1-5.bcmap",
"lib/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-0.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-1.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-2.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-3.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-4.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-5.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-6.bcmap",
"lib/pdfjs/cmaps/Adobe-Japan1-UCS2.bcmap",
"lib/pdfjs/cmaps/Adobe-Korea1-0.bcmap",
"lib/pdfjs/cmaps/Adobe-Korea1-1.bcmap",
"lib/pdfjs/cmaps/Adobe-Korea1-2.bcmap",
"lib/pdfjs/cmaps/Adobe-Korea1-UCS2.bcmap",
"lib/pdfjs/cmaps/B5-H.bcmap",
"lib/pdfjs/cmaps/B5-V.bcmap",
"lib/pdfjs/cmaps/B5pc-H.bcmap",
"lib/pdfjs/cmaps/B5pc-V.bcmap",
"lib/pdfjs/cmaps/CNS-EUC-H.bcmap",
"lib/pdfjs/cmaps/CNS-EUC-V.bcmap",
"lib/pdfjs/cmaps/CNS1-H.bcmap",
"lib/pdfjs/cmaps/CNS1-V.bcmap",
"lib/pdfjs/cmaps/CNS2-H.bcmap",
"lib/pdfjs/cmaps/CNS2-V.bcmap",
"lib/pdfjs/cmaps/ETHK-B5-H.bcmap",
"lib/pdfjs/cmaps/ETHK-B5-V.bcmap",
"lib/pdfjs/cmaps/ETen-B5-H.bcmap",
"lib/pdfjs/cmaps/ETen-B5-V.bcmap",
"lib/pdfjs/cmaps/ETenms-B5-H.bcmap",
"lib/pdfjs/cmaps/ETenms-B5-V.bcmap",
"lib/pdfjs/cmaps/EUC-H.bcmap",
"lib/pdfjs/cmaps/EUC-V.bcmap",
"lib/pdfjs/cmaps/Ext-H.bcmap",
"lib/pdfjs/cmaps/Ext-RKSJ-H.bcmap",
"lib/pdfjs/cmaps/Ext-RKSJ-V.bcmap",
"lib/pdfjs/cmaps/Ext-V.bcmap",
"lib/pdfjs/cmaps/GB-EUC-H.bcmap",
"lib/pdfjs/cmaps/GB-EUC-V.bcmap",
"lib/pdfjs/cmaps/GB-H.bcmap",
"lib/pdfjs/cmaps/GB-V.bcmap",
"lib/pdfjs/cmaps/GBK-EUC-H.bcmap",
"lib/pdfjs/cmaps/GBK-EUC-V.bcmap",
"lib/pdfjs/cmaps/GBK2K-H.bcmap",
"lib/pdfjs/cmaps/GBK2K-V.bcmap",
"lib/pdfjs/cmaps/GBKp-EUC-H.bcmap",
"lib/pdfjs/cmaps/GBKp-EUC-V.bcmap",
"lib/pdfjs/cmaps/GBT-EUC-H.bcmap",
"lib/pdfjs/cmaps/GBT-EUC-V.bcmap",
"lib/pdfjs/cmaps/GBT-H.bcmap",
"lib/pdfjs/cmaps/GBT-V.bcmap",
"lib/pdfjs/cmaps/GBTpc-EUC-H.bcmap",
"lib/pdfjs/cmaps/GBTpc-EUC-V.bcmap",
"lib/pdfjs/cmaps/GBpc-EUC-H.bcmap",
"lib/pdfjs/cmaps/GBpc-EUC-V.bcmap",
"lib/pdfjs/cmaps/H.bcmap",
"lib/pdfjs/cmaps/HKdla-B5-H.bcmap",
"lib/pdfjs/cmaps/HKdla-B5-V.bcmap",
"lib/pdfjs/cmaps/HKdlb-B5-H.bcmap",
"lib/pdfjs/cmaps/HKdlb-B5-V.bcmap",
"lib/pdfjs/cmaps/HKgccs-B5-H.bcmap",
"lib/pdfjs/cmaps/HKgccs-B5-V.bcmap",
"lib/pdfjs/cmaps/HKm314-B5-H.bcmap",
"lib/pdfjs/cmaps/HKm314-B5-V.bcmap",
"lib/pdfjs/cmaps/HKm471-B5-H.bcmap",
"lib/pdfjs/cmaps/HKm471-B5-V.bcmap",
"lib/pdfjs/cmaps/HKscs-B5-H.bcmap",
"lib/pdfjs/cmaps/HKscs-B5-V.bcmap",
"lib/pdfjs/cmaps/Hankaku.bcmap",
"lib/pdfjs/cmaps/Hiragana.bcmap",
"lib/pdfjs/cmaps/KSC-EUC-H.bcmap",
"lib/pdfjs/cmaps/KSC-EUC-V.bcmap",
"lib/pdfjs/cmaps/KSC-H.bcmap",
"lib/pdfjs/cmaps/KSC-Johab-H.bcmap",
"lib/pdfjs/cmaps/KSC-Johab-V.bcmap",
"lib/pdfjs/cmaps/KSC-V.bcmap",
"lib/pdfjs/cmaps/KSCms-UHC-H.bcmap",
"lib/pdfjs/cmaps/KSCms-UHC-HW-H.bcmap",
"lib/pdfjs/cmaps/KSCms-UHC-HW-V.bcmap",
"lib/pdfjs/cmaps/KSCms-UHC-V.bcmap",
"lib/pdfjs/cmaps/KSCpc-EUC-H.bcmap",
"lib/pdfjs/cmaps/KSCpc-EUC-V.bcmap",
"lib/pdfjs/cmaps/Katakana.bcmap",
"lib/pdfjs/cmaps/LICENSE",
"lib/pdfjs/cmaps/NWP-H.bcmap",
"lib/pdfjs/cmaps/NWP-V.bcmap",
"lib/pdfjs/cmaps/RKSJ-H.bcmap",
"lib/pdfjs/cmaps/RKSJ-V.bcmap",
"lib/pdfjs/cmaps/Roman.bcmap",
"lib/pdfjs/cmaps/UniCNS-UCS2-H.bcmap",
"lib/pdfjs/cmaps/UniCNS-UCS2-V.bcmap",
"lib/pdfjs/cmaps/UniCNS-UTF16-H.bcmap",
"lib/pdfjs/cmaps/UniCNS-UTF16-V.bcmap",
"lib/pdfjs/cmaps/UniCNS-UTF32-H.bcmap",
"lib/pdfjs/cmaps/UniCNS-UTF32-V.bcmap",
"lib/pdfjs/cmaps/UniCNS-UTF8-H.bcmap",
"lib/pdfjs/cmaps/UniCNS-UTF8-V.bcmap",
"lib/pdfjs/cmaps/UniGB-UCS2-H.bcmap",
"lib/pdfjs/cmaps/UniGB-UCS2-V.bcmap",
"lib/pdfjs/cmaps/UniGB-UTF16-H.bcmap",
"lib/pdfjs/cmaps/UniGB-UTF16-V.bcmap",
"lib/pdfjs/cmaps/UniGB-UTF32-H.bcmap",
"lib/pdfjs/cmaps/UniGB-UTF32-V.bcmap",
"lib/pdfjs/cmaps/UniGB-UTF8-H.bcmap",
"lib/pdfjs/cmaps/UniGB-UTF8-V.bcmap",
"lib/pdfjs/cmaps/UniJIS-UCS2-H.bcmap",
"lib/pdfjs/cmaps/UniJIS-UCS2-HW-H.bcmap",
"lib/pdfjs/cmaps/UniJIS-UCS2-HW-V.bcmap",
"lib/pdfjs/cmaps/UniJIS-UCS2-V.bcmap",
"lib/pdfjs/cmaps/UniJIS-UTF16-H.bcmap",
"lib/pdfjs/cmaps/UniJIS-UTF16-V.bcmap",
"lib/pdfjs/cmaps/UniJIS-UTF32-H.bcmap",
"lib/pdfjs/cmaps/UniJIS-UTF32-V.bcmap",
"lib/pdfjs/cmaps/UniJIS-UTF8-H.bcmap",
"lib/pdfjs/cmaps/UniJIS-UTF8-V.bcmap",
"lib/pdfjs/cmaps/UniJIS2004-UTF16-H.bcmap",
"lib/pdfjs/cmaps/UniJIS2004-UTF16-V.bcmap",
"lib/pdfjs/cmaps/UniJIS2004-UTF32-H.bcmap",
"lib/pdfjs/cmaps/UniJIS2004-UTF32-V.bcmap",
"lib/pdfjs/cmaps/UniJIS2004-UTF8-H.bcmap",
"lib/pdfjs/cmaps/UniJIS2004-UTF8-V.bcmap",
"lib/pdfjs/cmaps/UniJISPro-UCS2-HW-V.bcmap",
"lib/pdfjs/cmaps/UniJISPro-UCS2-V.bcmap",
"lib/pdfjs/cmaps/UniJISPro-UTF8-V.bcmap",
"lib/pdfjs/cmaps/UniJISX0213-UTF32-H.bcmap",
"lib/pdfjs/cmaps/UniJISX0213-UTF32-V.bcmap",
"lib/pdfjs/cmaps/UniJISX02132004-UTF32-H.bcmap",
"lib/pdfjs/cmaps/UniJISX02132004-UTF32-V.bcmap",
"lib/pdfjs/cmaps/UniKS-UCS2-H.bcmap",
"lib/pdfjs/cmaps/UniKS-UCS2-V.bcmap",
"lib/pdfjs/cmaps/UniKS-UTF16-H.bcmap",
"lib/pdfjs/cmaps/UniKS-UTF16-V.bcmap",
"lib/pdfjs/cmaps/UniKS-UTF32-H.bcmap",
"lib/pdfjs/cmaps/UniKS-UTF32-V.bcmap",
"lib/pdfjs/cmaps/UniKS-UTF8-H.bcmap",
"lib/pdfjs/cmaps/UniKS-UTF8-V.bcmap",
"lib/pdfjs/cmaps/V.bcmap",
"lib/pdfjs/cmaps/WP-Symbol.bcmap",
"lib/pdfjs/standard_fonts/FoxitDingbats.pfb",
"lib/pdfjs/standard_fonts/FoxitFixed.pfb",
"lib/pdfjs/standard_fonts/FoxitFixedBold.pfb",
"lib/pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb",
"lib/pdfjs/standard_fonts/FoxitFixedItalic.pfb",
"lib/pdfjs/standard_fonts/FoxitSerif.pfb",
"lib/pdfjs/standard_fonts/FoxitSerifBold.pfb",
"lib/pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb",
"lib/pdfjs/standard_fonts/FoxitSerifItalic.pfb",
"lib/pdfjs/standard_fonts/FoxitSymbol.pfb",
"lib/pdfjs/standard_fonts/LICENSE_FOXIT",
"lib/pdfjs/standard_fonts/LICENSE_LIBERATION",
"lib/pdfjs/standard_fonts/LiberationSans-Bold.ttf",
"lib/pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf",
"lib/pdfjs/standard_fonts/LiberationSans-Italic.ttf",
"lib/pdfjs/standard_fonts/LiberationSans-Regular.ttf",
"lib/tessdata/eng.traineddata.gz",
"lib/tessdata/kor.traineddata.gz",
"lib/tesseract/LICENSE.md",
"lib/tesseract/tesseract.min.js",
"lib/tesseract/worker.min.js",
"lib/tesseract/core/LICENSE",
"lib/tesseract/core/tesseract-core-lstm.wasm.js",
"lib/tesseract/core/tesseract-core-simd-lstm.wasm.js",
"index.html"
];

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
