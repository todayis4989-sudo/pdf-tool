"""sw.js 를 생성한다: 앱의 모든 파일을 오프라인 캐시 목록에 넣고, 내용 해시로 버전을 정한다."""
import hashlib, os, json
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
skip_dirs = {'tools', '.git', 'android'}  # android: APK 만들기용 원본(웹 앱 파일 아님)
files = []
for d, ds, fs in os.walk(root):
    ds[:] = sorted(x for x in ds if x not in skip_dirs)
    for f in sorted(fs):
        rel = os.path.relpath(os.path.join(d, f), root).replace(os.sep, '/')
        if rel in ('sw.js',) or rel.endswith(('.map', '.md')) and not rel.endswith('LICENSE.md') or rel.startswith('README'):
            continue
        files.append(rel)
h = hashlib.sha256()
for f in files:
    h.update(f.encode()); h.update(open(os.path.join(root, f), 'rb').read())
h.update(open(os.path.join(root, 'tools', 'sw.template.js'), 'rb').read())  # 서비스 워커 자체가 바뀌어도 새 버전
version = h.hexdigest()[:12]
def fhash(rel):
    return hashlib.sha256(open(os.path.join(root, rel), 'rb').read()).hexdigest()[:16]
# [주소, 내용 해시] — 서비스 워커가 바뀐 파일만 새로 받는 데 쓴다
assets = [['./', fhash('index.html')]] + [[f, fhash(f)] for f in files if f != 'index.html'] + [['index.html', fhash('index.html')]]
tpl = open(os.path.join(root, 'tools', 'sw.template.js'), encoding='utf-8').read()
out = tpl.replace('__VERSION__', version).replace('__ASSETS__', json.dumps(assets, ensure_ascii=False, separators=(',', ':')).replace('],[', '],\n['))
open(os.path.join(root, 'sw.js'), 'w', encoding='utf-8').write(out)
print('version', version, 'files', len(assets))
