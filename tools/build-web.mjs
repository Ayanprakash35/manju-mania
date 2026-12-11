// Static web build for hosting (Vercel): everything the game loads, in dist/.
//   npm run build   ->  dist/index.html, dist/src, dist/public, dist/vendor (three + three-mesh-bvh)
// The game imports three.js through an import map pointing into node_modules; static hosts don't serve
// node_modules, so the libraries are copied to dist/vendor and the import map is rewritten to match.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'dist');
const skip = new Set(['public/debug.glb']);                    // local debugging only
const skipRe = /_albedo\.png$|\.DS_Store$/;                   // textures are embedded in the GLBs

fs.rmSync(out, { recursive: true, force: true });
const copy = (rel, to = rel) => {
  const src = path.join(root, rel), dst = path.join(out, to);
  if (skip.has(rel) || skipRe.test(rel)) return;
  const st = fs.statSync(src);
  if (st.isDirectory()) { for (const f of fs.readdirSync(src)) copy(path.join(rel, f), path.join(to, f)); return; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
};

copy('src');
copy('public');
copy('node_modules/three/build/three.module.js', 'vendor/three/build/three.module.js');
copy('node_modules/three/examples/jsm', 'vendor/three/examples/jsm');
copy('node_modules/three-mesh-bvh/build/index.module.js', 'vendor/three-mesh-bvh/build/index.module.js');

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const before = html;
html = html.replaceAll('./node_modules/three/build/', './vendor/three/build/')
  .replaceAll('./node_modules/three/examples/jsm/', './vendor/three/examples/jsm/')
  .replaceAll('./node_modules/three-mesh-bvh/build/', './vendor/three-mesh-bvh/build/');
if (html === before || html.includes('node_modules')) throw new Error('index.html import map not rewritten');
// building.glb is stored gzipped (Cloudflare doesn't compress .glb; src/loadglb.js unzips it in the browser), and the
// build's version goes into the page so repeat visits hit the browser cache instead of downloading 4 MB again
const zlib = await import('node:zlib'), crypto = await import('node:crypto');
const hash = crypto.createHash('sha1');
const gz = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) gz(p); else if (f === 'building.glb') {   // the 20 MB one; the characters (~0.2 MB each) load as they are
  const raw = fs.readFileSync(p); hash.update(raw); fs.writeFileSync(p + '.gz', zlib.gzipSync(raw, { level: 9 })); } } };   // the plain one stays, as the fallback
gz(path.join(out, 'public'));
for (const f of ['src', 'public']) (function h(d) { for (const x of fs.readdirSync(d).sort()) { const p = path.join(d, x); if (fs.statSync(p).isDirectory()) h(p); else if (!x.endsWith('.gz')) hash.update(fs.readFileSync(p)); } })(path.join(out, f));
const build = hash.digest('hex').slice(0, 10);
// every import between our own modules gets ?v=<build> (three.js in vendor/ never changes, so it stays as it is)
const vers = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) vers(p); else if (f.endsWith('.js')) {
  const t = fs.readFileSync(p, 'utf8').replace(/((?:^|[;\s])(?:import|export)\s*(?:[^'"]*?\sfrom\s*)?['"])(\.{1,2}\/[^'"?]+\.js)(['"])/g, `$1$2?v=${build}$3`);
  fs.writeFileSync(p, t); } } };
vers(path.join(out, 'src'));
// the live site has no debug handles (window.__game / __mp / __hs): the browser console can't reach into the game
// (the in-game console still works, and still marks the run unranked)
{ const f = path.join(out, 'src/main.js'); let t = fs.readFileSync(f, 'utf8'); const n0 = t.length;
  t = t.replace('window.__game = {', 'const __debugHooks = {').replace(/^window\.__(mp|hs) = \w+;/gm, '');
  if (t.length === n0) console.warn('build-web: debug hooks not found in main.js (renamed?)');
  fs.writeFileSync(f, t); }
html = html.replace('src="./src/main.js"', `src="./src/main.js?v=${build}"`);
if (!html.includes(`main.js?v=${build}`)) throw new Error('index.html: main.js script tag not found');
// start the big download straight away, and fetch every script module at once instead of import by import
// (the module graph is ~40 files deep in places; one round trip instead of a chain of them)
const mods = new Set(), seen = new Set();
const resolveSpec = (spec, from) => {
  if (spec === 'three') return 'vendor/three/build/three.module.js';
  if (spec === 'three-mesh-bvh') return 'vendor/three-mesh-bvh/build/index.module.js';
  if (spec.startsWith('three/addons/')) return 'vendor/three/examples/jsm/' + spec.slice('three/addons/'.length);
  if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  return null;
};
const scan = (rel) => {
  if (seen.has(rel)) return; seen.add(rel);
  const file = path.join(out, rel); if (!fs.existsSync(file)) return;
  mods.add(rel);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/(?:^|[;\s])(?:import|export)\s*(?:[^'"]*?\sfrom\s*)?['"]([^'"]+)['"]/g)) { const r = resolveSpec(m[1].split('?')[0], rel); if (r) scan(r); }
};
scan('src/main.js');
const head = [`<script>window.__BUILD = '${build}';</script>`,
  `<link rel="preload" href="./public/building.glb.gz?v=${build}" as="fetch" crossorigin="anonymous">`,
  ...[...mods].map((m) => `<link rel="modulepreload" href="./${m}${m.startsWith('src/') ? `?v=${build}` : ''}">`),
  // if something breaks before the game is ready, say so on the title screen instead of sitting there
  `<script>(function () { var shown = false; function say(t) { var l = document.getElementById('loading'); if (!l || window.__ready || shown) return; shown = true; l.style.animation = 'none'; l.style.color = '#ff8a7a'; l.textContent = t; }
  addEventListener('error', function (e) { if (e.message) say('Something broke while loading: ' + e.message + '. Try reloading (Ctrl+Shift+R / Cmd+Shift+R).'); });
  addEventListener('unhandledrejection', function (e) { var n = e.reason && e.reason.name; if (n === 'NotAllowedError' || n === 'AbortError') return; say('Something broke while loading: ' + ((e.reason && e.reason.message) || e.reason) + '. Try reloading.'); });
  setTimeout(function () { var l = document.getElementById('loading'); if (l && !window.__ready && !/%/.test(l.textContent)) say('Still loading after 60 s. Try reloading (Ctrl+Shift+R / Cmd+Shift+R).'); }, 60000);   // (a % still counting: it's just slow, the loader retries a stalled download itself) })();</script>`].join('\n');
html = html.replace('<head>', `<head>\n${head}`);
if (!html.includes('__BUILD')) throw new Error('index.html: no <head> for the build version');
// no console on the live site (src/console.js), so don't tell people about it
html = html.replace('<br>` opens the console', '');
fs.writeFileSync(path.join(out, 'index.html'), html);

let bytes = 0, files = 0;
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f), s = fs.statSync(p); if (s.isDirectory()) walk(p); else { bytes += s.size; files++; } } };
walk(out);
console.log(`dist/: ${files} files, ${(bytes / 1e6).toFixed(1)} MB, build ${build}, ${mods.size} modules preloaded`);
