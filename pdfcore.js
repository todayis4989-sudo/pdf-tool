/* PDF 무손실 합치기/쪼개기 핵심 로직 (브라우저·Node 공용)
 * 원칙: 페이지를 이미지로 바꾸거나 이미지·폰트를 다시 압축하지 않는다.
 * pdf-lib 의 copyPages 는 원본의 페이지 객체와 그 하위 객체(이미지·폰트 스트림)를
 * 압축된 바이트 그대로 새 문서로 복사한다. (무손실 여부는 해시 비교 시험으로 확인)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lib/pdf-lib.min.js'));
  else root.PdfCore = factory(root.PDFLib);
})(typeof self !== 'undefined' ? self : this, function (PDFLib) {
  'use strict';
  const { PDFDocument } = PDFLib;

  class PdfToolError extends Error {}

  async function load(bytes, name) {
    try {
      return await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (e) {
      if (/encrypt/i.test(String(e && e.message))) throw new PdfToolError(`암호가 걸린 PDF입니다: ${name}`);
      throw new PdfToolError(`PDF를 열 수 없습니다: ${name}\n(${e && e.message})`);
    }
  }

  /** '1-3, 5, 7-end' → [[0,1,2],[4],[6,...]] ; 빈 문자열이면 전체 한 묶음 */
  function parseRanges(text, total) {
    text = (text || '').trim();
    if (!text) return [Array.from({ length: total }, (_, i) => i)];
    const groups = [];
    for (let part of text.split(/[,\s]+/)) {
      if (!part) continue;
      part = part.toLowerCase().replace(/끝/g, 'end');
      const m = /^(\d+|end)(?:-(\d+|end))?$/.exec(part);
      if (!m) throw new PdfToolError(`페이지 범위 형식이 잘못되었습니다: '${part}'\n예) 1-3, 5, 7-end`);
      const a = m[1] === 'end' ? total : parseInt(m[1], 10);
      const b = m[2] === undefined ? a : (m[2] === 'end' ? total : parseInt(m[2], 10));
      if (!(a >= 1 && a <= total && b >= 1 && b <= total))
        throw new PdfToolError(`페이지 번호가 범위를 벗어났습니다: '${part}' (전체 ${total}쪽)`);
      const g = [];
      if (b >= a) for (let i = a; i <= b; i++) g.push(i - 1);
      else for (let i = a; i >= b; i--) g.push(i - 1);
      groups.push(g);
    }
    return groups;
  }

  async function build(src, indices) {
    const out = await PDFDocument.create({ updateMetadata: false });
    const pages = await out.copyPages(src, indices);
    pages.forEach((p) => out.addPage(p));
    return out.save();
  }

  /** items: [{bytes, name, ranges}] */
  async function merge(items, onProgress) {
    const out = await PDFDocument.create({ updateMetadata: false });
    let n = 0;
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      const src = await load(it.bytes, it.name);
      const idx = parseRanges(it.ranges, src.getPageCount()).flat();
      const pages = await out.copyPages(src, idx);
      pages.forEach((p) => out.addPage(p));
      n += pages.length;
      onProgress && onProgress(k + 1, items.length);
    }
    if (!n) throw new PdfToolError('합칠 페이지가 없습니다.');
    return { bytes: await out.save(), pages: n };
  }

  const baseName = (name) => name.replace(/\.pdf$/i, '');
  const groupName = (base, g) => {
    const a = g[0] + 1, b = g[g.length - 1] + 1;
    return a === b ? `${base}_p${a}.pdf` : `${base}_p${a}-${b}.pdf`;
  };

  async function splitGroups(bytes, name, groups, onProgress) {
    const src = await load(bytes, name);
    const base = baseName(name);
    const files = [];
    for (let k = 0; k < groups.length; k++) {
      files.push({ name: groupName(base, groups[k]), bytes: await build(src, groups[k]) });
      onProgress && onProgress(k + 1, groups.length);
    }
    return files;
  }

  async function pageCount(bytes, name) {
    return (await load(bytes, name)).getPageCount();
  }

  async function splitEachPage(bytes, name, onProgress) {
    const total = await pageCount(bytes, name);
    const width = String(total).length;
    const files = await splitGroups(bytes, name, Array.from({ length: total }, (_, i) => [i]), onProgress);
    files.forEach((f, i) => (f.name = `${baseName(name)}_p${String(i + 1).padStart(width, '0')}.pdf`));
    return files;
  }

  async function splitByRanges(bytes, name, ranges, onProgress) {
    const total = await pageCount(bytes, name);
    return splitGroups(bytes, name, parseRanges(ranges, total), onProgress);
  }

  async function splitEveryN(bytes, name, n, onProgress) {
    if (!(n >= 1)) throw new PdfToolError('N은 1 이상이어야 합니다.');
    const total = await pageCount(bytes, name);
    const groups = [];
    for (let s = 0; s < total; s += n) groups.push(Array.from({ length: Math.min(n, total - s) }, (_, i) => s + i));
    return splitGroups(bytes, name, groups, onProgress);
  }

  async function extract(bytes, name, ranges) {
    const src = await load(bytes, name);
    const idx = parseRanges(ranges, src.getPageCount()).flat();
    return [{ name: `${baseName(name)}_추출.pdf`, bytes: await build(src, idx) }];
  }

  /** 용량 한도 안에서 쪽을 최대한 묶는다. 실제로 저장해 크기를 잰다(지수+이분 탐색).
   *  측정에 쓴 결과물을 그대로 재사용하므로 저장되는 파일 크기 = 측정한 크기. */
  async function splitBySize(bytes, name, maxBytes, onProgress) {
    if (!(maxBytes > 0)) throw new PdfToolError('용량 한도는 0보다 커야 합니다.');
    const src = await load(bytes, name);
    const total = src.getPageCount();
    const base = baseName(name);
    const files = [], oversize = [];
    const range = (s, e) => Array.from({ length: e - s + 1 }, (_, i) => s + i);
    let s = 0;
    while (s < total) {
      const cache = new Map();
      const sizeOf = async (e) => {
        if (!cache.has(e)) cache.set(e, await build(src, range(s, e)));
        return cache.get(e);
      };
      const fits = async (e) => (await sizeOf(e)).length <= maxBytes;
      if (!(await fits(s))) {
        files.push({ name: groupName(base, [s]), bytes: await sizeOf(s) });
        oversize.push(s + 1);
        s += 1;
        onProgress && onProgress(s, total);
        continue;
      }
      let lo = s, hi = null, step = 1;
      while (true) {
        const e = Math.min(s + step, total - 1);
        if (e === lo) break;
        if (await fits(e)) { lo = e; if (e === total - 1) break; step *= 2; }
        else { hi = e; break; }
      }
      if (hi !== null) {
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (await fits(mid)) lo = mid; else hi = mid;
        }
      }
      files.push({ name: groupName(base, range(s, lo)), bytes: await sizeOf(lo) });
      s = lo + 1;
      onProgress && onProgress(s, total);
    }
    return { files, oversize };
  }

  return { PdfToolError, parseRanges, pageCount, merge, splitEachPage, splitByRanges, splitEveryN, splitBySize, extract };
});
