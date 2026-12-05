import * as pdfjsLib from './lib/pdfjs/pdf.min.mjs';

const C = window.PdfCore;
const L = window.OcrLayer;
const { PDFDocument } = window.PDFLib;
const abs = (p) => new URL(p, location.href).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = abs('lib/pdfjs/pdf.worker.min.mjs');

const $ = (s) => document.querySelector(s);
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB');
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const readFile = async (f) => new Uint8Array(await f.arrayBuffer());
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

/* ---------- 탭 ---------- */
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', p.id === b.dataset.tab));
  $('#result').hidden = true;
}));

/* ---------- 진행 표시 ---------- */
let cancelFn = null;
function busy(on, msg = '', sub = '') {
  $('#busy').hidden = !on;
  if (on) { $('#busyMsg').textContent = msg; $('#busySub').textContent = sub; $('#busyBar').removeAttribute('value'); }
  if (!on) { cancelFn = null; $('#busyCancel').hidden = true; }
}
function progress(done, total, sub) {
  $('#busyBar').max = total; $('#busyBar').value = done;
  if (sub !== undefined) $('#busySub').textContent = sub;
}
$('#busyCancel').addEventListener('click', () => cancelFn && cancelFn());

/* ---------- 결과 표시·저장 ---------- */
function download(name, bytes, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function share(files) {
  const fs = files.map((f) => new File([f.bytes], f.name, { type: f.type || 'application/pdf' }));
  if (!navigator.canShare || !navigator.canShare({ files: fs })) { alert('이 기기에서는 공유 기능을 쓸 수 없습니다. [저장]을 눌러 주세요.'); return; }
  try { await navigator.share({ files: fs }); } catch (e) { if (e.name !== 'AbortError') alert('공유 실패: ' + e.message); }
}
function showResult(files, msg, extraHtml = '') {
  const box = $('#result');
  box.classList.remove('err');
  $('#resultMsg').innerHTML = msg + extraHtml;
  const acts = $('#resultActions'); acts.innerHTML = '';
  const list = $('#resultList'); list.innerHTML = '';
  if (files.length > 1) {
    const z = document.createElement('button'); z.className = 'btn primary'; z.textContent = `ZIP 한 파일로 모두 저장 (${files.length}개)`;
    z.onclick = () => {
      const obj = {}; files.forEach((f) => (obj[f.name] = [f.bytes, { level: 0 }])); // level 0 = 압축 없이 그대로 담기
      const base = files[0].name.replace(/_p[\d-]+\.pdf$|\.pdf$/i, '');
      download(base + '_분할.zip', window.fflate.zipSync(obj), 'application/zip');
    };
    acts.appendChild(z);
  }
  if (navigator.canShare) {
    const s = document.createElement('button'); s.className = 'btn'; s.textContent = files.length > 1 ? '모두 공유' : '공유';
    s.onclick = () => share(files); acts.appendChild(s);
  }
  files.forEach((f) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="fn">${esc(f.name)}</span><span class="sz">${fmtSize(f.bytes.length)}</span>`;
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = '저장';
    b.onclick = () => download(f.name, f.bytes, f.type); li.appendChild(b); list.appendChild(li);
  });
  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function showError(e) {
  console.error(e);
  const box = $('#result');
  box.classList.add('err');
  $('#resultMsg').textContent = '오류: ' + (e && e.message ? e.message : String(e));
  $('#resultActions').innerHTML = ''; $('#resultList').innerHTML = '';
  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth' });
}
async function run(msg, fn, cancellable = false) {
  $('#result').hidden = true;
  busy(true, msg);
  $('#busyCancel').hidden = !cancellable;
  await nextFrame();
  try { await fn(); } catch (e) { if (e && e.cancelled) { $('#result').hidden = true; } else showError(e); } finally { busy(false); }
}

/* ---------- 합치기 ---------- */
const mergeItems = [];
function renderMerge() {
  const ol = $('#mergeList'); ol.innerHTML = '';
  mergeItems.forEach((it, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="name">${i + 1}. ${esc(it.name)}</div><div class="meta">${it.pages}쪽 · ${fmtSize(it.bytes.length)}</div>
      <div class="ctrl"><input placeholder="전체 (예: 1-3, 5)" value="${esc(it.ranges)}">
      <button class="btn" title="위로">▲</button><button class="btn" title="아래로">▼</button><button class="btn" title="빼기">✕</button></div>`;
    const [inp, up, dn, rm] = li.querySelectorAll('input, button');
    inp.onchange = () => {
      try { C.parseRanges(inp.value, it.pages); it.ranges = inp.value.trim(); inp.style.borderColor = ''; }
      catch (e) { inp.style.borderColor = 'var(--bad)'; alert(e.message); }
    };
    up.onclick = () => { if (i > 0) { [mergeItems[i - 1], mergeItems[i]] = [mergeItems[i], mergeItems[i - 1]]; renderMerge(); } };
    dn.onclick = () => { if (i < mergeItems.length - 1) { [mergeItems[i + 1], mergeItems[i]] = [mergeItems[i], mergeItems[i + 1]]; renderMerge(); } };
    rm.onclick = () => { mergeItems.splice(i, 1); renderMerge(); };
    ol.appendChild(li);
  });
  if (mergeItems.length && !$('#mergeName').value) $('#mergeName').placeholder = mergeItems[0].name.replace(/\.pdf$/i, '') + '_합본.pdf';
}
$('#mergeFiles').addEventListener('change', async (ev) => {
  const files = [...ev.target.files]; ev.target.value = '';
  await run('파일 읽는 중…', async () => {
    const errs = [];
    for (const f of files) {
      try { const bytes = await readFile(f); mergeItems.push({ name: f.name, bytes, pages: await C.pageCount(bytes, f.name), ranges: '' }); }
      catch (e) { errs.push(e.message); }
    }
    renderMerge();
    if (errs.length) alert(errs.join('\n\n'));
  });
});
$('#mergeRun').addEventListener('click', () => {
  if (!mergeItems.length) return alert('먼저 PDF를 추가하세요.');
  let name = ($('#mergeName').value.trim() || $('#mergeName').placeholder || '합본.pdf');
  if (!/\.pdf$/i.test(name)) name += '.pdf';
  run('합치는 중…', async () => {
    const r = await C.merge(mergeItems, (d, t) => progress(d, t, `${d} / ${t} 파일`));
    showResult([{ name, bytes: r.bytes }], `합치기 완료: ${r.pages}쪽`);
  });
});

