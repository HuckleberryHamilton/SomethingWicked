// Build the static client into dist/. No bundler needed: the browser loads
// native ES modules. The build copies the three source roots into one tree,
// stamps a content hash for cache busting and the service worker, and reports
// the shipped size.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FINAL = path.join(ROOT, 'dist');
// Build next to dist/ and swap it in at the end, so a running server (which
// serves dist/ and picks up a new build by itself) never shows a half-built tree.
const OUT = path.join(ROOT, 'dist.next');

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(path.relative(base, p));
  }
  return out;
}

fs.rmSync(OUT, { recursive: true, force: true });
const files = [];
for (const [src, dst] of [['web', ''], ['client', 'client'], ['shared', 'shared']]) {
  for (const rel of walk(path.join(ROOT, src))) {
    const from = path.join(ROOT, src, rel);
    const to = path.join(OUT, dst, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    files.push(to);
  }
}

const hash = crypto.createHash('sha256');
for (const f of files.sort()) hash.update(fs.readFileSync(f));
const build = hash.digest('hex').slice(0, 10);
// The shard reads this to report which build it serves (/api/info, /healthz),
// so open pages can tell when the server has moved on and offer a reload.
fs.writeFileSync(path.join(OUT, 'build.json'), JSON.stringify({ build, at: new Date().toISOString() }) + '\n');

// Version every relative module import too. GitHub Pages lets browsers cache
// files for ten minutes, so without this the modules main.js imports could be
// served stale (or a mix of old and new) right after a deploy.
const spec = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g;
for (const f of files) {
  if (!f.endsWith('.js') || path.basename(f) === 'sw.js') continue;
  const src = fs.readFileSync(f, 'utf8');
  const out = src.replace(spec, (_, pre, q, p) => `${pre}${q}${p}?v=${build}${q}`);
  if (out !== src) fs.writeFileSync(f, out);
}
// Name every module the page will need up front. A browser finds a module's
// imports only once it has read it, so on a slow line a tree this deep costs a
// round trip for each layer; told at once, it fetches them side by side.
const needed = new Set();
(function follow(file) {
  if (needed.has(file)) return;
  needed.add(file);
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"?]+\.js)/g)) follow(path.resolve(path.dirname(file), m[1]));
})(path.join(OUT, 'client', 'main.js'));
const preload = [...needed].map((f) => `<link rel="modulepreload" href="./${path.relative(OUT, f).split(path.sep).join('/')}?v=${build}">`).join('\n');
const idx = path.join(OUT, 'index.html');
fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('./client/main.js', `./client/main.js?v=${build}`).replace('styles.css', `styles.css?v=${build}`).replace('</head>', () => `${preload}\n</head>`));

const sw = path.join(OUT, 'sw.js');
fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace('__BUILD__', build));

const OLD = path.join(ROOT, 'dist.old');
fs.rmSync(OLD, { recursive: true, force: true });
try {
  if (fs.existsSync(FINAL)) fs.renameSync(FINAL, OLD);
  fs.renameSync(OUT, FINAL);
} catch {
  // a file held open (Windows) can block the rename: fall back to replacing it
  fs.rmSync(FINAL, { recursive: true, force: true });
  fs.renameSync(OUT, FINAL);
}
fs.rmSync(OLD, { recursive: true, force: true });
const shipped = files.map((f) => path.join(FINAL, path.relative(OUT, f)));

let raw = 0, gz = 0, code = 0;
for (const f of shipped) {
  const b = fs.readFileSync(f);
  raw += b.length;
  gz += zlib.gzipSync(b, { level: 9 }).length;
  if (/\.(js|css|html)$/.test(f)) code += b.length;
}
const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log(`built dist/ · ${files.length} files · ${kb(raw)} raw (${kb(code)} code) · ${kb(gz)} gzipped · build ${build}`);
