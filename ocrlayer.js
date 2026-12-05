/* OCR 결과를 원본 PDF 페이지 위에 '보이지 않는 글자층'으로 얹는 모듈 (브라우저·Node 공용)
 *
 * 원칙
 *  - 원본 페이지의 내용 스트림·이미지·폰트는 한 바이트도 바꾸지 않는다.
 *    (pdf-lib 는 기존 내용을 q…Q 로 감싸는 작은 스트림을 앞뒤에 덧붙일 뿐, 원본 스트림은 그대로 둔다)
 *  - 글자는 렌더링 모드 3(보이지 않음)으로 써서 화면·인쇄 모양은 원본과 같다.
 *  - 인식한 글자가 빠지지 않도록, 기본 글꼴(나눔고딕)에 없는 글자는 보조 글꼴(Noto Sans CJK KR)로 쓴다.
 *    글꼴은 통째로(subset 없이) 넣는다: 용량은 늘지만 글자 누락 위험이 없다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lib/pdf-lib.min.js'));
  else root.OcrLayer = factory(root.PDFLib);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const {
    beginText, endText, setFontAndSize, setTextRenderingMode, TextRenderingMode,
    setTextMatrix, showText, pushGraphicsState, popGraphicsState, PDFOperator, PDFOperatorNames, asPDFNumber,
  } = P;

  const setHScale = (pct) => PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [asPDFNumber(pct)]);

  /** 문서 하나에 쓸 글꼴 묶음. fontBytes: [{bytes, fk}] (fk = fontkit 으로 연 글꼴, 글자 유무 확인용) */
  class FontSet {
    constructor(doc, fontDefs) {
      this.doc = doc;
      this.defs = fontDefs; // [{name, bytes, fk}]
      this.embedded = new Map();
      this.missing = 0; // 어느 글꼴에도 없어 넣지 못한 글자 수
    }
    has(def, ch) {
      return def.fk.hasGlyphForCodePoint(ch.codePointAt(0));
    }
    async get(i) {
      if (!this.embedded.has(i)) this.embedded.set(i, await this.doc.embedFont(this.defs[i].bytes, { subset: false }));
      return this.embedded.get(i);
    }
    /** 문자열을 글꼴별 구간으로 나눈다. [{font, text}] */
    async runs(text) {
      const out = [];
      for (const ch of Array.from(text)) {
        if (/\s/.test(ch)) {
          // 공백은 앞 구간에 붙인다(없으면 기본 글꼴)
          if (out.length) out[out.length - 1].text += ' ';
          else out.push({ fi: 0, text: ' ' });
          continue;
        }
        let fi = this.defs.findIndex((d) => this.has(d, ch));
        if (fi < 0) { this.missing++; continue; }
        if (out.length && out[out.length - 1].fi === fi) out[out.length - 1].text += ch;
        else out.push({ fi, text: ch });
      }
      for (const r of out) r.font = await this.get(r.fi);
      return out;
    }
  }

  const fontKeys = new WeakMap(); // page → Map(font → key)
  function keyFor(page, font) {
    let m = fontKeys.get(page);
    if (!m) fontKeys.set(page, (m = new Map()));
    if (!m.has(font)) m.set(font, page.node.newFontDictionary(font.name, font.ref));
    return m.get(font);
  }

  /** tesseract.js blocks 결과 → 줄 목록 [{baseline, words:[{text, bbox, confidence}]}] */
  function linesFromBlocks(blocks) {
    const lines = [];
    for (const b of blocks || [])
      for (const p of b.paragraphs || [])
        for (const l of p.lines || []) {
          const words = (l.words || []).filter((w) => w.text && w.text.trim());
          words.sort((a, b) => a.bbox.x0 - b.bbox.x0); // 왼쪽→오른쪽 순서 보장
          if (words.length) lines.push({ baseline: l.baseline, bbox: l.bbox, words });
        }
    return lines;
  }

  /**
   * 띄어쓰기 결정. tesseract 의 낱말 목록은 한국어를 음절 덩어리로 쪼개 주지만,
   * 문장 텍스트(data.text)는 띄어쓰기를 바르게 넣어 준다(시험으로 확인).
   * 그래서 줄마다 낱말 글자를 문장 텍스트와 한 글자씩 맞춰 보고, 낱말 뒤에 공백이 있는지를 정한다.
   * 줄 수가 다르거나 글자가 어긋나면 그 줄은 낱말 사이 간격(줄 높이의 30% 이상이면 띄움)으로 정한다.
   */
  function applySpacing(lines, text) {
    const tl = (text || '').split('\n').filter((s) => s.trim());
    const aligned = tl.length === lines.length;
    let fallback = 0;
    lines.forEach((line, li) => {
      const ws = line.words;
      const h = Math.max(1, (line.bbox ? line.bbox.y1 - line.bbox.y0 : ws[0].bbox.y1 - ws[0].bbox.y0));
      const byGap = () => ws.forEach((w, i) => { w.spaceAfter = i < ws.length - 1 && ws[i + 1].bbox.x0 - w.bbox.x1 > 0.3 * h; });
      if (!aligned) { byGap(); fallback++; return; }
      const s = Array.from(tl[li]);
      let pos = 0, ok = true;
      for (const w of ws) {
        for (const ch of Array.from(w.text.trim())) {
          while (pos < s.length && /\s/.test(s[pos])) pos++;
          if (s[pos] !== ch) { ok = false; break; }
          pos++;
        }
        if (!ok) break;
        w.spaceAfter = pos < s.length && /\s/.test(s[pos]);
      }
      if (!ok) { byGap(); fallback++; }
    });
    return fallback;
  }

  /**
   * 세로로 묶인 줄 찾기. 표의 항목명 칸처럼 위아래로 쌓인 글자를 tesseract 가 세로쓰기 한 줄로 묶는 일이 있다
   * (한국어·영어 모델은 가로쓰기용이라 그런 줄은 엉뚱한 글자가 된다 — 사용자 서식에서 확인).
   * 조건(모두): 줄 상자 높이 > 폭의 1.8배, 높이 > 그 쪽 보통 줄 높이(낱말 2개 이상인 가로줄들의 중앙값)의 2.5배.
   * 반환 { lines: 세로줄들, med: 보통 줄 높이 }
   */
  function findVertical(lines) {
    const H = (l) => l.bbox.y1 - l.bbox.y0, W = (l) => l.bbox.x1 - l.bbox.x0;
    const hs = lines.filter((l) => l.bbox && l.words.length >= 2 && W(l) > H(l)).map(H).sort((a, b) => a - b);
    if (!hs.length) return { lines: [], med: 0 };
    const med = hs[hs.length >> 1];
    return { lines: lines.filter((l) => l.bbox && H(l) > 1.8 * W(l) && H(l) > 2.5 * med), med };
  }

  /** 줄 목록의 좌표를 (dx, dy) 만큼 옮긴다(잘라 읽은 결과를 쪽 좌표로) */
  function offsetLines(lines, dx, dy) {
    const mv = (b) => b && { ...b, x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy };
    return lines.map((l) => ({ ...l, bbox: mv(l.bbox), baseline: mv(l.baseline), words: l.words.map((w) => ({ ...w, bbox: mv(w.bbox) })) }));
  }

  /** 점선과 같은 높이에 있는 줄인가(점 중심이 기준선−1.2×글자높이 ~ 기준선+0.4×글자높이 안) */
  function onRow(l, c) {
    if (!l.words.length) return false;
    const by = baseFn(l)((c.x0 + c.x1) / 2), H = textHeight(l);
    return c.cy >= by - 1.2 * H && c.cy <= by + 0.4 * H;
  }

  /**
   * 점선이 있는 글줄(행) 묶음. 높이가 비슷한 점선끼리(중심 높이 차 ≤ 보통 글자 높이의 60%) 한 행으로 묶고,
   * 행마다 다시 읽을 영역(bbox)과 그 영역에 들어 있어 바꿔 끼울 기존 줄(lines)을 정한다.
   *  - 세로: 그 행의 기존 줄과 점선을 덮는 높이(+글자 높이의 35%). 기존 줄이 없으면(tesseract 가 빠뜨림) 점선 높이 기준으로 추정
   *  - 가로: 기존 줄의 왼쪽 끝(없으면 본문 왼쪽 끝) ~ 점선 끝에서 글자 4개 폭(쪽 번호 자리)까지, 본문 폭 안에서
   *  - 바꿔 끼울 줄: 가운데 높이가 영역 안이고, 폭의 절반 이상이 영역 안인 줄(보통 줄 높이의 2배 넘는 줄은 제외)
   * 반환 [{ lines, chains, bbox, H }]
   */
  function leaderRows(lines, chains) {
    const hh = (l) => l.bbox.y1 - l.bbox.y0;
    const ok = lines.filter((l) => l.bbox && l.words.length);
    const hs = ok.filter((l) => l.words.length >= 2 && l.bbox.x1 - l.bbox.x0 > hh(l)).map(hh).sort((a, b) => a - b);
    const med = hs.length ? hs[hs.length >> 1] : Infinity;
    const ths = ok.filter((l) => l.words.length >= 2 && hh(l) <= 2 * med).map(textHeight).sort((a, b) => a - b);
    const Hm = ths.length ? ths[ths.length >> 1] : 6 * Math.max(...chains.map((c) => c.size));
    const pl = ok.length ? Math.min(...ok.map((l) => l.bbox.x0)) : Math.min(...chains.map((c) => c.x0));
    const pr = ok.length ? Math.max(...ok.map((l) => l.bbox.x1)) : Math.max(...chains.map((c) => c.x1));
    const cs = chains.slice().sort((a, b) => a.cy - b.cy), clusters = [];
    for (const c of cs) {
      const last = clusters[clusters.length - 1];
      if (last && c.cy - last[last.length - 1].cy <= 0.6 * Hm) last.push(c); else clusters.push([c]);
    }
    return clusters.map((cl) => {
      const row = ok.filter((l) => hh(l) <= 2 * med && cl.some((c) => onRow(l, c)));
      const H = row.length ? Math.max(...row.map(textHeight)) : Hm;
      const cy = cl.reduce((a, c) => a + c.cy, 0) / cl.length;
      const ys = row.map((l) => l.bbox).concat(cl);
      const y0 = row.length ? Math.min(...ys.map((b) => b.y0)) - 0.35 * H : cy - 1.3 * H;
      const y1 = row.length ? Math.max(...ys.map((b) => b.y1)) + 0.35 * H : cy + 0.9 * H;
      const x0 = Math.max(pl, Math.min(...(row.length ? row.map((l) => l.bbox.x0) : [pl]), ...cl.map((c) => c.x0))) - 0.6 * H;
      const x1 = Math.min(pr, Math.max(...row.map((l) => l.bbox.x1), ...cl.map((c) => c.x1 + 4 * H))) + 0.6 * H;
      const inside = ok.filter((l) => {
        if (hh(l) > 2 * med) return false;
        const m = (l.bbox.y0 + l.bbox.y1) / 2;
        const ov = Math.min(x1, l.bbox.x1) - Math.max(x0, l.bbox.x0);
        return m >= y0 && m <= y1 && ov >= 0.5 * (l.bbox.x1 - l.bbox.x0);
      });
      return { lines: inside, chains: cl, H, bbox: { x0, y0, x1, y1 } };
    });
  }

  /** 줄 목록의 좌표를 함수로 옮긴다: x → fx(x), y → fy(y) */
  function mapLines(lines, fx, fy) {
    const mv = (b) => b && { ...b, x0: fx(b.x0), y0: fy(b.y0), x1: fx(b.x1), y1: fy(b.y1) };
    return lines.map((l) => ({ ...l, bbox: mv(l.bbox), baseline: mv(l.baseline), words: l.words.map((w) => ({ ...w, bbox: mv(w.bbox) })) }));
  }

  /**
   * 점선 이음 자리에 점 글자를 넣는다(인식 전에 그림에서 지운 점선들).
   * 점선과 같은 높이의 줄에서 점선 구간 안의 낱말(점을 읽은 찌꺼기)은 빼고,
   * 점선 왼쪽 글(제목)·점 글자·오른쪽 글(쪽 번호)을 한 줄로 잇는다. 양옆에 글이 없으면(그냥 점선) 넣지 않는다.
   * 점 중심이 기준선에서 글자 높이의 25% 넘게 위면 가운뎃점(·), 아니면 마침표(.)를 점 개수만큼.
   * 반환 { lines, count }
   */
  function insertLeaders(lines, chains) {
    let count = 0;
    const xr = (l) => Math.max(...l.words.map((w) => w.bbox.x1)), xl = (l) => Math.min(...l.words.map((w) => w.bbox.x0));
    for (const c of chains) {
      const mid = (c.x0 + c.x1) / 2;
      const row = lines.filter((l) => onRow(l, c));
      if (!row.length) continue;
      for (const l of row) l.words = l.words.filter((w) => { const cx = (w.bbox.x0 + w.bbox.x1) / 2; return !(cx > c.x0 && cx < c.x1); });
      const live = row.filter((l) => l.words.length);
      const H0 = live.length ? Math.max(...live.map(textHeight)) : 0;
      const isL = (w) => w.bbox.x1 <= c.x0 + c.size, isR = (w) => w.bbox.x0 >= c.x1 - c.size;
      let host = live.find((l) => l.words.some(isL) && l.words.some(isR));
      let left = null, right = null;
      if (!host) {
        for (const l of live) {
          if (l.words.every(isL) && c.x0 - xr(l) <= 4 * H0 && (!left || xr(l) > xr(left))) left = l;
          if (l.words.every(isR) && xl(l) - c.x1 <= 4 * H0 && (!right || xl(l) < xl(right))) right = l;
        }
        host = left || right;
      }
      if (!host) continue;
      const by = baseFn(host)(mid), H = textHeight(host);
      const dot = by - c.cy > 0.25 * H ? '·' : '.';
      const leader = { text: dot.repeat(c.n), bbox: { x0: c.x0, y0: by - H, x1: c.x1, y1: by + 0.15 * H }, confidence: 99, leader: true };
      if (left && right && left !== right) {
        left.words = left.words.concat(right.words);
        const a = left.bbox, b = right.bbox;
        if (a && b) left.bbox = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
        right.words = [];
      }
      const ws = host.words;
      let k = ws.findIndex((w) => w.bbox.x0 >= c.x1 - c.size);
      if (k < 0) k = ws.length;
      if (k > 0) ws[k - 1].spaceAfter = true;
      leader.spaceAfter = k < ws.length;
      ws.splice(k, 0, leader);
      count++;
    }
    return { lines: lines.filter((l) => l.words.length), count };
  }

  /** 낱말 신뢰도 평균(점선 자리에 넣은 점 글자는 빼고) */
  function meanConf(lines) {
    let s = 0, n = 0;
    for (const l of lines) for (const w of l.words) { if (w.leader) continue; s += w.confidence || 0; n++; }
    return n ? s / n : 0;
  }

  /**
   * 스캔 잡음으로 생긴 가짜 글자 줄을 뺀다. 아래 조건을 모두 만족할 때만 뺀다(실제 글자 손실 방지):
   *  - 한 글자짜리 낱말 하나뿐인 줄
   *  - 줄 높이가 그 쪽의 보통 줄 높이(낱말 2개 이상인 줄들의 중앙값)의 절반 미만
   *  - 신뢰도 80% 미만
   * 반환: { lines, removed: [글자] }
   */
  /**
   * 빠진 글줄 찾기: tesseract 가 글줄을 통째로 빠뜨리는 경우가 있다(글줄이 드문드문한 쪽에서 시험으로 확인).
   * 인식된 줄 상자(조금 넓힘)와 점선 밖에 남은 글자 크기 덩어리(boxes)를 가로로 이어 묶어 돌려준다.
   * 덩어리 3개 이상, 폭이 글자 높이의 2배 이상, 글자 높이 minH 이상인 묶음만. 많으면 큰 것부터 max 개.
   */
  function missedRegions(lines, boxes, chains, minH, max = 40) {
    const R = lines.filter((l) => l.bbox).map((l) => {
      const H = l.bbox.y1 - l.bbox.y0;
      return { x0: l.bbox.x0 - 0.3 * H, x1: l.bbox.x1 + 0.3 * H, y0: l.bbox.y0 - 0.25 * H, y1: l.bbox.y1 + 0.25 * H };
    });
    for (const c of chains || []) R.push({ x0: c.x0 - c.size, x1: c.x1 + c.size, y0: c.y0 - c.size, y1: c.y1 + c.size });
    const inside = (b) => {
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      for (const r of R) if (cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1) return true;
      return false;
    };
    const un = boxes.filter((b) => !inside(b)).sort((a, b) => a.x0 - b.x0);
    if (!un.length) return [];
    const Hmax = Math.max(...un.map((b) => b.y1 - b.y0 + 1));
    // 가로로 잇기: 위아래가 겹치거나 아주 가깝고(0.2H), 왼쪽 묶음 끝에서 1.5H 안에 있으면 같은 묶음
    const done = [];
    let act = [];
    for (const b of un) {
      const h = b.y1 - b.y0 + 1;
      act = act.filter((c) => { if (c.x1 < b.x0 - 1.5 * Hmax) { done.push(c); return false; } return true; });
      let best = null, bg = Infinity;
      for (const c of act) {
        const H = Math.max(c.H, h);
        if (Math.max(c.y0, b.y0) - Math.min(c.y1, b.y1) > 0.2 * H) continue;
        const g = b.x0 - c.x1;
        if (g > 1.5 * H) continue;
        if (g < bg) { bg = g; best = c; }
      }
      if (best) {
        best.x0 = Math.min(best.x0, b.x0); best.y0 = Math.min(best.y0, b.y0);
        best.x1 = Math.max(best.x1, b.x1); best.y1 = Math.max(best.y1, b.y1);
        best.H = Math.max(best.H, h); best.n++;
      } else act.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, H: h, n: 1 });
    }
    let cl = done.concat(act);
    if (cl.length > 4000) return []; // 잡음이 아주 많은 쪽: 하지 않는다
    // 겹치거나 맞닿은 묶음 합치기(위아래 자모가 따로 묶인 경우 등)
    for (let changed = true; changed;) {
      changed = false;
      outer: for (let i = 0; i < cl.length; i++) {
        const a = cl[i];
        for (let j = i + 1; j < cl.length; j++) {
          const b = cl[j], H = Math.max(a.H, b.H);
          if (b.x0 > a.x1 + 0.5 * H || a.x0 > b.x1 + 0.5 * H || b.y0 > a.y1 + 0.1 * H || a.y0 > b.y1 + 0.1 * H) continue;
          a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0); a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1);
          a.H = H; a.n += b.n;
          cl.splice(j, 1); changed = true;
          break outer;
        }
      }
    }
    // 글줄 모양만: 인식된 보통 줄 높이(낱말 2개 이상인 줄의 중앙값)의 3배를 넘는 덩어리는 손글씨·그림 영역으로 보고 뺀다
    // (손글씨 서식 사진에서 큰 영역 몇 곳을 다시 읽는 데 10초가 걸렸고 넣은 줄은 없었다 — 시험으로 확인)
    const hs = lines.filter((l) => l.bbox && l.words.length >= 2).map((l) => l.bbox.y1 - l.bbox.y0).sort((a, b) => a - b);
    const maxRegionH = hs.length ? 3 * hs[hs.length >> 1] : Infinity;
    cl = cl.filter((c) => c.n >= 3 && c.H >= minH && c.x1 - c.x0 >= 2 * c.H && c.y1 - c.y0 <= maxRegionH);
    cl.sort((a, b) => b.n - a.n);
    return cl.slice(0, max).map((c) => ({ bbox: { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }, H: c.H, n: c.n }));
  }

  /**
   * 조각난 글줄 찾기: 한 글줄을 tesseract 가 여러 줄로 쪼개고, 그 사이 글자 하나를 위아래 두 조각으로 갈라 읽는 경우가 있다
   * (예: '번호는 444' 의 '는' → '느' + '는', 시험으로 확인). 서로 맞닿은(가로 간격 ≤ 큰 쪽 높이) 줄들 가운데
   * 글자 높이 범위가 절반 이상 겹치는 것을 한 행으로 묶고, 그 안에 키가 작은 조각(행 높이의 75% 미만)이 있는 행만 돌려준다.
   * 작은 조각이 없으면 mergeFragments 가 잇는다.
   */
  function fragmentedRows(lines) {
    const ls = lines.filter((l) => l.bbox && l.words.length);
    const H = (l) => l.bbox.y1 - l.bbox.y0;
    const par = ls.map((_, k) => k);
    const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    for (let a = 0; a < ls.length; a++) for (let b = a + 1; b < ls.length; b++) {
      const A = ls[a].bbox, B = ls[b].bbox, hm = Math.max(H(ls[a]), H(ls[b]));
      const gx = Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1);
      if (gx > hm) continue;
      const ov = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
      if (ov < 0.5 * Math.min(H(ls[a]), H(ls[b]))) continue;
      par[find(b)] = find(a);
    }
    const groups = new Map();
    ls.forEach((l, k) => { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(l); });
    const out = [];
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const bb = { x0: Math.min(...g.map((l) => l.bbox.x0)), y0: Math.min(...g.map((l) => l.bbox.y0)), x1: Math.max(...g.map((l) => l.bbox.x1)), y1: Math.max(...g.map((l) => l.bbox.y1)) };
      const rh = bb.y1 - bb.y0;
      if (!g.some((l) => H(l) < 0.75 * rh)) continue;
      out.push({ lines: g, bbox: bb, H: rh });
    }
    return out;
  }

  /** 새로 읽은 줄들에서 이미 있는 줄 상자 안에 든 낱말을 뺀다(다시 읽은 영역에 이웃 줄이 걸친 경우). 빈 줄은 버린다 */
  function dropCovered(nl, lines) {
    const R = lines.filter((l) => l.bbox).map((l) => l.bbox);
    const out = [];
    for (const l of nl) {
      const words = l.words.filter((w) => {
        const cx = (w.bbox.x0 + w.bbox.x1) / 2, cy = (w.bbox.y0 + w.bbox.y1) / 2;
        return !R.some((r) => cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1);
      });
      if (!words.length) continue;
      if (words.length === l.words.length) { out.push(l); continue; }
      out.push({ ...l, words, bbox: {
        x0: Math.min(...words.map((w) => w.bbox.x0)), y0: Math.min(...words.map((w) => w.bbox.y0)),
        x1: Math.max(...words.map((w) => w.bbox.x1)), y1: Math.max(...words.map((w) => w.bbox.y1)) } });
    }
    return out;
  }

  /** 줄을 읽는 순서에 맞는 자리에 넣는다: 가로로 겹치는 줄 가운데 바로 위 줄 다음(없으면 바로 아래 줄 앞, 그것도 없으면 y 순) */
  function insertLine(lines, nl) {
    const cy = (nl.bbox.y0 + nl.bbox.y1) / 2;
    let above = -1, below = -1;
    lines.forEach((l, k) => {
      if (!l.bbox || l.bbox.x1 < nl.bbox.x0 || l.bbox.x0 > nl.bbox.x1) return;
      const ly = (l.bbox.y0 + l.bbox.y1) / 2;
      if (ly <= cy && (above < 0 || ly > (lines[above].bbox.y0 + lines[above].bbox.y1) / 2)) above = k;
      if (ly > cy && (below < 0 || ly < (lines[below].bbox.y0 + lines[below].bbox.y1) / 2)) below = k;
    });
    let at = above >= 0 ? above + 1 : below >= 0 ? below : lines.findIndex((l) => l.bbox && l.bbox.y0 > cy);
    if (at < 0) at = lines.length;
    lines.splice(at, 0, nl);
  }

  function dropNoise(lines) {
    const hs = lines.filter((l) => l.words.length >= 2 && l.bbox).map((l) => l.bbox.y1 - l.bbox.y0).sort((a, b) => a - b);
    if (!hs.length) return { lines, removed: [] };
    const med = hs[hs.length >> 1];
    const removed = [];
    const kept = lines.filter((l) => {
      const w = l.words[0];
      const noise = l.words.length === 1 && Array.from(w.text.trim()).length === 1 && l.bbox &&
        (l.bbox.y1 - l.bbox.y0) < 0.5 * med && w.confidence < 80;
      if (noise) removed.push(w.text.trim());
      return !noise;
    });
    return { lines: kept, removed };
  }

  /** 줄의 기준선 y(x) — 기준선 정보가 없으면 줄 상자 아랫변 */
  function baseFn(line) {
    const bl = line.baseline;
    const lineBottom = line.bbox ? line.bbox.y1 : Math.max(...line.words.map((w) => w.bbox.y1));
    if (!(bl && bl.has_baseline !== false && bl.x1 !== bl.x0)) return () => lineBottom;
    const slope = (bl.y1 - bl.y0) / (bl.x1 - bl.x0);
    return (x) => bl.y0 + slope * (x - bl.x0);
  }

  /** 줄의 글자 높이(px): 낱말마다 (그 낱말 가운데의 기준선 − 낱말 윗변) 중 가장 큰 값.
   *  줄이 비스듬해도 줄 상자 높이처럼 부풀지 않는다. 수평인 줄에서는 (기준선 − 줄 윗변)과 같다. */
  function textHeight(line) {
    const by = baseFn(line);
    let m = 1;
    for (const w of line.words) m = Math.max(m, by((w.bbox.x0 + w.bbox.x1) / 2) - w.bbox.y0);
    return m;
  }

  /**
   * 같은 글줄인데 tesseract 가 여러 줄(덩어리)로 갈라 놓은 것을 다시 잇는다.
   * 이을 조건(모두 만족): 오른쪽 덩어리가 왼쪽 덩어리 끝에서 시작하고(겹침 ≤ 글자 높이의 20%),
   * 둘 사이 빈칸 ≤ 글자 높이, 기준선 높이 차 ≤ 글자 높이의 35%, 글자 높이 비 0.6~1.6.
   * 빈칸이 글자 높이의 1배를 넘으면(단 나눔·표 칸 등) 잇지 않는다.
   * 이은 자리의 띄어쓰기는 빈칸이 글자 높이의 20%를 넘을 때만 넣는다.
   * 반환: 새 줄 목록(applySpacing 다음에 부른다)
   */
  function mergeFragments(lines) {
    const L = lines.map((l) => ({ ...l, words: l.words.slice() }));
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < L.length && !changed; i++) {
        const A = L[i];
        const aR = Math.max(...A.words.map((w) => w.bbox.x1));
        const hA = textHeight(A), byA = baseFn(A);
        let best = -1, bestGap = Infinity;
        for (let j = 0; j < L.length; j++) {
          if (j === i) continue;
          const B = L[j];
          const bL = Math.min(...B.words.map((w) => w.bbox.x0));
          const gap = bL - aR;
          if (gap < -0.2 * hA || gap > hA) continue;
          const hB = textHeight(B);
          if (hB / hA < 0.6 || hB / hA > 1.6) continue;
          if (Math.abs(baseFn(B)(bL) - byA(bL)) > 0.35 * Math.max(hA, hB)) continue;
          if (gap < bestGap) { bestGap = gap; best = j; }
        }
        if (best < 0) continue;
        const B = L[best];
        const last = A.words[A.words.length - 1];
        last.spaceAfter = bestGap > 0.2 * hA;
        const ab = A.baseline, bb = B.baseline;
        const okA = ab && ab.has_baseline !== false && ab.x1 !== ab.x0, okB = bb && bb.has_baseline !== false && bb.x1 !== bb.x0;
        const merged = {
          words: A.words.concat(B.words),
          bbox: A.bbox && B.bbox ? {
            x0: Math.min(A.bbox.x0, B.bbox.x0), y0: Math.min(A.bbox.y0, B.bbox.y0),
            x1: Math.max(A.bbox.x1, B.bbox.x1), y1: Math.max(A.bbox.y1, B.bbox.y1),
          } : A.bbox,
          baseline: okA && okB ? { x0: ab.x0, y0: ab.y0, x1: bb.x1, y1: bb.y1, has_baseline: true } : (okA ? ab : bb),
          merged: (A.merged || 0) + (B.merged || 0) + 1,
        };
        L[i] = merged;
        L.splice(best, 1);
        changed = true;
      }
    }
    return L;
  }

  /** 낱말 신뢰도 × 글자 수의 합. 여러 번 인식한 결과 중 더 나은 것을 고르는 기준. */
  function qualityScore(lines) {
    let s = 0;
    for (const l of lines) for (const w of l.words) s += (w.confidence || 0) * Array.from(w.text.trim()).length;
    return s;
  }

  /** 띄어쓰기를 반영한 한 줄 텍스트 */
  const lineText = (line) => line.words.map((w, i) => w.text.trim() + (w.spaceAfter && i < line.words.length - 1 ? ' ' : '')).join('');

  /**
   * 한 페이지에 글자층을 얹는다.
   * toPdf(x, y): 인식에 쓴 이미지 좌표(px, 왼쪽 위 원점) → PDF 사용자 좌표(pt)
   *              (pdf.js viewport.convertToPdfPoint 를 넘기면 회전·자르기 상자까지 반영된다)
   */
  async function addTextLayer(page, lines, toPdf, fonts, opts = {}) {
    const ops = [pushGraphicsState(), beginText(),
      setTextRenderingMode(opts.visible ? TextRenderingMode.Fill : TextRenderingMode.Invisible)];
    let count = 0;
    const pt = (x, y) => { const r = toPdf(x, y); return { x: r[0], y: r[1] }; };
    const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

    for (const line of lines) {
      const baseY = baseFn(line);
      // 한 줄의 모든 낱말에 같은 글자 크기를 쓴다(다른 프로그램이 같은 줄로 읽도록).
      // 크기 = 기준선에서 글자 윗선까지 높이(px) → PDF 단위
      const hpxLine = textHeight(line);
      const ws = line.words;
      let lineSize = null;
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i];
        const last = i === ws.length - 1;
        const space = !last && (w.spaceAfter === undefined ? true : w.spaceAfter);
        const text = w.text.trim() + (space ? ' ' : '');
        const x0 = w.bbox.x0;
        // 다음 낱말 시작점에서 정확히 끝낸다. 상자가 겹쳐도 글자가 뒤로 겹치지 않게 해서
        // 다른 프로그램이 같은 줄의 연속된 글자로 읽게 한다.
        const x1 = last ? w.bbox.x1 : Math.max(x0 + 0.5, ws[i + 1].bbox.x0);
        const by0 = baseY(x0), by1 = baseY(x1);
        const A = pt(x0, by0), B = pt(x1, by1);
        let len = dist(A, B);
        if (!(len > 0)) continue;
        let ux = (B.x - A.x) / len, uy = (B.y - A.y) / len;
        if (opts.dir) { // 글자 방향을 정해 준 경우(낱말마다 자기 기준선 위치에서 그 방향으로)
          [ux, uy] = opts.dir;
          len = (B.x - A.x) * ux + (B.y - A.y) * uy;
          if (!(len > 0)) continue;
        }
        if (lineSize === null) lineSize = Math.max(1, dist(pt(x0, by0), pt(x0, by0 - hpxLine)));
        const size = lineSize;

        const runs = await fonts.runs(text);
        const widths = runs.map((r) => r.font.widthOfTextAtSize(r.text, size));
        const natural = widths.reduce((a, b) => a + b, 0);
        if (!(natural > 0)) continue;
        const scale = (100 * len) / natural; // 상자 폭에 정확히 맞춘다
        let off = 0;
        for (let k = 0; k < runs.length; k++) {
          const r = runs[k];
          const ox = A.x + ux * off * (scale / 100), oy = A.y + uy * off * (scale / 100);
          ops.push(
            setFontAndSize(keyFor(page, r.font), size),
            setHScale(scale),
            setTextMatrix(ux, uy, -uy, ux, ox, oy),
            showText(r.font.encodeText(r.text)),
          );
          off += widths[k];
        }
        count++;
      }
    }
    ops.push(endText(), popGraphicsState());
    if (count) page.pushOperators(...ops);
    return count;
  }

  return { FontSet, linesFromBlocks, findVertical, leaderRows, mapLines, insertLeaders, missedRegions, fragmentedRows, dropCovered, insertLine, offsetLines, meanConf, baseFn, textHeight, mergeFragments, dropNoise, applySpacing, qualityScore, lineText, addTextLayer };
});
