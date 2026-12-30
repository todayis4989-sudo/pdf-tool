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
// 다음 차례로 넘기기(화면이 그려질 틈을 줌). 화면에서 가려진 동안에는 브라우저가 타이머(setTimeout)를 늦추므로
// 메시지 채널로 넘긴다(메시지 작업은 타이머 늦추기 대상이 아님) — 백그라운드 인식이 쪽마다 수십 초씩 늘어지지 않게
const yieldCh = new MessageChannel(), yieldQ = [];
yieldCh.port1.onmessage = () => { const r = yieldQ.shift(); if (r) r(); };
const nextFrame = () => new Promise((r) => {
  if (document.visibilityState === 'visible') setTimeout(r, 0);
  else { yieldQ.push(r); yieldCh.port2.postMessage(0); }
});

// pdf.js 는 연산이 많은 쪽을 여러 조각으로 나눠 그리며, 조각 사이를 requestAnimationFrame 으로 기다린다
// (pdf.js 4.10.38 InternalRenderTask._scheduleNext, 표시용 그리기일 때). 그런데 화면이 꺼지거나 다른 앱이 앞에 있어
// 페이지가 hidden 이면 브라우저가 이 콜백을 부르지 않는다(HTML 표준 'update the rendering': hidden 문서는 제외).
// 그래서 그런 쪽에서 인식이 영영 멈췄다(사용자 폰: 27/66 에서 몇 시간 멈춤, 여기서는 rAF 를 막아 재현).
// 인식하는 동안만 rAF 를 메시지 채널 작업으로 바꿔, 보이든 안 보이든 다음 조각을 바로 그리게 한다.
let rafSaved = null;
function rafFree(on) {
  if (on && !rafSaved) {
    rafSaved = [window.requestAnimationFrame, window.cancelAnimationFrame];
    let id = 0; const dead = new Set();
    window.requestAnimationFrame = (cb) => {
      const k = ++id;
      yieldQ.push(() => { if (!dead.delete(k)) cb(performance.now()); });
      yieldCh.port2.postMessage(0);
      return k;
    };
    window.cancelAnimationFrame = (k) => { dead.add(k); };
  } else if (!on && rafSaved) {
    [window.requestAnimationFrame, window.cancelAnimationFrame] = rafSaved;
    rafSaved = null;
  }
}

/* ---------- 탭 ---------- */
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', p.id === b.dataset.tab));
  $('#result').hidden = true;
}));

/* ---------- 진행 표시 ---------- */
let cancelFn = null, stopRun = null;
const cancelError = () => Object.assign(new Error('취소됨'), { cancelled: true });
function busy(on, msg = '', sub = '') {
  $('#busy').hidden = !on;
  $('#busyNote').hidden = true;
  if (on) { $('#busyMsg').textContent = msg; $('#busySub').textContent = sub; $('#busyBar').removeAttribute('value'); }
  if (!on) { cancelFn = null; stopRun = null; $('#busyCancel').hidden = true; $('#busyCancel').disabled = false; }
}
function progress(done, total, sub) {
  $('#busyBar').max = total; $('#busyBar').value = done;
  if (sub !== undefined) $('#busySub').textContent = sub;
  if (typeof bgRun !== 'undefined' && bgRun.on) bgRunInfo($('#busyMsg').textContent);
}
// 취소: 작업별 정리(cancelFn)를 부르고, 그 작업이 끝나기를 기다리지 않고 바로 멈춘다.
// (Tesseract.js 의 terminate() 는 일꾼만 끊고 진행 중인 recognize() 를 끝내 주지 않으므로 기다리면 영원히 멈춘다)
$('#busyCancel').addEventListener('click', () => {
  $('#busyCancel').disabled = true;
  $('#busyMsg').textContent = '취소하는 중…';
  try { if (cancelFn) cancelFn(); } catch (e) { console.warn(e); }
  if (stopRun) stopRun(cancelError());
});

/* ---------- 안드로이드 앱(APK) 안에서 돌 때 ----------
 * 앱은 기기 안의 작은 서버(127.0.0.1)로 이 파일들을 띄우고 window.PdfApp 을 넣어 준다. 저장·공유·백그라운드 알림은
 * 웹뷰가 스스로 못 하므로 같은 서버의 /__app/ 주소로 앱에 부탁한다(인터넷으로 나가는 것은 없음).
 */
const APP = !!window.PdfApp;
const appCall = async (path, body) => {
  // 같은 기기의 다른 앱이 이 주소로 저장 등을 시키지 못하게, 앱이 웹뷰에만 알려 준 표(token)를 함께 보낸다
  const headers = { 'X-App-Token': window.PdfApp.token() };
  const r = await fetch('/__app/' + path, body ? { method: 'POST', body, headers } : { headers });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `앱 기능 오류(${r.status})`);
  return j;
};

