/* 사진 1장 보정 작업. 작업자(Worker)로 띄우면 화면과 따로 계산하고, 작업자를 못 쓰는 기기에서는 화면 쪽에서 그대로 부른다. */
(function (root) {
  'use strict';
  const inWorker = typeof document === 'undefined';
  if (inWorker) importScripts('scan.js');
  const S = () => root.Scan;
  const TURN = ['', '오른쪽으로 90°', '180°', '왼쪽으로 90°'];
  const MAX_SCAN_PIXELS = 40e6; // 문서 보정 계산 상한(메모리 보호)
  const decode = (blob, opts = {}) => createImageBitmap(blob, { imageOrientation: 'from-image', ...opts });
  const canvas = (w, h) => { if (inWorker) return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const fullQuad = (w, h) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const scaleQuad = (q, k) => q.map((p) => ({ x: p.x * k, y: p.y * k }));
  const encoder = (kind) => async (c) => {
    const type = kind === 'png' ? 'image/png' : 'image/jpeg';
    const b = c.convertToBlob ? await c.convertToBlob({ type, quality: 0.95 }) : await new Promise((r) => c.toBlob(r, type, 0.95));
    if (!b) throw new Error('사진을 저장 형식으로 바꾸지 못했습니다(메모리 부족일 수 있음).');
    return new Uint8Array(await b.arrayBuffer());
  };

  /** 카메라 워터마크(사진 아래쪽 흰 글씨 — 갤럭시 'Galaxy S25 Ultra · 날짜 시간' 등)를 찾아 RGBA 를 직접 고친다. 찾으면 상자 반환 */
  function eraseCameraMark(px, w, h, name, notes) {
    const mk = S().findCameraMark(px, w, h);
    if (!mk) { notes.push(`${name}: 카메라 워터마크(사진 아래쪽 흰 글씨)를 찾지 못해 그대로 두었습니다`); return null; }
    S().eraseMark(px, w, h, mk);
    notes.push(`${name}: 카메라 워터마크(사진 아래쪽 흰 글씨)를 찾아 둘레 종이 색으로 지웠습니다`);
    return mk;
  }

  /** 사용자가 지정한 자리(비율 좌표) 지우기. 반환: 지운 곳 수 */
  async function eraseBoxes(px, w, h, it, notes, tick) {
    const bs = it.boxes || [];
    if (!bs.length) return 0;
    if (tick) await tick('지정한 곳 지우는 중');
    for (const b of bs) S().eraseBox(px, w, h, { x0: b.x0 * w, y0: b.y0 * h, x1: b.x1 * w, y1: b.y1 * h }, it.keepInk);
    notes.push(`${it.name}: 지정한 곳 ${bs.length}군데를 둘레 종이 색으로 지웠습니다${it.keepInk ? '(검은 글씨는 남김)' : ''}`);
    return bs.length;
  }

  /** 문서 보정 1장: 원본 해상도로 펴기 → 조명 평탄화 → PNG(enc 를 주면 그 형식) */
  async function scanOne(it, fix, notes, enc, tick) {
    const { mode, warp, curl: straighten, unmark, clean } = fix;
    const rot = it.rot || 0, rw = rot & 1 ? it.h : it.w, rh = rot & 1 ? it.w : it.h; // it.w·h 는 바로 세운 크기, rw·rh 는 파일에 든 크기
    let bmp = await decode(it.blob);
    let k = 1;
    if (bmp.width * bmp.height > MAX_SCAN_PIXELS) {
      k = Math.sqrt(MAX_SCAN_PIXELS / (bmp.width * bmp.height));
      bmp.close();
      bmp = await decode(it.blob, { resizeWidth: Math.round(rw * k), resizeHeight: Math.round(rh * k), resizeQuality: 'high' });
      notes.push(`${it.name}: 메모리 보호를 위해 ${bmp.width}×${bmp.height}px로 줄여 보정했습니다`);
    }
    let sw = bmp.width, sh = bmp.height;
    const c = canvas(sw, sh);
    const cx = c.getContext('2d'); cx.drawImage(bmp, 0, 0); bmp.close();
    let src = cx.getImageData(0, 0, sw, sh).data;
    c.width = c.height = 0;
    if (unmark) { await tick('워터마크 찾는 중'); eraseCameraMark(src, sw, sh, it.name, notes); } // 워터마크는 찍힌 방향 그대로일 때 아래쪽에 있다
    if (rot) { const t = S().turnPx(src, sw, sh, rot); src = t.d; sw = t.w; sh = t.h; notes.push(`${it.name}: 글이 바로 서도록 ${TURN[rot]} 돌렸습니다`); }
    await eraseBoxes(src, sw, sh, it, notes, tick);
    if (!warp && it.quadSrc !== 'full' && (straighten || mode !== 'flat')) notes.push(`${it.name}: 종이 밖 배경까지 함께 보정되어 종이 둘레가 얼룩지거나 모양이 어색할 수 있습니다. [틀어진 것 바로잡기]도 함께 체크하면 종이만 남아 깨끗합니다`);
    if (warp && it.quadSrc === 'full') notes.push(`${it.name}: 종이 모서리를 찾지 못해 틀어진 것을 바로잡지 못했습니다. 사진 목록의 [모서리 맞추기]로 네 모서리를 맞춘 뒤 다시 눌러 주세요`);
    if (warp && it.quadSrc === 'frame' && it.cut) notes.push(`${it.name}: 종이 밖(책상·스프링 등)까지 찍혀, 인쇄된 사각틀 둘레의 여백만 남기고 잘랐습니다. 더 남기려면 [모서리 맞추기]로 넓혀 주세요`);
    const q = scaleQuad(warp ? it.quad : fullQuad(it.w, it.h), sw / it.w);
    const f35 = S().exifF35(new Uint8Array(await it.blob.slice(0, 400000).arrayBuffer()));
    const sz = S().outSize(q, warp && it.quadSrc !== 'full' ? { w: sw, h: sh, f35 } : null);
    if (sz.w * sz.h > MAX_SCAN_PIXELS) { const z = Math.sqrt(MAX_SCAN_PIXELS / (sz.w * sz.h)); sz.w = Math.floor(sz.w * z); sz.h = Math.floor(sz.h * z); }
    // 휜 종이 펴기: 축소본(긴 변 1600px)으로 원근 보정해 긴 직선의 휨을 재고, 원본 해상도로 펼 때 한 번에 반영
    let disp = null;
    if (straighten) {
      const k2 = Math.min(1, 1600 / Math.max(sz.w, sz.h));
      const pw = Math.max(1, Math.round(sz.w * k2)), ph = Math.max(1, Math.round(sz.h * k2));
      const small = S().warp(src, sw, sh, q, pw, ph);
      const g = new Uint8Array(pw * ph);
      for (let j = 0; j < g.length; j++) g[j] = (small[j * 4] * 299 + small[j * 4 + 1] * 587 + small[j * 4 + 2] * 114) / 1000;
      await tick('종이 휨 재는 중');
      const curl = S().measureCurl(g, pw, ph);
      if (curl) {
        disp = S().dispGrid(curl, sz.w, sz.h);
        const r = (v) => (v / k2).toFixed(1);
        notes.push(`${it.name}: 가로선 ${curl.hLines}개·세로선 ${curl.vLines}개를 기준으로 휜 종이를 폈습니다(선의 휨 평균 ${r(curl.before)}px → 계산상 ${r(curl.after)}px)`);
      } else notes.push(`${it.name}: 기준이 될 긴 직선이 부족하거나 휨이 거의 없어 휜 종이 펴기는 하지 않았습니다`);
    }
    await tick('종이 펴는 중');
    let warped = S().warp(src, sw, sh, q, sz.w, sz.h, disp);
    src = null; // 다 쓴 원본 화소를 놓아 준다
    await tick(mode === 'flat' ? '색은 그대로 두는 중' : '그림자 지우는 중');
    const flat = mode === 'flat' ? new Uint8ClampedArray(warped.buffer || warped) : S().flatten(warped, sz.w, sz.h, mode, clean, warp && it.quadSrc === 'frame' ? it.inset : null); // flat: 펴기만, 색은 그대로
    const oc = canvas(sz.w, sz.h);
    oc.getContext('2d').putImageData(new ImageData(flat, sz.w, sz.h), 0, 0);
    warped = null;
    await tick('파일로 만드는 중');
    const out = await enc(oc);
    oc.width = oc.height = 0;
    return out;
  }

  /** '원본 그대로' + 사진으로 저장: 워터마크만 지운다. 찾지 못했으면 null(고칠 것이 없음) */
  async function unmarkOne(it, fix, notes, enc, tick) {
    const bmp = await decode(it.blob);
    if (bmp.width * bmp.height > 110e6) { bmp.close(); notes.push(`${it.name}: 사진이 너무 커서 워터마크를 지우지 못했습니다`); return null; }
    const c = canvas(bmp.width, bmp.height);
    const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0); bmp.close();
    let im = cx.getImageData(0, 0, c.width, c.height);
    await tick('워터마크 찾는 중');
    let out = null;
    const mark = fix.unmark && eraseCameraMark(im.data, c.width, c.height, it.name, notes);
    if (it.rot) { const t = S().turnPx(im.data, c.width, c.height, it.rot); im = new ImageData(t.d, t.w, t.h); c.width = t.w; c.height = t.h; notes.push(`${it.name}: 글이 바로 서도록 ${TURN[it.rot]} 돌렸습니다`); }
    const done = await eraseBoxes(im.data, c.width, c.height, it, notes, tick);
    if (done || mark || it.rot) { cx.putImageData(im, 0, 0); out = await enc(c); }
    c.width = c.height = 0;
    return out;
  }

  async function run(job, tick) {
    const notes = [], enc = encoder(job.kind);
    const bytes = job.only ? await unmarkOne(job.it, job.fix, notes, enc, tick) : await scanOne(job.it, job.fix, notes, enc, tick);
    return { bytes, notes };
  }
  root.ScanJob = { run, eraseCameraMark, eraseBoxes };
  if (inWorker) root.onmessage = async (e) => {
    try { const r = await run(e.data, async (step) => root.postMessage({ step })); root.postMessage(r, r.bytes ? [r.bytes.buffer] : []); }
    catch (err) { root.postMessage({ error: String((err && err.message) || err) }); }
  };
})(typeof self !== 'undefined' ? self : this);
