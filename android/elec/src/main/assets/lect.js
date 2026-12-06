/* 전기기사 단답 앱: 유튜브 강의 단추.
 * 책 표지 QR 코드의 강의 주소(전과목 통합 · 과목별)를 첫 화면 과목 칸과 과목 화면에 단추로 둔다. 누르면 유튜브(앱)로 연다.
 * 주의: <script> 안에 그대로 들어가므로 닫는 script 태그 글자를 쓰지 않는다. */
(function () {
  'use strict';
  if (window.__lect) return;
  window.__lect = true;
  var L = {
    0: 'https://www.youtube.com/watch?v=_hp_eCmVJCU', // 전과목 통합 강의(책 1쪽)
    1: 'https://youtu.be/aw8fBq6DBcY',               // 회로이론(2쪽 QR → me-qr 안내 쪽의 영상 주소)
    2: 'https://www.youtube.com/watch?v=4thh17KV0Is&t=635s', // 전기자기학(13쪽 QR → 영상 주소)
    3: 'https://www.youtube.com/watch?v=82tbBhSQPKk', // 전기기기(24쪽)
    4: 'https://www.youtube.com/watch?v=lGflZ514QSc', // 전력공학(41쪽 QR → 영상 주소)
    5: 'https://www.youtube.com/watch?v=7Dii7xQKLJk&t=4s', // 전기설비기술기준(56쪽)
    6: 'https://www.youtube.com/watch?v=aJG4wNcJ9wk'  // 제어공학(77쪽)
  };
  // 채널 홈(유튜브가 알려 준 지은이 주소: @전기는빠지직)
  var CH = 'https://www.youtube.com/@%EC%A0%84%EA%B8%B0%EB%8A%94%EB%B9%A0%EC%A7%80%EC%A7%81';
  function go(n) {
    var u = L[n] || L[0];
    try { if (window.CardApp && CardApp.openUrl) { CardApp.openUrl(u); return; } } catch (e) {}
    location.href = u;
  }
  function cur() { var t = document.getElementById('vt'); var m = t && /^(\d)과목/.exec(t.textContent.trim()); return m ? +m[1] : 0; }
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
      '.mk .jlogo span{display:block;margin:0;text-align:center;white-space:nowrap;letter-spacing:0;color:inherit;background:none;font-size:inherit;line-height:1.15}' +
      '.jlogo{box-sizing:border-box;width:118px;height:106px;margin-left:auto;border:4px solid currentColor;border-radius:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;color:var(--fg);line-height:1.15;text-align:center;cursor:pointer}.jlogo:active{transform:scale(.97)}' +
      '.mk .jlogo .t1{font-size:21px;font-weight:800;letter-spacing:-.02em}.mk .jlogo .t2{font-size:11.5px;font-weight:700;color:var(--muted);margin-top:3px}' +
      '.mk .jlogo .yt{display:block;width:20px;height:14px;border-radius:4px;background:#d4291f;position:relative;margin-bottom:4px}' +
      '.mk .jlogo .yt::after{content:"";position:absolute;left:8px;top:3.5px;border-left:6px solid #fff;border-top:3.5px solid transparent;border-bottom:3.5px solid transparent}';
    document.head.appendChild(st);
    var hb = document.querySelector('#hmain .hb');
    if (hb && !document.getElementById('lech')) {
      var b = document.createElement('button');
      b.type = 'button'; b.id = 'lech'; b.className = 'btn lecb'; b.textContent = '▶ 전과목 통합 강의 (유튜브)';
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
      try { if (window.CardApp && CardApp.openUrl) { CardApp.openUrl(CH); return; } } catch (x) {}
      location.href = CH; return;
    }
    var s = e.target && e.target.closest && e.target.closest('.lec');
    if (!s) return;
    e.preventDefault(); e.stopImmediatePropagation();
    go(+s.dataset.u);
  }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
