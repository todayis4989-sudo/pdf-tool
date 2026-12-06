/* 소방 웹교재 앱: 교재 화면마다 맨 앞에 넣는 스크립트.
 * 1) 브라우저 음성(speechSynthesis)을 안드로이드 음성으로 바꾼다. 브라우저처럼 차례로 쌓아 읽고, 끝날 때마다 알린다.
 * 2) 화면이 꺼져도 화면 스크립트가 읽기를 멈추지 않게 '화면 보임' 상태를 유지한다.
 * 3) 맨 위 고정줄에 검색·Claude 질문 칸, 교재 본문에 대본 문단별 ▶(그 문단부터 듣기)를 둔다.
 * 4) 암기카드 연습하기: 눌러서 뒤집기·접기, 검색한 카드만 연습, ◀ 이전·다음 ▶, 🔊 질문·답 읽기, 연속 듣기, 외움 체크.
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
    row.querySelector('.bkf').onclick = function () { if (window.__bkCardsFind && norm(inp.value)) { inp.blur(); window.__bkCardsFind(norm(inp.value)); return; } go('q'); };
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
  /* ── 암기카드 연습하기(/cards): 사이트 틀은 그대로 두고 기능만 더한다 ──
   * 1) 카드를 누르면 앞면 → 뒷면, 뒷면에서 누르면 답 접기·펼치기
   * 2) 연습하기 안 검색: 그 말이 든 카드만 연습(맞지 않는 카드는 사이트 「건너뛰기」로 넘김)
   * 3) ◀ 이전 카드: 지나간 카드를 다시 보기(다 보면 「지금 카드로」)
   * 4) 목록 찾기 칸·맨 위 검색줄과 연습하기 검색을 함께 쓴다 */
  function cardsPrac() {
    var V = document.getElementById('v-prac'), S = document.getElementById('stage');
    if (!V || !S) return;
    var KQ = 'bk:pq', pq = norm(SS(KQ) || ''), B = null, mine = false, prev = -1, hist = [], frag = null;
    var mo = null, quiet = function () { if (mo) mo.takeRecords(); mine = false; };
    var cur = { key: '', snap: '', i: -1 }, run = { seen: {}, n: 0 }, front = [];
    var ns = function (t) { return String(t || '').replace(/\s+/g, '').toLowerCase(); };
    function btn(re) { var L = S.querySelectorAll('button'); for (var i = 0; i < L.length; i++) if (L[i].offsetParent && re.test(norm(L[i].textContent))) return L[i]; return null; }
    var isFront = function () { return !!btn(/^뒷면/); }, isBack = function () { return !!btn(/^암기함|^외웠/); };
    // 사이트 카드 자료(질문·답 글)를 읽어 검색에 쓴다
    (function load() {
      var s = document.createElement('script'); s.src = '/bk/cards-data.js';
      s.onload = function () {
        var x = new XMLHttpRequest(); x.open('GET', '/cards');
        x.onload = function () { try { B = window.BKconv(x.responseText); if (!B || !B.D || !B.D.length) B = null; } catch (e) { B = null; } count(); if (pq) check(); };
        x.send();
      };
      document.head.appendChild(s);
    })();
    // 지금 화면의 카드가 자료의 몇 번째인지
    function which() {
      if (!B) return -1;
      var t = ns(S.textContent), m = /(\d{1,2}-\d{1,3})/.exec(S.textContent), best = -1, bl = 0;
      for (var pass = 0; pass < 2 && best < 0; pass++)
        for (var i = 0; i < B.D.length; i++) {
          if (pass === 0 && (!m || B.D[i][0] !== m[1])) continue;
          var q = ns(B.SAY[i][0]);
          if (q.length > bl && t.indexOf(q) >= 0) { best = i; bl = q.length; }
        }
      return best;
    }
    function hit(i, text) {
      var W = pq.toLowerCase().split(' ').map(ns).filter(Boolean);
      var h = i >= 0 ? ns(B.D[i][0] + B.D[i][1] + B.SAY[i][0] + B.SAY[i][1]) : ns(text);
      return W.every(function (w) { return h.indexOf(w) >= 0; });
    }
    // 검색 줄·이전 단추
    var bar = document.createElement('div'); bar.className = 'bkpbar';
    bar.innerHTML = '<span class="bkpn"></span><button type="button" class="bkauto">▶ 연속 듣기</button>';
    S.parentNode.insertBefore(bar, S);
    var sb = document.createElement('div'); sb.className = 'bkps';
    sb.innerHTML = '<input type="search" class="bkpq" enterkeyhint="search" autocomplete="off" placeholder="카드 검색 (예: 연소범위)"><button type="button" class="bkpgo">거르기</button><button type="button" class="bkpclr">모두</button>';
    var tools = V.querySelector('.tools') || V;
    tools.appendChild(sb);
    var qi = sb.querySelector('.bkpq'); qi.value = pq;
    function setQ(q) {
      pq = norm(q); qi.value = pq; SS(KQ, pq || null);
      var f = document.getElementById('f-q'); if (f && pq && !f.value) f.value = pq;
      run = { seen: {}, n: 0 }; count();
      if (prev >= 0) back();
      check();
    }
    sb.querySelector('.bkpgo').onclick = function () { qi.blur(); setQ(qi.value); };
    sb.querySelector('.bkpclr').onclick = function () { setQ(''); };
    qi.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); qi.blur(); setQ(qi.value); } });
    qi.addEventListener('search', function () { if (!qi.value) setQ(''); });
    function count(msg) {
      var n = bar.querySelector('.bkpn'), t = '';
      if (pq) {
        t = '검색 「' + pq + '」';
        if (B) {
          var mem = B.loadMem ? B.loadMem() : {}, a = 0, d = 0;
          for (var i = 0; i < B.D.length; i++) if (hit(i)) { a++; if (mem[B.R[i]]) d++; }
          t += ' ' + a + '장 · 남은 ' + (a - d) + '장';
        }
      }
      if (msg) t = msg;
      n.textContent = t; n.classList.toggle('bkwarn', !!msg);
    }
    // 앞면이 맞지 않는 카드면 건너뛰기
    function check() {
      if (prev >= 0 || !pq || run.done || !V.offsetParent || !isFront()) { S.style.visibility = ''; return; }
      var i = which(), key = i >= 0 ? 'i' + i : ns(S.textContent);
      if (hit(i, S.textContent)) { run = { seen: {}, n: 0 }; S.style.visibility = ''; count(); return; }
      if (run.seen[key] || run.n > 3000) {
        S.style.visibility = ''; run = { seen: {}, n: 0, done: true };
        count('「' + pq + '」 카드가 지금 고른 범위에 더 없습니다 (단계·장·답안 칸 확인, 또는 「모두」)');
        return;
      }
      run.seen[key] = 1; run.n++;
      var sk = btn(/^건너뛰기/);
      if (!sk) { S.style.visibility = ''; return; }
      S.style.visibility = 'hidden';
      sk.click();
      setTimeout(check, 30); // 사이트가 늦게 그릴 때
    }
    // 뒷면에서 답 부분 찾기: 앞면에 보이던 글이 아닌 덩어리(단추 줄은 빼고)
    function frontTexts() {
      var o = {}, L = S.querySelectorAll('*');
      for (var i = 0; i < L.length; i++) if (L[i].offsetParent || L[i] === S) { var t = norm(L[i].textContent); if (t) o[t] = 1; }
      return o;
    }
    function markAns(F) {
      var hasF = function (e) { if (F[norm(e.textContent)]) return true; var L = e.querySelectorAll('*'); for (var i = 0; i < L.length; i++) if (F[norm(L[i].textContent)]) return true; return false; };
      (function walk(p) {
        for (var c = p.firstElementChild; c; c = c.nextElementSibling) {
          if (/^(BUTTON|SCRIPT|STYLE)$/.test(c.tagName) || c.classList.contains('bkhint')) continue;
          if (c.querySelector('button') || hasF(c)) { walk(c); continue; }
          if (c.querySelector('a') && !norm(c.textContent.replace(/교재|↗|[\d-]/g, '')).length) continue;
          if (norm(c.textContent) || c.querySelector('img,svg,canvas,table')) c.classList.add('bkans');
        }
      })(S);
      var a = S.querySelector('.bkans');
      if (a && !S.querySelector('.bkhint')) { var h = document.createElement('div'); h.className = 'bkhint'; h.textContent = '▼ 눌러서 답 보기'; a.parentNode.insertBefore(h, a); }
    }
    function fold(on) { S.classList.toggle('bkfold', on); }
    // 사이트 단추(뒷면 보기·건너뛰기·암기함·아직)는 숨기고, 그 자리에 ◀ 이전 카드 · 다음 카드 ▶,
    // 답 아래 오른쪽에 🔊 질문 · 🔊 답 · 외움 체크
    var SITE = /^(뒷면|건너뛰기|암기함|외웠|아직)/;
    function el(tag, cls, html) { var e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; return e; }
    function decorate(isPrev) {
      var old = S.querySelectorAll('.bktool,.bknav'); for (var i = 0; i < old.length; i++) old[i].remove();
      var L = S.querySelectorAll('button'), first = null;
      for (var j = 0; j < L.length; j++) if (SITE.test(norm(L[j].textContent))) { L[j].classList.add('bkhid'); if (!first && L[j].offsetParent) first = L[j]; }
      if (!first) for (j = 0; j < L.length; j++) if (L[j].classList.contains('bkhid')) { first = L[j]; break; }
      var box = first ? first.parentNode : S, back = !!S.querySelector('.bkans');
      var tool = el('div', 'bktool', '<button type="button" class="bksay" data-w="q">🔊 질문</button>' + (back ? '<button type="button" class="bksay" data-w="a">🔊 답</button>' : '') + (back && !isPrev ? '<button type="button" class="bkmk">외움 체크</button>' : ''));
      var nav = el('div', 'bknav', '<button type="button" class="bkgp"' + ((isPrev ? prev > 0 : hist.length) ? '' : ' disabled') + '>◀ 이전 카드</button><button type="button" class="bkgn">' + (isPrev && prev === hist.length - 1 ? '지금 카드로 ▶' : '다음 카드 ▶') + '</button>');
      if (box === S) { S.appendChild(tool); S.appendChild(nav); }
      else { box.parentNode.insertBefore(tool, box); box.appendChild(nav); }
    }
    // 읽기: 질문·답 (앱 음성)
    function sayText(w) {
      var i = prev >= 0 ? hist[prev].i : cur.i;
      if (B && i < 0 && prev < 0) i = cur.i = which();
      if (B && i >= 0) return B.SAY[i][w === 'q' ? 0 : 1];
      var A = S.querySelectorAll('.bkans'), t = '';
      var tx = function (e) { var o = [], tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); while (tw.nextNode()) o.push(tw.currentNode.nodeValue); return o.join(' '); };
      if (w === 'a') { for (var k = 0; k < A.length; k++) t += ' ' + tx(A[k]); return norm(t.replace(/교재\s*[\d-]+.*?↗?/g, ' ')); }
      var c = S.cloneNode(true), R = c.querySelectorAll('.bkans,.bkhint,button,.bktool,.bknav'); for (var r = 0; r < R.length; r++) R[r].remove();
      return norm(c.textContent).replace(/답을 떠올려.*$/, '');
    }
    var sayW = '';
    function say(w) {
      var ss = window.speechSynthesis; if (!ss) return;
      if (auto) setAuto(false);
      if (sayW === w && ss.speaking) { ss.cancel(); sayW = ''; return; }
      ss.cancel(); sayW = w;
      var u = new SpeechSynthesisUtterance(sayText(w).replace(/[①-⑩]/g, ' ').replace(/[·•▶▼↗]/g, ' ')); u.lang = 'ko-KR';
      u.onend = function () { if (sayW === w) sayW = ''; };
      ss.speak(u);
    }
    // 연속 듣기: 질문 → (잠깐 쉼) → 뒷면 펼쳐 답 → 다음 카드 … (검색으로 거른 카드만)
    var auto = false, ag = 0, at = 0;
    function speakT(t, done) {
      var ss = window.speechSynthesis, g = ag, u = new SpeechSynthesisUtterance(String(t || '').replace(/[①-⑩]/g, ' ').replace(/[·•▶▼↗]/g, ' ')); u.lang = 'ko-KR';
      u.onend = function () { if (auto && g === ag) done(); };
      u.onerror = function () { if (auto && g === ag) setAuto(false); };
      ss.speak(u);
    }
    function playCard() {
      if (!auto || prev >= 0 || !isFront()) return;
      var g = ++ag; window.speechSynthesis.cancel(); sayW = '';
      speakT('문제. ' + sayText('q'), function () {
        at = setTimeout(function () {
          if (g !== ag) return;
          var b = btn(/^뒷면/); if (b) b.click();
          speakT('답. ' + sayText('a'), function () { at = setTimeout(function () { if (g === ag && auto) goNext(); }, 900); });
        }, 1500);
      });
    }
    function setAuto(on) {
      auto = on; ag++; clearTimeout(at);
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      var b = bar.querySelector('.bkauto'); b.textContent = on ? '■ 멈춤' : '▶ 연속 듣기'; b.classList.toggle('on', on);
      if (on) { if (prev >= 0) back(); if (isFront()) playCard(); else goNext(); }
    }
    bar.querySelector('.bkauto').onclick = function () { setAuto(!auto); };
    function autoNext() { if (auto && !run.done && S.style.visibility !== 'hidden') { clearTimeout(at); at = setTimeout(playCard, 400); } else if (auto && run.done) setAuto(false); }
    function goPrev() { if (auto) setAuto(false); var k = prev < 0 ? hist.length - 1 : prev - 1; if (k >= 0) show(k); }
    function goNext() {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      if (prev >= 0) { if (prev < hist.length - 1) show(prev + 1); else back(); return; }
      var b = btn(/^건너뛰기/) || btn(/^아직/); if (b) b.click();
    }
    function mark() { var b = btn(/^암기함|^외웠/); if (b) b.click(); }
    // 사이트가 카드를 다시 그릴 때마다
    function onRender() {
      if (mine) return;
      if (prev >= 0) { prev = -1; frag = null; } // 사이트가 새로 그렸으면 이전 보기 끝
      if (isFront()) {
        var i = which(), key = i >= 0 ? 'i' + i : ns(S.textContent);
        if (key !== cur.key) { if (cur.snap) { hist.push(cur); if (hist.length > 60) hist.shift(); } cur = { key: key, snap: '', i: i }; if (window.speechSynthesis) window.speechSynthesis.cancel(); }
        front = frontTexts();
        mine = true; fold(false); decorate(false); quiet();
        cur.snap = S.innerHTML;
        check();
        autoNext();
      } else if (isBack()) {
        mine = true; if (!S.querySelector('.bkans')) markAns(front); fold(false); decorate(false); quiet();
        cur.snap = S.innerHTML;
      }
    }
    var mt = 0;
    mo = new MutationObserver(function (R) { if (mine || R.every(function (r) { return r.type === 'attributes' && r.target === S; })) return; clearTimeout(mt); mt = setTimeout(onRender, 0); });
    mo.observe(S, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    // 화면 누르기: 앞면 → 뒷면, 뒷면 → 답 접기/펼치기. 우리 단추는 여기서 처리
    S.addEventListener('click', function (e) {
      var ob = e.target.closest('.bktool button,.bknav button');
      if (ob) {
        e.stopPropagation();
        if (ob.classList.contains('bksay')) say(ob.getAttribute('data-w'));
        else if (ob.classList.contains('bkmk')) mark();
        else if (ob.classList.contains('bkgp')) goPrev();
        else if (ob.classList.contains('bkgn')) goNext();
        return;
      }
      if (e.target.closest('button,a,input,select,label,summary,textarea')) return;
      var sel = getSelection && getSelection(); if (sel && String(sel).length) return;
      if (prev < 0 && isFront()) { var b = btn(/^뒷면/); if (b) b.click(); return; }
      if (S.querySelector('.bkans')) fold(!S.classList.contains('bkfold'));
    });
    // 이전 카드 보기
    function show(k) {
      mine = true;
      if (prev < 0) { frag = document.createDocumentFragment(); while (S.firstChild) frag.appendChild(S.firstChild); }
      prev = k; var h = hist[k];
      S.innerHTML = h.snap;
      var tip = S.querySelector('.bkhint');
      if (!S.querySelector('.bkans') && B && h.i >= 0) {
        var d = el('div', 'bkans bkpa', B.D[h.i][4] + '<div class="bkpl">' + B.link(B.D[h.i][0]) + '</div>');
        var t0 = S.querySelector('.bktool'); if (t0) t0.parentNode.insertBefore(d, t0); else S.appendChild(d);
      }
      if (!tip && S.querySelector('.bkans')) { var a = S.querySelector('.bkans'); a.parentNode.insertBefore(el('div', 'bkhint', '▼ 눌러서 답 보기'), a); }
      var hint = S.querySelectorAll('*'); for (var j = 0; j < hint.length; j++) if (/^답을 떠올려/.test(norm(hint[j].textContent)) && !hint[j].children.length) hint[j].style.display = 'none';
      fold(true); S.style.visibility = '';
      decorate(true);
      quiet();
      count('이전 카드 ' + (hist.length - k) + '장 전 — 눌러서 답 보기');
      S.scrollIntoView({ block: 'nearest' });
    }
    function back() {
      if (prev < 0) return;
      mine = true; S.innerHTML = ''; if (frag) S.appendChild(frag); frag = null; prev = -1; fold(false); decorate(false); quiet();
      count();
    }
    // 이전 보기 중에는 사이트 단축키(스페이스·1·2)를 막고, ←·→ 로 이전·다음
    addEventListener('keydown', function (e) {
      if (!V.offsetParent || /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); goNext(); return; }
      if (prev >= 0) {
        if (e.key === ' ' || e.key === 'Enter') fold(!S.classList.contains('bkfold'));
        e.preventDefault(); e.stopImmediatePropagation();
      }
    }, true);
    // 목록의 찾기 칸 → 「연습하기」를 누르면 그 말로 거른 연습
    var gp = document.getElementById('go-prac'), fq = document.getElementById('f-q');
    if (gp && fq) gp.addEventListener('click', function () { var q = norm(fq.value); if (q && q !== pq) setTimeout(function () { setQ(q); }, 50); }, true);
    // 맨 위 검색줄의 「찾기」: 이 화면에서는 카드 거르기
    window.__bkCardsFind = function (q) {
      if (fq) { fq.value = q; ['input', 'change', 'keyup'].forEach(function (t) { fq.dispatchEvent(new Event(t, { bubbles: true })); }); }
      setQ(q);
    };
    // 단계·장 바꿈은 사이트가 다시 그린다 → 그 뒤 다시 거름
    ['p-stage', 'p-ch', 'p-ans'].forEach(function (id) { var e = document.getElementById(id); if (e) e.addEventListener('change', function () { run = { seen: {}, n: 0 }; setTimeout(check, 60); }); });
    // 「연습하기」 탭으로 막 넘어왔을 때도 거른다
    document.addEventListener('click', function () { if (pq) setTimeout(check, 120); });
    addEventListener('hashchange', function () { setTimeout(check, 120); });
    count(); setTimeout(onRender, 0);
  }

  addEventListener('DOMContentLoaded', function () {
    var css = document.createElement('style');
    css.textContent = 'mark.bkhl{background:#f5a623;color:#0b1220;border-radius:2px;padding:0 1px}'
      + '.bkrow{flex:1 0 100%;display:flex;gap:5px;align-items:center;padding:6px 0 2px;box-sizing:border-box;font:14px sans-serif}'
      + '.bkrow.bkfix{position:fixed;top:0;left:0;right:0;z-index:2147483645;background:#0b1220;padding:6px 8px;border-bottom:1px solid #2a3a5a}'
      + '.bkrow .bkq{flex:1;min-width:0;padding:7px 10px;border-radius:10px;border:1px solid #3a4f7a;background:#111a2e;color:#e6edf7;font:inherit}'
      + '.bkrow button,.bkrow .bkh{flex:none;padding:7px 10px;border-radius:10px;border:1px solid #3a4f7a;background:#1b2a4a;color:#e6edf7;font:inherit;font-weight:700;text-decoration:none;line-height:1.2}'
      + '.bkrow .bkf{background:#8ab4f8;color:#0b1220;border-color:#8ab4f8}.bkrow .bkc{background:#f5a623;color:#0b1220;border-color:#f5a623}'
      + '.bkp{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;width:28px;height:28px;margin:0 6px 2px 0;padding:0;border-radius:50%;border:1.5px solid #8ab4f8;background:#16233d;color:#8ab4f8;font:11px/1 sans-serif;cursor:pointer;flex:none}'
      + '.bkp small{font-size:9px;margin-left:1px}.bknow{outline:2px solid #f5a623;outline-offset:3px;border-radius:4px}'
      + '#bkpill{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:2147483646;padding:9px 16px;border-radius:20px;border:none;background:#f5a623;color:#0b1220;font:bold 14px sans-serif;box-shadow:0 3px 10px rgba(0,0,0,.5)}#bkpill[hidden]{display:none}'
      + '.bkpbar{display:flex;align-items:center;gap:8px;margin:6px 0;font:14px sans-serif;color:#9fb3d1}.bkpbar button,.bkps button{flex:none;padding:7px 12px;border-radius:10px;border:1px solid #3a4f7a;background:#1b2a4a;color:#e6edf7;font:bold 14px sans-serif}.bkpbar button:disabled{opacity:.35}.bkpbar .bkpx{margin-left:auto;background:#8ab4f8;color:#0b1220;border-color:#8ab4f8}.bkpbar .bkauto{margin-left:auto}.bkpbar .bkauto.on{background:#f5a623;color:#0b1220;border-color:#f5a623}.bkpn{flex:1;min-width:0}.bkpn.bkwarn{color:#f5a623}'
      + '.bkps{display:flex;gap:6px;width:100%;margin-top:6px}.bkps .bkpq{flex:1;min-width:0;padding:8px 10px;border-radius:10px;border:1px solid #3a4f7a;background:#111a2e;color:#e6edf7;font:15px sans-serif}.bkps .bkpgo{background:#8ab4f8;color:#0b1220;border-color:#8ab4f8}'
      + '#stage{-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}#stage,#stage *{animation:none!important;transition:none!important}#stage .bkhid{position:absolute!important;opacity:0!important;pointer-events:none!important;width:1px!important;height:1px!important;overflow:hidden!important;margin:0!important;padding:0!important;border:0!important}'
      + '.bktool{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin:12px 0 4px}.bktool button{padding:8px 14px;border-radius:12px;border:1px solid #3a4f7a;background:#16203a;color:#e6edf7;font:15px sans-serif}.bktool .bkmk{flex-basis:auto}'
      + '.bknav{display:flex;gap:10px;width:100%;grid-column:1/-1;flex-basis:100%}.bknav button{flex:1;padding:14px 8px;border-radius:14px;border:1px solid #3a4f7a;background:#1b2a4a;color:#e6edf7;font:bold 16px sans-serif}.bknav .bkgn{background:#8ab4f8;color:#0b1220;border-color:#8ab4f8}.bknav button:disabled{opacity:.35}'
      + '#stage.bkfold .bkans{display:none!important}#stage .bkhint{display:none;text-align:center;color:#8ab4f8;font:bold 14px sans-serif;padding:14px 0}#stage.bkfold .bkhint{display:block}.bkpa{padding:12px 16px;text-align:left}.bkpl{margin-top:10px;font-size:13px;opacity:.8}';
    document.head.appendChild(css);
    if (location.pathname.indexOf('/bk/') === 0) return; // 앱이 만든 카드 화면은 자체 검색·듣기가 있음
    topRow();
    if (/^\/ch\/\d+$/.test(location.pathname)) scriptButtons();
    if (location.pathname === '/cards') cardsPrac();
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
