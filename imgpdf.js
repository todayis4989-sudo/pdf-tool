/* 사진(이미지) → PDF 무손실 변환 (브라우저·Node 공용)
 *
 * 원칙
 *  - JPEG: 압축된 영상 데이터를 그대로 PDF 에 넣는다(DCTDecode). 다시 압축하지 않는다.
 *          단 EXIF·XMP 메타데이터(APP1)는 뺀다 — stripApp1 설명 참고.
 *  - PNG : pdf-lib 가 픽셀을 8비트 RGBA 로 풀어 무손실(Flate)로 다시 담는다 → 8비트 PNG 는 픽셀값 그대로.
 *          16비트 PNG 는 8비트로 줄어들므로 호출한 쪽에 알린다(bit16 표시).
 *  - 그 밖의 형식은 호출한 쪽(브라우저)이 PNG 로 풀어서 넘긴다(풀린 픽셀 그대로).
 *  - 핸드폰 사진의 회전 정보(EXIF Orientation)는 이미지를 다시 저장하지 않고
 *    PDF 안에서 이미지를 놓는 변환행렬로 반영한다(8가지 방향 모두).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lib/pdf-lib.min.js'));
  else root.ImgPdf = factory(root.PDFLib);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const { PDFDocument, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = P;

  const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

  /** JPEG 의 EXIF Orientation(1~8). 없으면 1. */
  function jpegOrientation(b) {
    if (!isJpeg(b)) return 1;
    let p = 2;
    while (p + 4 < b.length) {
      if (b[p] !== 0xff) return 1;
      const marker = b[p + 1];
      if (marker === 0xda || marker === 0xd9) return 1; // 영상 데이터 시작 → EXIF 없음
      const len = (b[p + 2] << 8) | b[p + 3];
      if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
        const t = p + 10; // TIFF 머리
        const le = b[t] === 0x49; // 'II' = little endian
        const u16 = (o) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
        const u32 = (o) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
          : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
        const ifd = t + u32(t + 4);
        const n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12;
          if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
        }
        return 1;
      }
      p += 2 + len;
    }
    return 1;
  }

  /**
   * JPEG 에서 APP1 구간(EXIF·XMP 메타데이터)만 뺀 사본을 만든다. 압축된 영상 데이터·양자화표·허프만표·
   * 색 정보(APP0 JFIF, APP2 ICC, APP14 Adobe)는 한 바이트도 바꾸지 않는다.
   * 이유: 일부 PDF 보기 프로그램(브라우저의 PDF.js 등)은 JPEG 안의 EXIF 회전값을 한 번 더 적용해
   * 사진이 눕거나 찌그러져 보인다(시험으로 확인). 회전은 PDF 배치 행렬로 처리하므로 EXIF 는 필요 없고,
   * 위치정보(GPS) 같은 촬영 정보가 PDF 에 들어가지 않는 효과도 있다.
   */
  function stripApp1(b) {
    if (!isJpeg(b)) return { bytes: b, removed: 0 };
    const parts = [b.subarray(0, 2)];
    let p = 2, removed = 0;
    while (p + 4 <= b.length) {
      if (b[p] !== 0xff) return { bytes: b, removed: 0 }; // 예상 밖 구조 → 손대지 않음
      const m = b[p + 1];
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { // 길이 없는 표지
        parts.push(b.subarray(p, p + 2)); p += 2; continue;
      }
      if (m === 0xda || m === 0xd9) { parts.push(b.subarray(p)); break; } // 영상 데이터부터 끝까지 그대로
      const len = (b[p + 2] << 8) | b[p + 3];
      if (m === 0xe1) removed++;
      else parts.push(b.subarray(p, p + 2 + len));
      p += 2 + len;
    }
    if (!removed) return { bytes: b, removed: 0 };
    const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let o = 0; for (const x of parts) { out.set(x, o); o += x.length; }
    return { bytes: out, removed };
  }

  /** PNG IHDR 의 비트 깊이 */
  const pngBitDepth = (b) => (isPng(b) ? b[24] : 0);

  /* EXIF 방향별 (저장된 이미지 좌표 s,t) → (보이는 좌표 u,v) 변환 계수.
   * PDF 이미지 공간: s 오른쪽, t 위쪽(첫 행 = t=1). u 오른쪽, v 위쪽. [us, ut, uc, vs, vt, vc] */
  const ORIENT = {
    1: [1, 0, 0, 0, 1, 0],
    2: [-1, 0, 1, 0, 1, 0],
    3: [-1, 0, 1, 0, -1, 1],
    4: [1, 0, 0, 0, -1, 1],
    5: [0, -1, 1, -1, 0, 1],
    6: [0, 1, 0, -1, 0, 1],
    7: [0, 1, 0, 1, 0, 0],
    8: [0, -1, 1, 1, 0, 0],
  };
  const A4 = [595.28, 841.89];

  /**
   * images: [{ name, bytes(Uint8Array; JPEG 또는 PNG) }]
   * opts.pageMode: 'fit'    = 사진 비율 그대로(긴 변을 A4 긴 변에 맞춤, 여백 없음)
   *                'a4'     = A4 용지(사진 방향에 맞춰 세로/가로), 가운데 배치, 남는 곳은 흰 여백
   *                'a4fill' = A4 용지에 꽉 맞춤(비율을 A4 로 맞춤 — 문서 스캔용)
   *                'auto'   = 사진 비율이 A4(1:1.414)와 12% 이내로 가까우면 a4fill, 아니면 fit
   * images[i].pageMode 로 사진마다 따로 정할 수도 있다.
   * images[i].patches: [{ bytes(PNG), x, y, w, h, W, H }] — 사진 위에 덮을 조각(보이는 방향 화소 좌표, W×H 기준)
   * 반환: { bytes, pages, notes: [문자열] }
   */
  async function imagesToPdf(images, opts = {}, onProgress) {
    const doc = await PDFDocument.create();
    const notes = [];
    for (let k = 0; k < images.length; k++) {
      const { name, bytes } = images[k];
      let mode = images[k].pageMode || opts.pageMode || 'fit';
      let img, orient = 1;
      if (isJpeg(bytes)) { orient = jpegOrientation(bytes); img = await doc.embedJpg(stripApp1(bytes).bytes); }
      else if (isPng(bytes)) {
        if (pngBitDepth(bytes) === 16) notes.push(`${name}: 16비트 PNG라 8비트로 저장했습니다(색 단계 감소)`);
        img = await doc.embedPng(bytes);
      } else throw new Error(`지원하지 않는 이미지 형식입니다: ${name}`);
      for (let t = images[k].turn || 0; t > 0; t--) orient = [0, 6, 7, 8, 5, 2, 3, 4, 1][orient]; // 시계 방향 90° 더: 사진 데이터는 그대로, 놓는 방향만 바꾼다

      const swap = orient >= 5;
      const dwPx = swap ? img.height : img.width, dhPx = swap ? img.width : img.height; // 보이는 크기(px)
      let pw, ph, dw, dh;
      if (mode === 'auto') {
        const ratio = Math.max(dwPx, dhPx) / Math.min(dwPx, dhPx);
        mode = Math.abs(ratio / Math.SQRT2 - 1) <= 0.12 ? 'a4fill' : 'fit';
      }
      if (mode === 'a4fill') {
        [pw, ph] = dwPx > dhPx ? [A4[1], A4[0]] : A4;
        dw = pw; dh = ph;
      } else if (mode === 'a4') {
        [pw, ph] = dwPx > dhPx ? [A4[1], A4[0]] : A4;
        const s = Math.min(pw / dwPx, ph / dhPx);
        dw = dwPx * s; dh = dhPx * s;
      } else {
        const s = A4[1] / Math.max(dwPx, dhPx);
        pw = dw = dwPx * s; ph = dh = dhPx * s;
      }
      const ox = (pw - dw) / 2, oy = (ph - dh) / 2;
      const [us, ut, uc, vs, vt, vc] = ORIENT[orient];
      const page = doc.addPage([pw, ph]);
      const xo = page.node.newXObject('Image', img.ref);
      page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(dw * us, dh * vs, dw * ut, dh * vt, ox + dw * uc, oy + dh * vc),
        drawObject(xo),
        popGraphicsState(),
      );
      // 덮을 조각(카메라 워터마크를 지운 자리 등): 원본 사진 데이터는 그대로 두고 그 위에 PNG(투명 바탕)를 얹는다.
      // 좌표는 보이는 방향(회전 반영)의 화소 좌표, W·H 는 그 좌표의 기준 크기
      for (const p of images[k].patches || []) {
        const pi = await doc.embedPng(p.bytes);
        page.drawImage(pi, { x: ox + (p.x / p.W) * dw, y: oy + dh - ((p.y + p.h) / p.H) * dh, width: (p.w / p.W) * dw, height: (p.h / p.H) * dh });
      }
      onProgress && onProgress(k + 1, images.length);
    }
    if (!images.length) throw new Error('사진이 없습니다.');
    return { bytes: await doc.save(), pages: images.length, notes };
  }

  return { isJpeg, isPng, jpegOrientation, stripApp1, pngBitDepth, imagesToPdf };
});
