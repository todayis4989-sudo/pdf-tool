/* 소방 웹교재 앱: 교재 화면마다 맨 앞에 넣는 스크립트.
 * 1) 브라우저 음성(speechSynthesis)을 안드로이드 음성으로 바꾼다. 브라우저처럼 차례로 쌓아 읽고, 끝날 때마다 알린다.
 * 2) 화면이 꺼져도 화면 스크립트가 읽기를 멈추지 않게 '화면 보임' 상태를 유지한다.
 * 3) 왼쪽 아래에 앱 메뉴(가져오기·지우기) 단추를 둔다.
 * 주의: <script> 안에 그대로 들어가므로 닫는 script 태그 글자를 쓰지 않는다. */
(function () {
  'use strict';
  var N = window.BookTts;
  if (!N || window.__tts) return;

  try {
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: function () { return false; } });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: function () { return 'visible'; } });
  } catch (e) {}
  document.addEventListener('visibilitychange', function (e) { e.stopImmediatePropagation(); }, true);

  function fire(o, type, extra) {
    var ev = { type: type, target: o, utterance: o, charIndex: 0, elapsedTime: 0 };
    if (extra) for (var k in extra) ev[k] = extra[k];
    try { if (typeof o['on' + type] === 'function') o['on' + type](ev); } catch (e) { setTimeout(function () { throw e; }); }
    var L = (o.__l && o.__l[type]) || [];
    L.slice().forEach(function (f) { try { f.call(o, ev); } catch (e) { setTimeout(function () { throw e; }); } });
  }
  function on(o, n, f) { o.__l = o.__l || {}; (o.__l[n] = o.__l[n] || []).push(f); }
  function off(o, n, f) { var L = o.__l && o.__l[n]; if (L) { var i = L.indexOf(f); if (i >= 0) L.splice(i, 1); } }

  var VOICE = { name: '안드로이드 음성', lang: 'ko-KR', default: true, localService: true, voiceURI: 'android-tts' };
  function Utt(t) {
    this.text = t == null ? '' : String(t);
    this.lang = 'ko-KR'; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null;
    this.onstart = this.onend = this.onerror = this.onpause = this.onresume = this.onboundary = this.onmark = null;
  }
  Utt.prototype.addEventListener = function (n, f) { on(this, n, f); };
  Utt.prototype.removeEventListener = function (n, f) { off(this, n, f); };

  var uid = 0, gen = 0, Q = []; // Q: 아직 끝나지 않은 것(맨 앞이 지금 읽는 것)
  function send(it) { N.speak(it.id + '#' + gen, it.u.text, +it.u.rate || 1, +it.u.pitch || 1); }
  var synth = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    getVoices: function () { return [VOICE]; },
    speak: function (u) {
      if (!u) return;
      var it = { id: String(++uid), u: u };
      Q.push(it);
      synth.speaking = true; synth.pending = Q.length > 1;
      if (!synth.paused) send(it);
    },
    cancel: function () {
      var old = Q; Q = []; gen++;
      synth.speaking = synth.pending = synth.paused = false;
      N.stop();
      old.forEach(function (it, i) { fire(it.u, 'error', { error: i ? 'canceled' : 'interrupted' }); });
    },
    pause: function () {
      if (!Q.length || synth.paused) return;
      synth.paused = true; gen++; N.stop();
      fire(Q[0].u, 'pause');
    },
    resume: function () {
      if (!synth.paused) return;
      synth.paused = false;
      if (Q.length) fire(Q[0].u, 'resume');
      Q.forEach(send); // 멈춘 문장부터 다시
    },
    addEventListener: function (n, f) { on(synth, n, f); },
    removeEventListener: function (n, f) { off(synth, n, f); }
  };
  try { Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: function () { return synth; } }); } catch (e) { window.speechSynthesis = synth; }
  window.SpeechSynthesisUtterance = Utt;
  setTimeout(function () { fire(synth, 'voiceschanged'); }, 0);

  window.__tts = {
    // 앱이 알려 주는 진행: id 는 "번호#세대"
    ev: function (key, type) {
      var p = String(key).split('#');
      if (+p[1] !== gen) return; // 멈추기 전에 보낸 것
      var i = -1;
      for (var k = 0; k < Q.length; k++) if (Q[k].id === p[0]) { i = k; break; }
      if (i < 0) return;
      var it = Q[i];
      if (type === 'start') { fire(it.u, 'start'); return; }
      Q.splice(i, 1);
      synth.speaking = Q.length > 0; synth.pending = Q.length > 1;
      fire(it.u, type === 'error' ? 'error' : 'end', type === 'error' ? { error: 'synthesis-failed' } : null);
    },
    // 알림의 「멈춤」·전화 등으로 앱이 읽기를 끊었을 때
    stopped: function () { if (Q.length) synth.cancel(); }
  };

  /* ── 앱 첫 화면 단추·마지막 읽던 곳 기록·검색어 표시 ── */
  var LS = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  var SS = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } };
  function norm(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }
  // 화면 가운데 위쪽에 걸린 절을 마지막 읽던 곳으로 남긴다
  function saveLast() {
    if (!/^\/ch\/\d+$/.test(location.pathname)) return;
    var A = document.querySelectorAll('article.unit[id^="u"]'), y = innerHeight * 0.3, cur = null;
    for (var i = 0; i < A.length; i++) { var r = A[i].getBoundingClientRect(); if (r.top <= y) cur = A[i]; else break; }
    if (!cur && A.length) cur = A[0];
    if (!cur) return;
    var h = cur.querySelector('h2,h3'), n = cur.id.slice(1);
    LS('bk:last', JSON.stringify({ p: location.pathname, id: cur.id, y: Math.round(scrollY), t: n + ' ' + norm(h ? h.textContent : '').replace(/^[\d\s-]+/, ''), at: Date.now() }));
  }
  var st = 0;
  addEventListener('scroll', function () { clearTimeout(st); st = setTimeout(saveLast, 400); }, { passive: true });
  addEventListener('pagehide', saveLast);
  // 찾은 말 표시: 앱 첫 화면 검색 결과에서 왔을 때
  function marks(root, words) {
    var W = words.map(function (w) { return w.toLowerCase(); }).filter(Boolean), first = null;
    if (!W.length) return null;
    var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return n.parentNode.closest('script,style,.tts,mark.bkhl') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
    var nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
    nodes.forEach(function (n) {
      var t = n.nodeValue, lo = t.toLowerCase(), out = [], at = 0;
      for (;;) {
        var best = -1, bw = '';
        W.forEach(function (w) { var k = lo.indexOf(w, at); if (k >= 0 && (best < 0 || k < best)) { best = k; bw = w; } });
        if (best < 0) break;
        out.push(document.createTextNode(t.slice(at, best)));
        var m = document.createElement('mark'); m.className = 'bkhl'; m.textContent = t.substr(best, bw.length); out.push(m);
        if (!first) first = m;
        at = best + bw.length;
      }
      if (!out.length) return;
      out.push(document.createTextNode(t.slice(at)));
      var f = document.createDocumentFragment(); out.forEach(function (x) { f.appendChild(x); });
      n.parentNode.replaceChild(f, n);
    });
    return first;
  }
  addEventListener('DOMContentLoaded', function () {
    var a = document.createElement('a');
    a.href = '/start.html'; a.textContent = '⌂ 홈 · 검색';
    a.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483646;background:#f5a623;color:#000;padding:6px 10px;border-radius:16px;font:13px sans-serif;text-decoration:none;opacity:.88';
    document.body.appendChild(a);
    var css = document.createElement('style');
    css.textContent = 'mark.bkhl{background:#f5a623;color:#0b1220;border-radius:2px;padding:0 1px}';
    document.head.appendChild(css);
    setTimeout(function () {
      // 이어서 보기: 남겨 둔 화면 위치로
      var gy = SS('bk:goY');
      if (gy !== null) { SS('bk:goY', null); scrollTo(0, +gy || 0); }
      // 검색 결과에서 온 절: 그 절 안의 찾은 말 표시
      var hl = SS('bk:hl');
      if (hl !== null && location.hash) {
        SS('bk:hl', null);
        var art = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (art) {
          var m = marks(art, hl.split(' '));
          (m || art).scrollIntoView({ block: m ? 'center' : 'start' });
        }
      }
      // 카드 검색 결과에서 온 암기카드 화면: 목록의 찾기 칸에 넣어 거른다
      if (location.pathname === '/cards' && /^#fq=/.test(location.hash)) {
        var q = decodeURIComponent(location.hash.slice(4)), f = document.getElementById('f-q');
        if (f) {
          f.value = q;
          ['input', 'change', 'keyup', 'search'].forEach(function (t) { f.dispatchEvent(new Event(t, { bubbles: true })); });
          f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          f.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
        }
      }
    }, 150);
  });
})();
