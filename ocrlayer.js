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
   * 폭이 없는 문장부호 낱말 빼기. tesseract 가 가끔 폭 0(2화소 미만)에 키만 큰 '.' '。' 낱말을 내놓는다
   * (시험 자료 4쪽에서 5개, 모두 신뢰도 55~57). 자리를 믿을 수 없고, 2단 나누기처럼 낱말들로 줄 상자를 다시 잡을 때
   * 상자를 아래 줄까지 늘려(시험: '대수선 265' 줄 상자가 두 줄 높이가 되어 다시 읽기에서 'i 205'로 바뀜) 뺀다.
   * 뺀 낱말 뒤 띄어쓰기는 앞 낱말로 넘긴다. applySpacing 다음에 부른다. 반환: 뺀 낱말 수
   */
  function dropSlivers(lines) {
    let n = 0;
    const PUN = /^[.,·。・'`’_\-:;]+$/;
    for (const l of lines) {
      // 문장부호는 글자보다 키가 작다. 같은 줄 다른 낱말 키(중앙값)의 1.5배를 넘는 문장부호 낱말은 찌꺼기
      // (시험: '대수선 265 .'의 '.' 상자가 키 54화소(글자 약 26화소) — 줄 상자를 아래 줄까지 늘림)
      const hs = l.words.filter((w) => w.bbox && !PUN.test(w.text.trim())).map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
      const hm = hs.length ? hs[hs.length >> 1] : 0;
      const ws = [];
      for (const w of l.words) {
        if (w.bbox && PUN.test(w.text.trim()) && (w.bbox.x1 - w.bbox.x0 < 2 || (hm && w.bbox.y1 - w.bbox.y0 > 1.5 * hm))) {
          if (ws.length && w.spaceAfter) ws[ws.length - 1] = { ...ws[ws.length - 1], spaceAfter: true };
          n++;
        } else ws.push(w);
      }
      if (ws.length !== l.words.length) {
        l.words = ws;
        // 줄 상자도 남은 낱말들에 맞춘다(빠진 낱말이 상자를 늘려 놓았을 수 있음)
        const bs = ws.filter((w) => w.bbox).map((w) => w.bbox);
        if (bs.length && l.bbox) l.bbox = { x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) };
      }
    }
    return n;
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
    return lines.map((l) => ({ ...l, bbox: mv(l.bbox), baseline: mv(l.baseline), words: l.words.map((w) => ({ ...w, bbox: mv(w.bbox), symbols: w.symbols && w.symbols.map((y) => ({ ...y, bbox: mv(y.bbox) })) })) }));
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
  function leaderRows(lines, chains, gutter) {
    const hh = (l) => l.bbox.y1 - l.bbox.y0;
    let ok = lines.filter((l) => l.bbox && l.words.length);
    const hs = ok.filter((l) => l.words.length >= 2 && l.bbox.x1 - l.bbox.x0 > hh(l)).map(hh).sort((a, b) => a - b);
    const med = hs.length ? hs[hs.length >> 1] : Infinity;
    const ths = ok.filter((l) => l.words.length >= 2 && hh(l) <= 2 * med).map(textHeight).sort((a, b) => a - b);
    const Hm = ths.length ? ths[ths.length >> 1] : 6 * Math.max(...chains.map((c) => c.size));
    const pl = ok.length ? Math.min(...ok.map((l) => l.bbox.x0)) : Math.min(...chains.map((c) => c.x0));
    const pr = ok.length ? Math.max(...ok.map((l) => l.bbox.x1)) : Math.max(...chains.map((c) => c.x1));
    // 1) 높이가 비슷한 점선끼리 한 행
    const cs = chains.slice().sort((a, b) => a.cy - b.cy), clusters = [];
    for (const c of cs) {
      const last = clusters[clusters.length - 1];
      if (last && c.cy - last[last.length - 1].cy <= 0.6 * Hm) last.push(c); else clusters.push([c]);
    }
    // 2) 한 행 안에서도 점선 사이가 멀면(글자 높이 3배 초과) 다른 단(2단 목차의 왼쪽·오른쪽). 단 사이 경계는
    //    두 점선 사이 낱말들의 가장 넓은 빈틈 가운데(왼쪽 단 쪽 번호와 오른쪽 단 제목 사이) — 2단 목차에서 두 단이
    //    한 줄로 합쳐지던 문제(사용자 화면으로 확인) 해결
    const wordsOn = (cl, a, b) => ok.filter((l) => cl.some((c) => onRow(l, c)))
      .flatMap((l) => l.words).filter((w) => { const m = (w.bbox.x0 + w.bbox.x1) / 2; return m > a && m < b; })
      .sort((p, q) => p.bbox.x0 - q.bbox.x0);
    const groups = [];
    for (const cl of clusters) {
      const byX = cl.slice().sort((a, b) => a.x0 - b.x0);
      const gs = [[byX[0]]];
      for (let k = 1; k < byX.length; k++) {
        const prev = gs[gs.length - 1];
        if (byX[k].x0 - prev[prev.length - 1].x1 > 3 * Hm) gs.push([byX[k]]); else prev.push(byX[k]);
      }
      const bounds = [];
      for (let k = 1; k < gs.length; k++) {
        const a = gs[k - 1][gs[k - 1].length - 1].x1, b = gs[k][0].x0;
        const ws = wordsOn(cl, a, b);
        let best = (a + b) / 2, gap = -1, x = a;
        for (const w of ws) { if (w.bbox.x0 - x > gap) { gap = w.bbox.x0 - x; best = (x + w.bbox.x0) / 2; } x = Math.max(x, w.bbox.x1); }
        if (b - x > gap) best = (x + b) / 2;
        bounds.push(best);
      }
      gs.forEach((g, k) => {
        let lo = k ? bounds[k - 1] : -Infinity, hi = k < bounds.length ? bounds[k] : Infinity;
        // 쪽의 단 사이 여백을 알면 그 너머(다른 단)는 띠에 넣지 않는다(오른쪽 단 줄과 높이가 어긋난 행에서
        // 왼쪽 단 띠가 오른쪽 단 첫머리까지 읽어 두 단을 다시 한 줄로 만들던 문제 — 시험으로 확인)
        if (gutter) {
          const gm = (gutter[0] + gutter[1]) / 2;
          if (g[g.length - 1].x1 < gm) hi = Math.min(hi, gm); else if (g[0].x0 > gm) lo = Math.max(lo, gm);
        }
        groups.push({ chains: g, lo, hi, row: cl });
      });
    }
    // 3) 두 단에 걸친 줄은 경계에서 둘로 나눈다(낱말 가운데 기준)
    const out = lines.slice();
    for (const g of groups) {
      for (const xb of [g.lo, g.hi]) {
        if (!isFinite(xb)) continue;
        for (let k = 0; k < out.length; k++) {
          const l = out[k];
          if (!l.bbox || !l.words.length || !g.row.some((c) => onRow(l, c))) continue;
          const left = l.words.filter((w) => (w.bbox.x0 + w.bbox.x1) / 2 < xb), right = l.words.filter((w) => (w.bbox.x0 + w.bbox.x1) / 2 >= xb);
          if (!left.length || !right.length) continue;
          const mk = (ws) => ({ ...l, words: ws, bbox: { x0: Math.min(...ws.map((w) => w.bbox.x0)), y0: l.bbox.y0, x1: Math.max(...ws.map((w) => w.bbox.x1)), y1: l.bbox.y1 } });
          out.splice(k, 1, mk(left), mk(right));
          k++;
        }
      }
    }
    ok = out.filter((l) => l.bbox && l.words.length);
    // 4) 단마다 다시 읽을 띠
    const rows = groups.map(({ chains: cl, lo, hi }) => {
      const within = (l) => (l.bbox.x0 + l.bbox.x1) / 2 > lo && (l.bbox.x0 + l.bbox.x1) / 2 < hi;
      const row = ok.filter((l) => hh(l) <= 2 * med && within(l) && cl.some((c) => onRow(l, c)));
      const H = row.length ? Math.max(...row.map(textHeight)) : Hm;
      const cy = cl.reduce((a, c) => a + c.cy, 0) / cl.length;
      const ys = row.map((l) => l.bbox).concat(cl);
      const y0 = row.length ? Math.min(...ys.map((b) => b.y0)) - 0.35 * H : cy - 1.3 * H;
      const y1 = row.length ? Math.max(...ys.map((b) => b.y1)) + 0.35 * H : cy + 0.9 * H;
      const L0 = Math.max(pl, lo), R0 = Math.min(pr, hi);
      const x0 = Math.max(isFinite(lo) ? lo : -Infinity, Math.max(L0, Math.min(...(row.length ? row.map((l) => l.bbox.x0) : [L0]), ...cl.map((c) => c.x0))) - 0.6 * H);
      const x1 = Math.min(isFinite(hi) ? hi : Infinity, Math.min(R0, Math.max(...row.map((l) => l.bbox.x1), ...cl.map((c) => c.x1 + 4 * H))) + 0.6 * H);
      const inside = ok.filter((l) => {
        if (hh(l) > 2 * med) return false;
        const m = (l.bbox.y0 + l.bbox.y1) / 2;
        const ov = Math.min(x1, l.bbox.x1) - Math.max(x0, l.bbox.x0);
        return m >= y0 && m <= y1 && ov >= 0.5 * (l.bbox.x1 - l.bbox.x0);
      });
      return { lines: inside, chains: cl, H, bbox: { x0, y0, x1, y1 } };
    });
    return { rows, lines: out };
  }

  /**
   * 2단 목차: 쪽 전체에서 단 사이 여백(위아래로 길게 빈 세로 띠)을 찾아, 그 띠를 사이에 두고 두 단에 걸친 줄을 둘로 나눈다.
   * tesseract 가 왼쪽 단 줄과 같은 높이(또는 두 줄 사이 높이)의 오른쪽 단 줄을 한 줄로 묶어, 두 항목이 한 줄로
   * 합쳐지고 언어도 섞여 읽히던 문제(사용자 화면으로 확인) 때문이다.
   *  - 띠: 낱말·점선이 거의 없는(낱말 2개 또는 줄 수의 5% 이하가 걸친) 세로 띠, 폭이 글자 높이의 1.5배 이상,
   *    가운데가 글 너비의 25~75% 안. 가장 넓은 것 하나.
   *  - 점선이 띠 양쪽에 2개 이상씩 있을 때만 쓴다(목차 꼴). 표·서식에서 칸 사이를 가르지 않도록.
   *  - 띠에 걸친 낱말이 있는 줄(가운데 제목 등)은 나누지 않는다.
   * 반환 { lines, split: 나눈 줄 수, gutter: [g0, g1] | null }
   */
  function splitColumns(lines, chains, known) {
    const ok = lines.filter((l) => l.bbox && l.words.length);
    const ws = ok.flatMap((l) => l.words.filter((w) => !w.leader && /[0-9A-Za-z가-힣]/.test(w.text)));
    if (known) return cutAt(lines, known);
    if (ws.length < 10 || !chains || chains.length < 4) return { lines, split: 0, gutter: null };
    const hs = ok.filter((l) => l.words.length >= 2).map(textHeight).sort((a, b) => a - b);
    const Hm = hs.length ? hs[hs.length >> 1] : 20;
    const X0 = Math.floor(Math.min(...ws.map((w) => w.bbox.x0), ...chains.map((c) => c.x0)));
    const X1 = Math.ceil(Math.max(...ws.map((w) => w.bbox.x1), ...chains.map((c) => c.x1)));
    const n = X1 - X0 + 2, d = new Int32Array(n + 1);
    const add = (a, b) => { d[Math.max(0, Math.floor(a) - X0)]++; d[Math.min(n, Math.ceil(b) - X0 + 1)]--; };
    ws.forEach((w) => add(w.bbox.x0, w.bbox.x1));
    chains.forEach((c) => { add(c.x0, c.x1); add(c.x0, c.x1); add(c.x0, c.x1); }); // 점선 자리는 띠가 될 수 없게
    const lim = Math.max(2, Math.round(0.05 * ok.length));
    let best = null;
    for (let x = 0, run = -1, occ = 0; x <= n; x++) {
      occ += x < n ? d[x] : 0;
      const empty = x < n && occ <= lim;
      if (empty && run < 0) run = x;
      if (!empty && run >= 0) {
        const g0 = X0 + run, g1 = X0 + x - 1, mid = (g0 + g1) / 2;
        if (g1 - g0 >= 1.5 * Hm && mid > X0 + 0.25 * (X1 - X0) && mid < X0 + 0.75 * (X1 - X0) && (!best || g1 - g0 > best[1] - best[0])) best = [g0, g1];
        run = -1;
      }
    }
    if (!best) return { lines, split: 0, gutter: null };
    const [g0, g1] = best;
    if (chains.filter((c) => c.x1 < g0).length < 2 || chains.filter((c) => c.x0 > g1).length < 2) return { lines, split: 0, gutter: null };
    return cutAt(lines, best);
  }

  /** 단 사이 여백 [g0, g1]을 사이에 두고 걸친 줄을 둘로 나눈다(여백에 걸친 낱말이 있는 줄은 그대로) */
  function cutAt(lines, gutter) {
    const [g0, g1] = gutter;
    const out = [];
    let split = 0;
    for (const l of lines) {
      if (!l.bbox || !l.words.length || l.words.some((w) => w.bbox.x1 > g0 && w.bbox.x0 < g1 && /[0-9A-Za-z가-힣]/.test(w.text))) { out.push(l); continue; }
      const mid = (g0 + g1) / 2;
      const left = l.words.filter((w) => (w.bbox.x0 + w.bbox.x1) / 2 < mid), right = l.words.filter((w) => (w.bbox.x0 + w.bbox.x1) / 2 >= mid);
      if (!left.length || !right.length) { out.push(l); continue; }
      const by = baseFn(l), H = textHeight(l);
      const mk = (ws2) => {
        const bb = { x0: Math.min(...ws2.map((w) => w.bbox.x0)), y0: Math.min(...ws2.map((w) => w.bbox.y0)), x1: Math.max(...ws2.map((w) => w.bbox.x1)), y1: Math.max(...ws2.map((w) => w.bbox.y1)) };
        const ys = ws2.map((w) => w.bbox.y1).sort((a, b) => a - b), med = ys[ys.length >> 1];
        // 원래 줄의 기준선이 이 조각의 글자 바닥과 맞지 않으면(두 줄 사이 높이에 있던 오른쪽 단 줄 등) 글자 바닥으로 새로 잡는다
        const baseline = Math.abs(by((bb.x0 + bb.x1) / 2) - med) <= 0.25 * H ? l.baseline : { x0: bb.x0, y0: med, x1: bb.x1, y1: med, has_baseline: true };
        ws2[ws2.length - 1] = { ...ws2[ws2.length - 1], spaceAfter: false };
        return { ...l, words: ws2, bbox: bb, baseline };
      };
      out.push(mk(left), mk(right));
      split++;
    }
    return { lines: out, split, gutter };
  }

  /** 줄 목록의 좌표를 함수로 옮긴다: x → fx(x), y → fy(y) */
  function mapLines(lines, fx, fy) {
    const mv = (b) => b && { ...b, x0: fx(b.x0), y0: fy(b.y0), x1: fx(b.x1), y1: fy(b.y1) };
    return lines.map((l) => ({ ...l, bbox: mv(l.bbox), baseline: mv(l.baseline), words: l.words.map((w) => ({ ...w, bbox: mv(w.bbox), symbols: w.symbols && w.symbols.map((y) => ({ ...y, bbox: mv(y.bbox) })) })) }));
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
      // 점선 바로 옆에 홀로 남은 점 낱말도 점선의 일부로 본다(시험: 'Parameter) . 240'의 '.' — 폭 0인 상자, 신뢰도 55)
      const pitch = c.n > 1 ? (c.x1 - c.x0) / (c.n - 1) : c.size;
      const strayDot = (w) => /^[.,·。・•‧∙:;'`’_]{1,2}$/.test(w.text.trim()) && w.bbox.x1 >= c.x0 - 2 * pitch && w.bbox.x0 <= c.x1 + 2 * pitch;
      for (const l of row) l.words = l.words.filter((w) => { const cx = (w.bbox.x0 + w.bbox.x1) / 2; return !(cx > c.x0 && cx < c.x1) && !strayDot(w); });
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
   * 줄 앞에서 떨어진 번호 찾기: tesseract 가 짧은 번호 열('25', '07' 따위)을 글 영역으로 잡지 않아 목차 오른쪽 단의
   * 항목 번호를 통째로 빠뜨리는 경우가 있다(시험: 실제 목차 8쪽 300 DPI — 25~48 이 어느 글 영역에도 들지 않았고
   * 빠진 곳 찾기는 덩어리 3개·폭 2H 이상만 보므로 두 자리 번호를 못 잡았다). 인식된 줄 바로 왼쪽(2.5H 안)에
   * 줄과 높이가 겹치는(덩어리 높이의 60% 이상) 글자 크기 덩어리가 1~4개, 폭 3H 이하로만 남아 있고, 그 왼쪽 1H 안에
   * 다른 덩어리나 다른 줄 끝이 없을 때 그 자리를 돌려준다. 줄이 이미 숫자로 시작하면 보지 않는다.
   */
  function orphanPrefixes(lines, boxes, chains, max = 80) {
    const ls = lines.filter((l) => l.bbox && l.words.length);
    const R = ls.map((l) => {
      const H = l.bbox.y1 - l.bbox.y0;
      return { x0: l.bbox.x0 - 0.1 * H, x1: l.bbox.x1 + 0.1 * H, y0: l.bbox.y0 - 0.1 * H, y1: l.bbox.y1 + 0.1 * H };
    });
    for (const c of chains || []) R.push({ x0: c.x0 - c.size, x1: c.x1 + c.size, y0: c.y0 - c.size, y1: c.y1 + c.size });
    const claimed = (b) => {
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      return R.some((r) => cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1);
    };
    const un = boxes.filter((b) => !claimed(b));
    const yov = (a, b) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    const out = [];
    for (const l of ls) {
      if (/^[0-9]/.test(l.words[0].text.trim())) continue;
      // 줄 높이: 낱말 상자 높이의 중앙값(괄호·아래 내림 글자로 줄 상자가 커지는 것을 줄인다)
      const hs = l.words.filter((w) => w.bbox).map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
      const H = hs.length ? hs[hs.length >> 1] : l.bbox.y1 - l.bbox.y0;
      const near = un.filter((b) => {
        const bh = b.y1 - b.y0 + 1;
        return b.x1 < l.bbox.x0 && l.bbox.x0 - b.x1 <= 2.5 * H && bh >= 0.4 * H && bh <= 1.3 * H && yov(b, l.bbox) >= 0.6 * bh;
      }).sort((a, b) => b.x1 - a.x1);
      if (!near.length) continue;
      const c = { x0: near[0].x0, y0: near[0].y0, x1: near[0].x1, y1: near[0].y1 };
      let n = 1;
      for (const b of near.slice(1)) {
        if (c.x0 - b.x1 > 0.6 * H) break;
        c.x0 = Math.min(c.x0, b.x0); c.y0 = Math.min(c.y0, b.y0); c.x1 = Math.max(c.x1, b.x1); c.y1 = Math.max(c.y1, b.y1);
        n++;
      }
      if (n > 4 || c.x1 - c.x0 > 3 * H) continue;
      // 더 왼쪽에 이어진 덩어리가 있으면 번호가 아니라 빠진 글의 일부다(빠진 곳 찾기가 맡는다)
      if (un.some((b) => b.x1 < c.x0 && c.x0 - b.x1 <= H && yov(b, c) > 0 && b.y1 - b.y0 + 1 >= 0.4 * H)) continue;
      if (ls.some((o) => o !== l && o.bbox.x1 <= c.x0 + 0.2 * H && c.x0 - o.bbox.x1 <= H && yov(o.bbox, c) >= 0.5 * (c.y1 - c.y0))) continue;
      out.push({ line: l, bbox: c, H, n, gap: l.bbox.x0 - c.x1 });
    }
    return out.slice(0, max);
  }

  /**
   * 조각난 글줄 찾기: 한 글줄을 tesseract 가 여러 줄로 쪼개고, 그 사이 글자 하나를 위아래 두 조각으로 갈라 읽는 경우가 있다
   * (예: '번호는 444' 의 '는' → '느' + '는', 시험으로 확인). 서로 맞닿은(가로 간격 ≤ 큰 쪽 높이) 줄들 가운데
   * 글자 높이 범위가 절반 이상 겹치는 것을 한 행으로 묶고, 그 안에 키가 작은 조각(행 높이의 75% 미만)이 있는 행만 돌려준다.
   * 작은 조각이 없으면 mergeFragments 가 잇는다.
   */
  function fragmentedRows(lines, gutter) {
    const ls = lines.filter((l) => l.bbox && l.words.length);
    // 단 사이 여백을 사이에 둔 줄끼리는 묶지 않는다(시험: 왼쪽 단 '대수선 265'와 오른쪽 단 '34 연소가스 …'를 한 행으로 묶어
    // 두 단을 한 줄로 다시 읽음 → '대수선 265'가 'i 205'가 됨)
    const gm = gutter ? (gutter[0] + gutter[1]) / 2 : null;
    const H = (l) => l.bbox.y1 - l.bbox.y0;
    const par = ls.map((_, k) => k);
    const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    for (let a = 0; a < ls.length; a++) for (let b = a + 1; b < ls.length; b++) {
      const A = ls[a].bbox, B = ls[b].bbox, hm = Math.max(H(ls[a]), H(ls[b]));
      const gx = Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1);
      if (gx > hm) continue;
      if (gm != null && ((A.x1 <= gm && B.x0 >= gm) || (B.x1 <= gm && A.x0 >= gm))) continue;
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

  /* ---------- 언어 다시 확인: '한국어+영어' 결과(A)를 '한국어만'(K)·'영어만'(E) 결과와 글자 위치로 맞춰 보기 ----------
   * tesseract 는 낱말마다 바로 앞 낱말에 쓴 언어를 먼저 써 보고, 결과가 받아들일 만하면 다른 언어를 시도하지 않는다
   * (tesseract 원문 src/ccmain/control.cpp classify_word_and_language). 그래서 영어 다음의 한글을 영어로 읽거나
   * ('연소할'→'HASH'), '화재저항(Fire' 처럼 괄호로 붙은 덩어리에서 한쪽 언어를 버린다('(Fire'→'(타6').
   * 같은 영역을 '한국어만'으로 읽으면 한글이, '영어만'으로 읽으면 영어·숫자가 바르게 나온다(시험으로 확인).
   * 그래서 미심쩍은 조각이 있는 자리만, 세 결과의 조각을 글자 위치(tesseract 가 주는 글자별 상자)로 맞춰
   * 더 확실한 조각들로 그 자리를 다시 채운다. */
  const HANGUL = /[가-힣]/;
  const JAMO = /[ㄱ-ㆎ]/;
  const LETTER = /[A-Za-z가-힣ㄱ-ㆎ]/;
  const hangulRatio = (s) => {
    const ls = Array.from(s).filter((ch) => LETTER.test(ch));
    return ls.length ? ls.filter((ch) => HANGUL.test(ch)).length / ls.length : 0;
  };
  const hasLatin = (s) => /[A-Za-z]/.test(s);
  // 영문자와 숫자·기호가 뒤섞인 찌꺼기('3tAH7tZ', 'E7|24', 'Z2{A|')
  const junkLatin = (s) => hasLatin(s) && /[0-9|{}[\]<>=&§$#@!\\/~^*_+]/.test(s);
  // 인쇄된 글에서 거의 나오지 않는, 잘못 읽을 때 잘 생기는 기호('29?4', '시험<5', '4<8 『')
  const ODD = /[?|{}[\]<>=§$#@!\\~^*_『』「」【】〔〕]/;
  // 영어 전용 결과로 받아들일 꼴: 영문자·숫자와 흔한 문장부호만
  const CLEAN_EN = /^[A-Za-z0-9.,:;'’\-–−/&%]+$/;

  /**
   * 한글 낱말 셋 중 둘(다수결) 준비: 줄(line, 한국어+영어 결과를 고친 것)과 '한국어만' 읽은 줄(kor)에서
   * 같은 자리(가로로 70% 넘게 겹침)의 한글 낱말이 글자 수는 같은데 다르게 읽힌 곳을 찾는다.
   * 시험(실제 목차 8·10쪽): '내화채움구소'·'방폭구소'(한국어+영어) ↔ '구조'(한국어만), 글자 신뢰도는 양쪽 모두 98~99라
   * 신뢰도로는 가를 수 없다. 기록된 시험 자료에서 둘이 엇갈린 7곳 중 한국어만이 맞은 곳 4, 한국어+영어가 맞은 곳 1
   * ('자동방화셔터' ↔ '셔트')이라 어느 한쪽을 늘 믿을 수 없어, 배율을 바꿔 처음과 같은 '한국어+영어'로 한 번 더 읽어 다수결로 정한다(app.js).
   * 반환: [{ wi, a, k }] (wi: line.words 번호, a·k: 앞뒤 문장부호를 뺀 한글 부분)
   */
  function hangulDisagreements(line, kor) {
    const out = [];
    if (!kor || !kor.words) return out;
    const kt = spaceTokens(kor);
    for (const t of spaceTokens(line)) {
      const a = hangulCore(t.text);
      if (!a) continue;
      const k = overlapToken(t, kt);
      const kc = k && hangulCore(k.text);
      if (!kc || kc === a || kc.length !== a.length) continue;
      // 다른 글자 자리의 낱말 신뢰도(그 글자가 든 tesseract 낱말의 신뢰도, 자리 가운데 가장 낮은 값)
      const diff = Array.from(a).map((ch, j) => (ch !== kc[j] ? j : -1)).filter((j) => j >= 0);
      const at = (ln, tok, core) => {
        const ws = tok.ws.map((i) => ln.words[i]), parts = ws.map((w) => String(w.text || '').trim()), p = parts.join('').indexOf(core);
        return Math.min(...diff.map((j) => { let q = p + j, n = 0; while (n < parts.length - 1 && q >= parts[n].length) q -= parts[n++].length; return ws[n].confidence || 0; }));
      };
      out.push({ ws: t.ws, a, k: kc, aC: at(line, t, a), kC: at(kor, k, kc) });
    }
    return out;
  }
  // 띄어쓰기 단위 묶음(tesseract 는 한글을 한 글자씩 낱말로 내놓기도 한다 — 시험: '방폭구소'가 '방'·'폭'·'구'·'소' 네 낱말)
  // 반환 [{ ws: [낱말 번호], text, bbox: {x0, x1} }] — 점선 점 글자가 든 묶음은 뺀다
  function spaceTokens(line) {
    const out = [];
    let cur = null;
    line.words.forEach((w, i) => {
      if (!cur) cur = { ws: [], text: '', bbox: null, leader: false };
      cur.ws.push(i); cur.text += String(w.text || '').trim(); cur.leader = cur.leader || !!w.leader;
      if (w.bbox) cur.bbox = cur.bbox ? { x0: Math.min(cur.bbox.x0, w.bbox.x0), x1: Math.max(cur.bbox.x1, w.bbox.x1) } : { x0: w.bbox.x0, x1: w.bbox.x1 };
      if (w.spaceAfter || i === line.words.length - 1) { out.push(cur); cur = null; }
    });
    return out.filter((t) => t.bbox && !t.leader);
  }
  // 앞뒤 문장부호를 뺀 한글 부분(2글자 이상, 한글만일 때)
  function hangulCore(t) {
    const c = String(t || '').replace(/^[^가-힣]+|[^가-힣]+$/g, '');
    return c.length >= 2 && /^[가-힣]+$/.test(c) ? c : '';
  }
  // 묶음 t 와 가로로 가장 많이 겹치는 묶음(겹침이 둘 중 넓은 폭의 70% 이상일 때만)
  function overlapToken(t, list) {
    let best = null, bo = 0;
    for (const k of list) {
      const o = Math.min(t.bbox.x1, k.bbox.x1) - Math.max(t.bbox.x0, k.bbox.x0);
      if (o > bo) { bo = o; best = k; }
    }
    return best && bo >= 0.7 * Math.max(t.bbox.x1 - t.bbox.x0, best.bbox.x1 - best.bbox.x0) ? best : null;
  }
  /** 다수결 적용: k2(배율을 바꿔 한 번 더 읽은 줄)의 같은 자리 묶음이 '한국어만' 결과와 같으면 그쪽으로 바꾼다.
   *  k2 가 한국어+영어 결과와 같거나 둘 다와 다르면 그대로 둔다. 글자 수가 같으므로 글자 자리대로 각 낱말에 나눠 넣는다.
   *  반환 { line, changed } */
  function applyHangulVotes(line, dis, k2) {
    let changed = 0;
    const words = line.words.slice(), k2t = k2 ? spaceTokens(k2) : [];
    for (const d of dis) {
      const ws = d.ws.map((i) => words[i]);
      const bb = ws.filter((w) => w.bbox);
      if (!bb.length) continue;
      const v = overlapToken({ bbox: { x0: Math.min(...bb.map((w) => w.bbox.x0)), x1: Math.max(...bb.map((w) => w.bbox.x1)) } }, k2t);
      // 셋째 읽기가 '한국어만'과 같고, 다른 글자 자리에서 '한국어만'의 낱말 신뢰도가 원래보다 높을 때만 바꾼다
      // (시험: 맞게 바뀐 '구소'→'구조' 83→95·91→96, 바뀌면 안 되는 '저수량을'→'울' 79→66·'적용기준'→'순' 79→0)
      if (!v || hangulCore(v.text) !== d.k || !(d.kC > d.aC)) continue;
      const parts = ws.map((w) => String(w.text || '').trim()), T = parts.join(''), p = T.indexOf(d.a);
      if (p < 0) continue;
      const T2 = T.slice(0, p) + d.k + T.slice(p + d.a.length);
      let off = 0;
      d.ws.forEach((wi, j) => {
        const n = parts[j].length, t2 = T2.slice(off, off + n);
        off += n;
        if (t2 === parts[j]) return;
        const w = words[wi], cs = Array.from(t2);
        const sy = w.symbols && w.symbols.length === cs.length ? w.symbols.map((y, q) => ({ ...y, text: cs[q] })) : undefined;
        words[wi] = { ...w, text: t2, symbols: sy };
      });
      changed++;
    }
    return { line: changed ? { ...line, words } : line, changed };
  }

  /** 줄을 띄어쓰기 단위로 나누고 괄호 '(' ')' 에서 한 번 더 나눈 조각 목록.
   *  글자 좌표는 tesseract 가 준 글자별 상자(symbols), 없으면 낱말 폭을 글자 수로 나눈 값. */
  function pieces(line) {
    const out = [];
    let tok = [];
    const toks = [];
    line.words.forEach((w, i) => {
      tok.push(w);
      if (w.spaceAfter || i === line.words.length - 1) { toks.push(tok); tok = []; }
    });
    toks.forEach((ws, ti) => {
      const chars = [];
      for (const w of ws) {
        const cs = Array.from(w.text.trim()), b = w.bbox, n = Math.max(1, cs.length);
        const sy = (w.symbols || []).filter((y) => y.text && y.text.trim() && y.bbox);
        const useSy = sy.length === cs.length && sy.every((y, j) => y.text.trim() === cs[j]);
        const wh = HANGUL.test(w.text);
        cs.forEach((ch, j) => chars.push(useSy
          ? { ch, conf: sy[j].confidence == null ? w.confidence || 0 : sy[j].confidence, wc: w.confidence || 0, wh, sy: true, x0: sy[j].bbox.x0, x1: sy[j].bbox.x1, y0: b.y0, y1: b.y1 }
          : { ch, conf: w.confidence || 0, wc: w.confidence || 0, wh, x0: b.x0 + ((b.x1 - b.x0) * j) / n, x1: b.x0 + ((b.x1 - b.x0) * (j + 1)) / n, y0: b.y0, y1: b.y1 }));
      }
      toks[ti].chars = chars;
    });
    // 글자 상자는 어림값이라 가끔 터무니없이 넓다(시험: 한국어만 결과 '혹' 상자가 뒤의 '(Fire'까지 130화소).
    // 가로쓰기에서 글자 상자가 다음 글자의 오른끝을 넘거나 앞 글자의 왼끝보다 앞서면 이웃 글자 경계에서 자른다(줄 전체에서)
    const all = toks.flatMap((ws) => ws.chars);
    for (let k = 0; k + 1 < all.length; k++) if (all[k].x1 > all[k + 1].x1) all[k].x1 = Math.max(all[k].x0 + 1, all[k + 1].x0);
    for (let k = 1; k < all.length; k++) if (all[k].x0 < all[k - 1].x0) all[k].x0 = Math.min(all[k].x1 - 1, all[k - 1].x1);
    // 숫자 글자 상자가 그 줄 숫자 폭(중앙값)의 1.6배를 넘으면 여러 글자를 숫자 하나로 읽은 것으로 본다
    // (시험: '(Fire'의 're'를 '6' 하나로 읽음 — 상자 폭 28화소, 같은 줄 숫자 중앙값 16화소)
    const dw = toks.flatMap((ws) => ws.chars.filter((c) => c.sy && /[0-9]/.test(c.ch)).map((c) => c.x1 - c.x0)).sort((x, y) => x - y);
    const dmed = dw.length >= 3 ? dw[dw.length >> 1] : 0;
    toks.forEach((ws, ti) => {
      const chars = ws.chars;
      if (dmed) for (const c of chars) if (c.sy && /[0-9]/.test(c.ch) && c.x1 - c.x0 > 1.6 * dmed) c.wide = true;
      let buf = [], first = true;
      const flush = (kind) => {
        if (!buf.length) return;
        out.push({
          kind, t: buf.map((c) => c.ch).join(''), conf: buf.reduce((a, c) => a + c.conf, 0) / buf.length,
          minConf: Math.min(...buf.map((c) => c.conf)), wconf: Math.min(...buf.map((c) => c.wc)),
          x0: Math.min(...buf.map((c) => c.x0)), x1: Math.max(...buf.map((c) => c.x1)),
          y0: Math.min(...buf.map((c) => c.y0)), y1: Math.max(...buf.map((c) => c.y1)),
          mids: buf.map((c) => (c.x0 + c.x1) / 2), sp: first && ti > 0, bot: first, tok: ti, chars: buf,
        });
        first = false; buf = [];
      };
      const n0 = out.length;
      for (const c of chars) {
        if (c.ch === '(' || c.ch === ')') { flush('t'); buf = [c]; flush(c.ch); } else buf.push(c);
      }
      flush('t');
      if (out.length > n0) out[out.length - 1].eot = true; // 띄어쓰기 단위의 마지막 조각
    });
    return out;
  }

  /** '한국어+영어' 결과의 조각이 미심쩍은가(다시 읽어 맞춰 볼 자리) */
  function badPiece(p) {
    if (p.kind !== 't') return false;
    const t = p.t, n = Array.from(t).length;
    if (p.minConf < 50) return true; // 아주 자신 없는 글자가 있음
    if (JAMO.test(t)) return true; // 홑자모('312'→'ㅋ 12')
    if (ODD.test(t)) return true; // '29?4', '시험<5', 홀로 남은 '『'
    if (hasLatin(t) && (p.conf < 85 || junkLatin(t))) return true; // 'HASH', 'SHARKS', 'E7|24'
    if (HANGUL.test(t) && hasLatin(t)) return true; // 한 조각에 한글과 영문이 붙음
    if (HANGUL.test(t) && /[0-9]/.test(t) && p.conf < 80) return true; // '화재가혹도6', '마6'
    // 한 조각에 한글과 숫자·영문이 붙었고 그 한글 낱말의 tesseract 낱말 신뢰도가 50 미만(글자 신뢰도는 높아도)
    // (실제 목차 스캔: '(Fire'→'(바6' — '바' 글자 87·낱말 15. 시험 기록에서 낱말 신뢰도 50 미만 한글 낱말 19개 가운데
    // 맞게 읽은 '은'·'원'·'출' 등은 모두 한글만인 띄어쓰기 단위 안에 있었음)
    if (/[0-9A-Za-z]/.test(t) && p.chars && p.chars.some((c) => c.wh && c.wc < 50 && HANGUL.test(c.ch))) return true;
    if (/^[0-9]+[/\\]$|^[/\\][0-9]+$/.test(t)) return true; // 숫자에 빗금만 붙음(실제 스캔: '07'→'0/')
    if (!HANGUL.test(t) && n >= 2 && p.conf < 60) return true;
    // 한글 없는 낱말인데 tesseract 낱말 신뢰도가 50 미만(글자마다는 높아도): 시험 자료 3쪽에서 이런 낱말 22개 가운데
    // 맞게 읽은 것은 쪽 번호 '321' 1개뿐(나머지는 '/5', 'Haim', '(『6' 같은 찌꺼기)
    if (p.chars && p.chars.some((c) => !c.wh && c.wc < 50 && /[^\s.,·]/.test(c.ch))) return true;
    if (p.chars && p.chars.some((c) => c.wide)) return true; // 숫자 상자가 지나치게 넓음
    if (/[가-힣]\.[가-힣]/.test(t)) return true; // 한글 사이에 띄어쓰기 대신 점('외벽.마감재료' — 잡음 점)
    return false;
  }

  /** 다시 읽을 만한 줄인가: 미심쩍은 조각이 있거나, 한글이 든 줄(korPage 면 한국어 위주 쪽의 모든 줄)에서 괄호 밖에 영문 낱말이 있거나
   *  (한글을 높은 신뢰도로 영문으로 잘못 읽는 경우: '방화댐퍼'→'WEEE' — 시험으로 확인. 괄호 안 영어는 보통 진짜 영어),
   *  점선 행(목차)이라 쪽 번호를 맞춰 볼 줄(chains 를 주면). */
  function suspectLatin(line, chains, korPage) {
    const ps = pieces({ words: line.words.filter((w) => !w.leader) });
    if (ps.some(badPiece)) return true;
    if (korPage || ps.some((p) => p.kind === 't' && HANGUL.test(p.t))) {
      let depth = 0;
      for (const p of ps) {
        if (p.kind === '(') depth++; else if (p.kind === ')') depth = Math.max(0, depth - 1);
        else if (!depth && /[A-Za-z]{2}/.test(p.t)) return true;
      }
    }
    return !!(chains && chains.length && chains.some((c) => onRow(line, c)) && ps.some((p) => /^[0-9]+$/.test(p.t)));
  }

  /** 다른 언어로 다시 읽은 조각을 그 자리에 쓸 수 있는가 */
  function okAlt(p, kind) {
    if (p.kind !== 't') return p.conf >= 50; // 괄호
    const t = p.t;
    // 숫자(쪽 번호, '2.1.1' 같은 조항 번호)는 어느 쪽 결과든(시험: '2.1.1에'를 한국어만 결과만 바르게 읽음)
    if (/^[0-9]+([.,][0-9]+)*$/.test(t)) return p.conf >= 80 && p.minConf >= 60;
    if (kind === 'kor') {
      const cs = Array.from(t).filter((ch) => !/[.,·:;'"’“”\-–−~]/.test(ch));
      const share = cs.length ? cs.filter((ch) => HANGUL.test(ch)).length / cs.length : 0;
      return share >= 0.6 && !hasLatin(t) && !JAMO.test(t) && !ODD.test(t) && p.conf >= 70 && p.minConf >= 40;
    }
    return CLEAN_EN.test(t) && p.conf >= 80 && p.minConf >= 50;
  }

  /** 다른 결과의 조각을 글자 종류(한글 / 영문·숫자 / 그 밖의 기호)가 바뀌는 곳에서 나눈다.
   *  한국어 전용 결과가 '시험(KS'를 '시험”0<5『' 한 덩어리로 읽어도 '시험'은 쓸 수 있게(시험으로 확인). */
  const cls = (ch) => (/[가-힣ㄱ-ㆎ]/.test(ch) ? 'H' : /[A-Za-z0-9]/.test(ch) ? 'L' : 'P');
  function subPieces(p) {
    if (p.kind !== 't' || !p.chars || p.chars.length < 2) return [p];
    const out = [];
    let buf = [p.chars[0]];
    const flush = (first, last) => out.push({
      ...p, t: buf.map((c) => c.ch).join(''), conf: buf.reduce((a, c) => a + c.conf, 0) / buf.length,
      minConf: Math.min(...buf.map((c) => c.conf)), wconf: Math.min(...buf.map((c) => c.wc)),
      x0: Math.min(...buf.map((c) => c.x0)), x1: Math.max(...buf.map((c) => c.x1)), mids: buf.map((c) => (c.x0 + c.x1) / 2),
      sp: first ? p.sp : false, bot: first ? p.bot : false, eot: last ? p.eot : false, chars: buf,
    });
    for (let k = 1; k < p.chars.length; k++) {
      const a = cls(p.chars[k - 1].ch), b = cls(p.chars[k].ch);
      // 영문·숫자 사이의 '-' '.' ',' 같은 이음 기호는 가르지 않는다('13784-1', 'U.S.')
      // 영문 대문자들 뒤에 '대문자+소문자'로 시작하는 낱말이 붙어 있으면 그 사이도 가른다
      // (실제 목차 스캔: 영어만 결과가 '화재저항(Fire'를 'EHFire' 한 덩어리로 읽음 → 'EH' + 'Fire')
      const capStart = /[A-Z]/.test(p.chars[k - 1].ch) && /[A-Z]/.test(p.chars[k].ch) && k + 1 < p.chars.length && /[a-z]/.test(p.chars[k + 1].ch);
      if (capStart || (a !== b && !(b === 'P' && a === 'L' && k + 1 < p.chars.length && cls(p.chars[k + 1].ch) === 'L' && /[-–−.,'’/]/.test(p.chars[k].ch)) && !(a === 'P' && b === 'L' && k >= 2 && cls(p.chars[k - 2].ch) === 'L' && /[-–−.,'’/]/.test(p.chars[k - 1].ch)))) { flush(out.length === 0, false); buf = []; }
      buf.push(p.chars[k]);
    }
    flush(out.length === 0, true);
    return out;
  }

  const sameish = (p, q) => { // 두 조각이 거의 같은 자리인가(겹친 폭이 둘 다의 70% 이상)
    const ov = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
    return ov >= 0.7 * Math.max(p.x1 - p.x0, q.x1 - q.x0);
  };

  /**
   * a: 한국어+영어로 읽은 줄. alts: [{ line, kind: 'kor' | 'eng' }] 같은 영역을 한 언어로만 다시 읽은 줄들.
   * 미심쩍은 조각이 이어진 자리마다, 다른 결과의 '쓸 수 있는' 조각들로 그 자리를 빈틈·겹침 없이 덮는 조합 가운데
   * 신뢰도×폭 합이 가장 큰 것을 찾아, 원래 조각들보다 확실하면 바꾼다. 미심쩍지 않은 한글 조각은 한국어 전용
   * 조각이 같은 자리에서 훨씬(10 넘게) 확실할 때만 바꾼다.
   * 반환: { line, changed } — 바꾼 곳이 없으면 a 그대로.
   */
  function mergeReadings(a, alts, korPage) {
    const pa = pieces(a);
    if (!pa.length) return { line: a, changed: 0 };
    const H = Math.max(1, a.bbox ? a.bbox.y1 - a.bbox.y0 : Math.max(...pa.map((p) => p.y1 - p.y0)));
    const cands = [], allAlt = [];
    for (const { line, kind } of alts) {
      if (!line || !line.words || !line.words.length) continue;
      let k = 0;
      for (const p of pieces(line)) {
        allAlt.push({ ...p, src: kind });
        for (const q of subPieces(p)) { if (okAlt(q, kind)) cands.push({ ...q, src: kind, idx: k }); k++; }
      }
    }
    // 한국어 모델은 영어 낱말을 숫자로 읽기도 한다(시험: 'calculation'→'2031041310', 신뢰도 95). 원래 결과가 그 자리를
    // 멀쩡한 영어 낱말(영문자 2개 이상, 신뢰도 80 이상)로 읽었으면 한국어 결과의 숫자 조각은 쓰지 않는다.
    // (영어만 결과는 기준으로 쓰지 않는다: 한글을 영문 찌꺼기로 읽은 'AZ'가 한국어 결과의 바른 '제1조'의 '1'을 가림)
    const latinW = pa.filter((p) => p.kind === 't' && /[A-Za-z]{2}/.test(p.t) && CLEAN_EN.test(p.t) && p.conf >= 80);
    for (let k = cands.length - 1; k >= 0; k--) {
      const c = cands[k];
      if (c.src === 'kor' && /^[0-9.,]+$/.test(c.t) && latinW.some((q) => Math.min(c.x1, q.x1) - Math.max(c.x0, q.x0) >= 0.5 * Math.max(1, c.x1 - c.x0))) cands.splice(k, 1);
    }
    cands.sort((p, q) => p.x0 - q.x0 || p.x1 - q.x1);
    const inkA = pa.flatMap((p) => p.mids);
    // 점수에 쓰는 폭: 괄호는 줄 높이의 35%까지만 친다. tesseract 의 괄호 상자는 때로 아주 넓다
    // (시험: 한국어만 결과 '(' 상자 24화소(줄 높이 28) — 영어만 결과 '(' 는 8화소. 넓은 '(' 덕에 '(티6'이 '(Fire'를 이김)
    const sw = (p) => (p.kind === '(' || p.kind === ')' ? Math.min(Math.max(1, p.x1 - p.x0), 0.35 * H) : Math.max(1, p.x1 - p.x0));
    const wScore = (ps) => ps.reduce((s, p) => s + (p.conf - 60) * sw(p), 0);
    // 모든 결과(원래·한국어만·영어만)의 글자 가운데 자리(괄호는 넣고 작은 문장부호는 뺌 — 잡음 점일 수 있음)
    // (시험: '시험'과 'KS' 사이 '(' 자리를 빈 틈으로 쳐서 '('를 건너뛴 '시험KS'가 이김)
    const charMids = pa.concat(cands).flatMap((p) => (p.chars || []).filter((c) => /[^\s.,·:;'’`"]/.test(c.ch)).map((c) => (c.x0 + c.x1) / 2));
    // 틈 a~b 에 어느 결과의 글자도 없는가(틈 양끝 줄 높이 15%는 뺌 — 글자 상자가 결과마다 조금씩 어긋남)
    // (시험: 한국어만 결과 '5'('KS'의 'S' 자리)가 영어만 결과가 'K'(99)로 읽은 자리를 틈으로 쳐서 '(KS'를 이김)
    const gapFree = (a, b) => !charMids.some((x) => x > a + 0.15 * H && x < b - 0.15 * H);
    // 이어 붙인 조각들의 점수: 조각 사이 띄어쓰기 틈(줄 높이의 60% 안, 어느 결과의 글자도 없는 틈)도 덮은 것으로 친다
    // (시험: 'KS F 8414'가 낱말 사이 틈 때문에 그 자리를 한 덩어리로 읽은 '<5.68414'보다 점수가 낮게 나옴)
    const wScoreCh = (ps) => ps.reduce((s, p, k) => {
      const nx = ps[k + 1], gap = nx ? nx.x0 - p.x1 : 0;
      return s + (p.conf - 60) * (sw(p) + (gap > 0 && gap <= 0.6 * H && gapFree(p.x1, nx.x0) ? gap : 0));
    }, 0);
    const avg = (ps) => ps.reduce((s, p) => s + p.conf * Math.max(1, p.x1 - p.x0), 0) / Math.max(1, ps.reduce((s, p) => s + Math.max(1, p.x1 - p.x0), 0));
    const text = (ps) => ps.map((p, i) => (i && p.sp ? ' ' : '') + p.t).join('');
    // 다시 맞춰 볼 조각: 꼴로 보아 틀린 조각 + 한글이 든 줄에서 괄호 밖 영문 낱말
    const hasH = korPage || pa.some((p) => p.kind === 't' && HANGUL.test(p.t));
    let depth = 0;
    const opens = [];
    const bad = pa.map((p, k) => {
      if (p.kind === '(') { depth++; opens.push(k); return false; }
      if (p.kind === ')') { depth = Math.max(0, depth - 1); opens.pop(); return false; }
      return badPiece(p) || (hasH && !depth && /[A-Za-z]{2}/.test(p.t));
    });
    // 닫히지 않은 '(' 가 있고 다른 결과가 그 뒤에 ')' 를 읽었으면(제 글자 조각에 붙은 것), 그 ')' 바로 앞의 조각을 다시 맞춰 본다
    // (실제 목차 스캔: '구조(소방법) 278'을 원래 결과만 '구조(소방법 278'로 읽음 — 한국어만 결과는 ')'까지 읽음)
    if (opens.length) {
      const o = pa[opens[opens.length - 1]];
      const att = (q) => cands.some((r) => r.kind === 't' && r.src === q.src && r.tok === q.tok && r.x1 <= q.x0 + 0.5 * H);
      const cp = cands.filter((q) => q.kind === ')' && q.x0 > o.x1 && att(q)).sort((x, y) => x.x0 - y.x0)[0];
      if (cp) {
        let kk = -1;
        for (let k = opens[opens.length - 1] + 1; k < pa.length; k++) {
          const p = pa[k];
          if (p.kind === 't' && p.x1 <= cp.x1 + 0.2 * H && p.x1 >= cp.x0 - H) kk = k;
        }
        if (kk >= 0) bad[kk] = true;
      }
    }
    const out = [];
    let changed = 0, i = 0;
    while (i < pa.length) {
      const p = pa[i];
      if (!bad[i]) {
        const k = p.kind === 't' && HANGUL.test(p.t) && !hasLatin(p.t) ? cands.find((c) => c.src === 'kor' && c.kind === 't' && HANGUL.test(c.t) && sameish(c, p)) : null;
        // 숫자(쪽 번호 등): 한국어만·영어만 두 결과가 같은 자리에서 똑같이, 확실하게(90 이상) 다르게 읽으면 그쪽을 따른다(셋 중 둘)
        const dk = /^[0-9]+$/.test(p.t) && cands.find((c) => c.src === 'kor' && /^[0-9]+$/.test(c.t) && c.t !== p.t && c.conf >= 90 && sameish(c, p));
        const de = dk && cands.find((c) => c.src === 'eng' && c.t === dk.t && c.conf >= 90 && sameish(c, p));
        // 낱말로는 셋이 다 달라도('260'·'2609'·'269') 글자 자리마다 두 결과가 똑같이, 확실하게(90 이상) 다르게 읽으면
        // 그 글자를 따른다. 그렇게 고친 숫자가 두 결과 가운데 하나와 똑같을 때만 바꾼다(시험: 쪽 번호 269의 9를 원래 결과만 0으로 읽음)
        let dv = null;
        if (!k && !de && /^[0-9]+$/.test(p.t) && p.chars) {
          const pick = (src, a) => {
            let b = null, bo = 0;
            for (const q of cands) if (q.src === src && q.chars) for (const c of q.chars) if (/[0-9]/.test(c.ch)) {
              const o = Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0);
              if (o > bo) { bo = o; b = c; }
            }
            return b && bo >= 0.5 * Math.max(1, Math.min(a.x1 - a.x0, b.x1 - b.x0)) ? b : null;
          };
          const t = p.chars.map((a) => {
            const kc = pick('kor', a), ec = pick('eng', a);
            return kc && ec && kc.ch === ec.ch && kc.conf >= 90 && ec.conf >= 90 ? kc.ch : a.ch;
          }).join('');
          if (t !== p.t) dv = cands.find((c) => c.t === t && c.conf >= 90 && sameish(c, p)) || null;
        }
        if (k && k.conf > p.conf + 10 && k.t !== p.t) { out.push({ ...k, sp: p.sp, keepSp: true }); changed++; }
        else if (de) { out.push({ ...de, sp: p.sp, keepSp: true, wconf: Math.min(dk.wconf, de.wconf) }); changed++; }
        else if (dv) { out.push({ ...dv, sp: p.sp, keepSp: true }); changed++; }
        else out.push({ ...p, keepSp: true });
        i++; continue;
      }
      // 미심쩍은 조각이 이어진 구간. 그 자리를 덮는 다른 결과의 조각이 이웃 조각까지 걸치면 이웃도 구간에 넣는다
      let j = i;
      while (j < pa.length && bad[j]) j++;
      let rx0 = pa[i].x0, rx1 = pa[j - 1].x1;
      for (let grow = true; grow;) {
        grow = false;
        // 구간과 겹치는 후보: 제 폭의 30% 이상이 구간 안이거나, 구간의 미심쩍은 조각 하나를 절반 넘게 덮음
        const over = cands.filter((c) => Math.min(c.x1, rx1) - Math.max(c.x0, rx0) >= 0.3 * Math.max(1, c.x1 - c.x0) ||
          pa.slice(i, j).some((q, k) => bad[i + k] && Math.min(c.x1, q.x1) - Math.max(c.x0, q.x0) >= 0.5 * Math.max(1, q.x1 - q.x0)));
        const nx = pa[j];
        if (nx && over.some((c) => Math.min(c.x1, nx.x1) - Math.max(c.x0, nx.x0) >= 0.5 * Math.max(1, nx.x1 - nx.x0))) { j++; rx1 = Math.max(rx1, nx.x1); grow = true; }
        const pv = out[out.length - 1];
        if (pv && pv.keepSp && pv.src === undefined && i > 0 && over.some((c) => Math.min(c.x1, pv.x1) - Math.max(c.x0, pv.x0) >= 0.5 * Math.max(1, pv.x1 - pv.x0))) { out.pop(); i--; rx0 = Math.min(rx0, pa[i].x0); grow = true; }
      }
      const run = pa.slice(i, j);
      const tol = 0.5 * H;
      // 빈틈 검사에 쓸 원래 결과의 글자: 미심쩍은 구간 안의 작은 문장부호(잡음 점일 수 있음)는 빼고
      // (시험: '(KS F'의 띄어쓰기 자리를 '.'으로 읽어 'KS'·'F'를 잇지 못함)
      const runPunct = new Set(run.flatMap((q) => q.kind === 't' ? q.chars.filter((c) => /^[.,·:;'’`"]$/.test(c.ch)).map((c) => (c.x0 + c.x1) / 2) : []));
      const ink = runPunct.size ? inkA.filter((x) => !runPunct.has(x)) : inkA;
      // 구간 앞에서 열린 괄호가 있는가(원래 결과 기준)
      let open0 = 0;
      for (let k = 0; k < i; k++) { if (pa[k].kind === '(') open0++; else if (pa[k].kind === ')') open0 = Math.max(0, open0 - 1); }
      // 후보: 구간 근처에 있고, 구간 밖 이웃 조각(그대로 둘 조각)과는 자기 폭의 30% 넘게 겹치지 않는 것
      const nb = [pa[i - 1], pa[j]].filter(Boolean);
      // 원래 결과의 미심쩍은 조각과 글자가 똑같고 자기도 미심쩍은 후보는 이어 붙이기 점수에서 신뢰도를 70까지만 친다 — 같은 틀린 읽기를
      // 되풀이할 뿐이라 다른 읽기와 다툴 근거가 못 된다(다른 후보가 없으면 그대로 쓰인다: 뒤의 마침표를 붙이는 데 필요)
      // (실제 목차 10쪽: '폭굉(Detonation)'의 '폭굉'을 한국어+영어·영어만 모두 'Z2'(낱말 신뢰도 14·36)로 읽음. 앞 낱말이 영어라
      //  같은 언어로 굳은 것인데, 더 넓은 'Z2' 상자가 폭 점수로 한국어만의 '폭굉'(98)을 이겼다)
      const sameBad = (c) => c.kind === 't' && badPiece(c) && run.some((q) => q.kind === 't' && q.t === c.t &&
        Math.min(c.x1, q.x1) - Math.max(c.x0, q.x0) >= 0.5 * Math.max(1, Math.min(c.x1 - c.x0, q.x1 - q.x0)));
      const C = cands.filter((c) => c.x0 >= rx0 - 0.8 * H && c.x1 <= rx1 + 0.8 * H &&
        nb.every((q) => Math.min(c.x1, q.x1) - Math.max(c.x0, q.x0) <= 0.3 * Math.max(1, c.x1 - c.x0)))
        .map((c) => (sameBad(c) ? { ...c, dc: Math.min(c.conf, 70) } : c));
      const dpc = (c) => (c.dc !== undefined ? c.dc : c.conf);
      // 조각 f 가 제 결과에서 '(' 바로 뒤에 붙어 있었는가('(Fire') — 그 '('는 아래에서 살린다
      const sibParen = (f) => {
        if (f.kind !== 't') return null;
        const pi = allAlt.findIndex((q) => q.src === f.src && q.kind === 't' && q.tok === f.tok && q.chars && q.chars[0] === f.chars[0]);
        const sib = pi > 0 ? allAlt[pi - 1] : null;
        return sib && sib.src === f.src && sib.kind === '(' && sib.tok === f.tok ? sib : null;
      };
      const leadOK = !open0 && !(out.length && out[out.length - 1].kind === '(');
      // 왼쪽→오른쪽으로 이어 붙이기(빈틈에 원래 결과의 글자가 없어야 하고 줄 높이 2.5배 안, 겹침은 짧은 쪽 폭의 30% 안)
      const best = C.map(() => null);
      for (let k = 0; k < C.length; k++) {
        const c = C[k], w = Math.max(1, c.x1 - c.x0), sc = (dpc(c) - 60) * sw(c);
        if (c.x0 <= rx0 + tol && !(c.kind === ')' && !open0) && !(c.kind === '(' && open0)) best[k] = { s: sc, prev: -1, lastT: c.kind === 't' && !/^[.,:;'’"”]$/.test(c.t) ? c : null, open: open0 + (c.kind === '(' || (leadOK && sibParen(c)) ? 1 : 0) };
        // 점수: (신뢰도−60) × 새로 덮는 폭(적어도 제 폭의 25%) — 겹친 조각을 두 번 세지 않게
        for (let m = 0; m < k; m++) {
          const d = C[m];
          // tesseract 의 글자 상자는 어림값이라(시험: '시험'의 '험' 상자가 뒤의 '(' 자리까지 걸침) 괄호는 겹쳐도 되고,
          // 다른 조각은 짧은 쪽 폭의 30%까지 겹쳐도 된다. 왼쪽→오른쪽 순서(가운데·오른끝)는 지켜야 한다.
          if (!best[m] || (c.x0 + c.x1) / 2 <= (d.x0 + d.x1) / 2 || (c.kind === 't' && c.x1 <= d.x1)) continue;
          // 마침표·쉼표 같은 문장부호도 괄호처럼 겹쳐도 된다(시험: 영어만 결과 '.' 상자가 앞 낱말과 22화소 겹쳐 마침표를 잃음)
          const loose = (q) => q.kind !== 't' || /^[.,:;'’"”]$/.test(q.t);
          if ((!loose(c) && !loose(d) && d.x1 - c.x0 > 0.3 * Math.min(w, Math.max(1, d.x1 - d.x0))) || ((c.kind === '(' || c.kind === ')') && c.kind === d.kind) || c.x0 - d.x1 > 2.5 * H) continue;
          // 괄호를 사이에 두고 글자 조각끼리 겹치면 안 됨(시험: 'Fire' + '(' + 'Fire'의 'e'를 읽은 '6' → '(Fire(6')
          const lt = best[m].lastT;
          if (c.kind === 't' && !loose(c) && lt && lt !== d && (c.x1 <= lt.x1 || lt.x1 - c.x0 > 0.3 * Math.min(w, Math.max(1, lt.x1 - lt.x0)))) continue;
          // 다른 결과의 괄호는 그 결과에서 같은 띄어쓰기 단위로 붙어 있던 글자 조각이 이 조합에 바로 앞이나 뒤로 함께 있을 때만 쓴다
          // ('환기요소(', '(KS', 'Resistance)'). 찌꺼기에 붙은 괄호가 끼어드는 것을 막는다
          // (시험: 한국어만 결과 ']1811('의 '('가 영어만 결과 'light' 뒤에 끼어 'light( hazard')
          const att = (q, r) => q && q.kind === 't' && q.src === r.src && q.tok === r.tok;
          if (d.kind === '(' && !att(c, d) && !att(best[m].prev >= 0 ? C[best[m].prev] : null, d)) continue;
          if (c.kind === ')' && !att(d, c)) continue;
          // 괄호 짝: 열린 괄호 안에서 또 열거나, 열린 것 없이 닫지 않는다
          const op = best[m].open;
          if ((c.kind === '(' && op) || (c.kind === ')' && !op)) continue;
          // 틈에 원래 결과의 글자가 통째로 있으면 건너뛴 것이다. 글자 상자가 결과마다 조금씩 어긋나므로 틈 양끝 줄 높이 15%는 빼고 본다
          // (시험: 원래 결과의 '성' 상자가 한국어만 결과의 '성'보다 18화소 넓어 '유해성'·'시험'을 잇지 못함)
          if (ink.some((x) => x > d.x1 + 0.15 * H && x < c.x0 - 0.15 * H)) continue;
          // 같은 결과에서 바로 이어지는 조각이면 아주 조금 더 쳐 준다(점수가 같을 때 띄어쓰기를 그 결과대로 쓰도록)
          // 조각 사이 틈(줄 높이의 60% 안)도 덮은 것으로 친다(넓게 한 덩어리로 읽은 찌꺼기보다 글자별로 읽은 조각들이 불리하지 않게.
          // 시험: 한국어만 '제'+'1'+'조'(글자 사이 틈 8화소)가 영어만 'AZ' 한 덩어리보다 점수가 낮았음)
          const gp = c.x0 - d.x1;
          const s2 = best[m].s + (dpc(c) - 60) * (Math.min(sw(c), Math.max(c.x1 - Math.max(c.x0, d.x1), 0.25 * w)) + (gp > 0 && gp <= 0.6 * H && gapFree(d.x1, c.x0) ? gp : 0)) + (c.src === d.src && c.idx === d.idx + 1 ? 0.5 : 0);
          if (!best[k] || s2 > best[k].s) best[k] = { s: s2, prev: m, lastT: c.kind === 't' && !loose(c) ? c : lt, open: op + (c.kind === '(' ? 1 : c.kind === ')' ? -1 : 0) };
        }
      }
      let e = -1;
      for (let k = 0; k < C.length; k++) if (best[k] && C[k].x1 >= rx1 - tol && (e < 0 || best[k].s > best[e].s)) e = k;
      let ch = [];
      for (let k = e; k >= 0; k = best[k].prev) ch.unshift(C[k]);
      // 고른 첫 조각이 제 결과에서 '(' 바로 뒤에 붙어 있었는데('(Fire') 그 '('가 상자가 어긋나 후보에서 빠졌으면 괄호를 살린다.
      // 원래 결과의 구간 첫 조각이 '('면 그것을, 아니면 그 결과의 '('를 첫 조각 바로 앞 자리로 쓴다
      // (시험: '화재가혹도(6 Severity)' — 영어만 결과 '(Fire'의 '(' 상자가 앞 글자 '도'까지 걸쳐 빠짐)
      // 구간 맨 앞이 원래 결과의 '(' 인데 고른 조합에 '(' 가 없고 조합이 그 괄호 뒤에서 시작하면 원래 '(' 를 살린다.
      // 맨 끝의 ')' 도 같은 식으로(열린 괄호가 있을 때만)
      // (실제 목차 스캔: 영어만 결과 'EHFire'에서 'Fire'만 골라 '화재저항(타6'의 '('까지 잃고 '화재저항Fire'가 됨)
      const r0 = run[0], rl = run[run.length - 1];
      if (ch.length && r0.kind === '(' && !ch.some((c) => c.kind === '(') && ch[0].kind === 't' && ch[0].x0 > r0.x0 - 0.25 * H && ch[0].x1 > r0.x1 && !(out.length && out[out.length - 1].kind === '(')) ch.unshift(r0);
      if (ch.length && rl.kind === ')' && run.length > 1 && !ch.some((c) => c.kind === ')') && ch[ch.length - 1].kind === 't' && ch[ch.length - 1].x1 < rl.x1 &&
        open0 + ch.filter((c) => c.kind === '(').length > 0) ch.push(rl);
      if (ch.length && leadOK && sibParen(ch[0])) {
        const f = ch[0], sib = sibParen(f);
        ch.unshift(run[0].kind === '(' ? run[0] : { ...sib, x0: Math.max(sib.x0, f.x0 - 0.3 * H), x1: f.x0, mids: [f.x0 - 0.15 * H] });
      }
      // 다른 결과가 띄어쓰기를 빠뜨린 조각은 원래 결과의 띄어쓰기 자리에서 나눈다. 다만 양쪽 조각이 다 멀쩡할 때만
      // (찌꺼기 옆 띄어쓰기는 믿을 수 없음 — 시험: 'ㅋ 12'의 띄어쓰기를 옮기면 '3 12'가 됨)
      const gaps = [];
      for (let k = i + 1; k < j; k++) if (pa[k].sp && !badPiece(pa[k - 1]) && !badPiece(pa[k])) gaps.push([pa[k - 1].x1, pa[k].x0]);
      if (gaps.length) ch = ch.flatMap((c) => {
        if (!c.chars || c.chars.length < 2) return [c];
        const cuts = [];
        for (const [ga, gb] of gaps) {
          let bk = -1, bd = Infinity;
          for (let k = 1; k < c.chars.length; k++) {
            const l = c.chars[k - 1], r = c.chars[k];
            if (l.x1 > gb + 2 || r.x0 < ga - 2) continue;
            const dd = Math.abs((l.x1 + r.x0) / 2 - (ga + gb) / 2);
            if (dd < bd) { bd = dd; bk = k; }
          }
          if (bk > 0) cuts.push(bk);
        }
        if (!cuts.length) return [c];
        const parts = [];
        let from = 0;
        for (const k of [...new Set(cuts)].sort((x, y) => x - y).concat(c.chars.length)) {
          const buf = c.chars.slice(from, k);
          if (!buf.length) continue;
          parts.push({ ...c, t: buf.map((q) => q.ch).join(''), conf: buf.reduce((a, q) => a + q.conf, 0) / buf.length,
            minConf: Math.min(...buf.map((q) => q.conf)), x0: Math.min(...buf.map((q) => q.x0)), x1: Math.max(...buf.map((q) => q.x1)),
            chars: buf, sp: from ? true : c.sp, forcedSp: from > 0 });
          from = k;
        }
        return parts;
      });
      // 이어 붙인 조각들의 띄어쓰기: 같은 결과에서 이웃한 조각이면 그 결과대로. 다른 결과끼리면, 두 결과 모두 그 자리가
      // 띄어쓰기 단위의 끝·처음이면 띄우고 둘 다 단위 중간이면 붙인다(시험: 'F'(영어만) + '8414'(한국어만) → 'F 8414').
      // 엇갈리면 간격으로(줄 높이의 18% 넘으면 띄움. 시험 쪽 300 DPI에서 낱말 사이 약 10화소·줄 높이 39화소, 글자 사이 2~5화소)
      ch = ch.map((c, k) => {
        if (k === 0) return { ...c, sp: run[0].sp };
        if (c.forcedSp) return { ...c, sp: true };
        const d = ch[k - 1];
        if (c.src === d.src && c.idx === d.idx + 1) return { ...c, sp: c.sp };
        if (c.kind === 't' && d.kind === 't' && c.bot && d.eot) return { ...c, sp: true };
        if (!c.bot && !d.eot) return { ...c, sp: false };
        return { ...c, sp: c.x0 - d.x1 > 0.18 * H };
      });
      const ra = avg(run), ca = ch.length ? avg(ch) : 0;
      const latinRun = run.every((p) => p.kind !== 't' || (CLEAN_EN.test(p.t) && hasLatin(p.t) && !junkLatin(p.t)));
      // 바꾸는 기준: 평균 신뢰도 70 이상이고 원래보다 5 넘게 높을 것. 다만 원래 조각이 꼴로 보아 틀린 것('『6', 'E7124')이면
      // tesseract 가 높은 신뢰도로 틀리기도 하므로(시험: '『6' 신뢰도 94) 90 이상이면 된다.
      // 멀쩡해 보이는 영어 낱말을 한국어 결과로 바꿀 때는 15 넘게 높거나 93 이상이어야 한다(영어를 한국어 모델로 읽으면
      // 보통 신뢰도가 낮고, 한글을 영어로 잘못 읽은 자리는 한국어 모델이 95 넘게 읽음 — 시험으로 확인).
      // 멀쩡해 보이는 영어 낱말을 다른 영어로 바꿀 때는 90 상한 없이 5 넘게 높아야 한다(시험: 'Hsin'(92)→'Hse'(91) 같은 틀림→틀림 막기)
      const need = Math.max(70, Math.min(ra + 5, 90), latinRun && ch.some((c) => c.src === 'kor' && c.kind === 't') ? Math.min(ra + 15, 93) : 0,
        latinRun && ch.every((c) => c.kind !== 't' || hasLatin(c.t)) ? ra + 5 : 0);
      if (globalThis.__mergeDebug) globalThis.__mergeDebug.push({ run: text(run), rx: [rx0, rx1], C: C.map((c) => `${c.src}:${c.t}<${Math.round(c.x0)}-${Math.round(c.x1)}>${Math.round(c.conf)}`), chain: text(ch), ra, ca, need, ws: [wScoreCh(ch), wScore(run)] });
      // 멀쩡해 보이는 영어 낱말을 글자 없는 조각(숫자 등)으로 바꾸지 않는다(시험: 한국어만 결과가 'calculation'을 '2031041310'으로 읽음)
      const noLetters = latinRun && !ch.some((c) => c.kind === 't' && /[A-Za-z가-힣]/.test(c.t));
      if (ch.length && !noLetters && ca >= need && wScoreCh(ch) > 0.85 * wScore(run) && text(ch) !== text(run)) {
        out.push(...ch);
        changed++;
        // 바뀐 자리 다음 조각의 띄어쓰기: 괄호면 마지막 조각을 고른 결과에서 같은 자리 괄호의 띄어쓰기('환기요소(' 처럼 붙음), 아니면 간격으로
        if (j < pa.length) {
          const nx = pa[j], last = ch[ch.length - 1];
          const twin = nx.kind !== 't' && allAlt.find((c) => c.src === last.src && c.kind === nx.kind && Math.abs(c.x0 - nx.x0) < 0.4 * H);
          if (nx.kind !== 't') pa[j] = { ...nx, sp: twin ? twin.sp : nx.x0 - last.x1 > 0.18 * H }; // 괄호 아니면 원래 띄어쓰기 그대로
        }
      } else out.push(...run.map((q) => ({ ...q, keepSp: true })));
      i = j;
    }
    if (!changed) return { line: a, changed: 0 };
    // 조각 → 낱말(띄어쓰기 사이를 한 낱말로). 낱말 신뢰도는 tesseract 낱말 신뢰도 가운데 가장 낮은 값. 좌표가 거꾸로 가지 않게 다듬는다
    const words = [];
    for (const p of out) {
      const last = words[words.length - 1];
      if (last && !p.sp) {
        last.confidence = Math.min(last.confidence, p.wconf);
        last.text += p.t;
        last.bbox = { x0: last.bbox.x0, y0: Math.min(last.bbox.y0, p.y0), x1: Math.max(last.bbox.x1, p.x1), y1: Math.max(last.bbox.y1, p.y1) };
      } else {
        if (last) last.spaceAfter = true;
        words.push({ text: p.t, confidence: p.wconf, bbox: { x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1 }, spaceAfter: false, langMerged: true });
      }
    }
    for (let k = 1; k < words.length; k++) {
      const b = words[k].bbox, pb = words[k - 1].bbox;
      if (b.x0 < pb.x1) b.x0 = pb.x1;
      if (b.x1 < b.x0 + 1) b.x1 = b.x0 + 1;
    }
    const bb = { x0: Math.min(...words.map((w) => w.bbox.x0)), y0: Math.min(...words.map((w) => w.bbox.y0)), x1: Math.max(...words.map((w) => w.bbox.x1)), y1: Math.max(...words.map((w) => w.bbox.y1)) };
    return { line: { ...a, words, bbox: a.bbox ? { x0: Math.min(a.bbox.x0, bb.x0), y0: a.bbox.y0, x1: Math.max(a.bbox.x1, bb.x1), y1: a.bbox.y1 } : bb }, changed };
  }

  /** 한국어 위주 쪽인가: 줄들의 글자(한글·영문) 가운데 한글 음절이 30% 이상 */
  function koreanPage(lines) {
    let h = 0, n = 0;
    for (const l of lines) for (const w of l.words) for (const ch of Array.from(w.text)) { if (LETTER.test(ch)) { n++; if (HANGUL.test(ch)) h++; } }
    return n > 0 && h / n >= 0.3;
  }

  /** 한국어 전용 결과 하나만으로 맞춰 보기(시험용·이전 이름) */
  const mergeKor = (a, k) => mergeReadings(a, [{ line: k, kind: 'kor' }]);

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

  /**
   * 같은 자리를 두 번 읽은 줄 빼기. tesseract 가 같은 글줄을 겹친 두 줄로 내놓는 경우가 있다(배포판에서도 생김. 시험 쪽:
   * '18 소방시설을 설치하지 않을 수 있는 특정소방대상물 및' 자리에 '방시설을 설치하지 않을 수 있 정소방대상물'이 한 줄 더).
   * 뺄 조건(모두): 줄 B 의 가로 80% 이상이 줄 A 와 겹치고, 세로로 둘 중 낮은 줄 높이의 60% 이상 겹침,
   * B 의 글자(한글·영문·숫자) 3개 이상이고 그 80% 이상이 A 에 같은 차례로 있음(최장 공통 부분열),
   * B 의 글자가 A 보다 적음(같은 수면 글자가 똑같을 때만 — 어느 쪽이 맞는지 모르면 둘 다 둔다).
   * B 맨 앞의 숫자 낱말(목차 번호)이 A 보다 왼쪽에 따로 있으면 A 앞에 옮겨 붙인다.
   * 글자가 달라도, 키 작고(A 의 75% 미만) 자신 없는(평균 신뢰도 65 미만) B 가 자신 있는(85 이상) A 상자 안에 90% 이상 들어 있으면 뺀다.
   * 반환 { lines, removed: 뺀 줄 수 }
   */
  function dropDuplicates(lines) {
    const key = (l) => Array.from(l.words.filter((w) => !w.leader).map((w) => w.text).join('')).filter((ch) => /[0-9A-Za-z가-힣]/.test(ch));
    const lcs = (a, b) => {
      let prev = new Array(b.length + 1).fill(0);
      for (let x = 1; x <= a.length; x++) {
        const cur = [0];
        for (let y = 1; y <= b.length; y++) cur[y] = a[x - 1] === b[y - 1] ? prev[y - 1] + 1 : Math.max(prev[y], cur[y - 1]);
        prev = cur;
      }
      return prev[b.length];
    };
    const ks = lines.map(key);
    const gone = new Set();
    const order = lines.map((_, k) => k).sort((x, y) => ks[x].length - ks[y].length);
    for (const b of order) {
      const B = lines[b];
      if (!B.bbox) continue;
      for (let a = 0; a < lines.length; a++) {
        const A = lines[a];
        if (a === b || gone.has(a) || !A.bbox) continue;
        if (ks[a].length < ks[b].length || (ks[a].length === ks[b].length && ks[a].join('') !== ks[b].join(''))) continue;
        const h = Math.min(B.bbox.y1 - B.bbox.y0, A.bbox.y1 - A.bbox.y0);
        if (Math.min(A.bbox.x1, B.bbox.x1) - Math.max(A.bbox.x0, B.bbox.x0) < 0.8 * (B.bbox.x1 - B.bbox.x0)) continue;
        if (Math.min(A.bbox.y1, B.bbox.y1) - Math.max(A.bbox.y0, B.bbox.y0) < 0.6 * h) continue;
        const hA = A.bbox.y1 - A.bbox.y0, hB = B.bbox.y1 - B.bbox.y0;
        const inside = (Math.min(A.bbox.x1, B.bbox.x1) - Math.max(A.bbox.x0, B.bbox.x0)) * (Math.min(A.bbox.y1, B.bbox.y1) - Math.max(A.bbox.y0, B.bbox.y0)) >= 0.9 * (B.bbox.x1 - B.bbox.x0) * hB;
        // 글자가 달라도: 키 작고 자신 없는 줄(평균 신뢰도 65 미만)이 자신 있는 줄(85 이상) 상자 안에 거의 다(90%) 들어 있으면 같은 글줄의 찌꺼기
        // (시험: '46 외단열미장마감 공법(…)' 위쪽 절반을 따로 읽은 '역미|작| + 고 a', 신뢰도 60)
        const ghost = inside && hB < 0.75 * hA && meanConf([B]) < 65 && meanConf([A]) >= 85;
        // 2글자 이하 줄은 상자 안에 거의 다(90%) 들어 있고 그 글자가 상대 줄에 그대로 있을 때만, 글자·숫자가 없는 줄('== )', '_')은
        // 상자 안에 들어 있기만 하면 같은 글줄을 한 번 더 읽은 찌꺼기로 본다
        // (시험: 실제 목차 8쪽 '적용'·'법'(← '(소방법)'의 '법)')·'== )'(← '화재시험(KS F 8414)')이 겹쳐 한 번 더 나옴)
        if (!ks[b].length) { if (!inside) continue; }
        else if (ks[b].length <= 2 && !ghost && !(inside && ks[a].join('').includes(ks[b].join('')))) continue;
        if (!ghost && lcs(ks[b], ks[a]) < 0.8 * ks[b].length) continue;
        const ax0 = Math.min(...A.words.map((w) => w.bbox.x0));
        const lead = [];
        for (const w of B.words) { if (/^[0-9]{1,3}$/.test(w.text.trim()) && w.bbox.x1 < ax0) lead.push(w); else break; }
        if (lead.length && !/^[0-9]/.test(A.words[0].text.trim())) {
          lines[a] = { ...A, words: lead.map((w) => ({ ...w, spaceAfter: true })).concat(A.words),
            bbox: { ...A.bbox, x0: Math.min(A.bbox.x0, ...lead.map((w) => w.bbox.x0)) } };
          ks[a] = key(lines[a]);
        }
        gone.add(b);
        break;
      }
    }
    return { lines: lines.filter((_, k) => !gone.has(k)), removed: gone.size };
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

  /**
   * 찌꺼기 줄: 글자·숫자가 하나도 없거나, 2글자 이하이면서 평균 신뢰도 70 미만인 줄.
   * 다시 읽은 결과와 품질 점수를 견줄 때 원래 줄 쪽에서 뺀다(시험: 실제 목차 8쪽 '36 방화구조 302 | 학구'(63%) →
   * '36 방화구조 _ 302' 를 찌꺼기 '학구'의 글자 점수 때문에 받지 않았다 — 962/922).
   */
  function keepPageNumber(oldLines, newLines) {
    const last = (ls) => {
      let b = null, bl = null;
      for (const l of ls) for (const w of l.words) if (w.bbox && (!b || w.bbox.x1 > b.bbox.x1)) { b = w; bl = l; }
      return b && { w: b, l: bl };
    };
    const o = last(oldLines), n = last(newLines);
    if (!o || !n) return false;
    const ot = o.w.text.trim(), nt = n.w.text.trim();
    if (!/^[0-9]{1,4}$/.test(ot) || /^[0-9]+$/.test(nt) || !/[0-9]/.test(nt)) return false;
    const ov = Math.min(o.w.bbox.x1, n.w.bbox.x1) - Math.max(o.w.bbox.x0, n.w.bbox.x0);
    if (ov < 0.5 * Math.min(o.w.bbox.x1 - o.w.bbox.x0, n.w.bbox.x1 - n.w.bbox.x0)) return false;
    const k = n.l.words.indexOf(n.w);
    n.l.words[k] = { ...o.w, spaceAfter: n.w.spaceAfter };
    return true;
  }

  function junkLine(l) {
    const s = lineText(l), t = Array.from(s).filter((ch) => /[0-9A-Za-z가-힣]/.test(ch));
    // 홑자모가 섞인 2글자 이하 줄도 찌꺼기(시험: 실제 목차 10쪽 '12 위험장소 …'의 '위험'을 따로 읽은 '0ㅋ', 신뢰도 83)
    return !t.length || (t.length <= 2 && (meanConf([l]) < 70 || JAMO.test(s)));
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

  return { FontSet, linesFromBlocks, findVertical, splitColumns, leaderRows, mapLines, insertLeaders, missedRegions, orphanPrefixes, fragmentedRows, dropCovered, insertLine, suspectLatin, mergeKor, mergeReadings, hangulDisagreements, applyHangulVotes, koreanPage, offsetLines, meanConf, baseFn, textHeight, mergeFragments, dropNoise, dropDuplicates, dropSlivers, applySpacing, qualityScore, junkLine, keepPageNumber, lineText, addTextLayer };
});
