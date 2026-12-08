/* 통합카드 앱: 카드 HTML 맨 앞에 끼워 넣는 연결 스크립트.
 * 1) 화면이 꺼져도 카드 스크립트가 스스로 멈추지 않게 '화면 보임' 상태를 유지한다.
 * 2) 브라우저 음성(speechSynthesis) 자리에 앱 음성을 넣는다(🔊 질문·답 버튼용).
 * 3) '연속 듣기'(▶, 카드별 ▶, 목록의 랜덤·순서 듣기)는 읽을 목록을 만들어 앱의 읽기 서비스로 넘긴다.
 *    순서·쉬기·다음 카드는 서비스가 맡으므로 화면이 꺼져도 계속 읽는다.
 * 카드 HTML 의 읽기 규칙(문장 나누기·쉬는 시간·및 뒤 쉼)을 그대로 따른다.
 * 주의: 이 파일은 <script> 안에 그대로 들어가므로 닫는 script 태그 글자를 쓰지 않는다. */
(function () {
  'use strict';
  var B = window.CardApp;
  if (!B || window.__cardApp) return;

  /* ── 1) 화면 보임 상태 고정 ── */
  try {
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: function () { return false; } });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: function () { return 'visible'; } });
  } catch (e) {}
  document.addEventListener('visibilitychange', function (e) { e.stopImmediatePropagation(); }, true);

  /* ── 2) 음성 자리 바꾸기 ── */
  var ready = false; // 카드 스크립트가 처음 열릴 때 부르는 cancel()은 무시(읽는 중 다시 열려도 끊기지 않게)
  document.addEventListener('DOMContentLoaded', function () { setTimeout(function () { ready = true; sync(); saveStat(); gotoCard(); }, 0); });
  // 첫 화면(통합 검색 결과·이어서 보기·지금 듣는 카드)에서 누른 카드를 이 파일에서 바로 연다.
  // 카드 스크립트의 「뒤로/앞으로」 처리(popstate → openView)를 그대로 쓴다.
  // 검색 결과에서 온 것(rep)은 이 파일 첫 화면 기록 자리에 넣어, 「← 검색 결과」·뒤로가기가 앱 첫 화면의 검색 결과로 돌아가게 한다
  // (카드 파일 첫 화면에서 검색 → 카드 → 뒤로 = 검색 결과 와 같은 흐름). 그 밖에는 이 파일 첫 화면 위에 쌓는다.
  function gotoCard() {
    var g = null;
    try { g = JSON.parse(localStorage.getItem('cardapp:goto') || 'null'); } catch (e) {}
    if (!g || !g.id) return;
    var name = decodeURIComponent(location.pathname.replace(/^\/cards\//, ''));
    if (g.name !== name || !(Date.now() - g.t < 60000)) return;
    try { localStorage.removeItem('cardapp:goto'); } catch (e) {}
    var i = -1;
    try { i = ID.indexOf(g.id); } catch (e) {}
    if (i < 0) return;
    var v = g.v && typeof g.v === 'object' ? g.v : { id: g.id, open: true };
    v.id = g.id;
    if (v.u == null) { try { v.u = PN[i] || 0; } catch (e) { v.u = 0; } }
    var st = { v: v, fs: !!g.fs };
    try {
      if (g.rep) history.replaceState(st, ''); else history.pushState(st, '');
      dispatchEvent(new PopStateEvent('popstate', { state: st }));
    } catch (e) {}
  }
  // 첫 화면 타일에 보일 외움 수와 '이어서 보기'용 마지막 파일을 남긴다
  function saveStat() {
    try {
      var name = decodeURIComponent(location.pathname.replace(/^\/cards\//, ''));
      if (!name || name === location.pathname) return;
      localStorage.setItem('cardapp:last', name);
      var n = 0, d = 0;
      try { n = D.length; } catch (e) {}
      try { d = done.size; } catch (e) {}
      if (n) localStorage.setItem('cardapp:stat:' + name, JSON.stringify({ n: n, d: d }));
    } catch (e) {}
  }
  addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('.chk')) setTimeout(saveStat, 0); }, true);
  addEventListener('pagehide', saveStat);
  var VOICE = { lang: 'ko-KR', name: '안드로이드 음성', default: true, localService: true, voiceURI: 'android-tts' };
  function Utt(t) {
    this.text = t == null ? '' : String(t);
    this.lang = 'ko-KR'; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null;
    this.onstart = null; this.onend = null; this.onerror = null;
  }
  Utt.prototype.addEventListener = function (n, f) { this['on' + n] = f; };
  Utt.prototype.removeEventListener = function (n) { this['on' + n] = null; };
  var uid = 0, pend = {};
  // 카드가 안드로이드에서 넣는 <speak>…<break time="300ms"/>…</speak> 를 앱이 아는 쉬기 표시로 바꾼다
  function plain(t) {
    t = String(t);
    if (/^<speak>/.test(t)) t = t.replace(/^<speak>|<\/speak>$/g, '').replace(/<break[^>]*\/>/g, '\u0001').replace(/<[^>]*>/g, '');
    return t;
  }
  var synth = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    getVoices: function () { return [VOICE]; },
    speak: function (u) {
      var id = String(++uid);
      pend[id] = u; synth.speaking = true;
      B.speakOne(id, plain(u.text), +u.rate || 1);
    },
    cancel: function () {
      var had = synth.speaking; pend = {}; synth.speaking = false;
      if (!ready) return;
      // 이 화면이 읽고 있던 것만 멈춘다(첫 화면의 전체 랜덤 등 다른 화면의 읽기는 카드 파일을 열거나 목록을 바꿔도 이어진다)
      if (!had && !Q) return;
      B.stop();
      clearUI();
    },
    pause: function () {}, resume: function () {},
    addEventListener: function () {}, removeEventListener: function () {}
  };
  try { Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: function () { return synth; } }); } catch (e) { window.speechSynthesis = synth; }
  window.SpeechSynthesisUtterance = Utt;

  /* ── 3) 연속 듣기 ── */
  var SAY = null, GS = null, Q = null; // Q: 지금 읽는 목록이 이 화면의 것인지
  // 카드 스크립트 안의 const SAY=[…] 를 대괄호 짝을 맞춰 꺼낸다(설명 글 속 같은 글자는 해석이 안 되므로 건너뛴다)
  function arrayAt(t, s) {
    var d = 0, q = false, esc = false, i;
    for (i = s; i < t.length; i++) {
      var c = t.charAt(i);
      if (q) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') q = false; continue; }
      if (c === '"') q = true; else if (c === '[') d++; else if (c === ']') { d--; if (d === 0) break; }
    }
    try { var v = JSON.parse(t.slice(s, i + 1)); return Array.isArray(v) && v.length ? v : null; } catch (e) { return null; }
  }
  function loadSAY() {
    if (SAY) return SAY;
    var ss = document.scripts, key = 'const SAY=[';
    for (var k = 0; k < ss.length && !SAY; k++) {
      if (/plain/i.test(ss[k].type || '')) continue; // 그림 데이터 등은 건너뜀
      var t = ss[k].text; if (!t) continue;
      for (var at = t.indexOf(key); at >= 0 && !SAY; at = t.indexOf(key, at + 1)) {
        var v = arrayAt(t, at + key.length - 1);
        if (v) {
          SAY = v;
          var g = /const GS=(\[\[[\d,\s\[\]]+\]\])/.exec(t);
          try { GS = g ? JSON.parse(g[1]) : null; } catch (e) { GS = null; }
        }
      }
    }
    return SAY;
  }
  function gaps() {
    var G = GS || [[2000, 1500, 3000], [1000, 1000, 2000]];
    var gp = document.getElementById('gap');
    return G[(gp && +gp.value) || 0] || G[0];
  }
  function $(id) { return document.getElementById(id); }
  function cards() { return [].slice.call(document.querySelectorAll('#list .card')); }
  function selP() { return [].slice.call(document.querySelectorAll('.rc[aria-pressed="true"]')).map(function (b) { return +b.dataset.p; }); }
  function pr(c) { return c.classList.contains('p2') ? 2 : c.classList.contains('p3') ? 3 : 1; }
  function okF(P) { return function (c) { return !c.classList.contains('done') && P.indexOf(pr(c)) >= 0; }; }
  function note(t) { var n = $('nt'); if (n) n.textContent = t; }
  function mark(c) { cards().forEach(function (k) { k.classList.toggle('now', k === c); }); }
  function setOn(on) { var p = $('play'); if (p) p.classList.toggle('on', on); }
  function clearUI() { Q = null; mark(null); setOn(false); }
  function barH() { var t = document.querySelector('.tts'); return t ? t.offsetHeight : 0; }
  function show(e) { scrollTo({ top: Math.max(0, e.getBoundingClientRect().top + scrollY - barH() - 8), behavior: 'smooth' }); }
  function fit(c) {
    var t = barH(), r = c.getBoundingClientRect();
    if (r.top >= t - 2 && r.bottom <= innerHeight) return;
    if (r.height <= innerHeight - t) show(c); else show(c.querySelector('.a') || c);
  }
  function openA(c) {
    var a = c.querySelector('.a'); if (!a) return;
    try { if (typeof window.fillA === 'function') window.fillA(a); } catch (e) {}
    if (a.hidden) { a.hidden = false; c.firstElementChild.setAttribute('aria-expanded', 'true'); }
  }
  function byId(id) { var L = cards(); for (var i = 0; i < L.length; i++) if (L[i].dataset.id === id) return L[i]; return null; }

  // 카드 HTML 의 say() 와 같은 규칙으로 문장을 나눈다: 「. ? ‖」 뒤 띄어쓰기에서 끊고, 사이 0.5초(‖ 뒤 1초)
  function segs(text, ev, out) {
    var P = String(text).split(/(?<=[.?‖]) +/).filter(function (x) { return x.trim(); });
    var first = true;
    P.forEach(function (x, j) {
      var lg = /‖$/.test(x), y = x.replace(/‖$/, '').trim(), more = j < P.length - 1;
      if (!y) { out.push(['', lg ? 1000 : 0, first ? ev : '']); first = false; return; }
      // 안드로이드에서 카드가 넣던 「…및 」 뒤 0.3초 쉼
      var parts = y.split(/(?<=[가-힣0-9]및) +/);
      parts.forEach(function (p, k) {
        var last = k === parts.length - 1;
        out.push([p, last ? (more ? (lg ? 1000 : 500) : 0) : 300, first ? ev : '']);
        first = false;
      });
    });
    if (first) out.push(['', 0, ev]);
  }
  function addPause(out, ms) { if (out.length) out[out.length - 1][1] += ms; }

  // 알림에 보일 카드 이름: 공식 카드는 굵은 제목, 단답 카드는 질문 글
  function cardName(c) {
    var b = c.querySelector('.qt b'), q = c.querySelector('.qt');
    var t = (b && b.textContent.trim()) || (q && q.textContent.trim()) || '';
    t = t.replace(/\s+/g, ' ');
    return t.length > 80 ? t.slice(0, 79) + '…' : t;
  }
  function build(start) {
    var S = loadSAY(); if (!S) return null;
    var G = gaps(), L = cards(), ok = okF(selP());
    var E = L.filter(ok), list = [start];
    for (var j = L.indexOf(start) + 1; j < L.length; j++) if (ok(L[j])) list.push(L[j]);
    return list.map(function (c) {
      var k = +c.dataset.k, s0 = S[k] || ['', ''];
      var PR = Array.isArray(s0[0]) ? s0 : [s0], u = [];
      PR.forEach(function (x, j) {
        segs(x[0], 'q' + j, u); addPause(u, G[0]);
        segs(x[1], 'a' + j, u); addPause(u, j < PR.length - 1 ? G[1] : G[2]);
      });
      var i = E.indexOf(c);
      return { id: c.dataset.id, pos: (i < 0 ? '·' : (i + 1)) + ' / ' + E.length, name: cardName(c), np: PR.length, u: u };
    });
  }

  function playFrom(c) {
    var stop = $('stop'); if (stop) stop.click(); // 카드 쪽 읽기 상태부터 정리
    var list = build(c);
    if (!list) { note('읽을 문장을 찾지 못했습니다(카드 형식 확인).'); return; }
    var rt = $('rt');
    Q = { page: location.pathname, run: Date.now() };
    setOn(true); mark(c); show(c); note('준비 중…');
    var tts = document.querySelector('.tts'); if (tts) tts.classList.remove('peek');
    var rate = rt ? +rt.value || 1 : 1;
    try { localStorage.setItem('cardapp:rate', String(rate)); } catch (e) {} // 첫 화면 전체 랜덤도 같은 속도로
    B.play(JSON.stringify({ run: Q.run, title: document.title, page: location.pathname, rate: rate, cards: list }));
  }

  addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var go = t.closest('.go'), pb = t.closest('#play');
    if (!go && !pb) return;
    if (go) {
      var c = go.closest('.card'); if (!c) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (c.classList.contains('now') && Q) { var s = $('stop'); if (s) s.click(); else { B.stop(); clearUI(); } return; }
      playFrom(c);
      return;
    }
    var E = cards().filter(okF(selP()));
    if (!selP().length || !E.length) return; // 안내 문구는 카드 스크립트가 띄운다
    e.stopImmediatePropagation(); e.preventDefault();
    playFrom(E[0]);
  }, true);

  // 속도를 바꾸면 읽는 중인 문장부터 바로 반영
  document.addEventListener('change', function (e) {
    if (!e.target || e.target.id !== 'rt') return;
    try { localStorage.setItem('cardapp:rate', String(+e.target.value || 1)); } catch (x) {}
    if (Q) B.setRate(+e.target.value || 1);
  }, true);

  function label(o) {
    var j = +String(o.e).slice(1) || 0, a = o.e.charAt(0) === 'a';
    return o.pos + (a ? ' 답' : ' 질문') + (o.np > 1 ? ' ' + (j + 1) : '');
  }
  function phase(o, scroll) {
    if (o.page !== location.pathname) return;
    Q = { page: o.page, run: o.run };
    setOn(true);
    var c = byId(o.id);
    if (c) {
      mark(c);
      if (o.e && o.e.charAt(0) === 'a') { openA(c); if (scroll) requestAnimationFrame(function () { fit(c); }); }
      else if (scroll) show(c);
    }
    note(o.e ? label(o) + (o.paused ? ' · 일시정지' : '') : o.pos);
  }

  function sync() {
    var s; try { s = JSON.parse(B.state()); } catch (e) { return; }
    if (!s.active || s.page !== location.pathname) { if (Q) { clearUI(); note(''); } return; }
    phase(s, true);
  }

  // 휴대폰 「뒤로」: 카드 파일 첫 화면에서도 펼친 Claude 질문 칸 → 검색 결과 순서로 닫는다(앱이 먼저 묻는다)
  window.__back = function () {
    var ca = document.querySelector('.cask:not([hidden])');
    if (ca) { ca.hidden = true; return true; }
    var row = document.querySelector('.srow.open');
    if (row) { var ta = row.querySelector('textarea'); if (ta) ta.blur(); row.classList.remove('open'); return true; }
    var H = $('home'), hq = $('hq');
    if (H && !H.hidden && hq && hq.value.trim()) { hq.value = ''; hq.dispatchEvent(new Event('input', { bubbles: true })); hq.blur(); scrollTo(0, 0); return true; }
    return false;
  };

  /* ── 카드마다 「Claude」 단추: 누르면 그 카드 밑에 질문 칸이 열리고,
   *    보낼 때 그 카드를 짧게 요약(제목·카드 질문·답 앞부분·근거 쪽)해 붙여 Claude 프로젝트의 새 대화로 연다.
   *    카드 파일 안 함수는 밖에서 못 부르므로 프로젝트 번호(PID)만 스크립트 글에서 읽는다. */
  var CPID = null;
  function cardAskReady() {
    if (CPID === null) { CPID = ''; var ss = document.scripts; for (var i = 0; i < ss.length; i++) { var m = /const PID\s*=\s*["']([0-9a-f-]{36})["']/.exec(ss[i].textContent); if (m) { CPID = m[1]; break; } } }
    return !!CPID;
  }
  function one(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }
  // 답 글을 한 줄 글로: 분수는 (분자)/(분모), 위첨자는 ^, 그림·단추는 뺀다
  function flat(el) {
    var c = el.cloneNode(true);
    [].forEach.call(c.querySelectorAll('svg,img,figure,button,.ibox,script,style'), function (x) { x.remove(); });
    [].forEach.call(c.querySelectorAll('sup'), function (x) { x.replaceWith('^' + one(x.textContent)); });
    [].forEach.call(c.querySelectorAll('.frac,.fr'), function (f) {
      var k = f.children; if (k.length >= 2) f.replaceWith('(' + one(k[0].textContent) + ')/(' + one(k[k.length - 1].textContent) + ')');
    });
    [].forEach.call(c.querySelectorAll('li,p,div,br,tr'), function (x) { x.append(' '); });
    return c.textContent;
  }
  function cardPrompt(card, q) {
    var qt = card.querySelector('.qt'), hb = qt && qt.querySelector('b'), ab = card.querySelector('.ab'), pg = card.querySelector('.meta .pg');
    var head = one(hb ? hb.textContent : (card.dataset.id || '').split('|')[0]), ask = one(qt ? qt.textContent : '').replace(head, '').trim();
    var ans = one(ab ? flat(ab) : ''); if (ans.length > 300) ans = ans.slice(0, 300) + '…';
    var t = ''; try { t = one(document.title); } catch (e) {}
    var src = pg ? one(pg.textContent).replace(/^근거\s*:\s*/, '').replace(/\s*↗$/, '') : '';
    var L = ['[' + t + '] ' + head + (src ? ' (' + src + ')' : '')];
    if (ask) L.push('카드 질문: ' + ask);
    if (ans) L.push('카드 답 요약: ' + ans);
    L.push('질문: ' + q);
    return L.join('\n');
  }
  function cardCopy(t) {
    try { var x = document.createElement('textarea'); x.value = t; x.setAttribute('readonly', ''); x.style.cssText = 'position:fixed;left:-9999px;opacity:0'; document.body.appendChild(x); x.select(); var ok = document.execCommand('copy'); x.remove(); if (ok) return true; } catch (e) {}
    try { navigator.clipboard.writeText(t); return true; } catch (e) { return false; }
  }
  function cardSend(card, ta) {
    var q = ta.value.trim(); if (!q) { ta.focus(); return; }
    var p = cardPrompt(card, q), ok = cardCopy(p);
    var a = document.createElement('a'); a.href = 'https://claude.ai/new?q=' + encodeURIComponent(p) + '&project=' + CPID; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    note('이 카드와 함께 Claude 새 대화를 열었습니다' + (ok ? ' (질문 복사해 둠)' : ''));
    ta.value = ''; ta.blur(); ta.closest('.cask').hidden = true;
  }
  function cardAskAdd() {
    if (!cardAskReady()) return;
    var ones = document.querySelectorAll('.card .meta .one:not([data-ca])');
    for (var i = 0; i < ones.length; i++) {
      var one = ones[i]; one.setAttribute('data-ca', '1');
      var b = document.createElement('button'); b.type = 'button'; b.className = 'b1 cab'; b.textContent = 'Claude';
      one.appendChild(b);
    }
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('.cab'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var card = b.closest('.card'), meta = b.closest('.meta'), box = card.querySelector('.cask');
    if (!box) {
      box = document.createElement('div'); box.className = 'cask';
      box.innerHTML = '<textarea rows="2" placeholder="이 카드에 대해 Claude에게 질문" aria-label="이 카드에 대해 Claude에게 질문" enterkeyhint="send"></textarea><button type="button" class="cago">Claude 열기</button>';
      meta.after(box);
      var ta = box.firstChild, go = box.lastChild;
      go.addEventListener('pointerdown', function (x) { x.preventDefault(); });
      go.onclick = function () { cardSend(card, ta); };
      ta.addEventListener('keydown', function (x) { if (x.key === 'Enter' && !x.shiftKey && !x.isComposing) { x.preventDefault(); cardSend(card, ta); } });
      ta.addEventListener('click', function (x) { x.stopPropagation(); });
    } else box.hidden = !box.hidden;
    if (!box.hidden) box.querySelector('textarea').focus();
  }, true);
  addEventListener('DOMContentLoaded', function () {
    if (!cardAskReady()) return;
    var st = document.createElement('style');
    st.textContent = '.cab{color:#e8a33d!important;border-color:#e8a33d!important}'
      + '.cask{display:flex;gap:6px;align-items:flex-end;margin:8px 0 4px}'
      + '.cask[hidden]{display:none}'
      + '.cask textarea{flex:1 1 auto;min-width:0;font:inherit;font-size:15px;line-height:1.4;padding:8px 10px;border-radius:10px;border:1px solid var(--line,#3a4f7a);background:var(--bg,#111a2e);color:var(--fg,#e6edf7);resize:vertical}'
      + '.cask .cago{flex:none;font:inherit;font-size:14px;font-weight:700;padding:9px 12px;border-radius:10px;border:0;background:#e8a33d;color:#15120a;cursor:pointer}';
    document.head.appendChild(st);
    cardAskAdd();
    new MutationObserver(function () { clearTimeout(cardAskAdd.t); cardAskAdd.t = setTimeout(cardAskAdd, 60); }).observe(document.body, { childList: true, subtree: true });
  });

  window.__cardApp = {
    // 서비스가 보내는 연속 듣기 진행 상황
    ev: function (o) {
      if (o.t === 'warn') { note(o.msg || ''); return; }
      if (o.t === 'err') { note(o.msg || '읽기 오류'); if (!o.page || o.page === location.pathname) clearUI(); return; }
      if (o.page !== location.pathname) return;
      if (o.t === 'phase') { if (!Q || Q.run === o.run) phase(o, true); return; }
      if (!Q || Q.run !== o.run) return; // 이전 읽기의 늦은 신호
      if (o.t === 'end') { clearUI(); note('끝까지 읽었습니다.'); }
      else if (o.t === 'stop') { clearUI(); note(''); }
      else if (o.t === 'pause') { var n = $('nt'); if (n && n.textContent.indexOf('일시정지') < 0) n.textContent += ' · 일시정지'; }
      else if (o.t === 'resume') { var m = $('nt'); if (m) m.textContent = m.textContent.replace(' · 일시정지', ''); }
    },
    // 한 문장 읽기(🔊 버튼)의 시작·끝
    u: function (id, type) {
      var u = pend[id]; if (!u) return;
      if (type === 'start') { if (u.onstart) u.onstart({ type: 'start' }); return; }
      delete pend[id];
      var busy = false; for (var k in pend) { busy = true; break; }
      synth.speaking = busy;
      if (type === 'error' && u.onerror) u.onerror({ type: 'error' });
      else if (u.onend) u.onend({ type: 'end' });
    },
    sync: function () { if (ready) sync(); }
  };
})();
