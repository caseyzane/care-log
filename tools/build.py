# Rebuilds worker.js from src/ (server + app files) and stamps a version on app.js / style.css.
# Run from the repo root: python3 tools/build.py
import json, os, hashlib
src = open('worker.js').read()
api = open('src/functions/api/[[path]].js').read().replace('export async function onRequest', 'async function onRequest').replace('export async function runWeekly', 'async function runWeekly')
i = src.index('\nconst STATIC = ') + 1; e = src.index('\n', i)
old = json.loads(src[i + len('const STATIC = '):e].rstrip(';')); tail = src[e + 1:]
pub = 'src/public'
new = {k: (v if len(v) == 3 or not os.path.exists(pub + k) else [v[0], open(pub + k).read()]) for k, v in old.items() if k != '/version.txt'}
# old iPhones (iOS 12-13) can't read newer JavaScript, so serve app.js translated for Safari 12.
# Needs esbuild (npm i esbuild); set ESBUILD to its path. Without it the build stops rather than ship a version old phones can't open.
import subprocess, tempfile, shutil
_esb = os.environ.get('ESBUILD') or shutil.which('esbuild')
if not _esb: raise SystemExit('esbuild not found: npm i esbuild, then ESBUILD=path/to/esbuild python3 tools/build.py')
_out = os.path.join(tempfile.gettempdir(), 'app.compat.js')
subprocess.run([_esb, 'src/public/app.js', '--target=safari12', '--minify', '--log-level=error', '--outfile=' + _out], check=True)
new['/app.js'] = [new['/app.js'][0], open(_out).read()]
# smaller download: minified CSS too
_css = os.path.join(tempfile.gettempdir(), 'style.min.css')
subprocess.run([_esb, 'src/public/style.css', '--minify', '--target=safari12', '--log-level=error', '--outfile=' + _css], check=True)
new['/style.css'] = [new['/style.css'][0], open(_css).read()]
ver = hashlib.sha256((new['/app.js'][1] + new['/style.css'][1] + new['/sw.js'][1]).encode()).hexdigest()[:10]
new['/index.html'][1] = new['/index.html'][1].replace('href="/style.css"', f'href="/style.css?v={ver}"').replace('src="/app.js"', f'src="/app.js?v={ver}"')
assert f'?v={ver}' in new['/index.html'][1]
new['/version.txt'] = ['text/plain; charset=utf-8', ver]
open('worker.js', 'w').write(api + '\nconst STATIC = ' + json.dumps(new) + ';\n' + tail)
print('version', ver)
