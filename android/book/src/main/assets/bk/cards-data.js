/* 소방 웹교재 앱: 가져온 교재 묶음의 /cards 화면에서 카드 데이터를 꺼내, 단답카드 화면(cards.html)이 쓰는 꼴(BK)로 바꾼다.
 * - BKconv(글) : /cards 글 → BK (카드 칸 이름을 몰라도 값 모양으로 질문·답·단원·단계를 가려낸다)
 * - cards.html 에서 불리면 /cards 를 바로 읽어 window.BK 를 만든다. */
(function () {
  'use strict';
  var norm = function (t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
  var strip = function (h) { return norm(String(h).replace(/<br\s*\/?>/gi, ' ').replace(/<\/(div|p|li)>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')); };
  var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  // 문자열('"`)과 괄호 짝을 맞춰 { … } 또는 [ … ] 덩어리를 꺼낸다
  function chunkAt(t, s) {
    var d = 0, q = '', e = false, i;
    for (i = s; i < t.length; i++) {
      var ch = t[i];
      if (q) { if (e) e = false; else if (ch === '\\') e = true; else if (ch === q) q = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '`') q = ch;
      else if (ch === '{' || ch === '[') d++;
      else if (ch === '}' || ch === ']') { d--; if (!d) break; }
    }
    return t.slice(s, i + 1);
  }
  function lit(c) { try { return JSON.parse(c); } catch (e) {} try { return Function('"use strict";return (' + c + ')')(); } catch (e) { return null; } }
  // 데이터 덩어리: {"cards":[…], …} 또는 {cards:[…], …}
  function dataOf(t) {
    var re = /\{\s*["']?cards["']?\s*:\s*\[/g, m;
    while ((m = re.exec(t))) { var v = lit(chunkAt(t, m.index)); if (v && Array.isArray(v.cards) && v.cards.length) return v; }
    re = /["']?cards["']?\s*[:=]\s*\[/g;
    while ((m = re.exec(t))) { var a = lit(chunkAt(t, t.indexOf('[', m.index))); if (Array.isArray(a) && a.length) return { cards: a }; }
    return null;
  }

  var UREX = /^\d{1,2}-\d{1,3}$/;
  function sv(v) { return Array.isArray(v) ? v.map(sv).join(' ') : v && typeof v === 'object' ? Object.keys(v).map(function (k) { return sv(v[k]); }).join(' ') : String(v == null ? '' : v); }
  // 칸마다 값 모양을 재어 역할을 정한다
  function roles(cards) {
    var S = cards.slice(0, 400), K = {}, keys = [];
    S.forEach(function (c) {
      Object.keys(c).forEach(function (k) {
        var o = K[k]; if (!o) { o = K[k] = { k: k, n: 0, num: 0, str: 0, arr: 0, unit: 0, len: 0, nums: {}, q: 0 }; keys.push(k); }
        var v = c[k]; if (v === null || v === undefined || v === '') return;
        o.n++;
        if (typeof v === 'number' || (typeof v === 'string' && /^\d$/.test(v.trim()))) { o.num++; o.nums[+v] = 1; if (typeof v === 'string') o.sdig = (o.sdig || 0) + 1; }
        else if (Array.isArray(v)) { o.arr++; o.len += strip(sv(v)).length; }
        else if (typeof v === 'string') { o.str++; o.len += strip(v).length; if (UREX.test(v.trim().replace(/^u/, ''))) o.unit++; if (/[?？]\s*$|(은|는)\?$/.test(strip(v))) o.q++;  if (!/^[\w.:#-]{1,40}$/.test(v.trim())) o.word = (o.word || 0) + 1; }
      });
    });
    var N = S.length, R = {};
    keys.forEach(function (k) { K[k].avg = K[k].len / Math.max(1, K[k].str + K[k].arr); });
    var by = function (f) { return keys.filter(function (k) { return f(K[k]); }); };
    // 단원(13-23)
    R.u = by(function (o) { return o.unit > N * 0.6; }).sort(function (a, b) { return K[b].unit - K[a].unit; })[0];
    // 암기 기록 열쇠(r): 사이트 코드가 mem[c.r] 를 쓴다
    R.r = K.r ? 'r' : by(function (o) { return o.num === o.n && o.n > N * 0.9 && Object.keys(o.nums).length > N * 0.9; })[0];
    // 단계: 작은 정수 몇 가지
    var st = by(function (o) { return o.k !== R.r && o.num > N * 0.6 && Object.keys(o.nums).length <= 6 && Object.keys(o.nums).every(function (x) { return +x >= 0 && +x <= 9; }); });
    st.sort(function (a, b) { return (/^(s|st|stage|lv|level|l|g|grade)$/i.test(b) ? 1 : 0) - (/^(s|st|stage|lv|level|l|g|grade)$/i.test(a) ? 1 : 0); });
    R.s = st[0];
    // 글 칸: 질문은 짧고 물음표가 많은 칸, 답은 가장 긴 칸
    var tx = by(function (o) { return o.k !== R.u && (o.str + o.arr) > N * 0.3 && o.avg >= 2 && (o.arr || (o.word || 0) > o.str * 0.2); }); // 영문·숫자뿐인 id 칸은 뺀다
    var qn = /^(q|question|title|t|h|front|f|k)$/i, an = /^(a|ans|answer|back|b|d|body|c|content)$/i;
    R.q = tx.filter(function (k) { return qn.test(k) && K[k].n > N * 0.9; })[0] ||
      tx.filter(function (k) { return K[k].n > N * 0.9; }).sort(function (a, b) { return (K[b].q - K[a].q) || (K[a].avg - K[b].avg); })[0];
    R.a = tx.filter(function (k) { return k !== R.q && an.test(k); })[0] ||
      tx.filter(function (k) { return k !== R.q; }).sort(function (a, b) { return K[b].avg * K[b].n - K[a].avg * K[a].n; })[0];
    R.x = tx.filter(function (k) { return k !== R.q && k !== R.a; });
    R.K = K; R.N = N;
    return R;
  }
  // 읽기용 글: 줄·항목 끝마다 ‖ (읽을 때 1초 쉼), 표 칸은 쉼표
  function spk(h) {
    return norm(String(h || '').replace(/<span class="sr">/g, ' 루트 ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, '‖ ').replace(/<\/(div|p|li|tr|h\d|dt|dd)>/gi, '‖ ').replace(/<\/t[dh]>/gi, ', ').replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))
      .replace(/\s*,\s*‖/g, '‖').replace(/\s*‖[\s‖]*/g, '‖ ').replace(/^(‖\s*)+|(\s*‖)+\s*$/g, '');
  }
  // 읽기 문장: 사용자 읽기 규칙(bk/say.js)으로, 읽을 때 처음 한 번 만든다(1083장을 열 때마다 다 만들면 느림)
  function lazySay(o) {
    var c = null, mk = function () { if (!c) { try { c = window.BKsay ? [window.BKsay.q(o.q), window.BKsay.a(o.a)] : [o.qs, o.as]; } catch (e) { c = [o.qs, o.as]; } } return c; };
    var r = [];
    Object.defineProperty(r, 0, { get: function () { return mk()[0]; }, enumerable: true });
    Object.defineProperty(r, 1, { get: function () { return mk()[1]; }, enumerable: true });
    return r;
  }
  // √ 글자를 교재 카드와 같은 루트 그림(span.sr: 근호 + 근호 안 전체를 덮는 가로줄)으로 바꾼다
  //  √(…)·√[…] → 괄호 안 전체(괄호는 뺀다, 분수 같은 요소가 섞여도 짝 괄호까지) / √P·√2gh·√ΔP → 바로 뒤 한 덩어리 / √ 바로 뒤가 요소면 그 요소
  var SRW = '<span class="rw" aria-hidden="true"><svg viewBox="0 0 10 20" preserveAspectRatio="none"><path d="M0 12.6 L2.2 11.4 L5 19.6 L9.7 .28 L10 .28"/></svg></span>';
  var TOK = /^[A-Za-z0-9.Ͱ-Ͽ₀-₉²³¹⁰-⁹']+/;
  function sqrNode(el) {
    var doc = el.ownerDocument;
    for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && !/^(SCRIPT|STYLE|SVG|svg)$/.test(c.tagName) && !(c.classList && c.classList.contains('sr'))) sqrNode(c);
    var t = el.firstChild;
    while (t) {
      if (t.nodeType !== 3 || t.nodeValue.indexOf('√') < 0) { t = t.nextSibling; continue; }
      var v = t.nodeValue, k = v.indexOf('√'), bef = v.slice(0, k), aft = v.slice(k + 1), body = [], rest = null, m;
      var a2 = aft.replace(/^\s+/, '');
      var OP = a2.charAt(0), CL = OP === '(' ? ')' : OP === '[' ? ']' : '';
      if (CL) {
        var d = 1, s = a2.slice(1), i, n = t.nextSibling;
        for (i = 0; i < s.length; i++) { if (s[i] === OP) d++; else if (s[i] === CL && !--d) break; }
        if (i < s.length) { body.push(doc.createTextNode(s.slice(0, i))); rest = s.slice(i + 1); }
        else {
          if (s) body.push(doc.createTextNode(s));
          while (n && rest === null) {
            var nx = n.nextSibling;
            if (n.nodeType === 3) {
              var w = n.nodeValue;
              for (i = 0; i < w.length; i++) { if (w[i] === OP) d++; else if (w[i] === CL && !--d) break; }
              if (i < w.length) { body.push(doc.createTextNode(w.slice(0, i))); n.nodeValue = w.slice(i + 1); rest = ''; }
              else body.push(n);
            } else body.push(n);
            n = nx;
          }
          if (rest === null) body = [];
        }
      } else if ((m = TOK.exec(a2))) {
        var tk = m[0].replace(/\.+$/, ''); body.push(doc.createTextNode(tk)); rest = a2.slice(tk.length);   // 문장 끝 마침표는 덮지 않는다
        if (!rest) { var sb = t.nextSibling; while (sb && sb.nodeType === 1 && /^(SUB|SUP)$/.test(sb.tagName)) { var x = sb.nextSibling; body.push(sb); sb = x; } }
      } else if (!a2 && t.nextSibling && t.nextSibling.nodeType === 1) {
        var e = t.nextSibling; body.push(e); var e2 = e.nextSibling;
        while (e2 && e2.nodeType === 1 && /^(SUB|SUP)$/.test(e2.tagName)) { var y = e2.nextSibling; body.push(e2); e2 = y; }
        rest = '';
      }
      if (!body.length || rest === null) {           // 덮을 곳을 못 찾으면 글자 그대로 두고 다음으로
        var keep = doc.createTextNode(bef + '√'); el.insertBefore(keep, t); t.nodeValue = aft; continue;
      }
      var sr = doc.createElement('span'); sr.className = 'sr'; sr.innerHTML = SRW;
      var si = doc.createElement('span'); si.className = 'si'; sr.appendChild(si);
      body.forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); si.appendChild(x); });
      sqrNode(si);                                   // 루트 안의 루트(√(… A√H))
      var after = doc.createTextNode(rest);
      el.insertBefore(sr, t.nextSibling); el.insertBefore(after, sr.nextSibling);
      if (bef) t.nodeValue = bef; else el.removeChild(t);
      t = after;
    }
  }
  function sqr(h) {
    if (!h || h.indexOf('√') < 0 || typeof document === 'undefined') return h;
    try { var tp = document.createElement('template'); tp.innerHTML = h; sqrNode(tp.content); return tp.innerHTML; } catch (e) { return h; }
  }
  function html(v) { return sqr(html0(v)); }
  function html0(v) {
    if (Array.isArray(v)) return v.map(function (x) { return '<div class="bkli">' + (typeof x === 'string' ? (/<[a-z][^>]*>/i.test(x) ? x : esc(x)) : esc(sv(x))) + '</div>'; }).join('');
    v = String(v == null ? '' : v);
    if (/<[a-z][^>]*>/i.test(v)) return v.replace(/<script[\s\S]*?<\/script>/gi, '');
    return v.split(/\n+/).filter(function (l) { return l.trim(); }).map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('');
  }
  function unitTitles(D) {
    var M = {}, put = function (k, v) { k = String(k).replace(/^u/, ''); v = typeof v === 'string' ? v : v && typeof v === 'object' ? (v.t || v.h || v.title || v.name || v.n || Object.keys(v).map(function (x) { return typeof v[x] === 'string' ? v[x] : ''; }).filter(Boolean)[0]) : ''; if (UREX.test(k) && v) M[k] = strip(v); };
    var u = D.units;
    if (Array.isArray(u)) u.forEach(function (x) { if (Array.isArray(x)) put(x[0], x[1]); else if (x && typeof x === 'object') put(x.id || x.u || x.no || x.k, x); });
    else if (u && typeof u === 'object') Object.keys(u).forEach(function (k) { put(k, u[k]); });
    return M;
  }
  function chTitles(D) {
    var M = {}, c = D.ch || D.chapters;
    var put = function (k, v) { k = parseInt(String(k).replace(/\D/g, ''), 10); v = typeof v === 'string' ? v : v && typeof v === 'object' ? (v.t || v.title || v.name || v.h || '') : ''; if (k && v) M[k] = strip(v).replace(/^제?\s*\d+\s*장\s*/, ''); };
    if (Array.isArray(c)) c.forEach(function (x, i) { if (Array.isArray(x)) put(x[0], x[1]); else if (typeof x === 'string') put(i + 1, x); else if (x) put(x.no || x.n || x.id || i + 1, x); });
    else if (c && typeof c === 'object') Object.keys(c).forEach(function (k) { put(k, c[k]); });
    return M;
  }
  function memKey(t) { var m = /setItem\(\s*(['"])([^'"]+)\1\s*,\s*JSON\.stringify\(\s*mem\s*\)/.exec(t); return m ? m[2] : null; }

  function BKconv(text) {
    var Dd = dataOf(text);
    if (!Dd) return { error: '카드 데이터를 찾지 못했습니다' };
    var cards = Dd.cards.map(function (c) { return Array.isArray(c) ? Object.assign({}, c) : c; }).filter(function (c) { return c && typeof c === 'object'; });
    var R = roles(cards);
    if (!R.q || !R.u) return { error: '카드 칸을 가려내지 못했습니다', roles: R };
    var UT = unitTitles(Dd), CT = chTitles(Dd), maxS = 1;
    var rows = [];
    cards.forEach(function (c, i) {
      var u = String(c[R.u] || '').trim().replace(/^u/, '');
      if (!UREX.test(u)) return;
      var ch = +u.split('-')[0], s = R.s ? +c[R.s] || 1 : 1;
      if (s > maxS) maxS = s;
      var qh = html(c[R.q]), ah = R.a ? html(c[R.a]) : '';
      var ex = (R.x || []).map(function (k) { var v = c[k]; return v === '' || v == null || (Array.isArray(v) && !v.length) ? '' : '<div class="bkx">' + html(v) + '</div>'; }).join('');
      rows.push({ u: u, ch: ch, ut: UT[u] || '', s: s, q: qh, a: ah + ex, qs: spk(qh), as: spk(ah + ex), r: R.r ? c[R.r] : i, qp: strip(sv(c[R.q])), ap: strip((R.a ? sv(c[R.a]) : '') + ' ' + (R.x || []).map(function (k) { return sv(c[k]); }).join(' ')) });
    });
    // 교재 순서(장·절 번호)대로
    var un = function (u) { var p = u.split('-'); return +p[0] * 1000 + +p[1]; };
    rows.sort(function (a, b) { return un(a.u) - un(b.u); });
    var B = { D: [], SAY: [], SP: [], TX: [], PN: [], R: [], UN: [], PCL: {}, PCR: {}, CT: CT, UT: UT, roles: { u: R.u, r: R.r, s: R.s, q: R.q, a: R.a, x: R.x }, memKey: memKey(text) };
    var pri = function (s) { return s <= 1 ? 1 : s === 2 ? 2 : 3; };
    B.PL = { 1: R.s ? '1단계' : '카드', 2: '2단계', 3: maxS > 3 ? '3~' + maxS + '단계' : '3단계' };
    rows.forEach(function (o) {
      B.D.push([o.u, o.ut || ('제' + o.ch + '장'), pri(o.s), o.q, o.a, '', '', 0]);
      B.SAY.push(lazySay(o)); B.SP.push([o.qs, o.as]); B.TX.push([o.qp, o.ap]);
      B.PN.push(o.ch); B.R.push(o.r);
    });
    var chs = [];
    B.PN.forEach(function (c) { if (chs.indexOf(c) < 0) chs.push(c); });
    chs.sort(function (a, b) { return a - b; });
    chs.forEach(function (c, i) {
      var us = rows.filter(function (o) { return o.ch === c; }).map(function (o) { return o.u; });
      B.UN.push([c, CT[c] || ('제' + c + '장'), us.length, (i % 5) + 1, '']);
      B.PCL[c] = '제' + c + '장';
      B.PCR[c] = us[0] === us[us.length - 1] ? us[0] : us[0] + '~' + us[us.length - 1];
    });
    B.RANGE = chs.length ? '제' + chs[0] + '~' + chs[chs.length - 1] + '장' : '';
    B.VOL = '정리된 소방기술사'; B.TITLE = '암기카드';
    B.ID = B.D.map(function (d) { return d[0] + '|' + d[3].replace(/<[^>]*>/g, ''); });
    B.link = function (u) { var t = B.UT[u] || ''; return '<a href="/ch/' + u.split('-')[0] + '#u' + u + '">교재 ' + u + (t ? ' ' + esc(t) : '') + ' ↗</a>'; };
    // 사이트 암기 기록(mem)과 외움 표시를 맞춘다
    B.loadMem = function () { try { return B.memKey ? JSON.parse(localStorage.getItem(B.memKey) || '{}') || {} : {}; } catch (e) { return {}; } };
    B.saveMem = function (done, ID) {
      if (!B.memKey) return;
      var m = B.loadMem();
      ID.forEach(function (id, i) { var r = B.R[i]; if (r === undefined || r === null) return; if (done.has(id)) { if (!m[r]) m[r] = 1; } else delete m[r]; });
      try { localStorage.setItem(B.memKey, JSON.stringify(m)); } catch (e) {}
    };
    return B;
  }

  // 사이트 카드 글의 모양(분수·소제목·표 등)을 그대로 보이게: 사이트 /cards 의 CSS 가운데 카드 글이 쓰는 이름의 규칙만 가져와
  // 카드 답·질문 안으로 좁혀 넣는다. 색은 짙거나 옅은 색(글자·바탕)은 버리고(어둡게·밝게 화면 둘 다 보이게) 눈에 띄는 색만 남긴다.
  function siteCss(text, B) {
    var used = {};
    B.D.forEach(function (d) { (d[3] + d[4]).replace(/class="([^"]+)"/g, function (m, c) { c.split(/\s+/).forEach(function (k) { if (k) used[k] = 1; }); }); });
    delete used.bkli; delete used.bkx;
    if (!Object.keys(used).length) return '';
    var css = [];
    text.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, function (m, c) { css.push(c); });
    text.replace(/<link[^>]+rel=["']?stylesheet[^>]*>/gi, function (m) {
      var h = /href=["']?([^"' >]+)/.exec(m); if (!h) return;
      try { var x = new XMLHttpRequest(); x.open('GET', h[1], false); x.send(); if (x.status === 200) css.push(x.responseText); } catch (e) {}
    });
    if (!css.length || typeof CSSStyleSheet === 'undefined') return '';
    var sh = new CSSStyleSheet(), vars = {};
    try { sh.replaceSync(css.join('\n')); } catch (e) { return ''; }
    var all = [];
    (function walk(R) { for (var i = 0; i < R.length; i++) { var r = R[i]; if (r.cssRules && !r.selectorText) { if (!r.media || !/print/.test(r.media.mediaText)) walk(r.cssRules); } else if (r.selectorText) all.push(r); } })(sh.cssRules);
    all.forEach(function (r) { if (/^(:root|html|body)$/.test(r.selectorText.trim())) for (var i = 0; i < r.style.length; i++) { var n = r.style[i]; if (n.indexOf('--') === 0) vars[n] = r.style.getPropertyValue(n).trim(); } });
    var rv = function (v) { for (var k = 0; k < 5 && /var\(/.test(v); k++) v = v.replace(/var\((--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, function (m, n, f) { return vars[n] || f || ''; }); return v; };
    var lum = function (c) {
      var m = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c), h = /#([0-9a-f]{3,8})\b/i.exec(c), r, g, b;
      if (m) { r = +m[1]; g = +m[2]; b = +m[3]; } else if (h) { var x = h[1]; if (x.length < 6) x = x.split('').map(function (q) { return q + q; }).join(''); r = parseInt(x.substr(0, 2), 16); g = parseInt(x.substr(2, 2), 16); b = parseInt(x.substr(4, 2), 16); } else return -1;
      var sat = Math.max(r, g, b) - Math.min(r, g, b); return sat > 60 ? 0.5 : (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    };
    var KEEP = /^(display|flex|flex-direction|flex-wrap|align-items|justify-content|gap|vertical-align|text-align|font-size|font-weight|font-style|font-family|line-height|letter-spacing|white-space|word-break|padding|padding-\w+|margin|margin-\w+|width|min-width|max-width|height|position|top|bottom|left|right|transform|border(-\w+)*|border-collapse|border-spacing|overflow(-x)?|list-style(-type)?|text-decoration|color|opacity|fill|fill-opacity|stroke|stroke-width|stroke-dasharray|stroke-opacity|text-anchor|dominant-baseline|object-fit)$/;
    var out = [];
    all.forEach(function (r) {
      var sel = r.selectorText.split(',').map(function (x) { return x.trim(); }).filter(function (x) {
        var c = x.match(/\.[\w-]+/g); return c && c.every(function (k) { return used[k.slice(1)]; }) && !/^(html|body|:root)/.test(x);
      });
      if (!sel.length) return;
      var dec = [];
      var src = r.cssText.slice(r.cssText.indexOf('{') + 1, r.cssText.lastIndexOf('}'));
      src.split(/;(?![^(]*\))/).forEach(function (dl) {
        var c = dl.indexOf(':'); if (c < 0) return;
        var n = dl.slice(0, c).trim().toLowerCase(), v = rv(dl.slice(c + 1).replace(/!important/i, '').trim());
        if (!KEEP.test(n) || !v) return;
        if (/color$/.test(n) || /^border(-(top|bottom|left|right))?$/.test(n)) {
          var L = lum(v); if (L >= 0 && (L < 0.25 || L > 0.8)) { if (/color$/.test(n)) return; v = v.replace(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/i, 'currentColor'); }
        }
        dec.push(n + ':' + v);
      });
      if (dec.length) out.push(sel.map(function (x) { return '.card .a ' + x + ',.card .q ' + x + ',.hi ' + x; }).join(',') + '{' + dec.join(';') + '}');
    });
    var vk = Object.keys(vars); if (vk.length) out.unshift('.card .a svg,.hi svg{' + vk.map(function (k) { return k + ':' + rv(vars[k]); }).join(';') + '}');
    return out.join('\n');
  }
  window.BKconv = BKconv;

  // cards.html: 바로 읽어 BK 를 만든다(이 화면은 데이터가 있어야 그릴 수 있으므로 기다려서 읽음)
  if (/^\/bk\/cards\.html$/.test(location.pathname)) {
    var B = null, why = '';
    try {
      var x = new XMLHttpRequest(); x.open('GET', '/cards', false); x.send();
      if (x.status === 200) { B = BKconv(x.responseText); try { if (B && B.D && B.D.length) B.css = siteCss(x.responseText, B); } catch (e) {} } else why = '가져온 교재가 없습니다';
    } catch (e) { why = String(e); }
    if (!B || B.error || !B.D.length) {
      why = why || (B && B.error) || '카드가 0장입니다';
      B = { D: [], SAY: [], PN: [], R: [], UN: [], PCL: {}, PCR: {}, PL: { 1: '1단계', 2: '2단계', 3: '3단계' }, RANGE: '', VOL: '', TITLE: '암기카드', ID: [], link: function () { return ''; }, saveMem: function () {}, error: why };
    }
    // 외움 표시: 앱 기록 + 사이트 기록(mem)
    try {
      var k = 'fc_bk_done', have = JSON.parse(localStorage.getItem(k) || '[]'), m = B.loadMem ? B.loadMem() : {}, set = {};
      have.forEach(function (id) { set[id] = 1; });
      B.ID.forEach(function (id, i) { if (m[B.R[i]]) set[id] = 1; });
      localStorage.setItem(k, JSON.stringify(Object.keys(set)));
    } catch (e) {}
    window.BK = B;
    // 카드의 「교재 ↗」를 누르고 갔다가 뒤로 오면: 그 카드를 펼친 채로, 누를 때 보던 자리 그대로 보여 주고 잠깐 테를 두른다
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('#list .card a[href^="/ch/"], .hi a[href^="/ch/"]'); if (!a) return;
      var c = a.closest('.card'); if (!c) return; var an = c.querySelector('.a');
      try { sessionStorage.setItem('bk:ret', JSON.stringify({ id: c.dataset.id, off: c.getBoundingClientRect().top, open: !!(an && !an.hidden) })); } catch (x) {}
    }, true);
    function ret() {
      var r = null; try { r = JSON.parse(sessionStorage.getItem('bk:ret') || 'null'); sessionStorage.removeItem('bk:ret'); } catch (x) {}
      if (!r || !r.id) return;
      var mv = false; ['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(function (ev) { addEventListener(ev, function () { mv = true; }, { passive: true, once: true }); });
      var go = function () {
        if (mv) return null;
        var c = [].filter.call(document.querySelectorAll('#list .card'), function (x) { return x.dataset.id === r.id; })[0]; if (!c) return null;
        var an = c.querySelector('.a'); if (r.open && an && an.hidden) c.querySelector('.q').click();
        scrollTo(0, Math.max(0, c.getBoundingClientRect().top + scrollY - r.off)); return c;
      };
      setTimeout(function () { var c = go(); if (!c) return; c.classList.add('flash'); setTimeout(function () { c.classList.remove('flash'); }, 1800); setTimeout(go, 300); }, 650);
    }
    addEventListener('load', ret);
    addEventListener('pageshow', function (e) { if (e.persisted) ret(); });
    addEventListener('DOMContentLoaded', function () {
      var s = document.getElementById('bksub');
      if (s) s.textContent = B.error ? '카드를 읽지 못했습니다: ' + B.error : '웹 교재 암기카드 · ' + B.RANGE + ' · 카드 ' + B.D.length.toLocaleString() + '장';
      var st = document.createElement('style');
      st.textContent = 'html,body{max-width:100%;overflow-x:hidden}.card{min-width:0;max-width:100%}.card .a,.hi{max-width:100%;overflow-x:auto;overflow-y:hidden}.card .a img,.hi img{max-width:100%;height:auto}.card .a svg,.hi svg{max-width:100%;height:auto}html[data-theme="dark"] .card .a svg,html[data-theme="dark"] .hi svg,html[data-theme="dark"] .card .a img,html[data-theme="dark"] .hi img{filter:invert(.9) hue-rotate(180deg)}@media (prefers-color-scheme: dark){html:not([data-theme="light"]) .card .a svg,html:not([data-theme="light"]) .hi svg,html:not([data-theme="light"]) .card .a img,html:not([data-theme="light"]) .hi img{filter:invert(.9) hue-rotate(180deg)}}.card .a li>b:first-child,.card .a li>strong:first-child,.hi li>b:first-child,.hi li>strong:first-child{margin-right:.45em}' + '.card .a table,.hi table{border-collapse:collapse;margin:6px 0;font-size:.95em;max-width:100%}.card .a th,.card .a td,.hi th,.hi td{border:1px solid var(--line);padding:3px 8px;text-align:center}\n' + (B.css || '') + '\n.bkli{padding:4px 0;border-bottom:1px dashed var(--line)}.bkli:last-child{border-bottom:0}.bkx{margin-top:8px;padding-top:6px;border-top:1px solid var(--line);color:var(--muted);font-size:.95em}.sr svg,.card .a .sr svg,.hi .sr svg{filter:none!important;width:100%!important;height:100%!important;max-width:none!important}';
      document.head.appendChild(st);
      document.querySelectorAll('.rc[data-p="3"]').forEach(function (b) { if (B.PL && B.PL[3]) b.textContent = B.PL[3]; });
      if (!B.R || !B.PL || B.PL[1] === '카드') document.querySelectorAll('.rc').forEach(function (b) { if (b.dataset.p !== '1') b.hidden = true; else b.textContent = '전체'; });
    });
  }
})();