/* ---------- 결과 표시·저장 ---------- */
// 잠깐 떴다 사라지는 알림(결과 목록은 그대로 두어 다른 파일도 이어서 저장할 수 있게)
let toastTimer = 0;
function toast(msg) {
  let t = $('#toast');
  if (!t) { t = Object.assign(document.createElement('div'), { id: 'toast', className: 'toast' }); t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}
function download(name, bytes, type = 'application/pdf') {
  if (APP) {
    toast(`저장하는 중: ${name}`);
    return appCall(`save?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`, new Blob([bytes], { type }))
      .then((j) => { toast(`저장했습니다: ${j.path || name}`); return true; }, (e) => { alert('저장 실패: ' + e.message); return false; });
  }
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return Promise.resolve(true);
}
async function share(files) {
  if (APP) {
    try {
      for (const f of files) await appCall(`share?name=${encodeURIComponent(f.name)}&type=${encodeURIComponent(f.type || 'application/pdf')}`, new Blob([f.bytes], { type: f.type || 'application/pdf' }));
    } catch (e) { alert('공유 실패: ' + e.message); }
    return;
  }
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
  const left = new Set(files), kept = (f) => { left.delete(f); if (!left.size && files.onSaved) files.onSaved(); }; // 모두 저장하면 화면을 비운다
  const fsize = (f) => (f.bytes.size !== undefined ? f.bytes.size : f.bytes.length); // 영상 조각은 Blob
  if (files.length > 1 && !files.noZip) {
    const z = document.createElement('button'); z.className = 'btn primary'; z.textContent = `ZIP 한 파일로 모두 저장 (${files.length}개)`;
    z.onclick = () => {
      const obj = {}; files.forEach((f) => (obj[f.name] = [f.bytes, { level: 0 }])); // level 0 = 압축 없이 그대로 담기
      const base = files[0].name.replace(/_p[\d-]+\.pdf$|\.pdf$/i, '');
      download(base + '_분할.zip', window.fflate.zipSync(obj), 'application/zip');
    };
    acts.appendChild(z);
  }
  if (files.length > 1 && files.noZip) {
    for (const del of files.canTrash ? [false, true] : [false]) {
    const z = document.createElement('button'); z.className = del ? 'btn danger' : 'btn primary';
    const label = del ? '모두 저장 후 원본삭제' : `모두 저장 (${files.length}개)`; z.textContent = label;
    z.onclick = async () => {
      z.disabled = true;
      const saved = [];
      for (const [i, f] of files.entries()) {
        z.textContent = `저장 중 ${i + 1} / ${files.length}`;
        if (!(await download(f.name, f.bytes, f.type))) break;
        saved.push(f);
        if (!APP) await new Promise((r) => setTimeout(r, 400)); // 브라우저가 연속 내려받기를 하나씩 받도록
      }
      if (del && saved.length) await trashOriginals(saved);
      z.disabled = false; z.textContent = label;
      saved.forEach(kept);
    };
    acts.appendChild(z);
    }
  }
  if (files.length && (navigator.canShare || APP)) {
    const s = document.createElement('button'); s.className = 'btn'; s.textContent = files.length > 1 ? '모두 공유' : '공유';
    s.onclick = () => share(files); acts.appendChild(s);
  }
  files.forEach((f) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="fn">${esc(f.name)}</span><span class="sz">${fmtSize(fsize(f))}${f.note ? ' · ' + esc(f.note) : ''}</span>`;
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = '저장';
    b.onclick = async () => { b.disabled = true; const ok = await download(f.name, f.bytes, f.type); if (ok) b.textContent = '저장됨 ✓'; b.disabled = false; if (ok) kept(f); };
    if (/^image\//.test(f.type || '')) { // 보정한 사진은 바로 눈으로 확인하게
      // 원본 크기 그림을 그대로 띄우면 한 장에 수십 MB 가 화면 쪽에 남았다(시험: 장마다 약 65MB 씩 쌓임) → 줄인 그림만 둔다
      const cv = document.createElement('canvas'); cv.className = 'rprev'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', f.name);
      createImageBitmap(new Blob([f.bytes], { type: f.type }), { resizeWidth: 1000, resizeQuality: 'high' })
        .then((m) => { cv.width = m.width; cv.height = m.height; cv.getContext('2d').drawImage(m, 0, 0); m.close(); }, () => cv.remove());
      li.classList.add('hasprev'); li.prepend(cv);
    }
    li.appendChild(b);
    if (files.canTrash) {
      const d = document.createElement('button'); d.className = 'btn small danger'; d.textContent = '저장 후 원본삭제';
      d.onclick = async () => { d.disabled = b.disabled = true; const ok = await download(f.name, f.bytes, f.type); if (ok) { b.textContent = '저장됨 ✓'; await trashOriginals([f]); } d.disabled = b.disabled = false; if (ok) kept(f); };
      li.appendChild(d);
    }
    list.appendChild(li);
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
function showNote(msg) {
  const box = $('#result');
  box.classList.remove('err');
  $('#resultMsg').textContent = msg;
  $('#resultActions').innerHTML = ''; $('#resultList').innerHTML = '';
  box.hidden = false;
}
async function run(msg, fn, cancellable = false) {
  $('#result').hidden = true;
  document.querySelectorAll('#resultList canvas').forEach((c) => { c.width = 0; });
  $('#resultList').innerHTML = $('#resultActions').innerHTML = ''; // 앞 결과 파일(사진 한 장에 수~수십 MB)을 놓아 준다
  busy(true, msg);
  $('#busyCancel').hidden = !cancellable;
  await nextFrame();
  const stopped = new Promise((_, reject) => { stopRun = reject; });
  try { await Promise.race([fn(), stopped]); } catch (e) { if (e && e.cancelled) showNote('작업을 취소했습니다.'); else showError(e); } finally { busy(false); }
}

/** 결과 상자를 비우고 맨 위로 */
function clearResult() {
  document.querySelectorAll('#resultList canvas').forEach((c) => { c.width = 0; });
  $('#resultList').innerHTML = $('#resultActions').innerHTML = ''; $('#result').hidden = true;
  window.scrollTo({ top: 0, behavior: 'smooth' });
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
    rm.onclick = () => { mergeItems.splice(i, 1); renderMerge(); if (!mergeItems.length) { $('#mergeName').value = ''; $('#mergeName').placeholder = '합본.pdf'; clearResult(); } }; // 마지막 파일을 빼면 처음 화면으로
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

/* ---------- 영상 쪼개기 ----------
 * mp4cut.js: 다시 인코딩하지 않고 키프레임 자리에서 잘라, 조각마다 목차(moov)를 새로 만들어 따로 재생되게 한다. */
let videoSrc = null;
const fmtTime = (sec) => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, x = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
$('#videoFile').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  videoSrc = null;
  await run('영상 읽는 중…', async () => {
    const info = await window.Mp4Cut.open(f);
    videoSrc = info;
    $('#videoInfo').textContent = `${f.name} · ${fmtTime(info.duration)} · ${fmtSize(f.size)}` +
      (info.hasVideo ? ` · ${Math.round(info.width)}×${Math.round(info.height)} · 키프레임 ${info.keys.length}개` : ' · 소리만 있음');
    $('#videoName').placeholder = f.name.replace(/\.[^.]+$/, '');
  });
});
$('#videoRun').addEventListener('click', () => {
  if (!videoSrc) return alert('먼저 영상을 선택하세요.');
  const mult = { KB: 1024, MB: 1048576, GB: 1073741824 }[$('#videoUnit').value];
  const limit = Math.floor(parseFloat($('#videoSize').value) * mult);
  if (!(limit > 0)) return alert('용량을 올바르게 입력하세요.');
  const info = videoSrc, name = info.file.name;
  const ext = (name.match(/\.(mp4|mov|m4v|3gp)$/i) || [, 'mp4'])[1].toLowerCase();
  const base = ($('#videoName').value.trim() || name.replace(/\.[^.]+$/, '')).replace(/\.(mp4|mov|m4v|3gp)$/i, '');
  run('영상 쪼개는 중…', async () => {
    await new Promise((r) => setTimeout(r, 30)); // 진행 화면이 먼저 그려지게
    const r = window.Mp4Cut.plan(info, limit);
    const w = String(r.pieces.length).length;
    const files = r.pieces.map((p, i) => ({ name: `${base}_${String(i + 1).padStart(Math.max(2, w), '0')}.${ext}`, bytes: p.blob, type: p.blob.type,
      note: `${fmtTime(p.start)}~${fmtTime(p.end)}` }));
    files.noZip = true; // 영상은 이미 압축된 데이터라 zip으로 묶어도 줄지 않고 메모리만 많이 쓴다
    let extra = '';
    if (r.oversize.length)
      extra = `<p class="warn">※ ${r.oversize.join(', ')}번 조각은 키프레임 사이 한 구간만으로도 한도를 넘어, 화질을 낮추지 않고 그대로 두었습니다.</p>`;
    if (r.pieces.length === 1) extra += '<p class="hint">영상 전체가 한도 이하라 한 조각입니다.</p>';
    showResult(files, `영상 쪼개기 완료: 파일 ${files.length}개 (원본 ${fmtSize(info.file.size)})`, extra);
  });
});

/* ---------- 사진 → PDF ---------- */
const photoItems = []; // {name, bytes, type, w, h(바로 세운 크기), rot(파일 방향에서 시계 방향으로 돌린 90° 수), prev(미리보기 캔버스), thumb, quad, auto, quadSrc}
const MAX_SCAN_PIXELS = 40e6; // 문서 보정 계산 상한(메모리 보호)

/** 캔버스를 시계 방향으로 90°×t 돌린 새 캔버스(앞 것은 비운다) */
function turnCanvas(c, t) {
  const o = document.createElement('canvas'); o.width = t & 1 ? c.height : c.width; o.height = t & 1 ? c.width : c.height;
  const x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2); x.rotate(t * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2);
  c.width = c.height = 0; return o;
}
/** 사진을 90°×t 더 돌리고 종이를 다시 찾는다 */
function turnPhoto(it, t) {
  it.rot = ((it.rot || 0) + t) & 3;
  if (t & 1) [it.w, it.h] = [it.h, it.w];
  it.prev = turnCanvas(it.prev, t); it.thumb = turnCanvas(it.thumb, t);
  for (let n = 0; n < t; n++) if (it.boxes) it.boxes = it.boxes.map((b) => ({ ...b, x0: 1 - b.y1, y0: b.x0, x1: 1 - b.y0, y1: b.x1 }));
  findPaper(it);
}
function findPaper(it) {
  const pd = it.prev.getContext('2d').getImageData(0, 0, it.prev.width, it.prev.height);
  const det = window.Scan.findPage(pd.data, it.prev.width, it.prev.height), k2 = it.w / it.prev.width;
  it.auto = det.found ? scaleQuad(det.quad, k2) : null;
  it.autoSrc = det.by === 'frame' ? 'frame' : 'auto';
  it.quad = it.auto || fullQuad(it.w, it.h);
  it.quadSrc = det.found ? it.autoSrc : 'full';
  it.inset = det.inset || null; it.cut = !!det.cut; // 사각틀 기준일 때: 편 그림에서 틀이 놓이는 자리, 바깥을 잘랐는지
  return { pd, quad: det.found ? det.quad : fullQuad(it.prev.width, it.prev.height) };
}
/** 글 띠를 그대로와 거꾸로 읽혀 어느 쪽이 글답게 읽히는지. 반환: 거꾸로 읽은 쪽이 앞서는 정도(신뢰도 차) */
async function upsideScore(ws, strips) {
  const score = async (w, strip, flip) => {
    const c = document.createElement('canvas'); c.width = strip.w; c.height = strip.h;
    const im = new ImageData(strip.w, strip.h), n = strip.g.length;
    for (let j = 0; j < n; j++) { const v = strip.g[flip ? n - 1 - j : j], i = j * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    c.getContext('2d').putImageData(im, 0, 0);
    const { data } = await w.recognize(await ocrBlob(c), {}, { blocks: true, text: true }); c.width = 0;
    let s = 0, m = 0;
    for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const q of l.words) { const t = q.text.replace(/[^가-힣A-Za-z0-9]/g, '').length; s += q.confidence * t; m += t; }
    return m ? s / m : 0;
  };
  // 실측(76장): 첫 띠의 차가 8 미만일 때 둘째 띠까지 더하면 모두 맞았다. 두 방향은 인식기 둘로 동시에 읽는다
  let sum = 0;
  for (const st of strips) {
    const [a, b] = await Promise.all([score(ws[0], st, false), score(ws[1], st, true)]);
    sum += b - a;
    if (Math.abs(sum) >= 8) break;
  }
  return sum;
}
/** 옆으로 눕거나 거꾸로 찍힌 사진 바로 세우기. ocr: 글자 인식기 둘(처음 필요할 때 띄운다) */
async function uprightPhoto(it, found, ocr) {
  const ax = window.Scan.textAxis(found.pd.data, it.prev.width, it.prev.height, found.quad);
  if (!ax || !ax.strips.length) return;
  let d = null, tm;
  try { d = await Promise.race([ocr().then((ws) => upsideScore(ws, ax.strips)), new Promise((_, no) => { tm = setTimeout(() => no(new Error('시간 초과')), 25000); })]); } catch (e) { console.warn('방향 읽기 실패', e); } finally { clearTimeout(tm); }
  const sure = d !== null && Math.abs(d) >= 6;
  if (ax.side && (sure || it.auto)) { turnPhoto(it, d > 0 ? 3 : 1); it.turned = sure ? 'auto' : 'unsure'; } // 종이도 글도 뚜렷하지 않은 사진(풍경 등)은 그대로 둔다
  else if (!ax.side && ax.ratio > 1.8 && d !== null && d > 5) { turnPhoto(it, 2); it.turned = 'auto'; } // 거꾸로인지는 차이가 뚜렷할 때만
}

function canvasFromBitmap(bmp, maxSide) {
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
const fullQuad = (w, h) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
const scaleQuad = (q, k) => q.map((p) => ({ x: p.x * k, y: p.y * k }));
const decodeImage = (bytes, type, opts = {}) =>
  createImageBitmap(new Blob([bytes], { type: type || 'image/jpeg' }), { imageOrientation: 'from-image', ...opts });

function renderPhotos() {
  const ol = $('#photoList'); ol.innerHTML = '';
  photoItems.forEach((it, i) => {
    const li = document.createElement('li');
    const src = { auto: '자동으로 찾음', frame: '인쇄 테두리 기준', full: '사진 전체', manual: '직접 맞춤' }[it.quadSrc];
    li.innerHTML = `<div class="thumbrow"><span class="tc"></span><div><div class="name">${i + 1}. ${esc(it.name)}</div>
      <div class="meta">${it.w}×${it.h}px · ${fmtSize(it.bytes.length)} · 모서리: ${src}${it.turned ? (it.turned === 'unsure' ? ' · <b>방향을 바꿨지만 확실하지 않습니다. 거꾸로면 [돌리기]를 누르세요</b>' : ' · 방향 바로 세움') : ''}</div></div></div>
      <div class="ctrl"><button class="btn grow">모서리 맞추기</button><button class="btn grow">지울 곳 지정${it.boxes && it.boxes.length ? ` (${it.boxes.length})` : ''}</button></div>
      <div class="ctrl"><button class="btn grow" title="오른쪽으로 90° 돌리기">돌리기 ↻</button><button class="btn" title="위로">▲</button><button class="btn" title="아래로">▼</button><button class="btn" title="빼기">✕</button></div>`;
    li.querySelector('.tc').appendChild(it.thumb);
    const [ed, er, tn, up, dn, rm] = li.querySelectorAll('button');
    tn.onclick = () => { turnPhoto(it, 1); it.turned = null; renderPhotos(); };
    ed.onclick = () => editQuad(it).then(renderPhotos);
    er.onclick = async () => { const r = await editBoxes(it.prev, it.boxes, it.keepInk); if (r) { it.boxes = r.boxes; it.keepInk = r.keepInk; renderPhotos(); } };
    up.onclick = () => { if (i > 0) { [photoItems[i - 1], photoItems[i]] = [photoItems[i], photoItems[i - 1]]; renderPhotos(); } };
    dn.onclick = () => { if (i < photoItems.length - 1) { [photoItems[i + 1], photoItems[i]] = [photoItems[i], photoItems[i + 1]]; renderPhotos(); } };
    rm.onclick = () => { photoItems.splice(i, 1); it.prev.width = it.thumb.width = 0; renderPhotos(); if (!photoItems.length) { $('#photoName').value = ''; $('#photoName').placeholder = photoNameHint(); clearResult(); } }; // 미리보기 메모리도 바로 돌려준다
    ol.appendChild(li);
  });
  if (photoItems.length && !$('#photoName').value) $('#photoName').placeholder = photoNameHint();
}

$('#photoFiles').addEventListener('change', async (ev) => {
  const files = [...ev.target.files]; ev.target.value = '';
  await run('사진 읽는 중…', async () => {
    const errs = []; let readers = null;
    for (let k = 0; k < files.length; k++) {
      const f = files[k];
      progress(k, files.length, `${k + 1} / ${files.length}`);
      const bytes = await readFile(f);
      let bmp;
      try { bmp = await decodeImage(bytes, f.type); }
      catch { errs.push(`${f.name}: 이 기기에서 열 수 없는 형식입니다(예: HEIC). 카메라 설정에서 JPG로 저장하거나 JPG로 바꿔 주세요.`); continue; }
      const it = { name: f.name, bytes, type: f.type, w: bmp.width, h: bmp.height,
        prev: canvasFromBitmap(bmp, 1400), thumb: canvasFromBitmap(bmp, 128) };
      bmp.close();
      await uprightPhoto(it, findPaper(it), async () => {
        $('#busySub').textContent = `${k + 1} / ${files.length} 글 방향 확인 중`;
        if (!readers) { // 한 번 실패하면 이번에 추가한 사진들은 방향 확인 없이 넘어간다
          readers = Promise.all([0, 1].map(async () => { const w = await newWorker('kor', { log: null }); await w.setParameters({ tessedit_pageseg_mode: '6', user_defined_dpi: '150' }); return w; }));
          readers.catch(() => {});
        }
        return readers;
      });
      photoItems.push(it);
      await nextFrame();
    }
    if (readers) { killedWorkers++; readers.then((ws) => ws.forEach((w) => w.terminate().catch(() => {})), () => {}); } // 보정할 메모리를 비워 둔다
    renderPhotos();
    if (errs.length) alert(errs.join('\n\n'));
  });
});

/** 모서리 편집기: 손가락으로 네 점을 끈다. 끄는 동안 손가락 아래를 3배 확대해 보여 준다. */
function editQuad(it) {
  return new Promise((resolve) => {
    const ed = $('#quadEd'), cv = $('#quadCv'), lp = $('#quadLoupe');
    ed.hidden = false;
    const wrap = cv.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const pad = 26; // 모서리 점이 가장자리에서 잘리지 않고 손가락으로 잡히도록 둘레 여백
    const fit = Math.min((wrap.clientWidth - 2 * pad - 8) / it.prev.width, (wrap.clientHeight - 2 * pad - 8) / it.prev.height);
    const cw = it.prev.width * fit, ch = it.prev.height * fit;
    cv.style.width = cw + 2 * pad + 'px'; cv.style.height = ch + 2 * pad + 'px';
    cv.width = Math.round((cw + 2 * pad) * dpr); cv.height = Math.round((ch + 2 * pad) * dpr);
    const ctx = cv.getContext('2d');
    const k = cw / it.w; // 원본 px → 화면 px
    let q = it.quad.map((p) => ({ ...p })), drag = -1, src = it.quadSrc;
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, cw + 2 * pad, ch + 2 * pad);
      ctx.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr);
      ctx.drawImage(it.prev, 0, 0, cw, ch);
      ctx.beginPath(); q.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k))); ctx.closePath();
      ctx.fillStyle = 'rgba(45,108,223,.12)'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#2d6cdf'; ctx.stroke();
      q.forEach((p, i) => { ctx.beginPath(); ctx.arc(p.x * k, p.y * k, i === drag ? 16 : 13, 0, 7); ctx.fillStyle = 'rgba(45,108,223,.55)'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(); });
    };
    const loupe = (p) => {
      const lc = lp.getContext('2d'), z = 3, r = 80, pk = it.prev.width / it.w;
      lc.fillStyle = '#000'; lc.fillRect(0, 0, 160, 160);
      lc.imageSmoothingEnabled = false;
      lc.drawImage(it.prev, p.x * pk - r / z, p.y * pk - r / z, (2 * r) / z, (2 * r) / z, 0, 0, 160, 160);
      lc.strokeStyle = '#ff3b30'; lc.lineWidth = 1.5; lc.beginPath(); lc.moveTo(80, 60); lc.lineTo(80, 100); lc.moveTo(60, 80); lc.lineTo(100, 80); lc.stroke();
      lp.style.display = 'block';
      // 손가락과 반대쪽 위 구석에 표시
      lp.style.left = p.x * k < cw / 2 ? 'auto' : '8px'; lp.style.right = p.x * k < cw / 2 ? '8px' : 'auto';
    };
    const at = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - pad) / k, y: (e.clientY - r.top - pad) / k }; };
    const down = (e) => {
      const p = at(e); let best = -1, bd = 48 / k;
      q.forEach((c, i) => { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { drag = best; cv.setPointerCapture(e.pointerId); loupe(q[drag]); draw(); }
    };
    const move = (e) => {
      if (drag < 0) return;
      const p = at(e);
      q[drag] = { x: Math.min(it.w, Math.max(0, p.x)), y: Math.min(it.h, Math.max(0, p.y)) };
      src = 'manual'; loupe(q[drag]); draw();
    };
    const up = () => { drag = -1; lp.style.display = 'none'; draw(); };
    cv.onpointerdown = down; cv.onpointermove = move; cv.onpointerup = up; cv.onpointercancel = up;
    const close = (save) => {
      if (save) {
        if (window.Scan.polyArea(q) < 0.02 * it.w * it.h) { alert('네 점이 너무 가깝습니다. 종이 모서리에 맞춰 주세요.'); return; }
        it.quad = q; it.quadSrc = src;
      }
      ed.hidden = true; cv.onpointerdown = cv.onpointermove = cv.onpointerup = cv.onpointercancel = null; resolve();
    };
    $('#quadAuto').onclick = () => { if (!it.auto) return alert('종이 경계를 자동으로 찾지 못했습니다. 점을 직접 끌어 맞춰 주세요.'); q = it.auto.map((p) => ({ ...p })); src = it.autoSrc; draw(); };
    $('#quadFull').onclick = () => { q = fullQuad(it.w, it.h); src = 'full'; draw(); };
    $('#quadCancel').onclick = () => close(false);
    $('#quadOk').onclick = () => close(true);
    draw();
  });
}

/** 지울 곳 지정: 그림 위에 손가락으로 네모를 그린다. 반환: { boxes: [{x0,y0,x1,y1}(0~1 비율)], keepInk } 또는 null(취소) */
function editBoxes(img, boxes0, keep0) {
  return new Promise((resolve) => {
    const ed = $('#boxEd'), cv = $('#boxCv'); ed.hidden = false;
    $('#boxInk').checked = keep0 !== false;
    const wrap = cv.parentElement, dpr = window.devicePixelRatio || 1;
    const fit = Math.min((wrap.clientWidth - 16) / img.width, (wrap.clientHeight - 16) / img.height), cw = img.width * fit, ch = img.height * fit;
    cv.style.width = cw + 'px'; cv.style.height = ch + 'px'; cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    const ctx = cv.getContext('2d'), boxes = (boxes0 || []).map((b) => ({ ...b })); let cur = null, st = null;
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(img, 0, 0, cw, ch);
      for (const b of cur ? [...boxes, cur] : boxes) { const a = [b.x0 * cw, b.y0 * ch, (b.x1 - b.x0) * cw, (b.y1 - b.y0) * ch]; ctx.fillStyle = 'rgba(220,38,38,.25)'; ctx.fillRect(...a); ctx.lineWidth = 2; ctx.strokeStyle = '#dc2626'; ctx.strokeRect(...a); }
      $('#boxUndo').disabled = $('#boxClear').disabled = !boxes.length;
    };
    const at = (e) => { const r = cv.getBoundingClientRect(), c = (v) => Math.max(0, Math.min(1, v)); return { x: c((e.clientX - r.left) / cw), y: c((e.clientY - r.top) / ch) }; };
    const span = (e) => { const p = at(e); return { x0: Math.min(st.x, p.x), y0: Math.min(st.y, p.y), x1: Math.max(st.x, p.x), y1: Math.max(st.y, p.y) }; };
    wrap.onpointerdown = (e) => { st = at(e); wrap.setPointerCapture(e.pointerId); }; // 그림 바깥에서 시작해도 가장자리까지 잡히게
    wrap.onpointermove = (e) => { if (st) { cur = span(e); draw(); } };
    wrap.onpointerup = (e) => { if (!st) return; const b = span(e); st = cur = null; if ((b.x1 - b.x0) * cw > 6 && (b.y1 - b.y0) * ch > 6) boxes.push(b); draw(); };
    wrap.onpointercancel = () => { st = cur = null; draw(); };
    const close = (v) => { ed.hidden = true; wrap.onpointerdown = wrap.onpointermove = wrap.onpointerup = wrap.onpointercancel = null; resolve(v); };
    $('#boxUndo').onclick = () => { boxes.pop(); draw(); };
    $('#boxClear').onclick = () => { boxes.length = 0; draw(); };
    $('#boxCancel').onclick = () => close(null);
    $('#boxOk').onclick = () => close({ boxes, keepInk: $('#boxInk').checked });
    draw();
  });
}

/* ---------- PDF 지우기: 한 쪽에서 지정한 자리를 여러 쪽에서 지운다 ---------- */
let eraseSrc = null; // { name, bytes, pages, boxes, keepInk }
const openPdf = (bytes) => pdfjsLib.getDocument({ data: bytes.slice(), cMapUrl: abs('lib/pdfjs/cmaps/'), cMapPacked: true,
  standardFontDataUrl: abs('lib/pdfjs/standard_fonts/'), isEvalSupported: false, isImageDecoderSupported: false }).promise;
async function pageCanvas(pdf, n, maxSide) {
  const page = await pdf.getPage(n), v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: maxSide / Math.max(v1.width, v1.height) });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return c;
}
function eraseInfo() {
  const e = eraseSrc, n = e.boxes.length;
  $('#eraseInfo').textContent = `${e.name} · 전체 ${e.pages}쪽 · ${fmtSize(e.bytes.length)} · ` + (n ? `지울 곳 ${n}군데 지정함` : '아직 지울 곳을 지정하지 않았습니다');
}
$('#eraseFile').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  await run('PDF 읽는 중…', async () => { const bytes = await readFile(f); eraseSrc = { name: f.name, bytes, pages: await C.pageCount(bytes, f.name), boxes: [], keepInk: true }; eraseInfo(); });
});
$('#erasePick').addEventListener('click', async () => {
  if (!eraseSrc) return alert('먼저 PDF를 선택하세요.');
  const n = Math.max(1, Math.min(eraseSrc.pages, parseInt($('#eraseBase').value, 10) || 1)); $('#eraseBase').value = n;
  let c = null;
  await run('쪽 그리는 중…', async () => { const pdf = await openPdf(eraseSrc.bytes); try { c = await pageCanvas(pdf, n, 1600); } finally { pdf.destroy(); } });
  if (!c) return;
  const r = await editBoxes(c, eraseSrc.boxes, eraseSrc.keepInk);
  if (r) { eraseSrc.boxes = r.boxes; eraseSrc.keepInk = r.keepInk; eraseInfo(); }
});
$('#eraseRun').addEventListener('click', () => {
  const e = eraseSrc;
  if (!e) return alert('먼저 PDF를 선택하세요.');
  if (!e.boxes.length) return alert('[지울 곳 지정]을 눌러 지울 자리를 네모로 그려 주세요.');
  let want;
  try { const t = $('#eraseRanges').value.trim(); want = t ? [...new Set(C.parseRanges(t, e.pages).flat())].sort((a, b) => a - b) : Array.from({ length: e.pages }, (_, i) => i); } catch (x) { return alert(x.message); }
  run('PDF에서 지우는 중…', async () => {
    let stop = false; cancelFn = () => { stop = true; };
    const pdf = await openPdf(e.bytes), doc = await PDFDocument.load(e.bytes, { updateMetadata: false });
    try {
      for (const [k, idx] of want.entries()) {
        if (stop) return;
        progress(k, want.length, `${k + 1} / ${want.length}쪽`); await nextFrame();
        const page = await pdf.getPage(idx + 1), v1 = page.getViewport({ scale: 1 }), out = doc.getPage(idx);
        const s = Math.min(300 / 72, Math.sqrt(MAX_PIXELS / (v1.width * v1.height))), vp = page.getViewport({ scale: s });
        for (const b of e.boxes) {
          // 네모와 둘레 여백만 300dpi 로 그려 지우고, 네모 크기의 그림을 그 자리에 덮는다
          const x0 = Math.floor(b.x0 * vp.width), y0 = Math.floor(b.y0 * vp.height), x1 = Math.ceil(b.x1 * vp.width), y1 = Math.ceil(b.y1 * vp.height), M = 80;
          const ox = Math.max(0, x0 - M), oy = Math.max(0, y0 - M), W = Math.min(Math.ceil(vp.width), x1 + M) - ox, H = Math.min(Math.ceil(vp.height), y1 + M) - oy;
          const c = document.createElement('canvas'); c.width = W; c.height = H;
          const cx = c.getContext('2d', { willReadFrequently: true }); cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H);
          await page.render({ canvasContext: cx, viewport: page.getViewport({ scale: s, offsetX: -ox, offsetY: -oy }) }).promise;
          const px = cx.getImageData(0, 0, W, H).data; c.width = c.height = 0;
          const q = { x0: x0 - ox, y0: y0 - oy, x1: Math.min(W, x1 - ox), y1: Math.min(H, y1 - oy) };
          window.Scan.eraseBox(px, W, H, q, e.keepInk);
          const im = await doc.embedPng(await cropPng(px, W, q));
          const P = (x, y) => vp.convertToPdfPoint(x + ox, y + oy), bl = P(q.x0, q.y1), br = P(q.x1, q.y1), tl = P(q.x0, q.y0); // 회전된 쪽도 보이는 방향대로
          out.drawImage(im, { x: bl[0], y: bl[1], width: Math.hypot(br[0] - bl[0], br[1] - bl[1]), height: Math.hypot(tl[0] - bl[0], tl[1] - bl[1]),
            rotate: window.PDFLib.degrees((Math.atan2(br[1] - bl[1], br[0] - bl[0]) * 180) / Math.PI) });
        }
        page.cleanup();
      }
    } finally { pdf.destroy(); }
    progress(want.length, want.length, 'PDF 저장 중');
    const bytes = await doc.save(), chk = await openPdf(bytes);
    let pv; try { pv = await pageCanvas(chk, want[0] + 1, 1000); } finally { chk.destroy(); }
    showResult([{ name: e.name.replace(/\.pdf$/i, '') + '_지움.pdf', bytes }], `지우기 완료: ${want.length}쪽, 쪽마다 ${e.boxes.length}군데`,
      '<p class="hint">※ 지정한 자리를 종이 색 그림으로 덮은 것입니다. 덮인 자리의 원래 내용은 파일 안에 남아 있어 꺼낼 수도 있으니, 주민번호 같은 비밀을 가리는 용도로는 쓰지 마세요.</p>');
    pv.className = 'rprev'; $('#resultList li').classList.add('hasprev'); $('#resultList li').prepend(pv);
  }, true);
});

/*
 * 글자 인식에 넘길 PNG 를 직접 만든다(화소 그대로 무손실 RGB).
 * 캔버스를 그대로 넘기면 Tesseract.js 가 canvas.toBlob() 으로 PNG 를 만드는데, 크롬은 메인 스레드의 PNG 를 '한가한 틈'
 * (idle task)에만 만들고, 그 틈이 오지 않으면 모바일에서 4초를 기다린 뒤에야 바로 만들기로 넘어간다
 * (Chromium canvas_async_blob_creator.cc: use_idle_encoding, kIdleTaskStartTimeoutDelayMs 4000·끝내기 9000).
 * 화면이 꺼진 동안에는 인식 한 번(쪽 전체·다시 읽기 수십 번)마다 이 대기가 붙어 한 쪽에 수십 분이 걸릴 수 있었다.
 */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC_T[(c ^ out[i]) & 255] ^ (c >>> 8);
  dv.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}
/* 압축은 브라우저 내장(CompressionStream)을 쓴다. fflate 의 나눠 압축하기(Zlib)는 같은 무늬가 되풀이되는 글씨 그림에서
 * 가끔 깨진 PNG 를 만들어 인식기가 'Aborted(-1)' 로 죽었다(시험: 96장 중 1장. 한 번에 압축하는 zlibSync 는 0장). */
async function ocrBlob(c) {
  const w = c.width, h = c.height, cx = c.getContext('2d'), idat = [];
  const band = Math.max(1, Math.floor(4e6 / (w * 4)));
  const rows = (y0) => {
    const bh = Math.min(band, h - y0), px = cx.getImageData(0, y0, w, bh).data, raw = new Uint8Array(bh * (1 + w * 3));
    for (let y = 0, o = 0, i = 0; y < bh; y++) { raw[o++] = 0; for (let x = 0; x < w; x++, i += 4) { raw[o++] = px[i]; raw[o++] = px[i + 1]; raw[o++] = px[i + 2]; } }
    return raw;
  };
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate'), rd = cs.readable.getReader(), wr = cs.writable.getWriter();
    const read = (async () => { for (;;) { const { done, value } = await rd.read(); if (done) return; idat.push(pngChunk('IDAT', value)); } })();
    const write = (async () => { for (let y = 0; y < h; y += band) await wr.write(rows(y)); await wr.close(); })();
    await Promise.all([read, write]);
  } else {
    const raw = new Uint8Array(h * (1 + w * 3));
    for (let y = 0; y < h; y += band) raw.set(rows(y), y * (1 + w * 3));
    idat.push(pngChunk('IDAT', window.fflate.zlibSync(raw, { level: 1 })));
  }
  const hd = new Uint8Array(13), dv = new DataView(hd.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); hd[8] = 8; hd[9] = 2; // 8비트 RGB
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', hd), ...idat, pngChunk('IEND', new Uint8Array(0))], { type: 'image/png' });
}

const canvasToPng = (c) => new Promise((res, rej) => c.toBlob(async (b) => (b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error('PNG 변환 실패'))), 'image/png'));

const eraseCameraMark = (...a) => window.ScanJob.eraseCameraMark(...a);

/**
 * '원본 그대로'에서 워터마크 지우기: 원본 사진 데이터는 그대로 두고, 워터마크 상자만 PNG 조각으로 만들어
 * PDF 에서 사진 위에 덮는다. 반환: imgpdf 의 patches 배열 또는 null
 */
async function markPatch(it, notes, unmark) {
  // 색 변환 없이 풀어야 PDF 에 그대로 들어간 원본 사진(DeviceRGB)과 덮는 조각의 색이 같다
  const raw = { colorSpaceConversion: 'none' };
  const rot = it.rot || 0, rw = rot & 1 ? it.h : it.w, rh = rot & 1 ? it.w : it.h;
  let bmp = await decodeImage(it.bytes, it.type, raw);
  if (bmp.width * bmp.height > MAX_SCAN_PIXELS) {
    const k = Math.sqrt(MAX_SCAN_PIXELS / (bmp.width * bmp.height));
    bmp.close();
    bmp = await decodeImage(it.bytes, it.type, { ...raw, resizeWidth: Math.round(rw * k), resizeHeight: Math.round(rh * k), resizeQuality: 'high' });
  }
  let W = bmp.width, H = bmp.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0); bmp.close();
  let px = cx.getImageData(0, 0, W, H).data;
  c.width = c.height = 0;
  await nextFrame();
  let mk = unmark ? eraseCameraMark(px, W, H, it.name, notes) : null; // 워터마크는 찍힌 방향 그대로일 때 아래쪽에 있다
  for (let t = 0; t < rot; t++) { if (mk) mk = { x0: H - mk.y1, y0: mk.x0, x1: H - mk.y0, y1: mk.x1 }; const o = window.Scan.turnPx(px, W, H, 1); px = o.d; W = o.w; H = o.h; }
  const at = (it.boxes || []).map((b) => ({ x0: Math.max(0, Math.floor(b.x0 * W)), y0: Math.max(0, Math.floor(b.y0 * H)), x1: Math.min(W, Math.ceil(b.x1 * W)), y1: Math.min(H, Math.ceil(b.y1 * H)) })).filter((b) => b.x1 > b.x0 && b.y1 > b.y0);
  await window.ScanJob.eraseBoxes(px, W, H, it, notes);
  if (mk) at.push(mk);
  // 조각은 상자 전체를 불투명으로 만든다(바뀐 화소만 남기고 둘레를 투명하게 하면 캔버스가 투명 화소의 색을 검정으로
  // 저장해, 보기 프로그램이 줄여 그릴 때 경계가 검은 잔줄로 보였다 — 시험으로 확인)
  const list = [];
  for (const b of at) list.push({ bytes: await cropPng(px, W, b), x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, W, H });
  return list.length ? list : null;
}
/** 화소 배열에서 상자만 잘라 PNG 로 */
async function cropPng(px, W, b) {
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0, out = new ImageData(bw, bh);
  for (let y = 0; y < bh; y++) out.data.set(px.subarray(((b.y0 + y) * W + b.x0) * 4, ((b.y0 + y) * W + b.x1) * 4), y * bw * 4);
  const pc = document.createElement('canvas'); pc.width = bw; pc.height = bh;
  pc.getContext('2d').putImageData(out, 0, 0);
  const bytes = await canvasToPng(pc); pc.width = pc.height = 0;
  return bytes;
}

/**
 * 사진 1장 보정. 계산은 사진마다 새로 띄운 작업자(scanjob.js)에서 하고, 끝나면 작업자를 없애 메모리를 통째로 돌려받는다.
 * 화면 쪽에서 계산하던 때에는 큰 사진의 화소 버퍼 여러 벌(장당 수백 MB)이 정리되기 전에 다음 사진이 시작됐고,
 * 계산하는 동안 화면도 멈춰 있었다(사용자 폰: 한 장 하고 다음 장에서 멈춤).
 */
let scanWorker = null;
function scanInWorker(job) {
  return new Promise((ok, no) => {
    const w = scanWorker = new Worker('scanjob.js');
    cancelFn = () => { w.terminate(); scanWorker = null; };
    $('#busyBar').removeAttribute('value'); // 한 장 안에서는 얼마나 남았는지 알 수 없으므로 움직이는 막대로
    const end = (f, v) => { w.terminate(); if (scanWorker === w) scanWorker = null; f(v); };
    w.onmessage = (e) => { if (e.data.step) $('#busySub').textContent = `${job.label || ''}${e.data.step}`; else if (e.data.error) end(no, new Error(e.data.error)); else end(ok, e.data); };
    w.onerror = (e) => { e.preventDefault(); end(no, new Error(e.message || '작업자를 띄우지 못했습니다')); };
    w.postMessage(job);
  });
}
async function scanJob(it, fix, notes, kind = 'png', only = false) {
  const job = { only, kind, fix, label: $('#busySub').textContent.replace(/ 사진 보정 중$/, '') + ' · ',
    it: { name: it.name, blob: new Blob([it.bytes], { type: it.type || 'image/jpeg' }), w: it.w, h: it.h, quad: it.quad, quadSrc: it.quadSrc, rot: it.rot, inset: it.inset, cut: it.cut, boxes: it.boxes, keepInk: it.keepInk } };
  let r;
  if (typeof Worker === 'function' && typeof OffscreenCanvas === 'function') {
    try { r = await scanInWorker(job); } catch (e) { console.warn('작업자 실패, 화면 쪽에서 다시 계산', e); }
  }
  if (!r) r = await window.ScanJob.run(job, () => nextFrame());
  notes.push(...r.notes);
  return r.bytes;
}

/** 저장이 끝나면 사진 목록·결과를 비우고 처음 화면으로. 고른 보정 항목은 그대로 둔다 */
function photoReset(files, more = []) {
  photoItems.forEach((it) => { it.prev.width = it.thumb.width = 0; });
  photoItems.length = 0; $('#photoName').value = ''; $('#photoName').placeholder = photoNameHint(); renderPhotos();
  document.querySelectorAll('#resultList canvas').forEach((c) => { c.width = 0; });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (!APP) toast('저장했습니다. 다음 사진을 추가하세요.'); // 앱은 저장·원본 삭제 결과를 이미 알렸다
  if (!more.length) { clearResult(); return; } // 사진은 깨끗이 비운다
  showNote(files.length > 1 ? `저장했습니다 — ${files.length}장` : `저장했습니다 — ${files[0].name}`);
  const add = (t, cls, fn) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = t; b.onclick = fn; $('#resultActions').appendChild(b); };
  if (navigator.canShare || APP) add('방금 저장한 것 공유', '', () => share(files));
  more.forEach((m) => add(m[0], '', m[1]));
}
const foldNotes = (notes) => (notes.length ? `<details class="hint"><summary>자세히</summary>※ ${notes.map(esc).join('<br>※ ')}</details>` : '');

/* ---------- 사진 → 사진(보정만) ---------- */
const photoOut = () => document.querySelector('input[name=pout]:checked').value; // pdf | jpg | png
function photoNameHint() {
  const k = photoOut(), base = photoItems.length ? photoItems[0].name.replace(/\.[^.]+$/, '') : '사진';
  return k === 'pdf' ? base + '.pdf' : `${base}_보정.${k}`;
}
/** 체크한 보정. mode: none(원본 그대로) | flat(색은 그대로, 펴기만) | bw | gray | color */
function photoFix() {
  const warp = $('#photoWarp').checked, curl = $('#photoCurl').checked, white = $('#photoWhite').checked, unmark = $('#photoMark').checked;
  const mode = white ? document.querySelector('input[name=pcolor]:checked').value : (warp || curl ? 'flat' : 'none');
  const clean = white && mode !== 'gray' && $('#photoClean').checked;
  const how = [warp && '틀어진 것 바로잡기', curl && '휜 종이 펴기', white && '그림자 제거' + { bw: '(흑백)', gray: '(회색조)', color: '' }[mode], clean && '뒷면 비침·얼룩·펀치 구멍 지우기', unmark && '워터마크 지우기'].filter(Boolean).join(' + ');
  return { warp, curl, unmark, mode, clean, how };
}
let autoFix = false; // 사진으로 저장을 골라 앱이 펴기를 켜 둔 상태(PDF 로 돌아가면 되돌린다)
['#photoWarp', '#photoCurl', '#photoWhite'].forEach((q) => $(q).addEventListener('change', () => { autoFix = false; $('#whiteKind').hidden = !$('#photoWhite').checked; }));
function syncPhotoOut() {
  const img = photoOut() !== 'pdf';
  // 사진으로 저장하면서 아무 보정도 없으면 고칠 것이 없다 → 펴기를 켜 둔다
  if (img && photoFix().mode === 'none') { $('#photoWarp').checked = $('#photoCurl').checked = true; autoFix = true; }
  else if (!img && autoFix) { $('#photoWarp').checked = $('#photoCurl').checked = false; autoFix = false; }
  $('#photoName').placeholder = photoNameHint();
  document.querySelectorAll('#photo .pdfonly').forEach((e) => { e.hidden = img; });
  $('#photoRun').textContent = img ? '사진 보정하기' : 'PDF 만들기';
}
document.querySelectorAll('input[name=pout]').forEach((e) => e.addEventListener('change', syncPhotoOut));
// 앱을 열 때마다 index.html 의 기본값(PNG·흑백·비침 지우기)으로 시작한다. 앞 판이 기억해 둔 선택은 지운다
try { localStorage.removeItem('photoOpts'); } catch { /* 무시 */ }
const syncClean = () => { $('#photoCleanRow').hidden = document.querySelector('input[name=pcolor]:checked').value === 'gray'; };
document.querySelectorAll('input[name=pcolor]').forEach((e) => e.addEventListener('change', syncClean));
syncClean(); syncPhotoOut();
if (!APP) { $('#webTag').hidden = $('#webNote').hidden = false; }

/** 보정한 사진을 저장한 뒤 그 원본을 휴지통으로 보낸다(앱에서만). 안드로이드가 확인 창을 한 번 띄운다 — 앱이 없앨 수 없는 창이다 */
async function trashOriginals(saved) {
  const its = [...new Set(saved.map((f) => f.src))].filter((it) => it && !it.trashed), n = its.length;
  if (!APP || !n) return toast('원본은 이미 휴지통으로 보냈습니다.');
  try {
    const j = await appCall('trash', JSON.stringify(its.map((it) => ({ name: it.name, size: it.bytes.length }))));
    if (j.done >= n) { its.forEach((it) => { it.trashed = true; }); toast(`저장했습니다. 원본 ${n}장은 휴지통으로 보냈습니다.`); }
    else if (j.done) alert(`원본 ${n}장 가운데 ${j.done}장만 휴지통으로 보냈습니다. 나머지는 갤러리에서 직접 지워 주세요.`);
    else if (j.why === 'no') toast('저장했습니다. 원본은 그대로 두었습니다.');
    else alert('보정한 사진은 저장했습니다. ' + (j.why === 'old' ? '안드로이드 11보다 낮은 기기에서는 앱이 원본을 지울 수 없습니다. 갤러리에서 직접 지워 주세요.'
      : '다만 원본이 갤러리 어디에 있는지 확인할 수 없어 지우지 못했습니다(클라우드 사진 등). 갤러리에서 직접 지워 주세요.'));
  } catch (e) { alert('보정한 사진은 저장했지만 원본을 지우지 못했습니다: ' + e.message); }
}

async function photosToPhotos(fix) {
  const { mode, unmark } = fix;
  const kind = photoOut(), type = kind === 'png' ? 'image/png' : 'image/jpeg';
  if (mode === 'none' && !unmark && !photoItems.some((it) => it.rot || (it.boxes && it.boxes.length))) return alert('고칠 내용이 없습니다. [보정]에서 필요한 것을 체크해 주세요.');
  const typed = $('#photoName').value.trim().replace(/\.(pdf|jpe?g|png)$/i, '');
  await run('사진 보정 중…', async () => {
    const files = [], notes = [], used = new Set();
    for (let k = 0; k < photoItems.length; k++) {
      const it = photoItems[k];
      progress(k, photoItems.length, `${k + 1} / ${photoItems.length} 사진 보정 중`);
      await nextFrame();
      const bytes = await scanJob(it, fix, notes, kind, mode === 'none');
      if (!bytes) continue;
      const base = typed ? typed + (photoItems.length > 1 ? '_' + String(k + 1).padStart(2, '0') : '') : it.name.replace(/\.[^.]+$/, '') + '_보정';
      let name = `${base}.${kind}`;
      for (let n = 2; used.has(name); n++) name = `${base}_${n}.${kind}`;
      used.add(name);
      files.push({ name, bytes, type, src: it });
    }
    files.noZip = true; files.canTrash = APP; files.onSaved = () => photoReset(files);
    const extra = foldNotes(notes);
    showResult(files, files.length ? `사진 보정 완료: ${files.length}장 (${fix.how || (photoItems.some((it) => it.boxes && it.boxes.length) ? '지정한 곳 지우기' : '방향 바로 세우기')})`
      : '고칠 것을 찾지 못해 새 사진을 만들지 않았습니다. [보정]에서 "틀어진 것 바로잡기"를 체크하면 종이를 반듯하게 폅니다.', extra);
  }, true);
}

async function startOcrWith(name, bytes) {
  ocrSrc = { name, bytes, pages: await C.pageCount(bytes, name) };
  $('#ocrInfo').textContent = `${name} · 전체 ${ocrSrc.pages}쪽 · ${fmtSize(bytes.length)}`;
  $('#ocrPages').innerHTML = '';
  document.querySelector('.tabs button[data-tab=ocr]').click();
  $('#ocrRun').click();
}

$('#photoRun').addEventListener('click', async () => {
  if (!photoItems.length) return alert('먼저 사진을 추가하세요.');
  const fix = photoFix(), { mode, unmark } = fix;
  if (photoOut() !== 'pdf') return photosToPhotos(fix);
  const pageSel = $('#photoPage').value;
  let name = ($('#photoName').value.trim() || $('#photoName').placeholder || '사진.pdf');
  if (!/\.pdf$/i.test(name)) name += '.pdf';
  const goOcr = $('#photoOcr').checked;
  let made = null;
  await run('PDF 만드는 중…', async () => {
    const imgs = [], notes = [];
    for (let k = 0; k < photoItems.length; k++) {
      const it = photoItems[k];
      progress(k, photoItems.length, `${k + 1} / ${photoItems.length} 사진 ${mode === 'none' ? '넣는 중' : '보정 중'}`);
      await nextFrame();
      if (mode === 'none') {
        let bytes = it.bytes;
        if (!window.ImgPdf.isJpeg(bytes) && !window.ImgPdf.isPng(bytes)) {
          const bmp = await decodeImage(bytes, it.type);
          const c = canvasFromBitmap(bmp, Math.max(bmp.width, bmp.height)); bmp.close();
          bytes = await canvasToPng(c); c.width = c.height = 0;
          notes.push(`${it.name}: JPG·PNG가 아니어서 픽셀 그대로 PNG로 바꿔 넣었습니다`);
        }
        // 원본 사진은 늘리지 않는다: '자동'이면 사진 비율 그대로
        const patches = unmark || (it.boxes && it.boxes.length) ? await markPatch(it, notes, unmark) : null;
        imgs.push({ name: it.name, bytes, pageMode: pageSel === 'auto' ? 'fit' : pageSel, patches, turn: it.rot || 0 });
      } else {
        imgs.push({ name: it.name, bytes: await scanJob(it, fix, notes), pageMode: pageSel });
      }
    }
    progress(photoItems.length, photoItems.length, 'PDF 저장 중');
    const r = await window.ImgPdf.imagesToPdf(imgs, {});
    notes.push(...r.notes);
    made = { name, bytes: r.bytes };
    if (!goOcr) {
      const extra = foldNotes(notes), out = [made];
      out.onSaved = () => photoReset(out, [['이 PDF로 글자 인식', () => startOcrWith(made.name, made.bytes)]]);
      showResult(out, `PDF 만들기 완료: ${r.pages}쪽 (${mode === 'none' ? '원본 그대로' : fix.how})`, extra);
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = '이 PDF로 글자 인식';
      b.onclick = () => startOcrWith(made.name, made.bytes);
      $('#resultActions').appendChild(b);
    }
  }, true);
  if (goOcr && made) await startOcrWith(made.name, made.bytes);
});

/* ---------- 글자 인식(OCR) ---------- */
let ocrSrc = null;
let worker = null, workerLang = null, killedWorkers = 0;
// 취소로 끊은 Tesseract 일꾼에게, 그림 변환을 마친 인식 일감이 뒤늦게 보내지면 라이브러리 안에서
// '처리되지 않은 오류'(null 의 postMessage)가 난다(시험으로 확인). 이미 취소한 일이므로 그 오류만 넘긴다.
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  if (killedWorkers && r instanceof TypeError && /postMessage/.test(r.message) && /tesseract/.test(r.stack || '')) e.preventDefault();
});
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
  const w = await newWorker(lang, hub);
  w.__hub = hub;
  worker = w; workerLang = lang;
  return w;
}
const newWorker = (lang, hub) => window.Tesseract.createWorker(lang.split('+'), 1 /* LSTM 전용 */, {
    workerPath: abs('lib/tesseract/worker.min.js'),
    corePath: abs('lib/tesseract/core'),
    langPath: abs('lib/tessdata'),
    gzip: true,
    workerBlobURL: false,
    cacheMethod: 'none', // 모델은 서비스 워커 캐시에 이미 있으므로 중복 저장하지 않음
    logger: (m) => hub.log && hub.log(m),
  });

/*
 * 인식기(Tesseract 웹어셈블리)가 'RuntimeError: Aborted(-1)' 처럼 죽으면 그 일꾼은 더 쓸 수 없다(사용자 폰: 66쪽 중 34쪽에서).
 * 쪽이 쌓이며 웹어셈블리 메모리가 늘어난 탓으로 본다(추론). 그래서 ① 죽으면 새 일꾼을 만들어 같은 언어·설정으로
 * 그 인식만 한 번 다시 하고, ② RECYCLE_PAGES 쪽마다 일꾼을 새로 만들어 메모리를 비운다. 결과는 같은 모델·설정이라 같다.
 */
const RECYCLE_PAGES = window.__recyclePages || 8;
const isWasmAbort = (e) => /Aborted|RuntimeError|out of memory|memory access out of bounds/i.test(String(e && (e.message || e)));
function safeWorkerFor(lang, onLog, where) {
  const st = { langs: lang.split('+'), params: {} }, skips = [];
  const fresh = async () => {
    if (worker) { const old = worker; worker = null; workerLang = null; old.terminate().catch(() => {}); }
    const w = await getWorker(st.langs.join('+'), onLog);
    if (Object.keys(st.params).length) await w.setParameters(st.params);
    return w;
  };
  const call = async (fn) => {
    const cur = worker || await fresh();
    try { return await fn(cur); } catch (e) {
      if (!isWasmAbort(e)) throw e;
      killedWorkers++;
      return fn(await fresh());
    }
  };
  return {
    skips,
    // 새 인식기로 다시 해도 또 죽는 그림(사용자 폰: 66쪽 문서 34쪽의 3차 '조명 보정' 그림 — 다시 열어도 같은 곳에서 죽음)은
    // 그 인식 한 번만 빈 결과로 넘기고 계속한다. 다른 판(원본·잡음 제거)과 다른 다시 읽기는 그대로 쓴다.
    recognize: async (img, o, out) => {
      try { return await call((w) => w.recognize(img, o, out)); } catch (e) {
        if (!isWasmAbort(e)) throw e;
        await fresh();
        skips.push(where());
        return { data: { text: '', blocks: [] } };
      }
    },
    setParameters: (p) => { Object.assign(st.params, p); return call((w) => w.setParameters(p)); },
    reinitialize: (langs, oem) => { st.langs = langs.slice(); return call((w) => w.reinitialize(langs, oem)); },
    recycle: fresh,
  };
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
  d.innerHTML = `<summary><span class="t">${no}쪽</span><span class="badge">대기</span><small class="meta"></small></summary><div class="txt"></div>`;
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

/* ---------- 인식 결과 고치기 ---------- */
const LOW_CONF = 70, MAX_CROPS = 600;
// 빠진 글줄을 다시 읽었을 때 넣는 기준(줄의 낱말 평균 신뢰도 %). 그림·잡티를 글자로 잘못 넣지 않도록 높게 둔다
const MISS_CONF = 75, MISS_STOP = 6;
let ocrState = null;

/* ---------- 인식하는 동안 화면 켜 두기·백그라운드에서 계속하기·이어하기 ---------- */
// 백그라운드에서 계속하기: 안드로이드 Chrome 은 화면에서 가려진 페이지를 1분 뒤 멈추는데(Chromium 원문
// page_scheduler_impl.cc UpdateFrozenState — kStopInBackground), 그 대상은 IsBackgrounded() = 가려졌고 '소리를 내지 않는'
// 페이지다. 소리를 낸다는 판단은 출력 음량이 -72.2 dBFS 이상인지로 한다(services/audio/output_stream.cc
// kSilenceThresholdDBFS). 그래서 인식하는 동안 사람 귀와 폰 스피커로는 거의 들리지 않는 아주 낮은 소리(40Hz, 약 -58 dBFS)를
// 되풀이해 틀어, 다른 앱으로 가거나 화면을 꺼도 멈추지 않게 한다. 완전한 무음은 '소리 없음'으로 판단되어 소용없다.
// 재생은 사용자가 누른 단추 처리 안에서 시작해야 자동 재생 제한에 걸리지 않는다.
const bgRun = { on: false, el: null, url: null, err: '' };
function bgToneUrl() {
  if (bgRun.url) return bgRun.url;
  const rate = 8000, sec = 10, n = rate * sec, amp = 58; // 16비트 기준 58 = 약 -58 dBFS(사인파 실효값)
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(amp * Math.sin((2 * Math.PI * 40 * i) / rate)), true); // 10초 = 40Hz 400번 → 끊김 없이 되풀이
  return (bgRun.url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
}
function bgRunStart() {
  if (bgRun.on) return;
  bgRun.on = true; bgRun.err = '';
  if (APP) { appBg(true, '글자 인식 중', ''); return; } // 앱: 소리 대신 앱의 '앞쪽 서비스' 알림과 CPU 깨우기
  try {
    const el = bgRun.el || (bgRun.el = new Audio());
    el.loop = true; el.volume = 1; el.src = bgToneUrl();
    el.onpause = () => { if (bgRun.on && !$('#busyNote').hidden) showBusyNote('알림창에서 재생을 멈추셔서, 다른 앱으로 가면 잠시 뒤 인식이 멈춥니다.'); };
    const p = el.play();
    if (p && p.catch) p.catch((e) => {
      bgRun.err = (e && e.name) || '재생 거절';
      if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch { /* 무시 */ } }
      if (!$('#busyNote').hidden) showBusyNote(noteExtra);
    });
    if ('mediaSession' in navigator) { navigator.mediaSession.playbackState = 'playing'; bgRunInfo('글자 인식 중'); }
  } catch (e) { bgRun.err = (e && e.name) || '재생 실패'; }
}
// 알림창: 제목 = 쪽 진행, 둘째 줄 = 지금 하는 세부 단계와 그 단계를 시작한 시각(오래 멈춘 곳을 알 수 있게)
let bgSub = { text: '', at: '' };
// 앱: 알림 갱신은 1초에 한 번까지만(안드로이드는 너무 잦은 알림 갱신을 버림)
let appBgLast = 0, appBgTimer = 0;
function appBg(on, title, text) {
  const send = () => { appBgLast = Date.now(); appCall(`bg?on=${on ? 1 : 0}&title=${encodeURIComponent(title)}&text=${encodeURIComponent(text)}`).catch(() => {}); };
  clearTimeout(appBgTimer);
  if (!on || Date.now() - appBgLast >= 1000) send(); else appBgTimer = setTimeout(send, 1000 - (Date.now() - appBgLast));
}
function bgRunInfo(msg) {
  const sub = bgSub.text ? `${bgSub.text} (${bgSub.at}부터)` : '백그라운드에서 계속 인식 중';
  if (APP) { if (bgRun.on) appBg(true, msg || '글자 인식 중', sub); return; }
  if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
  try { navigator.mediaSession.metadata = new MediaMetadata({ title: 'PDF 도구 · ' + (msg || '글자 인식 중'), artist: sub }); } catch { /* 알림 표시는 없어도 됨 */ }
}
new MutationObserver(() => {
  const t = $('#busySub').textContent.trim();
  if (!bgRun.on || t === bgSub.text) return;
  const d = new Date();
  bgSub = { text: t, at: `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` };
  bgRunInfo($('#busyMsg').textContent);
}).observe($('#busySub'), { childList: true, characterData: true, subtree: true });
function bgRunStop() {
  if (!bgRun.on) return;
  bgRun.on = false;
  bgSub = { text: '', at: '' };
  if (APP) { appBg(false, '', ''); return; }
  if (bgRun.el) { bgRun.el.onpause = null; bgRun.el.pause(); bgRun.el.removeAttribute('src'); bgRun.el.load(); }
  if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch { /* 무시 */ } }
}
const bgRunning = () => (APP ? bgRun.on : bgRun.on && bgRun.el && !bgRun.el.paused && !bgRun.err);
// 화면 꺼짐 막기(Screen Wake Lock). 페이지가 가려지면 브라우저가 풀어 버리므로(W3C Screen Wake Lock 명세) 다시 보이면 다시 건다.
const awake = { lock: null, want: false, pending: false };
async function keepAwake(on) {
  awake.want = on;
  if (!('wakeLock' in navigator)) return;
  if (on) {
    if (awake.lock || awake.pending || document.visibilityState !== 'visible') return;
    awake.pending = true;
    try {
      const l = await navigator.wakeLock.request('screen');
      l.addEventListener('release', () => { if (awake.lock === l) awake.lock = null; });
      if (awake.want) awake.lock = l; else l.release().catch(() => {});
    } catch { /* 배터리 절약 모드 등으로 거절될 수 있다 — 인식은 그대로 진행 */ }
    awake.pending = false;
    if (!$('#busyNote').hidden) showBusyNote(noteExtra); // 실제로 걸렸는지에 맞춰 안내문을 고친다
  } else if (awake.lock) {
    const l = awake.lock; awake.lock = null;
    l.release().catch(() => {});
  }
}
let ocrRunning = false, hiddenAt = 0, noteExtra = '';
function showBusyNote(extra = '') {
  const n = $('#busyNote');
  noteExtra = extra;
  n.textContent = (extra ? extra + ' ' : '') + (bgRunning() && APP
    ? '다른 앱으로 가거나 화면을 꺼도 계속 인식합니다(알림창에 \'PDF 도구\' 진행 알림이 뜹니다).'
    : bgRunning()
    ? '다른 앱으로 가거나 화면을 꺼도 계속 인식합니다(알림창에 \'PDF 도구\' 재생 표시가 뜹니다 — 멈추지 않게 거의 들리지 않는 낮은 소리를 트는 것이니 그 재생을 멈추지 마세요).'
    : '인식하는 동안 이 화면을 켜 두세요' + (awake.lock ? '(화면이 저절로 꺼지지 않게 해 두었습니다)' : '') + '. 다른 앱으로 가면 잠시 뒤 멈추고, 돌아오면 이어서 합니다.') +
    ' 끝낸 쪽은 이 기기에 저장되어 앱이 닫혀도 다시 열어 이어서 할 수 있습니다.';
  n.hidden = false;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (awake.want) keepAwake(true);
  if (ocrRunning && hiddenAt && Date.now() - hiddenAt > 30000) showBusyNote(bgRunning() ? '' : '화면을 벗어나 있던 동안에는 멈춰 있었을 수 있습니다. 지금 이어서 하는 중입니다.');
  hiddenAt = 0;
});

/** 이어하기 저장소: 이 기기 브라우저의 IndexedDB(서버로 보내지 않음). 마지막 인식 하나만 둔다. */
const OcrStore = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('pdf-tool-ocr', 1);
    r.onupgradeneeded = () => { for (const n of ['meta', 'src', 'pages']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
    r.onblocked = () => { dbp = null; rej(new Error('저장소가 다른 창에서 쓰이는 중입니다')); };
  }));
  const req = (q) => new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  // 쓰기는 트랜잭션이 끝날(oncomplete) 때까지 기다린다 — 그래야 실제로 저장된 것
  const write = async (names, fn) => {
    const db = await open();
    await new Promise((res, rej) => {
      const t = db.transaction(names, 'readwrite');
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('저장 취소됨'));
      fn(t);
    });
  };
  const read = async (name, fn) => { const db = await open(); return req(fn(db.transaction(name, 'readonly').objectStore(name))); };
  return {
    start: (meta, bytes) => write(['meta', 'src', 'pages'], (t) => {
      t.objectStore('pages').clear(); t.objectStore('src').put(bytes, 'last'); t.objectStore('meta').put(meta, 'last');
    }),
    putPage: (rec) => write(['pages'], (t) => t.objectStore('pages').put(rec, rec.index)),
    setMeta: async (patch) => {
      const m = await read('meta', (o) => o.get('last'));
      if (m) await write(['meta'], (t) => t.objectStore('meta').put({ ...m, ...patch }, 'last'));
    },
    summary: async () => {
      const meta = await read('meta', (o) => o.get('last'));
      return meta ? { meta, count: await read('pages', (o) => o.count()) } : null;
    },
    load: async () => {
      const meta = await read('meta', (o) => o.get('last'));
      if (!meta) return null;
      return { meta, pages: await read('pages', (o) => o.getAll()), bytes: await read('src', (o) => o.get('last')) };
    },
    clear: () => write(['meta', 'src', 'pages'], (t) => { for (const n of ['meta', 'src', 'pages']) t.objectStore(n).clear(); }),
  };
})();

// 저장할 때는 글자층·고치기 화면에 쓰는 값만 남긴다(tesseract 의 글자별 후보 같은 큰 배열과 함수는 뺀다)
function plainWord(w) {
  const o = {};
  for (const k in w) { const v = w[k]; if (v === null || (typeof v !== 'object' && typeof v !== 'function')) o[k] = v; }
  if (w.bbox) o.bbox = { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 };
  if (w.baseline) o.baseline = { ...w.baseline };
  return o;
}
function pageRecord(pd) {
  return {
    page: pd.page, index: pd.index, conf: pd.conf, dpi: pd.dpi, dir: pd.dir, xf: pd.xf, title: pd.badge.title.replace(/ · 이 기기에 저장해 둔 결과$/, ''),
    lines: pd.lines.map((l) => {
      const ow = l.origWords || l.words;
      return {
        bbox: l.bbox ? { x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1 } : null,
        baseline: l.baseline ? { ...l.baseline } : null,
        origWords: ow.map(plainWord), words: l.words === ow ? null : l.words.map(plainWord),
        crop: l.crop || null, cropX: l.cropX || null, fixed: l.fixed, deleted: !!l.deleted,
      };
    }),
  };
}
/** 저장해 둔 쪽 결과를 되살린다. 글자층 좌표 변환은 같은 쪽·같은 배율의 viewport 와 저장한 회전 값으로 다시 만든다 */
async function restorePage(rec, pdf, card, badge) {
  if (rec.skipped) {
    badge.textContent = '글자 있음 · 건너뜀';
    card.querySelector('.txt').textContent = '이 쪽에는 이미 글자 정보가 있어 인식하지 않았습니다.';
    return { page: rec.page, index: rec.index, skipped: true, text: '' };
  }
  const page = await pdf.getPage(rec.page);
  const vp = page.getViewport({ scale: rec.xf.scale });
  page.cleanup();
  const un = rec.xf.rot ? unrotFn(rec.xf.rot) : null;
  const toPdf = un ? (x, y) => { const [ox, oy] = un(x, y); return vp.convertToPdfPoint(ox, oy); } : (x, y) => vp.convertToPdfPoint(x, y);
  const lines = rec.lines.map((r) => ({
    bbox: r.bbox || undefined, baseline: r.baseline || undefined, origWords: r.origWords, words: r.words || r.origWords,
    crop: r.crop || undefined, cropX: r.cropX || undefined, fixed: r.fixed, deleted: r.deleted,
  }));
  badge.title = (rec.title || '') + ' · 이 기기에 저장해 둔 결과';
  card.querySelector('.meta').textContent = badge.title;
  const pd = { page: rec.page, index: rec.index, lines, toPdf, dir: rec.dir, conf: rec.conf, card, badge, dpi: rec.dpi, xf: rec.xf };
  renderPageResult(pd);
  return pd;
}
/** 저장된 지난 인식이 있으면 글자 인식 탭 위에 알린다 */
async function refreshResumeBanner() {
  let s = null;
  try { s = await OcrStore.summary(); } catch { s = null; }
  const box = $('#ocrResume');
  if (!s) { box.hidden = true; return null; }
  const n = s.meta.indices.length;
  $('#ocrResumeMsg').innerHTML = s.meta.finished
    ? `지난번 글자 인식 결과가 이 기기에 저장되어 있습니다: <b>${esc(s.meta.name)}</b> (${n}쪽). [결과 다시 열기]를 누르면 다시 인식하지 않고 결과 파일을 다시 만듭니다.`
    : `끝나지 않은 글자 인식이 있습니다: <b>${esc(s.meta.name)}</b> — ${n}쪽 중 ${Math.min(s.count, n)}쪽 끝남. [이어서 하기]를 누르면 끝낸 쪽은 저장된 결과를 쓰고 나머지 쪽부터 인식합니다(설정도 그때와 같게 맞춥니다).`;
  $('#ocrResumeGo').textContent = s.meta.finished ? '결과 다시 열기' : '이어서 하기';
  box.hidden = false;
  return s;
}
$('#ocrResumeGo').addEventListener('click', async () => {
  let job = null;
  await run('저장된 인식 불러오는 중…', async () => {
    job = await OcrStore.load();
    if (!job || !job.bytes) { job = null; throw new Error('저장된 인식을 찾지 못했습니다. 이미 지웠거나 브라우저가 저장 공간을 비운 것 같습니다.'); }
    const m = job.meta;
    ocrSrc = { name: m.name, bytes: job.bytes, pages: m.pagesTotal };
    $('#ocrLang').value = m.lang; $('#ocrScale').value = m.zoomOpt; $('#ocrRanges').value = m.ranges || '';
    $('#ocrSkip').checked = m.skip; $('#ocrPrecise').checked = m.precise; $('#ocrDeskew').checked = m.deskew;
    $('#ocrInfo').textContent = `${m.name} · 전체 ${m.pagesTotal}쪽 · ${fmtSize(job.bytes.length)} · 이 기기에 저장해 둔 사본`;
  });
  if (job) startOcr(job);
});
$('#ocrResumeDel').addEventListener('click', async () => {
  if (!confirm('이 기기에 저장해 둔 인식 결과와 원본 사본을 지울까요? (원래 파일은 그대로입니다)')) return;
  try { await OcrStore.clear(); } catch (e) { alert('지우지 못했습니다: ' + (e && e.message ? e.message : e)); return; }
  $('#ocrResume').hidden = true;
  if (ocrState) ocrState.stored = false;
});
// 앱을 열 때: 끝나지 않은 인식이 있으면(앱이 닫혀 멈춘 경우) 글자 인식 탭을 열어 알린다
refreshResumeBanner().then((s) => { if (s && !s.meta.finished) document.querySelector('.tabs button[data-tab=ocr]').click(); });

/** 고치기 화면에 보여 줄 원본 줄 사진(앞뒤 여백 포함, 그 줄은 주황 테두리) → JPEG Blob */
async function cropLine(src, l) {
  const ws = l.words;
  const b = l.bbox || { x0: Math.min(...ws.map((w) => w.bbox.x0)), y0: Math.min(...ws.map((w) => w.bbox.y0)), x1: Math.max(...ws.map((w) => w.bbox.x1)), y1: Math.max(...ws.map((w) => w.bbox.y1)) };
  const h = Math.max(8, b.y1 - b.y0);
  let x0 = b.x0 - h * 0.8, x1 = b.x1 + h * 0.8;
  const minW = Math.min(src.width, h * 10);
  if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
  x0 = Math.max(0, Math.floor(x0)); x1 = Math.min(src.width, Math.ceil(x1));
  const y0 = Math.max(0, Math.floor(b.y0 - h * 0.6)), y1 = Math.min(src.height, Math.ceil(b.y1 + h * 0.6));
  const k = Math.min(1, 1400 / Math.max(1, x1 - x0));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round((x1 - x0) * k)); c.height = Math.max(1, Math.round((y1 - y0) * k));
  const cx = c.getContext('2d', { alpha: false });
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
  const pad = Math.max(2, h * 0.12);
  cx.strokeStyle = 'rgba(255,140,0,.9)'; cx.lineWidth = Math.max(2, 3 * k);
  cx.strokeRect((b.x0 - pad - x0) * k, (b.y0 - pad - y0) * k, (b.x1 - b.x0 + 2 * pad) * k, (b.y1 - b.y0 + 2 * pad) * k);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  c.width = c.height = 0;
  l.cropX = [x0, x1]; // 크게 보기에서 신뢰도 낮은 낱말 쪽으로 옮길 때 씀
  return blob;
}

/** 고친 글자로 그 줄의 낱말 상자를 다시 만든다.
 *  가로: 원래 줄의 왼쪽 끝~오른쪽 끝을 글자 폭 비율로 나눈다(한글·한자 1, 영문·숫자 0.55, 기호 0.4, 빈칸 0.3).
 *  세로: 원래 줄의 기준선(비스듬하면 비스듬한 대로)에서 원래 글자 높이만큼 — 글자층 글자 크기가 원래 줄과 같아진다. */
const glyphW = (ch) => (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 1 : /[A-Za-z0-9]/.test(ch) ? 0.55 : 0.4);
function wordsFromText(l, text) {
  const ws = l.origWords;
  const x0 = Math.min(...ws.map((w) => w.bbox.x0)), x1 = Math.max(...ws.map((w) => w.bbox.x1));
  const orig = { ...l, words: ws };
  const by = L.baseFn(orig), H = L.textHeight(orig);
  const toks = text.split(' ').filter(Boolean);
  const tw = toks.map((t) => Array.from(t).reduce((a, ch) => a + glyphW(ch), 0));
  const per = (x1 - x0) / Math.max(0.1, tw.reduce((a, b) => a + b, 0) + (toks.length - 1) * 0.3);
  let x = x0;
  return toks.map((t, i) => {
    const wx0 = x, wx1 = x + tw[i] * per; x = wx1 + 0.3 * per;
    const b = by((wx0 + wx1) / 2);
    return { text: t, bbox: { x0: wx0, y0: b - H, x1: wx1, y1: b + 0.2 * H }, confidence: 100, spaceAfter: i < toks.length - 1, fixed: true };
  });
}

/** 사용자가 정한 내용(l.fixed)을 줄에 반영. undefined = 손대지 않음, '' = 지움, 원래와 같으면 '확인함' */
function applyFix(l) {
  l.deleted = false;
  if (l.fixed === undefined) { l.words = l.origWords; return; }
  const t = l.fixed.replace(/\s+/g, ' ').trim();
  if (!t) { l.deleted = true; return; }
  if (t === L.lineText({ words: l.origWords })) l.words = l.origWords.map((w) => ({ ...w, confidence: Math.max(w.confidence, 100), checked: true }));
  else l.words = wordsFromText(l, t);
}
const effLines = (pd) => pd.lines.filter((l) => !l.deleted);

/** 쪽 카드(신뢰도 표시·본문) 다시 그리기 */
function renderPageResult(pd) {
  const t = pageText(effLines(pd));
  pd.text = t.txt; pd.low = t.low;
  const fixed = pd.lines.filter((l) => l.fixed !== undefined).length;
  const has = !!t.txt.trim();
  pd.badge.className = 'badge';
  pd.badge.textContent = has ? `신뢰도 ${pd.conf}%` + (t.low ? ` · 확인 필요 ${t.low}곳` : '') + (fixed ? ` · 확인·고침 ${fixed}줄` : '') : '글자 없음';
  if (has) pd.badge.classList.add(t.low || !fixed ? confClass(pd.conf) : 'ok');
  pd.card.querySelector('.txt').innerHTML = t.html || '(인식된 글자 없음)';
}

/** 검색 가능한 PDF·텍스트 파일을 만들어 결과 화면에 보여 준다(처음 인식 뒤, 고친 뒤 모두) */
/** 쪽 번호 목록(0부터) → '12-13' · '5,8,10-12' 꼴. 너무 길면 '5-120(30쪽)' */
function pageLabel(idx) {
  const parts = [];
  for (let k = 0; k < idx.length;) {
    let e = k;
    while (e + 1 < idx.length && idx[e + 1] === idx[e] + 1) e++;
    parts.push(e > k ? `${idx[k] + 1}-${idx[e] + 1}` : `${idx[k] + 1}`);
    k = e + 1;
  }
  const s = parts.join(',');
  return s.length <= 40 ? s : `${idx[0] + 1}-${idx[idx.length - 1] + 1}(${idx.length}쪽)`;
}

async function finishOcr(st, head) {
  // 원본 파일은 건드리지 않는다. 원본 바이트를 읽어 새 PDF 를 만든다.
  // 일부 쪽만 인식했으면 그 쪽들만 새 문서로 옮긴다(쪼개기와 같은 무손실 복사: 쪽의 이미지·글꼴 데이터를 그대로 복사).
  const src = await PDFDocument.load(st.src.bytes, { updateMetadata: false });
  const idx = st.results.map((r) => r.page - 1);
  const whole = idx.length === src.getPageCount() && idx.every((v, k) => v === k);
  let doc = src;
  if (!whole) {
    doc = await PDFDocument.create({ updateMetadata: false });
    (await doc.copyPages(src, idx)).forEach((p) => doc.addPage(p));
  }
  doc.registerFontkit(window.fontkit);
  const fonts = new L.FontSet(doc, await getFonts());
  let added = 0;
  const pds = st.results.filter((r) => !r.skipped);
  for (const pd of pds) added += await L.addTextLayer(doc.getPage(whole ? pd.index : idx.indexOf(pd.index)), effLines(pd), pd.toPdf, fonts, { dir: pd.dir });
  const outBytes = await doc.save();

  const base = st.src.name.replace(/\.pdf$/i, '') + (whole ? '' : `_p${pageLabel(idx)}`);
  const fullText = st.results.map((r) => `===== ${r.page}쪽 =====\n` + (r.skipped ? '(기존 글자 있음 · 건너뜀)\n' : r.text)).join('\n');
  const txtBytes = new TextEncoder().encode('\ufeff' + fullText);
  const avg = pds.length ? Math.round(pds.reduce((a, r) => a + r.conf, 0) / pds.length) : 0;
  const lows = pds.reduce((a, r) => a + r.low, 0);
  const items = reviewItems(st);
  let extra = `<p class="hint">원본 파일은 그대로 두었습니다. ` + (whole ? `글자층을 넣은 새 파일(${esc(base)}_OCR.pdf)을 만들었습니다.</p>`
    : `인식한 ${idx.length}쪽(${pageLabel(idx)}쪽)만 담은 새 파일(${esc(base)}_OCR.pdf)을 만들었습니다. 쪽은 무손실로 옮겼습니다.</p>`);
  if (lows) extra += `<p class="warn">※ 신뢰도 70% 미만 낱말 ${lows}곳은 아래 쪽별 결과에 <mark>주황색</mark>으로 표시했습니다. 아래 <b>[확인 필요한 줄 고치기]</b>로 원본 사진을 보며 바로 고칠 수 있습니다.</p>`;
  const lowPages = pds.filter((r) => r.conf < 65).map((r) => r.page);
  if (lowPages.length) extra += `<p class="warn">※ ${lowPages.join(', ')}쪽은 신뢰도가 낮습니다. 손글씨이거나 글씨가 흐린 경우로 보입니다. 이 인식 엔진(Tesseract)은 인쇄된 글자용이라 손글씨는 거의 읽지 못합니다(Tesseract 공식 FAQ). 손글씨는 [확인 필요한 줄 고치기]로 직접 적어 넣으세요.</p>`;
  if (st.aborts && st.aborts.length) extra += `<p class="warn">※ 인식기(Tesseract)가 다음 그림에서 두 번 연달아 멈춰, 그 한 번의 인식만 건너뛰고 나머지 결과로 이어 했습니다: ${esc([...st.aborts.reduce((m, t) => m.set(t, (m.get(t) || 0) + 1), new Map())].map(([t, n]) => (n > 1 ? `${t} ${n}번` : t)).join(', '))}</p>`;
  if (st.reduced.length) extra += `<p class="warn">※ 메모리 보호를 위해 다음 쪽은 해상도를 낮춰 인식했습니다: ${st.reduced.join(', ')}</p>`;
  if (st.noiseDropped.length) extra += `<p class="hint">※ 스캔 잡음으로 판단해 뺀 글자(한 글자·아주 작음·신뢰도 80% 미만): ${esc(st.noiseDropped.join(', '))}</p>`;
  if (st.cropSkipped) extra += `<p class="hint">※ 확인 필요한 줄이 많아 처음 ${MAX_CROPS}줄만 고치기 화면에 넣었습니다(메모리 보호).</p>`;
  if (fonts.missing) extra += `<p class="warn">※ 글꼴에 없는 글자 ${fonts.missing}개는 글자층에 넣지 못했습니다(텍스트 파일에는 들어 있음).</p>`;
  if (st.stored) extra += `<p class="hint">※ 앱이 닫혀도 다시 열 수 있게, 이 결과와 원본 사본을 이 기기 안(브라우저 저장소)에만 저장해 두었습니다. 다음 인식을 시작하면 바뀝니다. <button class="btn small" id="ocrStoreDel">지금 지우기</button></p>`;
  else if (st.storeErr) extra += `<p class="hint">※ 이 기기 저장 공간에 중간 결과를 저장하지 못해, 앱이 닫히면 이어서 할 수 없었습니다(${esc(st.storeErr)}).</p>`;
  showResult(
    [{ name: `${base}_OCR.pdf`, bytes: outBytes }, { name: `${base}_OCR.txt`, bytes: txtBytes, type: 'text/plain' }],
    head + `글자 인식 완료: ${pds.length}쪽 인식` + (st.results.length - pds.length ? `, ${st.results.length - pds.length}쪽 건너뜀` : '') +
    (pds.length ? ` · 평균 신뢰도 ${avg}% · 낱말 ${added}개` : ''), extra);
  // ZIP 버튼은 OCR 결과(PDF+TXT)에는 불필요하므로 숨김
  const zipBtn = $('#resultActions').querySelector('.btn.primary'); if (zipBtn) zipBtn.remove();
  if (items.length) {
    const fb = document.createElement('button'); fb.className = 'btn primary'; fb.id = 'fixOpen';
    const left = items.filter((x) => x.l.fixed === undefined).length;
    fb.textContent = left ? `확인 필요한 줄 고치기 (${left}줄 남음)` : `고친 줄 다시 보기 (${items.length}줄)`;
    fb.onclick = () => openFixer(st);
    $('#resultActions').prepend(fb);
  }
  const del = $('#ocrStoreDel');
  if (del) del.onclick = async () => {
    try { await OcrStore.clear(); st.stored = false; del.parentElement.textContent = '※ 이 기기에 저장해 둔 인식 결과와 원본 사본을 지웠습니다.'; }
    catch (e) { alert('지우지 못했습니다: ' + (e && e.message ? e.message : e)); }
  };
  const copyBtn = document.createElement('button');
  copyBtn.className = 'btn'; copyBtn.textContent = '텍스트 복사';
  copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(fullText); copyBtn.textContent = '복사됨'; } catch { alert('복사하지 못했습니다. 텍스트 파일로 저장해 주세요.'); } };
  $('#resultActions').appendChild(copyBtn);
}

const reviewItems = (st) => st.results.filter((r) => !r.skipped).flatMap((pd) => pd.lines.filter((l) => l.crop).map((l) => ({ pd, l })));

/** 확인 필요한 줄을 하나씩: 원본 줄 사진 + 인식 결과 → 사용자가 고침 */
function openFixer(st) {
  const items = reviewItems(st);
  if (!items.length) return;
  let k = Math.max(0, items.findIndex((x) => x.l.fixed === undefined));
  let url = null, shown = '';
  const ed = $('#fixEd'), ta = $('#fixText');
  const show = () => {
    const { pd, l } = items[k];
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(l.crop);
    $('#fixImg').src = url;
    $('#fixPos').textContent = `${k + 1} / ${items.length} · ${pd.page}쪽` + (l.fixed !== undefined ? (l.fixed.trim() ? ' · 확인함' : ' · 지움') : '');
    $('#fixOrig').innerHTML = l.origWords.map((w, i) => (w.confidence < LOW_CONF ? `<mark>${esc(w.text.trim())}</mark>` : esc(w.text.trim())) + (w.spaceAfter && i < l.origWords.length - 1 ? ' ' : '')).join('');
    ta.value = shown = l.fixed !== undefined ? l.fixed : L.lineText({ words: l.origWords });
    $('#fixPrev').disabled = k === 0;
    $('#fixNext').textContent = k === items.length - 1 ? '마지막 줄 ✓' : '다음 ▶';
  };
  // [다음]은 '확인함'으로 저장. [이전]·[마치고]는 글자를 바꾼 경우에만 저장(보기만 한 줄은 확인한 것으로 치지 않음)
  const save = (confirm) => { if (confirm || ta.value !== shown) items[k].l.fixed = ta.value; };
  const finish = () => {
    ed.hidden = true;
    if (url) URL.revokeObjectURL(url);
    const n = items.filter((x) => x.l.fixed !== undefined).length;
    run('고친 내용 반영 중…', async () => {
      for (const pd of st.results) if (!pd.skipped) { pd.lines.forEach(applyFix); renderPageResult(pd); }
      // 고친 내용도 저장본에 반영(저장본이 이 결과일 때만)
      if (st.stored) {
        try {
          const sm = await OcrStore.summary();
          if (sm && sm.meta.id === st.jobId) for (const pd of st.results) if (!pd.skipped) await OcrStore.putPage(pageRecord(pd));
        } catch { /* 저장 실패는 결과에 영향 없음 */ }
      }
      await finishOcr(st, `확인·고친 줄 ${n}개를 반영했습니다. `);
    });
  };
  $('#fixPrev').onclick = () => { save(false); if (k > 0) { k--; show(); } };
  $('#fixNext').onclick = () => { save(true); if (k < items.length - 1) { k++; show(); ta.focus(); } else finish(); };
  $('#fixDel').onclick = () => { ta.value = ''; save(true); if (k < items.length - 1) { k++; show(); } else finish(); };
  $('#fixDone').onclick = () => { save(false); finish(); };
  // 크게 보기: 첫 번째 '확인 필요' 낱말이 화면 왼쪽 1/4 쯤에 오도록 옮긴다
  const scrollToLow = () => {
    const b = $('#fixImgBox'), l = items[k].l;
    if (!b.classList.contains('big') || !l.cropX) { b.scrollLeft = 0; return; }
    const w = l.origWords.find((x) => x.confidence < LOW_CONF) || l.origWords[0];
    const f = (w.bbox.x0 - l.cropX[0]) / (l.cropX[1] - l.cropX[0]);
    b.scrollLeft = Math.max(0, f * b.scrollWidth - b.clientWidth / 4);
  };
  $('#fixImg').onload = scrollToLow;
  $('#fixZoom').onclick = () => { const b = $('#fixImgBox'); b.classList.toggle('big'); $('#fixZoom').textContent = b.classList.contains('big') ? '작게 보기' : '크게 보기'; scrollToLow(); };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#fixNext').click(); } };
  ed.hidden = false;
  show();
}

/** 쪽 그림의 한 영역만 잘라 다시 인식(PSM 은 부르는 쪽에서 정함) → 쪽 좌표의 줄 목록 */
// margin: 잘라 낸 그림 둘레에 덧댈 흰 여백(px) — 옆 글자를 넣지 않고 작은 조각만 읽을 때 쓴다
// scale: 잘라 낸 그림을 이 배율로 키우거나 줄여 읽는다(한글 낱말 다수결에서 서로 다른 조건의 읽기를 얻으려고). 좌표는 쪽 좌표로 되돌린다
async function rereadRegion(w, src, bb, padX, padY, track, margin = 0, scale = 1) {
  const x0 = Math.max(0, Math.floor(bb.x0 - padX)), y0 = Math.max(0, Math.floor(bb.y0 - padY));
  const x1 = Math.min(src.width, Math.ceil(bb.x1 + padX)), y1 = Math.min(src.height, Math.ceil(bb.y1 + padY));
  const cw = Math.max(1, x1 - x0), ch = Math.max(1, y1 - y0), m = Math.max(0, Math.round(margin));
  const dw = Math.max(1, Math.round(cw * scale)), dh = Math.max(1, Math.round(ch * scale));
  const c = track(document.createElement('canvas'));
  c.width = dw + 2 * m; c.height = dh + 2 * m;
  const cx = c.getContext('2d', { alpha: false });
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
  if (scale !== 1) cx.imageSmoothingQuality = 'high';
  cx.drawImage(src, x0, y0, cw, ch, m, m, dw, dh);
  const r = await w.recognize(await ocrBlob(c), {}, { text: true, blocks: true });
  c.width = c.height = 0;
  const ls = L.linesFromBlocks(r.data.blocks);
  L.applySpacing(ls, r.data.text);
  L.dropSlivers(ls);
  const out = ls.filter((l) => l.words.length);
  return scale === 1 ? L.offsetLines(out, x0 - m, y0 - m) : L.mapLines(out, (X) => (X - m) / scale + x0, (Y) => (Y - m) / scale + y0);
}

/**
 * 점선 있는 줄 다시 읽기: 영역에서 점선 구간(cuts)을 잘라 내고 남은 부분(제목·쪽 번호)을 gap 만큼 띄워 이어 붙여 읽는다
 * (읽을 그림이 짧아져 빠르다). 찾은 좌표는 원래 쪽 좌표로 되돌린다. PSM 은 부르는 쪽에서 정함.
 */
async function rereadStitched(w, src, bb, cuts, gap, track) {
  const x0 = Math.max(0, Math.floor(bb.x0)), y0 = Math.max(0, Math.floor(bb.y0));
  const x1 = Math.min(src.width, Math.ceil(bb.x1)), y1 = Math.min(src.height, Math.ceil(bb.y1));
  const keep = [];
  let x = x0;
  for (const [a, b] of cuts.slice().sort((p, q) => p[0] - q[0])) {
    const ca = Math.max(x0, Math.floor(a)), cb = Math.min(x1, Math.ceil(b));
    if (ca > x) keep.push([x, ca]);
    x = Math.max(x, cb);
  }
  if (x < x1) keep.push([x, x1]);
  if (!keep.length || y1 <= y0) return [];
  const segs = [];
  let ox = 0;
  for (const [a, b] of keep) { segs.push({ a, b, ox }); ox += b - a + gap; }
  const c = track(document.createElement('canvas'));
  c.width = Math.max(1, Math.round(ox - gap)); c.height = y1 - y0;
  const cx = c.getContext('2d', { alpha: false });
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
  for (const s of segs) cx.drawImage(src, s.a, y0, s.b - s.a, y1 - y0, s.ox, 0, s.b - s.a, y1 - y0);
  const r = await w.recognize(await ocrBlob(c), {}, { text: true, blocks: true });
  c.width = c.height = 0;
  const ls = L.linesFromBlocks(r.data.blocks);
  L.applySpacing(ls, r.data.text);
  L.dropSlivers(ls);
  const fx = (X) => { let s = segs[0]; for (const t of segs) if (X >= t.ox) s = t; return s.a + Math.min(Math.max(0, X - s.ox), s.b - s.a); };
  return L.mapLines(ls.filter((l) => l.words.length), fx, (Y) => Y + y0);
}

/** 점선 이음 찾기(인식용 그림에서) */
function findLeaders(src, dpi) {
  const w = src.width, h = src.height;
  const P = window.Preprocess;
  const g = P.toGray(src.getContext('2d').getImageData(0, 0, w, h).data, w, h);
  const bin = P.adaptive(g, w, h);
  const comps = P.components(bin, w, h);
  // 점선과 함께, 빠진 글줄 찾기에 쓸 글자 크기 덩어리도 돌려준다(연결 요소는 한 번만 구함)
  return { chains: P.findDotLeaders(bin, w, h, dpi, comps), boxes: P.textBoxes(comps, dpi) };
}
/** 점선의 점들을 흰색으로 지운다. 되살릴 수 있게 지운 자리의 원래 그림을 돌려준다 */
function eraseLeaders(src, chains) {
  const ctx = src.getContext('2d'), saved = [];
  for (const c of chains) {
    if (c.short) continue; // 짧은 점선(점 4~5개)은 그림을 바꾸지 않는다(preprocess.js findDotLeaders 설명)
    // 점 둘레의 번진 흔적까지 지운다(점 크기의 35%, 최소 2px) — 남으면 '_' 따위로 읽혔다(시험으로 확인)
    const p = Math.max(2, Math.round(0.35 * c.size));
    const x = Math.max(0, c.x0 - p - 1), y = Math.max(0, c.y0 - p - 1);
    saved.push({ x, y, img: ctx.getImageData(x, y, Math.min(src.width - x, c.x1 - c.x0 + 2 * p + 3), Math.min(src.height - y, c.y1 - c.y0 + 2 * p + 3)) });
    ctx.fillStyle = '#fff';
    for (const d of c.dots) ctx.fillRect(d.x0 - p, d.y0 - p, d.x1 - d.x0 + 1 + 2 * p, d.y1 - d.y0 + 1 + 2 * p);
  }
  return saved;
}
function restoreLeaders(src, saved) {
  const ctx = src.getContext('2d');
  for (const s of saved) ctx.putImageData(s.img, s.x, s.y);
}

/** 인식용 전처리 이미지(캔버스) 만들기. kind: 'median'(잡음 제거) | 'adaptive'(조명 보정 이진화).
 *  결과 PDF 의 원본 이미지에는 쓰지 않는다. 계산은 preprocess.js(시험에 쓴 것과 같은 코드). */
function prepCanvas(src, kind) {
  const w = src.width, h = src.height;
  const g = window.Preprocess.toGray(src.getContext('2d').getImageData(0, 0, w, h).data, w, h);
  const r = kind === 'median' ? window.Preprocess.median3(g, w, h) : window.Preprocess.adaptive(g, w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let j = 0, o = 0; j < r.length; j++, o += 4) { out[o] = out[o + 1] = out[o + 2] = r[j]; out[o + 3] = 255; }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
  return c;
}

/** 글줄 기울기 측정(도). 큰 그림은 축소본으로 잰다(메모리 절약). */
function measureSkew(src) {
  const k = Math.min(1, 2400 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true });
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  const g = window.Preprocess.toGray(ctx.getImageData(0, 0, w, h).data, w, h);
  c.width = c.height = 0;
  return window.Preprocess.estimateSkew(g, w, h);
}

/**
 * 인식용 캔버스를 deg 만큼 되돌려 바로 세운다(잘리는 곳 없이 캔버스를 넓힘, 빈 곳은 흰색).
 * 넓힌 뒤 화소 수가 maxPixels 를 넘으면 그만큼만 줄인다.
 * 반환 { canvas, unrot(X,Y) → 원래 캔버스 좌표 [x,y], k(배율) }
 */
function rotateCanvas(src, deg, maxPixels) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const w = src.width, h = src.height;
  let W = w * Math.abs(c) + h * Math.abs(s), H = w * Math.abs(s) + h * Math.abs(c);
  const k = Math.min(1, Math.sqrt(maxPixels / (W * H)));
  W = Math.ceil(W * k); H = Math.ceil(H * k);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ctx = out.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.translate(W / 2, H / 2); ctx.rotate(-a); ctx.scale(k, k);
  ctx.drawImage(src, -w / 2, -h / 2);
  // 좌표 변환을 되돌려 둔다. 남겨 두면 뒤에서 이 캔버스에 그리는 것(점선 지우기의 흰 사각형)이 엉뚱한 자리(대부분 캔버스 밖)에 그려져
  // 기울기를 바로 세운 쪽에서는 점선이 지워지지 않았다(실제 스캔 −0.3° 쪽에서 확인)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const rot = { deg, W, H, k, w, h };
  return { canvas: out, unrot: unrotFn(rot), k, rot };
}
/** rotateCanvas 로 바로 세운 그림의 좌표 → 원래 캔버스 좌표. 저장해 둔 값(rot)으로 이어하기 때도 같은 식을 쓴다 */
function unrotFn(r) {
  const a = (r.deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return (X, Y) => {
    const dx = (X - r.W / 2) / r.k, dy = (Y - r.H / 2) / r.k;
    return [c * dx - s * dy + r.w / 2, s * dx + c * dy + r.h / 2];
  };
}
const SKEW_MIN_DEG = 0.3, SKEW_MIN_GAIN = 1.2;


$('#ocrRun').addEventListener('click', () => startOcr(null));

/** 글자 인식 시작. resume = 이 기기에 저장해 둔 지난 인식({ meta, pages, bytes }) — 끝낸 쪽은 저장된 결과를 쓰고 나머지만 인식 */
function startOcr(resume) {
  if (!ocrSrc) return alert('먼저 PDF를 선택하세요.');
  const lang = $('#ocrLang').value;
  const zoomOpt = $('#ocrScale').value; // 'auto'(원본 해상도) | '1.5' | '2' | '3'
  const skip = $('#ocrSkip').checked;
  const precise = $('#ocrPrecise').checked;
  const deskew = $('#ocrDeskew').checked;
  let indices;
  if (resume) indices = resume.meta.indices.slice();
  else {
    try { indices = C.parseRanges($('#ocrRanges').value, ocrSrc.pages).flat(); } catch (e) { return alert(e.message); }
    indices = [...new Set(indices)].sort((a, b) => a - b);
  }
  $('#ocrPages').innerHTML = '';
  $('#ocrResume').hidden = true;
  let cancelled = false, pdf = null, completed = false;
  // 인식 중인 그림들. 취소하면 바로 비운다(멈춘 인식 작업이 큰 그림을 붙잡고 메모리를 차지하지 않게)
  const live = new Set();
  const track = (c) => { live.add(c); return c; };
  // 기다린 일이 끝난 뒤 취소됐으면 더 진행하지 않는다(취소 뒤 화면을 건드리지 않게)
  const step = async (p) => { const v = await p; if (cancelled) throw cancelError(); return v; };

  keepAwake(true);
  bgRunStart(); // 단추 처리 안(사용자 동작)에서 바로 시작해야 재생이 허용된다
  rafFree(true);
  ocrRunning = true;
  return run(resume ? '저장된 인식 이어서 하는 중…' : '글자 인식 준비 중…', async () => {
    showBusyNote();
    cancelFn = () => {
      cancelled = true;
      if (worker) { const w = worker; worker = null; workerLang = null; killedWorkers++; w.terminate(); }
      if (pdf) { pdf.destroy().catch(() => {}); pdf = null; }
      live.forEach((c) => { c.width = c.height = 0; }); live.clear();
      document.querySelectorAll('#ocrPages .badge').forEach((x) => { if (x.textContent === '대기') x.textContent = '취소됨'; });
    };
    // 이어하기 저장: 새로 시작하면 원본 사본과 설정을 이 기기(IndexedDB)에 두고, 쪽을 끝낼 때마다 그 쪽 결과를 더한다.
    // 안드로이드 Chrome 은 화면에서 가려진 페이지를 1분 뒤 멈추고(Chromium 원문 page_scheduler_impl.cc), 메모리가 모자라면
    // 페이지를 아예 내린다. 내려가도 다시 열었을 때 끝낸 쪽부터 이어서 할 수 있게 한다.
    const done = new Map((resume ? resume.pages : []).map((r) => [r.index, r]));
    let jobId = resume ? resume.meta.id : null, storeOk = !!resume, storeErr = '';
    if (!resume) {
      jobId = Date.now();
      try {
        await OcrStore.start({ id: jobId, name: ocrSrc.name, size: ocrSrc.bytes.length, pagesTotal: ocrSrc.pages, indices, lang, zoomOpt, skip, precise, deskew,
          ranges: $('#ocrRanges').value, created: jobId, finished: false }, ocrSrc.bytes);
        storeOk = true;
      } catch (e) { storeErr = e && e.message ? e.message : String(e); }
    }
    const savePage = async (rec) => {
      if (!storeOk) return;
      try { await OcrStore.putPage(rec); } catch (e) { storeOk = false; storeErr = e && e.message ? e.message : String(e); }
    };
    let stage = '', restored = 0;
    let w = null, pagesOnWorker = 0;
    const needWorker = async () => {
      if (w) return w;
      $('#busySub').textContent = '인식 모델 불러오는 중 (처음 한 번은 오래 걸립니다)';
      const log = (m) => {
        if (m.status === 'recognizing text') $('#busySub').textContent = `${stage} · 인식 ${Math.round(m.progress * 100)}%`;
        else if (m.status && m.progress !== undefined && !stage) $('#busySub').textContent = `${m.status} ${Math.round(m.progress * 100)}%`;
      };
      await step(getWorker(lang, log));
      w = safeWorkerFor(lang, log, () => $('#busySub').textContent.replace(/ · 인식 \d+%$/, '').replace(/ 준비$/, ''));
      return w;
    };

    pdf = await step(pdfjsLib.getDocument({
      data: ocrSrc.bytes.slice(), cMapUrl: abs('lib/pdfjs/cmaps/'), cMapPacked: true,
      standardFontDataUrl: abs('lib/pdfjs/standard_fonts/'), isEvalSupported: false,
      // 브라우저 내장 JPEG 해독기(ImageDecoder)는 사진의 EXIF 회전 정보를 한 번 더 적용해, 회전 행렬로 놓인 휴대폰 사진 쪽이
      // 90° 돌아간 그림이 된다(시험으로 확인). pdf.js 자체 해독기는 PDF 규칙대로 그려 poppler 와 같은 결과를 낸다.
      isImageDecoderSupported: false,
    }).promise);
    const results = [];
    let reduced = [], cropCount = 0, cropSkipped = 0;
    const noiseDropped = [];
    for (let k = 0; k < indices.length; k++) {
      if (cancelled) throw cancelError();
      const i = indices[k];
      const card = pageCard(i + 1);
      const badge = card.querySelector('.badge');
      progress(k, indices.length);
      $('#busyMsg').textContent = `글자 인식 중… (${k + 1} / ${indices.length})`;
      stage = `${i + 1}쪽`;
      if (done.has(i)) {
        $('#busySub').textContent = `${stage} · 저장된 결과 불러오는 중`;
        results.push(await step(restorePage(done.get(i), pdf, card, badge)));
        restored++;
        continue;
      }
      await needWorker();
      if (++pagesOnWorker > RECYCLE_PAGES) { $('#busySub').textContent = `${stage} · 인식기 메모리 비우는 중`; await step(w.recycle()); pagesOnWorker = 1; }
      const page = await step(pdf.getPage(i + 1));

      if (skip) {
        const tc = await step(page.getTextContent());
        if (tc.items.some((t) => t.str && t.str.trim())) {
          badge.textContent = '글자 있음 · 건너뜀';
          card.querySelector('.txt').textContent = '이 쪽에는 이미 글자 정보가 있어 인식하지 않았습니다.';
          results.push({ page: i + 1, index: i, skipped: true, text: '' });
          await savePage({ page: i + 1, index: i, skipped: true });
          page.cleanup();
          continue;
        }
      }

      // 기준 해상도 = 스캔 이미지의 원래 해상도(너무 낮거나 높으면 200~600 DPI 로). 확대를 고르면 그 배수.
      const nd = await step(nativeDpi(page));
      const dpi = nd ? Math.min(600, Math.max(200, Math.round(nd))) : 300;
      const zoom = zoomOpt === 'auto' ? 1 : parseFloat(zoomOpt);
      let dpiNote = (nd ? `원본 ${Math.round(nd)} DPI` : '이미지 없음 → 300 DPI') + (zoom !== 1 ? ` × ${zoom}배 확대` : '');
      let scale = (dpi * zoom) / 72;
      let vp = page.getViewport({ scale });
      if (vp.width * vp.height > MAX_PIXELS) {
        scale *= Math.sqrt(MAX_PIXELS / (vp.width * vp.height));
        vp = page.getViewport({ scale });
        reduced.push(`${i + 1}쪽(${Math.round(scale * 72)} DPI)`);
      }
      const canvas = track(document.createElement('canvas'));
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      $('#busySub').textContent = `${stage} · 페이지 그리는 중`;
      await step(page.render({ canvasContext: ctx, viewport: vp }).promise);

      // 기울기 보정: 글줄이 비스듬하면 tesseract 가 한 줄을 두 덩어리로 갈라 읽어 순서·정확도가 나빠진다(시험으로 확인).
      // 인식용 이미지만 바로 세우고, 찾은 글자 위치는 원래 쪽 좌표로 되돌려 글자층을 얹는다.
      let base = canvas, ocrDpi = scale * 72, skewNote = '', rotInfo = null;
      let toPdf = (x, y) => vp.convertToPdfPoint(x, y);
      if (deskew) {
        $('#busySub').textContent = `${stage} · 기울기 재는 중`;
        await step(nextFrame());
        const sk = measureSkew(canvas);
        if (Math.abs(sk.deg) >= SKEW_MIN_DEG && sk.gain >= SKEW_MIN_GAIN) {
          const r = rotateCanvas(canvas, sk.deg, MAX_PIXELS);
          canvas.width = canvas.height = 0;
          base = track(r.canvas); ocrDpi = scale * 72 * r.k; rotInfo = r.rot;
          toPdf = (x, y) => { const [ox, oy] = r.unrot(x, y); return vp.convertToPdfPoint(ox, oy); };
          skewNote = ` · 기울기 ${sk.deg > 0 ? '+' : ''}${sk.deg}° 바로 세워 인식`;
        }
      }

      // 점선 이음(목차의 ·········): tesseract 가 점 수천 개를 글자로 읽으려다 엉뚱한 글자를 만들고 옆 글자까지 망치며,
      // 시간도 몇 배 걸린다(시험으로 확인). 인식용 그림에서 점선을 먼저 지우고 읽은 뒤, 점선이 있던 행은 따로 다시 읽는다.
      $('#busySub').textContent = `${stage} · 점선 찾는 중`;
      await step(nextFrame());
      const { chains: leaders, boxes: inkBoxes } = findLeaders(base, ocrDpi);
      const leaderSaved = eraseLeaders(base, leaders);
      if (window.__ocrDebugImg) window.__ocrDebugImg.push(base.toDataURL('image/png')); // 시험용: 1차 인식에 넘기는 그림(평소엔 없음)

      await step(w.setParameters({ user_defined_dpi: String(Math.round(ocrDpi)), tessedit_pageseg_mode: '3' }));
      // 1차: 그린 그대로 인식
      $('#busySub').textContent = `${stage} · 1차 인식`;
      let res = await step(w.recognize(await ocrBlob(base), {}, { text: true, blocks: true }));
      let lines = L.linesFromBlocks(res.data.blocks);
      let pass = '원본';

      if (precise) {
        // 2차·3차: 잡음 제거, 조명 보정 이미지로 다시 인식 → 품질 점수(신뢰도×글자 수 합)가 가장 높은 결과 채택
        let best = L.qualityScore(lines);
        for (const [kind, label] of [['median', '잡음 제거'], ['adaptive', '조명 보정']]) {
          if (cancelled) throw cancelError();
          stage = `${i + 1}쪽 ${kind === 'median' ? '2차' : '3차'}(${label})`;
          $('#busySub').textContent = `${stage} 준비`;
          await step(nextFrame());
          const pc = track(prepCanvas(base, kind));
          const r2 = await step(w.recognize(await ocrBlob(pc), {}, { text: true, blocks: true }));
          pc.width = pc.height = 0; live.delete(pc);
          const l2 = L.linesFromBlocks(r2.data.blocks);
          const sc = L.qualityScore(l2);
          if (sc > best) { best = sc; res = r2; lines = l2; pass = label; }
        }
      }
      // 띄어쓰기는 잡음 제거 전 줄 목록 기준으로 맞춘다(문장 텍스트와 줄 수가 같아야 하므로)
      L.applySpacing(lines, res.data.text);
      L.dropSlivers(lines);
      lines = lines.filter((l) => l.words.length);
      const dbg = (what) => { if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what, lines: lines.map((l) => ({ t: L.lineText(l), b: l.bbox && [l.bbox.x0, l.bbox.y0, l.bbox.x1, l.bbox.y1].map(Math.round), c: Math.round(L.meanConf([l])) })) }); }; // 시험용 기록(평소엔 없음)
      dbg('1차');
      // 표의 항목명 칸처럼 위아래로 쌓인 글자를 tesseract 가 세로쓰기 한 줄로 묶어 엉뚱하게 읽는 경우가 있다.
      // 그 영역만 잘라 '한 덩어리 가로쓰기'(PSM 6)로 다시 읽고, 낱말 평균 신뢰도가 더 높으면 바꾼다.
      let vertNote = '';
      const vf = L.findVertical(lines);
      if (vf.lines.length) {
        $('#busySub').textContent = `${i + 1}쪽 · 세로로 묶인 줄 ${vf.lines.length}개 다시 읽기`;
        await step(w.setParameters({ tessedit_pageseg_mode: '6' }));
        let nFix = 0;
        for (const v of vf.lines) {
          // 여백: 글자 크기(세로줄의 폭) 기준 가로 1자·세로 반 자
          const cw = Math.max(8, v.bbox.x1 - v.bbox.x0);
          const nl = await step(rereadRegion(w, base, v.bbox, cw, cw * 0.5, track));
          if (nl.length && L.meanConf(nl) > L.meanConf([v])) { lines.splice(lines.indexOf(v), 1, ...nl); nFix++; }
        }
        await step(w.setParameters({ tessedit_pageseg_mode: '3' }));
        if (nFix) vertNote = ` · 세로로 묶인 줄 ${nFix}개 가로로 다시 읽음`;
      }
      // 점선이 있던 행: 점을 지운 그림에서 행 영역을 '한 줄'(PSM 7)로 다시 읽어 바꿔 끼운다.
      // (점을 지우면 제목과 쪽 번호 사이가 벌어져 tesseract 가 행을 통째로 빠뜨리거나 쪽 번호를 떼어 놓는다 — 시험으로 확인)
      let leaderNote = '', colNote = '', gutter = null, nSplit = 0;
      if (leaders.length) {
        // 2단 목차: 단 사이 여백을 건너 한 줄로 묶인 줄을 먼저 단마다 나눈다
        const sc = L.splitColumns(lines, leaders);
        lines = sc.lines; gutter = sc.gutter; nSplit = sc.split;
        if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `단 사이 여백 ${sc.gutter ? sc.gutter.map(Math.round).join('~') : '없음'}, 나눈 줄 ${sc.split}`, lines: [] });
        const lr = L.leaderRows(lines, leaders, gutter);
        const rows = lr.rows;
        lines = lr.lines; // 두 단에 걸친 줄은 나뉘어 있다
        $('#busySub').textContent = `${i + 1}쪽 · 점선 있는 줄 ${rows.length}개 다시 읽기`;
        await step(w.setParameters({ tessedit_pageseg_mode: '7' }));
        for (const g of rows) {
          const nl = await step(rereadStitched(w, base, g.bbox, g.chains.map((c) => [c.x0 - c.size - 2, c.x1 + c.size + 2]), 1.2 * g.H, track));
          if (!nl.length) continue;
          if (!g.lines.length) {
            // tesseract 가 처음에 못 찾은 줄: 충분히 믿을 만하면 위아래 순서에 맞춰 넣는다
            if (L.meanConf(nl) < 70) continue;
            const cy = (g.bbox.y0 + g.bbox.y1) / 2;
            let at = lines.findIndex((l) => l.bbox && l.bbox.y0 > cy);
            if (at < 0) at = lines.length;
            lines.splice(at, 0, ...nl);
            continue;
          }
          // 채택 기준: 품질 점수(낱말 신뢰도×글자 수의 합)가 더 높고, 평균 신뢰도가 60% 이상
          // (처음 인식이 쪽 번호를 빠뜨린 경우 평균 신뢰도만 보면 빠진 쪽이 이겼다 — 시험으로 확인)
          if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `점선행 ${[g.bbox.x0, g.bbox.y0, g.bbox.x1, g.bbox.y1].map(Math.round)} H${Math.round(g.H)} [${g.lines.map(L.lineText).join(' | ')}] → [${nl.map(L.lineText).join(' | ')}] q ${Math.round(L.qualityScore(g.lines))}(${Math.round(L.qualityScore(g.lines.filter((l) => !L.junkLine(l))))})/${Math.round(L.qualityScore(nl))}`, lines: [] });
          // 원래 줄 쪽 점수에서는 찌꺼기 줄(글자 없음, 또는 2글자 이하·신뢰도 70 미만)을 뺀다 — 바꾸면 같이 지워진다
          const core = g.lines.filter((l) => !L.junkLine(l));
          if (L.meanConf(nl) < 60 || L.qualityScore(nl) < L.qualityScore(core)) continue;
          // 쪽 번호 지키기: 처음 읽은 맨 오른쪽 낱말이 숫자만이고 다시 읽은 것은 숫자에 다른 글자가 섞였으면('269'→'26?')
          // 같은 자리이면 처음 것을 쓴다(시험: 실제 목차 8쪽 '보는 경우 269')
          L.keepPageNumber(core, nl);
          // 그 줄들을 빼고, 맨 앞 줄이 있던 자리에 다시 읽은 줄을 넣는다(읽는 순서 유지)
          const out = [];
          let put = false;
          for (const l of lines) {
            if (!g.lines.includes(l)) out.push(l);
            else if (!put) { out.push(...nl); put = true; }
          }
          lines = out;
        }
        await step(w.setParameters({ tessedit_pageseg_mode: '3' }));
      }
      // 조각난 글줄 다시 읽기: 한 줄이 여러 줄로 쪼개지고 글자 하나가 위아래로 갈린 행만, 행 전체를 한 줄(PSM 7)로 다시 읽어
      // 평균 신뢰도가 70% 이상이고 원래 조각들보다 낮지 않으며 글자를 크게 잃지 않을 때 바꾼다.
      let fragNote = '';
      const tFrag = performance.now();
      const frags = L.fragmentedRows(lines, gutter);
      if (frags.length) {
        $('#busySub').textContent = `${i + 1}쪽 · 조각난 줄 ${frags.length}개 다시 읽기`;
        await step(w.setParameters({ tessedit_pageseg_mode: '7' }));
        let fixed = 0;
        const chars = (ls) => ls.reduce((a, l) => a + L.lineText(l).replace(/\s/g, '').length, 0);
        for (const g of frags) {
          const nl = await step(rereadRegion(w, base, g.bbox, 0.3 * g.H, 0.25 * g.H, track));
          if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `조각행 ${[g.bbox.x0, g.bbox.y0, g.bbox.x1, g.bbox.y1].map(Math.round)} H${Math.round(g.H)} [${g.lines.map((l) => L.lineText(l) + '@' + [l.bbox.x0, l.bbox.y0, l.bbox.x1, l.bbox.y1].map(Math.round)).join(' | ')}] → [${nl.map((l) => L.lineText(l) + '@' + [l.bbox.x0, l.bbox.y0, l.bbox.x1, l.bbox.y1].map(Math.round)).join(' | ')}] c ${Math.round(L.meanConf(g.lines))}/${Math.round(L.meanConf(nl))}`, lines: [] });
          // 글자 수는 키 큰(행 높이 75% 이상) 줄끼리만 견준다: 키 작은 조각은 위아래로 갈린 글자·찌꺼기라 셀 것이 아니다
          // (시험: 실제 목차 8쪽 '20 DEER 249 | T OO' → '20 무창층 269' 를 찌꺼기 'T OO' 글자 수 때문에 받지 않았다)
          const full = g.lines.filter((l) => l.bbox.y1 - l.bbox.y0 >= 0.75 * g.H);
          if (!nl.length || L.meanConf(nl) < 70 || L.meanConf(nl) < L.meanConf(g.lines) - 2 || chars(nl) < 0.8 * chars(full.length ? full : g.lines)) continue;
          const out = [];
          let put = false;
          for (const l of lines) {
            if (!g.lines.includes(l)) out.push(l);
            else if (!put) { out.push(...nl); put = true; }
          }
          lines = out; fixed++;
        }
        await step(w.setParameters({ tessedit_pageseg_mode: '3' }));
        if (fixed) fragNote = ` · 조각난 줄 ${fixed}개 다시 읽음`;
        if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `조각난 행 ${frags.length}개 중 ${fixed}개 바꿈 (${Math.round(performance.now() - tFrag)}ms)`, lines: [] });
      }
      // 줄 앞 번호 다시 읽기: 인식된 줄 바로 왼쪽에 글자 덩어리 몇 개만 남아 있으면(목차 항목 번호가 빠진 경우) 그 자리만
      // 한 줄(PSM 7)로 읽어, 낱말 하나가 번호 모양('25', '3.', '2.1', '4)')이고 신뢰도 80% 이상일 때만 줄 앞에 붙인다.
      let numNote = '';
      const tNum = performance.now();
      const orph = L.orphanPrefixes(lines, inkBoxes, leaders);
      if (orph.length) {
        $('#busySub').textContent = `${i + 1}쪽 · 줄 앞 번호 ${orph.length}곳 다시 읽기`;
        await step(w.setParameters({ tessedit_pageseg_mode: '7' }));
        let got = 0;
        for (const o of orph) {
          // 오른쪽은 줄 첫 글자를 넣지 않게 간격 안에서만 넓힌다
          const bb = { x0: o.bbox.x0 - 0.3 * o.H, y0: o.bbox.y0 - 0.3 * o.H, x1: o.bbox.x1 + Math.max(0, Math.min(0.3 * o.H, o.gap - 0.1 * o.H)), y1: o.bbox.y1 + 0.3 * o.H };
          const nl = await step(rereadRegion(w, base, bb, 0, 0, track, 0.5 * o.H));
          const ws = nl.flatMap((l) => l.words);
          const ok = ws.length === 1 && /^[0-9]{1,3}([.)]|\.[0-9]{1,2})?$/.test(ws[0].text.trim()) && ws[0].confidence >= 80;
          if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `줄 앞 번호 ${[o.bbox.x0, o.bbox.y0, o.bbox.x1, o.bbox.y1].map(Math.round)} n${o.n} H${Math.round(o.H)} [${L.lineText(o.line)}] → [${ws.map((x) => x.text.trim() + ':' + Math.round(x.confidence)).join(' ')}] ${ok ? '붙임' : '버림'}`, lines: [] });
          if (!ok) continue;
          const at = lines.indexOf(o.line);
          if (at < 0) continue;
          const wd = ws[0];
          lines[at] = { ...o.line, words: [{ ...wd, spaceAfter: true }].concat(o.line.words),
            bbox: { ...o.line.bbox, x0: Math.min(o.line.bbox.x0, wd.bbox.x0), y0: Math.min(o.line.bbox.y0, wd.bbox.y0), y1: Math.max(o.line.bbox.y1, wd.bbox.y1) } };
          got++;
        }
        await step(w.setParameters({ tessedit_pageseg_mode: '3' }));
        if (got) numNote = ` · 줄 앞 번호 ${got}개 다시 읽어 붙임`;
        if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `줄 앞 번호 ${orph.length}곳 중 ${got}개 붙임 (${Math.round(performance.now() - tNum)}ms)`, lines: [] });
      }
      // 빠진 글줄 다시 읽기: tesseract 가 글줄을 통째로 빠뜨리는 경우가 있다(글줄이 드문드문한 쪽에서 시험으로 확인 —
      // 빠진 줄은 신뢰도 표시도 없어 고치기 화면에도 안 나온다). 인식된 줄 밖에 글자 크기 덩어리가 줄지어 남아 있으면
      // 그 영역만 '한 덩어리 글'(PSM 6)로 다시 읽고, 충분히 믿을 만한 줄만 읽는 순서 자리에 넣는다.
      let missNote = '';
      const tMiss = performance.now();
      const miss = L.missedRegions(lines, inkBoxes, leaders, 0.8 * ocrDpi / 25.4);
      if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `덩어리 ${inkBoxes.length}개, 빠진 곳 찾기 ${Math.round(performance.now() - tMiss)}ms`, lines: [] });
      if (miss.length) {
        $('#busySub').textContent = `${i + 1}쪽 · 빠진 듯한 곳 ${miss.length}개 다시 읽기`;
        await step(w.setParameters({ tessedit_pageseg_mode: '6' }));
        // 큰 묶음부터 읽는다. 연달아 MISS_STOP 곳이 글자로 읽히지 않으면 나머지도 그림·손글씨·잡티로 보고 멈춘다
        // (손글씨 서식 사진에서 40곳을 다 읽으면 10초가 더 걸렸고 넣은 줄은 없었다 — 시험으로 확인)
        let got = 0, miss0 = 0, tried = 0;
        for (const m of miss) {
          tried++;
          const nl = L.dropCovered(await step(rereadRegion(w, base, m.bbox, 0.6 * m.H, 0.4 * m.H, track)), lines)
            .filter((l) => L.meanConf([l]) >= MISS_CONF && /[가-힣A-Za-z0-9]{2}/.test(L.lineText(l)));
          for (const l of nl) L.insertLine(lines, l);
          got += nl.length;
          miss0 = nl.length ? 0 : miss0 + 1;
          if (miss0 >= MISS_STOP) break;
        }
        if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `빠진 곳 ${miss.length}개 중 ${tried}개 읽음, ${got}줄 넣음 (${Math.round(performance.now() - tMiss)}ms) ` + JSON.stringify(miss.map((m) => [m.n, Math.round(m.bbox.x1 - m.bbox.x0), Math.round(m.bbox.y1 - m.bbox.y0)])), lines: [] });
        await step(w.setParameters({ tessedit_pageseg_mode: '3' }));
        if (got) missNote = ` · 빠진 줄 ${got}개 다시 읽어 넣음`;
      }
      // 큰 제목 줄 다시 읽기: 줄 높이가 그 쪽 보통 줄(중앙값)의 2.2배 이상이고 신뢰도가 85% 미만이면 줄 높이를 약 40화소로
      // 줄여 한 줄(PSM 7)로 다시 읽는다. 시험: 실제 목차 8·10쪽의 굵은 '차례 Contents'(줄 높이 243·180화소, 보통 줄 63화소)가
      // '하레'·'해레'로 읽혔는데 40화소로 줄여 읽으면 '차례'. 평균 신뢰도가 10 이상 오르고(60 이상) 글자 수가 30% 넘게 줄지 않을 때만 바꾼다
      let titleNote = '';
      {
        const hs = lines.filter((l) => l.bbox).map((l) => l.bbox.y1 - l.bbox.y0).sort((a, b) => a - b);
        const mh = hs.length >= 5 ? hs[hs.length >> 1] : 0;
        const tall = mh ? lines.filter((l) => l.bbox && l.bbox.y1 - l.bbox.y0 >= 2.2 * mh && L.meanConf([l]) < 85).slice(0, 4) : [];
        if (tall.length) {
          $('#busySub').textContent = `${i + 1}쪽 · 큰 제목 줄 ${tall.length}개 줄여서 다시 읽기`;
          const nch = (ls) => ls.reduce((a, x) => a + L.lineText(x).replace(/\s/g, '').length, 0);
          let got = 0;
          try {
            for (const l of tall) {
              const H = l.bbox.y1 - l.bbox.y0, sc = 40 / H;
              await step(w.setParameters({ user_defined_dpi: String(Math.round(ocrDpi * sc)), tessedit_pageseg_mode: '7' }));
              const nl = await step(rereadRegion(w, base, l.bbox, 0.3 * H, 0.2 * H, track, 0, sc));
              const ok = nl.length === 1 && L.meanConf(nl) >= Math.max(60, L.meanConf([l]) + 10) && nch(nl) >= 0.7 * nch([l]);
              if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `큰제목 "${L.lineText(l)}"(${Math.round(L.meanConf([l]))}) 배율 ${sc.toFixed(2)} → "${nl.map(L.lineText).join(' / ')}"(${Math.round(L.meanConf(nl))}) ${ok ? '바꿈' : '그대로'}`, lines: [] });
              if (ok) { lines[lines.indexOf(l)] = nl[0]; got++; }
            }
          } finally {
            if (!cancelled) await w.setParameters({ user_defined_dpi: String(Math.round(ocrDpi)), tessedit_pageseg_mode: '3' });
          }
          if (got) titleNote = ` · 큰 제목 줄 ${got}개 줄여서 다시 읽음`;
        }
      }
      // 다시 읽은 영역이 두 단에 걸쳐 줄이 다시 합쳐졌으면 한 번 더 나눈다
      if (gutter) {
        const sc2 = L.splitColumns(lines, leaders, gutter);
        lines = sc2.lines; nSplit += sc2.split;
      }
      if (nSplit) colNote = ` · 두 단에 걸친 줄 ${nSplit}개를 단마다 나눔`;
      // 같은 자리를 두 번 읽은 줄(tesseract 가 겹친 두 줄로 내놓는 경우) 빼기 — 언어 다시 확인 앞뒤로
      let nDup = L.dropDuplicates(lines);
      lines = nDup.lines; nDup = nDup.removed;
      // 언어 다시 확인('한국어+영어'일 때): tesseract 는 낱말마다 바로 앞 낱말의 언어를 먼저 써 보고 받아들일 만하면
      // 다른 언어를 시도하지 않아(tesseract 원문 control.cpp), 영어 다음 한글을 영어로 읽거나('연소할'→'HASH')
      // '화재저항(Fire' 처럼 괄호로 붙은 덩어리의 한쪽을 망가뜨린다('(Fire'→'(타6'). 미심쩍은 조각이 있는 줄만
      // '한국어만'·'영어만'으로 한 번씩 더 읽고, 글자 위치로 맞춰 그 자리를 더 확실한 조각으로 채운다
      // (언어 바꾸기는 모델을 다시 읽지 않아 0.1초 안쪽 — 시험으로 확인).
      let korNote = '';
      const korPage = lang === 'kor+eng' && L.koreanPage(lines);
      const sus = lang === 'kor+eng' ? lines.filter((l) => l.bbox && L.suspectLatin(l, leaders, korPage)) : [];
      if (sus.length) {
        $('#busySub').textContent = `${i + 1}쪽 · 글자 다시 확인 ${sus.length}줄`;
        const alt = sus.map(() => []);
        const readAll = async (code) => {
          await step(w.reinitialize([code], 1));
          await step(w.setParameters({ user_defined_dpi: String(Math.round(ocrDpi)), tessedit_pageseg_mode: '7' }));
          for (let s = 0; s < sus.length; s++) {
            const l = sus[s], H = l.bbox.y1 - l.bbox.y0;
            const kl = await step(rereadRegion(w, base, l.bbox, 0.3 * H, 0.2 * H, track));
            const ov = (k) => k.bbox ? Math.min(k.bbox.y1, l.bbox.y1) - Math.max(k.bbox.y0, l.bbox.y0) : -Infinity;
            const k = kl.reduce((bst, x) => (!bst || ov(x) > ov(bst) ? x : bst), null);
            if (k && ov(k) > 0) alt[s].push({ line: k, kind: code });
          }
        };
        let fixedK = 0;
        try {
          await readAll('kor');
          await readAll('eng');
        } finally {
          if (!cancelled) {
            await w.reinitialize(['kor', 'eng'], 1);
            await w.setParameters({ user_defined_dpi: String(Math.round(ocrDpi)), tessedit_pageseg_mode: '3' });
          }
        }
        const fin = sus.slice();
        sus.forEach((l, s) => {
          if (!alt[s].length) return;
          const r = L.mergeReadings(l, alt[s], korPage);
          if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `글자확인 A="${L.lineText(l)}" ` + alt[s].map((x) => `${x.kind}="${L.lineText(x.line)}"`).join(' ') + ` → ${r.changed ? L.lineText(r.line) : '(그대로)'}`, lines: [], raw: JSON.parse(JSON.stringify({ a: l, alts: alt[s], korPage })) });
          if (r.changed) { lines[lines.indexOf(l)] = r.line; fixedK += r.changed; fin[s] = r.line; }
        });
        if (fixedK) korNote = ` · ${fixedK}곳을 한국어만·영어만으로 다시 읽어 고침`;
        // 한글 낱말 다수결: 같은 자리 한글 낱말을 한국어+영어와 한국어만이 다르게 읽었으면(ocrlayer.js hangulDisagreements 설명)
        // 그 줄만 배율을 바꿔(글자 줄 높이 약 40화소로) 처음과 같은 '한국어+영어'로 한 번 더 읽어, 셋 중 둘이 같은 쪽으로 정한다.
        // 세 번째 읽기를 '한국어만'으로 하면 같은 모델의 버릇이 겹쳐 틀린 쪽으로 몰렸다(시험: 사진 스캔 '저수량을' → 한국어만 두 번 모두
        // '저수량울'). 처음 결과와 같은 설정으로 읽으면 애매할 때 원래대로 남는 쪽으로 기울어, 바꿔서 나빠지는 일이 적다.
        const vs = sus.map((l, s) => { const kr = alt[s].find((x) => x.kind === 'kor'); return kr ? L.hangulDisagreements(fin[s], kr.line) : []; });
        if (!cancelled && vs.some((d) => d.length)) {
          let voted = 0;
          try {
            for (let s = 0; s < sus.length; s++) {
              const l = fin[s];
              if (!vs[s].length || !l.bbox) continue;
              const H = l.bbox.y1 - l.bbox.y0, sc = Math.abs(40 / H - 1) < 0.25 ? 1.5 : 40 / H;
              await step(w.setParameters({ user_defined_dpi: String(Math.round(ocrDpi * sc)), tessedit_pageseg_mode: '7' }));
              const kl = await step(rereadRegion(w, base, l.bbox, 0.3 * H, 0.2 * H, track, 0, sc));
              const ov = (k) => k.bbox ? Math.min(k.bbox.y1, l.bbox.y1) - Math.max(k.bbox.y0, l.bbox.y0) : -Infinity;
              const k2 = kl.reduce((bst, x) => (!bst || ov(x) > ov(bst) ? x : bst), null);
              const r = L.applyHangulVotes(l, vs[s], k2 && ov(k2) > 0 ? k2 : null);
              if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `한글다수결 ${vs[s].map((d) => `${d.a}(${d.aC})/${d.k}(${d.kC})`).join(',')} 배율 ${sc.toFixed(2)} 셋째="${k2 ? L.lineText(k2) : ''}" → ${r.changed ? L.lineText(r.line) : '(그대로)'}`, lines: [] });
              if (r.changed) { lines[lines.indexOf(l)] = r.line; voted += r.changed; }
            }
          } finally {
            if (!cancelled) await w.setParameters({ user_defined_dpi: String(Math.round(ocrDpi)), tessedit_pageseg_mode: '3' });
          }
          if (voted) korNote += ` · 한글 낱말 ${voted}곳을 한 번 더 읽어 셋 중 둘로 정함`;
        }
        if (window.__ocrDebug) window.__ocrDebug.push({ page: i + 1, what: `글자 다시 확인 ${sus.length}줄, ${fixedK}곳 고침`, lines: [] });
      }
      { const dd = L.dropDuplicates(lines); lines = dd.lines; nDup += dd.removed; }
      const dupNote = nDup ? ` · 겹쳐 두 번 읽힌 줄 ${nDup}개 뺌` : '';
      dbg('다시 읽기 뒤');
      restoreLeaders(base, leaderSaved);
      if (leaders.length) {
        const li = L.insertLeaders(lines, leaders);
        lines = li.lines;
        if (li.count) leaderNote = ` · 점선 ${li.count}개를 점 글자로 바꿈`;
      }
      // 같은 글줄인데 여러 덩어리로 갈라진 것을 다시 잇는다(안전장치)
      lines = L.mergeFragments(lines);
      const dn = L.dropNoise(lines);
      lines = dn.lines;
      dbg('최종');
      if (dn.removed.length) noiseDropped.push(`${i + 1}쪽 ${dn.removed.length}개(${dn.removed.join(' ')})`);
      // 글자 방향 = 쪽 이미지의 가로 방향. 낱말마다 자기 기준선 위치에서 시작한다
      // (기울어진 줄을 회전 글자로 쓰는 것보다 여러 보기 프로그램에서 줄을 바르게 읽음 — 시험으로 확인).
      const o0 = vp.convertToPdfPoint(0, 0), o1 = vp.convertToPdfPoint(1, 0);
      const ol = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]);
      const dir = [(o1[0] - o0[0]) / ol, (o1[1] - o0[1]) / ol];
      // 쪽 신뢰도: 세로줄·점선 줄·조각난 줄·빠진 줄을 다시 읽었으면 바뀐 뒤의 낱말 신뢰도 평균, 아니면 tesseract 의 쪽 신뢰도
      const conf = Math.round(vertNote || colNote || leaderNote || fragNote || numNote || missNote || titleNote || korNote || dupNote ? L.meanConf(lines) : res.data.confidence || 0);
      // 고치기 화면용: 신뢰도 낮은 낱말이 있는 줄은 원본 줄 사진을 잘라 둔다(인식에 쓴 그림에서, 메모리 보호로 최대 MAX_CROPS 줄)
      for (const l of lines) {
        l.origWords = l.words;
        if (l.words.some((x) => x.confidence < LOW_CONF)) {
          if (cropCount < MAX_CROPS) { l.crop = await step(cropLine(base, l)); cropCount++; } else cropSkipped++;
        }
      }
      badge.title = `인식 해상도 ${Math.round(ocrDpi)} DPI` + (dpiNote ? ` (${dpiNote})` : '') + skewNote + ` · 채택: ${pass} 이미지` + vertNote + colNote + leaderNote + fragNote + numNote + missNote + titleNote + korNote + dupNote;
      card.querySelector('.meta').textContent = badge.title; // 휴대폰에서는 title 이 안 보이므로 본문에도 표시
      const pd = { page: i + 1, index: i, lines, toPdf, dir, conf, card, badge, dpi: Math.round(ocrDpi), xf: { scale, rot: rotInfo } };
      renderPageResult(pd);
      results.push(pd);
      $('#busySub').textContent = `${stage} · 결과 저장 중`;
      await savePage(pageRecord(pd));

      canvas.width = canvas.height = 0;
      base.width = base.height = 0;
      live.clear();
      page.cleanup();
    }
    await step(pdf.destroy()); pdf = null;
    if (storeOk) { try { await OcrStore.setMeta({ finished: true }); } catch (e) { storeOk = false; storeErr = e && e.message ? e.message : String(e); } }
    ocrState = { src: ocrSrc, results, reduced, noiseDropped, cropSkipped, jobId, stored: storeOk, storeErr, aborts: w ? w.skips : [] };
    progress(indices.length, indices.length, '저장하는 중');
    $('#busyMsg').textContent = '검색 가능한 PDF 만드는 중…';
    await nextFrame();
    completed = true;
    await finishOcr(ocrState, restored ? `이 기기에 저장해 둔 ${restored}쪽 결과를 이어 썼습니다. ` : '');
  }, true).then(() => {
    ocrRunning = false;
    keepAwake(false);
    bgRunStop();
    rafFree(false);
    if (!completed) refreshResumeBanner(); // 취소·오류로 멈췄으면 [이어서 하기]를 보여 준다
  });
}

/* ---------- 오프라인(서비스 워커) ---------- */
if (APP) {
  // 앱에는 파일이 모두 들어 있어 서비스 워커(오프라인 저장)가 필요 없다 — 저장 공간을 두 번 쓰지 않게 등록하지 않는다
  $('#offline').textContent = '앱 · 인터넷 없이 동작'; $('#offline').classList.add('ready');
  appCall('info').then((j) => { if (j.version) $('#appVersion').textContent = ` · 앱 버전 ${j.version}`; }).catch(() => {});
} else if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller; // 이미 설치된 앱을 여는 경우
  const showVersion = (v) => { if (v) $('#appVersion').textContent = ` · 버전 ${v.slice(0, 7)}`; };
  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'progress') $('#offline').textContent = d.update ? `새 버전 받는 중 ${d.done}/${d.total}` : `오프라인 준비 ${d.done}/${d.total}`;
    if (d.type === 'ready') { $('#offline').textContent = '오프라인 사용 가능'; $('#offline').classList.add('ready'); showVersion(d.version); }
  });
  // 새 버전이 설치·적용되면(지금 화면은 예전 버전) 다시 열기 버튼을 띄운다
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) $('#updateBar').hidden = false;
  });
  $('#updateBar button').addEventListener('click', () => location.reload());
  navigator.serviceWorker.register('sw.js').then(async (reg) => {
    await navigator.serviceWorker.ready;
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      if (e.data.ready) { $('#offline').textContent = '오프라인 사용 가능'; $('#offline').classList.add('ready'); }
      else $('#offline').textContent = '오프라인 준비 중…';
      showVersion(e.data.version);
    };
    (reg.active || navigator.serviceWorker.controller)?.postMessage({ type: 'status' }, [ch.port2]);
  }).catch(() => { $('#offline').textContent = '온라인 전용'; });
} else {
  $('#offline').textContent = '온라인 전용';
}
