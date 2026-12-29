/* 문서 카메라: 앱 안에서 찍어 바로 보정으로 넘긴다.
 * - 화질: ImageCapture.takePhoto 는 크기를 주지 않으면 미리보기 크기로 찍으므로(크로미움 VideoCaptureCamera2) 카메라가 알려 주는 최대 크기를 준다.
 *   그 방식이 안 되는 기기에서는 미리보기를 가장 크게 올려 그 장면을 그대로 뜬다.
 * - 소리: 이 화면은 셔터 소리를 내지 않는다. 찍힌 것은 화면이 한 번 하얗게 깜박여 알린다. */
(() => {
  const $ = (q) => document.querySelector(q);
  const PREVIEW = { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 }, resizeMode: { ideal: 'none' } }; // none: 브라우저가 미리보기를 잘라 맞추지 않게(카메라가 주는 범위 그대로)
  const root = {}; // 밖에 내놓는 것(open, canUse, 시험용 last)
  let stream = null, track = null, turn = 0, shots = [], opts = null, busy = false, torch = false, urls = [];
  const canUse = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const say = (t) => { $('#camMsg').textContent = t; $('#camMsg').hidden = !t; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const limit = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('시간 초과'); })]);

  function stop() {
    turn++; torch = false;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = track = null; $('#camView').srcObject = null;
  }
  async function start() {
    stop(); const my = turn;
    $('#camShot').disabled = true; $('#camTorch').hidden = true; say('카메라를 켜는 중…');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: PREVIEW, audio: false });
      if (my !== turn) { s.getTracks().forEach((t) => t.stop()); return; } // 켜지는 사이에 닫힘
      stream = s; track = s.getVideoTracks()[0];
      const v = $('#camView'); v.srcObject = s; await v.play();
      if (my !== turn) return;
      const c = track.getCapabilities ? track.getCapabilities() : {};
      $('#camTorch').hidden = !c.torch; $('#camTorch').textContent = '조명 켜기';
      say(''); $('#camShot').disabled = false;
    } catch (e) {
      if (my !== turn) return;
      stop();
      say(e.name === 'NotAllowedError' ? '카메라 권한이 꺼져 있습니다. 핸드폰 [설정 → 애플리케이션 → PDF 도구(웹은 브라우저) → 권한 → 카메라]에서 허용한 뒤 다시 열어 주세요.'
        : e.name === 'NotFoundError' ? '쓸 수 있는 카메라가 없습니다.'
          : e.name === 'NotReadableError' ? '다른 앱이 카메라를 쓰고 있습니다. 그 앱을 닫고 다시 열어 주세요.' : '카메라를 켜지 못했습니다: ' + e.message);
    }
  }

  /* 화면에 보이던 범위만 남기기. 미리보기는 사진보다 좁게(위아래나 둘레를 잘라) 보여 주는 기기가 많아, 그대로 두면 화면보다 넓게 찍힌다.
   * 찍기 직전의 화면을 사진 위에서 크기와 자리를 바꿔 가며 맞대어 가장 닮은 곳을 찾는다. 닮은 곳이 뚜렷하지 않으면 가운데를 화면 비율로 자른다. */
  const gray = (src, sw, sh, w, h) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, sw, sh, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h); for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    c.width = c.height = 0; return g;
  };
  function findView(view, vw, vh, img, iw, ih) {
    const W = iw >= ih ? 240 : Math.round(240 * iw / ih), H = Math.round(W * ih / iw), P = gray(img, iw, ih, W, H);
    const as = vw / vh, w0 = Math.min(W, H * as); // 화면 비율로 사진 안에 들어가는 가장 큰 폭
    const n = 26, m = Math.max(8, Math.round(n / as)), V = gray(view, vw, vh, n * 3, m * 3), pts = [];
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { let t = 0; for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) t += V[(j * 3 + b) * n * 3 + i * 3 + a]; pts.push([(i + 0.5) / n, (j + 0.5) / m, t / 9]); }
    const score = (x, y, w) => {
      const h = w / as; let a = 0, b = 0, ab = 0, aa = 0, bb = 0;
      const r = Math.max(0, Math.round(w / n / 3));
      for (const [u, v, g] of pts) {
        const cx = Math.round(x + u * w - 0.5), cy = Math.round(y + v * h - 0.5); let t = 0, k = 0;
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const X = cx + dx, Y = cy + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) { t += P[Y * W + X]; k++; } }
        const p = k ? t / k : 0; a += g; b += p; ab += g * p; aa += g * g; bb += p * p;
      }
      const N = pts.length; return (N * ab - a * b) / (Math.sqrt((N * aa - a * a) * (N * bb - b * b)) || 1);
    };
    let best = { s: -1 };
    const tryAt = (x, y, w) => { if (x < -1 || y < -1 || x + w > W + 1 || y + w / as > H + 1) return; const s = score(x, y, w); if (s > best.s) best = { s, x, y, w }; };
    for (let k = 1; k >= 0.5; k -= 0.025) { const w = w0 * k, h = w / as, cx = (W - w) / 2, cy = (H - h) / 2; for (let dy = -24; dy <= 24; dy += 4) for (let dx = -24; dx <= 24; dx += 4) tryAt(cx + dx, cy + dy, w); }
    for (const st of [2, 1, 0.5]) { const o = best; if (o.s < 0) break; for (const dw of [-2, -1, 0, 1, 2]) for (const dx of [-2, -1, 0, 1, 2]) for (const dy of [-2, -1, 0, 1, 2]) tryAt(o.x + dx * st, o.y + dy * st, Math.min(w0, o.w + dw * st)); }
    const k = iw / W;
    if (best.s < 0.75) return { x: (W - w0) / 2 * k, y: (H - w0 / as) / 2 * k, w: w0 * k, h: w0 / as * k, s: best.s };
    return { x: best.x * k, y: best.y * k, w: best.w * k, h: best.w / as * k, s: best.s };
  }
  /** 사진을 화면에 보이던 범위로 자른다. 거의 같으면 그대로 돌려준다 */
  async function asSeen(blob, view) {
    const f35 = window.Scan.exifF35(new Uint8Array(await blob.slice(0, 400000).arrayBuffer()));
    const img = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    try {
      const r = findView(view, view.width, view.height, img, img.width, img.height), W = img.width, H = img.height;
      const pad = r.w * 0.01, x0 = Math.max(0, Math.round(r.x - pad)), y0 = Math.max(0, Math.round(r.y - pad)), x1 = Math.min(W, Math.round(r.x + r.w + pad)), y1 = Math.min(H, Math.round(r.y + r.h + pad));
      root.last = { photo: [W, H], view: [view.width, view.height], crop: [x0, y0, x1, y1], score: r.s };
      if ((x1 - x0) * (y1 - y0) > W * H * 0.97) return { blob, f35 };
      const c = document.createElement('canvas'); c.width = x1 - x0; c.height = y1 - y0; c.getContext('2d').drawImage(img, -x0, -y0);
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.98)); c.width = c.height = 0;
      return b ? { blob: b, f35: f35 ? f35 * Math.hypot(W, H) / Math.hypot(x1 - x0, y1 - y0) : 0 } : { blob, f35 };
    } finally { img.close(); }
  }

  async function still() {
    if (typeof ImageCapture === 'function') {
      try {
        const ic = new ImageCapture(track), set = {};
        try { const c = await limit(ic.getPhotoCapabilities(), 3000); if (c.imageWidth && c.imageWidth.max > 0 && c.imageHeight.max > 0) { set.imageWidth = c.imageWidth.max; set.imageHeight = c.imageHeight.max; } } catch { /* 크기를 모르면 기본값 */ }
        const b = await limit(ic.takePhoto(set), 10000);
        if (b && b.size) return b;
      } catch (e) { console.warn('사진 촬영 방식 실패, 화면을 뜹니다', e); }
    }
    const v = $('#camView');
    try { await track.applyConstraints({ width: { ideal: 4096 }, height: { ideal: 3072 } }); await wait(700); } catch { /* 지금 크기로 */ }
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.97)); c.width = c.height = 0;
    track.applyConstraints({ width: PREVIEW.width, height: PREVIEW.height }).catch(() => {});
    if (!b) throw new Error('사진을 만들지 못했습니다');
    return b;
  }

  function count() { $('#camDone').hidden = !shots.length; $('#camDone').textContent = `${shots.length}장 보정하기`; $('#camMany').disabled = shots.length > 0; }
  async function shoot() {
    if (busy || !track) return;
    busy = true; $('#camShot').disabled = true; say('그대로 잠깐 들고 계세요…');
    const my = turn;
    try {
      const v = $('#camView'), view = document.createElement('canvas'), z = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
      view.width = Math.round(v.videoWidth * z); view.height = Math.round(v.videoHeight * z); view.getContext('2d').drawImage(v, 0, 0, view.width, view.height); // 단추를 누른 순간의 화면
      const raw = await still(); if (my !== turn) return;
      let b = raw, f35 = 0; try { ({ blob: b, f35 } = await asSeen(raw, view)); } catch (e) { console.warn('화면 범위로 자르지 못함', e); }
      view.width = view.height = 0;
      if (my !== turn) return; // 찍는 사이에 닫거나 다른 앱으로 감
      const f = $('#camFlash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      const d = new Date(), p = (n) => String(n).padStart(2, '0');
      const base = `촬영_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
      const name = shots.some((s) => s.name.startsWith(base)) ? `${base}_${shots.length + 1}` : base;
      const file = new File([b], `${name}.${b.type === 'image/png' ? 'png' : 'jpg'}`, { type: b.type || 'image/jpeg' }); file.f35 = f35; shots.push(file);
      if (!$('#camMany').checked) { close(true); return; }
      const u = URL.createObjectURL(b); urls.push(u); $('#camLast').src = u; $('#camLast').hidden = false;
      count(); say('');
    } catch (e) { say('찍지 못했습니다: ' + e.message); } finally { busy = false; if (track) $('#camShot').disabled = false; }
  }

  function shut(go) {
    if ($('#cam').hidden) return;
    stop(); $('#cam').hidden = true; document.body.style.overflow = '';
    urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; $('#camLast').hidden = true; $('#camLast').removeAttribute('src');
    const s = shots, o = opts; shots = []; opts = null;
    if (s.length) o.onShots(s, go); // 그냥 닫아도 찍은 것은 목록에 남긴다
  }
  let goNext = false;
  function close(go) { goNext = go; if (history.state && history.state.cam) history.back(); else { shut(go); goNext = false; } }
  window.addEventListener('popstate', () => { shut(goNext); goNext = false; });

  /** o.onShots(File[], 바로 보정할지) */
  function open(o) {
    if (!$('#cam').hidden) return;
    opts = o; shots = []; goNext = false; $('#cam').hidden = false; document.body.style.overflow = 'hidden'; count();
    history.pushState({ cam: 1 }, ''); // 뒤로 가기로 닫히도록
    start();
  }
  $('#camShot').onclick = shoot;
  $('#camClose').onclick = () => close(false);
  $('#camDone').onclick = () => close(true);
  $('#camTorch').onclick = async () => { try { await track.applyConstraints({ advanced: [{ torch: !torch }] }); torch = !torch; $('#camTorch').textContent = torch ? '조명 끄기' : '조명 켜기'; } catch { $('#camTorch').hidden = true; } };
  document.addEventListener('visibilitychange', () => { if ($('#cam').hidden) return; if (document.hidden) stop(); else if (!stream) start(); });
  Object.assign(root, { open, canUse });
  window.DocCam = root;
})();
