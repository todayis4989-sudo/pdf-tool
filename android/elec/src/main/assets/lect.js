/* 전기기사 단답 앱: 유튜브 강의 단추.
 * 책 표지 QR 코드의 강의 주소(전과목 통합 · 과목별)를 첫 화면 과목 칸과 과목 화면에 단추로 둔다. 누르면 유튜브(앱)로 연다.
 * 주의: <script> 안에 그대로 들어가므로 닫는 script 태그 글자를 쓰지 않는다. */
(function () {
  'use strict';
  if (window.__lect) return;
  window.__lect = true;
  var L = {
    0: 'https://www.youtube.com/watch?v=_hp_eCmVJCU', // 전과목 통합 강의(책 1쪽)
    1: 'https://qr.me-qr.com/JN9Y9NoD',              // 회로이론(2쪽)
    2: 'https://qr.me-qr.com/K3EJ62K1',              // 전기자기학(13쪽)
    3: 'https://www.youtube.com/watch?v=82tbBhSQPKk', // 전기기기(24쪽)
    4: 'https://qr.me-qr.com/kTgJWEAn',              // 전력공학(41쪽)
    5: 'https://www.youtube.com/watch?v=7Dii7xQKLJk&t=4s', // 전기설비기술기준(56쪽)
    6: 'https://www.youtube.com/watch?v=aJG4wNcJ9wk'  // 제어공학(77쪽)
  };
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
      '#lecv{color:#fff;background:#d4291f;border-color:#d4291f;font-weight:700;margin-left:6px}';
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
    tiles();
    var g = document.getElementById('ug');
    if (g) new MutationObserver(tiles).observe(g, { childList: true });
  }
  // 과목 칸 안의 강의 단추: 과목 열기보다 먼저 받는다
  addEventListener('click', function (e) {
    var s = e.target && e.target.closest && e.target.closest('.lec');
    if (!s) return;
    e.preventDefault(); e.stopImmediatePropagation();
    go(+s.dataset.u);
  }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
