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
   * 스캔 잡음으로 생긴 가짜 글자 줄을 뺀다. 아래 조건을 모두 만족할 때만 뺀다(실제 글자 손실 방지):
   *  - 한 글자짜리 낱말 하나뿐인 줄
   *  - 줄 높이가 그 쪽의 보통 줄 높이(낱말 2개 이상인 줄들의 중앙값)의 절반 미만
   *  - 신뢰도 80% 미만
   * 반환: { lines, removed: [글자] }
   */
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

  return { FontSet, linesFromBlocks, baseFn, textHeight, mergeFragments, dropNoise, applySpacing, qualityScore, lineText, addTextLayer };
});
