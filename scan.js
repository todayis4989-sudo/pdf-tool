/* 사진 → 문서 스캔 보정 (브라우저·Node 공용)
 *  1) 종이 네 모서리 자동 찾기(사용자가 손으로 고칠 수 있음)
 *  2) 원근 보정: 네 모서리를 직사각형으로 펴기(원본 해상도 기준, 쌍선형 보간)
 *  3) 조명 평탄화: 종이 배경 밝기를 추정해 나눠서 그림자·회색 배경을 하얗게
 * 모든 영상은 RGBA Uint8ClampedArray(또는 Uint8Array) + 너비·높이로 다룬다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scan = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const lum = (d, i) => (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;

  /** 축소 회색조 영상 (긴 변 maxSide) */
  function downGray(rgba, w, h, maxSide) {
    const s = Math.min(1, maxSide / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * s)), sh = Math.max(1, Math.round(h * s));
    const g = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      const y0 = Math.floor(y / s), y1 = Math.min(h, Math.floor((y + 1) / s));
      for (let x = 0; x < sw; x++) {
        const x0 = Math.floor(x / s), x1 = Math.min(w, Math.floor((x + 1) / s));
        let sum = 0, n = 0;
        for (let yy = y0; yy < Math.max(y1, y0 + 1); yy += 2)
          for (let xx = x0; xx < Math.max(x1, x0 + 1); xx += 2) { sum += lum(rgba, (yy * w + xx) * 4); n++; }
        g[y * sw + x] = sum / n;
      }
    }
    return { g, sw, sh, s };
  }

  function otsu(g) {
    const hist = new Float64Array(256);
    for (const v of g) hist[Math.max(0, Math.min(255, v | 0))]++;
    const total = g.length;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sB += t * hist[t];
      const mB = sB / wB, mF = (sum - sB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; th = t; }
    }
    return th;
  }

  /**
   * 종이 네 모서리 자동 찾기. 반환: [{x,y}×4] (왼위, 오른위, 오른아래, 왼아래), 원본 좌표.
   * 방법: 축소 영상에서 '밝은 영역'(Otsu) 중 가장 큰 덩어리 → 그 덩어리의 극점(x+y, x−y)으로 모서리.
   * 종이가 화면을 거의 다 채우거나 배경이 밝으면 틀릴 수 있으므로 화면에서 손으로 고치게 한다.
   * found=false 면 이미지 가장자리를 돌려준다.
   */
  function detectQuad(rgba, w, h) {
    const { g, sw, sh, s } = downGray(rgba, w, h, 600);
    const th = otsu(g);
    const mask = new Uint8Array(sw * sh);
    for (let i = 0; i < g.length; i++) mask[i] = g[i] > th ? 1 : 0;
    // 가장 큰 연결 덩어리(4-이웃)
    const lab = new Int32Array(sw * sh).fill(-1);
    let bestId = -1, bestN = 0;
    const stack = new Int32Array(sw * sh);
    for (let i = 0, id = 0; i < mask.length; i++) {
      if (!mask[i] || lab[i] >= 0) continue;
      let sp = 0, n = 0; stack[sp++] = i; lab[i] = id;
      while (sp) {
        const p = stack[--sp]; n++;
        const x = p % sw, y = (p / sw) | 0;
        if (x > 0 && mask[p - 1] && lab[p - 1] < 0) { lab[p - 1] = id; stack[sp++] = p - 1; }
        if (x < sw - 1 && mask[p + 1] && lab[p + 1] < 0) { lab[p + 1] = id; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - sw] && lab[p - sw] < 0) { lab[p - sw] = id; stack[sp++] = p - sw; }
        if (y < sh - 1 && mask[p + sw] && lab[p + sw] < 0) { lab[p + sw] = id; stack[sp++] = p + sw; }
      }
      if (n > bestN) { bestN = n; bestId = id; }
      id++;
    }
    const full = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
    if (bestId < 0 || bestN < 0.15 * sw * sh) return { quad: full, found: false };
    let tl = null, tr = null, br = null, bl = null;
    for (let i = 0; i < lab.length; i++) {
      if (lab[i] !== bestId) continue;
      const x = i % sw, y = (i / sw) | 0;
      if (!tl || x + y < tl.x + tl.y) tl = { x, y };
      if (!br || x + y > br.x + br.y) br = { x, y };
      if (!tr || x - y > tr.x - tr.y) tr = { x, y };
      if (!bl || y - x > bl.y - bl.x) bl = { x, y };
    }
    const up = (p) => ({ x: Math.min(w, Math.max(0, (p.x + 0.5) / s)), y: Math.min(h, Math.max(0, (p.y + 0.5) / s)) });
    const quad = [tl, tr, br, bl].map(up);
    return plausible(quad, w, h) ? { quad, found: true } : { quad: full, found: false };
  }

  /** 종이 모양으로 그럴듯한지 검사: 볼록, 각 20~97% 넓이, 내각 60~120°, 마주 보는 변 길이 비 0.6 이상 */
  function plausible(q, w, h) {
    const area = polyArea(q);
    if (area < 0.2 * w * h || area > 0.97 * w * h) return false;
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const L = [d(q[0], q[1]), d(q[1], q[2]), d(q[2], q[3]), d(q[3], q[0])];
    if (Math.min(L[0], L[2]) / Math.max(L[0], L[2]) < 0.6 || Math.min(L[1], L[3]) / Math.max(L[1], L[3]) < 0.6) return false;
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
      const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
      const cross = v1.x * v2.y - v1.y * v2.x;
      if (sign === 0) sign = Math.sign(cross); else if (Math.sign(cross) !== sign) return false;
      const ang = Math.acos((v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y))) * 180 / Math.PI;
      if (ang < 60 || ang > 120) return false;
    }
    return true;
  }

  function polyArea(q) {
    let a = 0;
    for (let i = 0; i < 4; i++) { const p = q[i], n = q[(i + 1) % 4]; a += p.x * n.y - n.x * p.y; }
    return Math.abs(a) / 2;
  }

  /** 네 모서리로 펼친 결과의 크기(px): 마주 보는 변 길이 중 긴 쪽 */
  function outSize(q) {
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    return { w: Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2]))), h: Math.round(Math.max(d(q[0], q[3]), d(q[1], q[2]))) };
  }

  /** 직사각형(0..W,0..H) → 사각형 q 로 보내는 호모그래피(8개 계수) */
  function homography(W, H, q) {
    // 단위정사각형 → 사각형 (Heckbert 방식) 후 크기 조정
    const [p0, p1, p2, p3] = q;
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
    const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
    let a, b, c, d, e, f, g, h;
    if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
      a = p1.x - p0.x; b = p3.x - p0.x; c = p0.x; d = p1.y - p0.y; e = p3.y - p0.y; f = p0.y; g = 0; h = 0;
    } else {
      const den = dx1 * dy2 - dx2 * dy1;
      g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den;
      a = p1.x - p0.x + g * p1.x; b = p3.x - p0.x + h * p3.x; c = p0.x;
      d = p1.y - p0.y + g * p1.y; e = p3.y - p0.y + h * p3.y; f = p0.y;
    }
    return { a: a / W, b: b / H, c, d: d / W, e: e / H, f, g: g / W, h: h / H };
  }

  /** 원근 보정: 출력 (W×H) 의 각 점을 원본에서 쌍선형 보간으로 가져온다 */
  function warp(src, sw, sh, q, W, H) {
    const M = homography(W, H, q);
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const yy = y + 0.5;
      for (let x = 0; x < W; x++) {
        const xx = x + 0.5;
        const z = M.g * xx + M.h * yy + 1;
        let u = (M.a * xx + M.b * yy + M.c) / z - 0.5, v = (M.d * xx + M.e * yy + M.f) / z - 0.5;
        if (u < 0) u = 0; if (v < 0) v = 0; if (u > sw - 1) u = sw - 1; if (v > sh - 1) v = sh - 1;
        const x0 = u | 0, y0 = v | 0, x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
        const fx = u - x0, fy = v - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
        const o = (y * W + x) * 4;
        for (let k = 0; k < 3; k++) {
          out[o + k] = (src[i00 + k] * (1 - fx) + src[i10 + k] * fx) * (1 - fy) + (src[i01 + k] * (1 - fx) + src[i11 + k] * fx) * fy;
        }
        out[o + 3] = 255;
      }
    }
    return out;
  }

  /**
   * 조명 평탄화. 종이 배경 밝기 지도를 만들고(축소 → 최댓값 필터로 글씨 지우기 → 흐리기 → 확대),
   * 각 점을 배경 밝기로 나눠 종이를 흰색(255)으로 만든다. 글씨의 상대적 진하기는 유지된다.
   * mode: 'color'(색 유지) | 'gray'(회색조) | 'bw'(흑백, 조명 보정 이진화)
   */
  function flatten(rgba, w, h, mode = 'color') {
    const f = Math.max(1, Math.round(Math.max(w, h) / 400)); // 축소 배율
    const bw = Math.ceil(w / f), bh = Math.ceil(h / f);
    const small = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let m = 0;
      for (let yy = y * f; yy < Math.min(h, y * f + f); yy++)
        for (let xx = x * f; xx < Math.min(w, x * f + f); xx++) { const v = lum(rgba, (yy * w + xx) * 4); if (v > m) m = v; }
      small[y * bw + x] = m;
    }
    // 최댓값 필터(반경 r): 글씨(어두운 곳)를 배경으로 덮는다
    const r = Math.max(2, Math.round(Math.max(bw, bh) / 60));
    const maxf = (a, horiz) => {
      const o = new Float32Array(a.length);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        let m = 0;
        for (let k = -r; k <= r; k++) {
          const xx = horiz ? x + k : x, yy = horiz ? y : y + k;
          if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue;
          const v = a[yy * bw + xx]; if (v > m) m = v;
        }
        o[y * bw + x] = m;
      }
      return o;
    };
    const box = (a, horiz) => {
      const o = new Float32Array(a.length), R = r * 2;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        let s = 0, n = 0;
        for (let k = -R; k <= R; k++) {
          const xx = horiz ? x + k : x, yy = horiz ? y : y + k;
          if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue;
          s += a[yy * bw + xx]; n++;
        }
        o[y * bw + x] = s / n;
      }
      return o;
    };
    let bg = maxf(maxf(small, true), false);
    bg = box(box(bg, true), false);
    const out = new Uint8ClampedArray(w * h * 4);
    const gray = mode !== 'color';
    for (let y = 0; y < h; y++) {
      const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / f - 0.5)), y0 = fy | 0, y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / f - 0.5)), x0 = fx | 0, x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
        const b = (bg[y0 * bw + x0] * (1 - tx) + bg[y0 * bw + x1] * tx) * (1 - ty) + (bg[y1 * bw + x0] * (1 - tx) + bg[y1 * bw + x1] * tx) * ty;
        const k = 255 / Math.max(b, 1);
        const i = (y * w + x) * 4;
        if (gray) { const v = lum(rgba, i) * k; out[i] = out[i + 1] = out[i + 2] = v; }
        else { out[i] = rgba[i] * k; out[i + 1] = rgba[i + 1] * k; out[i + 2] = rgba[i + 2] * k; }
        out[i + 3] = 255;
      }
    }
    if (mode === 'bw') {
      // 평탄화한 회색조를 조명 보정 이진화
      const g = new Uint8Array(w * h);
      for (let j = 0; j < g.length; j++) g[j] = out[j * 4];
      const P = (typeof module === 'object' && module.exports) ? require('./preprocess.js') : self.Preprocess;
      const b = P.adaptive(g, w, h, Math.max(15, Math.round(Math.min(w, h) / 30)), 0.12);
      for (let j = 0; j < b.length; j++) out[j * 4] = out[j * 4 + 1] = out[j * 4 + 2] = b[j];
    }
    return out;
  }

  return { detectQuad, outSize, warp, flatten, polyArea };
});
