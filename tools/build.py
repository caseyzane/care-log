# Rebuilds worker.src.js from the app source and stamps a version on app.js / style.css.
import json, os, hashlib
src = open('worker.src.js').read()
api = open('/home/claude/carelog/functions/api/[[path]].js').read().replace('export async function onRequest', 'async function onRequest').replace('export async function runWeekly', 'async function runWeekly')
i = src.index('const STATIC = '); e = src.index('\n', i)
old = json.loads(src[i + len('const STATIC = '):e].rstrip(';')); tail = src[e + 1:]
pub = '/home/claude/carelog/public'
new = {k: (v if len(v) == 3 or not os.path.exists(pub + k) else [v[0], open(pub + k).read()]) for k, v in old.items() if k != '/version.txt'}
ver = hashlib.sha256((new['/app.js'][1] + new['/style.css'][1] + new['/sw.js'][1]).encode()).hexdigest()[:10]
new['/index.html'][1] = new['/index.html'][1].replace('href="/style.css"', f'href="/style.css?v={ver}"').replace('src="/app.js"', f'src="/app.js?v={ver}"')
assert f'?v={ver}' in new['/index.html'][1]
new['/version.txt'] = ['text/plain; charset=utf-8', ver]
open('worker.src.js', 'w').write(api + '\nconst STATIC = ' + json.dumps(new) + ';\n' + tail)
print('version', ver)
