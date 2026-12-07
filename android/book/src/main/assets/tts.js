/* 소방 웹교재 앱: 교재 화면마다 맨 앞에 넣는 스크립트.
 * 1) 브라우저 음성(speechSynthesis)을 안드로이드 음성으로 바꾼다. 브라우저처럼 차례로 쌓아 읽고, 끝날 때마다 알린다.
 * 2) 화면이 꺼져도 화면 스크립트가 읽기를 멈추지 않게 '화면 보임' 상태를 유지한다.
 * 3) 맨 위 고정줄에 검색·Claude 질문 칸, 교재 본문에 대본 문단별 ▶(그 문단부터 듣기)를 둔다.
 * 4) 사이트 암기카드 화면(/cards)은 앱 카드 화면(하권 단답카드 틀, /bk/cards.html)으로 보낸다.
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
  // <break time="300ms"/> 는 앱이 진짜 쉼을 넣도록 \u0001300\u0001 로 바꾼다(쉼표로 바꾸면 및 뒤에서 음이 내려가 어색함 — 읽기규칙)
  function plainT(t) { t = String(t); return /^\s*<speak>/.test(t) ? t.replace(/<break[^>]*?time=["']?(\d+)\s*ms["']?[^>]*>/g, '\u0001$1\u0001').replace(/<break[^>]*>/g, '\u0001300\u0001').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : t; }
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
    row.innerHTML = '<a class="bkh" href="/start.html" title="홈">⌂</a><input class="bkq" size="1" type="search" enterkeyhint="search" autocomplete="off" placeholder="검색 · Claude 질문"><button type="button" class="bkf">찾기</button><button type="button" class="bkc">Claude</button>';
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
    inp.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); row.querySelector('.bkf').click(); } });
    if (bar) {
      bar.style.flexWrap = 'wrap';
      bar.appendChild(row);
    } else {
      row.classList.add('bkfix');
      document.body.appendChild(row);
      document.body.style.paddingTop = '48px';
    }
  }
  /* ── 대본 문단부터 듣기 ──
   * 절마다 「낭독 대본」(ol.script)의 문단을 본문 줄과 짝지어, 본문에서 그 문단이 시작되는 자리와 대본 문단 앞에 ▶번호 동그라미를 둔다.
   * 누르면 그 문단부터 끝까지 읽고, 다음 절로 이어 간다. 짝짓기: 두 글에 함께 든 글자 2개 묶음 + 첫째·둘째 ↔ ①·② */
  var ORD = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째', '일곱째', '여덟째', '아홉째', '열째'], CIR = '①②③④⑤⑥⑦⑧⑨⑩';
  function grams(t) { t = String(t).replace(/[^가-힣a-zA-Z0-9]/g, '').toLowerCase(); var g = {}, n = 0; for (var i = 0; i + 1 < t.length; i++) { var k = t.substr(i, 2); if (!g[k]) { g[k] = 1; n++; } } return { g: g, n: n }; }
  function sim(a, b) { if (!a.n || !b.n) return 0; var c = 0; for (var k in b.g) if (a.g[k]) c++; return c / Math.sqrt(a.n * b.n) + (c / b.n) * 0.3; }
  // 본문 줄: 글이 직접 들어 있는 칸을 가장 가까운 블록(줄) 단위로 모은다. 표·「정의 | 내용」 같은 한 줄은 줄 전체를 한 칸으로 본다
  function blocksOf(art) {
    var out = [], seen = [], cs = function (e) { return getComputedStyle(e).display; };
    var tw = document.createTreeWalker(art, NodeFilter.SHOW_TEXT, null), n;
    while ((n = tw.nextNode())) {
      if (!n.nodeValue.trim()) continue;
      var e = n.parentNode;
      if (!e || e.closest('.tts,script,style,svg,button,.bkp,summary')) continue;
      while (e !== art && /^inline/.test(cs(e))) e = e.parentNode;
      if (e === art) continue;
      if (cs(e) === 'table-cell') e = e.parentNode;
      var pa = e.parentNode;
      if (pa && pa !== art && /flex|grid|table-row/.test(cs(pa)) && pa.children.length <= 4 && norm(pa.textContent).length < 400) e = pa;
      if (seen.indexOf(e) >= 0) continue;
      seen.push(e);
      var t = norm(e.textContent); if (t.length < 2) continue;
      out.push({ e: e, t: t, g: grams(t), c: CIR.indexOf(t.charAt(0)) });
    }
    // 안에 다른 줄을 품은 칸(바깥 상자)은 빼고 가장 안쪽 줄만
    return out.filter(function (b) { return !out.some(function (o) { return o !== b && b.e.contains(o.e); }); });
  }
  function align(P, B) {
    // 대본 문단 순서대로, 본문 줄도 앞에서 뒤로만 가게(되돌아가지 않게) 점수 합이 가장 큰 짝을 찾는다
    var n = P.length, m = B.length, S = [], D = [], F = [];
    for (var i = 0; i < n; i++) {
      S[i] = []; var oi = -1; for (var o = 0; o < ORD.length; o++) if (P[i].t.indexOf(ORD[o] + ',') === 0 || P[i].t.indexOf(ORD[o] + ' ') === 0) oi = o;
      for (var j = 0; j < m; j++) { var s = sim(P[i].g, B[j].g); if (oi >= 0 && B[j].c === oi) s += 2; S[i][j] = s; }
    }
    for (i = 0; i < n; i++) {
      D[i] = []; F[i] = []; var best = -1, bj = 0;
      for (j = 0; j < m; j++) {
        if (i) { if (D[i - 1][j] > best) { best = D[i - 1][j]; bj = j; } } else best = 0;
        D[i][j] = S[i][j] + best; F[i][j] = bj;
      }
    }
    var r = [], j2 = 0, bv = -1;
    for (j = 0; j < m; j++) if (D[n - 1][j] > bv) { bv = D[n - 1][j]; j2 = j; }
    for (i = n - 1; i >= 0; i--) { r[i] = S[i][j2] >= 0.12 ? j2 : -1; j2 = F[i][j2]; }
    return r;
  }
  var cur = null, pgen = 0, userY = 0;
  addEventListener('touchstart', function () { userY = Date.now(); }, { passive: true });
  function pill() {
    var p = document.getElementById('bkpill');
    if (!p) { p = document.createElement('button'); p.id = 'bkpill'; p.type = 'button'; p.onclick = stopScript; document.body.appendChild(p); }
    return p;
  }
  function stopScript() { pgen++; if (cur) { mark(null); cur = null; } synth.cancel(); var p = document.getElementById('bkpill'); if (p) p.hidden = true; }
  function mark(it) {
    document.querySelectorAll('.bknow').forEach(function (e) { e.classList.remove('bknow'); });
    if (!it) return;
    it.li.classList.add('bknow');
    var b = it.blk; if (b) { b.classList.add('bknow'); if (Date.now() - userY > 4000) { var r = b.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 40) b.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }
  }
  function playFrom(A, ai, k) {
    var a = A[ai]; if (!a) { stopScript(); return; }
    pgen++; var g = pgen; synth.cancel(); cur = a;
    var rs = a.art.querySelector('select.tts-rate,.tts-rate select,.tts-rate'), rate = rs && +rs.value > 0 ? +rs.value : 1;
    var p = pill(); p.hidden = false;
    for (var i = k; i < a.items.length; i++) (function (it, last) {
      var u = new Utt(it.text); u.lang = 'ko-KR'; u.rate = rate;
      u.onstart = function () { if (g !== pgen) return; mark(it); p.textContent = '■ 멈춤 · ' + a.no + ' 대본 ' + it.n + '/' + a.items.length; };
      u.onend = function () { if (g !== pgen || !last) return; playFrom(A, ai + 1, 0); };
      u.onerror = function () { if (g === pgen && cur) { mark(null); cur = null; p.hidden = true; } };
      synth.speak(u);
    })(a.items[i], i === a.items.length - 1);
  }
  function scriptButtons() {
    var arts = document.querySelectorAll('article.unit[id^="u"]'), A = [];
    arts.forEach(function (art) {
      var lis = art.querySelectorAll('ol.script li'); if (!lis.length) return;
      var P = [].map.call(lis, function (li) { var t = norm(li.textContent); return { li: li, t: t, g: grams(t) }; });
      var B = blocksOf(art), M = B.length ? align(P, B) : [];
      // 문단이 덮는 범위의 첫 줄로 당긴다: 앞 짝 뒤 ~ 지금 짝 앞에서, 이 문단 글에 거의 다 들어 있고 앞 문단보다 이 문단에 더 맞는 첫 줄
      var cont = function (a, b) { if (!b.n) return 0; var c = 0; for (var q in b.g) if (a.g[q]) c++; return c / b.n; };
      for (var k2 = 0; k2 < M.length; k2++) {
        if (M[k2] < 0) continue;
        var lo = -1; for (var z = k2 - 1; z >= 0; z--) if (M[z] >= 0) { lo = M[z]; break; }
        for (var j3 = lo + 1; j3 < M[k2]; j3++) {
          var me = cont(P[k2].g, B[j3].g), pv = k2 ? cont(P[k2 - 1].g, B[j3].g) : 0;
          if (me >= 0.6 && me > pv + 0.1) { M[k2] = j3; break; }
        }
      }
      var a = { art: art, no: art.id.slice(1), items: [] }, ai = A.length; A.push(a);
      // 한 본문 줄에 대본 문단 여럿이 짝지어지면 가장 잘 맞는 문단 번호만 그 줄에 붙인다
      var W = {}, WS = {}; M.forEach(function (j, k) { if (j < 0) return; var sc = sim(P[k].g, B[j].g) + (/^(첫째|둘째|셋째|넷째|다섯째|여섯째|일곱째|여덟째|아홉째|열째)[, ]/.test(P[k].t) && B[j].c >= 0 ? 2 : 0); if (!(j in W) || sc > WS[j]) { W[j] = k; WS[j] = sc; } });
      P.forEach(function (x, k) {
        var it = { li: x.li, text: x.li.textContent, n: k + 1, blk: M[k] >= 0 ? B[M[k]].e : null }; a.items.push(it);
        var mk = function () { var b = document.createElement('button'); b.type = 'button'; b.className = 'bkp'; b.title = '대본 ' + (k + 1) + '부터 듣기'; b.innerHTML = '▶<small>' + (k + 1) + '</small>'; b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); if (cur && it.li.classList.contains('bknow')) stopScript(); else playFrom(A, ai, k); }; return b; };
        x.li.insertBefore(mk(), x.li.firstChild);
        if (it.blk && W[M[k]] === k) { var host = it.blk.tagName === 'TR' ? (it.blk.cells[0] || it.blk) : it.blk; host.insertBefore(mk(), host.firstChild); }
      });
    });
  }
  /* ── 사이트 암기카드 화면(/cards)은 하권 단답카드 틀로 만든 앱 카드 화면(/bk/cards.html)으로 보낸다 ── */
  if (location.pathname === '/cards') {
    var hh = location.hash, pq = SS('bk:pq'), to = '';
    if (/^#fq=/.test(hh)) to = '#q=' + hh.slice(4); else if (pq) to = '#q=' + encodeURIComponent(pq);
    SS('bk:pq', null);
    location.replace('/bk/cards.html' + to);
    return;
  }
  // 카드에서 「교재 ○-○ ↗」로 왔을 때: 그 절의 제목이 위 막대에 가리지 않고 맨 위에 보이게 맞추고, 잠깐 테를 둘러 어디인지 보이게
  if (/^\/ch\//.test(location.pathname) && /^#u\d/.test(location.hash)) (function () {
    var id = decodeURIComponent(location.hash.slice(1)), mv = false, box = null, n = 0;
    ['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(function (ev) { addEventListener(ev, function () { mv = true; }, { passive: true, once: true }); });
    try { history.scrollRestoration = 'manual'; } catch (e) {}
    function pinned(e) { for (; e && e !== document.body; e = e.parentElement) { var p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true; } return false; }
    function hdr() { var w = innerWidth / 2, b = 0; for (var y = 1; y < innerHeight * 0.45; y += 4) { var e = document.elementFromPoint(w, y); if (e && pinned(e)) b = y; else if (b) break; } return b; }
    function target() {
      var el = document.getElementById(id); if (!el) return null;
      var t = el, top = el.getBoundingClientRect().top;
      while (t.parentElement && t.parentElement !== document.body && top - t.parentElement.getBoundingClientRect().top < 90 && !pinned(t.parentElement)) t = t.parentElement;
      return t;
    }
    function go() {
      if (mv) return; var t = target(); if (!t) return;
      scrollTo(0, Math.max(0, t.getBoundingClientRect().top + scrollY - 2));
      var h = hdr(); if (h) scrollTo(0, Math.max(0, t.getBoundingClientRect().top + scrollY - h - 8));
      if (!box) { box = t; var o = t.style.outline, f = t.style.outlineOffset; t.style.transition = 'outline-color .6s'; t.style.outline = '3px solid #5b8def'; t.style.outlineOffset = '4px';
        setTimeout(function () { t.style.outline = o; t.style.outlineOffset = f; }, 1800); }
    }
    [0, 200, 600, 1200].forEach(function (ms) { setTimeout(function () { if (document.readyState !== 'loading') go(); else addEventListener('DOMContentLoaded', go, { once: true }); }, ms); });
    addEventListener('load', function () { setTimeout(go, 50); }, { once: true });
  })();

  // 식 상자의 기호 설명을 「, 」 마다 항목(span.bkfi)으로 나눈다. 분수 같은 요소는 그 항목 안에 그대로 둔다
  // 본문 줄바꿈: 짧은 식(「힘 = 질량 × 가속도(F = ma)」)·쪽 번호(「(2-11)」)·숫자와 단위(「10 m」)는 한 덩어리로 묶어 중간에서 끊지 않는다.
  // 글자는 바꾸지 않고(검색·듣기에 영향 없음) 줄바꿈 금지 상자(span.bknw)로만 감싼다. 화면보다 넓은 덩어리는 다시 푼다.
  var WRE = /[^\s]+(?: (?:=|×|÷|\+|−|-|≒|≈|→|≤|≥|<|>|∝) [^\s]+)+|\d[\d.,]* (?:[A-Za-zμΩ℃°%㎡㎥][A-Za-z0-9²³·/μΩ℃°%㎡㎥]{0,5})(?![A-Za-z가-힣])|[^\s]*\d+-\d+[^\s]*|\d+(?:\.\d+)?(?: : \d+(?:\.\d+)?)+/g, WMAX = 22;
  function nwSpan(t) { var c = document.createElement('span'); c.className = 'bknw'; c.textContent = t; return c; }
  function bkWrapEl(el) {
    Array.prototype.slice.call(el.childNodes).forEach(function (n) {
      if (n.nodeType === 1) { if (/^(SPAN|B|I|EM|STRONG|SMALL|A|MARK)$/.test(n.tagName) && !n.matches('.bknw,.frac,.fr,.sr,.m,.bkp,.tts')) bkWrapEl(n); return; }
      if (n.nodeType !== 3) return;
      var v = n.nodeValue, m, last = 0, any = false, f = document.createDocumentFragment();
      WRE.lastIndex = 0;
      while ((m = WRE.exec(v))) {
        var t = m[0], parts = /[가-힣]/.test(t) && /→/.test(t) ? t.split(/ (?=→ )/) : t.length <= WMAX ? [t] : t.split(/ (?=(?:=|→|≒|≈) )/);
        f.appendChild(document.createTextNode(v.slice(last, m.index)));
        parts.forEach(function (x, j) { if (j) f.appendChild(document.createTextNode(' ')); f.appendChild(x.length <= WMAX && !(/[가-힣]/.test(x) && !/[=×÷+−≒≈≤≥<>∝]|\d-\d/.test(x)) ? nwSpan(x) : document.createTextNode(x)); });
        last = m.index + t.length; any = true;
      }
      if (!any) return;
      f.appendChild(document.createTextNode(v.slice(last))); n.parentNode.replaceChild(f, n);
    });
    // 분수·루트는 앞의 「X =」·「A ×」·「(」, 뒤의 「)²」·「.」와 한 덩어리로
    Array.prototype.slice.call(el.children).forEach(function (e) {
      if (!e.matches('.frac,.fr,.sr')) return;
      var pv = e.previousSibling, nx = e.nextSibling, pre = null, post = null, mm;
      if (pv && pv.nodeType === 3 && (mm = /(?:(?<=^|\s)[^\s가-힣]+ )?(?:[=×÷+−≒≈→∝<>≤≥] ?|[(\[] ?)$|(?<=^|\s)[^\s가-힣]+$/.exec(pv.nodeValue)) && mm[0].trim()) { pre = document.createTextNode(mm[0]); pv.nodeValue = pv.nodeValue.slice(0, mm.index); }
      if (nx && nx.nodeType === 3 && (mm = /^[)\]]*[²³⁴⁵⁻¹⁰\/0-9.,]*/.exec(nx.nodeValue)) && mm[0]) { post = document.createTextNode(mm[0]); nx.nodeValue = nx.nodeValue.slice(mm[0].length); }
      if (!pre && !post) return;
      var box = document.createElement('span'); box.className = 'bknw'; e.parentNode.replaceChild(box, e);
      if (pre) box.appendChild(pre); box.appendChild(e); if (post) box.appendChild(post);
    });
  }
  // 공백 하나 사이로 붙은 두 묶음: 뒤가 「)」로 시작하거나 앞이 「(」·연산 기호로 끝나면 합친다(「→ ( 분수 )² = …」)
  function bkJoin(el) {
    for (var c = el.firstElementChild; c;) {
      var nx = c.nextSibling, ne = nx && nx.nodeType === 3 && !nx.nodeValue.trim() ? nx.nextSibling : null;
      if (c.matches('.bknw') && ne && ne.nodeType === 1 && ne.matches('.bknw,.frac,.fr,.sr') && (/^\s*[)\]]/.test(ne.textContent) || /[(\[=×÷+−≒≈→∝<>≤≥]\s*$/.test(c.textContent))) {
        c.appendChild(nx); if (ne.matches('.bknw')) { while (ne.firstChild) c.appendChild(ne.firstChild); ne.parentNode.removeChild(ne); } else c.appendChild(ne); continue;
      }
      c = c.nextElementSibling;
    }
  }
  function bkFit() {
    document.querySelectorAll('.bknw').forEach(function (s) {
      var c = s.parentNode && s.parentNode.closest('li,p,td,th,dd,div'); var w = c ? c.clientWidth : 0;
      if (w && s.scrollWidth > w * 0.9) { while (s.firstChild) s.parentNode.insertBefore(s.firstChild, s); s.parentNode.removeChild(s); }
    });
  }
  function bkWrap() {
    document.querySelectorAll('li,p,td,th,dd,figcaption').forEach(function (el) {
      if (el.closest('.fx,svg,pre,code,.tts,.bkrow,nav,script,style')) return;
      bkWrapEl(el); bkJoin(el); el.querySelectorAll('span').forEach(function (x) { if (x.querySelector('.bknw')) bkJoin(x); });
    });
    bkFit(); setTimeout(bkFit, 400);
    var rt; addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(bkFit, 150); });
  }
  function fxItems() {
    document.querySelectorAll('.fx small').forEach(function (sm) {
      if (sm.dataset.bkfi) return; sm.dataset.bkfi = '1';
      var kids = Array.prototype.slice.call(sm.childNodes), cur = null, out = [];
      var open = function () { cur = document.createElement('span'); cur.className = 'bkfi'; out.push(cur); };
      open();
      kids.forEach(function (n) {
        if (n.nodeType !== 3) { cur.appendChild(n); return; }
        var parts = n.nodeValue.split(/(,\s+)/);
        parts.forEach(function (p, i) {
          if (!p) return;
          if (i % 2) { cur.appendChild(document.createTextNode(p.replace(/\s+$/, ''))); out.push(document.createTextNode(' ')); open(); }
          else cur.appendChild(document.createTextNode(p));
        });
      });
      // 「m, n: 뜻」·「[A], [B]: 뜻」처럼 콜론이 없는 조각은 다음 항목(기호 묶음)에 붙인다. 끝에 남으면 앞 항목에
      //  항목 머리: 콜론이 있거나 「기호 빈칸 뜻」(V 방호구역의 체적)으로 시작 → 새 항목
      //  한글 없는 짧은 기호 조각([A], m) → 다음 항목 앞에 / 그 밖(뜻을 이어 쓴 조각) → 앞 항목 뒤에
      var its = out.filter(function (x) { return x.nodeType === 1 && x.childNodes.length; });
      var head = function (t) { t = t.trim(); return /[:：]/.test(t) || /^[^\s가-힣,]{1,8}\s+\S/.test(t); };
      var sym = function (t) { t = t.trim().replace(/,$/, ''); return !/[가-힣]/.test(t) && t.length <= 8; };
      var moveAll = function (from, to, front) {
        if (front) { to.insertBefore(document.createTextNode(' '), to.firstChild); while (from.lastChild) to.insertBefore(from.lastChild, to.firstChild); }
        else { to.appendChild(document.createTextNode(' ')); while (from.firstChild) to.appendChild(from.firstChild); }
      };
      for (var i = 0; i < its.length; i++) {         // 기호 조각은 뒤로(뒤에서부터 보지 않아도 차례로 밀려 감)
        var t = its[i].textContent;
        if (i < its.length - 1 && sym(t) && !/[:：]/.test(t)) moveAll(its[i], its[i + 1], true);
      }
      its = its.filter(function (x) { return x.childNodes.length; });
      for (var j = its.length - 1; j > 0; j--) {     // 머리가 아닌 조각은 앞 항목에
        if (!head(its[j].textContent)) moveAll(its[j], its[j - 1], false);
      }
      sm.textContent = '';
      its.filter(function (x) { return x.childNodes.length; }).forEach(function (x, k) { if (k) sm.appendChild(document.createTextNode(' ')); sm.appendChild(x); });
    });
  }

  addEventListener('DOMContentLoaded', function () {
    var css = document.createElement('style');
    css.textContent = 'mark.bkhl{background:#f5a623;color:#0b1220;border-radius:2px;padding:0 1px}'
      + '.bkrow{flex:1 0 100%;width:100%;max-width:100%;min-width:0;overflow:hidden;display:flex;gap:4px;align-items:center;padding:6px 0 2px;box-sizing:border-box;font:13px sans-serif}'
      + '.bkrow.bkfix{position:fixed;top:0;left:0;right:0;z-index:2147483645;background:#0b1220;padding:6px 8px;border-bottom:1px solid #2a3a5a}'
      + '.bkrow .bkq{flex:1 1 0;width:0;min-width:0;padding:7px 8px;border-radius:10px;border:1px solid #3a4f7a;background:#111a2e;color:#e6edf7;font:inherit}'
      + '.bkrow button,.bkrow .bkh{flex:none;padding:7px 8px;border-radius:10px;border:1px solid #3a4f7a;background:#1b2a4a;color:#e6edf7;font:inherit;font-weight:700;text-decoration:none;line-height:1.2}'
      + '.bkrow .bkf{background:#8ab4f8;color:#0b1220;border-color:#8ab4f8}.bkrow .bkc{background:#f5a623;color:#0b1220;border-color:#f5a623}'
      + '.bkp{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;width:28px;height:28px;margin:0 6px 2px 0;padding:0;border-radius:50%;border:1.5px solid #8ab4f8;background:#16233d;color:#8ab4f8;font:11px/1 sans-serif;cursor:pointer;flex:none}'
      + '.bkp small{font-size:9px;margin-left:1px}.bknow{outline:2px solid #f5a623;outline-offset:3px;border-radius:4px}'
      + '#bkpill{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:2147483646;padding:9px 16px;border-radius:20px;border:none;background:#f5a623;color:#0b1220;font:bold 14px sans-serif;box-shadow:0 3px 10px rgba(0,0,0,.5)}#bkpill[hidden]{display:none}'
    // 식 상자(.fx): 좁은 화면에서 기호 설명(small)은 식 아래 줄에서 시작하고, 「기호: 뜻」 한 항목은 중간에서 끊지 않는다
    css.textContent += '.fx small .bkfi{display:inline-block;max-width:100%;white-space:normal;vertical-align:top}'
      + '@media (max-width:600px){.fx small{display:block;margin:.3em 0 0!important}}'
      + '.bknw{display:inline-block;max-width:100%;white-space:nowrap;vertical-align:baseline;text-indent:0}';
    document.head.appendChild(css);
    fxItems();
    if (location.pathname.indexOf('/bk/') === 0) return; // 앱이 만든 카드 화면은 자체 검색·듣기가 있음
    bkWrap();
    topRow();
    if (/^\/ch\/\d+$/.test(location.pathname)) scriptButtons();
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
    }, 150);
  });
})();
