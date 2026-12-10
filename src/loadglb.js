// Downloads a .glb for GLTFLoader.parse. The web build (tools/build-web.mjs) stores building.glb gzipped (.glb.gz):
// Cloudflare doesn't compress .glb on the way out, and gzip takes it from 20.7 MB to 4.1 MB. The browser unzips it
// while it downloads (DecompressionStream), and the page starts the download before any script has loaded
// (<link rel="preload"> added by the build). The build's version is in the URL, so a repeat visit is a cache check.
// Run locally (no build) it loads the plain file, never cached, as before.
export async function fetchGlb(url, onProgress) {
  const build = window.__BUILD;
  const res = await fetch(build ? `${url}.gz?v=${build}` : `${url}?v=${Date.now()}`);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0;
  const count = new TransformStream({ transform(chunk, ctl) { got += chunk.length; if (total) onProgress?.(Math.min(0.99, got / total)); ctl.enqueue(chunk); } });
  let body = res.body.pipeThrough(count);
  if (build && !res.headers.get('content-encoding')) body = body.pipeThrough(new DecompressionStream('gzip'));
  const buf = await new Response(body).arrayBuffer();
  onProgress?.(1);
  return buf;
}
