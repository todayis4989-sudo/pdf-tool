/* 문서 카메라: 앱 안에서 찍어 바로 보정으로 넘긴다.
 * - 화질: ImageCapture.takePhoto 는 크기를 주지 않으면 미리보기 크기로 찍으므로(크로미움 VideoCaptureCamera2) 카메라가 알려 주는 최대 크기를 준다.
 *   그 방식이 안 되는 기기에서는 미리보기를 가장 크게 올려 그 장면을 그대로 뜬다.
 * - 소리: 이 화면은 셔터 소리를 내지 않는다. 찍힌 것은 화면이 한 번 하얗게 깜박여 알린다. */
(() => {
  const $ = (q) => document.querySelector(q);
  const PREVIEW = { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } };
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
      const b = await still();
      if (my !== turn) return; // 찍는 사이에 닫거나 다른 앱으로 감
      const f = $('#camFlash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      const d = new Date(), p = (n) => String(n).padStart(2, '0');
      const base = `촬영_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
      const name = shots.some((s) => s.name.startsWith(base)) ? `${base}_${shots.length + 1}` : base;
      shots.push(new File([b], `${name}.${b.type === 'image/png' ? 'png' : 'jpg'}`, { type: b.type || 'image/jpeg' }));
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
  window.DocCam = { open, canUse };
})();
