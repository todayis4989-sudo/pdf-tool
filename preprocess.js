/* 글자 인식용 이미지 전처리 (브라우저·Node 공용). 결과 PDF 의 원본 이미지에는 쓰지 않는다.
 * 모두 회색조 Uint8Array(w*h) 를 받아 새 배열을 돌려준다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Preprocess = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** RGBA → 회색조 (ITU-R BT.601 가중치) */
  function toGray(rgba, w, h) {
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114 + 500) / 1000;
    return g;
  }

  /** 3×3 중간값 필터: 스캔의 점 잡음 제거 */
  function median3(g, w, h) {
    const out = new Uint8Array(w * h), v = new Uint8Array(9);
    for (let y = 0; y < h; y++) {
      const r0 = (y > 0 ? y - 1 : 0) * w, r1 = y * w, r2 = (y < h - 1 ? y + 1 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        const x0 = x > 0 ? x - 1 : 0, x2 = x < w - 1 ? x + 1 : w - 1;
        v[0] = g[r0 + x0]; v[1] = g[r0 + x]; v[2] = g[r0 + x2];
        v[3] = g[r1 + x0]; v[4] = g[r1 + x]; v[5] = g[r1 + x2];
        v[6] = g[r2 + x0]; v[7] = g[r2 + x]; v[8] = g[r2 + x2];
        v.sort();
        out[r1 + x] = v[4];
      }
    }
    return out;
  }

  /**
   * 조명 보정 이진화(Bradley 적응 임계값): 각 점을 주변 평균 밝기와 비교해 글자/배경을 나눈다.
   * 사진의 그림자·조명 차이로 한 가지 기준(전체 임계값)이 맞지 않을 때 유리하다.
   * win: 주변 창 크기(px), t: 주변 평균보다 t 비율 이상 어두우면 글자
   */
  function adaptive(g, w, h, win, t = 0.15) {
    const s = win || Math.max(15, Math.round(Math.min(w, h) / 24));
    const half = s >> 1;
    const W = w + 1;
    const I = new Float64Array(W * (h + 1)); // 적분 영상
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += g[y * w + x];
        I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row;
      }
    }
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - half), y1 = Math.min(h - 1, y + half);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - half), x1 = Math.min(w - 1, x + half);
        const n = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum = I[(y1 + 1) * W + x1 + 1] - I[y0 * W + x1 + 1] - I[(y1 + 1) * W + x0] + I[y0 * W + x0];
        out[y * w + x] = g[y * w + x] * n < sum * (1 - t) ? 0 : 255;
      }
    }
    return out;
  }

  /** 정수배 면적 평균 축소(회색조). 반환 { g, w, h, f } */
  function shrink(g, w, h, maxDim) {
    const f = Math.max(1, Math.ceil(Math.max(w, h) / maxDim));
    if (f === 1) return { g, w, h, f };
    const W = Math.floor(w / f), H = Math.floor(h / f), out = new Uint8Array(W * H), n = f * f;
    for (let Y = 0; Y < H; Y++)
      for (let X = 0; X < W; X++) {
        let s = 0;
        for (let y = Y * f; y < Y * f + f; y++) for (let x = X * f, r = y * w; x < X * f + f; x++) s += g[r + x];
        out[Y * W + X] = (s + (n >> 1)) / n;
      }
    return { g: out, w: W, h: H, f };
  }

  /**
   * 글줄 기울기 추정(투영 윤곽 방식). 글자 점들을 여러 각도로 투영해 줄과 줄 사이가 가장 또렷하게
   * 갈리는 각도를 찾는다. 반환 { deg, gain }
   *  - deg : 글줄이 오른쪽으로 갈수록 내려가면 +, 올라가면 − (화면 좌표, 도)
   *  - gain: 그 각도의 또렷함 ÷ 0° 의 또렷함 (1 에 가까우면 기울기가 없거나 판단 근거가 약함)
   */
  function estimateSkew(g, w, h, maxDeg = 10) {
    const s = shrink(g, w, h, 1200);
    const bin = adaptive(s.g, s.w, s.h);
    // 가장자리 2% 는 뺀다(종이 테두리·그림자 띠)
    const mx = Math.round(s.w * 0.02), my = Math.round(s.h * 0.02);
    let n = 0;
    for (let y = my; y < s.h - my; y++) for (let x = mx; x < s.w - mx; x++) if (!bin[y * s.w + x]) n++;
    if (n < 200) return { deg: 0, gain: 1 };
    const step = Math.max(1, Math.floor(n / 300000));
    const xs = new Float64Array(Math.ceil(n / step)), ys = new Float64Array(xs.length);
    let k = 0, c = 0;
    for (let y = my; y < s.h - my; y++)
      for (let x = mx; x < s.w - mx; x++)
        if (!bin[y * s.w + x] && c++ % step === 0) { xs[k] = x; ys[k] = y; k++; }
    const size = Math.ceil(s.w + s.h) + 4;
    const hist = new Float64Array(size);
    const score = (deg) => {
      const a = (deg * Math.PI) / 180, sn = Math.sin(a), cs = Math.cos(a);
      hist.fill(0);
      const off = s.w + 2;
      for (let i = 0; i < k; i++) hist[Math.round(ys[i] * cs - xs[i] * sn) + off]++;
      let e = 0;
      for (let i = 1; i < size; i++) { const d = hist[i] - hist[i - 1]; e += d * d; }
      return e;
    };
    let best = 0, bestS = score(0);
    const s0 = bestS;
    for (let d = -maxDeg; d <= maxDeg + 1e-9; d += 0.25) { const v = score(d); if (v > bestS) { bestS = v; best = d; } }
    const c0 = best;
    for (let d = c0 - 0.25; d <= c0 + 0.25 + 1e-9; d += 0.05) { const v = score(d); if (v > bestS) { bestS = v; best = d; } }
    return { deg: Math.round(best * 100) / 100, gain: s0 > 0 ? bestS / s0 : 1 };
  }

  return { toGray, median3, adaptive, shrink, estimateSkew };
});
