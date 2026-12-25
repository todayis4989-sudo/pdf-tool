/* mp4cut.js — 영상(MP4·MOV·M4V·3GP)을 다시 인코딩하지 않고 키프레임 자리에서 잘라, 조각마다 정해 준 용량 이하로 나눈다.
 *
 * 왜 이렇게 하나: 영상을 바이트로만 자르면 첫 조각 말고는 재생되지 않는다(목차 'moov' 상자가 한 곳에만 있으므로).
 * 그래서 조각마다 목차를 새로 만들고, 영상 데이터(mdat)는 원본 파일의 해당 부분을 그대로 이어 붙인다.
 * 화질 손실이 없고, 원본을 통째로 메모리에 올리지 않는다(결과는 원본 File 조각들을 가리키는 Blob).
 * 자르는 자리는 영상의 키프레임(그 자리부터 혼자 재생이 시작될 수 있는 장면)이어야 하므로 조각은 한도 '이하'가 된다.
 *
 * 형식 근거: ISO/IEC 14496-12(ISO 기반 미디어 파일 형식) — moov/trak/mdia/minf/stbl 상자 구조와
 * stts·ctts·stss·stsz·stsc·stco·co64·elst 표.
 *
 * window.Mp4Cut = { open(file) → info, plan(info, limit) → 조각 목록, build(info, piece) → Blob }
 */
