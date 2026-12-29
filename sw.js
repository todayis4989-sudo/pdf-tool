/* 오프라인 캐시용 서비스 워커 (tools/gen_sw.py 가 생성 — 직접 고치지 말 것) */
const VERSION = '73611eb48233';
const CACHE = 'pdf-tool-' + VERSION;
const ASSETS = [["./","a61e53a04dbb6c68"],
[".nojekyll","e3b0c44298fc1c14"],
["app.css","224f56c548f7fcec"],
["app.js","a908993ad0213705"],
["camera.js","a7fd6980dee74bfb"],
["imgpdf.js","c7718dae321a0d3f"],
["licenses.html","066b8178b497e223"],
["manifest.webmanifest","d32576db3bc4682f"],
["mp4cut.js","6ce66ff300f58ebf"],
["ocrlayer.js","af50f3f823e1cb69"],
["pdfcore.js","7ddc49b5301bd6fb"],
["preprocess.js","2f651c8d5e0cf68c"],
["scan.js","81159b772587c2ad"],
["scanjob.js","261d72eda4fc2d4e"],
["icons/icon-192-maskable.png","65e855f10da21df1"],
["icons/icon-192.png","922145854fdc543c"],
["icons/icon-512-maskable.png","2129ce9492ef96c6"],
["icons/icon-512.png","46125df8fa6c122e"],
["lib/fflate.LICENSE","805f6cb28bb8b6d3"],
["lib/fflate.min.js","c3b34f2e9f5e74d4"],
["lib/fontkit.LICENSE","46158d3b833eaa5f"],
["lib/fontkit.umd.min.js","d8df561b9fba98e2"],
["lib/pdf-lib.LICENSE.md","f2c9fc00fdb66eb9"],
["lib/pdf-lib.min.js","0f9a5cad07941f08"],
["lib/fonts/NanumGothic.LICENSE","1c09d5a13702fa8e"],
["lib/fonts/NanumGothic.ttf","48a28e97b34fc8e5"],
["lib/fonts/NotoSansCJK.LICENSE","6a73f9541c2de741"],
["lib/fonts/NotoSansCJKkr-Regular.ttf","572298d629f725be"],
["lib/pdfjs/LICENSE","0d542e0c8804e39a"],
["lib/pdfjs/pdf.min.mjs","27fc2a057a00f92a"],
["lib/pdfjs/pdf.worker.min.mjs","1baa1844c89c80a5"],
["lib/pdfjs/cmaps/78-EUC-H.bcmap","d92a261336dc18b8"],
["lib/pdfjs/cmaps/78-EUC-V.bcmap","61670bebc4e4827b"],
["lib/pdfjs/cmaps/78-H.bcmap","ece6415b853d61e1"],
["lib/pdfjs/cmaps/78-RKSJ-H.bcmap","696b1f973c976234"],
["lib/pdfjs/cmaps/78-RKSJ-V.bcmap","53cb6d560ab377da"],
["lib/pdfjs/cmaps/78-V.bcmap","289000f02fd34872"],
["lib/pdfjs/cmaps/78ms-RKSJ-H.bcmap","a2442595218f5f8b"],
["lib/pdfjs/cmaps/78ms-RKSJ-V.bcmap","f8ddceba96bfd9d3"],
["lib/pdfjs/cmaps/83pv-RKSJ-H.bcmap","44040051ec818fe0"],
["lib/pdfjs/cmaps/90ms-RKSJ-H.bcmap","c13e043e85ff715b"],
["lib/pdfjs/cmaps/90ms-RKSJ-V.bcmap","499bb916ce1adbe4"],
["lib/pdfjs/cmaps/90msp-RKSJ-H.bcmap","7b8b3b8bbf821702"],
["lib/pdfjs/cmaps/90msp-RKSJ-V.bcmap","6296c2b5c07dca81"],
["lib/pdfjs/cmaps/90pv-RKSJ-H.bcmap","fb5103f03d3a3454"],
["lib/pdfjs/cmaps/90pv-RKSJ-V.bcmap","7bcb5ad2ba55b966"],
["lib/pdfjs/cmaps/Add-H.bcmap","a2ffab28b9909981"],
["lib/pdfjs/cmaps/Add-RKSJ-H.bcmap","b29f4b52e2465d04"],
["lib/pdfjs/cmaps/Add-RKSJ-V.bcmap","2aa2232c283a3f5d"],
["lib/pdfjs/cmaps/Add-V.bcmap","25125d3b1be64e86"],
["lib/pdfjs/cmaps/Adobe-CNS1-0.bcmap","8c65be9d51a9f269"],
["lib/pdfjs/cmaps/Adobe-CNS1-1.bcmap","73152bc1a59cc594"],
["lib/pdfjs/cmaps/Adobe-CNS1-2.bcmap","a1b8d353bdef9584"],
["lib/pdfjs/cmaps/Adobe-CNS1-3.bcmap","2ffc0c75c79fafde"],
["lib/pdfjs/cmaps/Adobe-CNS1-4.bcmap","98a1f470c878c6b9"],
["lib/pdfjs/cmaps/Adobe-CNS1-5.bcmap","ddd6e29955eb8cb5"],
["lib/pdfjs/cmaps/Adobe-CNS1-6.bcmap","317bb2db71e0e5b7"],
["lib/pdfjs/cmaps/Adobe-CNS1-UCS2.bcmap","e665837f2197c6bd"],
["lib/pdfjs/cmaps/Adobe-GB1-0.bcmap","8b81cce8a11d510e"],
["lib/pdfjs/cmaps/Adobe-GB1-1.bcmap","0426983081788ec7"],
["lib/pdfjs/cmaps/Adobe-GB1-2.bcmap","e67b37a83b160ab3"],
["lib/pdfjs/cmaps/Adobe-GB1-3.bcmap","aa299afc3e12a287"],
["lib/pdfjs/cmaps/Adobe-GB1-4.bcmap","8fbd7d74c2ddb135"],
["lib/pdfjs/cmaps/Adobe-GB1-5.bcmap","c22cb2fcff24112f"],
["lib/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap","20507620260c0c93"],
["lib/pdfjs/cmaps/Adobe-Japan1-0.bcmap","464f08905236f570"],
["lib/pdfjs/cmaps/Adobe-Japan1-1.bcmap","4c823848722187d1"],
["lib/pdfjs/cmaps/Adobe-Japan1-2.bcmap","7810fb808e367e70"],
["lib/pdfjs/cmaps/Adobe-Japan1-3.bcmap","84deb1828711ad3d"],
["lib/pdfjs/cmaps/Adobe-Japan1-4.bcmap","3f8a4f974919c2b8"],
["lib/pdfjs/cmaps/Adobe-Japan1-5.bcmap","1d3ce4ff28d977f8"],
["lib/pdfjs/cmaps/Adobe-Japan1-6.bcmap","5609797b9401b30b"],
["lib/pdfjs/cmaps/Adobe-Japan1-UCS2.bcmap","66c5d0dc4964f409"],
["lib/pdfjs/cmaps/Adobe-Korea1-0.bcmap","dfb8c3874f0e5a8c"],
["lib/pdfjs/cmaps/Adobe-Korea1-1.bcmap","62f277b7b1c441c0"],
["lib/pdfjs/cmaps/Adobe-Korea1-2.bcmap","1d77068af462f96d"],
["lib/pdfjs/cmaps/Adobe-Korea1-UCS2.bcmap","857b723088be9725"],
["lib/pdfjs/cmaps/B5-H.bcmap","718ad0ffbef4c34f"],
["lib/pdfjs/cmaps/B5-V.bcmap","b5c3738351747762"],
["lib/pdfjs/cmaps/B5pc-H.bcmap","bab6028aead1d614"],
["lib/pdfjs/cmaps/B5pc-V.bcmap","41543142b9767f3b"],
["lib/pdfjs/cmaps/CNS-EUC-H.bcmap","e8f89cd61e6486b9"],
["lib/pdfjs/cmaps/CNS-EUC-V.bcmap","cae422bec2ac6dbe"],
["lib/pdfjs/cmaps/CNS1-H.bcmap","e8487971ab20cd16"],
["lib/pdfjs/cmaps/CNS1-V.bcmap","42df8076aaa75745"],
["lib/pdfjs/cmaps/CNS2-H.bcmap","bc6024d274d440f0"],
["lib/pdfjs/cmaps/CNS2-V.bcmap","2e4f70a8afd23a12"],
["lib/pdfjs/cmaps/ETHK-B5-H.bcmap","d2f10fa519336bc4"],
["lib/pdfjs/cmaps/ETHK-B5-V.bcmap","1fea3fd0d9f0f679"],
["lib/pdfjs/cmaps/ETen-B5-H.bcmap","87ee6b3f5bfda5fe"],
["lib/pdfjs/cmaps/ETen-B5-V.bcmap","47dc0d2c21e3bde3"],
["lib/pdfjs/cmaps/ETenms-B5-H.bcmap","d5f5a73da4173b7d"],
["lib/pdfjs/cmaps/ETenms-B5-V.bcmap","18252fca90f472f4"],
["lib/pdfjs/cmaps/EUC-H.bcmap","f9939cd57fccdc65"],
["lib/pdfjs/cmaps/EUC-V.bcmap","1283a50a706507c4"],
["lib/pdfjs/cmaps/Ext-H.bcmap","4000ed4e61a1c668"],
["lib/pdfjs/cmaps/Ext-RKSJ-H.bcmap","e0d2f0df337660e7"],
["lib/pdfjs/cmaps/Ext-RKSJ-V.bcmap","f617a22b6d67febb"],
["lib/pdfjs/cmaps/Ext-V.bcmap","c2087fb845a9e3ac"],
["lib/pdfjs/cmaps/GB-EUC-H.bcmap","928bad06fd84a48f"],
["lib/pdfjs/cmaps/GB-EUC-V.bcmap","a9ad88ac2479da52"],
["lib/pdfjs/cmaps/GB-H.bcmap","1018c777a8910b5b"],
["lib/pdfjs/cmaps/GB-V.bcmap","0b96789143c0bbf9"],
["lib/pdfjs/cmaps/GBK-EUC-H.bcmap","2103fed28650ede0"],
["lib/pdfjs/cmaps/GBK-EUC-V.bcmap","a7fd35dd14d9dbdb"],
["lib/pdfjs/cmaps/GBK2K-H.bcmap","3d919ae72af16c5c"],
["lib/pdfjs/cmaps/GBK2K-V.bcmap","b927fdfd595c07ce"],
["lib/pdfjs/cmaps/GBKp-EUC-H.bcmap","d15ebd8e81fb4fe8"],
["lib/pdfjs/cmaps/GBKp-EUC-V.bcmap","fdc736d46e642625"],
["lib/pdfjs/cmaps/GBT-EUC-H.bcmap","dc5f44e48a39f336"],
["lib/pdfjs/cmaps/GBT-EUC-V.bcmap","a1ad24e63653b8aa"],
["lib/pdfjs/cmaps/GBT-H.bcmap","8afda745a505763f"],
["lib/pdfjs/cmaps/GBT-V.bcmap","cdc2ec5c3c7c7033"],
["lib/pdfjs/cmaps/GBTpc-EUC-H.bcmap","7b23e2f7bfdb6c91"],
["lib/pdfjs/cmaps/GBTpc-EUC-V.bcmap","d7a1b13ead9ab511"],
["lib/pdfjs/cmaps/GBpc-EUC-H.bcmap","3c4a4eb82f05abe5"],
["lib/pdfjs/cmaps/GBpc-EUC-V.bcmap","215bdfa284270562"],
["lib/pdfjs/cmaps/H.bcmap","a0233e21047ec00b"],
["lib/pdfjs/cmaps/HKdla-B5-H.bcmap","5242bce18fb13ab4"],
["lib/pdfjs/cmaps/HKdla-B5-V.bcmap","2e0537f786c0791d"],
["lib/pdfjs/cmaps/HKdlb-B5-H.bcmap","fdc8159984bf5dbe"],
["lib/pdfjs/cmaps/HKdlb-B5-V.bcmap","b249eb9dcb915ab4"],
["lib/pdfjs/cmaps/HKgccs-B5-H.bcmap","ab64c7fc5e9b2e97"],
["lib/pdfjs/cmaps/HKgccs-B5-V.bcmap","02ebdf7cdffb5395"],
["lib/pdfjs/cmaps/HKm314-B5-H.bcmap","bfd8bbde6b36a9da"],
["lib/pdfjs/cmaps/HKm314-B5-V.bcmap","2a64a815cfb6fdd4"],
["lib/pdfjs/cmaps/HKm471-B5-H.bcmap","49d7c037758826b5"],
["lib/pdfjs/cmaps/HKm471-B5-V.bcmap","be24c109e78aa4fe"],
["lib/pdfjs/cmaps/HKscs-B5-H.bcmap","08599378f41d96b4"],
["lib/pdfjs/cmaps/HKscs-B5-V.bcmap","d073542b7dad1c4c"],
["lib/pdfjs/cmaps/Hankaku.bcmap","b454701f7aecd785"],
["lib/pdfjs/cmaps/Hiragana.bcmap","2ed669394756dd94"],
["lib/pdfjs/cmaps/KSC-EUC-H.bcmap","6784e16dbc5861c0"],
["lib/pdfjs/cmaps/KSC-EUC-V.bcmap","fdb36bad85e99248"],
["lib/pdfjs/cmaps/KSC-H.bcmap","c1f6d61f1d3304fd"],
["lib/pdfjs/cmaps/KSC-Johab-H.bcmap","939993d213f68db7"],
["lib/pdfjs/cmaps/KSC-Johab-V.bcmap","5d61967aac0e666d"],
["lib/pdfjs/cmaps/KSC-V.bcmap","d7da5afd9f1fe748"],
["lib/pdfjs/cmaps/KSCms-UHC-H.bcmap","5b70d8f6a4fa9e22"],
["lib/pdfjs/cmaps/KSCms-UHC-HW-H.bcmap","a5e6ba22aceb02fd"],
["lib/pdfjs/cmaps/KSCms-UHC-HW-V.bcmap","890332a6a26880d4"],
["lib/pdfjs/cmaps/KSCms-UHC-V.bcmap","1631b531c9a40c8c"],
["lib/pdfjs/cmaps/KSCpc-EUC-H.bcmap","709480682c55cedb"],
["lib/pdfjs/cmaps/KSCpc-EUC-V.bcmap","031707887d6fc237"],
["lib/pdfjs/cmaps/Katakana.bcmap","3b6ca6642fbf8822"],
["lib/pdfjs/cmaps/LICENSE","aa92ab5a47297486"],
["lib/pdfjs/cmaps/NWP-H.bcmap","286c6c9e335da330"],
["lib/pdfjs/cmaps/NWP-V.bcmap","3a75fb7b59adfb17"],
["lib/pdfjs/cmaps/RKSJ-H.bcmap","a70de61a22a898f6"],
["lib/pdfjs/cmaps/RKSJ-V.bcmap","68c1a64506471a52"],
["lib/pdfjs/cmaps/Roman.bcmap","1c6b3ef9d9e5cb1a"],
["lib/pdfjs/cmaps/UniCNS-UCS2-H.bcmap","779428116752f34e"],
["lib/pdfjs/cmaps/UniCNS-UCS2-V.bcmap","1e5cc184b850ea44"],
["lib/pdfjs/cmaps/UniCNS-UTF16-H.bcmap","32ff139b3c7b91d6"],
["lib/pdfjs/cmaps/UniCNS-UTF16-V.bcmap","278eb1e68d1a236c"],
["lib/pdfjs/cmaps/UniCNS-UTF32-H.bcmap","bf26eb67fe19ee5b"],
["lib/pdfjs/cmaps/UniCNS-UTF32-V.bcmap","f7da3caf83ceb1cb"],
["lib/pdfjs/cmaps/UniCNS-UTF8-H.bcmap","2f2a742bcd1a84a1"],
["lib/pdfjs/cmaps/UniCNS-UTF8-V.bcmap","b7c3f10780a8c62d"],
["lib/pdfjs/cmaps/UniGB-UCS2-H.bcmap","9201569b402e81ad"],
["lib/pdfjs/cmaps/UniGB-UCS2-V.bcmap","f10282335e4d6420"],
["lib/pdfjs/cmaps/UniGB-UTF16-H.bcmap","386fd39581245c03"],
["lib/pdfjs/cmaps/UniGB-UTF16-V.bcmap","0473cfbba612b92d"],
["lib/pdfjs/cmaps/UniGB-UTF32-H.bcmap","f48a145dc4e3ed1d"],
["lib/pdfjs/cmaps/UniGB-UTF32-V.bcmap","106acc49b7118bde"],
["lib/pdfjs/cmaps/UniGB-UTF8-H.bcmap","f217b439c80ee5fa"],
["lib/pdfjs/cmaps/UniGB-UTF8-V.bcmap","a64df947632878ea"],
["lib/pdfjs/cmaps/UniJIS-UCS2-H.bcmap","ad2352f40870880f"],
["lib/pdfjs/cmaps/UniJIS-UCS2-HW-H.bcmap","16e87edca954177c"],
["lib/pdfjs/cmaps/UniJIS-UCS2-HW-V.bcmap","1973457e2c019281"],
["lib/pdfjs/cmaps/UniJIS-UCS2-V.bcmap","42a133d8e2ce9dd6"],
["lib/pdfjs/cmaps/UniJIS-UTF16-H.bcmap","f6a89c5688978548"],
["lib/pdfjs/cmaps/UniJIS-UTF16-V.bcmap","c67126fc7c738508"],
["lib/pdfjs/cmaps/UniJIS-UTF32-H.bcmap","96195950ce0fe244"],
["lib/pdfjs/cmaps/UniJIS-UTF32-V.bcmap","ed4dafda402bdd19"],
["lib/pdfjs/cmaps/UniJIS-UTF8-H.bcmap","798fb0bf06ab0788"],
["lib/pdfjs/cmaps/UniJIS-UTF8-V.bcmap","1021611424f913b2"],
["lib/pdfjs/cmaps/UniJIS2004-UTF16-H.bcmap","710a32d7cb43fd6b"],
["lib/pdfjs/cmaps/UniJIS2004-UTF16-V.bcmap","3b149aff5c5707b5"],
["lib/pdfjs/cmaps/UniJIS2004-UTF32-H.bcmap","8d2658e18741af79"],
["lib/pdfjs/cmaps/UniJIS2004-UTF32-V.bcmap","6dd475782f289764"],
["lib/pdfjs/cmaps/UniJIS2004-UTF8-H.bcmap","691c614ce432b3e6"],
["lib/pdfjs/cmaps/UniJIS2004-UTF8-V.bcmap","40a8c7ea2d46711c"],
["lib/pdfjs/cmaps/UniJISPro-UCS2-HW-V.bcmap","6826f94d789d7bf1"],
["lib/pdfjs/cmaps/UniJISPro-UCS2-V.bcmap","493de9fd1a08f794"],
["lib/pdfjs/cmaps/UniJISPro-UTF8-V.bcmap","6181d382cf736c5e"],
["lib/pdfjs/cmaps/UniJISX0213-UTF32-H.bcmap","692044e1fb334456"],
["lib/pdfjs/cmaps/UniJISX0213-UTF32-V.bcmap","dd54e16ca7bffb3a"],
["lib/pdfjs/cmaps/UniJISX02132004-UTF32-H.bcmap","f80ea5a989be30cc"],
["lib/pdfjs/cmaps/UniJISX02132004-UTF32-V.bcmap","94c22bd99e771c5f"],
["lib/pdfjs/cmaps/UniKS-UCS2-H.bcmap","a1081396ab4adb6f"],
["lib/pdfjs/cmaps/UniKS-UCS2-V.bcmap","6cab547431958fbd"],
["lib/pdfjs/cmaps/UniKS-UTF16-H.bcmap","42d35b396286499d"],
["lib/pdfjs/cmaps/UniKS-UTF16-V.bcmap","5bdb7390c80dcc13"],
["lib/pdfjs/cmaps/UniKS-UTF32-H.bcmap","3a01ec51ed1b8281"],
["lib/pdfjs/cmaps/UniKS-UTF32-V.bcmap","dfda895eceaed081"],
["lib/pdfjs/cmaps/UniKS-UTF8-H.bcmap","3fac9c65145f72d7"],
["lib/pdfjs/cmaps/UniKS-UTF8-V.bcmap","9ecc6cf30dd354b9"],
["lib/pdfjs/cmaps/V.bcmap","b9ad1c0c09ff14bc"],
["lib/pdfjs/cmaps/WP-Symbol.bcmap","543923bead225732"],
["lib/pdfjs/standard_fonts/FoxitDingbats.pfb","845c752392b6c914"],
["lib/pdfjs/standard_fonts/FoxitFixed.pfb","b6c8fe53f134b8b6"],
["lib/pdfjs/standard_fonts/FoxitFixedBold.pfb","f1b7159702973f54"],
["lib/pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb","8a000945843bd31a"],
["lib/pdfjs/standard_fonts/FoxitFixedItalic.pfb","5007faf8320fa1fc"],
["lib/pdfjs/standard_fonts/FoxitSerif.pfb","4f57d2b9d884af8f"],
["lib/pdfjs/standard_fonts/FoxitSerifBold.pfb","0bdf4b04e9641398"],
["lib/pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb","a406cac82583bf98"],
["lib/pdfjs/standard_fonts/FoxitSerifItalic.pfb","610ae0687198045c"],
["lib/pdfjs/standard_fonts/FoxitSymbol.pfb","47967d055530e735"],
["lib/pdfjs/standard_fonts/LICENSE_FOXIT","b578cdd2345840ad"],
["lib/pdfjs/standard_fonts/LICENSE_LIBERATION","93fed46019c38bbe"],
["lib/pdfjs/standard_fonts/LiberationSans-Bold.ttf","361c61b82d575c5c"],
["lib/pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf","a224075ac17495ad"],
["lib/pdfjs/standard_fonts/LiberationSans-Italic.ttf","832b4406dbef2362"],
["lib/pdfjs/standard_fonts/LiberationSans-Regular.ttf","f8ace1f892b2bd9d"],
["lib/tessdata/eng.traineddata.gz","e3e5c5b3e19d5093"],
["lib/tessdata/kor.traineddata.gz","2080ab9547356dd6"],
["lib/tesseract/LICENSE.md","b40930bbcf80744c"],
["lib/tesseract/tesseract.min.js","10fff78484067759"],
["lib/tesseract/worker.min.js","38645599043239c0"],
["lib/tesseract/core/LICENSE","c6596eb7be8581c1"],
["lib/tesseract/core/tesseract-core-lstm.wasm.js","775a35df6f2ae100"],
["lib/tesseract/core/tesseract-core-simd-lstm.wasm.js","9d7c43fb206dc9f4"],
["index.html","a61e53a04dbb6c68"]];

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
