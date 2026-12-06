/* 전기기사 단답 앱: 잠금 화면(비밀번호 파일) 맨 앞에 넣는 스크립트.
 * 카드 파일의 잠금 스크립트는 그대로 쓰고, 푼 화면을 document.write 로 덮어쓰는 대신 앱에 넘긴다.
 * 앱은 그 화면에 읽기 연결 스크립트를 넣어 다시 연다(그래야 화면이 꺼져도 앱 음성으로 계속 읽는다).
 * 한 번 맞춘 비밀번호 열쇠는 이 휴대폰에 기억해 다음부터 바로 연다.
 * 주의: <script> 안에 그대로 들어가므로 닫는 script 태그 글자를 쓰지 않는다. */
(function () {
  'use strict';
  var A = window.CardApp;
  if (!A || window.__unlock) return;
  window.__unlock = true;
  var P = Storage.prototype, get = P.getItem, set = P.setItem;
  var isKey = function (n) { return /_key$/.test(String(n)); };
  P.getItem = function (n) {
    var v = get.call(this, n);
    if (v == null && this === window.sessionStorage && isKey(n)) {
      try { var k = A.savedKey(); if (k) return k; } catch (e) {}
    }
    return v;
  };
  P.setItem = function (n, v) {
    if (this === window.sessionStorage && isKey(n) && /^[0-9a-f]{64}$/.test(String(v))) { try { A.saveKey(String(v)); } catch (e) {} }
    return set.call(this, n, v);
  };
  var write = document.write, open = document.open, close = document.close;
  document.open = function () { return arguments.length > 2 ? open.apply(document, arguments) : document; };
  document.close = function () {};
  document.write = function (h) {
    var t = Array.prototype.join.call(arguments, '');
    if (t.length > 1000) { A.unlocked(t); return; }
    return write.apply(document, arguments);
  };
})();
