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

  /** 직선 맞춤 b = m·a + c (튀는 점을 버려 가며 되풀이). pts: [a, b]. 반환 { m, c, frac(남은 점 비율), rms } */
  function fitLine(pts, tol) {
    // 처음 직선: 점들을 셋으로 나눠 양 끝 묶음의 중앙값을 잇는다
    const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
    const n3 = Math.max(1, Math.floor(pts.length / 3)), A = pts.slice(0, n3), B = pts.slice(-n3);
    let a0 = med(A.map((p) => p[0])), b0 = med(A.map((p) => p[1])), a1 = med(B.map((p) => p[0])), b1 = med(B.map((p) => p[1]));
    let m = (b1 - b0) / Math.max(1e-6, a1 - a0), c = b0 - m * a0, keep = pts, rms = 1e9;
    for (let it = 0; it < 8; it++) {
      const t = Math.max(tol, tol * (4 - it));
      keep = pts.filter((p) => Math.abs(p[1] - m * p[0] - c) <= t);
      if (keep.length < 8) return null;
      let sa = 0, sb = 0, saa = 0, sab = 0;
      for (const [a, b] of keep) { sa += a; sb += b; saa += a * a; sab += a * b; }
      const n = keep.length, den = n * saa - sa * sa;
      if (Math.abs(den) < 1e-9) return null;
      m = (n * sab - sa * sb) / den; c = (sb - m * sa) / n;
      rms = Math.sqrt(keep.reduce((q, [a, b]) => q + (b - m * a - c) ** 2, 0) / n);
    }
    return { m, c, frac: keep.length / pts.length, rms };
  }

  /**
   * 인쇄된 테두리(답안지·서식의 바깥 네모) 찾기. 어두운 선 덩어리 중 화면의 절반 넘게 둘러싸는 것의
   * 바깥쪽 네 변에 직선을 맞춘다. 반환: null 또는 네 모서리(원본 좌표).
   */
  function detectFrame(rgba, w, h) {
    const { g, sw, sh, s } = downGray(rgba, w, h, 1000);
    const m = darkMask(g, sw, sh);
    const lab = new Int32Array(sw * sh).fill(-1), stack = [];
    let best = null;
    for (let s0 = 0, id = 0; s0 < m.length; s0++) {
      if (!m[s0] || lab[s0] >= 0) continue;
      let x0 = sw, x1 = 0, y0 = sh, y1 = 0; lab[s0] = id; stack.push(s0);
      while (stack.length) {
        const p = stack.pop(), x = p % sw, y = (p / sw) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= sw || ny >= sh) continue;
          const q = ny * sw + nx; if (m[q] && lab[q] < 0) { lab[q] = id; stack.push(q); }
        }
      }
      const a = (x1 - x0) * (y1 - y0);
      if (x1 - x0 > 0.5 * sw && y1 - y0 > 0.5 * sh && (!best || a > best.a)) best = { id, a, x0, x1, y0, y1 };
      id++;
    }
    if (!best) return null;
    const { id, x0, x1, y0, y1 } = best, L = [], R = [], T = [], B = [];
    const cy = Math.round((y1 - y0) * 0.06), cx = Math.round((x1 - x0) * 0.06), dw = (x1 - x0) * 0.15, dh = (y1 - y0) * 0.15;
    // 변마다: 가운데 88% 구간에서 가장 바깥 점. 둘레에서 15% 안에 점이 없으면 그 자리는 빈 것으로 센다
    for (let y = y0 + cy; y <= y1 - cy; y++) {
      let a = x0; while (a <= x1 && lab[y * sw + a] !== id) a++;
      let b = x1; while (b >= x0 && lab[y * sw + b] !== id) b--;
      if (a - x0 < dw) L.push([y, a]); if (x1 - b < dw) R.push([y, b]);
    }
    for (let x = x0 + cx; x <= x1 - cx; x++) {
      let a = y0; while (a <= y1 && lab[a * sw + x] !== id) a++;
      let b = y1; while (b >= y0 && lab[b * sw + x] !== id) b--;
      if (a - y0 < dh) T.push([x, a]); if (y1 - b < dh) B.push([x, b]);
    }
    const nh = y1 - y0 - 2 * cy, nw = x1 - x0 - 2 * cx, tol = Math.max(sw, sh) * 0.006;
    const fits = [[L, nh], [R, nh], [T, nw], [B, nw]].map(([p, n]) => {
      if (p.length < 0.7 * n) return null;
      const f = fitLine(p, tol);
      return f && f.frac * p.length >= 0.6 * n ? f : null;
    });
    if (fits.some((f) => !f)) return null;
    const [l, r, t, b] = fits;
    // 세로 변 x = m·y + c, 가로 변 y = m·x + c 의 교점
    const meet = (v, e) => { const y = (e.m * v.c + e.c) / (1 - e.m * v.m); return { x: (v.m * y + v.c + 0.5) / s, y: (y + 0.5) / s }; };
    const q = [meet(l, t), meet(r, t), meet(r, b), meet(l, b)];
    return plausible(q, w, h, 1.01) ? q : null;
  }

  /** 테두리 사각형을 같은 원근으로 바깥쪽으로 넓힌다: 변마다 사진 안에 남는 데까지, 많아야 caps[왼, 위, 오른, 아래] 비율 */
  function growQuad(q, w, h, caps) {
    const H = homography(1, 1, q);
    const at = (u, v) => { const d = H.g * u + H.h * v + 1; return { x: (H.a * u + H.b * v + H.c) / d, y: (H.d * u + H.e * v + H.f) / d }; };
    const inside = (p) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h;
    let e = [0, 0, 0, 0]; // 왼, 위, 오른, 아래
    const quad = (z) => [at(-z[0], -z[1]), at(1 + z[2], -z[1]), at(1 + z[2], 1 + z[3]), at(-z[0], 1 + z[3])];
    for (let step = 0; step < 200; step++) for (let k = 0; k < 4; k++) {
      const z = e.slice(); z[k] += caps[k] / 200;
      if (quad(z).every(inside)) e = z;
    }
    return { quad: quad(e), e };
  }

  /**
   * 사각틀이 쪽 전체를 두른 서식(답안지 등)인데 여백보다 훨씬 바깥까지 찍혀 책상·스프링·옆 쪽이 들어온 사진인지 본다.
   * 여백 한도(caps) 바깥 띠에서 종이보다 뚜렷이 어두운 자리가 넓으면(한 변이라도 15% 넘게) 그렇다고 본다. 글씨만 있는 띠는 이보다 훨씬 성기다.
   */
  function cluttered(rgba, w, h, q, caps, e) {
    const { g, sw, sh, s } = downGray(rgba, w, h, 700), H = homography(1, 1, q);
    const px = (u, v) => { const d = H.g * u + H.h * v + 1, x = ((H.a * u + H.b * v + H.c) / d * s) | 0, y = ((H.d * u + H.e * v + H.f) / d * s) | 0; return x < 0 || y < 0 || x >= sw || y >= sh ? -1 : g[y * sw + x]; };
    const inn = []; for (let a = 0.03; a < 1; a += 0.02) for (let b = 0.03; b < 1; b += 0.02) { const v = px(a, b); if (v >= 0) inn.push(v); }
    inn.sort((a, b) => a - b); const paper = inn[Math.floor(inn.length * 0.6)] || 255;
    const X0 = -e[0], X1 = 1 + e[2], Y0 = -e[1], Y1 = 1 + e[3];
    const band = (x0, x1, y0, y1) => { let n = 0, dark = 0; if (x1 - x0 < 0.02 || y1 - y0 < 0.02) return 0; for (let i = 0; i < 90; i++) for (let j = 0; j < 90; j++) { const v = px(x0 + (x1 - x0) * (i + 0.5) / 90, y0 + (y1 - y0) * (j + 0.5) / 90); if (v < 0) continue; n++; if (v < paper * 0.72) dark++; } return n < 800 ? 0 : dark / n; };
    return Math.max(band(X0, -caps[0], Y0, Y1), band(1 + caps[2], X1, Y0, Y1), band(X0, X1, Y0, -caps[1]), band(X0, X1, 1 + caps[3], Y1)) > 0.15;
  }

  /** 사각형 q 의 네 변이 정말 종이 끝인지: 변 바로 안쪽이 바깥쪽보다 뚜렷이 밝은 자리의 비율로 본다(사진 끝에 닿은 자리는 세지 않음) */
  function realEdges(g, sw, sh, q) {
    const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4, d = Math.max(sw, sh) * 0.012;
    const px = (x, y) => (x < 0 || y < 0 || x >= sw || y >= sh ? null : g[(y | 0) * sw + (x | 0)]);
    let good = 0;
    for (let e = 0; e < 4; e++) {
      const a = q[e], b = q[(e + 1) % 4], len = Math.hypot(b.x - a.x, b.y - a.y);
      let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      if ((cx - a.x) * nx + (cy - a.y) * ny < 0) { nx = -nx; ny = -ny; }
      let ok = 0, n = 0;
      for (let k = 1; k < 40; k++) {
        const x = a.x + (b.x - a.x) * k / 40, y = a.y + (b.y - a.y) * k / 40;
        const i = px(x + nx * d, y + ny * d), o = px(x - nx * d, y - ny * d);
        if (i === null || o === null) continue;
        n++; if (i - o > 18) ok++;
      }
      if (n < 8 || ok / n > 0.6) good++;
    }
    return good === 4;
  }

  /**
   * 모서리 찾기(종이 끝 + 인쇄 테두리). 종이 끝이 뚜렷하면 그대로 쓰고, 종이가 사진을 가득 채워 끝이 안 보이면
   * 인쇄된 테두리를 기준으로 원근을 잡는다(테두리 바깥 여백은 사진에 있는 만큼 남긴다).
   * 반환: { quad, found, by: 'paper' | 'frame' | null }
   */
  function findPage(rgba, w, h) {
    const det = detectQuad(rgba, w, h);
    if (det.found) {
      const { g, sw, sh, s } = downGray(rgba, w, h, 600);
      if (realEdges(g, sw, sh, det.quad.map((p) => ({ x: p.x * s, y: p.y * s })))) return { ...det, by: 'paper' };
    }
    const f = detectFrame(rgba, w, h);
    if (f) {
      let r = growQuad(f, w, h, [0.6, 0.6, 0.6, 0.6]);
      const len = (a, b) => Math.hypot(f[a].x - f[b].x, f[a].y - f[b].y), fw = (len(0, 1) + len(3, 2)) / 2, fh = (len(0, 3) + len(1, 2)) / 2, as = fh / fw;
      if (as > 1.15 && as < 1.75) { // 쪽 전체를 두른 세로 사각틀: 바깥에 다른 것이 찍혔으면 보통 여백만 남긴다(폭 기준 좌우 9.5%, 위 13%, 아래 10%)
        const caps = [0.095, 0.13 / as, 0.095, 0.1 / as];
        if (cluttered(rgba, w, h, f, caps, r.e)) r = { ...growQuad(f, w, h, caps), cut: true };
      }
      const [l, t, rr, b] = r.e, W = 1 + l + rr, Hh = 1 + t + b;
      return { quad: r.quad, found: true, by: 'frame', cut: !!r.cut, inset: [l / W, t / Hh, 1 - rr / W, 1 - b / Hh, r.cut ? 1 : 0] }; // inset: 편 그림에서 사각틀이 놓이는 자리(비율)
    }
    return det.found ? { ...det, by: 'paper' } : { ...det, by: null };
  }

  /** 화소를 시계 방향으로 90°×t 돌린다. 반환: { d, w, h } */
  function turnPx(d, w, h, t) {
    t &= 3; if (!t) return { d, w, h };
    const s = new Uint32Array(d.buffer, d.byteOffset, w * h), o = new Uint32Array(w * h), W = t === 2 ? w : h, H = t === 2 ? h : w;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) o[t === 1 ? x * W + W - 1 - y : t === 2 ? (H - 1 - y) * W + W - 1 - x : (H - 1 - x) * W + y] = s[i];
    return { d: new Uint8ClampedArray(o.buffer), w: W, h: H };
  }

  /**
   * 글줄이 가로로 놓였는지 본다. 점선·틀처럼 길거나 아주 작은 것을 뺀 '글씨 덩이'만 모아, 줄 사이 빈틈이 어느 쪽으로 나타나는지 잰다.
   * 실측(사진·결과 71장): 바로 선 것은 가로÷세로 2.2~7.0, 옆으로 누운 것은 0.20.
   * 반환: null(글이 적어 모름) 또는 { side: 옆으로 누움, ratio,
   *   strips: 글이 많은 띠 둘(회색조 { g, w, h }) — 옆으로 누운 것은 시계 방향으로 한 번 돌려 둔 것 }
   */
  function textAxis(rgba, w0, h0, quad) {
    const z = outSize(quad, null), k = Math.min(1, 1400 / Math.max(z.w, z.h)), w = Math.max(1, Math.round(z.w * k)), h = Math.max(1, Math.round(z.h * k)), N = w * h, L = Math.max(w, h);
    const f = flatten(warp(rgba, w0, h0, quad, w, h), w, h, 'bw', true, null), a = new Uint8Array(N), st = new Int32Array(N), ink = new Uint8Array(N).fill(255), cs = [];
    for (let i = 0; i < N; i++) a[i] = f[i * 4] < 140 ? 1 : 0;
    for (let s = 0; s < N; s++) {
      if (a[s] !== 1) continue;
      let n = 1, x0 = w, x1 = 0, y0 = h, y1 = 0; st[0] = s; a[s] = 2;
      for (let i = 0; i < n; i++) {
        const j = st[i], x = j % w, y = (j / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let Y = Math.max(0, y - 1); Y <= Math.min(h - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(w - 1, x + 1); X++) { const t = Y * w + X; if (a[t] === 1) { a[t] = 2; st[n++] = t; } }
      }
      const m = Math.max(x1 - x0, y1 - y0) + 1;
      if (m < L * 0.007 || m > L * 0.12 || n < 8) continue;
      cs.push([x0, y0, x1, y1]); for (let i = 0; i < n; i++) ink[st[i]] = f[st[i] * 4];
    }
    if (cs.length < 40) return null;
    const prof = (i, len) => { const v = new Float32Array(len); for (const c of cs) for (let t = c[i]; t <= c[i + 2]; t++) v[t] += c[3 - i] - c[1 - i] + 1; return v; }; // i: 0 가로 자리, 1 세로 자리
    const wob = (v) => { // 둘레 평균에서 얼마나 출렁이나
      let lo = 0, hi = v.length - 1; while (lo < hi && !v[lo]) lo++; while (hi > lo && !v[hi]) hi--;
      const W = Math.round(L * 0.03), c = [0]; for (let t = lo; t <= hi; t++) c.push(c[c.length - 1] + v[t]);
      const n = hi - lo + 1; let s = 0; for (let i = 0; i < n; i++) { const p = Math.max(0, i - W), q = Math.min(n, i + W + 1); s += (v[lo + i] - (c[q] - c[p]) / (q - p)) ** 2; }
      return Math.sqrt(s / n) / (c[n] / n);
    };
    const row = prof(1, h), col = prof(0, w), r = wob(row), c = wob(col), side = c > r * 1.6 && c > 0.6;
    // 읽어 볼 띠
    const px = new Uint8Array(N), W = side ? h : w, H = side ? w : h;
    if (side) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[x * W + W - 1 - y] = ink[y * w + x]; else px.set(ink);
    const cum = new Float64Array(H + 1); for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) if (px[y * W + x] < 255) s++; cum[y + 1] = cum[y] + s; }
    const sh = Math.round(H * 0.28), used = [], strips = []; // 겹치지 않는 띠 둘: 첫째로 판단이 안 서면 둘째도 읽는다
    for (let n = 0; n < 2; n++) {
      let best = 0, by = -1;
      for (let y = 0; y + sh <= H; y += 4) if (cum[y + sh] - cum[y] > best && used.every((u) => Math.abs(u - y) >= sh)) { best = cum[y + sh] - cum[y]; by = y; }
      if (by >= 0) { used.push(by); strips.push({ g: px.slice(by * W, (by + sh) * W), w: W, h: sh }); }
    }
    return { side, ratio: r / c, strips };
  }

  /** 종이 모양으로 그럴듯한지 검사: 볼록, 각 20~97% 넓이, 내각 60~120°, 마주 보는 변 길이 비 0.6 이상 */
  function plausible(q, w, h, maxArea = 0.97) {
    const area = polyArea(q);
    if (area < 0.2 * w * h || area > maxArea * w * h) return false;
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

  /**
   * 네 모서리로 펼친 결과의 크기(px): 마주 보는 변 길이 중 긴 쪽.
   * cam {w, h, f35}(사진 크기, 35mm 환산 초점거리 — 모르면 0)를 주면, 비스듬히 찍혀 짧아진 쪽을 늘려 실제 종이의 비율로 맞춘다.
   * 원리: 사진 중심을 광축으로 보면 직사각형의 네 모서리로 두 변의 실제 길이 비가 정해진다(초점거리 f 를 알 때:
   * 세로·가로 소실 방향 벡터 r1 = K⁻¹h1, r2 = K⁻¹h2 의 길이 비).
   */
  function outSize(q, cam) {
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    let w = Math.max(d(q[0], q[1]), d(q[3], q[2])), h = Math.max(d(q[0], q[3]), d(q[1], q[2]));
    const asp = cam && trueAspect(q, cam);
    if (asp) { const now = h / w; if (asp > now) h = w * asp; else w = h / asp; } // 줄이지 않고 짧은 쪽만 늘린다
    return { w: Math.round(w), h: Math.round(h) };
  }

  /** 직사각형 q 의 실제 세로/가로 비. 믿을 수 없으면 null */
  function trueAspect(q, { w, h, f35 }) {
    const H = homography(1, 1, q), cx = w / 2, cy = h / 2, diag = Math.hypot(w, h);
    // 단위정사각형 → 사진. 열벡터 h1(가로 방향), h2(세로 방향)를 사진 중심 기준으로
    const a = [H.a - cx * H.g, H.d - cy * H.g, H.g], b = [H.b - cx * H.h, H.e - cy * H.h, H.h];
    let f = f35 > 0 ? (f35 / 43.27) * diag : 0; // 35mm 필름 대각선 43.27mm
    if (!f) {
      // 두 변이 직각이라는 조건 a·K⁻ᵀK⁻¹·b = 0 에서 초점거리를 구한다. 두 방향 모두 기울었을 때만 믿을 만하다
      const zz = a[2] * b[2], f2 = -(a[0] * b[0] + a[1] * b[1]) / zz;
      const strong = Math.min(Math.abs(a[2]), Math.abs(b[2])) > 0.08;
      f = strong && f2 > (0.45 * diag) ** 2 && f2 < (1.8 * diag) ** 2 ? Math.sqrt(f2) : (24 / 43.27) * diag; // 아니면 휴대전화 기본 화각
    }
    const len = (v) => Math.sqrt((v[0] * v[0] + v[1] * v[1]) / (f * f) + v[2] * v[2]);
    const r = len(b) / len(a);
    const e = (p, n) => Math.hypot(p.x - n.x, p.y - n.y), now = Math.max(e(q[0], q[3]), e(q[1], q[2])) / Math.max(e(q[0], q[1]), e(q[3], q[2]));
    return r > 0 && r / now < 1.8 && now / r < 1.8 ? r : null; // 지나친 보정은 하지 않는다
  }

  /** JPEG EXIF 의 35mm 환산 초점거리(0xA405). 없으면 0 */
  function exifF35(u) {
    try {
      if (u[0] !== 0xff || u[1] !== 0xd8) return 0;
      const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
      for (let p = 2; p + 4 < Math.min(u.length, 400000);) {
        if (u[p] !== 0xff) return 0;
        const m = u[p + 1], n = v.getUint16(p + 2);
        if (m === 0xda) return 0;
        if (m === 0xe1 && v.getUint32(p + 4) === 0x45786966) {
          const t = p + 10, le = v.getUint16(t) === 0x4949;
          const dir = (o, tag) => { for (let i = 0, c = v.getUint16(t + o, le); i < c; i++) { const e = t + o + 2 + i * 12; if (v.getUint16(e, le) === tag) return v.getUint16(e + 2, le) === 3 ? v.getUint16(e + 8, le) : v.getUint32(e + 8, le); } return 0; };
          const sub = dir(v.getUint32(t + 4, le), 0x8769);
          const f = sub ? dir(sub, 0xa405) : 0;
          return f >= 10 && f <= 300 ? f : 0;
        }
        p += 2 + n;
      }
    } catch { /* 깨진 EXIF 는 없는 것으로 */ }
    return 0;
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
  function flatten(rgba, w, h, mode = 'color', clean = false, inset = null) {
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
    // 위 지도는 칸마다 가장 밝은 점(잡티·종이 결)이라 실제 종이보다 밝다 → 나누면 종이가 회색으로 남는다.
    // 칸마다 '지도 대비 실제 종이 밝기'를 다시 재서(글씨·선을 뺀 화소의 평균) 지도를 고친다.
    if (mode !== 'bw' || clean) {
      const ratio = new Float32Array(bw * bh).fill(-1);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const b = bg[y * bw + x]; let q = 0, n = 0;
        for (let yy = y * f; yy < Math.min(h, y * f + f); yy += 2) for (let xx = x * f; xx < Math.min(w, x * f + f); xx += 2) {
          const v = lum(rgba, (yy * w + xx) * 4); if (v > b * 0.72) { q += v; n++; }
        }
        if (n >= 3) ratio[y * bw + x] = q / n / Math.max(b, 1);
      }
      const R2 = r * 2, W1 = bw + 1, I = new Float64Array(W1 * (bh + 1)), N = new Float64Array(W1 * (bh + 1));
      for (let y = 0; y < bh; y++) { let a = 0, n = 0; for (let x = 0; x < bw; x++) { const v = ratio[y * bw + x]; if (v > 0) { a += v; n++; } I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + a; N[(y + 1) * W1 + x + 1] = N[y * W1 + x + 1] + n; } }
      const o = new Float32Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const x0 = Math.max(0, x - R2), x1 = Math.min(bw, x + R2 + 1), y0 = Math.max(0, y - R2), y1 = Math.min(bh, y + R2 + 1);
        const box2 = (J) => J[y1 * W1 + x1] - J[y0 * W1 + x1] - J[y1 * W1 + x0] + J[y0 * W1 + x0], n = box2(N);
        o[y * bw + x] = bg[y * bw + x] * (n ? box2(I) / n : 1) * 0.97; // 0.97: 종이 결의 잔무늬까지 흰색으로
      }
      bg = o;
    }
    const gray = mode !== 'color';
    if (clean && mode !== 'gray') return cleanInk(rgba, w, h, bg, f, bw, bh, r, gray, inset);
    const out = new Uint8ClampedArray(w * h * 4);
    const tint = gray ? null : paperTint(rgba, w, h, bg, f, bw, bh, r * 2);
    for (let y = 0; y < h; y++) {
      const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / f - 0.5)), y0 = fy | 0, y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / f - 0.5)), x0 = fx | 0, x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
        const b = (bg[y0 * bw + x0] * (1 - tx) + bg[y0 * bw + x1] * tx) * (1 - ty) + (bg[y1 * bw + x0] * (1 - tx) + bg[y1 * bw + x1] * tx) * ty;
        const k = 255 / Math.max(b, 1);
        const i = (y * w + x) * 4;
        if (gray) { const v = lum(rgba, i) * k; out[i] = out[i + 1] = out[i + 2] = v; }
        else {
          // 자리마다 다른 종이 색기(그림자 경계의 누런 기 등)까지 나눠 없앤다
          const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
          const a = y0 * bw + x0, c = y0 * bw + x1, d = y1 * bw + x0, e = y1 * bw + x1;
          const mix = (t) => t[a] * w00 + t[c] * w10 + t[d] * w01 + t[e] * w11;
          let R = rgba[i] * k / mix(tint[0]), G = rgba[i + 1] * k / mix(tint[1]), B = rgba[i + 2] * k / mix(tint[2]);
          // 거의 흰 무채색(뒷면 비침·종이 결)은 부드럽게 흰색으로. 색 글씨·형광펜(색기 있음)과 연필(더 어두움)은 건드리지 않는다
          const mn = Math.min(R, G, B), ch = Math.max(R, G, B) - mn;
          if (mn > 228 && ch < 16) {
            let t = Math.min(1, (mn - 228) / 14) * Math.min(1, (16 - ch) / 6); t = t * t * (3 - 2 * t);
            R += (255 - R) * t; G += (255 - G) * t; B += (255 - B) * t;
          }
          out[i] = R; out[i + 1] = G; out[i + 2] = B;
        }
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

  /**
   * 앞면 잉크만 남기고 나머지(뒷면 비침·종이 얼룩·잔점)는 흰색으로.
   * 종이를 1 로 볼 때 펜·인쇄의 심은 0.2~0.55, 뒷면 비침은 0.78 이상이다(실제 답안지로 잰 값).
   *  1) 심(0.62 미만) 또는 뚜렷한 색에서 시작해 0.74 미만으로 이어진 곳까지가 획
   *  2) 획 둘레 몇 px 은 번진 가장자리이므로 함께 남긴다
   *  3) 넓게 고른 회색(회색 칠·사진)은 비침이 아니므로 남긴다
   * bw: true 면 흑백(가장자리는 부드럽게), 아니면 색을 살린다. 연필처럼 흐린 글씨는 지워질 수 있어 고르는 항목으로 둔다.
   */
  /** 사각틀 바깥 여백에 세로로 고르게 늘어선 조각(공책 스프링과 그 구멍)을 찾아 그 줄과 더 바깥의 조각들을 돌려준다 */
  function ringRow(side, w, h, inset) {
    const out = [];
    for (const left of [true, false]) {
      const edge = (left ? inset[0] - 0.008 : inset[2] + 0.008) * w, l = [];
      for (const c of side) {
        let ax = 1e9, bx = 0, sy = 0; for (const j of c) { const x = j % w; if (x < ax) ax = x; if (x > bx) bx = x; sy += (j / w) | 0; }
        if (left ? bx < edge : ax > edge) l.push({ c, y: sy / c.length, near: left ? bx : ax });
      }
      const big = l.filter((o) => o.c.length >= w / 100), ys = big.map((o) => o.y).sort((a, b) => a - b), rows = []; for (const y of ys) if (!rows.length || y - rows[rows.length - 1] > h * 0.022) rows.push(y); // 고리마다 구멍과 쇠가 따로 잡히므로 가까운 것은 하나로
      if (rows.length < 10 || rows[rows.length - 1] - rows[0] < h * 0.5) continue;
      const gaps = rows.slice(1).map((y, i) => y - rows[i]), m = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
      if (m > h * 0.037 || /* 답안지 줄 간격(약 0.04)보다 촘촘해야 스프링 */ gaps.filter((v) => Math.abs(v - m) < m * 0.25).length < gaps.length * 0.6) continue; // 간격이 고르지 않으면 글씨일 수 있다
      const near = big.map((o) => o.near).sort((a, b) => (left ? a - b : b - a)), lim = near[Math.floor(near.length * 0.95)] + (left ? 1 : -1) * w * 0.008;
      for (const o of l) if (left ? o.near <= lim : o.near >= lim) out.push(o.c);
    }
    return out;
  }
  function punchHoles(side, w, h, col, CG) {
    // 여백의 조각 가운데 펀치 구멍(둥근 그림자 호 또는 뚫려 보이는 어두운 원)을 찾는다.
    // 반지름이 비슷한 것이 세로로 둘 이상 나란할 때만 인정한다. 채점 동그라미(닫힌 고리)·괄호 번호·색 글씨는 구멍이 아니다
    const c = [];
    for (const p of side) {
      const m = p.length; if (m < w / 60) continue;
      let mx = 0, my = 0, cs = 0; for (const j of p) { mx += j % w; my += (j / w) | 0; if (col) cs += col[j]; }
      if (col && cs / m > CG) continue;
      mx /= m; my /= m;
      let uu = 0, uv = 0, vv = 0, uz = 0, vz = 0, zz = 0; // 원 맞춤(대수적 최소제곱)
      for (const j of p) { const u = j % w - mx, v = ((j / w) | 0) - my, z = u * u + v * v; uu += u * u; uv += u * v; vv += v * v; uz += u * z; vz += v * z; zz += z; }
      const solid = (() => { let ax = 1e9, bx = 0, ay = 1e9, by = 0; for (const j of p) { const x = j % w, y = (j / w) | 0; ax = Math.min(ax, x); bx = Math.max(bx, x); ay = Math.min(ay, y); by = Math.max(by, y); } const W = bx - ax + 1, H = by - ay + 1; return Math.abs(W / H - 1) < 0.2 && m / (W * H) > 0.7 && m / (W * H) < 0.86 ? (W + H) / 4 : 0; })();
      let x = mx, y = my, r = solid, span = 0;
      if (!solid) {
        const det = uu * vv - uv * uv; if (det < 1e-6) continue;
        const a = (uz * vv - vz * uv) / det / 2, b = (vz * uu - uz * uv) / det / 2;
        x = mx + a; y = my + b; r = Math.sqrt(a * a + b * b + zz / m);
        let e = 0; const seen = new Uint8Array(72); for (const j of p) { const dx = j % w - x, dy = ((j / w) | 0) - y; e += (Math.hypot(dx, dy) - r) ** 2; seen[Math.floor((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI) * 71.99)] = 1; }
        span = seen.reduce((t, v) => t + v, 0) * 5;
        if (Math.sqrt(e / m) > r * 0.12 || span < 35 || span > 280) continue;
      }
      if (r < w * 0.009 || r > w * 0.023) continue;
      let other = 0; for (const o of side) if (o !== p) for (const j of o) { const d = Math.hypot(j % w - x, ((j / w) | 0) - y); if (d < r * 1.7 && Math.abs(d - r) > r * 0.3) other++; }
      if (other > m * 0.2) continue; // 안팎에 다른 글씨가 있으면 괄호 번호 같은 글씨
      c.push({ x, y, r, sure: solid || span >= 90 });
    }
    return c.filter((a) => c.some((b) => b !== a && (a.sure || b.sure) && Math.abs(a.x - b.x) < w * 0.012 && Math.abs(a.r - b.r) < Math.max(a.r, b.r) * 0.3 && Math.abs(a.y - b.y) > h * 0.08));
  }
  function cleanInk(rgba, w, h, bg, f, bw, bh, r, mono, inset) {
    const N = w * h, INK = 158, GROW = 189, EDGE = 235; // 0.62, 0.74, 0.92 × 255
    const out = new Uint8ClampedArray(N * 4), n = new Uint8Array(N), col = mono ? null : new Uint8Array(N);
    const tint = mono ? null : paperTint(rgba, w, h, bg, f, bw, bh, r * 2);
    // 종이의 보통 '초록 ÷ 밝기' 비율(누런 종이·푸른 종이에서도 초록 성분을 밝기와 나란히 견주려고)
    let gk = 1;
    if (mono) { const t = []; for (let j = 0; j < N; j += 997) { const v = lum(rgba, j * 4); if (v > 60) t.push(v / Math.max(1, rgba[j * 4 + 1])); } t.sort((a, b) => a - b); if (t.length) gk = t[t.length >> 1]; }
    const X0 = new Int32Array(w), X1 = new Int32Array(w), TX = new Float32Array(w);
    for (let x = 0; x < w; x++) { const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / f - 0.5)); X0[x] = fx | 0; X1[x] = Math.min(bw - 1, X0[x] + 1); TX[x] = fx - X0[x]; }
    for (let y = 0; y < h; y++) {
      const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / f - 0.5)), y0 = fy | 0, r0 = y0 * bw, r1 = Math.min(bh - 1, y0 + 1) * bw, ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const tx = TX[x], a = r0 + X0[x], c = r0 + X1[x], d = r1 + X0[x], e = r1 + X1[x];
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        const b = Math.max(1, bg[a] * w00 + bg[c] * w10 + bg[d] * w01 + bg[e] * w11), k = 255 / b;
        const j = y * w + x, i = j * 4;
        const lv = lum(rgba, i);
        n[j] = Math.min(255, (mono ? Math.min(lv, (lv + rgba[i + 1] * gk) / 2) : lv) * k); // 흑백: 빨간 펜은 초록 성분이 어두워 그만큼 진하게 본다
        if (mono) continue;
        const mix = (t) => t[a] * w00 + t[c] * w10 + t[d] * w01 + t[e] * w11;
        const R = rgba[i] * k / mix(tint[0]), G = rgba[i + 1] * k / mix(tint[1]), B = rgba[i + 2] * k / mix(tint[2]);
        out[i] = R; out[i + 1] = G; out[i + 2] = B;
        col[j] = Math.min(255, (Math.max(R, G, B) - Math.min(R, G, B)) * Math.min(1, b / 140)); // 어두운 자리의 색 잡음은 낮춰 본다
      }
    }
    // 창 크기 win 의 가로·세로 합(적분 영상 없이 줄 단위로)
    const wide = Math.max(9, Math.round(w / 130)) | 1, hw = wide >> 1, keep = new Uint8Array(N); // 1 획, 2 가장자리
    {
      const cs = new Uint16Array(w), full = wide * wide * 0.96;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) { if (y + hw < h && n[(y + hw) * w + x] < 217) cs[x]++; if (y - hw - 1 >= 0 && n[(y - hw - 1) * w + x] < 217) cs[x]--; }
        if (y === 0) for (let yy = 0; yy < Math.min(h, hw); yy++) for (let x = 0; x < w; x++) if (n[yy * w + x] < 217) cs[x]++;
        let q = 0;
        for (let x = 0; x < w; x++) {
          q += cs[x]; if (x >= wide) q -= cs[x - wide];
          if (q >= full) keep[y * w + x - hw] = 4; // 넓은 회색
        }
      }
    }
    let q = new Int32Array(1 << 16);
    const tiny = Math.max(2, (w / 1000) ** 2 * 1.4), CS = 34, CG = 18, side = []; // side: 좌우 여백의 작은 조각(펀치 구멍 찾기용)
    for (let s = 0; s < N; s++) {
      if (keep[s] === 1 || keep[s] === 3) continue;
      if (!(n[s] < INK || keep[s] === 4 || (col && col[s] > CS))) continue;
      let len = 1; q[0] = s; keep[s] = 1;
      for (let p = 0; p < len; p++) {
        const j = q[p], x = j % w;
        if (len + 8 > q.length) { const t = new Int32Array(q.length * 2); t.set(q); q = t; }
        for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) {
          const m = j + dy + dx;
          if (m < 0 || m >= N || (dx < 0 && x === 0) || (dx > 0 && x === w - 1) || keep[m] === 1 || keep[m] === 3) continue;
          if (n[m] < GROW || keep[m] === 4 || (col && col[m] > CG)) { keep[m] = 1; q[len++] = m; }
        }
      }
      let drop = len < tiny; // 먼지 점
      if (!drop) { // 왼쪽·오른쪽 끝에 걸친 조각(책상·스프링·종이 모서리 그림자)은 문서가 아니다. 길게 이어진 것(표·테두리)과 위아래에 걸친 것(잘린 로고 등)은 남긴다
        let ax = w, bx = 0, ay = h, by = 0;
        for (let p = 0; p < len; p++) { const x = q[p] % w, y = (q[p] / w) | 0; if (x < ax) ax = x; if (x > bx) bx = x; if (y < ay) ay = y; if (y > by) by = y; }
        drop = (ax < 3 || bx > w - 4) && Math.min((bx - ax) / w, (by - ay) / h) < 0.06 && Math.max((bx - ax) / w, (by - ay) / h) < 0.15;
        if (!drop && col && (ax < 3 || bx > w - 4) && bx - ax < w * 0.025) { let c = 0; for (let p = 0; p < len; p++) c += col[q[p]]; drop = c / len > CG; } // 끝에 붙은 색 띠 = 종이 밖 책상
        if (!drop && inset && (ax < 2 || bx > w - 3 || ay < 2 || by > h - 3)) { // 사각틀 바깥에서만 놀면서 사진 끝에 넓게 붙은 것 = 종이 밖
          let t = 0, u = 0; const g = w * 0.01; for (let p = 0; p < len; p++) { const x = q[p] % w, y = (q[p] / w) | 0; if (x > inset[0] * w - g && x < inset[2] * w + g && y > inset[1] * h - g && y < inset[3] * h + g) { t = u = 0; break; } if (y < 2 || y > h - 3) t++; if (x < 2 || x > w - 3) u++; }
          drop = t > w * 0.06 || u > w * 0.02;
        }
        if (!drop && (bx < w * 0.1 || ax > w * 0.9) && bx - ax < w * 0.05 && by - ay < w * 0.05) side.push(q.slice(0, len));
      }
      if (drop) for (let p = 0; p < len; p++) keep[q[p]] = 3;
    }
    if (inset && inset[4]) for (const c of side) if (c.every((j) => j % w < w * 0.025) || c.every((j) => j % w > w * 0.975)) for (const j of c) keep[j] = 3; // 바깥을 잘라 낸 사진: 맨 끝에 남은 스프링 부스러기
    if (inset) for (const c of ringRow(side, w, h, inset)) for (const j of c) keep[j] = 3;
    const holes = punchHoles(side, w, h, col, CG);
    for (const c of side) for (const o of holes) if (c.every((j) => (j % w - o.x) ** 2 + (((j / w) | 0) - o.y) ** 2 < (o.r * 1.35) ** 2)) { for (const j of c) keep[j] = 3; break; }
    // 획 둘레 R px 의 번진 가장자리
    const R = Math.max(1, Math.round(w / 1000));
    for (let y = 0; y < h; y++) for (let x = 0, last = -1e9; x < w; x++) { const j = y * w + x; if (keep[j] === 1) { if (x - last > 1) for (let t = Math.max(0, last + R + 1, x - R); t < x; t++) if (keep[y * w + t] !== 1) keep[y * w + t] = 2; last = x; } else if (x - last <= R) keep[j] = 2; else if (keep[j]) keep[j] = 0; }
    const near = new Int32Array(w).fill(-1e9), v = new Uint8Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = y * w + x; if (keep[j]) near[x] = y; if (y - near[x] <= R) v[j] = 1; }
    near.fill(1e9);
    for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) { const j = y * w + x; if (keep[j]) near[x] = y; if (near[x] - y <= R) v[j] = 1; }
    for (let j = 0, i = 0; j < N; j++, i += 4) {
      out[i + 3] = 255;
      if (!v[j]) { out[i] = out[i + 1] = out[i + 2] = 255; continue; }
      if (mono) { const t = Math.max(0, Math.min(1, (n[j] - 102) / 107)); out[i] = out[i + 1] = out[i + 2] = 255 * t * t * (3 - 2 * t); continue; } // 0.40 이하 검정, 0.82 이상 흰색
      if (n[j] > 217 && col[j] <= CG) { const t = Math.min(1, (n[j] - 217) / (EDGE - 217)); out[i] += (255 - out[i]) * t; out[i + 1] += (255 - out[i + 1]) * t; out[i + 2] += (255 - out[i + 2]) * t; }
    }
    // 연한 인쇄 점선·밑줄: 진하기로는 뒷면 비침과 갈리지 않으므로 '길게 곧은 줄'이라는 모양으로 찾아 되살린다
    for (const vert of [false, true]) for (const ln of ruleLines(n, w, h, vert)) {
      const amp = ln.dark < 130 ? 235 : 165; // 진한 점선은 남은 점과 같은 진하기로: 군데군데 조금 연해서 빠진 점만 채워진다
      const T = Math.max(1, Math.round(w / 1000)), len = vert ? h : w, wid = vert ? w : h;
      for (let k = 0; k + 1 < ln.pts.length; k++) {
        const [a0, c0] = ln.pts[k], [a1, c1] = ln.pts[k + 1], lo = Math.min(236, Math.max(ln.dark, (ln.seg[k] + ln.seg[k + 1]) / 2)), hi = Math.min(250, Math.max(lo + 12, 238));
        for (let a = Math.max(0, a0); a < Math.min(len, a1); a++) {
          const c = Math.round(c0 + (c1 - c0) * (a - a0) / (a1 - a0));
          for (let d = -T; d <= T; d++) {
            const cc = c + d; if (cc < 0 || cc >= wid) continue;
            const j = vert ? a * w + cc : cc * w + a;
            if (inset) { const x = j % w, y = (j / w) | 0; if (x < inset[0] * w - 9 || x > inset[2] * w + 9 || y < inset[1] * h - 9 || y > inset[3] * h + 9) continue; } // 칸선은 사각틀 안에만 있다
            if (holes.length && holes.some((o) => (j % w - o.x) ** 2 + (((j / w) | 0) - o.y) ** 2 < (o.r * 1.35) ** 2)) continue;
            const t = Math.min(1, (hi - n[j]) / (hi - lo));
            if (t <= 0) continue;
            const v2 = 255 - amp * t, i = j * 4;
            if (v2 < out[i] && (mono || col[j] <= CG)) out[i] = out[i + 1] = out[i + 2] = v2;
          }
        }
      }
    }
    return out;
  }

  /**
   * 길게 곧은 가로줄(vert: 세로줄) 찾기 — 점선이나 아주 연한 줄도 잡는다. n: 종이를 255 로 본 밝기.
   * 줄 방향으로 폭의 1/15 만큼 평균 내면 점선은 옅은 골로 남고 글씨는 흩어진다. 그 골을 이어 길이의 절반 이상
   * 곧게(2차 곡선에서 평균 2.5px 이내) 이어지고 골이 종이보다 5% 이상 어두운 것만 줄로 본다(실측: 점선 7~45%, 비침은 대개 5% 이하).
   * 반환: [{ pts: [[줄 방향 위치, 수직 위치]…], dark: 점의 어두운 정도 }]
   */
  function ruleLines(n, w, h, vert) {
    const L = vert ? h : w, W = vert ? w : h, at = vert ? (a, c) => a * w + c : (a, c) => c * w + a;
    const step = Math.max(4, Math.round(w / 180)), win = Math.round(w / 15), off = Math.max(4, Math.round(w / 370)), cols = Math.floor((L - win) / step);
    if (cols < 8) return [];
    const A = new Float32Array(cols * W), pre = new Float64Array(L + 1);
    for (let c = 0; c < W; c++) {
      for (let a = 0; a < L; a++) pre[a + 1] = pre[a] + Math.max(100, n[at(a, c)]); // 진한 글씨 한 획이 평균을 끌어내리지 않게
      for (let k = 0; k < cols; k++) A[c * cols + k] = (pre[k * step + win] - pre[k * step]) / win;
    }
    const D = new Float32Array(cols * W);
    for (let c = off; c < W - off; c++) for (let k = 0; k < cols; k++) D[c * cols + k] = (Math.min(A[(c - off) * cols + k], A[(c + off) * cols + k])) - A[c * cols + k];
    const LOW = 5, OK = 12.5, half = off >> 1, used = new Uint8Array(cols * W), lines = [];
    const peak = (c, k) => { const v = D[c * cols + k]; if (v < LOW) return false; for (let d = 1; d <= half; d++) if ((c >= d && D[(c - d) * cols + k] > v) || (c + d < W && D[(c + d) * cols + k] >= v)) return false; return true; };
    const need = Math.round(L / 2 / step), maxGap = Math.round(w / 12 / step);
    for (let k0 = 0; k0 < cols - need; k0++) for (let c0 = off; c0 < W - off; c0++) {
      if (used[c0 * cols + k0] || !peak(c0, k0)) continue;
      const tr = [[k0, c0]]; let c = c0, gap = 0;
      used[c0 * cols + k0] = 1;
      for (let k = k0 + 1; k < cols && gap <= maxGap; k++) {
        let best = -1, bv = 0;
        const R = 1 + (gap > 3 ? 1 : 0);
        for (let d = -R; d <= R; d++) { const cc = c + d; if (cc < off || cc >= W - off || !peak(cc, k)) continue; const v = D[cc * cols + k]; if (v > bv) { bv = v; best = cc; } }
        if (best < 0) { gap++; continue; }
        gap = 0; c = best; used[c * cols + k] = 1; tr.push([k, c]);
      }
      if (tr.length < need * 0.7 || tr[tr.length - 1][0] - k0 < need) continue;
      const ds = tr.map(([k, y]) => D[y * cols + k]).sort((a, b) => a - b);
      if (ds[ds.length >> 1] < OK) continue;
      // 곧은가: 2차 곡선 맞춤에서 벗어난 정도
      const q = fitQuad(tr.map(([k, y]) => [(k - k0) / cols, y]));
      let e = 0; for (const [k, y] of tr) { const x = (k - k0) / cols; e += (q[0] + q[1] * x + q[2] * x * x - y) ** 2; }
      if (Math.sqrt(e / tr.length) > 2.5 * Math.max(1, w / 3000)) continue;
      // 더 연해진 끝부분: 줄의 연장선 위(±2px)에 옅은 골이 절반 넘게 이어지는 데까지 늘린다
      for (const dir of [1, -1]) {
        const base = tr.slice(dir > 0 ? -40 : 0, dir > 0 ? undefined : 40), f = fitLin(base), e0 = dir > 0 ? tr[tr.length - 1] : tr[0];
        const add = []; let hit = 0, tot = 0, good = 0, dy = 0;
        for (let k = e0[0] + dir; k >= 0 && k < cols; k += dir) {
          const y = Math.round(f[0] + f[1] * k + dy); if (y < off + 2 || y >= W - off - 2) break;
          let v = 1.2, b = -1; for (let d = -2; d <= 2; d++) { const u = D[(y + d) * cols + k]; if (u > v) { v = u; b = y + d; } }
          tot++; if (b >= 0) { hit++; dy += (b - y) * 0.15; add.push([k, b]); }
          if (hit / tot >= 0.6) good = add.length; else if (tot > 25) break;
        }
        add.length = good; if (dir > 0) tr.push(...add); else tr.unshift(...add.reverse());
      }
      const pts = tr.map(([k, y]) => [k * step + (win >> 1), y]);
      // 창 절반만큼 잘린 양 끝을 이어 붙인다(그 자리에 실제로 어두운 점이 있을 때만 칠해진다)
      const [p0, p1] = [pts[0], pts[pts.length - 1]], slope = (p1[1] - p0[1]) / Math.max(1, p1[0] - p0[0]);
      pts.unshift([Math.max(0, p0[0] - (win >> 1)), p0[1] - slope * Math.min(p0[0], win >> 1)]);
      pts.push([Math.min(L, p1[0] + (win >> 1)), p1[1] + slope * (win >> 1)]);
      lines.push({ pts });
    }
    // 점의 어두운 정도: 줄 전체와 자리마다(연한 끝부분도 같은 진하기로 보이게)
    const T = Math.max(1, Math.round(w / 1000)), p35 = (u) => { u.sort((p, q) => p - q); return u[Math.floor(u.length * 0.35)] ?? 255; };
    const shade = (l) => {
      const a0 = Math.max(0, l.pts[0][0]), a1 = Math.min(L, l.pts[l.pts.length - 1][0]), m = new Uint8Array(L).fill(255);
      for (let x = a0; x < a1; x++) { const y = Math.round(lerpAt(l.pts, x)); for (let d = -T; d <= T; d++) if (y + d >= 0 && y + d < W) m[x] = Math.min(m[x], n[at(x, y + d)]); }
      l.seg = l.pts.map(([a]) => p35(Array.from(m.subarray(Math.max(a0, a - (win >> 1)), Math.min(a1, a + (win >> 1))))));
      l.dark = l.dark ?? p35(Array.from(m.subarray(a0, a1)));
    };
    lines.forEach(shade); // 늘리기 전의 진하기로 '연한 인쇄 줄'인지 가른다(진한 줄·글씨 줄은 늘리지 않는다)
    // 글씨에 가려 짧게 잡힌 줄: 나란한 이웃 줄(온전한 것)의 시작·끝까지 그 모양을 따라 늘린다. 점이 없는 자리는 칠해지지 않는다
    const span = (l) => [l.pts[0][0], l.pts[l.pts.length - 1][0]], mid = (a) => a.sort((p, q) => p - q)[a.length >> 1];
    if (lines.length >= 4) {
      const A0 = mid(lines.map((l) => span(l)[0])), A1 = mid(lines.map((l) => span(l)[1]));
      const full = lines.filter((l) => span(l)[0] <= A0 + step * 2 && span(l)[1] >= A1 - step * 2);
      const rowMean = (a, c) => { let t = 0, m = 0; for (let x = Math.max(0, a - (win >> 1)); x < Math.min(L, a + (win >> 1)); x++) { t += Math.max(150, n[at(x, c)]); m++; } return t / m; };
      for (const l of lines) for (const dir of [-1, 1]) {
        if (l.dark < 130) continue;
        const end = dir < 0 ? l.pts[0] : l.pts[l.pts.length - 1], goal = dir < 0 ? A0 : A1;
        if ((goal - end[0]) * dir <= step * 2 || !full.length) continue;
        const ref = full.reduce((b, f) => (Math.abs(lerpAt(f.pts, end[0]) - end[1]) < Math.abs(lerpAt(b.pts, end[0]) - end[1]) ? f : b));
        let dy = end[1] - lerpAt(ref.pts, end[0]);
        for (let a = end[0] + dir * step; (goal - a) * dir >= 0; a += dir * step) {
          const y = Math.round(lerpAt(ref.pts, a) + dy); if (y < 6 || y > W - 7) break;
          let b = 0, bv = rowMean(a, y) - 0.6; for (let d = -3; d <= 3; d++) { const v = rowMean(a, y + d); if (v < bv) { bv = v; b = d; } }
          dy += Math.sign(b) * Math.min(1, Math.abs(b)) * 0.5; // 한 번에 조금씩만 따라간다(위에 붙은 글씨에 끌려가지 않게)
          const p = [a, lerpAt(ref.pts, a) + dy]; if (dir < 0) l.pts.unshift(p); else l.pts.push(p);
        }
      }
    }
    // 글씨에 끌려가 휜 자리 바로잡기: 줄마다 2차 곡선(튀는 점은 빼고) + 모든 줄에 공통인 휨(종이가 덜 펴진 모양)
    if (lines.length >= 4) {
      const fits = lines.map((l) => { let p = l.pts.map(([a, y]) => [a / L, y]), q = fitQuad(p); for (const lim of [3, 2]) { const o = p.filter(([x, y]) => Math.abs(q[0] + q[1] * x + q[2] * x * x - y) < lim * Math.max(1, w / 3000)); if (o.length > p.length * 0.5) q = fitQuad(o); } return q; });
      const val = (q, a) => { const x = a / L; return q[0] + q[1] * x + q[2] * x * x; }, common = [];
      for (let a = 0; a <= L; a += step * 2) { const u = lines.map((l, i) => (a >= l.pts[0][0] && a <= l.pts[l.pts.length - 1][0] ? lerpAt(l.pts, a) - val(fits[i], a) : null)).filter((v) => v !== null); common.push([a, u.length > 2 ? mid(u) : 0]); }
      lines.forEach((l, i) => { if (l.dark >= 130) l.pts = l.pts.map(([a]) => [a, val(fits[i], a) + lerpAt(common, a)]); });
      // 자리마다 연한 줄 전부를 함께 견주어 남은 어긋남(±4px)을 맞춘다. 글씨는 몇 줄에만 있으므로 중앙값에 영향을 주지 못한다
      const faint = lines.filter((l) => l.dark >= 130), hs = step * 2;
      if (faint.length > 3) {
        const fix = [];
        for (let a = hs; a < L - hs; a += step) {
          const vote = [];
          for (const l of faint) {
            if (a < l.pts[0][0] || a > l.pts[l.pts.length - 1][0]) continue;
            const y = Math.round(lerpAt(l.pts, a)); if (y < 8 || y > W - 9) continue;
            let b = 0, bv = 1e9, wv = 0; for (let d = -5; d <= 5; d++) { let t = 0; for (let x = a - hs; x < a + hs; x++) t += Math.max(150, n[at(x, y + d)]); if (t < bv) { bv = t; b = d; } if (t > wv) wv = t; }
            if (wv - bv > hs * 2 * 6) vote.push(b);
          }
          if (vote.length > 3) fix.push([a, mid(vote)]);
        }
        const sm = fix.map(([a], i) => [a, mid(fix.slice(Math.max(0, i - 2), i + 3).map((v) => v[1]))]);
        if (sm.length > 2) for (const l of faint) l.pts = l.pts.map(([a, y]) => [a, y + (a <= sm[0][0] ? sm[0][1] : lerpAt(sm, a))]);
      }
    }
    lines.forEach(shade);
    return lines;
  }
  /** 점들 [k, y] 에 y = a + bk 최소제곱 맞춤 */
  function fitLin(p) { let sx = 0, sy = 0, xx = 0, xy = 0; for (const [x, y] of p) { sx += x; sy += y; xx += x * x; xy += x * y; } const m = p.length, b = (m * xy - sx * sy) / ((m * xx - sx * sx) || 1); return [(sy - b * sx) / m, b]; }
  const lerpAt = (pts, a) => { for (let k = 0; k + 1 < pts.length; k++) if (a <= pts[k + 1][0]) { const [a0, y0] = pts[k], [a1, y1] = pts[k + 1]; return y0 + (y1 - y0) * (a - a0) / ((a1 - a0) || 1); } return pts[pts.length - 1][1]; };
  /** 점들 [x, y] 에 y = a + bx + cx² 최소제곱 맞춤 */
  function fitQuad(p) {
    const S = [0, 0, 0, 0, 0], T = [0, 0, 0];
    for (const [x, y] of p) { let v = 1; for (let i = 0; i < 5; i++) { S[i] += v; if (i < 3) T[i] += v * y; v *= x; } }
    const M = [[S[0], S[1], S[2], T[0]], [S[1], S[2], S[3], T[1]], [S[2], S[3], S[4], T[2]]];
    for (let i = 0; i < 3; i++) { M[i][i] += 1e-9; for (let r = 0; r < 3; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c < 4; c++) M[r][c] -= f * M[i][c]; } }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
  }

  /**
   * 종이의 색기 지도(칸마다 R·G·B ÷ 밝기). 글씨를 뺀 종이 화소만 쓰고, 종이의 보통 색에서 크게 벗어난 화소
   * (형광펜·도장·색 그림)는 빼서 그 색이 지워지지 않게 한다. 반환: [R, G, B] 비율 지도 셋
   */
  function paperTint(rgba, w, h, bg, f, bw, bh, R) {
    const cr = new Float32Array(bw * bh), cg = new Float32Array(bw * bh), cb = new Float32Array(bw * bh), cn = new Float32Array(bw * bh);
    const hist = [new Float64Array(64), new Float64Array(64)]; // R/L, B/L 분포로 종이의 보통 색을 정한다
    const bin = (v) => Math.max(0, Math.min(63, Math.floor((v - 0.6) / 0.0125)));
    const each = (fn) => {
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const j = y * bw + x, b = bg[j];
        for (let yy = y * f; yy < Math.min(h, y * f + f); yy += 2) for (let xx = x * f; xx < Math.min(w, x * f + f); xx += 2) {
          const i = (yy * w + xx) * 4, v = lum(rgba, i);
          if (v > b * 0.85 && v > 20) fn(j, i, v);
        }
      }
    };
    each((j, i, v) => { hist[0][bin(rgba[i] / v)]++; hist[1][bin(rgba[i + 2] / v)]++; });
    const med = (H) => { let t = 0; for (const v of H) t += v; let a = 0; for (let k = 0; k < 64; k++) { a += H[k]; if (a >= t / 2) return 0.6 + (k + 0.5) * 0.0125; } return 1; };
    const mr = med(hist[0]), mb = med(hist[1]);
    each((j, i, v) => {
      const pr = rgba[i] / v, pb = rgba[i + 2] / v;
      if (Math.abs(pr - mr) > 0.07 || Math.abs(pb - mb) > 0.1) return;
      cr[j] += pr; cg[j] += rgba[i + 1] / v; cb[j] += pb; cn[j]++;
    });
    const W1 = bw + 1, sum = (a) => {
      const I = new Float64Array(W1 * (bh + 1));
      for (let y = 0; y < bh; y++) { let q = 0; for (let x = 0; x < bw; x++) { q += a[y * bw + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + q; } }
      return I;
    };
    const In = sum(cn), mg = Math.max(0.5, (1 - 0.299 * mr - 0.114 * mb) / 0.587);
    return [[cr, mr], [cg, mg], [cb, mb]].map(([a, m]) => {
      const I = sum(a), o = new Float32Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(bw, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(bh, y + R + 1);
        const B = (J) => J[y1 * W1 + x1] - J[y0 * W1 + x1] - J[y1 * W1 + x0] + J[y0 * W1 + x0], n = B(In);
        o[y * bw + x] = (B(I) + m * 20) / (n + 20); // 종이 화소가 거의 없는 자리는 보통 색으로
      }
      return o;
    });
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
  function longLines(m, w, h, minFrac, gap = 0) {
    const L = Math.max(20, Math.round(w * 0.08));
    const dil = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      dil[i] = m[i] | (y > 0 ? m[i - w] : 0) | (y < h - 1 ? m[i + w] : 0);
    }
    if (gap) for (let y = 0; y < h; y++) { // 점선: gap px 이하의 틈을 메워 이어진 선으로 본다
      let last = -1e9;
      for (let x = 0; x < w; x++) if (dil[y * w + x]) { if (x - last > 1 && x - last <= gap + 1) dil.fill(1, y * w + last + 1, y * w + x); last = x; }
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
    const gap = Math.max(3, Math.round(Math.max(w, h) * 0.004)); // 인쇄 점선의 틈
    const hl = longLines(m, w, h, 0.25, gap);
    const mt = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mt[x * h + y] = m[y * w + x];
    const vl = longLines(mt, h, w, 0.25, gap).map((l) => l.map((p) => ({ x: p.y, y: p.x })));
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

  /**
   * 카메라 워터마크 찾기(갤럭시 '기종·날짜·시간'처럼 사진 아래쪽에 찍히는 흰 글씨).
   * 근거: 인쇄된 흰 글씨(검은 바탕의 흰 글자 등)는 종이가 비치는 것이라 종이보다 밝을 수 없지만, 카메라가 덧씌운 글씨는
   * 화면 흰색(무채색, 255 가까이)이라 둘레 종이보다 훨씬 밝다(시험 사진: 종이 밝기 116~163, 워터마크 글씨 250 이상·채도 0.5).
   * 사진 아래 40% 안에서 둘레(국소 평균)보다 30 이상 밝고(200 이상) 무채색(채도 35 이하)인 글자 크기 덩어리가
   * 가로로 4개 이상 늘어선 줄이 있고, 위아래로 붙은 줄까지 합쳐 6개 이상이며, 둘레 종이(바깥 고리의 75백분위와
   * 글자 높이 5배 둘레의 90백분위 중 큰 값)보다 평균 30 이상 밝을 때만 워터마크로 본다.
   * 반환: null 또는 { x0, y0, x1, y1(지울 상자, 원본 좌표), mask(Uint8Array (x1-x0)*(y1-y0), 1=지울 화소),
   *        core(같은 크기, 1=글자와 진한 그림자 테두리 — 어두워도 지움), n(덩어리 수), glyphH }
   */
  function findCameraMark(rgba, w, h) {
    return markByShape(rgba, w, h) || markByLight(rgba, w, h); // 모양이 자리를 더 정확히 잡는다
  }

  // 갤럭시 워터마크 첫 낱말 'Galaxy' 의 글자 꼴(78×28, 0~9 = 글자가 덮는 정도). 사진 짧은 변이 1659화소일 때 157×56화소
  const GALAXY = ('000000145530000000000000000000000454000000000000000000000000000000000000000000'
      + '000028999998510000000000000000001897000000000000000000000000000000000000000000'
      + '000599999999982000000000000000001897000000000000000000000000000000000000000000'
      + '005999744458998200000000000000001897000000000000000000000000000000000000000000'
      + '039994000001699700000000000000001897000000000000000000000000000000000000000000'
      + '079950000000175000000014542000001897000000255300000010000000001001000000000110'
      + '299800000000000000001699999710001897000038999994000188930001798218881000004993'
      + '499500000000000000028999899981001897000599988989400039970005995007994000008981'
      + '599400000122222210028951027995001897000597301389910005995029970003996000039950'
      + '599400001899999980001400002997001897000021000059920001899369920001899100069920'
      + '599400001999999980000001001897001897000000101039940000299999400000499500189700'
      + '599500000444448980001589999997001897000037899999950000059997000000199810499400'
      + '399800000000029970017999889997001897000499899999950000059997000000069920798000'
      + '089930000000079940069830001897001897002996101039950000289999400000039951995000'
      + '049981000000499810199700002997001897005992000069950000798489920000007987992000'
      + '007998410027999300199800007997001897005993000399950005995049970000004999960000'
      + '002899988899995000079974589997001897002988547999950029970006994000001898930000'
      + '000169999999830000029999984797001897000699999639950179930002998100000599910000'
      + '000002558753000000001476410353000453000036863015520145300000355300000499500000'
      + '000000000000000000000000000000000000000000000000000000000000000000000799200000'
      + '000000000000000000000000000000000000000000000000000000000000000000002897000000'
      + '000000000000000000000000000000000000000000000000000000000000000002547993000000'
      + '000000000000000000000000000000000000000000000000000000000000000004999960000000'
      + '000000000000000000000000000000000000000000000000000000000000000003989610000000'
      + '000000000000000000000000000000000000000000000000000000000000000000110000000000'
      + '000000000000000000000000000000000000000000000000000000000000000000000000000000'
      + '000000000000000000000000000000000000000000000000000000000000000000000000000000'
      + '000000000000000000000000000000000000000000000000000000000000000000000000000000').split('').map(Number);
  const GW = 78, GH = 28;

  /**
   * 밝은 종이에 찍힌 워터마크: 종이와 글씨의 밝기 차이가 작아 markByLight 로는 못 찾는다(실제 사진에서 확인). 기준을 낮추면
   * 문서 글씨 사이의 종이를 워터마크로 잘못 보므로(시험에서 확인), 밝기 대신 'Galaxy' 글자 꼴과의 상관(정규화 상호상관)으로 찾는다.
   */
  function markByShape(rgba, w, h) {
    const base = Math.min(w, h), yTop = Math.floor(h * 0.6);
    // 짧은 변 S 화소로 줄인 아래쪽 띠의 밝기 → 둘레 평균과의 차(먹 글씨가 상관을 좌우하지 않게 자른다)
    const band = (S) => {
      const k = Math.min(1, S / base), bw = Math.round(w * k), y0 = Math.floor(yTop * k), bh = Math.round(h * k) - y0;
      const v = new Float32Array(bw * bh), n = new Uint16Array(bw * bh);
      for (let y = yTop; y < h; y++) {
        const ty = Math.min(bh - 1, Math.max(0, Math.floor(y * k) - y0));
        for (let x = 0; x < w; x++) { const t = ty * bw + Math.min(bw - 1, Math.floor(x * k)); v[t] += lum(rgba, (y * w + x) * 4); n[t]++; }
      }
      for (let t = 0; t < v.length; t++) if (n[t]) v[t] /= n[t];
      const W1 = bw + 1, I = new Float64Array(W1 * (bh + 1)), R = Math.max(3, Math.round(S * 0.02));
      for (let y = 0; y < bh; y++) { let a = 0; for (let x = 0; x < bw; x++) { a += v[y * bw + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + a; } }
      const d = new Float32Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(bw, x + R + 1), a = Math.max(0, y - R), b = Math.min(bh, y + R + 1);
        const m = (I[b * W1 + x1] - I[a * W1 + x1] - I[b * W1 + x0] + I[a * W1 + x0]) / ((x1 - x0) * (b - a));
        d[y * bw + x] = Math.max(-15, Math.min(40, v[y * bw + x] - m));
      }
      return { d, bw, bh, k, y0 };
    };
    const tpl = (tw) => {
      const th = Math.max(6, Math.round((tw * GH) / GW)), t = new Float32Array(tw * th), c = new Float32Array(tw * th);
      const sx = tw / GW, sy = th / GH, q = 3; // 칸을 3×3 으로 나눠 면적 평균
      for (let y = 0; y < GH * q; y++) for (let x = 0; x < GW * q; x++) {
        const o = Math.min(th - 1, Math.floor(((y + 0.5) / q) * sy)) * tw + Math.min(tw - 1, Math.floor(((x + 0.5) / q) * sx));
        t[o] += GALAXY[Math.floor(y / q) * GW + Math.floor(x / q)]; c[o]++;
      }
      let m = 0; for (let i = 0; i < t.length; i++) { t[i] = c[i] ? t[i] / c[i] : 0; m += t[i]; }
      m /= t.length; let e = 0; for (let i = 0; i < t.length; i++) { t[i] -= m; e += t[i] * t[i]; }
      return { t, tw, th, e };
    };
    const ncc = (B, T, x, y, st) => {
      let s = 0, ss = 0, st2 = 0, tt = 0, tm = 0, n = 0;
      for (let j = 0; j < T.th; j += st) for (let i = (j / st) % 2 && st > 1 ? 1 : 0; i < T.tw; i += st) {
        const a = B.d[(y + j) * B.bw + x + i], b = T.t[j * T.tw + i];
        s += a; ss += a * a; st2 += a * b; tt += b * b; tm += b; n++;
      }
      const va = ss - (s * s) / n, vb = tt - (tm * tm) / n;
      return va < n * 0.5 ? 0 : (st2 - (s * tm) / n) / Math.sqrt(va * vb);
    };
    const unit = 157 / 1659, B = band(480);
    let top = [];
    for (const f of [0.75, 0.87, 1, 1.15, 1.32, 1.5]) {
      const T = tpl(Math.round(unit * 480 * f));
      for (let y = 0; y + T.th <= B.bh; y++) for (let x = 0; x + T.tw <= B.bw; x++) {
        if (ncc(B, T, x, y, 3) < 0.35) continue;
        const r = ncc(B, T, x, y, 1);
        if (r > 0.45) top.push({ r, f, x: x / B.bw, y });
      }
    }
    if (!top.length) return null;
    top = top.sort((p, q) => q.r - p.r).slice(0, 12);
    // 두 배 해상도에서 자리와 크기를 다시 맞춘다
    const F = band(960), g = F.k / B.k;
    let best = null;
    for (const c of top) for (const z of [0.92, 0.96, 1, 1.04, 1.08]) {
      const T = tpl(Math.round(unit * 480 * c.f * g * z)), cx = Math.round(c.x * F.bw), cy = Math.round((c.y + B.y0) * g - F.y0);
      for (let y = Math.max(0, cy - 3); y <= Math.min(F.bh - T.th, cy + 3); y++) for (let x = Math.max(0, cx - 3); x <= Math.min(F.bw - T.tw, cx + 3); x++) {
        const r = ncc(F, T, x, y, 1);
        if (!best || r > best.r) best = { r, x, y, tw: T.tw, th: T.th };
      }
    }
    if (!best || best.r < 0.6) return null;
    // 글씨가 차지하는 범위: 맞은 자리의 글자 밝기 절반을 기준으로 오른쪽(기종 이름)과 아랫줄(날짜·시간)까지 넓힌다
    const { d, bw, bh, k, y0 } = F, { x: gx, y: gy, tw, th } = best;
    let gs = 0, gn = 0;
    const T = tpl(tw);
    for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) if (T.t[j * tw + i] > 0) { const v = d[(gy + j) * bw + gx + i]; if (v > 0) { gs += v; gn++; } }
    const thr = Math.max(1.5, (gs / Math.max(1, gn)) * 0.5);
    const extent = (ya, yb) => { // 줄 ya~yb 에서 왼쪽 끝부터 끊기지 않고 이어지는 밝은 열
      let last = gx - 1, n = 0;
      for (let x = Math.max(0, gx - 2); x < bw && x - last <= 0.55 * th; x++) {
        let c = 0; for (let y = ya; y < yb; y++) if (d[y * bw + x] > thr) c++;
        if (c >= 2) { last = x; n++; }
      }
      return { x1: last + 1, n };
    };
    const rows = [{ ya: gy, yb: Math.min(bh, gy + th), x1: Math.max(gx + tw, extent(gy, Math.min(bh, gy + th)).x1) }];
    const y2 = Math.round(gy + 1.15 * th), y2b = Math.min(bh, Math.round(gy + 2.3 * th));
    if (y2 < y2b - 3) { const e = extent(y2, y2b); if (e.n >= 0.6 * tw) rows.push({ ya: y2, yb: y2b, x1: e.x1 }); }
    const cap = Math.round((0.62 * th) / k), pad = Math.max(3, Math.round(0.45 * cap)), cr = Math.max(3, Math.round(0.2 * cap));
    const X0 = Math.max(0, Math.floor(gx / k) - pad), X1 = Math.min(w, Math.ceil(Math.max(...rows.map((q) => q.x1)) / k) + pad);
    const Y0 = Math.max(0, Math.floor((gy + y0) / k) - pad), Y1 = Math.min(h, Math.ceil((rows[rows.length - 1].yb + y0) / k) + pad);
    const mw = X1 - X0, mh = Y1 - Y0, mask = new Uint8Array(mw * mh), core = new Uint8Array(mw * mh);
    for (const q of rows) {
      for (let y = q.ya; y < q.yb; y++) for (let x = Math.max(0, gx - 2); x < q.x1; x++) if (d[y * bw + x] > thr) {
        for (const [m, e] of [[mask, pad], [core, cr]]) {
          const a0 = Math.max(X0, Math.floor(x / k) - e), a1 = Math.min(X1, Math.ceil((x + 1) / k) + e), b0 = Math.max(Y0, Math.floor((y + y0) / k) - e), b1 = Math.min(Y1, Math.ceil((y + 1 + y0) / k) + e);
          for (let yy = b0; yy < b1; yy++) m.fill(1, (yy - Y0) * mw + a0 - X0, (yy - Y0) * mw + a1 - X0);
        }
      }
    }
    return { x0: X0, y0: Y0, x1: X1, y1: Y1, mask, core, n: rows.length, glyphH: cap, r: best.r };
  }

  function markByLight(rgba, w, h) {
    const k = Math.min(1, 1200 / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
    const yStart = Math.floor(h * 0.6), ys0 = Math.min(sh - 1, Math.floor(yStart * k)), bh = sh - ys0;
    const Y = new Float32Array(sw * bh), C = new Float32Array(sw * bh), N = new Uint32Array(sw * bh);
    for (let y = yStart; y < h; y++) {
      const ty = Math.min(sh - 1, Math.floor(y * k)) - ys0, row = y * w;
      if (ty < 0) continue;
      for (let x = 0; x < w; x++) {
        const i = (row + x) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        const t = ty * sw + Math.min(sw - 1, Math.floor(x * k));
        Y[t] += 0.299 * r + 0.587 * g + 0.114 * b;
        C[t] += Math.max(r, g, b) - Math.min(r, g, b);
        N[t]++;
      }
    }
    for (let t = 0; t < Y.length; t++) if (N[t]) { Y[t] /= N[t]; C[t] /= N[t]; }
    // 국소 평균 밝기(적분 영상)
    const R = Math.max(4, Math.round(0.02 * Math.max(sw, sh))), W1 = sw + 1;
    const I = new Float64Array(W1 * (bh + 1));
    for (let y = 0; y < bh; y++) { let a = 0; for (let x = 0; x < sw; x++) { a += Y[y * sw + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + a; } }
    const mean = (x0, y0, x1, y1) => { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(sw, x1); y1 = Math.min(bh, y1); return (I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0]) / Math.max(1, (x1 - x0) * (y1 - y0)); };
    const cand = new Uint8Array(sw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < sw; x++) {
      const t = y * sw + x;
      if (Y[t] >= 200 && C[t] <= 35 && Y[t] - mean(x - R, y - R, x + R + 1, y + R + 1) >= 30) cand[t] = 1;
    }
    // 덩어리(8방향 연결)
    const seen = new Uint8Array(sw * bh), comps = [], st = [];
    const minH = Math.max(3, 0.006 * sh), maxH = 0.06 * sh;
    for (let s0 = 0; s0 < cand.length; s0++) {
      if (!cand[s0] || seen[s0]) continue;
      let x0 = sw, y0 = bh, x1 = -1, y1 = -1, a = 0;
      st.push(s0); seen[s0] = 1;
      while (st.length) {
        const t = st.pop(), x = t % sw, y = (t - x) / sw;
        a++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= sw || yy >= bh) continue;
          const u = yy * sw + xx;
          if (cand[u] && !seen[u]) { seen[u] = 1; st.push(u); }
        }
      }
      const hh = y1 - y0 + 1, ww = x1 - x0 + 1;
      if (hh >= minH && hh <= maxH && ww <= 3 * hh + 2 && a >= 4) comps.push({ x0, y0, x1, y1, h: hh, cy: (y0 + y1) / 2 });
    }
    // 줄로 묶기
    comps.sort((p, q) => p.x0 - q.x0);
    const lines = [];
    for (const c of comps) {
      const L = lines.find((l) => Math.abs(c.cy - l.cy) <= 0.5 * Math.max(c.h, l.h) && c.x0 - l.x1 <= 1.5 * l.h && c.x0 - l.x1 >= -l.h);
      if (L) { L.n++; L.x1 = Math.max(L.x1, c.x1); L.y0 = Math.min(L.y0, c.y0); L.y1 = Math.max(L.y1, c.y1); L.hs.push(c.h); L.h = Math.max(L.h, c.h); }
      else lines.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, cy: c.cy, h: c.h, n: 1, hs: [c.h] });
    }
    const good = lines.filter((l) => l.n >= 4).sort((p, q) => p.y0 - q.y0);
    // 위아래로 붙은 줄을 한 덩이로
    const blocks = [];
    for (const l of good) {
      const b = blocks.find((q) => l.y0 - q.y1 <= 1.2 * l.h && l.y0 >= q.y0 && (Math.min(q.x1, l.x1) > Math.max(q.x0, l.x0) || Math.abs(q.x0 - l.x0) <= 4 * l.h));
      if (b) { b.n += l.n; b.x0 = Math.min(b.x0, l.x0); b.x1 = Math.max(b.x1, l.x1); b.y1 = Math.max(b.y1, l.y1); b.hs.push(...l.hs); }
      else blocks.push({ x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1, n: l.n, hs: l.hs.slice() });
    }
    let best = null;
    for (const b of blocks) {
      if (b.n < 6) continue;
      const H = b.hs.slice().sort((p, q) => p - q)[b.hs.length >> 1];
      // 둘레 종이 밝기(바깥 고리, 글씨 후보 화소 제외)의 75백분위와 글씨 평균 비교
      const ox0 = Math.max(0, Math.round(b.x0 - 1.5 * H)), ox1 = Math.min(sw, Math.round(b.x1 + 1.5 * H) + 1);
      const oy0 = Math.max(0, Math.round(b.y0 - 1.5 * H)), oy1 = Math.min(bh, Math.round(b.y1 + 1.5 * H) + 1);
      const ring = [];
      let ts = 0, tn = 0;
      for (let y = oy0; y < oy1; y++) for (let x = ox0; x < ox1; x++) {
        const t = y * sw + x, inner = x >= b.x0 - 0.4 * H && x <= b.x1 + 0.4 * H && y >= b.y0 - 0.4 * H && y <= b.y1 + 0.4 * H;
        if (cand[t]) { if (inner) { ts += Y[t]; tn++; } }
        else if (!inner) ring.push(Y[t]);
      }
      if (!ring.length || !tn) continue;
      ring.sort((p, q) => p - q);
      // 더 넓은 둘레(글자 높이 5배)의 90백분위도 본다: 검은 바탕 흰 글씨 표지는 가까운 고리가 검은 바탕이라 종이 밝기를 못 잰다
      // (시험: 목차 쪽을 뒤집어 'PART 03' 표지를 아래로 두면 가까운 고리만으로는 워터마크로 잘못 봄)
      const wide = [];
      const wx0 = Math.max(0, Math.round(b.x0 - 5 * H)), wx1 = Math.min(sw, Math.round(b.x1 + 5 * H) + 1);
      const wy0 = Math.max(0, Math.round(b.y0 - 5 * H)), wy1 = Math.min(bh, Math.round(b.y1 + 5 * H) + 1);
      for (let y = wy0; y < wy1; y += 2) for (let x = wx0; x < wx1; x += 2) if (!cand[y * sw + x]) wide.push(Y[y * sw + x]);
      wide.sort((p, q) => p - q);
      const P = Math.max(ring[Math.floor(ring.length * 0.75)], wide.length ? wide[Math.floor(wide.length * 0.9)] : 0), T = ts / tn;
      if (T - P < 30) continue;
      if (!best || b.n > best.b.n) best = { b, H, P };
    }
    if (!best) return null;
    // 원본 해상도 마스크: 상자 안에서 밝은 무채색 화소(종이보다 20 이상 밝고 200 이상)를 글자 높이의 45%만큼 넓힌다
    // (글씨 가장자리의 번진 화소와 그림자 — 시험 사진(글자 높이 35화소)에서 그림자는 진한 테두리 2~3화소 바깥으로
    // 종이보다 8쯤 어두운 옅은 그림자가 15화소 안팎까지 퍼져, 18%만 넓히면 글자 꼴의 얼룩이 남았다)
    const { b, H, P } = best, Hf = H / k, r = Math.max(2, Math.round(0.45 * Hf));
    const X0 = Math.max(0, Math.floor((b.x0 - 0.6 * H) / k) - r), X1 = Math.min(w, Math.ceil((b.x1 + 1 + 0.6 * H) / k) + r);
    const Y0 = Math.max(0, Math.floor((b.y0 + ys0 - 0.6 * H) / k) - r), Y1 = Math.min(h, Math.ceil((b.y1 + ys0 + 1 + 0.6 * H) / k) + r);
    const mw = X1 - X0, mh = Y1 - Y0, thr = Math.max(200, P + 20);
    let m = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
      const i = ((Y0 + y) * w + X0 + x) * 4, rr = rgba[i], g = rgba[i + 1], bb = rgba[i + 2];
      if (0.299 * rr + 0.587 * g + 0.114 * bb >= thr && Math.max(rr, g, bb) - Math.min(rr, g, bb) <= 40) m[y * mw + x] = 1;
    }
    // 넓히기(가로·세로 따로 — 정사각 넓히기)
    const dilate = (src, rr) => {
      const tmp = new Uint8Array(mw * mh), out = new Uint8Array(mw * mh);
      for (let y = 0; y < mh; y++) { let last = -1e9; for (let x = 0; x < mw; x++) { if (src[y * mw + x]) last = x; if (x - last <= rr) tmp[y * mw + x] = 1; } last = 1e9; for (let x = mw - 1; x >= 0; x--) { if (src[y * mw + x]) last = x; if (last - x <= rr) tmp[y * mw + x] = 1; } }
      for (let x = 0; x < mw; x++) { let last = -1e9; for (let y = 0; y < mh; y++) { if (tmp[y * mw + x]) last = y; if (y - last <= rr) out[y * mw + x] = 1; } last = 1e9; for (let y = mh - 1; y >= 0; y--) { if (tmp[y * mw + x]) last = y; if (last - y <= rr) out[y * mw + x] = 1; } }
      return out;
    };
    // core: 글자와 바로 붙은 진한 그림자 테두리(시험 사진에서 바깥 2~3화소)까지 — 여기는 어두워도 무조건 지운다
    const core = dilate(m, Math.max(3, Math.round(0.2 * Hf)));
    m = dilate(m, r);
    return { x0: X0, y0: Y0, x1: X1, y1: Y1, mask: m, core, n: b.n, glyphH: Math.round(Hf) };
  }

  /** 상자(ex0,ey0,ew×eh) 안에서 ok(t) 인 화소만 써서 나머지 자리를 부드럽게 이은 색. 반환: [R,G,B] 배열 */
  function smoothFill(rgba, w, ex0, ey0, ew, eh, ok, dflt) {
    // 채울 색: 종이 화소만으로 반씩 줄인 그림을 쌓고(pull), 빈자리를 거친 그림에서 부드럽게 이어 내려온다(push).
    // 둘레 네모 평균으로 채우면 지운 자리가 넓을 때 계단 자국이 남았다(시험 사진)
    let lv = { w: ew, h: eh, c: [0, 1, 2].map(() => new Float32Array(ew * eh)), a: new Float32Array(ew * eh) };
    for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) {
      const t = y * ew + x; if (!ok(t)) continue;
      const i = ((ey0 + y) * w + ex0 + x) * 4; lv.a[t] = 1; for (let c = 0; c < 3; c++) lv.c[c][t] = rgba[i + c];
    }
    const pyr = [lv];
    while (lv.w > 1 || lv.h > 1) {
      const nw = (lv.w + 1) >> 1, nh = (lv.h + 1) >> 1, n = { w: nw, h: nh, c: [0, 1, 2].map(() => new Float32Array(nw * nh)), a: new Float32Array(nw * nh) };
      for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) { const t = y * lv.w + x, o = (y >> 1) * nw + (x >> 1), a = lv.a[t]; if (a) { n.a[o] += a; for (let c = 0; c < 3; c++) n.c[c][o] += lv.c[c][t] * a; } }
      for (let o = 0; o < n.a.length; o++) if (n.a[o]) { for (let c = 0; c < 3; c++) n.c[c][o] /= n.a[o]; n.a[o] = Math.min(1, n.a[o]); }
      pyr.push(n); lv = n;
    }
    if (!lv.a[0]) for (let c = 0; c < 3; c++) lv.c[c][0] = dflt[c];
    for (let l = pyr.length - 2; l >= 0; l--) {
      const f = pyr[l], g = pyr[l + 1];
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        const t = y * f.w + x, a = f.a[t]; if (a >= 1) continue;
        const u = Math.max(0, Math.min(g.w - 1, (x - 0.5) / 2)), v = Math.max(0, Math.min(g.h - 1, (y - 0.5) / 2));
        const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(g.w - 1, x0 + 1), y1 = Math.min(g.h - 1, y0 + 1), fx = u - x0, fy = v - y0;
        for (let c = 0; c < 3; c++) {
          const q = g.c[c], z = (q[y0 * g.w + x0] * (1 - fx) + q[y0 * g.w + x1] * fx) * (1 - fy) + (q[y1 * g.w + x0] * (1 - fx) + q[y1 * g.w + x1] * fx) * fy;
          f.c[c][t] = f.c[c][t] * a + z * (1 - a);
        }
      }
    }
    // 글자·진한 그림자 테두리(core)는 모두 지운다. 그 바깥(옅은 그림자 자리)의 뚜렷한 먹(종이보다 35 넘게 어두움 —
    // 표 선·글씨)은 문서 내용이라 그대로 둔다
    return pyr[0].c;
  }

  /**
   * 사용자가 네모로 지정한 자리 지우기. box {x0,y0,x1,y1}(화소). keepInk 면 검은 글씨(종이 밝기의 45%보다 어둡고 색이 옅은
   * 화소와 그 가장자리 2화소)는 남기고 나머지를 둘레 종이 색으로 채운다. 반환: 채운 화소 수
   */
  function eraseBox(rgba, w, h, box, keepInk) {
    const x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0)), x1 = Math.min(w, Math.ceil(box.x1)), y1 = Math.min(h, Math.ceil(box.y1));
    if (x1 - x0 < 2 || y1 - y0 < 2) return 0;
    const M = Math.max(12, Math.min(80, Math.round(Math.min(x1 - x0, y1 - y0) * 0.5)));
    const ex0 = Math.max(0, x0 - M), ey0 = Math.max(0, y0 - M), ex1 = Math.min(w, x1 + M), ey1 = Math.min(h, y1 + M), ew = ex1 - ex0, eh = ey1 - ey0;
    const L = new Float32Array(ew * eh), at = (t) => { const x = t % ew; return ((ey0 + (t - x) / ew) * w + ex0 + x) * 4; };
    for (let t = 0; t < L.length; t++) L[t] = lum(rgba, at(t));
    const inside = (t) => { const x = t % ew, y = (t - x) / ew; return x >= x0 - ex0 && x < x1 - ex0 && y >= y0 - ey0 && y < y1 - ey0; };
    // 둘레 종이 밝기: 네모 밖에서만 잰다. 밖이 없으면(쪽 전체 지정) 네모 안의 밝은 쪽을 종이로 본다
    const hist = (f) => { const c = new Uint32Array(256); let n = 0; for (let t = 0; t < L.length; t++) if (f(t)) { c[L[t] | 0]++; n++; } return (p) => { let a = 0; for (let v = 0; v < 256; v++) { a += c[v]; if (a > n * p) return v; } return 255; }; };
    const out = ew * eh - (x1 - x0) * (y1 - y0), useOut = out > 200;
    const P = hist(useOut ? (t) => !inside(t) : () => true)(useOut ? 0.75 : 0.9);
    const keep = new Uint8Array(ew * eh), bad = new Uint8Array(ew * eh);
    const grow = (out, t, r) => { const x = t % ew, y = (t - x) / ew; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < ew && yy < eh) out[yy * ew + xx] = 1; } };
    // 채울 색: 네모 밖의 종이 화소. 그늘진 사진은 자리마다 종이 밝기가 다르므로 칸(24화소)마다 그 칸의 밝은 쪽을 종이로 보고
    // 그보다 12 넘게 어두운 화소(먹)와 둘레 2화소를 뺀다(쪽 전체의 밝기 하나로 고르면 그늘 자리에 밝은 네모 자국이 남았다)
    const use = (t) => !useOut || !inside(t), B = 24;
    for (let by = 0; by < eh; by += B) for (let bx = 0; bx < ew; bx += B) {
      const v = [], ts = [];
      for (let y = by; y < Math.min(eh, by + B); y++) for (let x = bx; x < Math.min(ew, bx + B); x++) { const t = y * ew + x; if (use(t)) { v.push(L[t]); ts.push(t); } }
      if (!v.length) continue;
      v.sort((p, q) => p - q);
      const p = useOut ? v[Math.floor(v.length * 0.75)] : P;
      for (const t of ts) if (L[t] < p - 12) grow(bad, t, 2);
    }
    const pick = (t) => use(t) && !bad[t];
    const F = smoothFill(rgba, w, ex0, ey0, ew, eh, pick, [P, P, P]);
    if (keepInk) for (let t = 0; t < L.length; t++) if (inside(t)) {
      const i = at(t), p = 0.299 * F[0][t] + 0.587 * F[1][t] + 0.114 * F[2][t];
      if (L[t] < 0.45 * p && Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) <= 80) grow(keep, t, 2);
    }
    let n = 0;
    for (let t = 0; t < L.length; t++) if (inside(t) && !keep[t]) { const i = at(t); for (let c = 0; c < 3; c++) rgba[i + c] = F[c][t]; n++; }
    return n;
  }

  /**
   * findCameraMark 가 찾은 화소를 둘레 종이 색으로 채운다. 채울 색은 지우지 않는 둘레 화소 가운데 '종이' 화소만의 국소 평균이다
   * — 글씨·표 선 같은 먹 화소(그 자리 종이 밝기(작은 칸별 75백분위)보다 어두운 화소)를 섞으면 표 선이 번져
   * 줄무늬가 생겼다(시험 사진: 워터마크 위 표 아래 선). 반환: 채운 화소 수
   */
  function eraseMark(rgba, w, h, mk) {
    const G = Math.max(4, mk.glyphH), mw = mk.x1 - mk.x0;
    const ex0 = Math.max(0, mk.x0 - 4 * G), ey0 = Math.max(0, mk.y0 - 4 * G), ex1 = Math.min(w, mk.x1 + 4 * G), ey1 = Math.min(h, mk.y1 + 4 * G);
    const ew = ex1 - ex0, eh = ey1 - ey0;
    const isM = (X, Yy) => X >= mk.x0 && X < mk.x1 && Yy >= mk.y0 && Yy < mk.y1 && mk.mask[(Yy - mk.y0) * mw + (X - mk.x0)];
    const isC = (X, Yy) => X >= mk.x0 && X < mk.x1 && Yy >= mk.y0 && Yy < mk.y1 && mk.core && mk.core[(Yy - mk.y0) * mw + (X - mk.x0)];
    const lum = new Float32Array(ew * eh), msk = new Uint8Array(ew * eh);
    for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) {
      const i = ((ey0 + y) * w + ex0 + x) * 4;
      lum[y * ew + x] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      msk[y * ew + x] = isM(ex0 + x, ey0 + y) ? (isC(ex0 + x, ey0 + y) ? 2 : 1) : 0;
    }
    // 칸별 종이 밝기(지우지 않는 화소의 75백분위), 화소가 모자란 칸은 전체 값
    const B = Math.max(8, Math.round(G / 2)), nbx = Math.ceil(ew / B), nby = Math.ceil(eh / B);
    const paper = new Float32Array(nbx * nby), all = [];
    for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
      const v = [];
      for (let y = by * B; y < Math.min(eh, (by + 1) * B); y++) for (let x = bx * B; x < Math.min(ew, (bx + 1) * B); x++) if (!msk[y * ew + x]) v.push(lum[y * ew + x]);
      if (v.length >= 10) { v.sort((p, q) => p - q); paper[by * nbx + bx] = v[Math.floor(v.length * 0.75)]; all.push(paper[by * nbx + bx]); } else paper[by * nbx + bx] = -1;
    }
    all.sort((p, q) => p - q);
    const pAll = all.length ? all[all.length >> 1] : 255;
    for (let t = 0; t < paper.length; t++) if (paper[t] < 0) paper[t] = pAll;
    const pap = (t) => { const x = t % ew; return paper[Math.floor((t - x) / ew / B) * nbx + Math.floor(x / B)]; };
    // 먹 화소(종이보다 12 넘게 어두움)와 그 둘레 2화소는 채울 색에 넣지 않는다(표 선 가장자리가 섞여 흑백 보정에서 짧은 줄로 남았음)
    const ink = new Uint8Array(ew * eh);
    for (let t = 0; t < ink.length; t++) if (!msk[t] && lum[t] < pap(t) - 12) ink[t] = 1;
    const near = new Uint8Array(ew * eh);
    for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) if (ink[y * ew + x])
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < ew && yy < eh) near[yy * ew + xx] = 1; }
    const fill = smoothFill(rgba, w, ex0, ey0, ew, eh, (t) => !msk[t] && !near[t], [pAll, pAll, pAll]);
    let filled = 0;
    for (let t = 0; t < msk.length; t++) if (msk[t] === 2 || (msk[t] === 1 && lum[t] >= pap(t) - 35)) {
      const x = t % ew, i = ((ey0 + (t - x) / ew) * w + ex0 + x) * 4; filled++;
      for (let c = 0; c < 3; c++) rgba[i + c] = fill[c][t];
    }
    return filled;
  }

  return { turnPx, textAxis, ruleLines, eraseBox, exifF35, trueAspect, detectQuad, detectFrame, findPage, outSize, warp, flatten, polyArea, measureCurl, dispGrid, findCameraMark, eraseMark };
});