(function () {
  'use strict';
  const T = (u8, p) => String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]);
  const err = (m) => Object.assign(new Error(m), { user: true });

  /* ---------- 읽기 ---------- */
  async function readU8(file, pos, len) { return new Uint8Array(await file.slice(pos, pos + len).arrayBuffer()); }

  // 파일 맨 위 상자들: [{type, pos, size, hdr}]
  async function topBoxes(file) {
    const out = [];
    let pos = 0;
    while (pos + 8 <= file.size) {
      const h = await readU8(file, pos, 16);
      const v = new DataView(h.buffer);
      let size = v.getUint32(0), hdr = 8;
      const type = T(h, 4);
      if (size === 1) { size = Number(v.getBigUint64(8)); hdr = 16; }
      else if (size === 0) size = file.size - pos;
      if (size < hdr) throw err('영상 파일 구조가 깨져 있습니다.');
      out.push({ type, pos, size, hdr });
      pos += size;
    }
    return out;
  }

  // 상자 안의 하위 상자들
  function kids(u8, start, end) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [];
    let p = start;
    while (p + 8 <= end) {
      let size = v.getUint32(p), h = 8;
      if (size === 1) { size = Number(v.getBigUint64(p + 8)); h = 16; } else if (size === 0) size = end - p;
      if (size < h || p + size > end) break;
      out.push({ type: T(u8, p + 4), s: p, h, e: p + size });
      p += size;
    }
    return out;
  }
  const find = (list, t) => list.find((b) => b.type === t);

  function parseTrak(m, mv, tk) {
    const tkids = kids(m, tk.s + tk.h, tk.e);
    const tkhd = find(tkids, 'tkhd'), mdia = find(tkids, 'mdia'), edts = find(tkids, 'edts');
    if (!tkhd || !mdia) return null;
    const mk = kids(m, mdia.s + mdia.h, mdia.e);
    const mdhd = find(mk, 'mdhd'), hdlr = find(mk, 'hdlr'), minf = find(mk, 'minf');
    if (!mdhd || !hdlr || !minf) return null;
    const handler = T(m, hdlr.s + hdlr.h + 8);
    const mdv = m[mdhd.s + mdhd.h];
    const timescale = mv.getUint32(mdhd.s + mdhd.h + (mdv === 1 ? 20 : 12));
    const nk = kids(m, minf.s + minf.h, minf.e);
    const stbl = find(nk, 'stbl');
    if (!stbl || !timescale) return null;
    const sk = kids(m, stbl.s + stbl.h, stbl.e);
    const box = (t) => find(sk, t);
    const stsd = box('stsd'), stts = box('stts'), stsc = box('stsc');
    const stsz = box('stsz') || box('stz2'), stco = box('stco') || box('co64');
    if (!stsd || !stts || !stsc || !stsz || !stco) return null;

    // 표본(프레임) 크기
    let n, sizes;
    if (stsz.type === 'stsz') {
      const p = stsz.s + stsz.h + 4, fixed = mv.getUint32(p);
      n = mv.getUint32(p + 4); sizes = new Uint32Array(n);
      if (fixed) sizes.fill(fixed); else for (let i = 0; i < n; i++) sizes[i] = mv.getUint32(p + 8 + i * 4);
    } else {
      const p = stsz.s + stsz.h + 4, fs = m[p + 3];
      n = mv.getUint32(p + 4); sizes = new Uint32Array(n);
      for (let i = 0; i < n; i++) {
        if (fs === 16) sizes[i] = mv.getUint16(p + 8 + i * 2);
        else if (fs === 8) sizes[i] = m[p + 8 + i];
        else sizes[i] = (m[p + 8 + (i >> 1)] >> ((i & 1) ? 0 : 4)) & 15;
      }
    }
    if (!n) return null;

    // 재생 시각(dts)과 길이
    const dts = new Float64Array(n), dur = new Uint32Array(n);
    {
      const p = stts.s + stts.h + 4, cnt = mv.getUint32(p);
      let i = 0, t = 0;
      for (let k = 0; k < cnt && i < n; k++) {
        const c = mv.getUint32(p + 4 + k * 8), d = mv.getUint32(p + 8 + k * 8);
        for (let j = 0; j < c && i < n; j++, i++) { dts[i] = t; dur[i] = d; t += d; }
      }
      for (; i < n; i++) { dts[i] = t; dur[i] = 0; }
    }
    // 표시 시각 차이(B 프레임)
    let cto = null;
    const ctts = box('ctts');
    if (ctts) {
      cto = new Int32Array(n);
      const p = ctts.s + ctts.h + 4, cnt = mv.getUint32(p);
      let i = 0;
      for (let k = 0; k < cnt && i < n; k++) {
        const c = mv.getUint32(p + 4 + k * 8), o = mv.getInt32(p + 8 + k * 8);
        for (let j = 0; j < c && i < n; j++, i++) cto[i] = o;
      }
    }
    // 키프레임
    let sync = null;
    const stss = box('stss');
    if (stss) {
      sync = new Uint8Array(n);
      const p = stss.s + stss.h + 4, cnt = mv.getUint32(p);
      for (let k = 0; k < cnt; k++) { const ix = mv.getUint32(p + 4 + k * 4) - 1; if (ix >= 0 && ix < n) sync[ix] = 1; }
    }
    // 파일 안 위치: 덩어리(chunk) 시작 위치 + 덩어리 안 순서
    const off = new Float64Array(n), sdi = new Uint32Array(n);
    {
      const cp = stco.s + stco.h + 4, nch = mv.getUint32(cp), big = stco.type === 'co64';
      const chunkOff = (c) => (big ? Number(mv.getBigUint64(cp + 4 + c * 8)) : mv.getUint32(cp + 4 + c * 4));
      const sp = stsc.s + stsc.h + 4, ne = mv.getUint32(sp);
      let i = 0;
      for (let k = 0; k < ne && i < n; k++) {
        const first = mv.getUint32(sp + 4 + k * 12) - 1, spc = mv.getUint32(sp + 8 + k * 12), d = mv.getUint32(sp + 12 + k * 12);
        const last = k + 1 < ne ? mv.getUint32(sp + 4 + (k + 1) * 12) - 1 : nch;
        for (let c = first; c < last && i < n; c++) {
          let o = chunkOff(c);
          for (let j = 0; j < spc && i < n; j++, i++) { off[i] = o; sdi[i] = d; o += sizes[i]; }
        }
      }
      if (i < n) throw err('영상 목차(표본 위치 표)가 모자랍니다. 파일이 덜 저장되었거나 깨졌을 수 있습니다.');
    }
    // 편집 목록: 첫 '실제' 편집의 시작 위치(B 프레임 지연 보정 등)만 이어 쓴다
    let mediaTime = null;
    if (edts) {
      const elst = find(kids(m, edts.s + edts.h, edts.e), 'elst');
      if (elst) {
        const ev = m[elst.s + elst.h], p = elst.s + elst.h + 4, cnt = mv.getUint32(p);
        for (let k = 0; k < cnt; k++) {
          const mt = ev === 1 ? Number(mv.getBigInt64(p + 4 + k * 20 + 8)) : mv.getInt32(p + 4 + k * 12 + 4);
          if (mt >= 0) { mediaTime = mt; break; }
        }
      }
    }
    return {
      handler, timescale, n, sizes, dts, dur, cto, sync, off, sdi, mediaTime,
      raw: { tkhd: m.slice(tkhd.s, tkhd.e), mdhd: m.slice(mdhd.s, mdhd.e), hdlr: m.slice(hdlr.s, hdlr.e), stsd: m.slice(stsd.s, stsd.e),
        minfOther: nk.filter((b) => b.type !== 'stbl').map((b) => m.slice(b.s, b.e)) },
      end: dts[n - 1] + dur[n - 1],
    };
  }

  async function open(file) {
    const tops = await topBoxes(file);
    const moovB = find(tops, 'moov');
    if (tops.some((b) => b.type === 'moof')) throw err('조각 형식(fragmented) MP4는 아직 지원하지 않습니다.');
    if (!moovB) throw err('MP4·MOV 영상이 아니거나 목차(moov)가 없는 파일입니다. (갤럭시·아이폰으로 찍은 MP4·MOV는 됩니다)');
    if (moovB.size > 512 * 1048576) throw err('영상 목차가 너무 큽니다.');
    const m = await readU8(file, moovB.pos, moovB.size);
    const mv = new DataView(m.buffer);
    const mk = kids(m, moovB.hdr, m.length);
    const mvhd = find(mk, 'mvhd');
    if (!mvhd) throw err('영상 목차에 mvhd 가 없습니다.');
    const movieScale = mv.getUint32(mvhd.s + mvhd.h + (m[mvhd.s + mvhd.h] === 1 ? 20 : 12));
    const tracks = [];
    for (const tk of mk.filter((b) => b.type === 'trak')) {
      const t = parseTrak(m, mv, tk);
      if (t && (t.handler === 'vide' || t.handler === 'soun')) tracks.push(t);
    }
    if (!tracks.length) throw err('영상·소리 트랙을 찾지 못했습니다.');
    const ftypB = find(tops, 'ftyp');
    const ftyp = ftypB ? await readU8(file, ftypB.pos, ftypB.size) : new Uint8Array(0);
    const ref = tracks.find((t) => t.handler === 'vide') || tracks[0];
    const keys = []; // 기준 트랙의 키프레임 시각(초)
    for (let i = 0; i < ref.n; i++) if (!ref.sync || ref.sync[i]) keys.push(ref.dts[i] / ref.timescale);
    const duration = Math.max(...tracks.map((t) => t.end / t.timescale));
    const vt = tracks.find((t) => t.handler === 'vide');
    let width = 0, height = 0;
    if (vt) { const tv = new DataView(vt.raw.tkhd.buffer); width = tv.getUint32(vt.raw.tkhd.length - 8) / 65536; height = tv.getUint32(vt.raw.tkhd.length - 4) / 65536;
      if (tv.getInt32(vt.raw.tkhd.length - 44) === 0) [width, height] = [height, width]; } // 세로로 돌려 보는 영상(회전 행렬 a=0)
    // 트랙마다 크기 누계(시각 → 바이트 어림에 씀)
    for (const t of tracks) { t.cum = new Float64Array(t.n + 1); for (let i = 0; i < t.n; i++) t.cum[i + 1] = t.cum[i] + t.sizes[i]; }
    return { file, ftyp, mvhd: m.slice(mvhd.s, mvhd.e), movieScale, tracks, keys, duration, width, height, hasVideo: !!vt };
  }

  // 시각(초) t 이상인 첫 표본 번호
  function lower(t, sec) {
    let lo = 0, hi = t.n;
    const x = sec * t.timescale;
    while (lo < hi) { const md = (lo + hi) >> 1; if (t.dts[md] < x - 1e-9) lo = md + 1; else hi = md; }
    return lo;
  }
  const range = (t, a, b) => [a === -Infinity ? 0 : lower(t, a), b === Infinity ? t.n : lower(t, b)];

  /* ---------- 쓰기 ---------- */
  function be32(v, x, p) { v.setUint32(p, x >>> 0); }
  function box(type, ...parts) {
    let len = 8; for (const p of parts) len += p.length;
    const u = new Uint8Array(len), v = new DataView(u.buffer);
    be32(v, len, 0); for (let i = 0; i < 4; i++) u[4 + i] = type.charCodeAt(i);
    let o = 8; for (const p of parts) { u.set(p, o); o += p.length; }
    return u;
  }
  function table(type, version, entries, width, write) { // 전체 상자(fullbox) + 개수 + 항목들
    const u = new Uint8Array(8 + entries * width), v = new DataView(u.buffer);
    u[0] = version; be32(v, entries, 4); write(v, 8);
    return box(type, u);
  }
  function rle(arr) { const out = []; for (let i = 0; i < arr.length; i++) { const l = out[out.length - 1]; if (l && l[1] === arr[i]) l[0]++; else out.push([1, arr[i]]); } return out; }
  function setDur(raw, kind, value) { // tkhd·mdhd·mvhd 복사본의 길이 칸 고치기
    const u = raw.slice(), v = new DataView(u.buffer), h = 8, ver = u[h];
    const p = kind === 'tkhd' ? h + 4 + (ver === 1 ? 24 : 16) : h + 4 + (ver === 1 ? 20 : 12);
    if (ver === 1) v.setBigUint64(p, BigInt(Math.round(value))); else be32(v, Math.min(0xffffffff, Math.round(value)), p);
    return u;
  }

  // 조각 하나의 파일 구성: { parts: Blob 조각들, size }
  function build(info, piece) {
    const { file, tracks, movieScale } = info;
    const sel = [];
    tracks.forEach((t, ti) => { const [a, b] = range(t, piece.t0, piece.t1); if (b > a) sel.push({ t, ti, a, b }); });
    if (!sel.length) throw err('빈 조각이 생겼습니다.');
    // mdat 안 순서: 원본 파일 안 순서 그대로(영상·소리가 섞여 있는 배치를 유지)
    const order = [];
    for (const s of sel) for (let i = s.a; i < s.b; i++) order.push([s.t.off[i], sel.indexOf(s), i]);
    order.sort((x, y) => x[0] - y[0]);
    // 덩어리(같은 트랙이 이어지는 묶음) 만들기 + 원본에서 가져올 바이트 구간
    for (const s of sel) { s.chunks = []; } // [새 위치(mdat 안), 표본 수, 표본 설명 번호]
    const ranges = [];
    let pos = 0, cur = null;
    for (const [o, si, i] of order) {
      const s = sel[si], size = s.t.sizes[i], d = s.t.sdi[i];
      if (!cur || cur.si !== si || cur.d !== d) { cur = { si, d, c: [pos, 0, d] }; s.chunks.push(cur.c); }
      cur.c[1]++;
      const r = ranges[ranges.length - 1];
      if (r && r[1] === o) r[1] += size; else ranges.push([o, o + size]);
      pos += size;
    }
    const payload = pos;
    const big = payload + 1048576 > 0xffffffff;
    const mdatHdr = big ? 16 : 8;

    const moov = (base) => {
      let maxDur = 0;
      const traks = sel.map((s) => {
        const t = s.t, cnt = s.b - s.a;
        const durs = new Uint32Array(cnt);
        for (let k = 0; k < cnt; k++) durs[k] = t.dur[s.a + k];
        const mdDur = durs.reduce((x, y) => x + y, 0);
        const tkDur = mdDur * movieScale / t.timescale;
        maxDur = Math.max(maxDur, tkDur);
        const stts = rle(durs);
        const parts = [t.raw.stsd, table('stts', 0, stts.length, 8, (v, p) => stts.forEach(([c, d], k) => { be32(v, c, p + k * 8); be32(v, d, p + k * 8 + 4); }))];
        if (t.cto) {
          const c = rle(t.cto.subarray(s.a, s.b)), neg = c.some(([, o]) => o < 0);
          parts.push(table('ctts', neg ? 1 : 0, c.length, 8, (v, p) => c.forEach(([n, o], k) => { be32(v, n, p + k * 8); v.setInt32(p + k * 8 + 4, o); })));
        }
        if (t.sync) {
          const ks = []; for (let i = s.a; i < s.b; i++) if (t.sync[i]) ks.push(i - s.a + 1);
          parts.push(table('stss', 0, ks.length, 4, (v, p) => ks.forEach((x, k) => be32(v, x, p + k * 4))));
        }
        { // stsz
          const u = new Uint8Array(12 + cnt * 4), v = new DataView(u.buffer);
          be32(v, cnt, 8); for (let k = 0; k < cnt; k++) be32(v, t.sizes[s.a + k], 12 + k * 4);
          parts.push(box('stsz', u));
        }
        { // stsc: [첫 덩어리 번호, 덩어리당 표본 수, 표본 설명 번호] — 같은 값이 이어지면 한 줄로
          const e = [];
          s.chunks.forEach(([, spc, d], k) => { const l = e[e.length - 1]; if (!l || l[1] !== spc || l[2] !== d) e.push([k + 1, spc, d]); });
          parts.push(table('stsc', 0, e.length, 12, (v, p) => e.forEach(([f, n, d], k) => { be32(v, f, p + k * 12); be32(v, n, p + k * 12 + 4); be32(v, d, p + k * 12 + 8); })));
        }
        if (big) parts.push(table('co64', 0, s.chunks.length, 8, (v, p) => s.chunks.forEach(([o], k) => v.setBigUint64(p + k * 8, BigInt(base + o)))));
        else parts.push(table('stco', 0, s.chunks.length, 4, (v, p) => s.chunks.forEach(([o], k) => be32(v, base + o, p + k * 4))));
        const stbl = box('stbl', ...parts);
        const minf = box('minf', ...t.raw.minfOther, stbl);
        const mdia = box('mdia', setDur(t.raw.mdhd, 'mdhd', mdDur), t.raw.hdlr, minf);
        const tk = [setDur(t.raw.tkhd, 'tkhd', tkDur)];
        if (t.mediaTime !== null) {
          const v1 = tkDur > 0xffffffff || t.mediaTime > 0x7fffffff;
          tk.push(box('edts', table('elst', v1 ? 1 : 0, 1, v1 ? 20 : 12, (v, p) => {
            if (v1) { v.setBigUint64(p, BigInt(Math.round(tkDur))); v.setBigInt64(p + 8, BigInt(t.mediaTime)); v.setUint32(p + 16, 0x10000); }
            else { be32(v, Math.round(tkDur), p); v.setInt32(p + 4, t.mediaTime); be32(v, 0x10000, p + 8); }
          })));
        }
        return box('trak', ...tk, mdia);
      });
      return box('moov', setDur(info.mvhd, 'mvhd', maxDur), ...traks);
    };
    const len = moov(0).length; // 길이는 위치 값과 상관없으므로 먼저 재고
    const base = info.ftyp.length + len + mdatHdr;
    const mv = moov(base);
    const hdr = new Uint8Array(mdatHdr), hv = new DataView(hdr.buffer);
    if (big) { be32(hv, 1, 0); hdr.set([109, 100, 97, 116], 4); hv.setBigUint64(8, BigInt(payload + 16)); }
    else { be32(hv, payload + 8, 0); hdr.set([109, 100, 97, 116], 4); }
    const parts = [info.ftyp, mv, hdr, ...ranges.map(([a, b]) => file.slice(a, b))];
    return { blob: new Blob(parts, { type: /\.mov$/i.test(file.name) ? 'video/quicktime' : 'video/mp4' }), size: info.ftyp.length + mv.length + mdatHdr + payload };
  }

  /* ---------- 자를 자리 정하기 ----------
   * 키프레임마다 '여기서 자르면 이 조각 크기는?'을 어림하고(표본 크기 합 + 목차 어림), 한도 안에서 가장 멀리 간다.
   * 실제로 만들어 크기를 잰 뒤 넘으면 한 키프레임씩 물러난다 → 결과 파일은 한도를 넘지 않는다
   * (단, 키프레임 사이 한 구간만으로 한도를 넘으면 그 구간 혼자 한 조각으로 하고 oversize 로 알린다). */
  function plan(info, limit, onProg) {
    const { tracks, keys } = info;
    const est = (a, b) => {
      let bytes = info.ftyp.length + info.mvhd.length + 2048, n = 0;
      for (const t of tracks) {
        const [i, j] = range(t, a, b);
        bytes += t.cum[j] - t.cum[i]; n += j - i;
        bytes += t.raw.stsd.length + t.raw.tkhd.length + 400;
      }
      return bytes + n * 20;
    };
    const pieces = [], oversize = [];
    let s = 0; // 시작 키프레임 번호
    while (s < keys.length) {
      const t0 = s === 0 ? -Infinity : keys[s];
      let lo = s + 1, hi = keys.length, best = s + 1; // e: 다음 조각 시작 키프레임(keys.length = 끝까지)
      const tEnd = (e) => (e >= keys.length ? Infinity : keys[e]);
      while (lo <= hi) { const md = (lo + hi) >> 1; if (est(t0, tEnd(md)) <= limit) { best = md; lo = md + 1; } else hi = md - 1; }
      let e = best, out;
      for (;;) {
        out = build(info, { t0, t1: tEnd(e) });
        if (out.size <= limit || e === s + 1) break;
        e--;
      }
      if (out.size > limit) oversize.push(pieces.length + 1);
      pieces.push({ t0, t1: tEnd(e), size: out.size, blob: out.blob,
        start: s === 0 ? 0 : keys[s], end: e >= keys.length ? info.duration : keys[e] });
      s = e;
      if (onProg) onProg(Math.min(s, keys.length), keys.length);
    }
    return { pieces, oversize };
  }

  window.Mp4Cut = { open, plan, build };
})();
