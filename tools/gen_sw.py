"""sw.js 를 생성한다: 앱의 모든 파일을 오프라인 캐시 목록에 넣고, 내용 해시로 버전을 정한다."""
import hashlib, os, json
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
skip_dirs = {'tools', '.git'}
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
version = h.hexdigest()[:12]
assets = ['./'] + [f for f in files if f != 'index.html'] + ['index.html']
tpl = open(os.path.join(root, 'tools', 'sw.template.js'), encoding='utf-8').read()
out = tpl.replace('__VERSION__', version).replace('__ASSETS__', json.dumps(assets, ensure_ascii=False, indent=0))
open(os.path.join(root, 'sw.js'), 'w', encoding='utf-8').write(out)
print('version', version, 'files', len(assets))
