// Downloads a .glb for GLTFLoader.parse. The web build (tools/build-web.mjs) stores building.glb gzipped (.glb.gz):
// Cloudflare doesn't compress .glb on the way out, and gzip takes it from 20.7 MB to 4.1 MB. The browser unzips it
// while it downloads (DecompressionStream), and the page starts the download before any script has loaded
// (<link rel="preload"> added by the build). The build's version is in the URL, so a repeat visit is a cache check.
// If the browser can't unzip (older Safari) or anything goes wrong, it falls back to the plain .glb (also deployed).
// Run locally (no build) it loads the plain file, never cached, as before.
// A slow or patchy connection: if nothing arrives for STALL seconds the download is dropped and tried again (the
// gzipped one twice, then the plain one), and onProgress(f, note) says so on the title screen.
const STALL = 20;
export async function fetchGlb(url, onProgress) {
  const build = window.__BUILD;
  const tries = [];
  if (build && typeof DecompressionStream === 'function') tries.push([`${url}.gz?v=${build}`, true], [`${url}.gz?v=${build}&retry=1`, true]);
  tries.push([`${url}?v=${build || Date.now()}`, false]);
  let err;
  for (let i = 0; i < tries.length; i++) {
    const [src, gz] = tries[i];
    try { return await get(src, i ? (f) => onProgress?.(f, 'slow connection: trying again') : onProgress, gz); }
    catch (e) { err = e; console.warn('building download failed, trying again', src, e); onProgress?.(0, 'slow connection: trying again'); }
  }
  throw err;
}

async function get(src, onProgress, gz) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  let last = Date.now();
  const watch = setInterval(() => { if (Date.now() - last > STALL * 1000) ac?.abort(); }, 1000);
  try {
    const res = await fetch(src, ac ? { signal: ac.signal } : undefined);
    if (!res.ok) throw new Error(`${res.status} ${src}`);
    last = Date.now();
    const total = Number(res.headers.get('content-length')) || 0;
    let got = 0, body = res.body;
    if (body?.pipeThrough && typeof TransformStream === 'function') {
      body = body.pipeThrough(new TransformStream({ transform(chunk, ctl) { got += chunk.length; last = Date.now(); if (total) onProgress?.(Math.min(0.99, got / total)); ctl.enqueue(chunk); } }));
      if (gz && !res.headers.get('content-encoding')) body = body.pipeThrough(new DecompressionStream('gzip'));
    } else if (gz) throw new Error('no streams');
    return check(body ? await new Response(body).arrayBuffer() : await res.arrayBuffer(), src, onProgress);
  } finally { clearInterval(watch); }
}
function check(buf, src, onProgress) {
  const m = new Uint8Array(buf, 0, 4);
  if (String.fromCharCode(...m) !== 'glTF') throw new Error(`not a glb: ${src}`);
  onProgress?.(1);
  return buf;
}
