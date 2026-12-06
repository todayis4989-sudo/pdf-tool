#!/usr/bin/env python3
"""사용자의 단답 카드 파일(예: 하권 단답.html)에서 화면·기능 코드만 꺼내
웹교재 앱의 암기카드 화면(assets/bk/cards.html)을 만든다.
카드 데이터·그림·인덱스·드라이브 링크는 모두 빼고, 카드 데이터는 앱이 휴대폰의 교재 묶음에서 읽어(BK) 넣는다.
쓰기: python3 make_cards_template.py <하권 단답.html> <출력 cards.html>"""
import re, sys

src, out = sys.argv[1], sys.argv[2]
L = open(src, encoding='utf-8-sig').read().split('\n')
R = []
def need(cond, what):
    if not cond: sys.exit('못 찾음: ' + what)

DATA = {  # 데이터 줄 → 앱 데이터
    'const D=[': 'const D=BK.D;', 'const PN=[': 'const PN=BK.PN;', 'const UN=[': 'const UN=BK.UN;',
    'const TAGS=[': 'const TAGS=[];', 'const KF={': 'const KF={};', 'const RANGE=': 'const RANGE=BK.RANGE;',
    'const VOL=': 'const VOL=BK.VOL,TITLE=BK.TITLE;', 'const PHM={': 'const PHM={"상":{},"하":{}};',
    'const PCL=': 'const PCL=BK.PCL;', 'const PCR=': 'const PCR=BK.PCR;', 'const IX=[': 'const IX=[];',
    'const AXF={': 'const AXF={};',
}
hit = set()
for s in L:
    if 'fonts.googleapis' in s or 'id="kit-bundle"' in s or re.match(r'<script type="text/plain" id="im-\d+"', s):
        continue
    k = next((k for k in DATA if s.startswith(k)), None)
    if k:
        R.append(DATA[k]); hit.add(k); continue
    if s.startswith('(function(){const SAY=['):
        i = s.index(",RK='"); s = '(function(){const SAY=BK.SAY' + s[i:]; hit.add('SAY')
    if s.startswith('const pgl0=pgl;pgl=function'):
        R.append(s); R.append('pgl=function(u){return BK.link(u)};'); hit.add('pgl'); continue
    R.append(s)
need(len(hit) == len(DATA) + 2, '데이터 줄 ' + str(set(DATA) - hit))
t = '\n'.join(R)

def rep(a, b, n=1):
    global t
    c = t.count(a)
    need(c == n if n else c > 0, a[:60] + ' (' + str(c) + ')')
    t = t.replace(a, b)

rep('<title>하권 단답</title>', '<title>암기카드 · 정리된 소방기술사</title>')
rep('<script>\nconst D=BK.D;', '<script src="/bk/say.js"></script>\n<script src="/bk/cards-data.js"></script>\n<script>\nconst D=BK.D;')
t, n = re.subn(r'<h1 class="hh">[^<]*</h1><p class="sub sm">[^<]*</p>',
              '<h1 class="hh">정리된 소방기술사</h1><p class="sub sm" id="bksub">암기카드</p>', t); need(n == 1, 'h1')
rep('<button class="btn" id="htheme"', '<a class="btn" href="/start.html" style="margin:8px 6px 0 0;display:inline-block;text-decoration:none">⌂ 교재 홈</a><button class="btn" id="htheme"')
t, n = re.subn(r'<img src="data:image/[^"]+"', '<img src="/me.img" onerror="this.style.visibility=\'hidden\'"', t); need(n == 1, 'mk img')
rep('<img id="hmk"', '<img id="hmk" onerror="this.style.visibility=\'hidden\'"')
rep('made by <b>꼬북이물대포', 'made for <b>꼬북이물대포', 0)
rep('fc_ha_', 'fc_bk_', 0)
rep('>파랑</button>', '>1단계</button>'); rep('>빨강</button>', '>2단계</button>'); rep('>보통</button>', '>3단계</button>')
rep("파랑·빨강·보통 중 하나 이상 고르세요.", "단계를 하나 이상 고르세요.")
rep("${d[2]===1?'파랑 매우 중요':d[2]===2?'빨강 중요':'보통'}", "${BK.PL[d[2]]}")
rep('pgl(d[5])', 'pgl(d[0])')
rep(' · p.${d[5]}', '')
rep("+'&project='+PID", '')
rep("'Claude 프로젝트의 새 대화를 열었습니다'", "'Claude 새 대화를 열었습니다'")
rep("const xs=idxHits(q,10),p=ptext(q,xs)", "const xs=bkHits(q,3),p=ptext(q,xs)")
# 외움 체크를 사이트 암기 기록(mem)에도 적는다
rep("const save=()=>{try{localStorage.setItem('fc_bk_done',JSON.stringify([...done]))}catch(e){}};",
    "const save=()=>{try{localStorage.setItem('fc_bk_done',JSON.stringify([...done]))}catch(e){}BK.saveMem(done,ID)};")
