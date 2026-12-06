/* 전기기사 단답 앱: 유튜브 강의 단추.
 * 책 표지 QR 코드의 강의 주소(전과목 통합 · 과목별)를 첫 화면 과목 칸과 과목 화면에 단추로 둔다. 누르면 유튜브(앱)로 연다.
 * 주의: <script> 안에 그대로 들어가므로 닫는 script 태그 글자를 쓰지 않는다. */
(function () {
  'use strict';
  if (window.__lect) return;
  window.__lect = true;
  // 책 표지 QR 코드가 가리키는 강의 영상(유튜브에서 같은 채널 영상임을 확인). s: 시작 초
  // 유튜브 재생목록 「[실기단답] 듣기만 하면 암기가 됩니다.」 순서(1~12편 = 1~12일차, 13번째 = 120문제 전체)
  var L = {
    0: { v: 'DxZWz5j-tW8', t: '실기 단답 120문제 전체' },
    1: { v: 'VpLVnQU-DsI', t: '실기단답 1편' },
    2: { v: '-OJCuKBNgak', t: '실기단답 2편' },
    3: { v: 'wwpOQjVcHis', t: '실기단답 3편' },
    4: { v: 'ZNVewIbHFdc', t: '실기단답 4편' },
    5: { v: 'f_6Sx297E90', t: '실기단답 5편' },
    6: { v: 'HkKEBNe7tbk', t: '실기단답 6편' },
    7: { v: 'kux30sWxNdE', t: '실기단답 7편' },
    8: { v: '5V75YC4_c2M', t: '실기단답 8편' },
    9: { v: 'XdB9oXPCU_s', t: '실기단답 9편' },
    10: { v: 'VzPN6TaQcUM', t: '실기단답 10편' },
    11: { v: 'Yid8r_uGBkk', t: '실기단답 11편' },
    12: { v: 'fPSprerqdMY', t: '실기단답 12편' }
  };
  // 채널 홈(유튜브가 알려 준 지은이 주소: @전기는빠지직)
  var CH = 'https://www.youtube.com/@%EC%A0%84%EA%B8%B0%EB%8A%94%EB%B9%A0%EC%A7%80%EC%A7%81';
  function ext(u) {
    try { if (window.CardApp && CardApp.openUrl) { CardApp.openUrl(u); return; } } catch (e) {}
    location.href = u;
  }
  /* ── 앱 안 강의 창: 유튜브 영상을 이 화면 위에 띄우고, 닫으면 보던 화면 그대로 ── */
  var PK = 'elec_lect_pos', box = null, frm = null, curV = null, lastT = 0, saveTm = 0;
  function posAll() { try { return JSON.parse(localStorage.getItem(PK) || '{}') || {}; } catch (e) { return {}; } }
  function savePos(v, t) { var P = posAll(); P[v] = Math.floor(t); try { localStorage.setItem(PK, JSON.stringify(P)); } catch (e) {} }
  addEventListener('message', function (e) {
    if (!frm || e.source !== frm.contentWindow || !/youtube/.test(e.origin)) return;
    var d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    var info = d && d.info;
    if (info && typeof info.currentTime === 'number') {
      lastT = info.currentTime;
      if (Date.now() - saveTm > 3000) { saveTm = Date.now(); savePos(curV, lastT); }
    }
  });
  var ro = null;
  // 세로 화면: 강의는 위, 카드는 그 아래 / 가로 화면: 강의는 오른쪽, 카드는 왼쪽
  var LH = 0; // 세로 화면에서 위에 붙은 강의 창 높이
  function pad() {
    var side = box && getComputedStyle(box).left !== '0px';
    LH = box && !side ? box.offsetHeight : 0;
    document.body.style.paddingTop = LH ? LH + 'px' : '';
    document.documentElement.style.setProperty('--lh', LH + 'px');
    document.body.style.paddingRight = box && side ? box.offsetWidth + 'px' : '';
  }
  // 카드 화면이 카드 위치로 옮겨 줄 때(듣기·이어보기·검색) 위의 강의 창만큼 덜 내려가게 해 카드가 가려지지 않게
  var sTo = window.scrollTo;
  window.scrollTo = function (a, b) {
    if (!LH) return sTo.apply(window, arguments);
    if (a && typeof a === 'object') { var o = {}; for (var k in a) o[k] = a[k]; if (typeof o.top === 'number' && o.top > 0) o.top = Math.max(0, o.top - LH); return sTo.call(window, o); }
    if (typeof b === 'number' && b > 0) b = Math.max(0, b - LH);
    return sTo.call(window, a, b);
  };
  function closeLect() {
    if (!box) return false;
    if (curV && lastT > 0) savePos(curV, lastT);
    if (ro) { ro.disconnect(); ro = null; }
    box.remove(); box = null; frm = null; curV = null;
    pad();
    return true;
  }
  // 강의를 보면서 그 과목 카드를 함께 본다: 첫 화면이면 그 과목(통합 강의는 전과목) 카드 목록을 연다
  function showCards(n) {
    var V = document.getElementById('view');
    if (V && !V.hidden && (n === 0 || cur() === n)) return;
    var t = n ? document.querySelector('#ug .ut[data-u="' + n + '"]') : document.getElementById('hall');
    if (V && !V.hidden) { var bk = document.getElementById('back'); if (bk) bk.click(); setTimeout(function () { var t2 = n ? document.querySelector('#ug .ut[data-u="' + n + '"]') : document.getElementById('hall'); if (t2) t2.click(); }, 60); return; }
    if (t) t.click();
  }
  function go(n) {
    var o = L[n] || L[0];
    var stop = document.getElementById('stop'); if (stop) stop.click(); // 카드 읽기와 소리가 겹치지 않게
    closeLect();
    showCards(n);
    var P = posAll(), st = P[o.v] > 5 ? P[o.v] - 3 : (o.s || 0);
    curV = o.v; lastT = st;
    var orig = location.protocol + '//' + location.host;
    box = document.createElement('div');
    box.id = 'lbox';
    box.innerHTML = '<div class="lvw"><iframe allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>' +
      '<div class="lhd"><b></b><button type="button" class="lsk" data-d="-10" aria-label="10초 뒤로">←10s</button><button type="button" class="lsk" data-d="10" aria-label="10초 앞으로">10s→</button><button type="button" class="lyt">유튜브 앱</button><button type="button" class="lx" aria-label="강의 닫기">✕ 닫기</button></div>';
    box.querySelector('b').textContent = o.t.replace(/ 강의$/, '') + (st > (o.s || 0) ? ' · 이어서' : '');
    frm = box.querySelector('iframe');
    frm.src = 'https://www.youtube.com/embed/' + o.v + '?autoplay=1&playsinline=1&rel=0&enablejsapi=1&start=' + st + '&origin=' + encodeURIComponent(orig);
    frm.addEventListener('load', function () {
      try { frm.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch (e) {}
    });
    box.querySelector('.lx').onclick = closeLect;
    // 10초 앞뒤로: 플레이어가 알려 준 지금 위치에서 옮긴다(유튜브 퍼가기 플레이어 명령)
    [].forEach.call(box.querySelectorAll('.lsk'), function (k) {
      k.onclick = function () {
        if (!frm) return;
        var t = Math.max(0, lastT + (+k.dataset.d));
        lastT = t;
        try { frm.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [t, true], id: 1, channel: 'widget' }), '*'); } catch (e) {}
      };
    });
    box.querySelector('.lyt').onclick = function () { var t = Math.floor(lastT); closeLect(); ext('https://www.youtube.com/watch?v=' + o.v + (t ? '&t=' + t + 's' : '')); };
    document.body.appendChild(box);
    pad();
    if (window.ResizeObserver) { ro = new ResizeObserver(pad); ro.observe(box); }
  }
  // 휴대폰 「뒤로」: 강의 창이 열려 있으면 그것부터 닫는다
  var back0 = window.__back;
  window.__back = function () { if (closeLect()) return true; return typeof back0 === 'function' ? back0() : false; };
  function cur() { var t = document.getElementById('vt'); var m = t && /^(\d+)(?:과목|일차)/.exec(t.textContent.trim()); return m ? +m[1] : 0; }
  function tiles() {
    var g = document.getElementById('ug'); if (!g) return;
    [].forEach.call(g.querySelectorAll('.ut'), function (b) {
      if (b.querySelector('.lec')) return;
      var s = document.createElement('span');
      s.className = 'lec'; s.setAttribute('role', 'link'); s.dataset.u = b.dataset.u; s.textContent = '▶ 유튜브 강의';
      b.appendChild(s);
    });
  }
  function init() {
    var st = document.createElement('style');
    st.textContent = '.lec{align-self:flex-start;margin-top:5px;font-size:11.5px;font-weight:700;line-height:1.5;color:#fff;background:#d4291f;border-radius:999px;padding:2px 9px;cursor:pointer}' +
      '.lecb{display:block;width:100%;margin:0 0 8px;min-height:44px;border-radius:12px;font-weight:700;color:#fff!important;background:#d4291f!important;border-color:#d4291f!important}' +
      '#lecv{color:#fff;background:#d4291f;border-color:#d4291f;font-weight:700;margin-left:6px}' +
      // 꼬북이 사진 자리: 책 지은이(전기는빠지직) 글자 배지. 꼬북이는 아래 「어플 made by」 글씨로만 남긴다
      '.mk img{display:none!important}' +
      '#lbox{position:fixed;left:0;right:0;top:0;z-index:30;background:#0d0d0d;color:#eee;box-shadow:0 4px 18px rgba(0,0,0,.35);padding-top:env(safe-area-inset-top,0px)}' +
      '.bar,.tts{top:calc(var(--lh,0px) + env(safe-area-inset-top,0px))!important}' +
      '#lbox .lhd{display:flex;align-items:center;gap:6px;padding:5px 8px}#lbox .lhd b{flex:1;font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '#lbox button{flex:none;font:inherit;font-size:12.5px;font-weight:700;border-radius:8px;padding:5px 9px;cursor:pointer;border:1px solid #444;background:#222;color:#fff}' +
      '#lbox .lx{background:#fff;color:#111;border-color:#fff}' +
      '#lbox .lvw{position:relative;margin:0 auto;width:min(100vw,74.6vh);height:min(56.25vw,42vh);background:#000}#lbox iframe{position:absolute;inset:0;width:100%;height:100%;border:0}' +
      '@media (orientation:landscape) and (max-height:600px){#lbox{left:auto;top:0;bottom:0;width:46vw;display:flex;flex-direction:column;justify-content:center;padding-top:0;box-shadow:-4px 0 18px rgba(0,0,0,.35)}#lbox .lvw{width:46vw;height:25.9vw}}' +
      '.mk .jlogo span{display:block;margin:0;text-align:center;white-space:nowrap;letter-spacing:0;color:inherit;background:none;font-size:inherit;line-height:1.15}' +
      '.jlogo{box-sizing:border-box;width:118px;height:106px;margin-left:auto;border:4px solid currentColor;border-radius:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;color:var(--fg);line-height:1.15;text-align:center;cursor:pointer}.jlogo:active{transform:scale(.97)}' +
      '.mk .jlogo .t1{font-size:21px;font-weight:800;letter-spacing:-.02em}.mk .jlogo .t2{font-size:11.5px;font-weight:700;color:var(--muted);margin-top:3px}' +
      '.mk .jlogo .yt{display:block;width:20px;height:14px;border-radius:4px;background:#d4291f;position:relative;margin-bottom:4px}' +
      '.mk .jlogo .yt::after{content:"";position:absolute;left:8px;top:3.5px;border-left:6px solid #fff;border-top:3.5px solid transparent;border-bottom:3.5px solid transparent}';
    document.head.appendChild(st);
    var hb = document.querySelector('#hmain .hb');
    if (hb && !document.getElementById('lech')) {
      var b = document.createElement('button');
      b.type = 'button'; b.id = 'lech'; b.className = 'btn lecb'; b.textContent = '▶ 120문제 전체 강의 (유튜브)';
      b.onclick = function () { go(0); };
      hb.after(b);
    }
    var back = document.getElementById('back');
    if (back && !document.getElementById('lecv')) {
      var v = document.createElement('button');
      v.type = 'button'; v.id = 'lecv'; v.className = 'btn'; v.textContent = '▶ 유튜브 강의';
      v.onclick = function () { go(cur()); };
      back.after(v);
    }
    [].forEach.call(document.querySelectorAll('.mk'), function (m) {
      if (m.querySelector('.jlogo')) return;
      var d = document.createElement('div');
      d.className = 'jlogo'; d.setAttribute('role', 'link'); d.setAttribute('aria-label', '전기는빠지직(송건웅) 유튜브 채널'); d.title = '전기는빠지직 유튜브 채널';
      d.innerHTML = '<span class="yt"></span><span class="t1">전기는</span><span class="t1">빠지직</span><span class="t2">송건웅</span>';
      m.insertBefore(d, m.firstChild);
    });
    tiles();
    var g = document.getElementById('ug');
    if (g) new MutationObserver(tiles).observe(g, { childList: true });
  }
  // 과목 칸 안의 강의 단추: 과목 열기보다 먼저 받는다
  addEventListener('click', function (e) {
    var j = e.target && e.target.closest && e.target.closest('.jlogo');
    if (j) {
      e.preventDefault(); e.stopImmediatePropagation();
      ext(CH); return;
    }
    var s = e.target && e.target.closest && e.target.closest('.lec');
    if (!s) return;
    e.preventDefault(); e.stopImmediatePropagation();
    go(+s.dataset.u);
  }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
