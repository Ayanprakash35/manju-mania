// Downloads a .glb for GLTFLoader.parse. The web build (tools/build-web.mjs) stores building.glb gzipped (.glb.gz):
// Cloudflare doesn't compress .glb on the way out, and gzip takes it from 20.7 MB to 4.1 MB. The browser unzips it
// while it downloads (DecompressionStream), and the page starts the download before any script has loaded
// (<link rel="preload"> added by the build). The build's version is in the URL, so a repeat visit is a cache check.
// If the browser can't unzip (older Safari) or anything goes wrong, it falls back to the plain .glb (also deployed).
// Run locally (no build) it loads the plain file, never cached, as before.
export async function fetchGlb(url, onProgress) {
  const build = window.__BUILD;
  if (build && typeof DecompressionStream === 'function') {
    try { return await get(`${url}.gz?v=${build}`, onProgress, true); }
    catch (e) { console.warn('gzipped building failed, loading the plain one', e); }
  }
  return get(`${url}?v=${build || Date.now()}`, onProgress, false);
}

async function get(src, onProgress, gz) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`${res.status} ${src}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0, body = res.body;
  if (body?.pipeThrough && typeof TransformStream === 'function') {
    body = body.pipeThrough(new TransformStream({ transform(chunk, ctl) { got += chunk.length; if (total) onProgress?.(Math.min(0.99, got / total)); ctl.enqueue(chunk); } }));
    if (gz && !res.headers.get('content-encoding')) body = body.pipeThrough(new DecompressionStream('gzip'));
  } else if (gz) throw new Error('no streams');
  const buf = body ? await new Response(body).arrayBuffer() : await res.arrayBuffer();
  const m = new Uint8Array(buf, 0, 4);
  if (String.fromCharCode(...m) !== 'glTF') throw new Error(`not a glb: ${src}`);
  onProgress?.(1);
  return buf;
}