# Claude 질문: 인덱스 대신 질문 낱말이 많이 든 카드를 함께 보낸다
i = t.index('function ptext(q,xs){'); j = t.index('function copyT(t){')
t = t[:i] + r"""function bkHits(q,n){const W=q.toLowerCase().replace(/[?？!.,~·()\[\]{}"'“”‘’]/g,' ').split(/\s+/).map(w=>w.replace(/(은|는|이|가|을|를|의|에|와|과|란|이란|이야|에서|으로|로)$/,'')).filter(w=>w.length>=2);if(!W.length)return[];
 const sc=[];for(let i=0;i<D.length;i++){let s=0;const qt=D[i][3].replace(/<[^>]*>/g,'').replace(/\s+/g,'').toLowerCase();for(const w of W){if(hasW(i,w))s+=1;if(qt.includes(w))s+=1}if(s)sc.push([s,i])}
 return sc.sort((a,b)=>b[0]-a[0]).slice(0,n).map(x=>x[1])}
function ptext(q,xs){const L=['질문: '+q];
 if(xs.length)L.push('참고(『정리된 소방기술사』 웹 교재 암기카드):',...xs.map(i=>'- '+D[i][0]+' '+plain(D[i][3]).slice(0,60)));
 L.push('짧고 핵심만 답해 주세요. 교재 밖 내용은 근거(법령·NFPC/NFTC 등)를 밝혀 주세요.');return L.join('\n')}
""" + t[j:]
i = t.index('function refs(xs){'); j = t.index('function sendQ(q,where){')
t = t[:i] + r"""function refs(xs){if(!AR)return;if(!xs.length){AR.hidden=true;AR.innerHTML='';return}AR.hidden=false;
 AR.innerHTML='<p class="hrn">Claude에게 함께 보낸 카드 '+xs.length+'장 · 누르면 그 카드로</p>'+xs.map(i=>{const d=D[i];return `<button class="hi${d[2]===2?' p2':d[2]===3?' p3':''}" data-i="${i}" type="button"><span class="hu">${PCL[PN[i]]} · ${d[0]} ${esc(d[1])}</span><span class="hqq">${d[3]}</span></button>`}).join('');
 AR.onclick=e=>{const b=e.target.closest('.hi');if(b){const i=+b.dataset.i;openView({u:PN[i],id:ID[i],open:true})}}}
""" + t[j:]
# 앱 첫 화면에서 온 주소: #q=검색어 / #go=카드
rep("{const s=history.state;drawHome();\n if(s&&s.v)",
    "{const s=history.state;drawHome();const hh=location.hash;\n  if(/^#(q|go)=/.test(hh)){history.replaceState({h:1},'',location.pathname);const v=decodeURIComponent(hh.slice(4));if(hh[1]==='q')openView({u:0,q:v});else if(IDX.has(v)){const i=IDX.get(v);openView({u:PN[i],id:v,open:true})}else openView({u:0})}\n  else if(s&&s.v)")
rep('function copyT(t){', 'function copyT(t){if(window.App&&App.copyText)try{if(App.copyText(t))return true}catch(e){}')
rep('← PART 목록', '← 장 목록', 0)
t = re.sub(r'placeholder="카드 검색 \(쪽은 p\d+\)"', 'placeholder="카드 검색 (예: 연소범위)"', t)
t = re.sub(r'placeholder="검색 \(예: [^"]*\)"', 'placeholder="검색 (예: 연소범위)"', t)
need('base64,' not in t, '그림 남음')
need(len(t) < 400000, '너무 큼 ' + str(len(t)))

# 외움 숫자를 누르면 외운 카드만 보기(다시 누르면 전체) — 2026-12-06 사용자 요청
rep('hideDone=false, order=', 'hideDone=false, onlyDone=false, order=')
rep('if(hideDone&&done.has(ID[i]))continue;', 'if(hideDone&&done.has(ID[i]))continue; if(onlyDone&&!done.has(ID[i]))continue;')
rep("document.getElementById('count').textContent=n+'문항 · 외움 '+(CUR?ID.reduce((s,x,j)=>s+(PN[j]===CUR&&done.has(x)?1:0),0):done.size);", "{const ce=document.getElementById('count'),dn=(CUR?ID.reduce((s,x,j)=>s+(PN[j]===CUR&&done.has(x)?1:0),0):done.size);ce.textContent=onlyDone?'외운 카드 '+n+'장만 ✕':n+'문항 · 외움 '+dn;ce.classList.toggle('on',onlyDone);ce.title=onlyDone?'누르면 전체 카드':'누르면 외운 카드만';}")
rep("getElementById('hide').onclick=e=>{hideDone=!hideDone;", "getElementById('count').onclick=()=>{onlyDone=!onlyDone;if(onlyDone&&hideDone){hideDone=false;document.getElementById('hide').textContent='외운 것 숨기기'}render();{const tb=document.querySelector('.tts');if(tb)scrollTo(0,Math.min(scrollY,tb.getBoundingClientRect().top+scrollY))}};\ndocument.getElementById('hide').onclick=e=>{if(!hideDone&&onlyDone)onlyDone=false;hideDone=!hideDone;")
rep("unit='';setOpts();sel.value='';", "unit='';onlyDone=false;setOpts();sel.value='';")
rep('.count{font-family:var(--f-mono);font-size:12px;color:var(--muted);margin-left:auto;font-variant-numeric:tabular-nums}', '.count{font-family:var(--f-mono);font-size:12px;color:var(--muted);margin-left:auto;font-variant-numeric:tabular-nums;cursor:pointer;padding:5px 9px;border:1px solid var(--line);border-radius:999px;-webkit-tap-highlight-color:transparent}.count.on{color:var(--blue);border-color:var(--blue);font-weight:700}')
open(out, 'w', encoding='utf-8').write(t)
print('ok', len(t))
