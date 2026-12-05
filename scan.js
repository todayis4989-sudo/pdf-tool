/* 사진 → 문서 스캔 보정 (브라우저·Node 공용)
 *  1) 종이 네 모서리 자동 찾기(사용자가 손으로 고칠 수 있음)
 *  2) 원근 보정: 네 모서리를 직사각형으로 펴기(원본 해상도 기준, 쌍선형 보간)
 *  3) 휜 종이 펴기: 표 선·밑줄 같은 긴 직선이 곧게 되도록 영상 전체를 부드럽게 옮긴다(선택)
 *  4) 조명 평탄화: 종이 배경 밝기를 추정해 나눠서 그림자·회색 배경을 하얗게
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

  /** 원근 보정: 출력 (W×H) 의 각 점을 원본에서 쌍선형 보간으로 가져온다.
   *  disp(선택): dispGrid 결과 — 휜 종이 펴기 변위를 함께 적용(한 번만 보간해 화질 손실 최소) */
  function warp(src, sw, sh, q, W, H, disp) {
    const M = homography(W, H, q);
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      let yy0 = y + 0.5;
      const gy = disp ? Math.min(disp.ny - 1.001, yy0 / disp.step) : 0, gy0 = gy | 0, ty = gy - gy0;
      for (let x = 0; x < W; x++) {
        let xx = x + 0.5, yy = yy0;
        if (disp) {
          const gx = Math.min(disp.nx - 1.001, xx / disp.step), gx0 = gx | 0, tx = gx - gx0;
          const j = gy0 * disp.nx + gx0;
          const bl = (a) => (a[j] * (1 - tx) + a[j + 1] * tx) * (1 - ty) + (a[j + disp.nx] * (1 - tx) + a[j + disp.nx + 1] * tx) * ty;
          xx += bl(disp.dx); yy += bl(disp.dy);
        }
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

  /* ---------- 휜 종이 펴기 ---------- */

  /** 조명 보정 이진화(어두우면 1). 적분 영상으로 주변 평균과 비교 */
  function darkMask(g, w, h) {
    const win = Math.max(15, Math.round(Math.min(w, h) / 20)), half = win >> 1, W1 = w + 1;
    const I = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + row; } }
    const m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - half), y1 = Math.min(h - 1, y + half);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - half), x1 = Math.min(w - 1, x + half);
        const n = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum = I[(y1 + 1) * W1 + x1 + 1] - I[y0 * W1 + x1 + 1] - I[(y1 + 1) * W1 + x0] + I[y0 * W1 + x0];
        m[y * w + x] = g[y * w + x] * n < sum * 0.82 ? 1 : 0;
      }
    }
    return m;
  }

  /**
   * 가로로 긴 선 찾기. m: 어두운 점 지도(w×h). 반환: [[{x, y}…], …] — 선마다 x 순서의 중심선 점들.
   * 방법: 위아래 1px 로 넓힌 뒤 한 행에서 L 이상 이어진 구간만 남기고, 덩어리로 묶어
   * 가로 길이가 폭의 minFrac 이상인 것만 선으로 본다. 글씨가 선에 붙은 열(세로 폭이 두꺼운 열)은 뺀다.
   */
  function longLines(m, w, h, minFrac) {
    const L = Math.max(20, Math.round(w * 0.08));
    const dil = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      dil[i] = m[i] | (y > 0 ? m[i - w] : 0) | (y < h - 1 ? m[i + w] : 0);
    }
    const H = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let x = 0;
      while (x < w) {
        if (!dil[y * w + x]) { x++; continue; }
        let e = x; while (e < w && dil[y * w + e]) e++;
        if (e - x >= L) H.fill(1, y * w + x, y * w + e);
        x = e;
      }
    }
    // 덩어리 묶기(8방향)
    const lab = new Int32Array(w * h).fill(-1), lines = [], stack = [];
    const marginX = Math.round(w * 0.015), marginY = Math.round(h * 0.015);
    for (let s0 = 0; s0 < w * h; s0++) {
      if (!H[s0] || lab[s0] >= 0) continue;
      const id = lines.length; lab[s0] = id; stack.push(s0);
      const colMin = new Map(), colMax = new Map(), colSum = new Map(), colN = new Map();
      let minx = w, maxx = 0;
      while (stack.length) {
        const p = stack.pop(), px = p % w, py = (p / w) | 0;
        if (px < minx) minx = px; if (px > maxx) maxx = px;
        colMin.set(px, Math.min(colMin.get(px) ?? py, py)); colMax.set(px, Math.max(colMax.get(px) ?? py, py));
        colSum.set(px, (colSum.get(px) || 0) + py); colN.set(px, (colN.get(px) || 0) + 1);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx, ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (H[n] && lab[n] < 0) { lab[n] = id; stack.push(n); }
        }
      }
      lines.push(null);
      if (maxx - minx < w * minFrac) continue;
      // 열마다 세로 폭: 보통 폭(중앙값)의 2배 + 2px 를 넘으면 글씨가 붙은 열로 보고 뺀다
      const spans = [];
      for (const [x, mn] of colMin) spans.push(colMax.get(x) - mn + 1);
      spans.sort((a, b) => a - b);
      const lim = spans[spans.length >> 1] * 2 + 2;
      const pts = [];
      for (let x = minx; x <= maxx; x++) {
        if (!colN.has(x) || colMax.get(x) - colMin.get(x) + 1 > lim) continue;
        const y = colSum.get(x) / colN.get(x);
        if (x < marginX || x > w - 1 - marginX || y < marginY || y > h - 1 - marginY) continue;
        pts.push({ x, y });
      }
      // 튀는 점 제거: 앞뒤 9점 중앙값과 2px 넘게 다르면 버림
      const ys = pts.map((p) => p.y), keep = [];
      for (let i = 0; i < pts.length; i++) {
        const win = ys.slice(Math.max(0, i - 4), i + 5).sort((a, b) => a - b);
        if (Math.abs(pts[i].y - win[win.length >> 1]) <= 2) keep.push(pts[i]);
      }
      if (keep.length >= w * minFrac * 0.5) lines[id] = keep;
    }
    return lines.filter(Boolean);
  }

  /** 단항식 기저: x'^a y'^b (a+b ≤ deg), 좌표는 -1~1 로 정규화 */
  function basis(xn, yn, deg) {
    const out = [];
    for (let a = 0; a <= deg; a++) for (let b = 0; a + b <= deg; b++) out.push(Math.pow(xn, a) * Math.pow(yn, b));
    return out;
  }
  /** 최소제곱(작은 능형 정규화) */
  function lsq(rows, ys, lambda) {
    const n = rows[0].length, A = Array.from({ length: n }, () => new Float64Array(n + 1));
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j]; A[i][n] += r[i] * ys[k]; }
    }
    for (let i = 0; i < n; i++) A[i][i] += lambda * rows.length;
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      if (Math.abs(A[c][c]) < 1e-12) continue;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = c; j <= n; j++) A[r][j] -= f * A[c][j]; }
    }
    return A.map((r, i) => (Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i]));
  }

  /**
   * 휜 정도 재기. g: 원근 보정한 회색조 영상(축소본 권장, 긴 변 1000~2000px).
   * 반환: null(곧은 선이 모자람·휨이 없음·맞춤이 나아지지 않음) 또는
   *   { dx(xn,yn), dy(xn,yn): 정규화 좌표(0~1) → 정규화 변위, hLines, vLines, before, after(휨 RMS, 이 영상 px) }
   */
  function measureCurl(g, w, h, deg = 3) {
    const m = darkMask(g, w, h);
    const hl = longLines(m, w, h, 0.25);
    const mt = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mt[x * h + y] = m[y * w + x];
    const vl = longLines(mt, h, w, 0.25).map((l) => l.map((p) => ({ x: p.y, y: p.x })));
    const fit = (lines, along) => { // along='x': 가로선(y 가 x 에 따라 휨) / 'y': 세로선
      if (lines.length < 2) return null;
      const rows = [], res = [];
      let minA = 1, maxA = 0, minB = 1, maxB = 0;
      for (const l of lines) {
        const step = Math.max(1, Math.floor(l.length / 150));
        const c = l.reduce((s, p) => s + (along === 'x' ? p.y : p.x), 0) / l.length;
        for (let i = 0; i < l.length; i += step) {
          const p = l[i], xn = p.x / w, yn = p.y / h;
          rows.push(basis(2 * xn - 1, 2 * yn - 1, deg));
          res.push(along === 'x' ? (p.y - c) / h : (p.x - c) / w);
          minA = Math.min(minA, xn); maxA = Math.max(maxA, xn); minB = Math.min(minB, yn); maxB = Math.max(maxB, yn);
        }
      }
      const coef = lsq(rows, res, 1e-6);
      const ev = (xn, yn) => {
        xn = Math.min(maxA, Math.max(minA, xn)); yn = Math.min(maxB, Math.max(minB, yn));
        const b = basis(2 * xn - 1, 2 * yn - 1, deg);
        let v = 0; for (let i = 0; i < b.length; i++) v += b[i] * coef[i];
        return Math.max(-0.05, Math.min(0.05, v));
      };
      let s0 = 0, s1 = 0;
      for (let k = 0; k < rows.length; k++) {
        let v = 0; for (let i = 0; i < coef.length; i++) v += rows[k][i] * coef[i];
        s0 += res[k] * res[k]; s1 += (res[k] - v) * (res[k] - v);
      }
      const S = along === 'x' ? h : w;
      return { ev, before: Math.sqrt(s0 / rows.length) * S, after: Math.sqrt(s1 / rows.length) * S, n: lines.length };
    };
    const fy = fit(hl, 'x'), fx = fit(vl, 'y');
    const ok = (f) => f && f.before > 0.6 && f.after < f.before * 0.8;
    const useY = ok(fy), useX = ok(fx);
    if (!useY && !useX) return null;
    const zero = () => 0;
    return {
      dx: useX ? fx.ev : zero, dy: useY ? fy.ev : zero,
      hLines: useY ? fy.n : 0, vLines: useX ? fx.n : 0,
      before: Math.hypot(useY ? fy.before : 0, useX ? fx.before : 0),
      after: Math.hypot(useY ? fy.after : 0, useX ? fx.after : 0),
      size: [w, h],
    };
  }

  /** 출력 W×H 에 쓸 변위 격자(간격 step px). 출력점 o → 휜 영상의 점 s = o + D(s) 를 고정점 반복으로 푼다 */
  function dispGrid(curl, W, H, step = 8) {
    const nx = Math.ceil(W / step) + 2, ny = Math.ceil(H / step) + 2;
    const dx = new Float32Array(nx * ny), dy = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const ox = (i * step) / W, oy = (j * step) / H;
      let sx = ox + curl.dx(ox, oy), sy = oy + curl.dy(ox, oy);
      for (let it = 0; it < 2; it++) { const nx2 = ox + curl.dx(sx, sy), ny2 = oy + curl.dy(sx, sy); sx = nx2; sy = ny2; }
      dx[j * nx + i] = (sx - ox) * W; dy[j * nx + i] = (sy - oy) * H;
    }
    return { dx, dy, nx, ny, step };
  }

  return { detectQuad, outSize, warp, flatten, polyArea, measureCurl, dispGrid };
});