/* ---------- 쪼개기 ---------- */
let splitSrc = null;
$('#splitFile').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  await run('파일 읽는 중…', async () => {
    const bytes = await readFile(f);
    splitSrc = { name: f.name, bytes, pages: await C.pageCount(bytes, f.name) };
    $('#splitInfo').textContent = `${f.name} · 전체 ${splitSrc.pages}쪽 · ${fmtSize(bytes.length)}`;
  });
});
$('#splitRun').addEventListener('click', () => {
  if (!splitSrc) return alert('먼저 PDF를 선택하세요.');
  const mode = document.querySelector('input[name=smode]:checked').value;
  const { bytes, name, pages } = splitSrc;
  const ranges = $('#splitRanges').value;
  try {
    if ((mode === 'ranges' || mode === 'extract')) {
      if (!ranges.trim()) throw new Error('페이지 범위를 입력하세요.');
      C.parseRanges(ranges, pages);
    }
  } catch (e) { return alert(e.message); }
  const n = parseInt($('#splitN').value, 10);
  if (mode === 'n' && !(n >= 1)) return alert('페이지 단위(N)는 1 이상의 정수여야 합니다.');
  const mult = { KB: 1024, MB: 1048576, GB: 1073741824 }[$('#splitUnit').value];
  const limit = Math.floor(parseFloat($('#splitSize').value) * mult);
  if (mode === 'size' && !(limit > 0)) return alert('용량을 올바르게 입력하세요.');
  const prog = (d, t) => progress(d, t, `${d} / ${t}`);
  run('쪼개는 중…', async () => {
    let files, extra = '';
    if (mode === 'each') files = await C.splitEachPage(bytes, name, prog);
    else if (mode === 'n') files = await C.splitEveryN(bytes, name, n, prog);
    else if (mode === 'ranges') files = await C.splitByRanges(bytes, name, ranges, prog);
    else if (mode === 'extract') files = await C.extract(bytes, name, ranges);
    else {
      const r = await C.splitBySize(bytes, name, limit, (d, t) => progress(d, t, `${d} / ${t}쪽 처리`));
      files = r.files;
      if (r.oversize.length)
        extra = `<p class="warn">※ 다음 쪽은 한 쪽만으로도 지정 용량을 넘어 그 쪽 혼자 한 파일로 만들었습니다(화질을 낮추지 않기 위해 줄이지 않음): ${r.oversize.join(', ')}쪽</p>`;
    }
    showResult(files, `쪼개기 완료: 파일 ${files.length}개`, extra);
  });
});

