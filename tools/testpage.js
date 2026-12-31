// A playable test copy of the built client, for trying a change on a phone
// before it goes live.
//   npm run build && node tools/testpage.js <folder>
// The copy may sit on the same site as the live game, so it is kept apart
// from it: its own names in the browser's storage (it never writes the live
// ones), no service worker, no look for the live server, hidden from search
// engines. A small Test tab sets the level and calling and calls up foes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'testdist'));
if (!process.argv[2]) console.log('no folder given: using ' + OUT);
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length && !fs.existsSync(path.join(OUT, '.testpage'))) throw new Error(OUT + ' holds something that is not a test page');
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'dist'), OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, '.testpage'), 'made by SomethingWicked tools/testpage.js\n');
for (const f of ['sw.js', 'manifest.webmanifest']) fs.rmSync(path.join(OUT, f), { force: true });

/** Change a file, and fail loudly if what was to change is not there. */
function edit(rel, pairs) {
  const f = path.join(OUT, rel);
  let s = fs.readFileSync(f, 'utf8');
  for (const [a, b] of pairs) {
    if (!(a instanceof RegExp ? a.test(s) : s.includes(a))) throw new Error(`${rel}: nothing matches ${a}`);
    s = s.replace(a, () => b);
  }
  fs.writeFileSync(f, s);
}
edit('client/store.js', [["const PREFIX = 'wh.';", "const PREFIX = 'whtest.';"]]);
edit('client/main.js', [
  ["if (!url && !params.has('offline')) url = await probeServer();", ''],
  ["let url = params.get('server');", "let url = '';"],
  [/if \(!url && !params\.has\('offline'\)\) await landing\([^\n]*\n/, '\n'],
  ["navigator.serviceWorker.register('./sw.js').catch(() => {});", ''],
]);
edit('client/ui/vessel.js', [["sessionStorage.getItem('sw.ribbon')", "sessionStorage.getItem('swtest.ribbon')"], ["sessionStorage.setItem('sw.ribbon'", "sessionStorage.setItem('swtest.ribbon'"]]);
fs.copyFileSync(path.join(ROOT, 'tools/testpanel.js'), path.join(OUT, 'client/testpanel.js'));
const build = JSON.parse(fs.readFileSync(path.join(OUT, 'build.json'), 'utf8')).build;
edit('index.html', [
  ['<head>', '<head>\n<meta name="robots" content="noindex, nofollow">'],
  [/<title>[^<]*<\/title>/, '<title>SomethingWicked: test build</title>'],
  [/<link rel="manifest"[^>]*>/, ''],
  [/(id="rev"[^>]*>)rev(\d+)</, 'id="rev">rev18 test<'],
  ['</body>', `<script type="module" src="./client/testpanel.js?v=${build}"></script>\n</body>`],
]);
// the panel must share the game's own modules, so it names them the same way
const spec = /(\bfrom\s*)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g;
const panel = path.join(OUT, 'client/testpanel.js');
fs.writeFileSync(panel, fs.readFileSync(panel, 'utf8').replace(spec, (_, a, q, p) => `${a}${q}${p}?v=${build}${q}`));
console.log(`test page in ${OUT} · build ${build}`);
