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

  /**
   * 점선 이음(목차의 ········ 등) 찾기. 이진 영상(0=글자, 255=바탕)에서 연결 요소를 구해,
   * 크기가 비슷한 작은 점이 같은 높이에 고른 간격으로 6개 이상 늘어선 것을 찾는다.
   *  - 점 크기: 0.12~1.4 mm(dpi 로 환산), 가로세로비 2 이하, 상자의 40% 이상 채움
   *  - 이웃 점: 중심 간격 = 점 크기의 1.2배 ~ 4 mm, 높이 차 ≤ 점 크기의 절반, 크기 비 0.5~2
   *  - 간격 고름: 이미 이은 점들의 간격 중앙값의 0.6~1.6배, 끝난 뒤 변동계수 ≤ 0.35
   * 반환: [{ x0, y0, x1, y1, n, cy, size, dots:[{x0,y0,x1,y1}] }]
   */
  /**
   * 연결 요소(8 방향) 찾기 — 줄마다 글자 구간(run)을 찾고 윗줄 구간과 이어 붙인다(합집합-찾기).
   * 돌려주는 값: 요소마다 상자(x0,y0,x1,y1)와 검은 화소 수(a). bin: 0 = 검정.
   */
  function components(bin, w, h) {
    let cap = 1 << 16, n = 0;
    let par = new Int32Array(cap), X0 = new Int32Array(cap), Y0 = new Int32Array(cap), X1 = new Int32Array(cap), Y1 = new Int32Array(cap), A = new Int32Array(cap);
    const grow = () => {
      cap *= 2;
      const g = (o) => { const t = new Int32Array(cap); t.set(o); return t; };
      par = g(par); X0 = g(X0); Y0 = g(Y0); X1 = g(X1); Y1 = g(Y1); A = g(A);
    };
    const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    const union = (a, b) => {
      a = find(a); b = find(b);
      if (a === b) return;
      par[b] = a;
      if (X0[b] < X0[a]) X0[a] = X0[b]; if (Y0[b] < Y0[a]) Y0[a] = Y0[b];
      if (X1[b] > X1[a]) X1[a] = X1[b]; if (Y1[b] > Y1[a]) Y1[a] = Y1[b];
      A[a] += A[b];
    };
    let prev = [];
    for (let y = 0; y < h; y++) {
      const cur = [], row = y * w;
      let j = 0;
      for (let x = 0; x < w;) {
        if (bin[row + x]) { x++; continue; }
        const s = x;
        while (x < w && !bin[row + x]) x++;
        const e = x - 1;
        if (n === cap) grow();
        par[n] = n; X0[n] = s; X1[n] = e; Y0[n] = y; Y1[n] = y; A[n] = e - s + 1;
        while (j < prev.length && prev[j][1] < s - 1) j++;
        for (let k = j; k < prev.length && prev[k][0] <= e + 1; k++) union(n, prev[k][2]);
        cur.push([s, e, n]);
        n++;
      }
      prev = cur;
    }
    // 1~2화소짜리 티끌은 뺀다(점선 점·글자 조각보다 작음. 잡음 많은 쪽에서 메모리를 아낀다)
    const out = [];
    for (let i = 0; i < n; i++) if (par[i] === i && X1[i] > X0[i] && Y1[i] > Y0[i]) out.push({ x0: X0[i], y0: Y0[i], x1: X1[i], y1: Y1[i], a: A[i] });
    return out;
  }

  /**
   * 글자 크기의 검은 덩어리만 고른다(빠진 글줄 찾기용). 글자 높이 0.5~12mm, 폭 25mm 이하,
   * 가늘고 긴 선(폭이 높이의 8배 넘음)과 표 테두리 같은 큰 덩어리는 뺀다.
   */
  function textBoxes(comps, dpi) {
    const mm = dpi / 25.4;
    const minH = 0.5 * mm, maxH = 12 * mm, maxW = 25 * mm;
    return comps.filter((c) => {
      const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
      return bh >= minH && bh <= maxH && bw <= maxW && bw <= 8 * bh;
    });
  }

  function findDotLeaders(bin, w, h, dpi, comps) {
    comps = comps || components(bin, w, h);
    // 2) 점 후보
    const mm = dpi / 25.4;
    const minD = Math.max(2, Math.round(0.12 * mm)), maxD = Math.max(minD + 2, Math.round(1.4 * mm)), maxGap = 4 * mm;
    const cand = [];
    for (const c of comps) {
      const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
      if (bw < minD || bh < minD || bw > maxD || bh > maxD) continue;
      if (Math.max(bw, bh) > 2 * Math.min(bw, bh) || c.a < 0.4 * bw * bh) continue;
      cand.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, cx: (c.x0 + c.x1) / 2, cy: (c.y0 + c.y1) / 2, s: (bw + bh) / 2, a: c.a, used: false });
    }
    cand.sort((a, b) => a.cx - b.cx);
    // 높이 띠별로 나눠 두고(띠 안은 x 순), 이웃 점은 위아래 띠까지 찾는다
    const B = maxD, bands = new Map();
    for (const c of cand) { const k = Math.floor(c.cy / B); if (!bands.has(k)) bands.set(k, []); bands.get(k).push(c); }
    const nextDot = (c, lo, hi) => {
      let best = null;
      const k = Math.floor(c.cy / B);
      for (const kk of [k - 1, k, k + 1]) {
        const arr = bands.get(kk); if (!arr) continue;
        let a = 0, b = arr.length;
        while (a < b) { const m = (a + b) >> 1; if (arr[m].cx < c.cx + lo) a = m + 1; else b = m; }
        for (let i = a; i < arr.length && arr[i].cx <= c.cx + hi; i++) {
          const d = arr[i];
          if (d.used || d.x0 <= c.x1 || Math.abs(d.cy - c.cy) > Math.max(1.5, 0.5 * c.s)) continue;
          if (d.s > 2 * c.s || d.s < 0.5 * c.s) continue;
          if (!best || d.cx < best.cx) best = d;
          break;
        }
      }
      return best;
    };
    // 3) 이어 붙이기
    const chains = [], shorts = [];
    for (const c of cand) {
      if (c.used) continue;
      const ch = [c], gaps = [];
      let cur = c;
      for (;;) {
        // 바로 오른쪽의 겹치지 않는 점부터 본다. 흐린 스캔에서는 점이 번져 간격이 점 크기의 1.3배쯤까지 좁아지므로
        // (200 DPI 잡음 시험에서 확인) 하한을 점 크기의 1.2배로 두면 점을 하나씩 건너뛰어 엮고, 그 결과 둘레 점 비율이 0.5로 떨어져 점선을 놓친다.
        let lo = 0.5 * cur.s, hi = maxGap;
        if (gaps.length >= 2) { const g = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1]; lo = Math.max(lo, 0.6 * g); hi = Math.min(hi, 1.6 * g); }
        const nx = nextDot(cur, lo, hi);
        if (!nx) break;
        gaps.push(nx.cx - cur.cx); ch.push(nx); cur = nx;
      }
      if (ch.length < 4) continue;
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
      if (sd / mean > 0.35) continue;
      // 점 크기가 고른가(글자 조각은 크기가 제각각)
      const sm = ch.reduce((a, d) => a + d.s, 0) / ch.length;
      const scv = Math.sqrt(ch.reduce((a, d) => a + (d.s - sm) ** 2, 0) / ch.length) / sm;
      // 점 둘레가 비었는가: 점선 구간 위아래로 점 크기의 1.5배까지 넓힌 영역의 검은 점 가운데 점선의 점이 차지하는 비율.
      // 점선이면 거의 1, 작은 글씨면 같은 글자의 다른 조각(자모·획)이 끼어 낮아진다.
      const rx0 = Math.min(...ch.map((d) => d.x0)), rx1 = Math.max(...ch.map((d) => d.x1));
      const ry0 = Math.max(0, Math.floor(Math.min(...ch.map((d) => d.y0)) - 1.5 * sm)), ry1 = Math.min(h - 1, Math.ceil(Math.max(...ch.map((d) => d.y1)) + 1.5 * sm));
      let dark = 0;
      for (let y = ry0; y <= ry1; y++) { const row = y * w; for (let x = rx0; x <= rx1; x++) if (!bin[row + x]) dark++; }
      const iso = ch.reduce((a, d) => a + d.a, 0) / Math.max(1, dark);
      const fill = ch.reduce((a, d) => a + d.a / ((d.x1 - d.x0 + 1) * (d.y1 - d.y0 + 1)), 0) / ch.length;
      if (globalThis.__leaderDebug) globalThis.__leaderDebug.push /* 시험용 기록(평소엔 없음) */ ({ n: ch.length, cy: Math.round(ch[0].cy), x0: rx0, s: +sm.toFixed(1), scv: +scv.toFixed(3), iso: +iso.toFixed(3), fill: +fill.toFixed(2), gcv: +(sd / mean).toFixed(3) });
      // 점선으로 잘못 보면 글자를 지우게 되므로(되돌릴 수 없는 손실) 조건을 모두 요구한다.
      // 시험값(이웃 점을 건너뛰지 않고 이은 뒤): 점선 iso 0.995 이상·크기 변동 0.11 이하·채움 0.65 이상·간격 변동 0.094 이하
      // / 흐린 작은 글씨(글자 하나가 한 덩어리로 뭉친 것)를 잘못 이은 것 iso 0.82~0.99·채움 0.51~0.57·간격 변동 0.12~0.33.
      // 채움이 0.60~0.65로 애매하면 간격이 고를 때(변동 0.1 이하)만 점선으로 본다.
      if (iso < 0.8 || scv > 0.25 || fill < 0.6 || (fill < 0.65 && sd / mean > 0.1)) continue;
      const chain = {
        x0: Math.min(...ch.map((d) => d.x0)), y0: Math.min(...ch.map((d) => d.y0)),
        x1: Math.max(...ch.map((d) => d.x1)), y1: Math.max(...ch.map((d) => d.y1)),
        n: ch.length, cy: ch.reduce((a, d) => a + d.cy, 0) / ch.length, size: ch.reduce((a, d) => a + d.s, 0) / ch.length,
        dots: ch.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })), pitch: mean,
      };
      ch.forEach((d) => (d.used = true)); // 짧은 것도 표시해 둔다(5개짜리의 뒤 4개가 또 잡히지 않게)
      if (ch.length < 6) shorts.push(chain); // 점 4~5개짜리는 아래에서 따로 따진다
      else chains.push(chain);
    }
    // 점 4~5개짜리 짧은 점선: 제목이 길어 점선이 짧아진 목차 줄(시험: 실제 목차 10쪽 '05 UVCE(…Explosion) ···· 471'의 점 4개가
    // 점선으로 잡히지 않아 '+++'로 읽힘). 짧은 점 줄은 글자 조각일 수도 있으므로, 위 조건을 모두 통과하고 다시
    // ① 같은 쪽의 긴 점선(점 6개 이상)이 3개 이상 있고 ② 점 크기·간격이 긴 점선들의 중앙값과 ±25% 안이며
    // ③ 오른쪽 끝이 긴 점선 2개 이상의 오른쪽 끝과 점 간격 한 칸 안에 맞을 때만 점선으로 본다(목차 점선은 쪽 번호 앞에서 끝이 맞춰짐).
    // 이렇게 찾은 짧은 점선은 그림에서 지우지 않는다: 점 4개를 지운 것만으로도 tesseract 의 쪽 전체 배치 분석이 달라져
    // 다른 줄의 결과와 '채택 이미지'까지 바뀌었다(시험: 실제 목차 8쪽 52/59 → 47/59). 읽은 뒤 그 자리 기호 낱말만 점 글자로 바꾼다.
    if (chains.length >= 3 && shorts.length) {
      const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
      const ms = med(chains.map((c) => c.size)), mp = med(chains.map((c) => c.pitch));
      for (const c of shorts) {
        if (Math.abs(c.size - ms) > 0.25 * ms || Math.abs(c.pitch - mp) > 0.25 * mp) continue;
        if (chains.filter((L) => Math.abs(L.x1 - c.x1) <= mp).length < 2) continue;
        c.short = true; // 그림에서는 지우지 않는다(app.js eraseLeaders) — 글자 단계에서 점 글자로만 바꾼다
        chains.push(c);
      }
    }
    return chains;
  }

  return { toGray, median3, adaptive, shrink, estimateSkew, components, textBoxes, findDotLeaders };
});