/* ---------- 글자 인식(OCR) ---------- */
let ocrSrc = null;
let worker = null, workerLang = null;
const MAX_PIXELS = 36e6; // 렌더링 상한(메모리 보호). 넘으면 해상도를 자동으로 낮추고 알린다.
let fontCache = null;

async function getFonts() {
  if (!fontCache) {
    fontCache = [];
    for (const [name, url] of [['NanumGothic', 'lib/fonts/NanumGothic.ttf'], ['NotoSansCJKkr', 'lib/fonts/NotoSansCJKkr-Regular.ttf']]) {
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      fontCache.push({ name, bytes, fk: window.fontkit.create(bytes) });
    }
  }
  return fontCache;
}

async function getWorker(lang, onLog) {
  if (worker && workerLang === lang) { worker.__hub.log = onLog; return worker; }
  if (worker) { await worker.terminate(); worker = null; }
  const hub = { log: onLog }; // 생성 중에도 진행 상황을 받을 수 있게 미리 만든다
  const w = await window.Tesseract.createWorker(lang.split('+'), 1 /* LSTM 전용 */, {
    workerPath: abs('lib/tesseract/worker.min.js'),
    corePath: abs('lib/tesseract/core'),
    langPath: abs('lib/tessdata'),
    gzip: true,
    workerBlobURL: false,
    cacheMethod: 'none', // 모델은 서비스 워커 캐시에 이미 있으므로 중복 저장하지 않음
    logger: (m) => hub.log && hub.log(m),
  });
  w.__hub = hub;
  worker = w; workerLang = lang;
  return w;
}

$('#ocrFile').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  await run('파일 읽는 중…', async () => {
    const bytes = await readFile(f);
    ocrSrc = { name: f.name, bytes, pages: await C.pageCount(bytes, f.name) };
    $('#ocrInfo').textContent = `${f.name} · 전체 ${ocrSrc.pages}쪽 · ${fmtSize(bytes.length)}`;
    $('#ocrPages').innerHTML = '';
  });
});

/** 쪽에 들어 있는 가장 큰 이미지(스캔 이미지)의 원본 해상도(DPI)를 구한다. 없으면 null.
 *  PDF.js 연산 목록을 따라가며 변환행렬(CTM)을 계산하고, 이미지가 실제로 차지하는 크기로 나눈다. */
async function nativeDpi(page) {
  const O = pdfjsLib.OPS;
  const ops = await page.getOperatorList();
  const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
  let best = null;
  const [x0, y0, x1, y1] = page.view; const pageArea = Math.abs((x1 - x0) * (y1 - y0));
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], a = ops.argsArray[i];
    if (fn === O.save) stack.push(ctm);
    else if (fn === O.restore) ctm = stack.pop() || ctm;
    else if (fn === O.transform) ctm = mul(a, ctm);
    else if (fn === O.paintFormXObjectBegin) { stack.push(ctm); if (a && a[0]) ctm = mul(a[0], ctm); }
    else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject || fn === O.paintImageMaskXObject) {
      const w = fn === O.paintImageXObject ? a[1] : a[0] && a[0].width;
      const h = fn === O.paintImageXObject ? a[2] : a[0] && a[0].height;
      const wPt = Math.hypot(ctm[0], ctm[1]), hPt = Math.hypot(ctm[2], ctm[3]);
      if (!(w > 0 && h > 0 && wPt > 0 && hPt > 0)) continue;
      const area = wPt * hPt;
      const dpi = Math.sqrt((w / (wPt / 72)) * (h / (hPt / 72)));
      if (!best || area > best.area) best = { area, dpi };
    }
  }
  return best && best.area >= 0.3 * pageArea ? best.dpi : null;
}

