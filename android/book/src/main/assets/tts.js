/* 소방 웹교재 앱: 교재 화면마다 맨 앞에 넣는 스크립트.
 * 1) 브라우저 음성(speechSynthesis)을 안드로이드 음성으로 바꾼다. 브라우저처럼 차례로 쌓아 읽고, 끝날 때마다 알린다.
 * 2) 화면이 꺼져도 화면 스크립트가 읽기를 멈추지 않게 '화면 보임' 상태를 유지한다.
 * 3) 맨 위 고정줄에 검색·Claude 질문 칸을, 오른쪽 아래에 「여기서부터 듣기」 동그라미를 둔다.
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
  // SSML(<speak>…<break/>) 은 글로 바꿔 보낸다
  function plainT(t) { t = String(t); return /^\s*<speak>/.test(t) ? t.replace(/<break[^>]*>/g, ', ').replace(/<[^>]+>/g, '') : t; }
  function send(it) { N.speak(it.id + '#' + gen, plainT(it.u.text), +it.u.rate || 1, +it.u.pitch || 1); }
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
    var cur = curArt();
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
  // 지금 화면 위쪽에 걸린 절
  function curArt() {
    var A = document.querySelectorAll('article.unit[id^="u"]'), y = innerHeight * 0.3, cur = null;
    for (var i = 0; i < A.length; i++) { var r = A[i].getBoundingClientRect(); if (r.top <= y) cur = A[i]; else break; }
    return cur || A[0] || null;
  }
  // 맨 위 고정줄에 넣는 줄: ⌂ · 입력칸 · 찾기 · Claude
  function topRow() {
    var bar = document.querySelector('.topbar');
    var row = document.createElement('div');
    row.className = 'bkrow';
    row.innerHTML = '<a class="bkh" href="/start.html" title="홈">⌂</a><input class="bkq" type="search" enterkeyhint="search" autocomplete="off" placeholder="검색 · Claude 질문"><button type="button" class="bkf">찾기</button><button type="button" class="bkc">Claude</button>';
    var inp = row.querySelector('.bkq');
    function go(kind) {
      var q = norm(inp.value);
      if (!q) { inp.focus(); return; }
      inp.blur();
      var a = kind === 'ask' ? curArt() : null;
      location.href = '/start.html#' + kind + '=' + encodeURIComponent(q) + (a ? '&cur=' + encodeURIComponent(a.id) : '');
    }
    row.querySelector('.bkf').onclick = function () { go('q'); };
    row.querySelector('.bkc').onclick = function () { go('ask'); };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go('q'); } });
    if (bar) {
      bar.style.flexWrap = 'wrap';
      bar.appendChild(row);
    } else {
      row.classList.add('bkfix');
      document.body.appendChild(row);
      document.body.style.paddingTop = '48px';
    }
  }
  // 여기서부터 듣기: 화면에 걸린 절부터 이어 듣기(사이트의 「여기부터 이어 듣기」 단추를 대신 누름)
  var playing = null;
  function listenBtn() {
    if (!document.querySelector('.tts-chain,.tts-play')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'bkplay'; b.title = '여기서부터 듣기';
    b.textContent = '▶';
    b.onclick = function () {
      if (synth.speaking) {
        var st = playing && playing.querySelector('.tts-stop');
        if (st) st.click(); else synth.cancel();
        playing = null;
      } else {
        var a = curArt(), k = a && (a.querySelector('.tts-chain') || a.querySelector('.tts-play'));
        if (k) { playing = a; k.click(); }
      }
      setTimeout(paint, 300);
    };
    function paint() { var on = synth.speaking; b.textContent = on ? '■' : '▶'; b.classList.toggle('on', on); }
    setInterval(paint, 700);
    document.body.appendChild(b);
  }
  addEventListener('DOMContentLoaded', function () {
    var css = document.createElement('style');
    css.textContent = 'mark.bkhl{background:#f5a623;color:#0b1220;border-radius:2px;padding:0 1px}'
      + '.bkrow{flex:1 0 100%;display:flex;gap:5px;align-items:center;padding:6px 0 2px;box-sizing:border-box;font:14px sans-serif}'
      + '.bkrow.bkfix{position:fixed;top:0;left:0;right:0;z-index:2147483645;background:#0b1220;padding:6px 8px;border-bottom:1px solid #2a3a5a}'
      + '.bkrow .bkq{flex:1;min-width:0;padding:7px 10px;border-radius:10px;border:1px solid #3a4f7a;background:#111a2e;color:#e6edf7;font:inherit}'
      + '.bkrow button,.bkrow .bkh{flex:none;padding:7px 10px;border-radius:10px;border:1px solid #3a4f7a;background:#1b2a4a;color:#e6edf7;font:inherit;font-weight:700;text-decoration:none;line-height:1.2}'
      + '.bkrow .bkf{background:#8ab4f8;color:#0b1220;border-color:#8ab4f8}.bkrow .bkc{background:#f5a623;color:#0b1220;border-color:#f5a623}'
      + '.bkplay{position:fixed;right:14px;bottom:18px;z-index:2147483646;width:56px;height:56px;border-radius:50%;border:none;background:#8ab4f8;color:#0b1220;font:22px sans-serif;box-shadow:0 3px 10px rgba(0,0,0,.5);opacity:.92}'
      + '.bkplay.on{background:#f5a623}';
    document.head.appendChild(css);
    if (location.pathname.indexOf('/bk/') === 0) return; // 앱이 만든 카드 화면은 자체 검색·듣기가 있음
    topRow();
    listenBtn();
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
