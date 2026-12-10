// Downloads a .glb for GLTFLoader.parse. The web build (tools/build-web.mjs) stores building.glb gzipped (.glb.gz):
// Cloudflare doesn't compress .glb on the way out, and gzip takes building.glb from 20.7 MB to 3.8 MB. The browser
// unzips it (DecompressionStream). The build's version goes in the URL, so a repeat visit is a cache check, not a
// download. Run locally (no build) it loads the plain file, never cached, as before.
export async function fetchGlb(url, onProgress) {
  const build = window.__BUILD;
  const res = await fetch(build ? `${url}.gz?v=${build}` : `${url}?v=${Date.now()}`);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  let bytes;
  if (res.body?.getReader) {
    const reader = res.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      parts.push(value); got += value.length;
      if (total) onProgress?.(Math.min(0.99, got / total));
    }
    bytes = new Uint8Array(got); let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  } else bytes = new Uint8Array(await res.arrayBuffer());
  // gzip magic (if anything on the way already unzipped it, it's the plain .glb: use as is)
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  onProgress?.(1);
  return bytes.buffer;
}