function confClass(c) { return c >= 90 ? 'ok' : c >= 70 ? 'warn' : 'bad'; }

function pageCard(no) {
  const d = document.createElement('details'); d.className = 'pg';
  d.innerHTML = `<summary><span class="t">${no}쪽</span><span class="badge">대기</span></summary><div class="txt"></div>`;
  $('#ocrPages').appendChild(d);
  return d;
}

/** 낱말 신뢰도가 낮은 곳을 표시한 본문 HTML 과 일반 텍스트를 만든다 */
function pageText(lines) {
  let html = '', txt = '', low = 0;
  for (const l of lines) {
    l.words.forEach((w, i) => {
      const sp = w.spaceAfter && i < l.words.length - 1 ? ' ' : '';
      const t = w.text.trim();
      if (w.confidence < 70) { low++; html += `<mark title="신뢰도 ${Math.round(w.confidence)}%">${esc(t)}</mark>${sp}`; }
      else html += esc(t) + sp;
    });
    html += '\n';
    txt += L.lineText(l) + '\n';
  }
  return { html, txt, low };
}

/** 인식용 잡음 제거: 회색조 3×3 중간값 필터(스캔의 점 잡음 제거). 결과 PDF 의 원본 이미지에는 쓰지 않는다. */
function medianCanvas(src) {
  const w = src.width, h = src.height;
  const img = src.getContext('2d').getImageData(0, 0, w, h);
  const d = img.data, g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114 + 500) / 1000;
  const out = new Uint8ClampedArray(w * h * 4);
  const v = new Uint8Array(9);
  for (let y = 0; y < h; y++) {
    const y0 = y > 0 ? y - 1 : 0, y2 = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const x0 = x > 0 ? x - 1 : 0, x2 = x < w - 1 ? x + 1 : w - 1;
      let k = 0;
      for (const yy of [y0, y, y2]) { const r = yy * w; v[k++] = g[r + x0]; v[k++] = g[r + x]; v[k++] = g[r + x2]; }
      v.sort();
      const o = (y * w + x) * 4; out[o] = out[o + 1] = out[o + 2] = v[4]; out[o + 3] = 255;
    }
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
  return c;
}

