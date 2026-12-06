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

  addEventListener('DOMContentLoaded', function () {
    var a = document.createElement('a');
    a.href = '/start.html'; a.textContent = '☰ 앱 메뉴';
    a.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483646;background:#f5a623;color:#000;padding:6px 10px;border-radius:16px;font:13px sans-serif;text-decoration:none;opacity:.85';
    document.body.appendChild(a);
  });
})();