$('#ocrRun').addEventListener('click', () => {
  if (!ocrSrc) return alert('먼저 PDF를 선택하세요.');
  const lang = $('#ocrLang').value;
  const dpiOpt = $('#ocrDpi').value; // 'auto' 또는 숫자
  const skip = $('#ocrSkip').checked;
  const precise = $('#ocrPrecise').checked;
  let indices;
  try { indices = C.parseRanges($('#ocrRanges').value, ocrSrc.pages).flat(); } catch (e) { return alert(e.message); }
  indices = [...new Set(indices)].sort((a, b) => a - b);
  $('#ocrPages').innerHTML = '';
  let cancelled = false;

  run('글자 인식 준비 중…', async () => {
    cancelFn = async () => {
      cancelled = true;
      $('#busyMsg').textContent = '취소하는 중…';
      if (worker) { const w = worker; worker = null; workerLang = null; await w.terminate(); }
    };
    $('#busySub').textContent = '인식 모델 불러오는 중 (처음 한 번은 오래 걸립니다)';
    let stage = '';
    const w = await getWorker(lang, (m) => {
      if (m.status === 'recognizing text') $('#busySub').textContent = `${stage} · 인식 ${Math.round(m.progress * 100)}%`;
      else if (m.status && m.progress !== undefined && !stage) $('#busySub').textContent = `${m.status} ${Math.round(m.progress * 100)}%`;
    });

    const pdf = await pdfjsLib.getDocument({
      data: ocrSrc.bytes.slice(), cMapUrl: abs('lib/pdfjs/cmaps/'), cMapPacked: true,
      standardFontDataUrl: abs('lib/pdfjs/standard_fonts/'), isEvalSupported: false,
    }).promise;
    const doc = await PDFDocument.load(ocrSrc.bytes, { updateMetadata: false });
    doc.registerFontkit(window.fontkit);
    const fonts = new L.FontSet(doc, await getFonts());

    const results = [];
    let added = 0, reduced = [];
    const noiseDropped = [];
    for (let k = 0; k < indices.length; k++) {
      if (cancelled) throw Object.assign(new Error('취소됨'), { cancelled: true });
      const i = indices[k];
      const card = pageCard(i + 1);
      const badge = card.querySelector('.badge');
      progress(k, indices.length);
      $('#busyMsg').textContent = `글자 인식 중… (${k + 1} / ${indices.length})`;
      stage = `${i + 1}쪽`;
      const page = await pdf.getPage(i + 1);

      if (skip) {
        const tc = await page.getTextContent();
        if (tc.items.some((t) => t.str && t.str.trim())) {
          badge.textContent = '글자 있음 · 건너뜀';
          card.querySelector('.txt').textContent = '이 쪽에는 이미 글자 정보가 있어 인식하지 않았습니다.';
          results.push({ page: i + 1, skipped: true, text: '' });
          page.cleanup();
          continue;
        }
      }

      let dpi = parseInt(dpiOpt, 10), dpiNote = '';
      if (dpiOpt === 'auto') {
        const nd = await nativeDpi(page);
        // 스캔 이미지 해상도 그대로(확대·축소 최소화). 너무 낮거나 높으면 200~600 범위로 맞춘다.
        dpi = nd ? Math.min(600, Math.max(200, Math.round(nd))) : 300;
        dpiNote = nd ? `원본 ${Math.round(nd)} DPI` : '이미지 없음 → 300 DPI';
      }
      let scale = dpi / 72;
      let vp = page.getViewport({ scale });
      if (vp.width * vp.height > MAX_PIXELS) {
        scale *= Math.sqrt(MAX_PIXELS / (vp.width * vp.height));
        vp = page.getViewport({ scale });
        reduced.push(`${i + 1}쪽(${Math.round(scale * 72)} DPI)`);
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      $('#busySub').textContent = `${stage} · 페이지 그리는 중`;
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      await w.setParameters({ user_defined_dpi: String(Math.round(scale * 72)), tessedit_pageseg_mode: '3' });
      // 1차: 그린 그대로 인식
      $('#busySub').textContent = `${stage} · 1차 인식`;
      let res = await w.recognize(canvas, {}, { text: true, blocks: true });
      let lines = L.linesFromBlocks(res.data.blocks);
      let pass = '원본';
      if (precise) {
        // 2차: 잡음 제거 이미지로 다시 인식 → 품질 점수(신뢰도×글자 수 합)가 높은 쪽 채택
        if (cancelled) throw Object.assign(new Error('취소됨'), { cancelled: true });
        stage = `${i + 1}쪽 2차(잡음 제거)`;
        $('#busySub').textContent = `${stage} 준비`;
        await nextFrame();
        const mc = medianCanvas(canvas);
        const res2 = await w.recognize(mc, {}, { text: true, blocks: true });
        mc.width = mc.height = 0;
        const lines2 = L.linesFromBlocks(res2.data.blocks);
        if (L.qualityScore(lines2) > L.qualityScore(lines)) { res = res2; lines = lines2; pass = '잡음 제거'; }
      }
      // 띄어쓰기는 잡음 제거 전 줄 목록 기준으로 맞춘다(문장 텍스트와 줄 수가 같아야 하므로)
      L.applySpacing(lines, res.data.text);
      const dn = L.dropNoise(lines);
      lines = dn.lines;
      if (dn.removed.length) noiseDropped.push(`${i + 1}쪽 ${dn.removed.length}개(${dn.removed.join(' ')})`);
      const n = await L.addTextLayer(doc.getPage(i), lines, (x, y) => vp.convertToPdfPoint(x, y), fonts);
      added += n;

      const t = pageText(lines);
      const conf = Math.round(res.data.confidence || 0);
      badge.textContent = n ? `신뢰도 ${conf}%` + (t.low ? ` · 확인 필요 ${t.low}곳` : '') : '글자 없음';
      badge.title = `인식 해상도 ${Math.round(scale * 72)} DPI` + (dpiNote ? ` (${dpiNote})` : '') + ` · 채택: ${pass} 이미지`;
      if (n) badge.classList.add(confClass(conf));
      card.querySelector('.txt').innerHTML = t.html || '(인식된 글자 없음)';
      results.push({ page: i + 1, conf, low: t.low, text: t.txt, dpi: Math.round(scale * 72) });

      canvas.width = canvas.height = 0;
      page.cleanup();
    }
    progress(indices.length, indices.length, '저장하는 중');
    $('#busyMsg').textContent = '검색 가능한 PDF 만드는 중…';
    await nextFrame();
    const outBytes = await doc.save();
    await pdf.destroy();

    const base = ocrSrc.name.replace(/\.pdf$/i, '');
    const fullText = results.map((r) => `===== ${r.page}쪽 =====\n` + (r.skipped ? '(기존 글자 있음 · 건너뜀)\n' : r.text)).join('\n');
    const txtBytes = new TextEncoder().encode('﻿' + fullText);
    const done = results.filter((r) => !r.skipped);
    const avg = done.length ? Math.round(done.reduce((a, r) => a + r.conf, 0) / done.length) : 0;
    const lows = done.reduce((a, r) => a + r.low, 0);
    let extra = '';
    if (lows) extra += `<p class="warn">※ 신뢰도 70% 미만 낱말 ${lows}곳은 아래 쪽별 결과에 <mark>주황색</mark>으로 표시했습니다. 원본과 대조해 보세요.</p>`;
    if (reduced.length) extra += `<p class="warn">※ 메모리 보호를 위해 다음 쪽은 해상도를 낮춰 인식했습니다: ${reduced.join(', ')}</p>`;
    if (noiseDropped.length) extra += `<p class="hint">※ 스캔 잡음으로 판단해 뺀 글자(한 글자·아주 작음·신뢰도 80% 미만): ${esc(noiseDropped.join(', '))}</p>`;
    if (fonts.missing) extra += `<p class="warn">※ 글꼴에 없는 글자 ${fonts.missing}개는 글자층에 넣지 못했습니다(텍스트 파일에는 들어 있음).</p>`;
    const copyBtn = document.createElement('button');
    showResult(
      [{ name: `${base}_OCR.pdf`, bytes: outBytes }, { name: `${base}_OCR.txt`, bytes: txtBytes, type: 'text/plain' }],
      `글자 인식 완료: ${done.length}쪽 인식` + (results.length - done.length ? `, ${results.length - done.length}쪽 건너뜀` : '') +
      (done.length ? ` · 평균 신뢰도 ${avg}% · 낱말 ${added}개` : ''), extra);
    copyBtn.className = 'btn'; copyBtn.textContent = '텍스트 복사';
    copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(fullText); copyBtn.textContent = '복사됨'; } catch { alert('복사하지 못했습니다. 텍스트 파일로 저장해 주세요.'); } };
    $('#resultActions').appendChild(copyBtn);
    // ZIP 버튼은 OCR 결과(PDF+TXT)에는 불필요하므로 숨김
    const zipBtn = $('#resultActions').querySelector('.btn.primary'); if (zipBtn) zipBtn.remove();
  }, true);
});

/* ---------- 오프라인(서비스 워커) ---------- */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'progress') $('#offline').textContent = `오프라인 준비 ${e.data.done}/${e.data.total}`;
    if (e.data && e.data.type === 'ready') { $('#offline').textContent = '오프라인 사용 가능'; $('#offline').classList.add('ready'); }
  });
  navigator.serviceWorker.register('sw.js').then(async (reg) => {
    await navigator.serviceWorker.ready;
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      if (e.data.ready) { $('#offline').textContent = '오프라인 사용 가능'; $('#offline').classList.add('ready'); }
      else $('#offline').textContent = '오프라인 준비 중…';
    };
    (reg.active || navigator.serviceWorker.controller)?.postMessage({ type: 'status' }, [ch.port2]);
  }).catch(() => { $('#offline').textContent = '온라인 전용'; });
} else {
  $('#offline').textContent = '온라인 전용';
}
